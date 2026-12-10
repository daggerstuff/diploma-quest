import {test} from 'node:test';
import assert from 'node:assert/strict';
import {startServer} from './testkit.mjs';

// DIP-172: a fresh deployment is reachable through Caddy before the operator initializes it.
// A configured token is the only way in from off-host, and the token is checked before the
// single-master insert, so a second call still reports 409.
test('first-run setup requires the operator token when one is configured', async t => {
  const srv = await startServer(t, {prefix: 'dq-setup-token-', env: {DQ_SETUP_TOKEN: 'operator-secret'}});
  const {base} = srv;
  const setup = payload => fetch(base + '/api/setup', {
    method: 'POST',
    headers: {'Content-Type': 'application/json'},
    body: JSON.stringify(payload)
  });

  const boot = await (await fetch(base + '/api/bootstrap')).json();
  assert.equal(boot.setupRequiresToken, true, 'bootstrap advertises the token gate so the form can ask');
  assert.equal(boot.initialized, false);

  const missing = await setup({username: 'master', password: 'strong-password-1234'});
  assert.equal(missing.status, 403, 'no token is refused');
  assert.match((await missing.json()).error, /operator token/);

  const wrong = await setup({username: 'master', password: 'strong-password-1234', token: 'not-the-token'});
  assert.equal(wrong.status, 403, 'a wrong token is refused');

  const created = await setup({username: 'master', password: 'strong-password-1234', token: 'operator-secret'});
  assert.equal(created.status, 201, 'the operator token creates the master account');

  const again = await setup({username: 'other', password: 'strong-password-1234', token: 'operator-secret'});
  assert.equal(again.status, 409, 'a second initialization is refused');
});

// Without DQ_SETUP_TOKEN a loopback request still initializes (local dev, tests); the
// off-host refusal is exercised by the token case above because the harness only ever
// connects from 127.0.0.1.
test('a server without a setup token advertises no token gate', async t => {
  const srv = await startServer(t, {prefix: 'dq-setup-open-'});
  const boot = await (await fetch(srv.base + '/api/bootstrap')).json();
  assert.equal(boot.setupRequiresToken, false);
  const created = await fetch(srv.base + '/api/setup', {
    method: 'POST',
    headers: {'Content-Type': 'application/json'},
    body: JSON.stringify({username: 'master', password: 'strong-password-1234'})
  });
  assert.equal(created.status, 201, 'loopback setup needs no token');
});
