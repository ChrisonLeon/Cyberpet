#!/usr/bin/env python3
"""Collect approved GitHub builds on the Mac that holds the release credentials."""

import argparse
import concurrent.futures
import hashlib
import json
import os
import re
import shutil
import subprocess
import urllib.error
import urllib.parse
import urllib.request
import zipfile
from pathlib import Path


PROJECT = Path(__file__).resolve().parent.parent
REPOSITORY = 'ChrisonLeon/Cyberpet'
REPOSITORY_ID = 1473849161
OWNER_ID = 34191402
API = 'https://api.github.com'
ROOT = f'{API}/repos/{REPOSITORY}'
WORKFLOW = '.github/workflows/publish.yml'
ARTIFACTS = {
    'windows-x64': 'Cyberpet-win-x64', 'windows-arm64': 'Cyberpet-win-arm64',
    'mac-x64': 'Cyberpet-mac-x64', 'mac-arm64': 'Cyberpet-mac-arm64',
    'linux-amd64': 'Cyberpet-linux-x64', 'linux-arm64': 'Cyberpet-linux-arm64',
    'android': 'Cyberpet-Android',
}


def checked(condition, message):
    if not condition:
        raise RuntimeError(message)


def credential():
    result = subprocess.check_output(
        ['git', 'credential', 'fill'], input=b'protocol=https\nhost=github.com\n\n',
        env={**os.environ, 'GIT_TERMINAL_PROMPT': '0'}, timeout=20)
    return dict(line.split(b'=', 1) for line in result.splitlines())[b'password'].decode()


def request(url, token, data=None):
    checked(url.startswith(ROOT + '/'), 'Unexpected GitHub API location')
    headers = {'Accept': 'application/vnd.github+json', 'User-Agent': 'Cyberpet Mac publisher'}
    if data is not None:
        headers['Content-Type'] = 'application/json'
    req = urllib.request.Request(url, headers=headers, data=None if data is None else json.dumps(data).encode())
    req.add_unredirected_header('Authorization', f'Bearer {token}')
    return req


def api(token, path, data=None):
    with urllib.request.urlopen(request(ROOT + path, token, data), timeout=25) as response:
        return json.load(response)


def digest(file):
    sha = hashlib.sha256()
    with file.open('rb') as source:
        for chunk in iter(lambda: source.read(1024 * 1024), b''):
            sha.update(chunk)
    return sha.hexdigest()


def download(token, item, target):
    expected = item.get('digest', '')
    checked(re.fullmatch(r'sha256:[0-9a-f]{64}', expected or ''), 'GitHub artifact has no SHA-256')
    if target.is_file() and 'sha256:' + digest(target) == expected:
        return
    pending = target.with_suffix('.partial')
    url = item['archive_download_url']
    checked(url == f"{ROOT}/actions/artifacts/{item['id']}/zip", 'Unexpected artifact download location')
    with urllib.request.urlopen(request(url, token), timeout=90) as response, pending.open('wb') as output:
        shutil.copyfileobj(response, output, 1024 * 1024)
    checked(pending.stat().st_size == item['size_in_bytes'], 'GitHub artifact size did not match')
    checked('sha256:' + digest(pending) == expected, 'GitHub artifact checksum did not match')
    pending.replace(target)
    print(f"Verified GitHub artifact {item['name']}", flush=True)


def extract(archive, name, target):
    with zipfile.ZipFile(archive) as bundle:
        files = [item for item in bundle.infolist() if not item.is_dir() and Path(item.filename).name == name]
        checked(len(files) == 1, f'Expected one verified package named {name}')
        with bundle.open(files[0]) as source, target.open('wb') as dest:
            shutil.copyfileobj(source, dest, 1024 * 1024)


def eligible(run, workflow_id):
    return (run['workflow_id'] == workflow_id and run['path'].split('@')[0] == WORKFLOW
            and run['event'] == 'workflow_dispatch' and run['head_branch'] == 'main'
            and run['repository']['id'] == REPOSITORY_ID and run['head_repository']['id'] == REPOSITORY_ID
            and run['actor']['id'] == OWNER_ID and run['triggering_actor']['id'] == OWNER_ID
            and run['status'] == 'in_progress' and re.fullmatch(r'[0-9a-f]{40}', run['head_sha']))


