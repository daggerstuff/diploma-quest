#!/usr/bin/env node
// Exact expected-value report for Ellie's Slots, computed from the live machine
// constants in server/high-roller.mjs — never copied, so a paytable or strip edit
// changes this output (and --self-check fails loudly if the house edge disappears).
//
//   node scripts/check_slots_ev.mjs            # print the report
//   node scripts/check_slots_ev.mjs --self-check   # exit 1 if the house position breaks
//
// MODEL (stated, not assumed silent):
// - Each reel stop is uniform over HR_STRIP_LENGTH positions; for any fixed visible
//   row the strip slot is therefore uniform, so one cell's symbol is uniform over
//   the reel's strip slots (nulls included).
// - The star scatter is an independent per-cell overlay: P(star)=1/HR_STAR_MODULUS
//   for each of the 15 cells (hash % HR_STAR_MODULUS === 0 in high-roller.mjs),
//   replacing whatever the strip showed. The 15 star
//   events are independent, so the scatter count is Binomial(15, STAR_P).
// - Paylines are evaluated with the engine's own evaluateLine(); because every row
//   of a reel has the same marginal, all HR_LINES lines have identical EV, so the
//   machine EV is HR_LINES * E[line multiplier] * betPerLine * lines^2 / ... — see
//   the code. Enumeration is exact (no Monte Carlo): the per-reel outcome space is
//   ~14 symbols, so one line is 14^5 ≈ 538k tuples evaluated once and reused.
// - Coin-mode RTP scales with the number of active lines L: each winning line pays
//   multiplier * totalBet, so RTP = E[line multiplier] * L. Reported at L=20 (max)
//   and per bet option; fewer lines are strictly worse for the player.
// - Ticket mode is fixed at betPerLine=1, lines=20 (totalBet=20) and pays from the
//   weekly vault, capped at CASINO_WEEKLY_BONUS coins per week.
// - Scatter stars award 10 tickets (not coins) in both modes; the ticket value is
//   solved self-consistently as V = coinEV / (1 - 10*P(>=3 stars)).
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {
  HR_REELS, HR_ROWS, HR_STRIP_LENGTH, HR_LINES, HR_BET_OPTIONS,
  HR_PAYTABLE, HR_PAYLINES, HR_BASE_REELS, HR_STAR_MODULUS, evaluateLine,
} from '../server/high-roller.mjs';
import {MACHINES, DEFAULT_MACHINE_ID, machineById} from '../server/machines.mjs';
import {createEconomy} from '../server/economy.mjs';

// Read the casino constants from the live economy factory. The factory's database
// helpers are never invoked for these reads, so inert stubs are safe.
const economy = createEconomy({
  one: () => null, all: () => [], run: () => {}, tx: (fn) => fn(),
  uid: () => 'script', now: () => new Date(0).toISOString(),
  localDate: () => '1970-01-01', weekId: () => '1970-W01',
  shiftDate: (d) => d, courseMap: new Map(), CURRICULUM_MODULES: 0,
  err: (status, message) => Object.assign(new Error(message), {status}),
});
const {
  CASINO_WEEKLY_BONUS, CASINO_BUY_SPINS_COST, CASINO_BUY_SPINS, CASINO_VAULT_SURGE_MULT,
  WORLD_BOSS_HP, WORLD_BOSS_BOUNTY, WORLD_BOSS_DMG_LO, WORLD_BOSS_DMG_HI,
  WORLD_BOSS_CHIP_LO, WORLD_BOSS_CHIP_HI,
} = economy;

const STAR_P = 1 / HR_STAR_MODULUS;
const CELLS = HR_REELS * HR_ROWS;

// Per-reel outcome distribution for one visible cell: scatter overlay plus the
// uniform strip slot (nulls are real outcomes — they break paylines).
function reelOutcomes(reelSymbols, starP) {
  const counts = new Map();
  for (const symbol of reelSymbols) counts.set(symbol, (counts.get(symbol) || 0) + 1);
  const outcomes = [[ 'star', starP ]];
  for (const [symbol, count] of counts) {
    outcomes.push([symbol, ((1 - starP) * count) / reelSymbols.length]);
  }
  return outcomes;
}

// Exact E[line multiplier] plus the full win-count histogram for one machine
// config: every payline sees the same per-reel marginals, so one enumeration
// serves all HR_LINES lines and the DIP-353 trigger audit (how rare are 4+/5-kind
// hits and star scatters?).
function enumerateLine(machine) {
  const starP = 1 / (machine.scatterModulus || HR_STAR_MODULUS);
  const reelOutcomesFor = Array.from({ length: HR_REELS }, (_, reel) => reelOutcomes(machine.reels[reel], starP));
  let eLine = 0;
  const hist = new Map(); // win count (0 = no win) -> probability
  const combo = new Array(HR_REELS);
  const walk = (reel, prob) => {
    if (reel === HR_REELS) {
      const win = evaluateLine(combo, machine);
      const count = win ? win.count : 0;
      hist.set(count, (hist.get(count) || 0) + prob);
      if (win) eLine += prob * win.multiplier;
      return;
    }
    for (const [symbol, p] of reelOutcomesFor[reel]) {
      combo[reel] = symbol;
      walk(reel + 1, prob * p);
    }
  };
  walk(0, 1);
  return { eLine, hist };
}

