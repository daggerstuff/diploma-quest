// Writes the committed PWA install icons for the lock surface. Rerun after changing the pixel
// face in server/countdown-art.mjs: node scripts/build_lock_icons.mjs
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {renderLockIcon} from '../server/countdown-art.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const out = path.join(here, '..', 'server', 'public', 'lock');

for (const size of [192, 512]) {
  const file = path.join(out, `icon-${size}.png`);
  fs.writeFileSync(file, renderLockIcon(size));
  console.log(`${path.relative(process.cwd(), file)} ${fs.statSync(file).size} bytes`);
}
