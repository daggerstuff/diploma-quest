import {test} from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {startServer,waitFor} from './testkit.mjs';

const shiftDate = (dateStr, days) => {
  const d = new Date(dateStr + 'T12:00:00Z');
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
};

test('mystery vault: requires funding, four study days, and claims once per week', async t => {
  const srv = await startServer(t, {prefix: 'dq-weekly-'});
  const {tmp, base} = srv;

  const cookies = {master: '', player: ''};
  async function req(method, route, payload, who = 'master') {
    const r = await fetch(base + '/api/' + route, {
      method,
      headers: {
        ...(payload === undefined ? {} : {'Content-Type': 'application/json'}),
        ...(cookies[who] ? {Cookie: cookies[who]} : {}),
      },
      body: payload === undefined ? undefined : JSON.stringify(payload),
    });
    const set = r.headers.get('set-cookie');
    if (set) cookies[who] = set.split(';')[0];
    return {status: r.status, body: await r.json()};
  }

  assert.equal((await req('POST', 'setup', {username: 'gmster', password: 'master-password-1234'})).status, 201);
  const invite = (await req('POST', 'invite', {})).body.invite;
  assert.equal((await req('POST', 'register',{acceptPolicy:true,
    invite, name: 'Tailer', username: 'tailer', password: 'player-password-1234'
  }, 'player')).status, 201);

  // Unfunded week: mystery vault refuses even with four study days on record.
  const boot = (await req('GET', 'bootstrap', undefined, 'player')).body;
  const week = boot.week;
  const db0 = new DatabaseSync(path.join(tmp, 'quest.sqlite'));
  const playerRow = await waitFor(()=>db0.prepare('SELECT id FROM players LIMIT 1').get(),'player row');
  const insertFocus = db0.prepare("INSERT INTO activity(id,player_id,kind,ref,xp,coins,week,created) VALUES(?,?,?,?,?,?,?,?)");
  for (let i = 0; i < 4; i++) {
    const day = shiftDate(week, i);
    insertFocus.run('seed-' + i, playerRow.id, 'focus', `${day}#1:sprint`, 20, 0, week, new Date().toISOString());
  }
  db0.close();
  assert.equal((await req('POST', 'weekly', {}, 'player')).status, 409, 'unfunded week cannot open the vault');

  assert.equal((await req('POST', 'fund', {})).status, 201);

  // Funded + four days logged: the vault opens exactly once.
  const opened = await req('POST', 'weekly', {}, 'player');
  assert.equal(opened.status, 201);
  assert.equal(typeof opened.body.prize, 'string');
  assert.ok(opened.body.xp >= 75, 'base mystery XP is paid');
  assert.ok(opened.body.spins >= 10, 'vault grants slot spins');

  const again = await req('POST', 'weekly', {}, 'player');
  assert.equal(again.status, 409, 'vault can only be claimed once per week');

  const state = (await req('GET', 'state', undefined, 'player')).body;
  assert.ok(state.ledger.some(entry => entry.kind === 'mystery'), 'mystery payout is recorded in the ledger');
});
