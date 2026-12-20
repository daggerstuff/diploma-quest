import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

// app.js is a browser module (it touches the DOM at load), so lift just the receipt parser
// out of it and exercise the shipped function rather than a copy of its rules.
const SOURCE=fs.readFileSync(path.resolve(import.meta.dirname,'../public/app.js'),'utf8');
const START=SOURCE.indexOf('function parseFocusRaw(raw){');
assert.notEqual(START,-1,'app.js defines parseFocusRaw');
const END=SOURCE.indexOf('\n}',START)+2;
const parseFocusRaw=vm.runInNewContext(`${SOURCE.slice(START,END)}; parseFocusRaw`);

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
