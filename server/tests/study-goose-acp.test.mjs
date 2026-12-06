import {test, mock} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';

const sleep = ms => new Promise(r => setTimeout(r, ms));

// The Goose ACP dispatch in server.mjs charges the same Ellie allowance as the hosted
// provider, so a midnight-crossing answer must land on the completion day through that
// path too. The hosted midnight scenario in study.test.mjs keys its clock tick to a
// hosted-provider call count; with a working Goose agent the greeting charges without
// one, and the crossing turn would never be held past midnight - proven by running that
// test with USE_GOOSE_ACP=1 and a stubbed agent, where it fails to reach the crossing.
// This file pins the Goose path itself: every turn is answered by a stub child the test
// controls, and the crossing turn is held until the frozen clock has rolled past New
// York midnight, so the charge - and the allowance reported beside it - must come from
// the completion day's ledger.
test('a midnight-crossing Goose ACP answer charges and reports on the completion day', async t => {
  const unit = fs.mkdtempSync(path.join(os.tmpdir(), 'dq-study-goose-'));
  const acpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dq-study-goose-acp-'));
  const gooseScript = path.join(acpDir, 'fake-goose.mjs');
  const gooseBin = path.join(acpDir, 'goose');
  const marker = path.join(acpDir, 'prompted');
  const release = path.join(acpDir, 'release');
  const saved = ['DQ_TEST', 'DQ_DATA_DIR', 'STUDY_API_KEY', 'STUDY_DAILY_CAP', 'STUDY_API_URL', 'USE_GOOSE_ACP', 'GOOSE_PATH', 'GOOSE_MARKER', 'GOOSE_RELEASE']
    .map(key => [key, process.env[key]]);
  process.env.DQ_TEST = '1';
  process.env.DQ_DATA_DIR = unit;
  process.env.STUDY_API_KEY = 'test-key';
  process.env.STUDY_DAILY_CAP = '4';
  process.env.STUDY_API_URL = 'http://study.day.invalid/generate';
  // The Goose ACP path is the one under test, so the agent child is a stub the test fully
  // controls. GOOSE_* keys are the one environment group the bridge passes through its
  // credential scrub, so they carry the handshake file paths to the child.
  process.env.USE_GOOSE_ACP = '1';
  process.env.GOOSE_PATH = gooseBin;
  process.env.GOOSE_MARKER = marker;
  process.env.GOOSE_RELEASE = release;
  fs.writeFileSync(gooseScript, `
import fs from 'node:fs';
import readline from 'node:readline';
const NL = String.fromCharCode(10);
const out = msg => process.stdout.write(JSON.stringify(msg) + NL);
readline.createInterface({input: process.stdin}).on('line', line => {
  const msg = JSON.parse(line);
  if (msg.method === 'initialize') return out({jsonrpc: '2.0', id: msg.id, result: {}});
  if (msg.method === 'session/new') return out({jsonrpc: '2.0', id: msg.id, result: {sessionId: 's1'}});
  if (msg.method === 'session/prompt') {
    const holding = JSON.stringify(msg.params?.prompt || []).includes('MIDNIGHT CROSSING');
    const answer = holding ? 'Answered past midnight.' : 'Answered before midnight.';
    const respond = () => {
      out({jsonrpc: '2.0', method: 'session/update', params: {update: {sessionUpdate: 'agent_message_chunk', content: {text: answer}}}});
      process.stdout.write(JSON.stringify({jsonrpc: '2.0', id: msg.id, result: {stopReason: 'end_turn'}}) + NL, () => process.exit(0));
    };
    if (holding) {
      fs.writeFileSync(process.env.GOOSE_MARKER, '1');
      const wait = () => { if (fs.existsSync(process.env.GOOSE_RELEASE)) return respond(); setTimeout(wait, 10); };
      wait();
    } else respond();
  }
});
`);
  fs.writeFileSync(gooseBin, `#!/bin/sh\nexec "${process.execPath}" "${gooseScript}" "$@"\n`, {mode: 0o755});
  t.after(() => {
    for (const [key, value] of saved) { if (value === undefined) delete process.env[key]; else process.env[key] = value; }
    fs.rmSync(unit, {recursive: true, force: true});
    fs.rmSync(acpDir, {recursive: true, force: true});
  });
  const srv = await import('../server.mjs');
  const server = http.createServer(srv.route);
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => server.close());

  const nyDay = d => new Intl.DateTimeFormat('en-CA', {timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit'}).format(d);
  const admitted = new Date('2026-11-23T04:59:59.500Z');
  const dayBefore = nyDay(admitted);
  const dayAfter = nyDay(new Date(admitted.getTime() + 1000));
  assert.notEqual(dayAfter, dayBefore, 'the held answer crosses the New York midnight');

  mock.timers.enable({apis: ['Date'], now: admitted});
  t.after(() => mock.timers.reset());

  // The hosted provider may never answer in this scenario: a fallback would both
  // double-charge and return the wrong answer text, so its calls are counted and the
  // count must stay at zero.
  let hostedCalls = 0;
  const realFetch = globalThis.fetch;
  t.mock.method(globalThis, 'fetch', async (input, init) => {
    if (String(input).includes('study.day.invalid')) {
      hostedCalls += 1;
      return new Response(JSON.stringify({choices: [{message: {role: "assistant", content: 'HOSTED FALLBACK.'}}]}),
        {status: 200, headers: {'Content-Type': 'application/json'}});
    }
    return realFetch(input, init);
  });

  const base = `http://127.0.0.1:${server.address().port}`;
  let cookie = '';
  async function req(method, route, payload) {
    const r = await fetch(base + '/api/' + route, {
      method,
      headers: {
        ...(payload === undefined ? {} : {'Content-Type': 'application/json'}),
        ...(cookie ? {Cookie: cookie} : {}),
      },
      body: payload === undefined ? undefined : JSON.stringify(payload),
    });
    const set = r.headers.get('set-cookie');
    if (set) cookie = set.split(';')[0];
    return {status: r.status, body: await r.json()};
  }
  let started = false;
  for (let i = 0; i < 100; i++) { try { const r = await fetch(base + '/api/bootstrap'); if (r.ok) { started = true; break; } } catch {} await sleep(35); }
  assert.ok(started, 'server started');
  assert.equal((await req('POST', 'setup', {username: 'goosemaster', password: 'master-password-1234'})).status, 201);
  const invite = (await req('POST', 'invite', {})).body.invite;
  assert.equal((await req('POST', 'register',{acceptPolicy:true,invite, name: 'Goose', username: 'goose', password: 'player-password-1234'})).status, 201);

  // Two typed questions answered by the stub while the clock sits before midnight.
  const first = await req('POST', 'companion', {message: 'First question before midnight'});
  assert.equal(first.status, 200);
  assert.equal(first.body.answer, 'Answered before midnight.');
  assert.equal(first.body.remaining, 3, 'the first of four turns is spent before midnight');
  const second = await req('POST', 'companion', {message: 'Second question before midnight'});
  assert.equal(second.status, 200);
  assert.equal(second.body.remaining, 2, 'the second of four turns is spent before midnight');

  // The greeting the app asks for charges the check-in bucket through the same stub, so
  // it cannot charge unmocked - the hosted call count below pins that.
  const greeting = await req('GET', 'companion');
  assert.equal(greeting.status, 200);
  assert.equal(greeting.body.remaining, 1, 'the check-in spends the third of four turns');

  // The crossing turn is admitted before midnight and the stubbed agent holds its answer
  // until the test has rolled the frozen clock past New York midnight; the release file
  // is what keeps the charge on the far side of the boundary. The request is in flight
  // while the marker is polled below, so its rejection handler is attached here, at
  // creation: a failure must surface as this test's own assertion, never as an
  // unhandled rejection from a promise nobody is awaiting yet.
  let crossingFailure = null;
  const crossing = req('POST', 'companion', {message: 'MIDNIGHT CROSSING: hold the answer'})
    .catch(error => { crossingFailure = error; return null; });
  let prompted = false;
  for (let i = 0; i < 250 && !prompted && !crossingFailure; i++) { prompted = fs.existsSync(marker); if (!prompted) await sleep(20); }
  assert.ok(!crossingFailure, 'the crossing turn rejected before the stub saw the prompt: ' + (crossingFailure && crossingFailure.message));
  assert.ok(prompted, 'the Goose ACP stub received the crossing prompt');
  mock.timers.tick(1000);
  fs.writeFileSync(release, '1');
  const answered = await crossing;
  assert.ok(!crossingFailure, `the crossing turn rejected while the marker was polled: ${crossingFailure && crossingFailure.message}`);
  assert.equal(answered.status, 200);
  assert.equal(answered.body.answer, 'Answered past midnight.');
  assert.equal(answered.body.remaining, 3, 'the allowance is reported for the day the charge is written to, not the admission day');
  assert.deepEqual(answered.body.usage, {questions: 1, checkins: 0, cap: 4}, 'the usage breakdown is the completion day\'s ledger, not the admission day\'s stale counts');
  assert.equal(hostedCalls, 0, 'every charge went through the stubbed Goose child, never the hosted provider');

  const rows = srv.db.prepare('SELECT day, count FROM study_questions').all();
  assert.equal(rows.length, 2, 'one ledger row per day touched');
  const byDay = Object.fromEntries(rows.map(row => [row.day, row.count]));
  assert.equal(byDay[dayBefore], 2, 'the pre-midnight answers charge the admission day');
  assert.equal(byDay[dayAfter], 1, 'the midnight-crossing Goose answer charges the day it completes on');
  const checkins = srv.db.prepare('SELECT day, count FROM study_checkins').all();
  assert.equal(checkins.length, 1, 'the check-in charges only the admission day');
  assert.equal(checkins[0].day, dayBefore, 'the check-in never reaches the fresh day');
  assert.equal(checkins[0].count, 1);
  const pid = (await req('GET', 'state')).body.player.id;
  assert.equal(srv.dailyQuestProgress(pid, dayAfter, 'ask'), 1, 'the fresh day quest counts the crossing answer');
  assert.equal(srv.dailyQuestProgress(pid, dayBefore, 'ask'), 2, 'the admission day quest counts only its own answers');
});
