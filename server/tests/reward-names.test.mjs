import {test} from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {startServer,ROOT,waitFor} from './testkit.mjs';

// Named rewards: the five vault price points are fixed server-side (10/20/40/60/200);
// the Game Master can only rename them, and the shop, the claims and the ledger all
// show the stored name. A row that was never set reads as the built-in default.
test('reward names: master-only rename, fixed price points, persisted in bootstrap', async t => {
  const srv = await startServer(t, {prefix: 'dq-reward-names-'});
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
  assert.equal((await req('POST', 'register', {acceptPolicy: true, invite, name: 'Tailer', username: 'tailer', password: 'player-password-1234'}, 'player')).status, 201);

  // Defaults: with no reward_names row the built-in names and the fixed price points show.
  let boot = (await req('GET', 'bootstrap', undefined, 'player')).body;
  assert.deepEqual(boot.rewards.map(r => [r.id, r.coins]), [
    ['treat', 10], ['shopping', 20], ['food', 40], ['special', 60], ['saving', 200],
  ], 'price points are server-fixed');
  assert.equal(boot.rewards.find(r => r.id === 'treat').name, 'Little Treat', 'default name when unset');

  // Master-only, with strict validation on the id and the name.
  assert.equal((await req('POST', 'rewards/name', {id: 'treat', name: 'Ice Cream'}, 'player')).status, 403, 'player cannot rename');
  assert.equal((await req('POST', 'rewards/name', {id: 'nope', name: 'Ice Cream'}, 'master')).status, 400, 'unknown reward id is refused');
  assert.equal((await req('POST', 'rewards/name', {id: 'treat', name: ' '}, 'master')).status, 400, 'blank name is refused');
  assert.equal((await req('POST', 'rewards/name', {id: 'treat', name: 'x'}, 'master')).status, 400, 'one character is refused');
  assert.equal((await req('POST', 'rewards/name', {id: 'treat', name: 'a'.repeat(41)}, 'master')).status, 400, 'over 40 characters is refused');

  // Trim, then save; only the renamed reward changes.
  const saved = await req('POST', 'rewards/name', {id: 'treat', name: '  Ice Cream  '}, 'master');
  assert.equal(saved.status, 200);
  assert.equal(saved.body.name, 'Ice Cream', 'the name is trimmed before persisting');

  // The stored name shows in both bootstrap views, coins unchanged; the rest keep defaults.
  for (const who of ['player', 'master']) {
    boot = (await req('GET', 'bootstrap', undefined, who)).body;
    const treat = boot.rewards.find(r => r.id === 'treat');
    assert.equal(treat.name, 'Ice Cream', `custom name in the ${who} bootstrap`);
    assert.equal(treat.coins, 10, 'the price point stays fixed');
    assert.equal(boot.rewards.find(r => r.id === 'shopping').name, 'Shopping Credit', 'an unrenamed reward keeps its default name');
  }

  // The row is persisted in reward_names with an updated_at, exactly one per reward.
  const row = await waitFor(() => {
    const d = new DatabaseSync(path.join(tmp, 'quest.sqlite'));
    d.exec('PRAGMA busy_timeout=5000');
    const r = d.prepare('SELECT reward_id,name,updated_at FROM reward_names WHERE reward_id=?').get('treat');
    d.close();
    return r && r.name === 'Ice Cream' ? r : null;
  }, 'the persisted reward_names row');
  assert.ok(row.updated_at, 'updated_at is recorded');

  // Renaming again overwrites the same row instead of adding one.
  assert.equal((await req('POST', 'rewards/name', {id: 'treat', name: 'Ice Cream Sundae'}, 'master')).status, 200);
  await waitFor(() => {
    const d = new DatabaseSync(path.join(tmp, 'quest.sqlite'));
    d.exec('PRAGMA busy_timeout=5000');
    const r = d.prepare("SELECT name, COUNT(*) AS n FROM reward_names GROUP BY reward_id").all();
    d.close();
    return r.length === 1 && r[0].n === 1 && r[0].name === 'Ice Cream Sundae' ? true : null;
  }, 'the rename overwrites the same row');
  boot = (await req('GET', 'bootstrap', undefined, 'player')).body;
  assert.equal(boot.rewards.find(r => r.id === 'treat').name, 'Ice Cream Sundae');

  // The stored name is master free text and the server treats it as data, not markup: it is
  // stored and served verbatim, so escaping at render time is the client's job (the shop card,
  // the master editor and the claim labels all pass the name through esc()).
  const htmlName = '<img src=x onerror=alert(1)>';
  assert.equal((await req('POST', 'rewards/name', {id: 'shopping', name: htmlName}, 'master')).status, 200, 'an HTML-shaped name is inside the 2-40 character contract');
  boot = (await req('GET', 'bootstrap', undefined, 'player')).body;
  assert.equal(boot.rewards.find(r => r.id === 'shopping').name, htmlName, 'the server serves the stored name verbatim, never sanitized');

  // Redemption still charges the fixed coins, and the ledger detail uses the stored name.
  const d = new DatabaseSync(path.join(tmp, 'quest.sqlite'));
  d.exec('PRAGMA busy_timeout=5000');
  d.prepare('INSERT INTO ledger VALUES(?,?,?,?,?,?,?)').run('seed-study', boot.player.id, 'earn', 100, 0, 'test study coins', new Date().toISOString());
  d.close();
  const redeem = await req('POST', 'redeem', {id: 'treat'}, 'player');
  assert.equal(redeem.status, 201, JSON.stringify(redeem.body));
  const st = (await req('GET', 'state', undefined, 'player')).body;
  assert.equal(st.player.studyCoins, 90, 'the fixed price point is still charged');
  const redeemRow = st.ledger.find(l => l.kind === 'redeem');
  assert.equal(redeemRow?.detail, 'Ice Cream Sundae', 'the ledger detail uses the stored reward name');
});
