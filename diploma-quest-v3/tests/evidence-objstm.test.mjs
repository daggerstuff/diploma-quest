import {test} from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';
import zlib from 'node:zlib';
const ROOT=path.resolve(import.meta.dirname,'..');
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
function freePort(){return new Promise(resolve=>{const s=net.createServer();s.listen(0,'127.0.0.1',()=>{const port=s.address().port;s.close(()=>resolve(port))})})}
test('decoded object streams are scanned for active names',async t=>{
  const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'dq-objstm-')),port=await freePort();
  const child=spawn(process.execPath,['server.mjs'],{cwd:ROOT,env:{...process.env,PORT:String(port),DQ_DATA_DIR:tmp},stdio:'pipe'});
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
  const upload=file=>req('POST','evidence',{course_id:'HS002',status:'completed',grade:'90%',source:'portal_screenshot',file},'player');
  const clean='BT (hello) Tj ET';
  const withObjStm=body=>{
    const packed=zlib.deflateSync(Buffer.from(body,'latin1'));
    return Buffer.concat([
      Buffer.from(`%PDF-1.5\n1 0 obj<</Length ${clean.length}>>\nstream\n${clean}\nendstream\nendobj\n4 0 obj<</Type/Catalog/OpenAction 6 0 R>>\nendobj\n10 0 obj<</Type/ObjStm/N 2/First 8/Length ${packed.length}/Filter/FlateDecode>>\nstream\n`,'latin1'),
      packed,
      Buffer.from('\nendstream\nendobj\n%%EOF','latin1')
    ]).toString('base64');
  };
  const active=withObjStm('5 0 6 2 16<</S /JavaScript (x)>>');
  const benign=withObjStm('5 0 6 2 16<</S /URI (x)>>');
  const unresolved=Buffer.from(`%PDF-1.5\n1 0 obj<</Length 9 0 R>>\nstream\n${clean}\nendstream\nendobj\n%%EOF`,'latin1').toString('base64');

  const refused=await upload(active);
  assert.equal(refused.status,400,'an action packed in an object stream is refused');
  assert.match(refused.body.error,/active content/);
  assert.equal((await upload(benign)).status,201,'the same object stream without an action is accepted');
  assert.equal((await upload(unresolved)).status,400,'an unresolved packed length still fails closed');
  assert.equal((await req('POST','evidence',{course_id:'HS002',status:'completed',source:'manual',file:benign},'player-nope')).status,401,'an anonymous upload is refused');
});
