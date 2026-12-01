'use strict';
const {randomUUID}=require('node:crypto');
const endpoint='https://wechat.chrison.cn/cyberpet-install.php';

async function registerInstall({read,save,platform,version,request=fetch}) {
  if (read()!=='new') return;
  // Persist before opening the socket so interruption never schedules a second request.
  save('attempted');
  let accepted=false;
  try {
    const reply=await request(endpoint,{
      method:'POST',redirect:'error',credentials:'omit',cache:'no-store',
      headers:{'Content-Type':'application/json'},
      body:JSON.stringify({installationId:randomUUID(),platform,version}),
      signal:AbortSignal.timeout(7000)
    });
    accepted=reply.status===204;
    await reply.body?.cancel();
  } catch {}
  save(accepted?'sent':'failed');
}

module.exports={registerInstall};
