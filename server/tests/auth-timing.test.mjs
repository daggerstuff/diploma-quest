import {test} from 'node:test';
import assert from 'node:assert/strict';
import {startServer} from './testkit.mjs';

// DIP-173: /api/login used to run scrypt only when the username existed, so a missing
// account answered far faster than a wrong password and the throttle still allowed
// enumeration. Unknown usernames now pay for the same dummy check.
test('an unknown username costs the same scrypt check as a wrong password', async t => {
  const srv = await startServer(t, {prefix: 'dq-auth-timing-'});
  const {base} = srv;
  await fetch(base + '/api/setup', {
    method: 'POST',
    headers: {'Content-Type': 'application/json'},
    body: JSON.stringify({username: 'master', password: 'strong-password-1234'})
  });

  const login = async username => {
    const started = performance.now();
    const response = await fetch(base + '/api/login', {
      method: 'POST',
      headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({username, password: 'wrong-password-1234'})
    });
    const body = await response.json();
    return {ms: performance.now() - started, status: response.status, body};
  };

  // Five samples each, median: one slow request must not decide the assertion.
  const median = async username => {
    const times = [];
    for (let i = 0; i < 5; i++) times.push((await login(username)).ms);
    times.sort((a, b) => a - b);
    return times[2];
  };

  const known = await login('master');
  const unknown = await login('nobody-here');
  assert.equal(known.status, 401);
  assert.equal(unknown.status, 401);
  assert.deepEqual(unknown.body, known.body, 'both paths return the same response shape');

  const knownMs = await median('master');
  const unknownMs = await median('nobody-here');
  assert.ok(knownMs >= 15, `a wrong password runs scrypt (${knownMs.toFixed(1)}ms)`);
  assert.ok(unknownMs >= 15, `an unknown username runs the dummy scrypt (${unknownMs.toFixed(1)}ms)`);
  assert.ok(unknownMs > knownMs * 0.4,
    `unknown usernames must not short-circuit the hash (known ${knownMs.toFixed(1)}ms, unknown ${unknownMs.toFixed(1)}ms)`);
});