function binomialTail(n, p, k) {
  // P(X >= k) for X ~ Binomial(n, p), computed exactly enough for reporting.
  let sum = 0;
  for (let i = k; i <= n; i++) {
    let c = 1;
    for (let j = 0; j < i; j++) c = (c * (n - j)) / (j + 1);
    sum += c * p ** i * (1 - p) ** (n - i);
  }
  return sum;
}

export function slotsReport() {
  const classicMachine = machineById(DEFAULT_MACHINE_ID);
  const { eLine, hist } = enumerateLine(classicMachine);
  // DIP-360: every registered machine must keep the classic EV. Each machine's
  // engine config is enumerated with the same exact line walk.
  const machines = MACHINES.map((m) => {
    const line = m.id === classicMachine.id ? { eLine } : enumerateLine(m);
    return { id: m.id, eLine: line.eLine, matchesClassic: Math.abs(line.eLine - eLine) < 1e-12, lines: m.lines || HR_LINES };
  });
  const pLine = (k) => [...hist.entries()].filter(([count]) => count >= k).reduce((s, [, p]) => s + p, 0);
  const pLine3 = pLine(3), pLine4 = pLine(4), pLine5 = hist.get(5) || 0;
  // Lines share reels, so the joint is not independent; the any-line figure is an
  // independence estimate 1-(1-p)^20 — an upper-ish bound used only to size how
  // rare a bonus trigger would be, not for payout math.
  const anyLineEstimate = (p) => 1 - (1 - p) ** HR_LINES;
  const anyLine3Estimate = anyLineEstimate(pLine3), anyLine4Estimate = anyLineEstimate(pLine4), anyLine5Estimate = anyLineEstimate(pLine5);
  const pScatter3 = binomialTail(CELLS, STAR_P, 3);
  const pScatter2 = binomialTail(CELLS, STAR_P, 2);
  const scatterTicketsPerSpin = 10 * pScatter3;

  // A ticket's value in arcade coins: each ticket-mode spin returns coinEV plus
  // 10*P(>=3 stars) expected tickets, so V = coinEV + tickets*V.
  const coinMode = {};
  for (const betPerLine of HR_BET_OPTIONS) {
    const lines = HR_LINES;
    const totalBet = betPerLine * lines;
    const ev = eLine * betPerLine * lines * lines; // L lines × E[mult] × totalBet
    coinMode[betPerLine] = {
      betPerLine, lines, totalBet, evPerSpin: ev,
      rtp: ev / totalBet, // = eLine * lines
    };
  }

  const ticketTotalBet = HR_LINES; // betPerLine 1 × 20 lines
  const ticketCoinEV = eLine * ticketTotalBet * ticketTotalBet;
  const ticketValue = ticketCoinEV / (1 - scatterTicketsPerSpin);
  const bundleEV = CASINO_BUY_SPINS * ticketValue;

  // World Boss EV from the live tuning constants: uniform damage in
  // [DMG_LO,DMG_HI], uniform chip in [CHIP_LO,CHIP_HI] per strike (event
  // casino multipliers excluded — baseline event), bounty capped by the
  // remaining weekly room (a fresh-week assumption, stated not hidden).
  const boss = (() => {
    const hp = WORLD_BOSS_HP;
    const strikes = new Array(hp + 1).fill(0);
    for (let h = 1; h <= hp; h++) {
      let acc = 0;
      for (let d = WORLD_BOSS_DMG_LO; d <= WORLD_BOSS_DMG_HI; d++) acc += strikes[Math.max(0, h - d)];
      strikes[h] = 1 + acc / (WORLD_BOSS_DMG_HI - WORLD_BOSS_DMG_LO + 1);
    }
    const expectedStrikes = strikes[hp];
    const expectedChips = expectedStrikes * (WORLD_BOSS_CHIP_LO + WORLD_BOSS_CHIP_HI) / 2;
    return {
      hp, bounty: WORLD_BOSS_BOUNTY, dmgRange: [WORLD_BOSS_DMG_LO, WORLD_BOSS_DMG_HI],
      chipRange: [WORLD_BOSS_CHIP_LO, WORLD_BOSS_CHIP_HI], expectedStrikes,
      expectedCoinsPerKill: WORLD_BOSS_BOUNTY + expectedChips,
      ticketCost: expectedStrikes * ticketValue,
      netEVPerKill: WORLD_BOSS_BOUNTY + expectedChips - expectedStrikes * ticketValue,
    };
  })();

  // Reference funded week: the pattern behind the "~235 tickets" sizing comment —
  // per day one classic + one deep focus (25 tickets), one new module (5) and one
  // review (2); plus the weekly vault's 10. Stated so the number can be audited.
  const week = (() => {
    const perDay = economy.FOCUS_PRESETS.classic.spins + economy.FOCUS_PRESETS.deep.spins + 5 + 2;
    const tickets = perDay * 7 + 10;
    const demand = tickets * ticketValue; // ticketValue is scatter-inclusive
    return {
      ticketsPerWeek: tickets,
      coinDemandPerWeek: demand,
      weeklyBonus: CASINO_WEEKLY_BONUS,
      coversDemand: demand <= CASINO_WEEKLY_BONUS,
      vaultSurgeAllowance: CASINO_WEEKLY_BONUS * CASINO_VAULT_SURGE_MULT,
    };
  })();

  return {
    eLine, machines, pScatter3, pScatter2, scatterTicketsPerSpin,
    triggers: {
      pLine3, pLine4, pLine5, anyLine3Estimate, anyLine4Estimate, anyLine5Estimate,
      // Candidate bonus-trigger estimates: per-line hits are exact, any-line hits use the
      // independence estimate over the 20 shared-reel paylines, and the star/kind union
      // ignores their overlap (both are rare enough to treat the sum as an upper bound).
      bonusOnScatter: pScatter3,
      bonusOnKind4: anyLine4Estimate,
      bonusOnKind5: anyLine5Estimate,
      bonusOnEither: pScatter3 + anyLine4Estimate,
    },
    coinMode, ticketTotalBet, ticketCoinEV, ticketValue,
    buyBundle: {cost: CASINO_BUY_SPINS_COST, tickets: CASINO_BUY_SPINS, ev: bundleEV, rtp: bundleEV / CASINO_BUY_SPINS_COST},
    boss, week,
  };
}

