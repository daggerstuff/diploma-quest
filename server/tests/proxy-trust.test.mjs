// The API keys its per-address throttle on X-Forwarded-For, which Caddy sets. Without a
// shared secret any container that can reach the API could forge that header and take a
// fresh budget, so the API honours the header only from a request Caddy stamped. These
// tests drive the observable consequence: 30 failed logins under 31 forged addresses.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {startServer} from './testkit.mjs';

const SECRET='proxy-secret-for-the-test';

async function failedLogins(app,{secret,addresses}){
  const results=[];
  for(const address of addresses){
    const headers={'content-type':'application/json','x-forwarded-for':address};
    if(secret!==undefined)headers['x-dq-proxy-secret']=secret;
    const res=await fetch(app.base+'/api/login',{method:'POST',headers,body:JSON.stringify({username:'nobody',password:'wrong-password-01'})});
    results.push(res.status);
  }
  return results;
}

const forged=Array.from({length:31},(_,i)=>`203.0.113.${i+1}`);

test('a stamped forwarded address gets its own auth budget', async t => {
  const app=await startServer(t,{prefix:'dq-proxy-stamped-',env:{DQ_TRUST_PROXY:'1',DQ_PROXY_SECRET:SECRET}});
  const statuses=await failedLogins(app,{secret:SECRET,addresses:forged});
  assert.ok(statuses.every(status=>status===401),`each address is its own bucket: ${statuses.join(',')}`);
});

test('an unstamped forwarded address falls back to the socket peer', async t => {
  const app=await startServer(t,{prefix:'dq-proxy-unstamped-',env:{DQ_TRUST_PROXY:'1',DQ_PROXY_SECRET:SECRET}});
  const statuses=await failedLogins(app,{addresses:forged});
  assert.deepEqual(statuses.slice(0,30),Array(30).fill(401),'the first thirty are ordinary login refusals');
  assert.equal(statuses.at(-1),429,'the 31st attempt from one socket address hits the 30-per-window cap');
});

test('a wrong secret is as good as none', async t => {
  const app=await startServer(t,{prefix:'dq-proxy-wrong-',env:{DQ_TRUST_PROXY:'1',DQ_PROXY_SECRET:SECRET}});
  const statuses=await failedLogins(app,{secret:'not-the-secret',addresses:forged});
  assert.deepEqual(statuses.slice(0,30),Array(30).fill(401),'the forged secret buys no extra budget');
  assert.equal(statuses.at(-1),429,'a forged secret does not win a new budget');
});

test('without a configured secret the header is trusted as before', async t => {
  // An explicit empty value, so a secret exported by the runner cannot make this case pass
  // for the wrong reason.
  const app=await startServer(t,{prefix:'dq-proxy-open-',env:{DQ_TRUST_PROXY:'1',DQ_PROXY_SECRET:''}});
  const statuses=await failedLogins(app,{addresses:forged});
  assert.ok(statuses.every(status=>status===401),'a local run keeps the old behaviour');
});

test('without DQ_TRUST_PROXY the header is ignored entirely', async t => {
  const app=await startServer(t,{prefix:'dq-proxy-off-',env:{DQ_TRUST_PROXY:'0',DQ_PROXY_SECRET:SECRET}});
  const statuses=await failedLogins(app,{secret:SECRET,addresses:forged});
  assert.deepEqual(statuses.slice(0,30),Array(30).fill(401),'the first thirty are login refusals');
  assert.equal(statuses.at(-1),429,'a direct deployment throttles the socket peer');
});