def status_context(run):
    return f"cyberpet/publish-{run['id']}-{run['run_attempt']}"


def report(token, run, state, description):
    api(token, f"/statuses/{run['head_sha']}", {
        'context': status_context(run), 'state': state,
        'description': description, 'target_url': f"https://github.com/{REPOSITORY}/actions/runs/{run['id']}"
    })


def sign_android(config, stage, original, final, release):
    env = {**os.environ, 'JAVA_HOME': subprocess.check_output(['/usr/libexec/java_home', '-v', '17'], text=True).strip()}
    signer = config.android_tools / 'apksigner'
    subprocess.run([str(signer), 'sign', '--ks', str(config.keystore), '--ks-key-alias', 'androiddebugkey',
                    '--ks-pass', 'pass:android', '--key-pass', 'pass:android', '--out', str(final), str(original)],
                   env=env, check=True, timeout=90)
    cert = subprocess.check_output([str(signer), 'verify', '--print-certs', str(final)], env=env, text=True, timeout=90)
    match = re.search(r'^Signer #1 certificate SHA-256 digest: ([a-f0-9]{64})$', cert, re.M)
    checked(match and match[1] == config.certificate, 'Android certificate differs from the published version')
    apk = subprocess.check_output([str(config.android_tools / 'aapt'), 'dump', 'badging', str(final)], text=True, timeout=30)
    package = f"package: name='io.cyberpet' versionCode='{release['androidVersionCode']}' versionName='{release['version']}'"
    checked(apk.startswith(package), 'Android package ID or version differs from the verified build')
    print(f'Verified Android update signing and version in {stage.name}', flush=True)


def collect(config, token, run, stage, prepared_attempt, available):
    run_id, attempt = run['id'], run['run_attempt']
    plan = f'Cyberpet-release-request-{prepared_attempt}'
    plan_zip = stage / 'request.zip'
    download(token, available[plan], plan_zip)
    request_file = stage / 'request.json'
    extract(plan_zip, 'request.json', request_file)
    release = json.loads(request_file.read_text())
    checked(release['runId'] == run_id and release['attempt'] == prepared_attempt and release['sha'] == run['head_sha'],
            'Release information does not match the approved build')
    version = release['version']
    checked(re.fullmatch(r'\d+\.\d+\.\d+', version) and type(release['verifyOnly']) is bool
            and type(release['androidVersionCode']) is int and release['androidVersionCode'] > 0,
            'Invalid release information')

    env = {**os.environ, 'CYBERPET_RELEASE_VERSION': version, 'CYBERPET_RELEASE_RUN': str(run_id),
           'CYBERPET_RELEASE_ATTEMPT': str(attempt), 'CYBERPET_RELEASE_SHA': run['head_sha'],
           'GIT_TERMINAL_PROMPT': '0'}
    groups = json.loads(subprocess.check_output(
        [str(config.node), '-p', "JSON.stringify(require('./scripts/publish-quark.cjs').groups)"], cwd=PROJECT, env=env, timeout=30))

    def collect_platform(group, artifact):
        archive = stage / f'{artifact}.zip'
        download(token, available[artifact], archive)
        if group == 'android':
            original = stage / 'app-debug.apk'
            extract(archive, original.name, original)
            sign_android(config, stage, original, stage / groups[group][0], release)
        else:
            for name in groups[group]:
                extract(archive, name, stage / name)

    with concurrent.futures.ThreadPoolExecutor(max_workers=4) as pool:
        tasks = [pool.submit(collect_platform, group, artifact) for group, artifact in ARTIFACTS.items()]
        for task in tasks:
            task.result()
    web = groups['web'][0]
    extract(plan_zip, web, stage / web)
    with zipfile.ZipFile(stage / web) as bundle:
        checked(bundle.testzip() is None and 'index.html' in bundle.namelist(), 'Web ZIP failed verification')
    names = sorted(name for files in groups.values() for name in files)
    sums = '\n'.join(f'{digest(stage / name)}  {name}' for name in names) + '\n'
    (stage / 'SHA256SUMS.txt').write_text(sums)
    return release, env


