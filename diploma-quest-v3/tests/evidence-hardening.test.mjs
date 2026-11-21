import {test} from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';
const ROOT=path.resolve(import.meta.dirname,'..');
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
function freePort(){return new Promise(resolve=>{const s=net.createServer();s.listen(0,'127.0.0.1',()=>{const port=s.address().port;s.close(()=>resolve(port))})})}
const png=size=>Buffer.concat([Buffer.from('89504e470d0a1a0a','hex'),Buffer.alloc(size,0)]).toString('base64');
test('evidence uploads reject PDF active content and enforce the per-learner quota',async t=>{
  const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'dq-evidence-')),port=await freePort();
  const child=spawn(process.execPath,['server.mjs'],{cwd:ROOT,env:{...process.env,PORT:String(port),DQ_DATA_DIR:tmp,DQ_EVIDENCE_QUOTA_BYTES:'2048'},stdio:'pipe'});
  t.after(()=>{child.kill();fs.rmSync(tmp,{recursive:true,force:true})});
  const base=`http://127.0.0.1:${port}`,cookies={master:'',player:''};
  async function req(method,reqPath,payload,who='master'){
    const r=await fetch(base+'/api/'+reqPath,{method,headers:{...(payload===undefined?{}:{'Content-Type':'application/json'}),...(cookies[who]?{Cookie:cookies[who]}:{})},body:payload===undefined?undefined:JSON.stringify(payload)});
    const set=r.headers.get('set-cookie');if(set)cookies[who]=set.split(';')[0];const j=await r.json();return {status:r.status,body:j};
  }
  let started=false;for(let i=0;i<100;i++){try{const r=await fetch(base+'/api/bootstrap');if(r.ok){started=true;break}}catch{}await sleep(35)}assert.ok(started,'server started');
  assert.equal((await req('POST','setup',{username:'master',password:'strong-password-1234'})).status,201);
  const invitation=(await req('POST','invite',{})).body.invite;
  assert.equal((await req('POST','register',{invite:invitation,name:'Tailer',username:'tailer',password:'player-strong-password'},'player')).status,201);
  const evidence=async()=>(await req('GET','state',undefined,'player')).body.evidence;
  const files=()=>fs.readdirSync(path.join(tmp,'evidence')).length;
  const upload=file=>req('POST','evidence',{course_id:'HS002',status:'completed',grade:'90%',source:'portal_screenshot',file},'player');
  const cleanPdf=Buffer.from('%PDF-1.4\n1 0 obj<<>>endobj\n%%EOF').toString('base64');
  const jsPdf=Buffer.from('%PDF-1.4\n1 0 obj<</JavaScript (app.alert(1))>>\nendobj\n%%EOF').toString('base64');

  assert.equal((await upload(cleanPdf)).status,201,'a plain PDF is accepted');
  const active=await upload(jsPdf);
  assert.equal(active.status,400,'a PDF with a JavaScript action is refused');
  assert.match(active.body.error,/active content/);
  assert.equal((await evidence()).length,1,'the refused PDF writes no row');
  assert.equal(files(),1,'the refused PDF writes no file');

  assert.equal((await upload(png(1500))).status,201,'the first file fits the 2 KB quota');
  const over=await upload(png(1500));
  assert.equal(over.status,409,'the next file would exceed the quota');
  assert.match(over.body.error,/Evidence storage is full/);
  assert.equal((await evidence()).length,2,'the over-quota upload writes no row');
  assert.equal(files(),2,'the over-quota upload writes no file');

  assert.equal((await req('POST','evidence',{course_id:'HS002',status:'completed',source:'manual',file:png(20)},'player-nope')).status,401,'an anonymous upload is refused');
});
