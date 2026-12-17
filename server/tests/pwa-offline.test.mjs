import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const ROOT=path.resolve(import.meta.dirname,'..');
const read=file=>fs.readFileSync(path.join(ROOT,file),'utf8');

test('the installed web app keeps a per-user read-only notes cache offline',()=>{
  const app=read('public/app.js');
  const notes=read('public/notifications.js');
  const sw=read('public/sw.js');
  const css=read('public/style.css');
  const server=read('server.mjs');

  assert.match(app,/register\('\/sw\.js'\)/);
  assert.match(app,/dq_offline_user/);
  assert.match(app,/offlineScreen/);
  assert.match(app,/notifications\.setUser\(model\.user\?\.id/);
  assert.match(notes,/dq_notes_cache:/);
  assert.match(notes,/dq_notes_user/);
  assert.match(notes,/data-note-offline/);
  assert.match(notes,/setOffline/);
  assert.match(notes,/restore\(\)/);
  assert.match(sw,/APP_SHELL/);
  assert.match(sw,/\/api\//);
  assert.match(sw,/\/apk\//);
  assert.match(sw,/const CACHE='dq-shell-v\d+'/);
  assert.match(sw,/request\.mode==='navigate'/);
  assert.match(sw,/MUTABLE\.has\(url\.pathname\)/);
  assert.match(css,/dq-note-offline/);
  assert.match(server,/function userView\(u\)\{return \{id:u\.id,role:u\.role,username:u\.username/);
  assert.match(server,/pathname==='\/sw\.js'/);
});