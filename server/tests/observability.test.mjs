// DIP-195: an induced 5xx is visible with a trace, and the operator can read request
// counts, latency and the host gauges. The 5xx comes from the study route without a key,
// which is a deterministic 503 rather than a fabricated failure.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {startServer} from './testkit.mjs';

async function seed(app){
  const jar={};
  async function call(path,{method='GET',handle,payload}={}){
    const res=await fetch(app.base+'/api/'+path,{
      method,
      headers:{...(payload===undefined?{}:{'content-type':'application/json'}),...(handle&&jar[handle]?{cookie:jar[handle]}:{})},
      body:payload===undefined?undefined:JSON.stringify(payload),
    });
    const set=res.headers.get('set-cookie');
    if(set&&handle)jar[handle]=set.split(';')[0];
    let body=null;try{body=await res.json()}catch{}
    return {status:res.status,body,headers:res.headers};
  }
  assert.equal((await call('setup',{method:'POST',handle:'master',payload:{username:'master',password:'master-password-01'}})).status,201);
  const invite=(await call('invite',{method:'POST',handle:'master',payload:{}})).body.invite;
  assert.equal((await call('register',{method:'POST',handle:'player',payload:{acceptPolicy:true,invite,name:'Tay',username:'tailer',password:'player-password-01'}})).status,201);
  return {call};
}

test('the operations routes are master-only', async t => {
  const app=await startServer(t,{prefix:'dq-ops-auth-'});
  const {call}=await seed(app);
  assert.equal((await call('ops/metrics')).status,401,'signed out is refused');
  assert.equal((await call('ops/metrics',{handle:'player'})).status,403,'the player is refused');
  assert.equal((await call('ops/errors',{handle:'player'})).status,403);
  assert.equal((await call('ops/metrics',{handle:'master'})).status,200);
});

test('an induced 5xx carries an id and appears with its stack', async t => {
  // No study key, so the route answers its own 503 instead of calling an upstream.
  const app=await startServer(t,{prefix:'dq-ops-error-',env:{STUDY_API_KEY:'',CLOUDFLARE_AI_API_KEY:'',GEMINI_API_KEY:'',GOOGLE_API_KEY:''}});
  const {call}=await seed(app);
  const failed=await call('study/ask',{method:'POST',handle:'player',payload:{question:'What should I study next?'}});
  assert.equal(failed.status,503,JSON.stringify(failed.body));
  const id=failed.headers.get('x-dq-error-id');
  assert.match(id,/^[0-9a-f]{12}$/,'the response names the trace');
  assert.equal(failed.body.errorId,id,'the body carries the same id');
  const listed=await call('ops/errors',{handle:'master'});
  assert.equal(listed.status,200);
  const entry=listed.body.errors.find(error=>error.id===id);
  assert.ok(entry,`the ring holds ${id}`);
  assert.equal(entry.status,503);
  assert.equal(entry.path,'/api/study/ask');
  assert.match(entry.stack,/Error/,'the stack travels with the trace');
  assert.match(entry.message,/study key/i);
  // The same trace lands in the data volume, which the daily off-box backup archives.
  const {readFileSync}=await import('node:fs');
  const {join}=await import('node:path');
  const log=readFileSync(join(app.tmp,'logs','app.log'),'utf8').trim().split('\n').map(line=>JSON.parse(line));
  const written=log.find(line=>line.id===id);
  assert.ok(written,`the log holds ${id}`);
  assert.equal(written.level,'error');
  assert.equal(written.path,'/api/study/ask');
  assert.match(written.stack,/Error/,'the stack is written with it');
});

test('the activation funnel counts the ledger rows each step needs', async t => {
  const app=await startServer(t,{prefix:'dq-ops-funnel-'});
  const {call}=await seed(app);
  assert.equal((await call('ops/funnel',{handle:'player'})).status,403,'the player is refused');
  const before=await call('ops/funnel',{handle:'master'});
  assert.equal(before.status,200);
  const step=key=>before.body.steps.find(entry=>entry.key===key).count;
  assert.equal(step('registered'),1,'the player account is counted');
  assert.equal(step('onboarded'),0,'the walkthrough has not been finished yet');
  assert.equal((await call('onboarding/complete',{method:'POST',handle:'player',payload:{}})).status,200);
  await call('focus',{method:'POST',handle:'player',payload:{preset:'classic'}});
  const after=await call('ops/funnel',{handle:'master'});
  const later=key=>after.body.steps.find(entry=>entry.key===key).count;
  assert.equal(later('onboarded'),1);
  assert.equal(later('first_activity'),1,'the focus block is an activity row');
  assert.equal(later('first_focus'),1);
  assert.equal(later('first_evidence'),0);
  assert.ok(after.body.weeklyActive>=1,'a recent action counts as weekly active');
});

test('the metrics snapshot counts requests, latency and the host', async t => {
  const app=await startServer(t,{prefix:'dq-ops-metrics-'});
  const {call}=await seed(app);
  for(let i=0;i<5;i++)await call('countdown');
  const first=await call('ops/metrics',{handle:'master'});
  assert.equal(first.status,200);
  const metrics=first.body;
  assert.ok(metrics.uptimeSec>=0);
  assert.ok(metrics.requests.lifetimeTotal>=6,`requests are counted: ${metrics.requests.lifetimeTotal}`);
  assert.ok(metrics.requests.byStatus['200']>=5,'status classes are counted');
  assert.ok(metrics.latency.count>=5);
  assert.ok(metrics.latency.p95>=0);
  assert.equal(metrics.series.length,60,'the chart gets a full hour of one-minute slots');
  // The snapshot request is recorded after snapshot() runs, so the newest slot may still be
  // empty at a minute boundary; any slot carrying the traffic is what matters.
  assert.ok(metrics.series.some(point=>point.count>=5),'the requests land in the series');
  assert.ok(metrics.host,'the host gauges are present');
  assert.ok(Array.isArray(metrics.host.series)&&metrics.host.series.length>=1,'the host gauges are kept as a series');
  assert.ok(metrics.host.memoryPercent===null||typeof metrics.host.memoryPercent==='number');
  assert.ok(metrics.host.diskPercent===null||typeof metrics.host.diskPercent==='number');
  // The CPU percentage needs two /proc/stat samples, so a second read fills it in.
  const second=await call('ops/metrics',{handle:'master'});
  assert.ok(second.body.host.cpuPercent===null||typeof second.body.host.cpuPercent==='number');
  assert.ok(metrics.process.rssBytes>0,'the process footprint rides the snapshot');
});
