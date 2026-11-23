import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {GooseAcpClient, gooseEnv} from '../companion-acp.mjs';

// A fake `goose acp` is a shell wrapper so the bridge spawns it exactly like the
// real binary: a child process whose pipes can close under the client's feet.
function fakeGoose(dir, scriptBody) {
  const script = path.join(dir, 'fake-goose.mjs');
  fs.writeFileSync(script, scriptBody);
  const wrapper = path.join(dir, 'goose');
  fs.writeFileSync(wrapper, `#!/bin/sh\nexec "${process.execPath}" "${script}" "$@"\n`, {mode: 0o755});
  return wrapper;
}

function clientFor(wrapper, dir, timeoutMs = 5000) {
  return new GooseAcpClient({bin: wrapper, cwd: dir, env: {PATH: process.env.PATH, HOME: dir}, timeoutMs});
}

test('gooseEnv drops provider credentials and keeps the agent rudiments', () => {
  const env = gooseEnv({
    PATH: '/usr/bin',
    HOME: '/home/student',
    STUDY_API_KEY: 'provider-secret',
    DQ_SESSION_SECRET: 'session-secret',
    GITHUB_TOKEN: 'gh-secret',
    GOOSE_MODEL: 'goose-model',
  });
  assert.equal(env.PATH, '/usr/bin');
  assert.equal(env.HOME, '/home/student');
  assert.equal(env.GOOSE_MODEL, 'goose-model');
  assert.equal(env.STUDY_API_KEY, undefined);
  assert.equal(env.DQ_SESSION_SECRET, undefined);
  assert.equal(env.GITHUB_TOKEN, undefined);
  assert.equal(env.XDG_CONFIG_HOME, undefined, 'an unset XDG_ key is not invented');
});

test('gooseEnv keeps the agent on its own XDG directories and pins a talk-only mode', () => {
  const env = gooseEnv({
    PATH: '/usr/bin',
    HOME: '/home/student',
    XDG_CONFIG_HOME: '/custom/config',
    XDG_DATA_HOME: '/custom/data',
    XDG_CACHE_HOME: '/custom/cache',
    GOOSE_MODE: 'auto',
  });
  // Goose reads its configuration and providers from the XDG directories; dropping them
  // would silently point the agent at a different configuration location.
  assert.equal(env.XDG_CONFIG_HOME, '/custom/config');
  assert.equal(env.XDG_DATA_HOME, '/custom/data');
  assert.equal(env.XDG_CACHE_HOME, '/custom/cache');
  // The bridge denies tool permission requests, but `auto` runs tools without asking, so
  // the mode itself is pinned and cannot be inherited from the API environment.
  assert.equal(env.GOOSE_MODE, 'chat');
});

test('a child that exits before reading stdin rejects the prompt instead of crashing', async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'dq-acp-early-'));
  const wrapper = fakeGoose(tmp, 'process.exit(0);\n');
  try {
    // The write that hits the closed pipe emits EPIPE asynchronously on the
    // stream; without the stream error listeners this rejects with an
    // unhandled error and takes the API process with it.
    await assert.rejects(clientFor(wrapper, tmp).prompt({prompt: 'hello', systemPrompt: 'be kind'}), /without an answer|stdin failed/);
  } finally {
    fs.rmSync(tmp, {recursive: true, force: true});
  }
});

test('a nonzero exit surfaces its code', async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'dq-acp-code-'));
  const wrapper = fakeGoose(tmp, 'process.exit(3);\n');
  try {
    await assert.rejects(clientFor(wrapper, tmp).prompt({prompt: 'hello', systemPrompt: 'be kind'}), /code 3/);
  } finally {
    fs.rmSync(tmp, {recursive: true, force: true});
  }
});

