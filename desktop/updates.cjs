'use strict';
const releases='https://github.com/ChrisonLeon/Cyberpet/releases';
const api='https://api.github.com/repos/ChrisonLeon/Cyberpet/releases/latest';

function parts(value) {
  if (typeof value!=='string'||!/^v?(?:0|[1-9]\d{0,8})(?:\.(?:0|[1-9]\d{0,8})){2}$/.test(value)) return null;
  return value.replace(/^v/,'').split('.').map(Number);
}
function selectUpdate(release,current,platform,arch) {
  const prerelease=typeof current==='string'?current.match(/^([^-]+)-[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*$/):null;
  const available=parts(release?.tag_name), installed=parts(prerelease?.[1]??current);
  if (!available||!installed||release.draft||release.prerelease) return {state:'none'};
  const difference=available.findIndex((value,index)=>value!==installed[index]);
  if (difference<0?!prerelease:available[difference]<installed[difference]) return {state:'latest'};
  const version=available.join('.');
  const base='Cyberpet-'+version;
  const preferred={
    darwin:[base+'-macos-'+arch+'.dmg',base+'-macos-'+arch+'.zip'],
    win32:[base+'-windows-'+arch+'.exe'],
    linux:[base+'-linux-'+arch+'.tar.gz',base+'-linux-'+arch+'.AppImage']
  }[platform]??[];
  const assets=Array.isArray(release.assets)?release.assets:[];
  const name=preferred.find(candidate=>assets.some(asset=>asset?.name===candidate&&asset.state!=='starter'));
  const tag=encodeURIComponent(release.tag_name);
  return {state:'available',version,direct:Boolean(name),
    url:name?releases+'/download/'+tag+'/'+encodeURIComponent(name):releases+'/tag/'+tag};
}
async function checkUpdate(current,platform,arch,request=fetch) {
  try {
    const response=await request(api,{headers:{Accept:'application/vnd.github+json','User-Agent':'Cyberpet/'+current},
      signal:AbortSignal.timeout(8000),redirect:'error',cache:'no-store',credentials:'omit'});
    if (response.status===404) return {state:'none'};
    if (!response.ok) return {state:'error'};
    return selectUpdate(await response.json(),current,platform,arch);
  } catch {return {state:'error'};}
}
module.exports={checkUpdate,selectUpdate};
