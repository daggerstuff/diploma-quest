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
  // Small forced wins keep the weekly vault open for all three legacy tickets (a full-allowance
  // win would empty it and the next spin would be refused for the empty vault, not for tickets).
  const spin=await req('POST','casino/spin',{mode:'ticket',testStops:[7,5,7,5,7]});
  assert.equal(spin.status,201,'the unified machine plays on the migrated row');
  assert.equal(spin.body.tickets,2,'a ticket is spent');
  assert.equal((await req('POST','casino/spin',{mode:'ticket',testStops:[7,5,7,5,7]})).status,201);
  assert.equal((await req('POST','casino/spin',{mode:'ticket',testStops:[7,5,7,5,7]})).status,201);
  assert.equal((await req('POST','casino/spin',{mode:'ticket',testStops:[7,5,7,5,7]})).status,409,'the three legacy tickets are spent');
});

test('a legacy redemption deficit is frozen before new study earnings can hide it',async t=>{
  const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'dq-legacy-wallet-'));
  const token='legacy-wallet-token';
  const legacy=new DatabaseSync(path.join(tmp,'quest.sqlite'));
  legacy.exec(`CREATE TABLE users(id TEXT PRIMARY KEY,username TEXT UNIQUE NOT NULL,hash TEXT NOT NULL,role TEXT NOT NULL,created TEXT NOT NULL);
CREATE TABLE sessions(id_hash TEXT PRIMARY KEY,user_id TEXT NOT NULL REFERENCES users(id),expires INTEGER NOT NULL);
CREATE TABLE players(id TEXT PRIMARY KEY,user_id TEXT UNIQUE NOT NULL REFERENCES users(id),name TEXT NOT NULL,avatar TEXT NOT NULL DEFAULT '🦊');
CREATE TABLE ledger(id TEXT PRIMARY KEY,player_id TEXT NOT NULL REFERENCES players(id),kind TEXT NOT NULL,coins INTEGER NOT NULL,amount_cents INTEGER NOT NULL DEFAULT 0,detail TEXT NOT NULL,created TEXT NOT NULL)`);
  legacy.prepare('INSERT INTO users VALUES(?,?,?,?,?)').run('u-p1','legacy-1','salt:hash','player','2026-11-20');
  legacy.prepare('INSERT INTO players VALUES(?,?,?,?)').run('p1','u-p1','Casino Saver','🦊');
  legacy.prepare('INSERT INTO sessions VALUES(?,?,?)').run(crypto.createHash('sha256').update(token).digest('hex'),'u-p1',Date.now()+3600000);
  const ledger=(pid,kind,coins)=>legacy.prepare('INSERT INTO ledger VALUES(?,?,?,?,?,?,?)').run(crypto.randomUUID(),pid,kind,coins,0,kind,'2026-11-20');
  ledger('p1','casino',60);
  ledger('p1','redeem',-40);
  legacy.close();
  const srv=await startServer(t,{prefix:'dq-legacy-wallet-',tmp});
  t.after(()=>fs.rmSync(tmp,{recursive:true,force:true}));
  // Study coins can arrive before the first balance read; they must not shrink the frozen hole.
  const post=new DatabaseSync(path.join(tmp,'quest.sqlite'));
  post.exec('PRAGMA busy_timeout=5000');
  post.prepare('INSERT INTO ledger VALUES(?,?,?,?,?,?,?)').run(crypto.randomUUID(),'p1','earn',25,0,'earn: early',new Date().toISOString());
  post.close();
  async function wallet(){
    const r=await fetch(srv.base+'/api/state',{headers:{Cookie:'dq_session='+token}});
    assert.equal(r.status,200,'the migrated player reads state');
    return (await r.json()).casino.wallet;
  }
  const first=await wallet();
  assert.equal(first.studyCoins,25,'early study earnings stay redeemable');
  assert.equal(first.arcadeCoins,20,'the pre-split hole is charged to the arcade wallet once');
  assert.equal(first.coins,45);
  const second=await wallet();
  assert.equal(second.studyCoins,25,'a second read does not reclassify anything');
  assert.equal(second.arcadeCoins,20);
});

