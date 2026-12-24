import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import {DatabaseSync} from 'node:sqlite';
import {startServer} from './testkit.mjs';

// A database written before the unified machine must still boot, report its stale raid
// columns as inert data, and let the player keep using the casino.
test('a pre-unification casino row survives the upgrade and plays on the unified machine',async t=>{
  const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'dq-legacy-casino-'));
  const token='legacy-session-token';
  const legacy=new DatabaseSync(path.join(tmp,'quest.sqlite'));
  legacy.exec(`CREATE TABLE users(id TEXT PRIMARY KEY,username TEXT UNIQUE NOT NULL,hash TEXT NOT NULL,role TEXT NOT NULL,created TEXT NOT NULL);
CREATE TABLE sessions(id_hash TEXT PRIMARY KEY,user_id TEXT NOT NULL REFERENCES users(id),expires INTEGER NOT NULL);
CREATE TABLE players(id TEXT PRIMARY KEY,user_id TEXT UNIQUE NOT NULL REFERENCES users(id),name TEXT NOT NULL,avatar TEXT NOT NULL DEFAULT '🦊');
CREATE TABLE casino(player_id TEXT PRIMARY KEY REFERENCES players(id),spins INTEGER NOT NULL DEFAULT 5,synced_at TEXT NOT NULL,shields INTEGER NOT NULL DEFAULT 0,rival_index INTEGER NOT NULL DEFAULT 0,rival_hp INTEGER NOT NULL DEFAULT 3,week TEXT NOT NULL DEFAULT '',week_coins INTEGER NOT NULL DEFAULT 0,raid_loots TEXT NOT NULL DEFAULT '[]',raid_mask INTEGER NOT NULL DEFAULT 0,raid_trap INTEGER NOT NULL DEFAULT -1,raid_id TEXT NOT NULL DEFAULT '',raid_bank INTEGER NOT NULL DEFAULT 0,cycles INTEGER NOT NULL DEFAULT 0)`);
  legacy.prepare('INSERT INTO users VALUES(?,?,?,?,?)').run('legacy-user','legacy','salt:hash','player',new Date().toISOString());
  legacy.prepare('INSERT INTO players VALUES(?,?,?,?)').run('legacy-player','legacy-user','Legacy','🦊');
  legacy.prepare('INSERT INTO sessions VALUES(?,?,?)').run(crypto.createHash('sha256').update(token).digest('hex'),'legacy-user',Date.now()+3600000);
  legacy.prepare('INSERT INTO casino(player_id,spins,synced_at,raid_loots,raid_mask,raid_bank,week) VALUES(?,?,?,?,?,?,?)').run('legacy-player',3,new Date().toISOString(),'[4,4,4,0]',3,12,'');
  legacy.close();
  const srv=await startServer(t,{prefix:'dq-legacy-casino-',tmp,env:{DQ_CASINO_TEST:'1'}});
  t.after(()=>fs.rmSync(tmp,{recursive:true,force:true}));
  const {base}=srv;
  async function req(method,reqPath,payload){
    const r=await fetch(base+'/api/'+reqPath,{method,headers:{...(payload===undefined?{}:{'Content-Type':'application/json'}),Cookie:'dq_session='+token},body:payload===undefined?undefined:JSON.stringify(payload)});
    return {status:r.status,body:await r.json()};
  }
  assert.equal((await req('GET','state')).body.player.id,'legacy-player','the migrated player signs in');
  const state=(await req('GET','state')).body;
  assert.equal(state.casino.spins,3,'the stranded raid row keeps its ticket count');
  assert.equal(state.casino.raid,undefined,'the raid payload is gone from the contract');
  const spin=await req('POST','casino/spin',{mode:'ticket',testStops:[0,0,0,0,0]});
  assert.equal(spin.status,201,'the unified machine plays on the migrated row');
  assert.equal(spin.body.tickets,2,'a ticket is spent');
  assert.equal((await req('POST','casino/spin',{mode:'ticket',testStops:[0,0,0,0,0]})).status,201);
  assert.equal((await req('POST','casino/spin',{mode:'ticket',testStops:[0,0,0,0,0]})).status,201);
  assert.equal((await req('POST','casino/spin',{mode:'ticket',testStops:[0,0,0,0,0]})).status,409,'the three legacy tickets are spent');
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
