'use strict';
const {randomUUID}=require('node:crypto');
const endpoint='https://wechat.chrison.cn/cyberpet-install.php';
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
const statsFailure=value=>Number.isInteger(value)&&value>=100&&value<=599||
  ['timeout','network','interrupted','local'].includes(value)?value:'';

async function registerInstall({read,save,id,retry=false,platform,version,request=fetch}) {
  if (read()!==(retry?'failed':'new')) return;
  const installationId=typeof id==='string'&&uuid.test(id)?id:randomUUID();
  // Persist before opening the socket so interruption never schedules a second automatic request.
  save('attempted',installationId,'');
  const signal=AbortSignal.timeout(12000);
  let status='failed', failure='network';
  try {
    const reply=await request(endpoint,{
      method:'POST',redirect:'error',credentials:'omit',cache:'no-store',
      headers:{'Content-Type':'application/json','User-Agent':'Cyberpet/'+version},
      body:JSON.stringify({installationId,platform,version}),
      signal
    });
    status=reply.status===204?'sent':'failed';
    failure=status==='sent'?'':statsFailure(reply.status);
    void reply.body?.cancel().catch(()=>{});
  } catch (error) {
    failure=signal.aborted||error?.name==='TimeoutError'?'timeout':'network';
  }
  save(status,installationId,failure);
}

module.exports={registerInstall,statsFailure};
