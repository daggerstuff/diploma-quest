import {test} from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';
import {DatabaseSync} from 'node:sqlite';
import zlib from 'node:zlib';
const ROOT=path.resolve(import.meta.dirname,'..');
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
function freePort(){return new Promise(resolve=>{const s=net.createServer();s.listen(0,'127.0.0.1',()=>{const port=s.address().port;s.close(()=>resolve(port))})})}
const png=size=>Buffer.concat([Buffer.from('89504e470d0a1a0a','hex'),Buffer.alloc(size,0)]).toString('base64');
test('evidence uploads reject PDF active content and enforce the per-learner quota',async t=>{
  const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'dq-evidence-')),cookies={master:'',player:''};
  let child=null,base='';
  async function start(){
    const port=await freePort();base=`http://127.0.0.1:${port}`;
    child=spawn(process.execPath,['server.mjs'],{cwd:ROOT,env:{...process.env,PORT:String(port),DQ_DATA_DIR:tmp,DQ_EVIDENCE_QUOTA_BYTES:'16384'},stdio:'pipe'});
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
  // A complete, readable PDF with a page tree and xref, not just a magic-byte fixture.
  const validPdf=(()=>{
    const objects=['1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj','2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj','3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 200 200]>>endobj'];
    let out='%PDF-1.4\n';const offsets=[];
    for(const object of objects){offsets.push(out.length);out+=object+'\n'}
    const xref=out.length;
    out+='xref\n0 '+(objects.length+1)+'\n0000000000 65535 f \n';
    for(const offset of offsets)out+=String(offset).padStart(10,'0')+' 00000 n \n';
    out+='trailer<</Size '+(objects.length+1)+'/Root 1 0 R>>\nstartxref\n'+xref+'\n%%EOF';
    return Buffer.from(out).toString('base64');
  })();
  const jsPdf=Buffer.from('%PDF-1.4\n1 0 obj<</JavaScript (app.alert(1))>>\nendobj\n%%EOF').toString('base64');
  const hexJsPdf=Buffer.from('%PDF-1.4\n1 0 obj<</S /Java#53cript /J#53 (app.alert(1))>>\nendobj\n%%EOF').toString('base64');
  const launchPdf=Buffer.from('%PDF-1.4\n1 0 obj<</S /Launch /F (payload)>>\nendobj\n%%EOF').toString('base64');
  const linkPdf=Buffer.from('%PDF-1.4\n1 0 obj<</A<</S/URI/URI(https://school.example/launch/course)>>>>\nendobj\n%%EOF').toString('base64');
  const streamPdf=Buffer.from('%PDF-1.4\n1 0 obj<</Length 6>>\nstream\n(((((\nendstream\nendobj\n2 0 obj<</JavaScript (x)>>\nendobj\n%%EOF').toString('base64');
  const crCommentPdf=Buffer.from('%PDF-1.4\r% comment\r1 0 obj<</JavaScript (x)>>\r%%EOF').toString('base64');
  const nulPdf=Buffer.concat([Buffer.from('%PDF-1.4\n1 0 obj<</S /JavaScript'),Buffer.from([0]),Buffer.from('/JS'),Buffer.from([0]),Buffer.from('(x)>>\nendobj\n%%EOF')]).toString('base64');
  const trap='endstream(';
  const directBypass=Buffer.from(`%PDF-1.4\n1 0 obj<</Length ${trap.length}>>\nstream\n${trap}\nendstream\nendobj\n2 0 obj<</JavaScript (x)>>\nendobj\n%%EOF`).toString('base64');
  const indirectBypass=Buffer.from(`%PDF-1.4\n1 0 obj<</Length 3 0 R>>\nstream\n${trap}\nendstream\nendobj\n2 0 obj<</JavaScript (x)>>\nendobj\n3 0 obj\n${trap.length}\nendobj\n%%EOF`).toString('base64');
  const lyingLength=Buffer.from('%PDF-1.4\n1 0 obj<</Length 3>>\nstream\n(((((\nendstream\nendobj\n%%EOF').toString('base64');
  const cleanStream='BT (hello) Tj ET';
  const indirectCleanPdf=Buffer.from(`%PDF-1.4\n1 0 obj<</Length 5 0 R>>\nstream\n${cleanStream}\nendstream\nendobj\n5 0 obj\n${cleanStream.length}\nendobj\n%%EOF`).toString('base64');
  const revisedLengthPdf=Buffer.from(`%PDF-1.4\n1 0 obj<</Length 5 0 R>>\nstream\n${cleanStream}\nendstream\nendobj\n5 0 obj\n10\nendobj\n5 0 obj\n${cleanStream.length}\nendobj\n%%EOF`).toString('base64');
  const plusLengthPdf=Buffer.from(`%PDF-1.4\n1 0 obj<</Length 5 0 R>>\nstream\n${cleanStream}\nendstream\nendobj\n5 0 obj\n+${cleanStream.length}\nendobj\n%%EOF`).toString('base64');
  const commentLengthPdf=Buffer.from(`%PDF-1.4\n1 0 obj<</Length 5 0 R>>\nstream\n${cleanStream}\nendstream\nendobj\n5 0 obj\n% length follows\n${cleanStream.length}\nendobj\n%%EOF`).toString('base64');
  const commentedRefPdf=Buffer.from(`%PDF-1.4\n1 0 obj<</Length % note\n5 0 R>>\nstream\n${cleanStream}\nendstream\nendobj\n5 0 obj\n${cleanStream.length}\nendobj\n%%EOF`).toString('base64');
  const payloadText='BT (5 0 obj 17) Tj ET';
  const payloadObjTextPdf=Buffer.from(`%PDF-1.4\n5 0 obj\n${payloadText.length}\nendobj\n1 0 obj<</Length 5 0 R>>\nstream\n${payloadText}\nendstream\nendobj\n%%EOF`).toString('base64');
  const unresolvedLengthPdf=Buffer.from(`%PDF-1.4\n1 0 obj<</Length 9 0 R>>\nstream\n${cleanStream}\nendstream\nendobj\n%%EOF`).toString('base64');
  const missingLengthPdf=Buffer.from(`%PDF-1.4\n1 0 obj<<>>\nstream\n${cleanStream}\nendstream\nendobj\n%%EOF`).toString('base64');
  const manyCandidatesPdf=Buffer.from(`%PDF-1.4\n1 0 obj<</Length 5 0 R>>\nstream\n${cleanStream}\nendstream\nendobj\n${[16,1,2,3,4,5,6,7,8].map(value=>`5 0 obj\n${value}\nendobj`).join('\n')}\n%%EOF`).toString('base64');
  const decoys=Array.from({length:20},(_,index)=>`5 0 obj ${index+1}`).join(' ');
  const decoyText=`BT (${decoys}) Tj ET`;
  const manyDecoyPdf=Buffer.from(`%PDF-1.4\n5 0 obj\n${decoyText.length}\nendobj\n1 0 obj<</Length 5 0 R>>\nstream\n${decoyText}\nendstream\nendobj\n%%EOF`).toString('base64');
  const directPacked=zlib.deflateSync(Buffer.from(`5 0 ${cleanStream.length}`,'latin1'));
  const directPackedPdf=Buffer.concat([
    Buffer.from(`%PDF-1.5\n1 0 obj<</Length 5 0 R>>\nstream\n${cleanStream}\nendstream\nendobj\n10 0 obj<</Type/ObjStm/N 1/First 4/Length ${directPacked.length}/Filter/FlateDecode>>\nstream\n`,'latin1'),
    directPacked,
    Buffer.from('\nendstream\nendobj\n%%EOF','latin1')
  ]).toString('base64');
  const revisedPacked=zlib.deflateSync(Buffer.from(`5 0 ${cleanStream.length}`,'latin1'));
  const revisedObjStmLengthPdf=Buffer.concat([
    Buffer.from(`%PDF-1.5\n1 0 obj<</Length 5 0 R>>\nstream\n${cleanStream}\nendstream\nendobj\n6 0 obj\n${revisedPacked.length-3}\nendobj\n6 0 obj\n${revisedPacked.length}\nendobj\n10 0 obj<</Type/ObjStm/N 1/First 4/Length 6 0 R/Filter/FlateDecode>>\nstream\n`,'latin1'),
    revisedPacked,
    Buffer.from('\nendstream\nendobj\n%%EOF','latin1')
  ]).toString('base64');
  const benignObjStmBody='5 0 6 2 16<</S /URI (x)>>';
  const benignObjStmPacked=zlib.deflateSync(Buffer.from(benignObjStmBody,'latin1'));
  const benignObjStmPdf=Buffer.concat([
    Buffer.from(`%PDF-1.5\n1 0 obj<</Length 5 0 R>>\nstream\n${cleanStream}\nendstream\nendobj\n4 0 obj<</Type/Catalog/OpenAction 6 0 R>>\nendobj\n10 0 obj<</Type/ObjStm/N 2/First 8/Length ${benignObjStmPacked.length}/Filter/FlateDecode>>\nstream\n`,'latin1'),
    benignObjStmPacked,
    Buffer.from('\nendstream\nendobj\n%%EOF','latin1')
  ]).toString('base64');
  const activeObjStmBody='5 0 6 2 16<</S /JavaScript (x)>>';
  const activeObjStmPacked=zlib.deflateSync(Buffer.from(activeObjStmBody,'latin1'));
  const activeObjStmPdf=Buffer.concat([
    Buffer.from(`%PDF-1.5\n1 0 obj<</Length 5 0 R>>\nstream\n${cleanStream}\nendstream\nendobj\n4 0 obj<</Type/Catalog/OpenAction 6 0 R>>\nendobj\n10 0 obj<</Type/ObjStm/N 2/First 8/Length ${activeObjStmPacked.length}/Filter/FlateDecode>>\nstream\n`,'latin1'),
    activeObjStmPacked,
    Buffer.from('\nendstream\nendobj\n%%EOF','latin1')
  ]).toString('base64');
  // A readable PDF 1.5: page tree, catalog, an ObjStm holding object 5 = 16, and an xref stream.
  const packedLengthPdf=(()=>{
    const parts=[];let offset=0;const offsets={};
    const push=value=>{parts.push(Buffer.from(value,'latin1'));offset+=Buffer.byteLength(value,'latin1')};
    const addObject=(number,body)=>{offsets[number]=offset;push(`${number} 0 obj\n${body}\nendobj\n`)};
    push('%PDF-1.5\n');
    addObject(1,'<</Type/Page/Parent 3 0 R/MediaBox[0 0 200 200]/Contents 2 0 R>>');
    addObject(2,`<</Length 5 0 R>>\nstream\n${cleanStream}\nendstream`);
    addObject(3,'<</Type/Pages/Kids[1 0 R]/Count 1>>');
    addObject(4,'<</Type/Catalog/Pages 3 0 R/Length (one page)>>');
    const packed=zlib.deflateSync(Buffer.from(`5 0 ${cleanStream.length}`,'latin1'));
    addObject(6,String(packed.length));
    offsets[10]=offset;
    const longComment='% stream '+ 'note '.repeat(820) + '\n';
    push(`10 0 obj\n<</Type/ObjStm/N 1/First 4/Length 6 0 R/Filter/FlateDecode>>\n${longComment}stream\n`);
    parts.push(packed);offset+=packed.length;
    push('\nendstream\nendobj\n');
    const size=12,rows=Array.from({length:size},()=>[0,0,0]);
    rows[0]=[0,0,65535];
    for(const number of [1,2,3,4,6,10])rows[number]=[1,offsets[number],0];
    rows[5]=[2,10,0];
    offsets[11]=offset;
    rows[11]=[1,offsets[11],0];
    const raw=Buffer.alloc(size*7);let cursor=0;
    for(const [type,field2,field3] of rows){raw[cursor++]=type;raw.writeUInt32BE(field2,cursor);cursor+=4;raw.writeUInt16BE(field3,cursor);cursor+=2}
    const xref=zlib.deflateSync(raw);
    push(`11 0 obj\n<</Type/XRef/Size ${size}/W[1 4 2]/Index[0 ${size}]/Length ${xref.length}/Filter/FlateDecode/Root 4 0 R>>\nstream\n`);
    parts.push(xref);offset+=xref.length;
    push('\nendstream\nendobj\n');
    push(`startxref\n${offsets[11]}\n%%EOF`);
    return Buffer.concat(parts).toString('base64');
  })();
  const metadataLengthPdf=Buffer.from('%PDF-1.4\n1 0 obj<</Type/Catalog>>\nendobj\n2 0 obj<</Length (one page)>>\nendobj\ntrailer<</Root 1 0 R>>\n%%EOF').toString('base64');

  const payload='BT (PDF glossary: endstream and /JS) Tj ET';
  const benignStreamPdf=Buffer.from(`%PDF-1.4\n1 0 obj<</Length ${payload.length}>>\nstream\n${payload}\nendstream\nendobj\n%%EOF`).toString('base64');

  assert.equal((await upload(validPdf)).status,201,'a complete readable PDF is accepted');
  const active=await upload(jsPdf);
  assert.equal(active.status,400,'a PDF with a JavaScript action is refused');
  assert.match(active.body.error,/active content/);
  assert.equal((await upload(hexJsPdf)).status,400,'a PDF with hex-escaped action names is refused');
  assert.equal((await upload(launchPdf)).status,400,'a PDF with a launch action is refused');
  assert.equal((await upload(streamPdf)).status,400,'an unbalanced stream cannot hide a later action');
  assert.equal((await upload(crCommentPdf)).status,400,'a carriage-return comment does not hide an action');
  assert.equal((await upload(nulPdf)).status,400,'NUL-terminated action names are still refused');
  assert.equal((await upload(benignStreamPdf)).status,201,'benign stream text containing endstream and /JS is accepted');
  assert.equal((await upload(indirectCleanPdf)).status,201,'a clean stream with an indirect length is accepted');
  assert.equal((await upload(directBypass)).status,400,'a payload endstream does not end a declared stream');
  assert.equal((await upload(indirectBypass)).status,400,'an indirect /Length still bounds the stream');
  assert.equal((await upload(lyingLength)).status,400,'a length that misses the closing keyword is rejected');
  assert.equal((await upload(revisedLengthPdf)).status,201,'a revised length object uses its latest definition');
  assert.equal((await upload(plusLengthPdf)).status,201,'a plus-signed length is accepted');
  assert.equal((await upload(commentLengthPdf)).status,201,'a commented length object is accepted');
  assert.equal((await upload(commentedRefPdf)).status,201,'a comment before an indirect reference is accepted');
  assert.equal((await upload(payloadObjTextPdf)).status,201,'object-like text inside a stream does not shadow the real length');
  assert.equal((await upload(unresolvedLengthPdf)).status,400,'an unresolved indirect length is refused');
  assert.equal((await upload(missingLengthPdf)).status,400,'a stream without a length is refused');
  assert.equal((await upload(manyCandidatesPdf)).status,201,'several candidate lengths still resolve');
  assert.equal((await upload(manyDecoyPdf)).status,201,'payload text adds candidates without blocking the real length');
  assert.equal((await upload(packedLengthPdf)).status,201,'a length packed in a compressed object stream is resolved');
  assert.equal((await upload(activeObjStmPdf)).status,400,'an active dictionary packed in an object stream is refused');
  assert.equal((await upload(directPackedPdf)).status,201,'a direct ObjStm length is accepted');
  assert.equal((await upload(benignObjStmPdf)).status,201,'the same packed layout without an action is accepted');
  assert.equal((await upload(revisedObjStmLengthPdf)).status,201,'a revised indirect ObjStm length is tried until it inflates');
  assert.equal((await upload(metadataLengthPdf)).status,201,'a /Length metadata field is not a stream length');

  assert.equal((await upload(linkPdf)).status,201,'a literal URL containing /launch/ is not an action');
  assert.equal((await evidence()).length,16,'the refused PDFs write no row');
  assert.equal(files(),16,'the refused PDFs write no file');

  assert.equal((await upload(png(1500))).status,201,'the first large file fits the 8 KB quota');
  assert.equal((await upload(png(1500))).status,201,'the second large file still fits');
  const over=await upload(png(13000));
  assert.equal(over.status,409,'the next file would exceed the quota');
  assert.match(over.body.error,/Evidence storage is full/);
  assert.equal((await evidence()).length,18,'the over-quota upload writes no row');
  assert.equal(files(),18,'the over-quota upload writes no file');

  const db=new DatabaseSync(path.join(tmp,'quest.sqlite'));
  const pid=db.prepare('SELECT id FROM players LIMIT 1').get().id;
  assert.equal(db.prepare('SELECT COUNT(*) n FROM evidence_bytes').get().n,18,'every accepted file is sized');
  // A rollback release writes the old 12-value row and its own file, with no size row.
  fs.writeFileSync(path.join(tmp,'evidence','rollback.png'),Buffer.alloc(4000,0));
  db.prepare('INSERT INTO evidence VALUES(?,?,?,?,?,?,?,?,?,?,?,?)').run('rollback-row',pid,'HS002','completed','','manual','rollback.png','deadbeef','pending',null,null,new Date().toISOString());
  assert.equal(db.prepare('SELECT COUNT(*) n FROM evidence_bytes').get().n,18,'the rollback row has no size yet');
  db.close();

  await stop();await start();
  const db2=new DatabaseSync(path.join(tmp,'quest.sqlite'));
  assert.equal(db2.prepare('SELECT COUNT(*) n FROM evidence_bytes').get().n,19,'the restart backfills the rollback attachment size');
  db2.close();
  assert.equal((await upload(png(10000))).status,409,'a rolled-back attachment counts toward the quota after redeploy');

  const db3=new DatabaseSync(path.join(tmp,'quest.sqlite'));
  db3.exec("CREATE TRIGGER fail_sizes BEFORE INSERT ON evidence_bytes BEGIN SELECT RAISE(ABORT,'disk full'); END");
  db3.close();
  const failed=await upload(png(500));
  assert.ok(failed.status>=500,'a failed size write aborts the upload');
  assert.equal((await evidence()).length,19,'the evidence row rolls back with the size row');
  assert.equal(files(),19,'the attachment is removed when the transaction fails');
  const db4=new DatabaseSync(path.join(tmp,'quest.sqlite'));
  db4.exec('DROP TRIGGER fail_sizes');
  db4.close();

  assert.equal((await req('POST','evidence',{course_id:'HS002',status:'completed',source:'manual',file:png(20)},'player-nope')).status,401,'an anonymous upload is refused');
});


