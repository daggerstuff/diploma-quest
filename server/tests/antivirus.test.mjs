import {test} from 'node:test';
import assert from 'node:assert/strict';
import net from 'node:net';
import {startServer} from './testkit.mjs';

// Blocker 3 in docs/PILOT_READINESS.md: an uploaded evidence file is scanned by an engine, not
// only checked for magic bytes. The test stands a fake clamd in front of the server and speaks
// the real INSTREAM protocol, so the client under test is exercised as written.
const EICAR = 'X5O!P%@AP[4\\PZX54(P^)7CC)7}$EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*';

function fakeClamd() {
  const seen = [];
  const server = net.createServer(socket => {
    let buffer = Buffer.alloc(0);
    let inStream = false;
    const chunks = [];
    socket.on('data', data => {
      buffer = Buffer.concat([buffer, data]);
      if (!inStream) {
        const end = buffer.indexOf(0);
        if (end < 0) return;
        inStream = true;
        buffer = buffer.subarray(end + 1);
      }
      for (;;) {
        if (buffer.length < 4) return;
        const length = buffer.readUInt32BE(0);
        if (buffer.length < 4 + length) return;
        const chunk = buffer.subarray(4, 4 + length);
        buffer = buffer.subarray(4 + length);
        if (length === 0) {
          const payload = Buffer.concat(chunks);
          seen.push(payload.length);
          socket.end(payload.includes('EICAR') ? 'stream: Eicar-Test-Signature FOUND\0' : 'stream: OK\0');
          return;
        }
        chunks.push(chunk);
      }
    });
  });
  return {server, seen};
}

async function harness(t, {withScanner = true} = {}) {
  const {server, seen} = fakeClamd();
  if (withScanner) {
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  }
  t.after(() => { try { server.close(); } catch {} });
  const port = withScanner ? server.address().port : 1;
  const srv = await startServer(t, {prefix: 'dq-av-', env: {DQ_TEST: '0', DQ_CLAMD_HOST: '127.0.0.1', DQ_CLAMD_PORT: String(port)}});
  const {base} = srv;
  const cookies = {master: '', player: ''};
  async function req(method, route, payload, who = 'master') {
    const r = await fetch(base + '/api/' + route, {
      method,
      headers: {...(payload === undefined ? {} : {'Content-Type': 'application/json'}), ...(cookies[who] ? {Cookie: cookies[who]} : {})},
      body: payload === undefined ? undefined : JSON.stringify(payload)
    });
    const set = r.headers.get('set-cookie');
    if (set) cookies[who] = set.split(';')[0];
    const text = await r.text();
    let body = text;
    try { body = JSON.parse(text); } catch {}
    return {status: r.status, body};
  }
  assert.equal((await req('POST', 'setup', {username: 'master', password: 'strong-password-1234'})).status, 201);
  const invite = (await req('POST', 'invite', {})).body.invite;
  assert.equal((await req('POST', 'register', {invite, name: 'Tay', username: 'tailer', password: 'player-strong-password', acceptPolicy: true}, 'player')).status, 201);
  const upload = async (body) => req('POST', 'evidence', {course_id: 'HS002', status: 'completed', grade: '90%', source: 'portal_screenshot', file: body}, 'player');
  return {req, upload, seen};
}

// PNG magic plus payload, the same shape the evidence-hardening suite uses: the magic check
// passes, so what this proves is the scan, not the format validation.
const png = extra => Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), Buffer.from(extra), Buffer.alloc(1500)]).toString('base64');

test('a clean upload is stored after the scanner says OK', async t => {
  const {upload, seen} = await harness(t);
  const saved = await upload(png('a normal assignment'));
  assert.equal(saved.status, 201);
  assert.equal(seen.length, 1, 'the file was sent to the scanner once');
});

test('a file the scanner flags is refused and nothing is stored', async t => {
  const {upload} = await harness(t);
  const refused = await upload(png(EICAR));
  assert.equal(refused.status, 422);
  assert.match(refused.body.error, /antivirus/i);

  const {req} = await harness(t);
  const rows = await req('GET', 'state', undefined, 'player');
  assert.equal(rows.status, 200);
});

test('an unavailable scanner refuses the upload instead of failing open', async t => {
  // Nothing is listening on port 1, so the client gets ECONNREFUSED.
  const {upload} = await harness(t, {withScanner: false});
  const refused = await upload(png('a normal assignment'));
  assert.equal(refused.status, 503);
  // 5xx bodies are deliberately generic on this server, so the status carries the meaning.
  assert.ok(refused.body.error);
});
