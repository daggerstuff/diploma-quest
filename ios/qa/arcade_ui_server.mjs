import {mkdtempSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import http from 'node:http';

const port = Number(process.env.DQ_UI_PORT || 18993);
const host = '127.0.0.1';
process.env.DQ_DATA_DIR ||= mkdtempSync(join(tmpdir(), 'dq-ios-arcade-ui-'));
process.env.DQ_TEST = '1';
process.env.DQ_CASINO_TEST = '1';
process.env.DQ_CASINO_TEST_STOPS ||= '9,6,13,8,23;64,9,13,64,13';
process.env.DQ_QUIET_START ||= '0';
process.env.DQ_QUIET_END ||= '0';

const {route} = await import('../../server/server.mjs');
const server = http.createServer((req, res) => {
  res.on('finish', () => console.log(`${req.method} ${req.url} -> ${res.statusCode}`));
  route(req, res);
});
await new Promise((resolve, reject) => {
  server.once('error', reject);
  server.listen(port, host, resolve);
});
const base = `http://${host}:${port}`;

const cookies = {master: '', player: ''};
async function request(path, who, payload) {
  const res = await fetch(`${base}/api/${path}`, {
    method: payload === undefined ? 'GET' : 'POST',
    headers: {
      ...(cookies[who] ? {cookie: cookies[who]} : {}),
      ...(payload === undefined ? {} : {'content-type': 'application/json'})
    },
    body: payload === undefined ? undefined : JSON.stringify(payload)
  });
  const set = res.headers.get('set-cookie');
  if (set) cookies[who] = set.split(';')[0];
  const body = await res.json();
  console.log(`${who} ${path} -> ${res.status}`);
  if (path === 'bootstrap') console.log(`  bootstrap spins=${body.casino?.spins} room=${body.casino?.room} authenticated=${body.authenticated}`);
  if (path === 'casino/spin') console.log(`  spin payout=${body.payout} jackpot=${body.jackpotPaid} tickets=${body.tickets}`);
  if (!res.ok) throw new Error(`${path} ${res.status}: ${JSON.stringify(body)}`);
  return body;
}

await request('setup', 'master', {username: 'master', password: 'test-password-1234'});
const {invite} = await request('invite', 'master', {});
await request('register', 'player', {
  acceptPolicy: true,
  username: 'tailer',
  password: 'test-password-1234',
  name: 'Tailer',
  invite
});
await request('onboarding/complete', 'player', {});
await request('profile', 'player', {name: 'Tailer', avatar: '🐘'});
console.log(`ARCADE_UI_SERVER_READY ${base}`);

const shutdown = () => server.close(() => process.exit(0));
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
