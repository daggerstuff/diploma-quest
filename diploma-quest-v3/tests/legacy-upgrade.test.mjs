import {test} from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';
import crypto from 'node:crypto';
import {DatabaseSync} from 'node:sqlite';
const ROOT=path.resolve(import.meta.dirname,'..');
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
function freePort(){return new Promise(resolve=>{const s=net.createServer();s.listen(0,'127.0.0.1',()=>{const port=s.address().port;s.close(()=>resolve(port))})})}
test('a pre-split raid can still be finished and banked after migration',async t=>{
  const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'dq-legacy-raid-')),token='legacy-session-token';
  const legacy=new DatabaseSync(path.join(tmp,'quest.sqlite'));
  legacy.exec(`CREATE TABLE users(id TEXT PRIMARY KEY,username TEXT UNIQUE NOT NULL,hash TEXT NOT NULL,role TEXT NOT NULL,created TEXT NOT NULL);
CREATE TABLE sessions(id_hash TEXT PRIMARY KEY,user_id TEXT NOT NULL REFERENCES users(id),expires INTEGER NOT NULL);
CREATE TABLE players(id TEXT PRIMARY KEY,user_id TEXT UNIQUE NOT NULL REFERENCES users(id),name TEXT NOT NULL,avatar TEXT NOT NULL DEFAULT '🦊');
CREATE TABLE casino(player_id TEXT PRIMARY KEY REFERENCES players(id),spins INTEGER NOT NULL DEFAULT 5,synced_at TEXT NOT NULL,shields INTEGER NOT NULL DEFAULT 0,rival_index INTEGER NOT NULL DEFAULT 0,rival_hp INTEGER NOT NULL DEFAULT 3,week TEXT NOT NULL DEFAULT '',week_coins INTEGER NOT NULL DEFAULT 0,raid_loots TEXT NOT NULL DEFAULT '[]',raid_mask INTEGER NOT NULL DEFAULT 0)`);
  legacy.prepare('INSERT INTO users VALUES(?,?,?,?,?)').run('legacy-user','legacy','salt:hash','player',new Date().toISOString());
  legacy.prepare('INSERT INTO players VALUES(?,?,?,?)').run('legacy-player','legacy-user','Legacy','🦊');
  legacy.prepare('INSERT INTO sessions VALUES(?,?,?)').run(crypto.createHash('sha256').update(token).digest('hex'),'legacy-user',Date.now()+3600000);
  // Two holes already dug before the raid learned to keep a settleable identifier.
  legacy.prepare('INSERT INTO casino(player_id,spins,synced_at,raid_loots,raid_mask,week) VALUES(?,?,?,?,?,?)').run('legacy-player',3,new Date().toISOString(),'[4,4,4,0]',3,'');
  legacy.close();
  const port=await freePort();
  const child=spawn(process.execPath,['server.mjs'],{cwd:ROOT,env:{...process.env,PORT:String(port),DQ_DATA_DIR:tmp,DQ_CASINO_TEST:'1'},stdio:'pipe'});
  t.after(()=>{child.kill();fs.rmSync(tmp,{recursive:true,force:true})});
  const base=`http://127.0.0.1:${port}`;
  async function req(method,reqPath,payload){
    const r=await fetch(base+'/api/'+reqPath,{method,headers:{...(payload===undefined?{}:{'Content-Type':'application/json'}),Cookie:'dq_session='+token},body:payload===undefined?undefined:JSON.stringify(payload)});
    return {status:r.status,body:await r.json()};
  }
  let started=false;for(let i=0;i<100;i++){try{const r=await fetch(base+'/api/bootstrap');if(r.ok){started=true;break}}catch{}await sleep(35)}assert.ok(started,'server started');
  assert.equal((await req('GET','state')).body.player.id,'legacy-player','the migrated player signs in');

  const dig=await req('POST','casino/dig',{hole:2});
  assert.equal(dig.status,201,'the migrated raid accepts its third dig');
  assert.equal(dig.body.done,true);
  assert.equal(dig.body.bank,4,'the final dig holds its loot');
  const banked=await req('POST','casino/gamble',{risk:false});
  assert.equal(banked.status,201,'a pre-split raid can still be settled');
  assert.equal(banked.body.payout,4);
  const state=(await req('GET','state')).body;
  assert.ok(state.activities.some(activity=>activity.kind==='raid'&&activity.ref.endsWith(':pre-split')),'the settled raid is recorded against a stable identifier');
  assert.equal((await req('POST','casino/spin',{forceReels:['energy','bag','bag']})).status,201,'spins resume after settling');
});
test('a legacy redemption deficit is frozen before new study earnings can hide it',async t=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'dq-legacy-wallet-'));
  const legacy=new DatabaseSync(path.join(dir,'quest.sqlite'));
  legacy.exec(`CREATE TABLE users(id TEXT PRIMARY KEY,username TEXT UNIQUE NOT NULL,hash TEXT NOT NULL,role TEXT NOT NULL,created TEXT NOT NULL);
CREATE TABLE players(id TEXT PRIMARY KEY,user_id TEXT UNIQUE NOT NULL REFERENCES users(id),name TEXT NOT NULL,avatar TEXT NOT NULL DEFAULT '🦊');
CREATE TABLE ledger(id TEXT PRIMARY KEY,player_id TEXT NOT NULL REFERENCES players(id),kind TEXT NOT NULL,coins INTEGER NOT NULL,amount_cents INTEGER NOT NULL DEFAULT 0,detail TEXT NOT NULL,created TEXT NOT NULL)`);
  legacy.prepare('INSERT INTO users VALUES(?,?,?,?,?)').run('u-p1','legacy-1','salt:hash','player','2026-11-20');
  legacy.prepare('INSERT INTO players VALUES(?,?,?,?)').run('p1','u-p1','Casino Saver','🦊');
  const ledger=(pid,kind,coins)=>legacy.prepare('INSERT INTO ledger VALUES(?,?,?,?,?,?,?)').run(crypto.randomUUID(),pid,kind,coins,0,kind,'2026-11-20');
  ledger('p1','casino',60);
  ledger('p1','redeem',-40);
  legacy.close();
  process.env.DQ_TEST='1';process.env.DQ_DATA_DIR=dir;
  const {db,account}=await import('../server.mjs?legacy-deficit');
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  // Study coins can arrive before the first balance read; they must not shrink the frozen hole.
  db.prepare('INSERT INTO ledger VALUES(?,?,?,?,?,?,?)').run(crypto.randomUUID(),'p1','earn',25,0,'earn: early','2026-11-20');
  let wallet=account('p1');
  assert.equal(wallet.studyCoins,25,'early study earnings stay redeemable');
  assert.equal(wallet.arcadeCoins,20,'the pre-split hole is charged to the arcade wallet once');
  assert.equal(wallet.coins,45);
  wallet=account('p1');
  assert.equal(wallet.studyCoins,25,'a second read does not reclassify anything');
  assert.equal(wallet.arcadeCoins,20);
  db.close();
});
