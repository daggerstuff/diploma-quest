import {test} from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {readdirSync} from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..');

test('the web client scripts parse: node --check over every public/*.js', () => {
  const scripts = readdirSync(path.join(ROOT, 'public')).filter(name => name.endsWith('.js')).sort();
  assert.ok(scripts.includes('arcade.js'), 'the directory listing finds the arcade module');
  for (const file of scripts) {
    execFileSync(process.execPath, ['--check', path.join(ROOT, 'public', file)]);
  }
});
