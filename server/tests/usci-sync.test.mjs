import {test} from 'node:test';
import assert from 'node:assert/strict';
import {startServer} from './testkit.mjs';

// DIP-51: the read-only source layer over the bridge. These exercise the HTTP
// contract an operator or a future scheduler uses: what a batch is classified
// as, whether it was applied, and what the status view reports afterwards.
async function harness(t,env={}){
  const srv=await startServer(t,{prefix:'dq-usci-sync-',env:{DQ_TEST:'0',DQ_USCI_BRIDGE:'0',...env}});
  const {base}=srv;
  const cookies={master:'',player:''};
  async function req(method,route,payload,who='master'){
    const r=await fetch(base+'/api/'+route,{
      method,
      headers:{
        ...(payload===undefined?{}:{'Content-Type':'application/json'}),
        ...(cookies[who]?{Cookie:cookies[who]}:{})
      },
      body:payload===undefined?undefined:JSON.stringify(payload)
    });
    const set=r.headers.get('set-cookie');
    if(set)cookies[who]=set.split(';')[0];
    return {status:r.status,body:await r.json()};
  }
  assert.equal((await req('POST','setup',{username:'master',password:'strong-password-1234'})).status,201);
  const invite=(await req('POST','invite',{})).body.invite;
  assert.equal((await req('POST','register',{acceptPolicy:true,invite,name:'Tay',username:'tailer',password:'player-strong-password'},'player')).status,201);
  return {req};
}

const hour=n=>new Date(Date.now()-n*3600000).toISOString();
const sync=(req,document,extra={})=>req('POST','bridge/sync',{source:'fixture',document,...extra});
const state=req=>req('GET','bridge?source=fixture');

test('the read-only source layer classifies and gates an export batch',async t=>{
  const {req}=await harness(t);

  const denied=await req('POST','bridge/sync',{source:'fixture',document:{sourceTime:hour(1),courses:[]}},'player');
  assert.equal(denied.status,403,'sync stays operator-only');

  const first=await sync(req,{sourceTime:hour(3),courses:[
    {code:'HS002',title:'Strategies for Academic Success'},
    {code:'EL001-1',title:'English 9',grade:'B',percent:40}
  ]});
  assert.equal(first.status,200);
  assert.deepEqual([first.body.status,first.body.applied],['ok',true]);
  assert.ok(first.body.counts.added>=3,'courses, grade and completion are recorded');
  assert.deepEqual(first.body.summary.retired,[]);

  const view=await req('GET','bridge/sync?source=fixture');
  assert.equal(view.status,200);
  assert.deepEqual([view.body.status,view.body.applied,view.body.stale],['ok',true,false]);
  assert.equal(view.body.ageDays,0);
  assert.deepEqual(view.body.sources.map(s=>s.id),['file-export']);

  const stale=await sync(req,{sourceTime:hour(9),courses:[{code:'HS002',title:'Older copy'}]});
  assert.deepEqual([stale.body.status,stale.body.applied,stale.body.ok],['stale',false,false]);
  assert.deepEqual(stale.body.reasons,['source_time_not_newer']);
  const afterStale=await state(req);
  assert.equal(afterStale.body.records.find(r=>r.ext_id==='HS002').revision,1,'the stale batch did not bump a record');

  const edited=await sync(req,{sourceTime:hour(2),courses:[
    {code:'HS002',title:'Strategies for Academic Success (renamed)'},
    {code:'EL001-1',title:'English 9',grade:'B',percent:40}
  ]});
  assert.deepEqual([edited.body.status,edited.body.applied],['edited',true]);
  assert.equal(edited.body.counts.changed,1);
  assert.deepEqual(edited.body.summary.changed,['HS002']);

  const partial=await sync(req,{sourceTime:hour(1),courses:[{code:'HS002',title:'Strategies for Academic Success (renamed)'}]});
  assert.deepEqual([partial.body.status,partial.body.applied],['partial',false]);
  assert.deepEqual(partial.body.reasons,['courses_retired','operator_opt_in_required']);
  const stillThere=await state(req);
  assert.equal(stillThere.body.records.find(r=>r.ext_id==='EL001-1').status,'active','a refused batch retires nothing');

  const accepted=await sync(req,{sourceTime:hour(1),courses:[{code:'HS002',title:'Strategies for Academic Success (renamed)'}]},{acceptPartial:true});
  assert.deepEqual([accepted.body.status,accepted.body.applied],['partial',true]);
  const retired=await state(req);
  assert.equal(retired.body.records.find(r=>r.ext_id==='EL001-1').status,'retired');

  // With HS002 still on record, an export with no courses is a shrunken batch,
  // not an empty source: it would retire the last course, so it stays refused.
  const shrunken=await sync(req,{sourceTime:new Date().toISOString(),courses:[]});
  assert.deepEqual([shrunken.body.status,shrunken.body.applied],['partial',false]);
  assert.deepEqual(shrunken.body.reasons,['courses_retired','operator_opt_in_required']);
});

