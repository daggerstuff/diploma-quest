import {test} from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';
import {DatabaseSync} from 'node:sqlite';
const ROOT=path.resolve(import.meta.dirname,'..');
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
function freePort(){return new Promise(resolve=>{const s=net.createServer();s.listen(0,'127.0.0.1',()=>{const port=s.address().port;s.close(()=>resolve(port))})})}
const png=size=>Buffer.concat([Buffer.from('89504e470d0a1a0a','hex'),Buffer.alloc(size,0)]).toString('base64');
test('evidence uploads reject PDF active content and enforce the per-learner quota',async t=>{
  const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'dq-evidence-')),cookies={master:'',player:''};
  let child=null,base='';
  async function start(){
    const port=await freePort();base=`http://127.0.0.1:${port}`;
    child=spawn(process.execPath,['server.mjs'],{cwd:ROOT,env:{...process.env,PORT:String(port),DQ_DATA_DIR:tmp,DQ_EVIDENCE_QUOTA_BYTES:'4096'},stdio:'pipe'});
    let started=false;for(let i=0;i<100;i++){try{const r=await fetch(base+'/api/bootstrap');if(r.ok){started=true;break}}catch{}await sleep(35)}
    assert.ok(started,'server started');
  }
  async function stop(){
    if(!child)return;
    const proc=child;child=null;
    await new Promise(resolve=>{
      if(proc.exitCode!==null||proc.signalCode!==null){resolve();return}
      const timer=setTimeout(resolve,2000);
      proc.once('exit',()=>{clearTimeout(timer);resolve()});
      proc.kill();
    });
  }
  t.after(async()=>{await stop();fs.rmSync(tmp,{recursive:true,force:true})});
  async function req(method,reqPath,payload,who='master'){
    const r=await fetch(base+'/api/'+reqPath,{method,headers:{...(payload===undefined?{}:{'Content-Type':'application/json'}),...(cookies[who]?{Cookie:cookies[who]}:{})},body:payload===undefined?undefined:JSON.stringify(payload)});
    const set=r.headers.get('set-cookie');if(set)cookies[who]=set.split(';')[0];const j=await r.json();return {status:r.status,body:j};
  }
  await start();
  assert.equal((await req('POST','setup',{username:'master',password:'strong-password-1234'})).status,201);
  const invitation=(await req('POST','invite',{})).body.invite;
  assert.equal((await req('POST','register',{invite:invitation,name:'Tailer',username:'tailer',password:'player-strong-password'},'player')).status,201);
  const evidence=async()=>(await req('GET','state',undefined,'player')).body.evidence;
  const files=()=>fs.readdirSync(path.join(tmp,'evidence')).length;
  const upload=file=>req('POST','evidence',{course_id:'HS002',status:'completed',grade:'90%',source:'portal_screenshot',file},'player');
  const cleanPdf=Buffer.from('%PDF-1.4\n1 0 obj<<>>endobj\n%%EOF').toString('base64');
  const jsPdf=Buffer.from('%PDF-1.4\n1 0 obj<</JavaScript (app.alert(1))>>\nendobj\n%%EOF').toString('base64');
  const hexJsPdf=Buffer.from('%PDF-1.4\n1 0 obj<</S /Java#53cript /J#53 (app.alert(1))>>\nendobj\n%%EOF').toString('base64');
  const launchPdf=Buffer.from('%PDF-1.4\n1 0 obj<</S /Launch /F (payload)>>\nendobj\n%%EOF').toString('base64');
  const linkPdf=Buffer.from('%PDF-1.4\n1 0 obj<</A<</S/URI/URI(https://school.example/launch/course)>>>>\nendobj\n%%EOF').toString('base64');
  const streamPdf=Buffer.from('%PDF-1.4\n1 0 obj<</Length 6>>\nstream\n(((((\nendstream\nendobj\n2 0 obj<</JavaScript (x)>>\nendobj\n%%EOF').toString('base64');
  const crCommentPdf=Buffer.from('%PDF-1.4\r% comment\r1 0 obj<</JavaScript (x)>>\r%%EOF').toString('base64');
  const nulPdf=Buffer.concat([Buffer.from('%PDF-1.4\n1 0 obj<</S /JavaScript'),Buffer.from([0]),Buffer.from('/JS'),Buffer.from([0]),Buffer.from('(x)>>\nendobj\n%%EOF')]).toString('base64');
  const payload='BT (PDF glossary: endstream and /JS) Tj ET';
  const benignStreamPdf=Buffer.from(`%PDF-1.4\n1 0 obj<</Length ${payload.length}>>\nstream\n${payload}\nendstream\nendobj\n%%EOF`).toString('base64');

  assert.equal((await upload(cleanPdf)).status,201,'a plain PDF is accepted');
  const active=await upload(jsPdf);
  assert.equal(active.status,400,'a PDF with a JavaScript action is refused');
  assert.match(active.body.error,/active content/);
  assert.equal((await upload(hexJsPdf)).status,400,'a PDF with hex-escaped action names is refused');
  assert.equal((await upload(launchPdf)).status,400,'a PDF with a launch action is refused');
  assert.equal((await upload(streamPdf)).status,400,'an unbalanced stream cannot hide a later action');
  assert.equal((await upload(crCommentPdf)).status,400,'a carriage-return comment does not hide an action');
  assert.equal((await upload(nulPdf)).status,400,'NUL-terminated action names are still refused');
  assert.equal((await upload(benignStreamPdf)).status,201,'benign stream text containing endstream and /JS is accepted');
  assert.equal((await upload(linkPdf)).status,201,'a literal URL containing /launch/ is not an action');
  assert.equal((await evidence()).length,3,'the refused PDFs write no row');
  assert.equal(files(),3,'the refused PDFs write no file');

  assert.equal((await upload(png(1500))).status,201,'the first large file fits the 4 KB quota');
  assert.equal((await upload(png(1500))).status,201,'the second large file still fits');
  const over=await upload(png(1500));
  assert.equal(over.status,409,'the next file would exceed the quota');
  assert.match(over.body.error,/Evidence storage is full/);
  assert.equal((await evidence()).length,5,'the over-quota upload writes no row');
  assert.equal(files(),5,'the over-quota upload writes no file');

  const db=new DatabaseSync(path.join(tmp,'quest.sqlite'));
  const pid=db.prepare('SELECT id FROM players LIMIT 1').get().id;
  assert.equal(db.prepare('SELECT COUNT(*) n FROM evidence_bytes').get().n,5,'every accepted file is sized');
  // A rollback release writes the old 12-value row and its own file, with no size row.
  fs.writeFileSync(path.join(tmp,'evidence','rollback.png'),Buffer.alloc(400,0));
  db.prepare('INSERT INTO evidence VALUES(?,?,?,?,?,?,?,?,?,?,?,?)').run('rollback-row',pid,'HS002','completed','','manual','rollback.png','deadbeef','pending',null,null,new Date().toISOString());
  assert.equal(db.prepare('SELECT COUNT(*) n FROM evidence_bytes').get().n,5,'the rollback row has no size yet');
  db.close();

  await stop();await start();
  const db2=new DatabaseSync(path.join(tmp,'quest.sqlite'));
  assert.equal(db2.prepare('SELECT COUNT(*) n FROM evidence_bytes').get().n,6,'the restart backfills the rollback attachment size');
  db2.close();
  assert.equal((await upload(png(600))).status,409,'a rolled-back attachment counts toward the quota after redeploy');

  const db3=new DatabaseSync(path.join(tmp,'quest.sqlite'));
  db3.exec("CREATE TRIGGER fail_sizes BEFORE INSERT ON evidence_bytes BEGIN SELECT RAISE(ABORT,'disk full'); END");
  db3.close();
  const failed=await upload(png(400));
  assert.ok(failed.status>=500,'a failed size write aborts the upload');
  assert.equal((await evidence()).length,6,'the evidence row rolls back with the size row');
  assert.equal(files(),6,'the attachment is removed when the transaction fails');
  const db4=new DatabaseSync(path.join(tmp,'quest.sqlite'));
  db4.exec('DROP TRIGGER fail_sizes');
  db4.close();

  assert.equal((await req('POST','evidence',{course_id:'HS002',status:'completed',source:'manual',file:png(20)},'player-nope')).status,401,'an anonymous upload is refused');
});
