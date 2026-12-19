#!/usr/bin/env python3
"""Install the owner-only Cyberpet release poller in the current Mac session."""

import argparse
import os
import plistlib
import re
import shutil
import subprocess
from pathlib import Path


LABEL = 'cn.chrison.cyberpet.release'
WORKER = Path(__file__).with_name('publish-actions.py').resolve()


def install(args):
    state = Path.home() / 'Library/Application Support/Cyberpet Release'
    state.mkdir(mode=0o700, exist_ok=True)
    tools = state / 'android-build-tools'
    (tools / 'lib').mkdir(mode=0o700, parents=True, exist_ok=True)
    for name in ('aapt', 'apksigner', 'lib/apksigner.jar'):
        shutil.copy2(args.android_tools / name, tools / name)
    node = shutil.which('node')
    if not node:
        raise SystemExit('Node.js is required on the Mac publisher.')
    java = subprocess.check_output(['/usr/libexec/java_home', '-v', '17'], text=True).strip()
    env = {**os.environ, 'JAVA_HOME': java}
    signer = tools / 'apksigner'
    cert = subprocess.check_output([str(signer), 'verify', '--print-certs', str(args.reference_apk)], env=env, text=True)
    match = re.search(r'^Signer #1 certificate SHA-256 digest: ([a-f0-9]{64})$', cert, re.M)
    if not match:
        raise SystemExit('Cannot read the signing certificate from the reference APK.')
    keystore = args.keystore.resolve(strict=True)
    # Check the local key before installing a persistent launcher.
    keytool = Path(java) / 'bin/keytool'
    info = subprocess.check_output([str(keytool), '-J-Duser.language=en', '-J-Duser.country=US', '-list', '-v',
                                    '-keystore', str(keystore), '-storepass', 'android', '-alias', 'androiddebugkey'], text=True)
    key = re.search(r'^\s*SHA256:\s*([A-Fa-f0-9:]+)\s*$', info, re.M)
    if not key or key[1].replace(':', '').lower() != match[1]:
        raise SystemExit('The local Android key does not match the reference APK.')

    agent = Path.home() / 'Library/LaunchAgents' / f'{LABEL}.plist'
    agent.parent.mkdir(exist_ok=True)
    configuration = {
        'Label': LABEL, 'RunAtLoad': True, 'StartInterval': 45,
        'ProgramArguments': ['/usr/bin/python3', str(WORKER), '--state', str(state), '--node', node,
                             '--android-tools', str(tools), '--keystore', str(keystore), '--certificate', match[1]],
        'EnvironmentVariables': {'PATH': str(Path(node).parent) + ':/usr/bin:/bin:/usr/sbin:/sbin',
                                 'CODEX_CI': '1',
                                 'PYTHONDONTWRITEBYTECODE': '1'},
        'StandardOutPath': str(state / 'publisher.log'), 'StandardErrorPath': str(state / 'publisher.log'),
    }
    domain = f'gui/{os.getuid()}'
    agent.write_bytes(plistlib.dumps(configuration))
    subprocess.run(['launchctl', 'bootout', f'{domain}/{LABEL}'], stdout=subprocess.DEVNULL,
                   stderr=subprocess.DEVNULL)
    subprocess.run(['launchctl', 'bootstrap', domain, str(agent)], check=True)
    print(f'Mac release publisher installed. Log: {state / "publisher.log"}')


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--android-tools', type=Path, required=True)
    parser.add_argument('--keystore', type=Path, required=True)
    parser.add_argument('--reference-apk', type=Path, required=True)
    install(parser.parse_args())