test('a malformed export is rejected without recording a sync',async t=>{
  const {req}=await harness(t);
  const bad=await sync(req,{sourceTime:'nope',courses:[]});
  assert.equal(bad.status,400);
  const view=await req('GET','bridge/sync?source=fixture');
  assert.deepEqual([view.body.status,view.body.stale],['unknown',true],'no connection is implied before a first sync');

  // A first export with no courses and nothing on record is a genuinely empty source.
  const empty=await sync(req,{sourceTime:new Date().toISOString(),courses:[]});
  assert.deepEqual([empty.body.status,empty.body.applied],['empty',false]);
  assert.deepEqual(empty.body.reasons,['no_observations','operator_opt_in_required']);
  const after=await req('GET','bridge/sync?source=fixture');
  assert.deepEqual([after.body.status,after.body.applied],['empty',false],'the refused attempt is still recorded and visible');

  // A fetch that produced no batch still records its failure, and a later good
  // batch is not blocked by it.
  for(const error of ['unauthorized','expired','rate_limited','unavailable']){
    const failed=await req('POST','bridge/sync',{source:'fixture',error},'master');
    assert.deepEqual([failed.body.status,failed.body.applied,failed.body.ok],[error,false,false]);
  }
  const refusedView=await req('GET','bridge/sync?source=fixture');
  assert.deepEqual([refusedView.body.status,refusedView.body.applied],['unavailable',false]);
  const recovered=await sync(req,{sourceTime:new Date().toISOString(),courses:[{code:'HS002',title:'Strategies for Academic Success'}]});
  assert.deepEqual([recovered.body.status,recovered.body.applied],['ok',true],'a failed attempt does not block a later good batch');
});

test('an accepted empty batch applies, and an oversized export is refused by the parser',async t=>{
  const {req}=await harness(t);
  const accepted=await sync(req,{sourceTime:new Date().toISOString(),courses:[]},{acceptEmpty:true});
  assert.deepEqual([accepted.body.status,accepted.body.applied],['empty',true]);

  const huge={sourceTime:new Date().toISOString(),courses:Array.from({length:60},(_,i)=>({code:`C${i}`,modules:Array.from({length:8},(_,m)=>({code:`M${m}`}))}))};
  const tooBig=await sync(req,huge);
  assert.equal(tooBig.status,400);
  assert.match(JSON.stringify(tooBig.body),/limit is 500/);
});

test('the USCI gate lets the same document through when the operator enables it',async t=>{
  const {req}=await harness(t,{DQ_USCI_BRIDGE:'1'});
  const synced=await req('POST','bridge/sync',{source:'usci',document:{sourceTime:new Date().toISOString(),courses:[{code:'HS002',title:'Strategies for Academic Success'}]}},'master');
  assert.deepEqual([synced.status,synced.body.status,synced.body.applied],[200,'ok',true]);
  const view=await req('GET','bridge/sync?source=usci');
  assert.deepEqual([view.body.status,view.body.applied],['ok',true]);
});