function fmt(n, digits = 2) {
  return Number(n).toLocaleString('en-US', {maximumFractionDigits: digits});
}

function printReport(r) {
  console.log('Ellie Slots — exact EV report');
  console.log(`Model: uniform reel stops over ${HR_STRIP_LENGTH}-slot strips; star overlay P=1/${HR_STAR_MODULUS} per cell;`);
  console.log('enumeration is exact (one payline marginal shared by all 20 lines).');
  console.log('Rerun: node scripts/check_slots_ev.mjs\n');
  console.log(`E[line multiplier]        ${fmt(r.eLine, 6)}`);
  console.log(`Machines verified         ${r.machines.map((m) => `${m.id}: ${m.matchesClassic ? 'EV = classic' : 'EV MISMATCH'}`).join(' · ')}`);
  console.log(`P(>=3 stars in view)      ${fmt(r.pScatter3, 6)}  -> ${fmt(r.scatterTicketsPerSpin, 4)} tickets/spin expected (star overlay 1/${HR_STAR_MODULUS}/cell)`);
  console.log(`P(>=2 stars in view)      ${fmt(r.pScatter2, 6)}`);
  console.log('\nTrigger audit (DIP-353): per-line exact, any-line = independence estimate over 20 lines');
  console.log(`  P(line 3+ kind) ${fmt(r.triggers.pLine3, 6)}   any-line est. ${fmt(r.triggers.anyLine3Estimate, 5)}`);
  console.log(`  P(line 4+ kind) ${fmt(r.triggers.pLine4, 6)}   any-line est. ${fmt(r.triggers.anyLine4Estimate, 5)}`);
  console.log(`  P(line 5 kind)  ${fmt(r.triggers.pLine5, 8)}   any-line est. ${fmt(r.triggers.anyLine5Estimate, 7)}`);
  console.log(`  bonus on 3* scatter        ${fmt(r.triggers.bonusOnScatter, 6)}`);
  console.log(`  bonus on any 4+ kind       ${fmt(r.triggers.bonusOnKind4, 6)}`);
  console.log(`  bonus on any 5-kind        ${fmt(r.triggers.bonusOnKind5, 7)}`);
  console.log(`  bonus on 3* or any 4+      ${fmt(r.triggers.bonusOnEither, 6)}`);
  console.log('\nCoin spins (bet per line x 20 lines; RTP = E[line] x active lines, so fewer lines pay worse):');
  for (const m of Object.values(r.coinMode)) {
    console.log(`  bet ${String(m.betPerLine).padStart(2)}  total bet ${String(m.totalBet).padStart(3)}  EV/spin ${fmt(m.evPerSpin, 2).padStart(10)}  RTP ${(m.rtp * 100).toFixed(2)}%`);
  }
  console.log(`\nTicket spin (1 x 20, pays from weekly vault)`);
  console.log(`  EV coin payout/spin     ${fmt(r.ticketCoinEV, 3)}`);
  console.log(`  ticket value (incl. scatter awards)  ${fmt(r.ticketValue, 3)} coins`);
  console.log(`  buy bundle: ${r.buyBundle.tickets} tickets for ${r.buyBundle.cost} coins -> EV ${fmt(r.buyBundle.ev, 2)} (${(r.buyBundle.rtp * 100).toFixed(1)}%)`);
  console.log('\nWorld Boss (' +
    `${r.boss.hp} HP, dmg ${r.boss.dmgRange[0]}-${r.boss.dmgRange[1]}, bounty ${r.boss.bounty}, chip ${r.boss.chipRange[0]}-${r.boss.chipRange[1]}/strike):`);
  console.log(`  expected strikes ${fmt(r.boss.expectedStrikes, 2)}  coins/kill ${fmt(r.boss.expectedCoinsPerKill, 2)}  ticket cost ${fmt(r.boss.ticketCost, 2)}  net EV ${fmt(r.boss.netEVPerKill, 2)}`);
  console.log('\nWeekly vault sizing (reference week: ' +
    `${r.week.ticketsPerWeek} tickets = 2 focus + 1 practice + 1 review per day + weekly vault):`);
  console.log(`  ticket coin demand ${fmt(r.week.coinDemandPerWeek, 0)} vs allowance ${r.week.weeklyBonus} (surge ${r.week.vaultSurgeAllowance}) — covers: ${r.week.coversDemand}`);
}

