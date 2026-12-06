import {test} from 'node:test';
import assert from 'node:assert/strict';
import {startServer} from './testkit.mjs';

test('API requests are rate limited per user and per proxied client address',async t=>{
  const srv=await startServer(t,{prefix:'dq-rate-',env:{
    DQ_TEST:'0',DQ_TRUST_PROXY:'1',DQ_ANON_RATE_PER_MIN:'4',DQ_API_RATE_PER_MIN:'8'
  }});
  const {base}=srv;
  const cookies={master:'',player:''};
  const ip={anonA:'203.0.113.7',anonB:'203.0.113.8',master:'203.0.113.9',player:'203.0.113.10'};
  async function req(method,reqPath,payload,who='master'){
    const r=await fetch(base+'/api/'+reqPath,{method,headers:{
      ...(payload===undefined?{}:{'Content-Type':'application/json'}),
      ...(cookies[who]?{Cookie:cookies[who]}:{}),
      'X-Forwarded-For':ip[who]
    },body:payload===undefined?undefined:JSON.stringify(payload)});
    const set=r.headers.get('set-cookie');if(set)cookies[who]=set.split(';')[0];
    const j=await r.json();
    return {status:r.status,body:j,retryAfter:r.headers.get('retry-after')};
  }
  // Anonymous callers are bucketed by the address Caddy forwarded, not by the
  // single proxy socket, and one address exhausting its window leaves others alone.
  for(let i=0;i<4;i++)assert.equal((await req('GET','state',undefined,'anonA')).status,401,'anonymous request is unauthorized before the limit');
  const anonLimited=await req('GET','state',undefined,'anonA');
  assert.equal(anonLimited.status,429,'the fifth anonymous request in the window is refused');
  assert.match(anonLimited.body.error,/Too many requests/);
  assert.ok(Number(anonLimited.retryAfter)>=1&&Number(anonLimited.retryAfter)<=60,'429 carries a bounded Retry-After');
  assert.equal((await req('GET','state',undefined,'anonB')).status,401,'a different forwarded address has its own window');

  assert.equal((await req('POST','setup',{username:'master',password:'strong-password-1234'})).status,201);
  const invitation=(await req('POST','invite',{})).body.invite;
  assert.equal((await req('POST','register',{acceptPolicy:true,invite:invitation,name:'Tailer',username:'tailer',password:'player-strong-password'},'player')).status,201);

  // The signed-in player has a per-user window; the master's window is separate.
  for(let i=0;i<8;i++)assert.equal((await req('GET','state',undefined,'player')).status,200,`request ${i+1} of the window is served`);
  const playerLimited=await req('GET','state',undefined,'player');
  assert.equal(playerLimited.status,429,'the ninth authenticated request in the window is refused');
  assert.ok(Number(playerLimited.retryAfter)>=1,'the authenticated 429 also carries Retry-After');
  assert.equal((await req('GET','state',undefined,'master')).status,200,'another signed-in user is not blocked');
});
