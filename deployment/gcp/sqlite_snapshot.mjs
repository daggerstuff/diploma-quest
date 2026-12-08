#!/usr/bin/env node
// Fail-closed snapshot of the live quest database.
//
// The old backup ran PRAGMA wal_checkpoint(TRUNCATE), logged the result and
// copied the volume, then deleted the copied -wal/-shm files. When a reader
// held the WAL, the checkpoint reported busy, the main file was missing the
// latest committed transactions, and the WAL holding them was discarded: the
// archive looked healthy and was silently stale. This script refuses to stage
// while a checkpoint cannot complete, stages with VACUUM INTO (a
// self-contained copy, never a hand-assembled main+wal), and proves the
// staged file with PRAGMA integrity_check before anything downstream can see
// it.
//
// It runs directly or from stdin inside the api container, so it never relies
// on its own location or on import.meta:
//   node deployment/gcp/sqlite_snapshot.mjs --db PATH --out PATH
//   docker exec -i deployment-api-1 node - --db /data/quest.sqlite \
//       --out /data/.backup-snapshot.sqlite < deployment/gcp/sqlite_snapshot.mjs
// An already-staged copy can be proved on its own (used by tests):
//   node deployment/gcp/sqlite_snapshot.mjs --check --out PATH
//
// Success: exit 0 and exactly one JSON line on stdout:
//   {"checkpoint":{"busy":0,"log":N,"checkpointed":N},"staged":PATH,"bytes":N,"integrity":"ok"}
// Failure: nonzero exit and exactly one line on stderr; while the checkpoint
// stays busy that line is "checkpoint busy: <json>".

'use strict';

const DEFAULT_RETRIES = 5;
let rmStaged = null; // set in main(); fail() uses it to drop a partial stage
let staged = null;   // once set, a later failure must not leave the stage behind

function fail(line) {
  if (staged && rmStaged) {
    try { rmStaged(staged, { force: true }); } catch { /* best effort */ }
  }
  try { process.stderr.write(line + '\n'); } catch { /* stderr unavailable */ }
  process.exit(1);
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function messageOf(err) {
  return (err && err.message) || String(err);
}

function parseArgs(argv) {
  // argv[1] is the script path when run directly and the `-` stdin marker for
  // `node -`; the flags follow either way. An explicit `--` separator is also
  // accepted.
  let args = argv.slice(2);
  if (args.length > 0 && (args[0] === '-' || args[0] === '--')) args = args.slice(1);
  const opts = { db: null, out: null, check: false };
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === '--check') {
      opts.check = true;
    } else if (arg === '--db' || arg === '--out') {
      const value = args[i + 1];
      if (value === undefined) return { error: 'missing value for ' + arg };
      opts[arg.slice(2)] = value;
      i += 1;
    } else {
      return { error: 'unknown argument: ' + arg };
    }
  }
  if (!opts.out) return { error: '--out PATH is required' };
  if (!opts.check && !opts.db) return { error: '--db PATH is required' };
  return opts;
}

function retriesFromEnv() {
  const raw = parseInt(process.env.DQ_SNAPSHOT_RETRIES, 10);
  return Number.isFinite(raw) && raw >= 0 ? raw : DEFAULT_RETRIES;
}

// Prove a staged copy: it must open read-only and answer a single "ok" row.
// Never deletes: in --check mode the file is not ours, and in stage mode the
// caller owns the staged flag that fail() acts on.
async function prove(DatabaseSync, outPath) {
  let snapshot = null;
  try {
    snapshot = new DatabaseSync(outPath, { readOnly: true });
    const rows = snapshot.prepare('PRAGMA integrity_check').all();
    if (rows.length !== 1 || rows[0].integrity_check !== 'ok') {
      fail('integrity_check failed: ' + JSON.stringify(rows));
    }
  } catch (err) {
    fail('integrity_check failed: ' + messageOf(err));
  } finally {
    if (snapshot) {
      try { snapshot.close(); } catch { /* best effort */ }
    }
  }
}

async function main() {
  const opts = parseArgs(process.argv);
  if (opts.error) fail(opts.error);

  const { DatabaseSync } = await import('node:sqlite');
  const { rmSync, statSync } = await import('node:fs');
  const { resolve } = await import('node:path');
  rmStaged = rmSync;

  if (opts.check) {
    await prove(DatabaseSync, opts.out);
    console.log(JSON.stringify({ staged: opts.out, bytes: statSync(opts.out).size, integrity: 'ok' }));
    return;
  }

  if (resolve(opts.db) === resolve(opts.out)) {
    fail('refusing to snapshot: --db and --out name the same file');
  }

  // DatabaseSync would create a missing file, which is how a snapshot of a
  // vanished database would "succeed" as an empty archive. Preflight instead.
  let dbStat;
  try {
    dbStat = statSync(opts.db);
  } catch {
    fail('cannot open ' + opts.db + ': no such file');
  }
  if (!dbStat.isFile() || dbStat.size === 0) {
    fail('refusing to snapshot: ' + opts.db + ' is not a non-empty database file');
  }

  // VACUUM INTO refuses to overwrite, and a failed run must not leave a stage
  // behind, so clear a stale stage from a crashed run before checkpointing.
  try {
    rmSync(opts.out, { force: true });
  } catch (err) {
    fail('cannot prepare ' + opts.out + ': ' + messageOf(err));
  }

  let source = null;
  try {
    source = new DatabaseSync(opts.db);
  } catch (err) {
    fail('cannot open ' + opts.db + ': ' + messageOf(err));
  }
  const closeSource = () => {
    if (source) {
      try { source.close(); } catch { /* best effort */ }
      source = null;
    }
  };

  const checkpointStmt = source.prepare('PRAGMA wal_checkpoint(TRUNCATE)');
  const retries = retriesFromEnv();
  let checkpoint = null;
  for (let attempt = 0; ; attempt += 1) {
    try {
      checkpoint = checkpointStmt.get();
    } catch (err) {
      closeSource();
      fail('wal checkpoint failed: ' + messageOf(err));
    }
    if (checkpoint && checkpoint.busy === 0) break;
    if (attempt >= retries) {
      closeSource();
      fail('checkpoint busy: ' + JSON.stringify(checkpoint));
    }
    await sleep(100 * (attempt + 1));
  }

  try {
    source.exec('VACUUM INTO ' + "'" + opts.out.replace(/'/g, "''") + "'");
  } catch (err) {
    closeSource();
    fail('stage failed: ' + messageOf(err));
  }
  staged = opts.out;
  closeSource();

  await prove(DatabaseSync, opts.out);
  console.log(JSON.stringify({
    checkpoint,
    staged: opts.out,
    bytes: statSync(opts.out).size,
    integrity: 'ok',
  }));
}

main().catch((err) => fail('snapshot failed: ' + messageOf(err)));
