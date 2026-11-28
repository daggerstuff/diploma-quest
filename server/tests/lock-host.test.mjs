import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import http from 'node:http';

// The lock-screen wallpaper is a separate deployment whose host comes from
// DQ_LOCK_DOMAIN, the same variable the Caddyfile reads. Bootstrap advertises the
// resolved URL so the web client never hardcodes a deployment name.
test('bootstrap advertises the configured lock wallpaper host', async t => {
  const data=mkdtempSync(join(tmpdir(),'dq-lockhost-'));
  process.env.DQ_TEST='1'; process.env.DQ_DATA_DIR=data;
  const {route,db}=await import('../server.mjs');
  const server=http.createServer(route);
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  t.after(async()=>{await new Promise(resolve=>server.close(resolve));db.close();rmSync(data,{recursive:true,force:true});delete process.env.DQ_LOCK_DOMAIN});
  const base=`http://127.0.0.1:${server.address().port}`;
  const wallpaper=async()=>(await (await fetch(base+'/api/bootstrap')).json()).lockWallpaper;

  delete process.env.DQ_LOCK_DOMAIN;
  assert.equal(await wallpaper(),'https://lock.pixelthis.app/');

  process.env.DQ_LOCK_DOMAIN='locks.example.test';
  assert.equal(await wallpaper(),'https://locks.example.test/');

  // A scheme or path in the variable still resolves to a bare https origin.
  process.env.DQ_LOCK_DOMAIN='https://locks.example.test/inner';
  assert.equal(await wallpaper(),'https://locks.example.test/');
});
