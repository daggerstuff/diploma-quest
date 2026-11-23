import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {defaultDataDir} from '../data-dir.mjs';

function layout() {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'dq-datadir-'));
  const root = path.join(base, 'server');
  const legacy = path.join(base, 'diploma-quest-v3', 'data');
  fs.mkdirSync(root, {recursive: true});
  fs.mkdirSync(legacy, {recursive: true});
  return {base, root, legacy};
}

test('a local upgrade keeps the legacy database when the flat store is absent', t => {
  const {base, root, legacy} = layout();
  t.after(() => fs.rmSync(base, {recursive: true, force: true}));
  fs.writeFileSync(path.join(legacy, 'quest.sqlite'), 'legacy');
  assert.equal(defaultDataDir(root), legacy);
});

test('a fresh checkout uses the flat data directory', t => {
  const {base, root} = layout();
  t.after(() => fs.rmSync(base, {recursive: true, force: true}));
  assert.equal(defaultDataDir(root), path.join(root, 'data'));
});

test('an existing flat database wins over the legacy one', t => {
  const {base, root, legacy} = layout();
  t.after(() => fs.rmSync(base, {recursive: true, force: true}));
  fs.writeFileSync(path.join(legacy, 'quest.sqlite'), 'legacy');
  fs.mkdirSync(path.join(root, 'data'), {recursive: true});
  fs.writeFileSync(path.join(root, 'data', 'quest.sqlite'), 'current');
  assert.equal(defaultDataDir(root), path.join(root, 'data'));
});
