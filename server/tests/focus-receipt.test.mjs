import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

// app.js is a browser module (it touches the DOM at load), so lift just the receipt parser
// and resume timer out of it and exercise the shipped functions rather than a copy of their rules.
const SOURCE=fs.readFileSync(path.resolve(import.meta.dirname,'../public/app.js'),'utf8');
const START=SOURCE.indexOf('function parseFocusRaw(raw){');
assert.notEqual(START,-1,'app.js defines parseFocusRaw');
const END=SOURCE.indexOf('\n}',START)+2;
const parseFocusRaw=vm.runInNewContext(`${SOURCE.slice(START,END)}; parseFocusRaw`);
const lineOf=name=>{
  const match=new RegExp(`^function ${name}\\(.*$`,'m').exec(SOURCE);
  assert.ok(match,`app.js defines ${name}`);
  return match[0];
};

const HOUR=3600000,DAY=24*HOUR;
const ago=ms=>new Date(Date.now()-ms).toISOString();
const receipt=fields=>JSON.stringify({sessionId:'session-1',preset:'classic',startedAt:ago(30*60000),endsAt:ago(-20*60000),...fields});

test('focus receipts: active, paused and resumed retention', () => {
  assert.ok(parseFocusRaw(receipt()),'an active receipt inside 24h loads');
  assert.equal(parseFocusRaw(receipt({startedAt:ago(25*HOUR)})),null,'an active receipt past 24h from start is discarded');

  assert.ok(parseFocusRaw(receipt({startedAt:ago(2*DAY),pausedLeft:600,pausedAt:ago(DAY)})),'a paused receipt past 24h from start stays usable');
  assert.equal(parseFocusRaw(receipt({startedAt:ago(8*DAY),pausedLeft:600,pausedAt:ago(8*DAY)})),null,'a paused receipt past 7 days from pausedAt is discarded');

  // The regression: resuming a multi-day pause clears pausedLeft, so the old startedAt must not
  // discard the receipt on the next reload; resumedAt starts a fresh 24h window instead.
  assert.ok(parseFocusRaw(receipt({startedAt:ago(2*DAY),resumedAt:ago(0),pausedLeft:null,pausedAt:null})),'a resumed receipt survives a reload after a multi-day pause');
  assert.equal(parseFocusRaw(receipt({startedAt:ago(2*DAY),resumedAt:ago(25*HOUR)})),null,'a resumed receipt past 24h from resumedAt is discarded');
});

test('focus receipts: a second resume keeps the original server deadline', () => {
  const ctx=vm.createContext({focusSession:null,saveFocusSession(){},render(){}});
  vm.runInContext([lineOf('focusPaused'),lineOf('focusRemaining'),lineOf('resumeFocus')].join('\n'),ctx);
  const serverEndsAt=ago(-20*60000);
  ctx.focusSession={sessionId:'session-1',preset:'classic',startedAt:ago(30*60000),endsAt:serverEndsAt};

  ctx.focusSession.pausedLeft=20*60;
  ctx.focusSession.pausedAt=ago(0);
  ctx.resumeFocus();
  assert.equal(ctx.focusSession.serverEndsAt,serverEndsAt,'the first resume keeps the server deadline');

  // A second pause/resume must not overwrite serverEndsAt with the re-anchored display deadline.
  ctx.focusSession.pausedLeft=15*60;
  ctx.focusSession.pausedAt=ago(0);
  ctx.resumeFocus();
  assert.equal(ctx.focusSession.serverEndsAt,serverEndsAt,'the second resume still keeps the original server deadline');
  assert.ok(ctx.focusSession.resumedAt,'each resume records a fresh retention anchor');
});