test('a large benign image stream scans without stalling',async t=>{
  const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'dq-evidence-perf-')),port=await freePort();
  const child=spawn(process.execPath,['server.mjs'],{cwd:ROOT,env:{...process.env,PORT:String(port),DQ_DATA_DIR:tmp,DQ_EVIDENCE_QUOTA_BYTES:'1048576'},stdio:'pipe'});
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
  // A flat image region can read as one long digit run; the object index must not retry it per byte.
  const digits='9'.repeat(256*1024);
  const file=Buffer.from(`%PDF-1.4\n1 0 obj<</Length ${digits.length}>>\nstream\n${digits}\nendstream\nendobj\n%%EOF`).toString('base64');
  let timer;
  const upload=await Promise.race([
    req('POST','evidence',{course_id:'HS002',status:'completed',source:'portal_screenshot',file},'player'),
    new Promise((_,reject)=>{timer=setTimeout(()=>reject(new Error('the PDF scan exceeded 5 s')),5000)})
  ]).finally(()=>clearTimeout(timer));
  assert.equal(upload.status,201,'a large digit-heavy image stream is accepted');
  const comment='% '+'note '.repeat(2000)+'\n';
  const clean='BT (hi) Tj ET';
  const commented=Buffer.from(`%PDF-1.4\n1 0 obj<</Length 5 0 R>>\nstream\n${clean}\nendstream\nendobj\n5 0 obj\n${comment}${clean.length}\nendobj\n%%EOF`).toString('base64');
  const withComment=await req('POST','evidence',{course_id:'HS002',status:'completed',source:'portal_screenshot',file:commented},'player');
  assert.equal(withComment.status,201,'a 10 KB legal comment before the length is accepted');
});