test('an exit after a partial stream rejects instead of returning a truncated answer', async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'dq-acp-partial-'));
  const wrapper = fakeGoose(
    tmp,
    `process.stdout.write(JSON.stringify({jsonrpc: '2.0', method: 'session/update', params: {update: {sessionUpdate: 'agent_message_chunk', content: {text: 'half an ans'}}}}) + '\\n');\nprocess.exit(0);\n`
  );
  try {
    await assert.rejects(
      clientFor(wrapper, tmp).prompt({prompt: 'hello', systemPrompt: 'be kind'}),
      /before the prompt response completed/
    );
  } finally {
    fs.rmSync(tmp, {recursive: true, force: true});
  }
});

// A real agent can write the complete id:3 response and exit in the same instant - the
// fixtures above either exit without a reply or reply without exiting. Both newline
// modes must resolve with the answer and the agent's own stop reason, never the fallback.
test('a complete id:3 response written just before exit still resolves', async () => {
  for (const trailingNewline of [true, false]) {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'dq-acp-exit-'));
    const wrapper = fakeGoose(tmp, `
import readline from 'node:readline';
const NL = String.fromCharCode(10);
const out = msg => process.stdout.write(JSON.stringify(msg) + NL);
readline.createInterface({input: process.stdin}).on('line', line => {
  const msg = JSON.parse(line);
  if (msg.method === 'initialize') return out({jsonrpc: '2.0', id: msg.id, result: {}});
  if (msg.method === 'session/new') return out({jsonrpc: '2.0', id: msg.id, result: {sessionId: 's1'}});
  if (msg.method === 'session/prompt') {
    out({jsonrpc: '2.0', method: 'session/update', params: {update: {sessionUpdate: 'agent_message_chunk', content: {text: 'A complete answer.'}}}});
    const tail = JSON.stringify({jsonrpc: '2.0', id: msg.id, result: {stopReason: 'max_tokens'}});
    process.stdout.write(${trailingNewline ? 'tail + NL' : 'tail'}, () => process.exit(0));
  }
});
`);
    try {
      const res = await clientFor(wrapper, tmp).prompt({prompt: 'hello', systemPrompt: 'be kind'});
      assert.equal(res.answer, 'A complete answer.');
      assert.equal(res.stopReason, 'max_tokens', 'the stop reason is the one the agent sent, not the fallback');
    } finally {
      fs.rmSync(tmp, {recursive: true, force: true});
    }
  }
});

