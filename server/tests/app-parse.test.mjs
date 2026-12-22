import {test} from 'node:test';
import {execFileSync} from 'node:child_process';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..');

test('the web client scripts parse: node --check over every public/*.js', () => {
  for (const file of ['app.js', 'birthday.js', 'christmas.js', 'icons.js', 'intro.js', 'landing.js', 'notifications.js', 'sw.js', 'usci-schedule.js', 'usci-verify.js']) {
    execFileSync(process.execPath, ['--check', path.join(ROOT, 'public', file)]);
  }
});