function selfCheck(r) {
  const failures = [];
  const ok = (cond, msg) => { if (!cond) failures.push(msg); };
  // The house must keep an edge in every coin mode, and the ticket machine must
  // stay below the 20-coins-per-ticket bundle price it is compared against.
  for (const m of Object.values(r.coinMode)) {
    ok(m.rtp > 0 && m.rtp < 1, `coin bet ${m.betPerLine}: RTP ${m.rtp} outside (0,1) — paytable/strip edit broke the house position`);
  }
  ok(r.ticketValue > 0 && r.ticketValue < CASINO_BUY_SPINS_COST / CASINO_BUY_SPINS,
    `ticket value ${r.ticketValue} not below the 20-coin bundle price — the buy bundle is no longer a sink`);
  ok(r.ticketCoinEV > 10 && r.ticketCoinEV < 30,
    `ticket EV ${r.ticketCoinEV} drifted far from the ~17-coin sizing claim in economy.mjs`);
  ok(r.pScatter3 > 0 && r.pScatter3 < 0.05, `P(>=3 stars) ${r.pScatter3} implausible`);
  // DIP-353 audit invariants: the scatter alone is far too rare to carry a bonus
  // round, and 5-kind hits are jackpot-rare — both findings must stay true or the
  // published numbers in docs/ARCADE.md are stale.
  ok(r.pScatter3 < 0.01, `P(>=3 stars) ${r.pScatter3} — scatter is no longer too rare to reject as the sole bonus trigger`);
  ok(r.machines.every((m) => m.matchesClassic),
    `machine EV drifted from classic: ${r.machines.filter((m) => !m.matchesClassic).map((m) => m.id).join(', ')}`);
  ok(r.triggers.pLine5 > 0 && r.triggers.anyLine5Estimate < 0.001, `5-kind frequency drifted: line ${r.triggers.pLine5}, any-line estimate ${r.triggers.anyLine5Estimate}`);
  // The vault sizing is a reported finding, not an invariant: fail only if the
  // reference week's demand lands absurdly far from the allowance, or if the
  // Vault-surge multiplier drifts from doubling the base allowance.
  ok(CASINO_VAULT_SURGE_MULT === 2,
    `Vault-surge multiplier ${CASINO_VAULT_SURGE_MULT} — active-power cap no longer exactly twice the base ${CASINO_WEEKLY_BONUS}`);
  const ratio = r.week.coinDemandPerWeek / r.week.weeklyBonus;
  ok(ratio > 0.5 && ratio < 1.5, `reference week demand/allowance ratio ${ratio.toFixed(2)} — vault sizing claim broke`);
  if (failures.length) {
    console.error('slots EV self-check FAILED:');
    for (const f of failures) console.error('  - ' + f);
    process.exit(1);
  }
  console.log('slots EV self-check: OK');
}

// Only print/self-check when run directly — economy-model.mjs imports slotsReport()
// for the ticket value and must not inherit this script's CLI side effects.
const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const isSelfCheck = process.argv.includes('--self-check');
  const report = slotsReport();
  if (isSelfCheck) selfCheck(report); else printReport(report);
}
