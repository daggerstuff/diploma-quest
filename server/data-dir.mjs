import fs from 'node:fs';
import path from 'node:path';

export function defaultDataDir(root) {
  const current = path.join(root, 'data');
  const legacy = path.join(root, '..', 'diploma-quest-v3', 'data');
  // The flat-layout rename moved the source file but not the ignored database. A
  // checkout that still has progress under the old directory keeps using it until the
  // operator moves the data, instead of opening an empty database and first-time setup.
  if (!fs.existsSync(path.join(current, 'quest.sqlite')) &&
      fs.existsSync(path.join(legacy, 'quest.sqlite'))) {
    return legacy;
  }
  return current;
}