def verify_quark(config, env):
    cli = env.get('CYBERPET_QUARK_CLI') or Path.home() / '.codex/skills/quarkclouddrive/scripts/quark-drive.cjs'
    result = subprocess.run([str(config.node), str(cli), 'get-user-info'], capture_output=True, timeout=30, text=True, env=env)
    response = next((json.loads(line) for line in result.stdout.splitlines() if line.startswith('{')), {})
    checked(result.returncode == 0 and response.get('code') == 0,
            f"Quark authorization check failed ({response.get('code', result.returncode)}): {response.get('msg', 'no result')}")


def publish_one(config, token, run, prepared_attempt):
    print(f"Preparing GitHub run {run['id']} attempt {run['run_attempt']}", flush=True)
    report(token, run, 'pending', 'Mac publisher is verifying release assets')
    try:
        verify_quark(config, os.environ)
        artifacts = api(token, f"/actions/runs/{run['id']}/artifacts?per_page=100")['artifacts']
        available = {item['name']: item for item in sorted(artifacts,key=lambda a: a['created_at']) if not item['expired']}
        # GitHub reports reused jobs with the new attempt number, but keeps their original artifacts.
        prepared_attempt = next((attempt for attempt in range(prepared_attempt, 0, -1)
                                 if f'Cyberpet-release-request-{attempt}' in available), None)
        checked(prepared_attempt, 'No package manifest is available from a successful preparation job')
        stage = config.state / f"{run['id']}-{prepared_attempt}"
        stage.mkdir(mode=0o700, exist_ok=True)
        release, env = collect(config, token, run, stage, prepared_attempt, available)
        current = api(token, f"/actions/runs/{run['id']}")
        checked(eligible(current, run['workflow_id']) and current['run_attempt'] == run['run_attempt'], 'GitHub release stopped')
        if release['verifyOnly']:
            description = 'Packages and Mac hand-off verified; no website changes'
        else:
            subprocess.run([str(config.node), str(PROJECT / 'scripts/release.cjs'), str(stage)],
                           cwd=PROJECT, env=env, check=True, timeout=2100)
            description = 'Quark links verified and official website updated'
    except Exception as error:
        print(f'Release failed: {error}', flush=True)
        report(token, run, 'failure', 'Mac release failed; see the Mac publisher log')
        raise
    report(token, run, 'success', description)
    print(description, flush=True)
    shutil.rmtree(stage)


def run_once(config):
    token = credential()
    workflow = api(token, '/actions/workflows/publish.yml')
    checked(workflow['path'] == WORKFLOW, 'Wrong release workflow')
    runs = api(token, '/actions/workflows/publish.yml/runs?event=workflow_dispatch&branch=main&status=in_progress&per_page=10')['workflow_runs']
    for run in runs:
        if not eligible(run, workflow['id']):
            continue
        jobs = api(token, f"/actions/runs/{run['id']}/attempts/{run['run_attempt']}/jobs?per_page=30")['jobs']
        waiting = any(job['name'] == 'Wait for Mac publisher' and job['status'] == 'in_progress' for job in jobs)
        if not waiting:
            continue
        statuses = api(token, f"/commits/{run['head_sha']}/statuses?per_page=100")
        latest = next((item for item in statuses if item['context'] == status_context(run) and item['creator']['id'] == OWNER_ID), None)
        if latest and latest['state'] != 'pending':
            continue
        for attempt in range(run['run_attempt'], 0, -1):
            attempt_jobs = jobs if attempt == run['run_attempt'] else api(
                token, f"/actions/runs/{run['id']}/attempts/{attempt}/jobs?per_page=30")['jobs']
            prepare = next((job for job in attempt_jobs if job['name'] == 'Prepare verified packages'), None)
            if prepare:
                if prepare['conclusion'] == 'success':
                    publish_one(config, token, run, prepare.get('run_attempt') or attempt)
                    return
                break


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--state', type=Path, required=True)
    parser.add_argument('--node', type=Path, required=True)
    parser.add_argument('--android-tools', type=Path, required=True)
    parser.add_argument('--keystore', type=Path, required=True)
    parser.add_argument('--certificate', required=True)
    run_once(parser.parse_args())
