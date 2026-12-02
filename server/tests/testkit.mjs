import {spawn} from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import {setTimeout as sleep} from 'node:timers/promises';

export const ROOT=path.resolve(import.meta.dirname,'..');

function freePort(){
  return new Promise((resolve,reject)=>{
    const server=net.createServer();
    server.once('error',reject);
    server.listen(0,'127.0.0.1',()=>{
      const port=server.address().port;
      server.close(()=>resolve(port));
    });
  });
}

// One spawn + readiness probe. `ready` is only true when this child's own listen
// announcement was seen on stdout AND /api/bootstrap answers: server.mjs prints
// "Diploma Quest v3 http://..." from the listen() callback, so the line proves this
// process bound the port and the HTTP answer cannot come from a foreign server that
// won the freePort() probe-then-bind race.
async function attempt(dir,{port,env:extraEnv,args,readyAttempts,readyDelay,onOutput,output}){
  const child=spawn(process.execPath,[...args,'server.mjs'],{
    cwd:ROOT,
    env:{...process.env,PORT:String(port),DQ_DATA_DIR:dir,...extraEnv},
    stdio:'pipe'
  });
  const tap=(chunk,which)=>{const s=String(chunk);output.push(s);onOutput?.(s,which)};
  let exited=false,exitInfo='',stdoutTail='',sawReadyLine=false;
  child.once('exit',(code,signal)=>{exited=true;exitInfo=`exit code ${code ?? signal}`});
  child.once('error',error=>{exited=true;exitInfo=error.message});
  child.stdout.on('data',chunk=>{
    const s=String(chunk);
    stdoutTail=(stdoutTail+s).slice(-400);
    if(!sawReadyLine&&stdoutTail.includes('Diploma Quest v3 http://'))sawReadyLine=true;
    tap(s,'stdout');
  });
  child.stderr.on('data',chunk=>tap(chunk,'stderr'));
  const base=`http://127.0.0.1:${port}`;
  let ready=false;
  for(let i=0;i<readyAttempts;i++){
    if(exited)break;
    if(sawReadyLine){
      try{const r=await fetch(base+'/api/bootstrap');if(r.ok){ready=true;break}}catch{}
    }
    await sleep(readyDelay);
  }
  return {child,port,base,ready,exited,exitInfo,output};
}

async function stopChild(child){
  if(!child||child.exitCode!==null||child.signalCode!==null)return;
  child.kill();
  await Promise.race([
    new Promise(resolve=>child.once('exit',resolve)),
    sleep(2000)
  ]);
}

// A second process reading the server's live WAL database can briefly see a
// snapshot from just before the writer's latest commit becomes visible to new
// readers; the rows are already durable, so poll the lookup instead of trusting
// one instant read (same pattern as the coalescing poll in notifications.test.mjs).
export async function waitFor(fn,what='row'){
  for(let i=0;i<120;i++){const v=fn();if(v)return v;await sleep(25)}
  throw new Error(`timed out waiting for ${what}`);
}

// Spawn server.mjs on a fresh free port and wait until it provably owns it.
// A child that exits before answering (e.g. EADDRINUSE after losing the
// probe-then-bind race) is retried on another fresh port; a child that stays up
// owns its port by definition. Pass `port` for a fixed bind (browser tests'
// DQ_BROWSER_PORT): one attempt, and an early exit fails loudly instead of
// talking to whatever else holds the port. `env` may be an object or a function
// of the data dir, for values like DQ_APK_DIR that live inside it.
// `t.after` kills the server and removes the temp dir; pass no `t` and manage
// both yourself. The returned `srv.restart(extraEnv)` kills and respawns on the
// same port and data dir - the same proof applies, so a respawn can never
// silently attach to a foreign server either.
export async function startServer(t,{prefix='dq-test-',env={},args=[],port,tries=5,readyAttempts=150,readyDelay=40,tmp,onOutput}={}){
  const ownsTmp=!tmp;
  const dir=tmp||fs.mkdtempSync(path.join(os.tmpdir(),prefix));
  const resolveEnv=dir2=>typeof env==='function'?env(dir2):env;
  const output=[];
  const attempts=port===undefined?tries:1;
  let lastError='';
  for(let i=0;i<attempts;i++){
    const chosen=port===undefined?await freePort():port;
    const a=await attempt(dir,{port:chosen,env:resolveEnv(dir),args,readyAttempts,readyDelay,onOutput,output});
    if(a.ready&&!a.exited){
      const srv={child:a.child,port:a.port,base:a.base,tmp:dir,output};
      srv.kill=()=>srv.child.kill();
      srv.restart=async({env:restartEnv={},tmp:restartDir}={})=>{
        await stopChild(srv.child);
        const nextDir=restartDir||dir;
        let last='';
        for(let r=0;r<tries;r++){
          const b=await attempt(nextDir,{port:srv.port,env:{...resolveEnv(nextDir),...restartEnv},args,readyAttempts,readyDelay,onOutput,output});
          if(b.ready&&!b.exited){srv.child=b.child;srv.tmp=nextDir;return srv}
          last=b.exited?`server ${b.exitInfo} before answering`:'server did not answer /api/bootstrap';
          await stopChild(b.child);
        }
        throw new Error(`startServer restart: ${last} (${tries} attempts)`);
      };
      if(t)t.after(async()=>{await stopChild(srv.child);if(ownsTmp)fs.rmSync(dir,{recursive:true,force:true})});
      return srv;
    }
    lastError=a.exited?`server ${a.exitInfo} before answering`:'server did not answer /api/bootstrap';
    await stopChild(a.child);
  }
  if(ownsTmp)fs.rmSync(dir,{recursive:true,force:true});
  throw new Error(`startServer: ${lastError} (${attempts} attempt${attempts===1?'':'s'})`);
}
