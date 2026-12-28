#!/usr/bin/env node
// Retention-curve report for Diploma Quest, read-only against the activity
// ledger. Aggregate counts only — no per-learner rows are printed or meant to
// be copied into docs (docs/PRIVACY.md posture; DIP-251).
//
//   node scripts/retention-report.mjs                 # report on DQ_DATA_DIR
//                                                     # or server/data/quest.sqlite
//   node scripts/retention-report.mjs --db /path/q.sqlite
//   node scripts/retention-report.mjs --self-check    # seeded temp DB, no prod data
//
// MODEL (stated, not assumed silent):
// - "Active study day" = any activity row whose kind is in STUDY_KINDS below —
//   the rewarded study actions. Casino spins, streak repairs, trail claims and
//   evidence reviews are not study days.
// - Cohort = the player's first active-study local date (America/New_York, the
//   server's own convention — never device locale). D(n) = share of cohort
//   members with an active study day exactly n days after their cohort date.
//   A lag is only measured for cohorts old enough to have reached it.
// - The power-law fit D(n) = D1 * n^-b uses the two smallest measured lags and
//   is validated against the third measured lag (predicted within a factor of
//   two). With fewer than three measured lags, or any fit point at zero, the
//   report prints the measured table and says "insufficient data" — it refuses
//   to extrapolate, per the indie-game-design retention.py honesty rule.
// - Expected active days over the horizon sum measured D(n) where available and
//   the fitted curve beyond. Cost per retained learner-week prices the $25
//   weekly fund (read from server.mjs) against expected active days/7, assuming
//   the learner is funded every week of the horizon.
// - The study-coin liability line uses the live STUDY_COIN_WEEKLY_CAP x the
//   25c-per-coin redeem rate, both read from source — it is a ceiling, not an
//   expected spend.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {DatabaseSync} from 'node:sqlite';
import {CORE_SCHEMA} from '../server/schema.mjs';
import {defaultDataDir} from '../server/data-dir.mjs';
import {createEconomy} from '../server/economy.mjs';
import {countdownConfig} from '../server/countdown.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SERVER_DIR = path.join(ROOT, 'server');

// The rewarded study actions. Keep in sync with the funnel kinds in
// server.mjs /api/ops/funnel plus weekly-goal and course awards.
export const STUDY_KINDS = ['focus', 'module', 'quiz', 'battle', 'course', 'daily', 'weekly', 'weekly-goal'];
const LAGS = [1, 7, 14, 30, 60];
const MIN_COHORT_FOR_LAG = 2;   // a lag needs at least this many eligible learners
const MIN_LAGS_FOR_FIT = 3;     // two to fit, one to validate — retention.py's rule
const FIT_TOLERANCE = 2;        // third measured day must land within 2x of the curve
const TIME_ZONE = 'America/New_York';

const economy = createEconomy({
  one: () => null, all: () => [], run: () => {}, tx: (fn) => fn(),
  uid: () => 'script', now: () => new Date(0).toISOString(),
  localDate: () => '1970-01-01', weekId: () => '1970-W01',
  shiftDate: (d) => d, courseMap: new Map(), CURRICULUM_MODULES: 0,
  err: (status, message) => Object.assign(new Error(message), {status}),
});
const {STUDY_COIN_WEEKLY_CAP} = economy;

