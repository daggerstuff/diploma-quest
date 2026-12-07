import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {startServer} from './testkit.mjs';

// The deploy gate reads this header through Cloudflare's edge to prove the edge reaches this
// deployment and not a stale copy of the app on another host, so it has to be stable per data
// volume and different between deployments.
test('every response names the origin that produced it', async t => {
  const {tmp, base} = await startServer(t, {prefix: 'dq-instance-', env: {DQ_TEST: '0'}});

  const boot = await fetch(base + '/api/bootstrap');
  const id = boot.headers.get('x-dq-instance');
  assert.match(id || '', /^[0-9a-f]{16}$/);
  assert.equal(fs.readFileSync(path.join(tmp, 'instance'), 'utf8').trim(), id, 'the header is the stored id');

  // A page and an error both carry it: the gate may probe any route.
  assert.equal((await fetch(base + '/privacy')).headers.get('x-dq-instance'), id);
  assert.equal((await fetch(base + '/api/state')).headers.get('x-dq-instance'), id);
});

test('two deployments do not share an instance id', async t => {
  const first = await startServer(t, {prefix: 'dq-instance-a-', env: {DQ_TEST: '0'}});
  const second = await startServer(t, {prefix: 'dq-instance-b-', env: {DQ_TEST: '0'}});

  const a = (await fetch(first.base + '/api/bootstrap')).headers.get('x-dq-instance');
  const b = (await fetch(second.base + '/api/bootstrap')).headers.get('x-dq-instance');

  assert.match(a || '', /^[0-9a-f]{16}$/);
  assert.match(b || '', /^[0-9a-f]{16}$/);
  assert.notEqual(a, b);
});
