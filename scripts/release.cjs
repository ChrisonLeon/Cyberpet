'use strict';

const assert=require('node:assert/strict');
const {execFileSync}=require('node:child_process');
const {mkdir,mkdtemp,readFile,rm,writeFile}=require('node:fs/promises');
const {tmpdir}=require('node:os');
const path=require('node:path');
const {formatDemo,webFiles}=require('./build-web.cjs');
const {groups,publishQuark,sharePattern,version}=require('./publish-quark.cjs');

const project=path.resolve(__dirname,'..');
const officialRepository='https://github.com/ChrisonLeon/CyberpetWeb.git';
const versionMarker=/(<\w+\s+data-release-version>)(Cyberpet )?(\d+\.\d+\.\d+)(<\/\w+>)/g;
const downloadPlatforms=Object.keys(groups).filter(id=>id!=='web');

function updateHomepage(html,links,{newRelease=false}={}) {
  const versions=[...html.matchAll(versionMarker)].map(match=>match[3]);
  assert.ok(versions.length===downloadPlatforms.length+1&&new Set(versions).size===1,'Inconsistent or missing website version markers');
  assert.ok(/^\d+\.\d+\.\d+$/.test(version),'The public website expects a stable version');
  const order=versions[0].localeCompare(version,'en',{numeric:true});
  assert.ok(newRelease?order<0:order<=0,`The website already shows Cyberpet ${versions[0]}`);
  html=html.replace(versionMarker,(_,start,prefix,oldVersion,end)=>start+(prefix||'')+version+end);

  for (const id of downloadPlatforms) {
    const pattern=new RegExp(`(<a\\b[^>]*\\bdata-release-download="${id}"[^>]*\\bhref=")([^"<>]+)(")`,'g');
    const matches=[...html.matchAll(pattern)];
    assert.equal(matches.length,1,`Missing or duplicate website download for ${id}`);
    const url=links?links[id]:matches[0][2];
    assert.match(url,sharePattern);
    html=html.replace(pattern,(_,start,old,end)=>start+url+end);
  }

  for (const id of ['linux-amd64','linux-arm64']) {
    const pattern=new RegExp(`(<code data-release-file="${id}">sudo apt install \\.\\/)[^<]+(<\\/code>)`,'g');
    assert.equal([...html.matchAll(pattern)].length,1,`Missing or duplicate website install command for ${id}`);
    html=html.replace(pattern,(_,start,end)=>start+groups[id][0]+end);
  }
  return html;
}

function readDemo(archive) {
  const archiveFiles=execFileSync('unzip',['-Z1',archive],{encoding:'utf8'}).trim().split(/\r?\n/);
  const read=name=>{
    const entries=archiveFiles.filter(file=>file===name||file===`./${name}`);
    assert.equal(entries.length,1,`Missing or duplicate web archive entry: ${name}`);
    return execFileSync('unzip',['-p',archive,entries[0]],{maxBuffer:32*1024*1024});
  };
  const files=new Map(webFiles.map(file=>[file,read(file)]));
  const demo=archiveFiles.some(file=>file==='demo.html'||file==='./demo.html')
    ? read('demo.html').toString('utf8') : formatDemo(read('index.html').toString('utf8'));
  assert.ok(demo.includes('class="web-home"')&&demo.includes('id="pet"'),'The web archive does not contain the Cyberpet demo');
  files.set('demo.html',demo);
  return files;
}

async function checkReleaseRun() {
  const {CYBERPET_RELEASE_RUN:runId,CYBERPET_RELEASE_ATTEMPT:attempt,CYBERPET_RELEASE_SHA:sha}=process.env;
  if (!runId) return;
  assert.match(runId,/^\d+$/);
  const response=await fetch(`https://api.github.com/repos/ChrisonLeon/Cyberpet/actions/runs/${runId}`,{
    signal:AbortSignal.timeout(15000),headers:{Accept:'application/vnd.github+json'}
  });
  assert.ok(response.ok,'Could not check the GitHub release run before updating the website');
  const run=await response.json();
  assert.ok(run.status==='in_progress'&&run.head_sha===sha&&run.run_attempt===Number(attempt),
    'GitHub stopped this release before the website could be updated');
}

async function release(dist,repository=officialRepository) {
  execFileSync(process.execPath,[path.join(project,'scripts','check.cjs')],{cwd:project,stdio:'inherit'});
  const site=await mkdtemp(path.join(tmpdir(),'cyberpet-release-site-'));
  const git=(...args)=>execFileSync('git',['-C',site,...args],{encoding:'utf8',stdio:['ignore','pipe','inherit']}).trim();
  try {
    git('clone','--quiet','--single-branch','--branch','main','--',repository,'.');
    const homepagePath=path.join(site,'index.html');
    const homepage=await readFile(homepagePath,'utf8');
    updateHomepage(homepage,undefined,{newRelease:Boolean(process.env.CYBERPET_RELEASE_RUN)});
    const manifest=await publishQuark(dist,{requireAll:true,verifyDownload:true});
    const files=readDemo(path.join(dist,groups.web[0]));
    files.set('index.html',updateHomepage(homepage,manifest.links));
    for (const [name,contents] of files) {
      const destination=path.join(site,name);
      await mkdir(path.dirname(destination),{recursive:true});
      await writeFile(destination,contents);
    }
    git('add','--',...files.keys());
    git('diff','--cached','--check');
    if (!git('diff','--cached','--name-only')) {
      console.log(`Cyberpet ${version} is already on the official website.`);
      return;
    }
    git('commit','-m',`Publish Cyberpet ${version} downloads`);
    await checkReleaseRun();
    git('push','origin','HEAD:refs/heads/main');
    console.log(`Published Cyberpet ${version} to the official website (${git('rev-parse','--short','HEAD')}).`);
  } finally {
    await rm(site,{recursive:true,force:true});
  }
}

if (require.main===module) {
  release(path.resolve(process.argv[2]||path.join(project,'dist')),process.env.CYBERPET_WEBSITE_REPO).catch(error=>{
    console.error(`Release stopped: ${error.message}`);
    process.exitCode=1;
  });
}