function nyDay(iso) {
  return new Intl.DateTimeFormat('en-CA', {timeZone: TIME_ZONE, year: 'numeric', month: '2-digit', day: '2-digit'}).format(new Date(iso));
}
function addDays(day, n) {
  const d = new Date(day + 'T12:00:00Z');
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
function daysBetween(a, b) { // a -> b in whole days
  return Math.round((Date.parse(b + 'T12:00:00Z') - Date.parse(a + 'T12:00:00Z')) / 86400000);
}

function horizonDays(now) {
  const cfg = countdownConfig(process.env);
  const localDay = (ms) => new Intl.DateTimeFormat('en-CA', {timeZone: cfg.timeZone || TIME_ZONE, year: 'numeric', month: '2-digit', day: '2-digit'}).format(new Date(ms));
  return Math.max(0, Math.round((Date.parse(localDay(cfg.target)) - Date.parse(localDay(now.getTime()))) / 86400000));
}

// $25 weekly fund and 25c-per-coin redeem rate, anchored in server.mjs source.
function fundCents() {
  const src = fs.readFileSync(path.join(SERVER_DIR, 'server.mjs'), 'utf8');
  const fund = src.match(/weekly_funds VALUES\(\?,\?,(\d+)\)/);
  const redeem = src.match(/r\.coins\*(\d+)/);
  if (!fund || !redeem) throw new Error('retention-report: fund/redeem anchors not found in server/server.mjs');
  return {fundCents: Number(fund[1]), redeemCentsPerCoin: Number(redeem[1])};
}

export function retentionReport(dbPath, {now = new Date()} = {}) {
  const db = new DatabaseSync(dbPath, {readOnly: true});
  try {
    const today = nyDay(now.toISOString());
    const horizon = horizonDays(now);
    const kinds = STUDY_KINDS.map(() => '?').join(',');
    const rows = db.prepare(
      `SELECT player_id, created FROM activity WHERE kind IN (${kinds}) ORDER BY player_id, created`
    ).all(...STUDY_KINDS);

    // Per-player cohort date and active-day set.
    const players = new Map();
    for (const row of rows) {
      const day = nyDay(row.created);
      let p = players.get(row.player_id);
      if (!p) { p = {first: day, days: new Set()}; players.set(row.player_id, p); }
      p.days.add(day);
      if (day < p.first) p.first = day;
    }

    // D(n): pool every cohort old enough to have reached lag n.
    const measured = LAGS.map((lag) => {
      let eligible = 0, active = 0;
      for (const p of players.values()) {
        if (daysBetween(p.first, today) < lag) continue;
        eligible += 1;
        if (p.days.has(addDays(p.first, lag))) active += 1;
      }
      return {lag, eligible, active, d: eligible ? active / eligible : null};
    });

    // Power-law fit on the two smallest measured lags; validate on the third.
    // A lag is "measured" once enough of its cohort is old enough to reach it;
    // any measured lag at zero retention refuses the fit — silently dropping it
    // would let later lags extrapolate a curve the data contradicts.
    const measuredLags = measured.filter((m) => m.eligible >= MIN_COHORT_FOR_LAG);
    let fit = null, fitStatus = 'insufficient data';
    if (measuredLags.some((m) => m.d === 0)) {
      fitStatus = 'insufficient data — a measured lag has zero retention';
    } else if (measuredLags.length >= MIN_LAGS_FOR_FIT) {
      const [a, b, c] = measuredLags;
      const exponent = Math.log(a.d / b.d) / Math.log(b.lag / a.lag);
      const d1 = a.d * Math.pow(a.lag, exponent);
      const predict = (n) => Math.min(1, d1 * Math.pow(n, -exponent));
      const ratio = predict(c.lag) / c.d;
      // A non-positive exponent means retention is flat or growing — not a
      // decay curve, so there is nothing honest to extrapolate.
      if (exponent <= 0) {
        fitStatus = 'insufficient data — fitted exponent is non-positive (retention is not decaying)';
      } else if (ratio >= 1 / FIT_TOLERANCE && ratio <= FIT_TOLERANCE) {
        fit = {d1, exponent, fittedOn: [a.lag, b.lag], validatedOn: c.lag, thirdRatio: ratio};
        fitStatus = 'fitted';
      } else {
        fitStatus = `insufficient data — third-day check failed (predicted ${predict(c.lag).toFixed(3)} vs measured ${c.d.toFixed(3)} at D${c.lag})`;
      }
    } else {
      fitStatus = `insufficient data — ${measuredLags.length} usable lag${measuredLags.length === 1 ? '' : 's'} (need ${MIN_LAGS_FOR_FIT}: two to fit, one to validate)`;
    }

    // Expected active days over the horizon: measured where available, curve beyond.
    let expectedDays = null, dailyCurve = null;
    if (fit) {
      dailyCurve = (n) => Math.min(1, fit.d1 * Math.pow(n, -fit.exponent));
      expectedDays = 0;
      const measuredByLag = new Map(measured.filter((m) => m.d != null).map((m) => [m.lag, m.d]));
      for (let n = 1; n <= horizon; n++) {
        expectedDays += measuredByLag.has(n) && n <= Math.max(...LAGS) ? measuredByLag.get(n) : dailyCurve(n);
      }
    }

    const {fundCents: fund, redeemCentsPerCoin} = fundCents();
    const fundedWeeks = horizon / 7;
    const coinLiabilityCents = STUDY_COIN_WEEKLY_CAP * redeemCentsPerCoin;
    const retainedWeeks = expectedDays == null ? null : expectedDays / 7;
    const costPerRetainedWeek = retainedWeeks && retainedWeeks > 0
      ? (fund * fundedWeeks) / retainedWeeks / 100
      : null;

    return {
      today, horizonDays: horizon, fundedWeeks,
      learners: players.size,
      measured, fit, fitStatus,
      expectedDays, retainedWeeks, costPerRetainedWeek,
      fundDollarsPerWeek: fund / 100,
      coinLiabilityDollarsPerWeek: coinLiabilityCents / 100,
    };
  } finally {
    db.close();
  }
}

function fmt(n, d = 2) { return n == null ? '—' : Number(n).toLocaleString('en-US', {maximumFractionDigits: d}); }

function printReport(r) {
  console.log('Diploma Quest retention report — aggregate counts only');
  console.log('Active study day kinds: ' + STUDY_KINDS.join(', '));
  console.log('Cohort: first active-study local date (America/New_York). Rerun: node scripts/retention-report.mjs\n');
  console.log(`Learners with study activity: ${r.learners}   horizon: ${r.horizonDays} days (${fmt(r.fundedWeeks, 1)} weeks)`);
  console.log('\nMeasured retention (D(n) = share of cohort active exactly n days after first activity):');
  console.log('  lag   eligible  active   D(n)');
  for (const m of r.measured) {
    console.log(`  D${String(m.lag).padEnd(4)}  ${String(m.eligible).padStart(8)}  ${String(m.active).padStart(6)}   ${m.d == null ? '—' : (m.d * 100).toFixed(1) + '%'}`);
  }
  console.log(`\nPower-law fit D(n)=D1·n^-b: ${r.fitStatus}`);
  if (r.fit) {
    console.log(`  D1=${fmt(r.fit.d1, 3)}  b=${fmt(r.fit.exponent, 3)}  fitted on D${r.fit.fittedOn[0]}/D${r.fit.fittedOn[1]}, validated on D${r.fit.validatedOn} (ratio ${fmt(r.fit.thirdRatio, 2)})`);
    console.log(`  expected active days over ${r.horizonDays}-day horizon: ${fmt(r.expectedDays, 1)}`);
    console.log(`  retained learner-weeks (active days/7): ${fmt(r.retainedWeeks, 1)}`);
    console.log(`  cost per retained learner-week: $${fmt(r.costPerRetainedWeek, 2)}  (vs $${r.fundDollarsPerWeek}/funded week)`);
  }
  console.log(`\nUnit economics context: $${r.fundDollarsPerWeek}/funded week; study-coin liability ceiling $${r.coinLiabilityDollarsPerWeek}/week (${STUDY_COIN_WEEKLY_CAP} coins x ${fundCents().redeemCentsPerCoin}c).`);
}

// ---- self-check: seeded temp DB ----------------------------------------------
function selfCheck() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dq-retention-'));
  const dbPath = path.join(dir, 'quest.sqlite');
  const db = new DatabaseSync(dbPath);
  db.exec(CORE_SCHEMA);
  const insert = db.prepare('INSERT INTO activity(id,player_id,kind,ref,xp,coins,week,created) VALUES(?,?,?,?,0,0,?,?)');
  const mkPlayer = (pid) => {
    db.prepare("INSERT INTO users(id,username,hash,role,created) VALUES(?,?,?,'player','2026-01-01')").run(`u-${pid}`, `u-${pid}`, 'x');
    db.prepare("INSERT INTO players(id,user_id,name) VALUES(?,?,?)").run(pid, `u-${pid}`, pid);
  };
  // One synthetic cohort of 16 learners, all first active 70 days ago, each
  // active on every day 0..L_j — a clean step-decay so the power-law fit has
  // real signal: D1=1.0, D7=14/16, D14=12/16, D30=9/16, D60=3/16.
  const today = nyDay(new Date().toISOString());
  const lengths = [70, 70, 60, 55, 50, 45, 40, 35, 30, 25, 20, 15, 10, 7, 3, 1];
  let n = 0;
  for (const [li, L] of lengths.entries()) {
    mkPlayer(`p${li}`);
    for (let lag = 0; lag <= L; lag++) {
      insert.run(`a${n++}`, `p${li}`, 'focus', `t:${li}:${lag}`, '2026-01-01', new Date(addDays(today, -70 + lag) + 'T15:00:00Z').toISOString());
    }
  }
  // A non-study row that must not count toward activity days.
  insert.run('casino1', 'p0', 'casino', 'spin:x', '2026-01-01', new Date(addDays(today, -69) + 'T15:00:00Z').toISOString());
  db.close();

  const report = retentionReport(dbPath);
  const failures = [];
  const ok = (cond, msg) => { if (!cond) failures.push(msg); };
  ok(report.learners === 16, `expected 16 learners, got ${report.learners}`);
  const at = (lag) => report.measured.find((m) => m.lag === lag);
  ok(at(1).d === 1, `D1 should be 1.0, got ${at(1).d}`);
  ok(Math.abs(at(7).d - 14 / 16) < 1e-9, `D7 should be 14/16, got ${at(7).d}`);
  ok(at(7).eligible === 16, `D7 eligible should be 16, got ${at(7).eligible}`);
  ok(report.fitStatus === 'fitted', `expected a fitted curve, got: ${report.fitStatus}`);
  if (report.fit) {
    ok(report.fit.exponent > 0, `exponent ${report.fit.exponent} should be positive`);
    if (report.horizonDays === 0) {
      // A reached/past countdown target legitimately yields zero horizon,
      // zero expected days and no retained-week cost.
      ok(report.expectedDays === 0, `expectedDays should be 0 at a zero horizon, got ${report.expectedDays}`);
      ok(report.costPerRetainedWeek == null, `costPerRetainedWeek should be null at a zero horizon, got ${report.costPerRetainedWeek}`);
    } else {
      ok(report.expectedDays > 0 && report.expectedDays <= report.horizonDays + 1, `expectedDays ${report.expectedDays} out of range`);
      ok(report.costPerRetainedWeek > 0, 'cost per retained week not computed');
    }
  }
  // Thin-data refusal: a DB with one learner must refuse to extrapolate.
  const dir2 = fs.mkdtempSync(path.join(os.tmpdir(), 'dq-retention-thin-'));
  const thinPath = path.join(dir2, 'quest.sqlite');
  const tdb = new DatabaseSync(thinPath);
  tdb.exec(CORE_SCHEMA);
  tdb.prepare("INSERT INTO users(id,username,hash,role,created) VALUES('u-solo','u-solo','x','player','2026-01-01')").run();
  tdb.prepare("INSERT INTO players(id,user_id,name) VALUES('solo','u-solo','solo')").run();
  const tins = tdb.prepare('INSERT INTO activity(id,player_id,kind,ref,xp,coins,week,created) VALUES(?,?,?,?,0,0,?,?)');
  tins.run('t1', 'solo', 'focus', 'x', '2026-01-01', new Date(addDays(today, -70) + 'T15:00:00Z').toISOString());
  tins.run('t2', 'solo', 'focus', 'y', '2026-01-01', new Date(addDays(today, -69) + 'T15:00:00Z').toISOString());
  tdb.close();
  const thin = retentionReport(thinPath);
  ok(thin.fit == null && thin.fitStatus.startsWith('insufficient data'), `thin DB should refuse extrapolation, got: ${thin.fitStatus}`);
  ok(thin.expectedDays == null, 'thin DB should not compute expected days');

  fs.rmSync(dir, {recursive: true, force: true});
  fs.rmSync(dir2, {recursive: true, force: true});
  if (failures.length) {
    console.error('retention-report self-check FAILED:');
    for (const f of failures) console.error('  - ' + f);
    process.exit(1);
  }
  console.log(`retention-report self-check: OK (synthetic fit=${report.fit ? 'fitted' : 'refused'}, thin=${thin.fitStatus.slice(0, 30)}…)`);
}

function defaultDbPath() {
  if (process.env.DQ_DATA_DIR) return path.join(process.env.DQ_DATA_DIR, 'quest.sqlite');
  return path.join(defaultDataDir(SERVER_DIR), 'quest.sqlite');
}

// Run the CLI only when this file is the entry point, so importing
// retentionReport() (tests, other scripts) does not touch argv or exit.
const invokedAs = process.argv[1] ? fs.realpathSync(process.argv[1]) : null;
const selfPath = fs.realpathSync(fileURLToPath(import.meta.url));
if (invokedAs === selfPath) {
  const args = process.argv.slice(2);
  if (args.includes('--self-check')) {
    selfCheck();
  } else {
    const dbIndex = args.indexOf('--db');
    const dbPath = dbIndex >= 0 ? args[dbIndex + 1] : defaultDbPath();
    if (!fs.existsSync(dbPath)) {
      console.error(`retention-report: no database at ${dbPath} (set DQ_DATA_DIR or --db)`);
      process.exit(2);
    }
    printReport(retentionReport(dbPath));
  }
}