// The verdict must wait for `close`, not `exit`. On this platform a child that writes and
// exits in the same instant always delivers stdout before the exit event, so the race the
// close verdict exists for is reproduced by holding the pipe open past the exit: a
// short-lived writer process finishes the id:3 response after the direct child is gone,
// leaving the complete response still in flight at exit time. An `exit`-time verdict
// throws that completed answer away; both newline modes must resolve via `close`.
test('a complete id:3 response still in flight when the child exits resolves after close', async () => {
  for (const trailingNewline of [true, false]) {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'dq-acp-inflight-'));
    const wrapper = fakeGoose(tmp, `
import { spawn } from 'node:child_process';
import readline from 'node:readline';
const NL = String.fromCharCode(10);
const out = msg => process.stdout.write(JSON.stringify(msg) + NL);
readline.createInterface({input: process.stdin}).on('line', line => {
  const msg = JSON.parse(line);
  if (msg.method === 'initialize') return out({jsonrpc: '2.0', id: msg.id, result: {}});
  if (msg.method === 'session/new') return out({jsonrpc: '2.0', id: msg.id, result: {sessionId: 's1'}});
  if (msg.method === 'session/prompt') {
    out({jsonrpc: '2.0', method: 'session/update', params: {update: {sessionUpdate: 'agent_message_chunk', content: {text: 'A complete answer.'}}}});
    const tail = JSON.stringify({jsonrpc: '2.0', id: msg.id, result: {stopReason: 'max_tokens'}});
    const writer = spawn(process.execPath, ['-e', 'setTimeout(() => require(\"fs\").writeSync(1, process.env.DQ_TAIL), 50);'],
      {env: {...process.env, DQ_TAIL: ${trailingNewline ? 'tail + NL' : 'tail'}}, stdio: ['ignore', 'inherit', 'ignore']});
    writer.unref();
    process.exit(0);
  }
});
`);
    try {
      const res = await clientFor(wrapper, tmp).prompt({prompt: 'hello', systemPrompt: 'be kind'});
      assert.equal(res.answer, 'A complete answer.');
      assert.equal(res.stopReason, 'max_tokens', 'the stop reason is the one the agent sent, not the fallback');
    } finally {
      fs.rmSync(tmp, {recursive: true, force: true});
    }
  }
});
test('permission and filesystem requests are refused, and the answer still returns', async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'dq-acp-perm-'));
  const record = path.join(tmp, 'replies.json');
  const wrapper = fakeGoose(tmp, `
import fs from 'node:fs';
import readline from 'node:readline';
const record = ${JSON.stringify(record)};
const replies = {};
const out = msg => process.stdout.write(JSON.stringify(msg) + '\\n');
readline.createInterface({input: process.stdin}).on('line', line => {
  const msg = JSON.parse(line);
  if (msg.method === 'initialize') return out({jsonrpc: '2.0', id: msg.id, result: {}});
  if (msg.method === 'session/new') return out({jsonrpc: '2.0', id: msg.id, result: {sessionId: 's1'}});
  if (msg.method === 'session/prompt') {
    out({jsonrpc: '2.0', id: 900, method: 'session/request_permission', params: {options: [
      {optionId: 'allow', kind: 'allow_once'},
      {optionId: 'deny', kind: 'reject_once'}
    ]}});
    out({jsonrpc: '2.0', id: 901, method: 'fs/read_text_file', params: {path: '/etc/passwd'}});
    return;
  }
  if (msg.id === 900) {
    replies.permission = msg;
    return;
  }
  if (msg.id === 901) {
    replies.fs = msg;
    fs.writeFileSync(record, JSON.stringify(replies));
    out({jsonrpc: '2.0', method: 'session/update', params: {update: {sessionUpdate: 'agent_message_chunk', content: {text: 'Denied politely.'}}}});
    out({jsonrpc: '2.0', id: 3, result: {stopReason: 'end_turn'}});
  }
});
`);
  try {
    const res = await clientFor(wrapper, tmp).prompt({prompt: 'hello', systemPrompt: 'be kind'});
    assert.equal(res.answer, 'Denied politely.');
    const replies = JSON.parse(fs.readFileSync(record, 'utf8'));
    assert.equal(replies.permission.result.outcome.outcome, 'selected');
    assert.equal(replies.permission.result.outcome.optionId, 'deny', 'the agent is handed the reject option');
    assert.equal(replies.fs.error.code, -32601, 'filesystem access is not provided');
  } finally {
    fs.rmSync(tmp, {recursive: true, force: true});
  }
});

test('an error response to session/prompt rejects instead of returning the partial text', async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'dq-acp-err-'));
  const wrapper = fakeGoose(
    tmp,
    `
import readline from 'node:readline';
const out = msg => process.stdout.write(JSON.stringify(msg) + '\\n');
readline.createInterface({input: process.stdin}).on('line', line => {
  const msg = JSON.parse(line);
  if (msg.method === 'initialize') return out({jsonrpc: '2.0', id: msg.id, result: {}});
  if (msg.method === 'session/new') return out({jsonrpc: '2.0', id: msg.id, result: {sessionId: 's1'}});
  if (msg.method === 'session/prompt') {
    out({jsonrpc: '2.0', method: 'session/update', params: {update: {sessionUpdate: 'agent_message_chunk', content: {text: 'half an ans'}}}});
    return out({jsonrpc: '2.0', id: msg.id, error: {code: -32000, message: 'provider exploded'}});
  }
});
`
  );
  try {
    // The old handler treated an error response like a result: it resolved with the
    // streamed partial text, so the server charged the turn for a failed answer.
    await assert.rejects(
      clientFor(wrapper, tmp).prompt({prompt: 'hello', systemPrompt: 'be kind'}),
      /prompt failed/
    );
  } finally {
    fs.rmSync(tmp, {recursive: true, force: true});
  }
});