// The retired High Roller cabinet kept its own ticket balance. Booting the unified server must
// fold leftover free spins into casino tickets 1:1 exactly once: the source column is zeroed in
// the same transaction, so a restart cannot credit them twice.
test('retired high roller free spins carry into unified tickets exactly once',async t=>{
  const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'dq-legacy-freespins-'));
  const token='legacy-freespins-token';
  const legacy=new DatabaseSync(path.join(tmp,'quest.sqlite'));
  legacy.exec(`CREATE TABLE users(id TEXT PRIMARY KEY,username TEXT UNIQUE NOT NULL,hash TEXT NOT NULL,role TEXT NOT NULL,created TEXT NOT NULL);
CREATE TABLE sessions(id_hash TEXT PRIMARY KEY,user_id TEXT NOT NULL REFERENCES users(id),expires INTEGER NOT NULL);
CREATE TABLE players(id TEXT PRIMARY KEY,user_id TEXT UNIQUE NOT NULL REFERENCES users(id),name TEXT NOT NULL,avatar TEXT NOT NULL DEFAULT '🦊');
CREATE TABLE casino(player_id TEXT PRIMARY KEY REFERENCES players(id),spins INTEGER NOT NULL DEFAULT 5,synced_at TEXT NOT NULL,shields INTEGER NOT NULL DEFAULT 0,rival_index INTEGER NOT NULL DEFAULT 0,rival_hp INTEGER NOT NULL DEFAULT 3,week TEXT NOT NULL DEFAULT '',week_coins INTEGER NOT NULL DEFAULT 0,raid_loots TEXT NOT NULL DEFAULT '[]',raid_mask INTEGER NOT NULL DEFAULT 0,raid_trap INTEGER NOT NULL DEFAULT -1,raid_id TEXT NOT NULL DEFAULT '',raid_bank INTEGER NOT NULL DEFAULT 0,cycles INTEGER NOT NULL DEFAULT 0);
CREATE TABLE high_roller(player_id TEXT PRIMARY KEY REFERENCES players(id),free_spins INTEGER NOT NULL DEFAULT 0,bet_per_line INTEGER NOT NULL DEFAULT 1,lines INTEGER NOT NULL DEFAULT 20,last_round TEXT NOT NULL DEFAULT '',updated TEXT NOT NULL)`);
  const now=new Date().toISOString();
  legacy.prepare('INSERT INTO users VALUES(?,?,?,?,?)').run('legacy-user','legacy','salt:hash','player',now);
  legacy.prepare('INSERT INTO players VALUES(?,?,?,?)').run('legacy-player','legacy-user','Legacy','🦊');
  legacy.prepare('INSERT INTO sessions VALUES(?,?,?)').run(crypto.createHash('sha256').update(token).digest('hex'),'legacy-user',Date.now()+3600000);
  legacy.prepare('INSERT INTO casino(player_id,spins,synced_at,week) VALUES(?,?,?,?)').run('legacy-player',2,now,'');
  legacy.prepare('INSERT INTO high_roller(player_id,free_spins,updated) VALUES(?,?,?)').run('legacy-player',7,now);
  legacy.prepare('INSERT INTO users VALUES(?,?,?,?,?)').run('fresh-user','legacy2','salt:hash','player',now);
  legacy.prepare('INSERT INTO players VALUES(?,?,?,?)').run('fresh-player','fresh-user','Fresh','🦊');
  legacy.prepare('INSERT INTO high_roller(player_id,free_spins,updated) VALUES(?,?,?)').run('fresh-player',5,now);
  legacy.close();
  const srv=await startServer(t,{prefix:'dq-legacy-freespins-',tmp});
  t.after(()=>fs.rmSync(tmp,{recursive:true,force:true}));
  async function spins(){
    const r=await fetch(srv.base+'/api/state',{headers:{Cookie:'dq_session='+token}});
    assert.equal(r.status,200,'the migrated player reads state');
    return (await r.json()).casino.spins;
  }
  function dbSpins(playerId){
    const db=new DatabaseSync(path.join(tmp,'quest.sqlite'));
    try{
      const row=db.prepare('SELECT spins FROM casino WHERE player_id=?').get(playerId);
      const free=db.prepare('SELECT free_spins FROM high_roller WHERE player_id=?').get(playerId).free_spins;
      return {spins:row?.spins,free};
    }finally{db.close()}
  }
  assert.equal(await spins(),9,'the two old tickets plus the seven carried free spins');
  assert.deepEqual(dbSpins('legacy-player'),{spins:9,free:0},'the carry zeroes the legacy free spins');
  assert.deepEqual(dbSpins('fresh-player'),{spins:5,free:0},'a player with no casino row gets one seeded with the carried free spins');
  await srv.restart();
  assert.equal(await spins(),9,'a restart does not credit the carried free spins again');
  assert.deepEqual(dbSpins('legacy-player'),{spins:9,free:0},'the source stays zero after the restart');
  assert.deepEqual(dbSpins('fresh-player'),{spins:5,free:0},'the seeded row survives the restart unchanged');
});
