#!/usr/bin/env node
// Economy pacing and unit-economics model for Diploma Quest, computed from the
// live constants — imports what server/economy.mjs and server/high-roller.mjs
// export, and reads the route-level literals in server.mjs / study.mjs /
// economy.mjs source through anchored patterns that fail loudly if they move.
// Nothing here is copied by hand; every assumption is printed next to its result.
//
//   node scripts/economy-model.mjs              # print the report
//   node scripts/economy-model.mjs --self-check # exit 1 if a constant contradicts
//                                              # its code comment or an anchor drifts
//   node scripts/economy-model.mjs --neurons 800 # AI cost with a measured
//                                              # neurons-per-request figure
//
// Stated assumptions (the model's weak points, on purpose):
// - Time per activity is an estimate, not measured: module practice 20 min,
//   module review 10 min, quiz 10 min (incl. generation), battle 5 min,
//   daily battle 5 min. Focus time is the preset's own minutes.
// - Streak/power/event bonuses are excluded from base rates; they are upside.
// - "Typical week" patterns are declared below; change them, rerun, compare.
// - AI tutor cost uses Cloudflare Workers AI neuron pricing ($0.011 / 1,000
//   neurons, 10,000 neurons/day free — docs/AI_TUTOR.md). Neurons per request
//   is NOT known until measured; --neurons supplies it, default is a guess.
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {createEconomy} from '../server/economy.mjs';
import {countdownConfig} from '../server/countdown.mjs';
import {slotsReport} from './check_slots_ev.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SERVER = path.join(ROOT, 'server');

// ---- live constants -------------------------------------------------------
const economy = createEconomy({
  one: () => null, all: () => [], run: () => {}, tx: (fn) => fn(),
  uid: () => 'script', now: () => new Date(0).toISOString(),
  localDate: () => '1970-01-01', weekId: () => '1970-W01',
  shiftDate: (d) => d, courseMap: new Map(), CURRICULUM_MODULES: 0,
  err: (status, message) => Object.assign(new Error(message), {status}),
});
const {
  FOCUS_PRESETS, XP_PER_LEVEL, STREAK_SHIELD_MAX, STREAK_SHIELD_EVERY,
  STREAK_REPAIR_COINS, WEEKLY_GOAL_MIN, WEEKLY_GOAL_MAX, WEEKLY_GOAL_COINS_MAX,
  CASINO_WEEKLY_BONUS, CASINO_BUY_SPINS_COST, CASINO_BUY_SPINS,
  CASINO_VISIT_GIFT_COINS, CASINO_VISIT_WELCOME_COINS,
  CASINO_CACHE_RATE, CASINO_CACHE_CAP, CASINO_CACHE_MS, CASINO_OFFER_DEFS,
  CASINO_JACKPOT_SEED, CASINO_JACKPOT_CAP, CASINO_JACKPOT_ROLLOVER,
  CASINO_BONUS_TABLE, CASINO_SCHOLAR_MULT,
  ARCADE_XP_SPIN, ARCADE_XP_CHEST, ARCADE_XP_SCHOLAR, ARCADE_XP_JACKPOT, ARCADE_XP_OFFER,
  ARCADE_LEVEL_XP, ARCADE_LEVEL_GIFT_COINS,
  TRAIL_REWARDS, DAILY_XP, DAILY_BATTLE_XP, REVIEW_DAILY_CAP, PRACTICE_DAILY_CAP,
  REVIEW_AFTER_DAYS, STUDY_COIN_WEEKLY_CAP, FUND_MILESTONE_SHARE, FUND_MYSTERY_SHARE,
} = economy;

const curriculum = JSON.parse(fs.readFileSync(path.join(SERVER, 'curriculum.json'), 'utf8'));
const TOTAL_MODULES = curriculum.reduce((s, c) => s + (c.modules?.length || 0), 0);
const TOTAL_CREDITS = curriculum.reduce((s, c) => s + (c.credits || 0), 0);
const TOTAL_COURSES = curriculum.length;

// ---- anchored source literals ----------------------------------------------
// Route-level numbers are not exported; read them from source with patterns
// anchored tightly enough that a refactor fails this script instead of drifting.
const sourceCache = new Map();
function source(file) {
  if (!sourceCache.has(file)) sourceCache.set(file, fs.readFileSync(path.join(SERVER, file), 'utf8'));
  return sourceCache.get(file);
}
function literal(file, pattern, label) {
  const match = source(file).match(pattern);
  if (!match) throw new Error(`economy-model: anchor for ${label} not found in server/${file} — update the pattern`);
  return match.slice(1).map((g) => (g !== undefined && /^\d+(\.\d+)?$/.test(g) ? Number(g) : g));
}
const num = (file, pattern, label) => Number(literal(file, pattern, label)[0]);

const SERVER_MJS = 'server.mjs', STUDY_MJS = 'study.mjs', ECON_MJS = 'economy.mjs';
const [REDEEM_CENTS] = literal(SERVER_MJS, /r\.coins\*(\d+)/, 'redeem cents-per-coin');
const [FUND_CENTS] = literal(SERVER_MJS, /weekly_funds VALUES\(\?,\?,(\d+)\)/, 'weekly fund cents');
const [MODULE_NEW_XP, MODULE_NEW_COINS] = [
  num(SERVER_MJS, /activity\(p\.id,'module',key,(\d+)\+streak\.bonusXp/, 'module practice XP'),
  num(SERVER_MJS, /regularEarn\(p\.id,(\d+)\+streak\.bonusCoins,w\);const r=activity\(p\.id,'module',key/, 'module practice coins'),
];
const [MODULE_REVIEW_XP, MODULE_REVIEW_COINS] = [
  num(SERVER_MJS, /#review:\$\{today\}:\$\{reviews\+1\}`,(\d+)\+streak\.bonusXp/, 'module review XP'),
  num(SERVER_MJS, /regularEarn\(p\.id,(\d+)\+streak\.bonusCoins,w\);const r=activity\(p\.id,'module',`\$\{key\}#review:/, 'module review coins'),
];
const [QUIZ_XP_PERFECT, QUIZ_XP_PARTIAL] = literal(STUDY_MJS, /baseXp=score===total\?(\d+):(\d+)/, 'quiz XP');
const [QUIZ_COINS_PERFECT, QUIZ_COINS_PARTIAL] = literal(STUDY_MJS, /coinWanted=score===total&&total>0\?(\d+):(\d+)/, 'quiz coins');
const [BATTLE_SCORE_XP] = literal(ECON_MJS, /const xp=15\+score\*(\d+)\+streak\.bonusXp/, 'battle score XP');
const [BATTLE_XP_BASE] = literal(ECON_MJS, /const xp=(\d+)\+score\*5\+streak\.bonusXp/, 'battle base XP');
const [DAILY_BATTLE_SCORE_XP] = literal(ECON_MJS, /DAILY_BATTLE_XP\+score\*(\d+)\+streak\.bonusXp/, 'daily battle score XP');
const [COURSE_XP] = literal(SERVER_MJS, /activity\(p\.id,'course',e\.course_id,(\d+),0,weekId\(\)\)/, 'course award XP');
const [WEEKLY_XP] = literal(SERVER_MJS, /activity\(p\.id,'weekly',w,(\d+)\+surprise\.extraXP/, 'weekly vault XP');
const [WEEKLY_COINS] = literal(SERVER_MJS, /regularEarn\(p\.id,(\d+)\+streak\.bonusCoins,w\);const surprise=/, 'weekly vault coins');
const [STREAK_BONUS_MAX_DAYS, STREAK_BONUS_XP_EACH] = literal(ECON_MJS, /bonusXp=Math\.min\(current,(\d+)\)\*(\d+)/, 'streak XP bonus');
const [STREAK_COIN_EVERY_DAYS, STREAK_COIN_BONUS, STREAK_COIN_BASE] = literal(ECON_MJS, /bonusCoins=current%(\d+)===0\?(\d+):(\d+)/, 'streak coin bonus');
const [STUDY_CAP_DEFAULT] = literal(STUDY_MJS, /STUDY_DAILY_CAP\|\|(\d+)/, 'Ellie daily cap fallback');
// study.mjs resolves Number(process.env.STUDY_DAILY_CAP || <fallback>) — mirror it.
const STUDY_CAP = Number(process.env.STUDY_DAILY_CAP || STUDY_CAP_DEFAULT);
const [COURSE_SPINS] = literal(SERVER_MJS, /firstAward\)spins=casinoGrantSpins\(p\.id,(\d+)\)/, 'course spin grant');

// Rewards and milestones are literal arrays in server.mjs; pull the numbers out
// in declaration order.
const rewardsLine = source(SERVER_MJS).match(/const REWARD_PRICE_POINTS=(\[[^\n]*\]);/)?.[1];
const milestoneLine = source(SERVER_MJS).match(/const milestones=(\[[^\n]*\]);/)?.[1];
if (!rewardsLine || !milestoneLine) throw new Error('economy-model: rewards/milestones anchors not found in server/server.mjs');
const REWARDS = [...rewardsLine.matchAll(/coins:(\d+)/g)].map((m) => Number(m[1]));
const MILESTONES_CENTS = [...milestoneLine.matchAll(/cents:(\d+)/g)].map((m) => Number(m[1]));
const REDEEM_COIN_PRICE_CENTS = REDEEM_CENTS; // claims store coins*25 cents

// Mystery Vault surprise table (server.mjs /api/weekly).
const surpriseBlock = source(SERVER_MJS).match(/const surprise=(\[[\s\S]*?\])\[crypto\.randomInt/)?.[1];
if (!surpriseBlock) throw new Error('economy-model: mystery surprise anchor not found');
const SURPRISES = [...surpriseBlock.matchAll(/\{label:'([^']+)',bonusCoins:(\d+),cents:(\d+),extraXP:(\d+)\}/g)]
  .map((m) => ({label: m[1], bonusCoins: Number(m[2]), cents: Number(m[3]), extraXP: Number(m[4])}));
const MYSTERY_AVG_COINS = SURPRISES.reduce((s, x) => s + x.bonusCoins, 0) / SURPRISES.length;
const MYSTERY_AVG_XP = SURPRISES.reduce((s, x) => s + x.extraXP, 0) / SURPRISES.length;
const MYSTERY_AVG_CENTS = SURPRISES.reduce((s, x) => s + x.cents, 0) / SURPRISES.length;

// Streak bonus at a representative 7-day streak (current=7: bonusXp=min(7,5)*10,
// bonusCoins=3 because 7%7===0 — the milestone day, stated not hidden).
const STREAK_7_XP = Math.min(7, STREAK_BONUS_MAX_DAYS) * STREAK_BONUS_XP_EACH;
const STREAK_7_COINS = 7 % STREAK_COIN_EVERY_DAYS === 0 ? STREAK_COIN_BONUS : STREAK_COIN_BASE;

// ---- stated time assumptions (minutes) --------------------------------------
const MIN_PER = {
  'focus sprint': FOCUS_PRESETS.sprint.minutes,
  'focus classic': FOCUS_PRESETS.classic.minutes,
  'focus deep': FOCUS_PRESETS.deep.minutes,
  'module practice': 20,
  'module review': 10,
  'module quiz': 10,
  'review battle': 5,
  'daily battle': 5,
};

// ---- pacing ------------------------------------------------------------------
function xpPerHour(xp, minutes) { return xp / (minutes / 60); }

const ACTIVITY_XP = {
  'focus sprint': {xp: FOCUS_PRESETS.sprint.xp, minutes: MIN_PER['focus sprint'], coins: FOCUS_PRESETS.sprint.coins, spins: FOCUS_PRESETS.sprint.spins},
  'focus classic': {xp: FOCUS_PRESETS.classic.xp, minutes: MIN_PER['focus classic'], coins: FOCUS_PRESETS.classic.coins, spins: FOCUS_PRESETS.classic.spins},
  'focus deep': {xp: FOCUS_PRESETS.deep.xp, minutes: MIN_PER['focus deep'], coins: FOCUS_PRESETS.deep.coins, spins: FOCUS_PRESETS.deep.spins},
  'module practice': {xp: MODULE_NEW_XP, minutes: MIN_PER['module practice'], coins: MODULE_NEW_COINS, spins: 5},
  'module review': {xp: MODULE_REVIEW_XP, minutes: MIN_PER['module review'], coins: MODULE_REVIEW_COINS, spins: 2},
  'module quiz (perfect)': {xp: QUIZ_XP_PERFECT, minutes: MIN_PER['module quiz'], coins: QUIZ_COINS_PERFECT, spins: 0},
  'module quiz (partial)': {xp: QUIZ_XP_PARTIAL, minutes: MIN_PER['module quiz'], coins: QUIZ_COINS_PARTIAL, spins: 0},
  'review battle (2/3)': {xp: BATTLE_XP_BASE + 2 * BATTLE_SCORE_XP, minutes: MIN_PER['review battle'], coins: 'arcade 1-3', spins: 0},
  'daily battle (3/5)': {xp: DAILY_BATTLE_XP + 3 * DAILY_BATTLE_SCORE_XP, minutes: MIN_PER['daily battle'], coins: 'arcade 1-3', spins: 0},
  'daily quest': {xp: DAILY_XP, minutes: 0, coins: 0, spins: 0},
  // The vault row averages the random Mystery Vault surprise into the base
  // 75 XP / 4-coin reward — labelled so the table does not read as guaranteed.
  'weekly vault (avg incl. mystery)': {xp: WEEKLY_XP + MYSTERY_AVG_XP, minutes: 0, coins: WEEKLY_COINS + MYSTERY_AVG_COINS, spins: 10},
  'course award': {xp: COURSE_XP, minutes: 0, coins: 0, spins: COURSE_SPINS},
};

// ---- course completion --------------------------------------------------------
// Each module costs one practice plus spaced reviews over the run. Assumption:
// ~3 reviews per module at REVIEW_AFTER_DAYS spacing inside a ~20-week horizon.
const REVIEWS_PER_MODULE = 3;
const MINUTES_PER_MODULE = MIN_PER['module practice'] + REVIEWS_PER_MODULE * MIN_PER['module review'];
const COURSE_MINUTES = TOTAL_MODULES * MINUTES_PER_MODULE;

// Graduation countdown from the live countdown config (America/New_York target).
function horizonDays() {
  const cfg = countdownConfig(process.env);
  const timeZone = cfg.timeZone || 'America/New_York';
  const localDay = (ms) => new Intl.DateTimeFormat('en-CA', {timeZone, year: 'numeric', month: '2-digit', day: '2-digit'}).format(new Date(ms));
  return Math.max(0, Math.round((Date.parse(localDay(cfg.target)) - Date.parse(localDay(Date.now()))) / 86400000));
}

// ---- coin economy --------------------------------------------------------------
// Study-coin faucet: regularEarn shares one STUDY_COIN_WEEKLY_CAP budget across
// focus/module/weekly/quiz/weekly-goal kinds; the mystery surprise pays bonusCoins
// through the 'mystery' ledger kind, outside that cap but bounded by its reserve.
const coinScenarios = {
  'low (3 days/wk: sprint focus + module practice)': {
    days: 3, perDay: [FOCUS_PRESETS.sprint.coins, MODULE_NEW_COINS],
  },
  'typical (5 days/wk: classic + practice + quiz)': {
    days: 5, perDay: [FOCUS_PRESETS.classic.coins, MODULE_NEW_COINS, (QUIZ_COINS_PERFECT + QUIZ_COINS_PARTIAL) / 2],
  },
  'high (7 days/wk: deep + practice + review + quiz + weekly-goal 20)': {
    days: 7, perDay: [FOCUS_PRESETS.deep.coins, MODULE_NEW_COINS, MODULE_REVIEW_COINS, (QUIZ_COINS_PERFECT + QUIZ_COINS_PARTIAL) / 2, 20 / 7],
  },
};

function scenarioCoinsPerWeek(s) {
  const gross = s.days * s.perDay.reduce((a, b) => a + b, 0);
  // /api/weekly requires four distinct study days before the vault (and its
  // mystery bonus) can be claimed; below that there is no mystery income.
  return Math.min(STUDY_COIN_WEEKLY_CAP, gross) + (s.days >= 4 ? MYSTERY_AVG_COINS : 0);
}

// ---- streak safety (labeled simulation) ---------------------------------------
// Follows economy.mjs touchStreak/streakRepair/weekly-vault rules, not a simplified
// daily coin flip: a study day after a gap of `missed` days is covered only when
// missed <= banked shields (each shield covers one missed day, consumed all-or-
// nothing per gap — a bigger gap does not burn them); a bigger gap breaks the
// chain, which a repair (STREAK_REPAIR_COINS, allowed floor(best/7) times ever)
// restores so the next study day continues the old count — exactly what
// streakRepair() does by rewinding last_date. A claimed weekly vault (4+ study
// days in the funded week) banks one extra shield, capped at STREAK_SHIELD_MAX.
// Fixed-seed Monte Carlo, 2000 learners x 365 days per adherence level — an
// input model, not a policy.
function streakSimulation(p, days = 365, learners = 2000) {
  let rngState = 0x9e3779b9;
  const rand = () => { rngState = (rngState * 1664525 + 1013904223) >>> 0; return rngState / 4294967296; };
  let totalRepairs = 0, totalRepairCoins = 0, totalBreaks = 0, shieldBankSum = 0, streakSum = 0;
  const samples = learners * days;
  for (let l = 0; l < learners; l++) {
    let streak = 0, best = 0, shields = 0, repairsUsed = 0;
    let lastStudy = -1, weekStudyDays = 0;
    for (let d = 0; d < days; d++) {
      if (d > 0 && d % 7 === 0) {
        // Weekly vault claim: 4+ distinct study days banks one shield.
        if (weekStudyDays >= 4 && shields < STREAK_SHIELD_MAX) shields += 1;
        weekStudyDays = 0;
      }
      if (rand() < p) {
        weekStudyDays += 1;
        const missed = lastStudy < 0 ? 0 : d - lastStudy - 1;
        if (missed > 0) {
          if (missed <= shields) {
            shields -= missed; // shield-held gap: chain survives, no bonus day
            streak += 1;
          } else {
            totalBreaks += 1;
            const allowed = Math.floor(best / STREAK_SHIELD_EVERY);
            if (repairsUsed < allowed) {
              repairsUsed += 1; totalRepairs += 1; totalRepairCoins += STREAK_REPAIR_COINS;
              streak += 1; // repaired break continues the old count
            } else streak = 1;
          }
        } else streak += 1;
        lastStudy = d;
        best = Math.max(best, streak);
        if (streak % STREAK_SHIELD_EVERY === 0 && shields < STREAK_SHIELD_MAX) shields += 1;
      }
      shieldBankSum += shields; streakSum += streak;
    }
  }
  return {
    adherence: p,
    breaksPer30d: (totalBreaks / samples) * 30,
    repairsPer30d: (totalRepairs / samples) * 30,
    repairCoinsPer30d: (totalRepairCoins / samples) * 30,
    avgStreak: streakSum / samples,
    avgShields: shieldBankSum / samples,
  };
}

// ---- AI tutor unit cost ---------------------------------------------------------
// Workers AI bills in neurons: $0.011 per 1,000, 10,000 neurons/day free
// (docs/AI_TUTOR.md). Neurons per request must be measured; --neurons supplies it.
const NEURONS_PER_REQUEST = (() => {
  const i = process.argv.indexOf('--neurons');
  const value = i >= 0 ? Number(process.argv[i + 1]) : 800; // unstated guess until measured
  if (!Number.isFinite(value) || value <= 0) {
    throw new Error('--neurons must be a positive number (neurons per tutor request)');
  }
  return value;
})();
const NEURON_PRICE_PER_1K = 0.011;
const FREE_NEURONS_PER_DAY = 10000;
function tutorCost(neuronsPerRequest = NEURONS_PER_REQUEST) {
  const neuronsPerDay = STUDY_CAP * neuronsPerRequest;
  const gross = neuronsPerDay * NEURON_PRICE_PER_1K / 1000;
  const billable = Math.max(0, neuronsPerDay - FREE_NEURONS_PER_DAY);
  const net = billable * NEURON_PRICE_PER_1K / 1000;
  return {
    cap: STUDY_CAP, neuronsPerRequest, neuronsPerDay, grossPerDay: gross, netPerDay: net,
    perFundedWeek: net * 7,
    freeTierLearners: Math.floor(FREE_NEURONS_PER_DAY / neuronsPerDay),
  };
}

// ---- report ---------------------------------------------------------------------
function buildReport() {
  const horizon = horizonDays();
  const weeksToGraduate = horizon / 7;
  const minutesNeeded = COURSE_MINUTES;
  const breakevenHours = minutesNeeded / (weeksToGraduate * 60);

  const courseRows = Object.entries(ACTIVITY_XP).map(([name, a]) => ({
    activity: name, xp: a.xp, minutes: a.minutes,
    xpPerHour: a.minutes ? xpPerHour(a.xp, a.minutes) : null,
    coins: a.coins, spins: a.spins,
  }));

  const coinRows = Object.entries(coinScenarios).map(([name, s]) => ({
    scenario: name, coinsPerWeek: scenarioCoinsPerWeek(s),
    weeksToReward: Object.fromEntries(REWARDS.map((coins) => [coins, coins / scenarioCoinsPerWeek(s)])),
  }));

  // DIP-353 retention pulses: the House Gift, Coin Cache and Study Offers pay
  // arcade coins and (focus offer only) study-gated tickets. This block sizes the
  // worst-case week — including the one-time welcome gift — and its indirect pull
  // on the weekly vault through coin->ticket bundles and ticket offers, against
  // the live EV report's ticket value.
  const retention = (() => {
    const giftPerWeek = 7 * CASINO_VISIT_GIFT_COINS;
    const giftWelcomeWeek = CASINO_VISIT_WELCOME_COINS + 6 * CASINO_VISIT_GIFT_COINS;
    // The cap bounds the unclaimed balance, not total extraction: claiming every
    // CASINO_CACHE_MS yields RATE coins per claim, so the weekly ceiling is
    // claims x rate (waiting longer loses the overflow above the cap).
    const cacheClaimsPerWeek = Math.floor((7 * 24 * 3600e3) / CASINO_CACHE_MS);
    const cachePerWeekMax = cacheClaimsPerWeek * CASINO_CACHE_RATE;
    const {ticketValue} = slotsReport();
    const bundleCoinsPerTicket = CASINO_BUY_SPINS_COST / CASINO_BUY_SPINS;
    // Two distinct offers are picked per day, so the ceiling is the two largest
    // vault demands among the defs: coin rewards convert through the ticket
    // bundle, ticket rewards (the focus offer) pay from the vault directly.
    const offerDemand = (def) => ((def.reward.coins || 0) / bundleCoinsPerTicket + (def.reward.tickets || 0)) * ticketValue;
    const offerDemands = Object.values(CASINO_OFFER_DEFS).map(offerDemand).sort((a, b) => b - a);
    const offersPerDayMax = offerDemands.slice(0, 2).reduce((s, d) => s + d, 0);
    const offersPerWeekMax = 7 * offersPerDayMax;
    const focusTicketsPerWeek = 7 * (CASINO_OFFER_DEFS.focus?.reward?.tickets || 0);
    const coinRewards = Object.values(CASINO_OFFER_DEFS).map((d) => d.reward.coins || 0).filter((c) => c > 0).sort((a, b) => b - a);
    const coinOffersPerWeekMax = 7 * coinRewards.slice(0, 2).reduce((s, c) => s + c, 0);
    const arcadeCoinsPerWeekMax = giftWelcomeWeek + cachePerWeekMax + coinOffersPerWeekMax;
    const indirectVaultCoins = ((giftWelcomeWeek + cachePerWeekMax) / bundleCoinsPerTicket) * ticketValue + offersPerWeekMax;
    return {
      giftPerWeek, giftWelcomeWeek, cachePerWeekMax, offersPerWeekMax, focusTicketsPerWeek,
      welcomeCoins: CASINO_VISIT_WELCOME_COINS,
      arcadeCoinsPerWeekMax, indirectVaultCoinsPerWeek: indirectVaultCoins,
      vaultAllowance: CASINO_WEEKLY_BONUS,
      vaultPressure: indirectVaultCoins / CASINO_WEEKLY_BONUS,
    };
  })();

  // DIP-357/358/359: jackpot and bonus-chest EV deltas per spin. The jackpot is
  // house-funded (pool = unspent-allowance rollover, outside week_coins); the
  // chest pays coins/tickets/respins/scholar prizes. Trigger rates are the
  // independence upper-bound estimates over the 20 shared-reel paylines (per-line
  // numbers are exact; the any-line joint is not), so the cap guard is conservative.
  // Chest prize EV converts tickets and respins at ticketValue coins each and
  // assumes a 1-in-3 correct Scholar answer; the Scholar prize only enters the
  // chest for a player with an eligible review question and budget left, so the
  // eligible and ineligible means are reported separately.
  const arcadeFeatures = (() => {
    const {triggers, ticketValue} = slotsReport();
    // The server draws three distinct prizes by sequential weighted sampling
    // without replacement, then the player picks one uniformly at random (the
    // prizes stay hidden until the pick). The chest's mean prize is therefore the
    // expected average of the drawn options, not one weighted draw.
    const meanPrize = (table) => {
      const value = (e) => {
        if (e.kind === 'coins') return e.coins;
        if (e.kind === 'tickets') return e.spins * ticketValue;
        if (e.kind === 'respins') return ticketValue;
        // scholar: base coins always, doubled on a correct answer (~1/3 chance)
        return e.coins * (1 + (CASINO_SCHOLAR_MULT - 1) / 3);
      };
      const k = Math.min(3, table.length);
      const walk = (pool, drawnSum, drawnCount, prob) => {
        if (drawnCount === k) return prob * (drawnSum / k);
        const total = pool.reduce((s, e) => s + e.weight, 0);
        let acc = 0;
        for (let i = 0; i < pool.length; i++) {
          const rest = pool.slice(0, i).concat(pool.slice(i + 1));
          acc += walk(rest, drawnSum + value(pool[i]), drawnCount + 1, prob * (pool[i].weight / total));
        }
        return acc;
      };
      return walk(table, 0, 0, 1);
    };
    const chestMeanPrizeEligible = meanPrize(CASINO_BONUS_TABLE);
    const chestMeanPrizeIneligible = meanPrize(CASINO_BONUS_TABLE.filter((e) => e.kind !== 'scholar'));
    const chestP = triggers.bonusOnKind4;   // any 4+ kind opens the chest (upper bound)
    const jackpotP = triggers.bonusOnKind5; // any 5-kind pays the pool (upper bound)
    // Expected XP per spin: participation plus rare chest/jackpot bonuses and the
    // Scholar answer when the chest yields the Scholar prize (its weight share).
    const scholarShare = (CASINO_BONUS_TABLE.find((e) => e.kind === 'scholar')?.weight || 0) / CASINO_BONUS_TABLE.reduce((s, e) => s + e.weight, 0);
    const xpPerSpin = ARCADE_XP_SPIN + chestP * (ARCADE_XP_CHEST + scholarShare * ARCADE_XP_SCHOLAR) + jackpotP * ARCADE_XP_JACKPOT;
    return {
      chestTriggerPUpperBound: chestP,
      chestMeanPrizeEligible,
      chestMeanPrizeIneligible,
      chestEVPerSpinEligible: chestP * chestMeanPrizeEligible,
      chestEVPerSpinIneligible: chestP * chestMeanPrizeIneligible,
      jackpotTriggerPUpperBound: jackpotP,
      jackpotPoolSeed: CASINO_JACKPOT_SEED, jackpotPoolCap: CASINO_JACKPOT_CAP,
      jackpotRolloverShare: CASINO_JACKPOT_ROLLOVER,
      jackpotEVPerSpinAtSeedUpperBound: jackpotP * CASINO_JACKPOT_SEED,
      jackpotEVPerSpinAtCapUpperBound: jackpotP * CASINO_JACKPOT_CAP,
      minCoinBet: 20, // betPerLine 1 x HR_LINES 20
      // Arcade level (DIP-362): flat coin gift per level crossed. Level-scaled
      // gifts would grow quadratically against linear XP; the flat gift keeps
      // the faucet bounded at gift/xpPerLevel coins per XP forever.
      levelXp: ARCADE_LEVEL_XP,
      levelGiftCoins: ARCADE_LEVEL_GIFT_COINS,
      giftCoinsPerXp: ARCADE_LEVEL_GIFT_COINS / ARCADE_LEVEL_XP,
      scholarPrizeShare: scholarShare,
      xpPerSpinTypical: xpPerSpin,
      spinsPerLevelTypical: ARCADE_LEVEL_XP / xpPerSpin,
      giftCoinsPerSpinTypical: (ARCADE_LEVEL_GIFT_COINS / ARCADE_LEVEL_XP) * xpPerSpin,
    };
  })();

  const fundSplit = {
    totalCents: FUND_CENTS,
    regularCents: FUND_CENTS - Math.round(FUND_CENTS * FUND_MILESTONE_SHARE) - Math.round(FUND_CENTS * FUND_MYSTERY_SHARE),
    milestoneCents: Math.round(FUND_CENTS * FUND_MILESTONE_SHARE),
    mysteryCents: Math.round(FUND_CENTS * FUND_MYSTERY_SHARE),
  };
  const studyCoinLiabilityCents = STUDY_COIN_WEEKLY_CAP * REDEEM_COIN_PRICE_CENTS;

  const flags = [];
  const coinRtpNote = 'coin spins return ~89.4% at 20 lines (scripts/check_slots_ev.mjs)';
  if (studyCoinLiabilityCents !== fundSplit.regularCents) {
    flags.push(`study-coin ceiling ${STUDY_COIN_WEEKLY_CAP} coins x ${REDEEM_COIN_PRICE_CENTS}c = ${studyCoinLiabilityCents}c vs regular split ${fundSplit.regularCents}c`);
  }
  if (MYSTERY_AVG_CENTS > fundSplit.mysteryCents) {
    flags.push(`mystery surprise avg ${MYSTERY_AVG_CENTS.toFixed(0)}c exceeds mystery reserve ${fundSplit.mysteryCents}c`);
  }

  return {
    constants: {
      XP_PER_LEVEL, STUDY_COIN_WEEKLY_CAP, FUND_CENTS, REDEEM_COIN_PRICE_CENTS,
      STUDY_CAP, CASINO_WEEKLY_BONUS, CASINO_BUY_SPINS_COST, CASINO_BUY_SPINS,
      STREAK_REPAIR_COINS, STREAK_SHIELD_MAX, STREAK_SHIELD_EVERY,
      WEEKLY_GOAL_MIN, WEEKLY_GOAL_MAX, WEEKLY_GOAL_COINS_MAX,
      DAILY_XP, DAILY_BATTLE_XP, REVIEW_DAILY_CAP, PRACTICE_DAILY_CAP, REVIEW_AFTER_DAYS,
      TOTAL_MODULES, TOTAL_CREDITS, TOTAL_COURSES,
    },
    curriculum: {modules: TOTAL_MODULES, credits: TOTAL_CREDITS, courses: TOTAL_COURSES},
    horizonDays: horizon, weeksToGraduate,
    courseMinutes: minutesNeeded, breakevenHoursPerWeek: breakevenHours,
    activityRows: courseRows,
    coinRows, fundSplit, studyCoinLiabilityCents, retention, arcadeFeatures,
    streakRows: [0.6, 0.7, 0.8, 0.9, 0.95].map((p) => streakSimulation(p)),
    tutor: tutorCost(),
    flags,
    notes: [coinRtpNote],
  };
}

function fmt(n, d = 1) { return n == null ? '—' : Number(n).toLocaleString('en-US', {maximumFractionDigits: d}); }

function printReport(r) {
  console.log('Diploma Quest economy model — live constants, stated assumptions');
  console.log('Rerun: node scripts/economy-model.mjs   (AI cost: --neurons N)\n');
  console.log(`Curriculum: ${r.curriculum.courses} courses / ${r.curriculum.modules} modules / ${r.curriculum.credits} credits`);
  console.log(`Graduation countdown: ${fmt(r.horizonDays, 0)} days (${fmt(r.weeksToGraduate, 1)} weeks); XP_PER_LEVEL=${r.constants.XP_PER_LEVEL}`);
  console.log(`Course time budget: ${fmt(r.courseMinutes / 60, 1)} h of module work (${MINUTES_PER_MODULE} min/module x ${TOTAL_MODULES})`);
  console.log(`Breakeven study load for on-time: ${fmt(r.breakevenHoursPerWeek, 2)} h/week\n`);

  console.log('XP per activity (base rates; streak/power/event bonuses excluded):');
  for (const a of r.activityRows) {
    console.log(`  ${a.activity.padEnd(24)} ${fmt(a.xp, 1).padStart(8)} XP  ${String(a.minutes).padStart(3)} min  ${a.xpPerHour ? fmt(a.xpPerHour, 0).padStart(5) + ' XP/h' : '     —'}  coins=${a.coins}`);
  }

  console.log('\nStudy-coin scenarios (cap ' + r.constants.STUDY_COIN_WEEKLY_CAP + '/wk shared across earn kinds; mystery bonus outside cap):');
  for (const c of r.coinRows) {
    console.log(`  ${c.scenario}: ${fmt(c.coinsPerWeek, 1)} coins/wk`);
    console.log(`    weeks to afford: ` + REWARDS.map((coins) => `${coins}c=${fmt(c.weeksToReward[coins], 1)}wk`).join('  '));
  }
  console.log(`  reward prices ${REWARDS.join('/')} coins at ${r.constants.REDEEM_COIN_PRICE_CENTS}c each = $${(REWARDS[0] * r.constants.REDEEM_COIN_PRICE_CENTS / 100)}…$${(REWARDS[4] * r.constants.REDEEM_COIN_PRICE_CENTS / 100)}`);

  console.log('\nWeekly fund split (cents): ' + JSON.stringify(r.fundSplit));
  console.log(`  max study-coin liability at cap: ${r.constants.STUDY_COIN_WEEKLY_CAP} coins x ${r.constants.REDEEM_COIN_PRICE_CENTS}c = ${r.studyCoinLiabilityCents}c vs regular split ${r.fundSplit.regularCents}c`);

  console.log('\nRetention pulses (arcade coins only; tickets stay study-earned):');
  console.log(`  house gift ${r.retention.giftPerWeek}/wk steady, ${r.retention.giftWelcomeWeek} welcome week, coin cache <=${r.retention.cachePerWeekMax}/wk, study offers <=${fmt(r.retention.offersPerWeekMax, 0)} vault coins/wk (incl. <=${r.retention.focusTicketsPerWeek} focus tickets)`);
  console.log(`  max arcade-coin faucet ${fmt(r.retention.arcadeCoinsPerWeekMax, 0)}/wk (welcome week) -> indirect vault pull ~${fmt(r.retention.indirectVaultCoinsPerWeek, 0)} coins/wk vs allowance ${r.retention.vaultAllowance} (${(r.retention.vaultPressure * 100).toFixed(1)}%)`);

  console.log('\nArcade features (DIP-357/358/359/362; trigger rates are independence upper bounds):');
  console.log(`  bonus chest trigger <=${(r.arcadeFeatures.chestTriggerPUpperBound * 100).toFixed(2)}%/spin; mean prize ~${fmt(r.arcadeFeatures.chestMeanPrizeEligible, 0)} coins-equiv eligible / ~${fmt(r.arcadeFeatures.chestMeanPrizeIneligible, 0)} ineligible -> EV ~${fmt(r.arcadeFeatures.chestEVPerSpinEligible, 2)} / ${fmt(r.arcadeFeatures.chestEVPerSpinIneligible, 2)} coins/spin`);
  console.log(`  jackpot trigger <=${(r.arcadeFeatures.jackpotTriggerPUpperBound * 100).toFixed(3)}%/spin; EV/spin <=${fmt(r.arcadeFeatures.jackpotEVPerSpinAtSeedUpperBound, 3)} coins at seed ${r.arcadeFeatures.jackpotPoolSeed}, <=${fmt(r.arcadeFeatures.jackpotEVPerSpinAtCapUpperBound, 2)} at cap ${r.arcadeFeatures.jackpotPoolCap} (${(r.arcadeFeatures.jackpotEVPerSpinAtCapUpperBound / r.arcadeFeatures.minCoinBet * 100).toFixed(1)}% of min coin bet)`);
  console.log(`  arcade level: ${r.arcadeFeatures.levelXp} XP/level, +${r.arcadeFeatures.levelGiftCoins} coins per level (Scholar share ${(r.arcadeFeatures.scholarPrizeShare * 100).toFixed(0)}%) -> ~${fmt(r.arcadeFeatures.spinsPerLevelTypical, 0)} spins/level, gift faucet ${fmt(r.arcadeFeatures.giftCoinsPerSpinTypical, 3)} coins/spin (${(r.arcadeFeatures.giftCoinsPerSpinTypical / r.arcadeFeatures.minCoinBet * 100).toFixed(1)}% of min bet)`);

  console.log('\nStreak safety (simulation, 2000 learners x 365d, fixed seed):');
  console.log('  adherence  breaks/30d  repairs/30d  repair coins/30d  avg streak  avg shields');
  for (const s of r.streakRows) {
    console.log(`  ${(s.adherence * 100).toFixed(0).padStart(5)}%     ${fmt(s.breaksPer30d, 1).padStart(8)}  ${fmt(s.repairsPer30d, 1).padStart(10)}  ${fmt(s.repairCoinsPer30d, 0).padStart(15)}  ${fmt(s.avgStreak, 1).padStart(9)}  ${fmt(s.avgShields, 1).padStart(10)}`);
  }

  console.log('\nAI tutor unit cost (Workers AI neurons; STUDY_DAILY_CAP=' + r.tutor.cap + '):');
  console.log(`  assumed ${r.tutor.neuronsPerRequest} neurons/request -> ${fmt(r.tutor.neuronsPerDay, 0)} neurons/day/learner`);
  console.log(`  gross $${fmt(r.tutor.grossPerDay, 4)}/day, net of 10k free neurons $${fmt(r.tutor.netPerDay, 4)}/day, $${fmt(r.tutor.perFundedWeek, 4)}/funded week`);
  console.log(`  free tier covers ~${r.tutor.freeTierLearners} learners at the cap`);

  if (r.flags.length) {
    console.log('\nFlags (computed value vs code comment/claim):');
    for (const f of r.flags) console.log('  ! ' + f);
  }
  for (const n of r.notes) console.log('  note: ' + n);
}

function selfCheck(r) {
  const failures = [];
  const ok = (cond, msg) => { if (!cond) failures.push(msg); };
  // Anchor sanity: every extracted literal landed in a plausible range.
  ok(r.constants.XP_PER_LEVEL === 300, `XP_PER_LEVEL ${r.constants.XP_PER_LEVEL} changed — update model expectations`);
  ok(r.constants.STUDY_COIN_WEEKLY_CAP > 0 && r.constants.STUDY_COIN_WEEKLY_CAP <= 200, `study-coin cap ${r.constants.STUDY_COIN_WEEKLY_CAP} implausible`);
  ok(REWARDS.length === 5 && MILESTONES_CENTS.length > 0, 'reward/milestone extraction incomplete');
  ok(Number.isFinite(r.breakevenHoursPerWeek) && r.breakevenHoursPerWeek > 0, `breakeven hours ${r.breakevenHoursPerWeek} invalid`);
  ok(r.tutor.netPerDay >= 0, 'tutor cost negative');
  ok(r.streakRows.every((s) => s.breaksPer30d >= 0 && s.repairsPer30d <= s.breaksPer30d), 'streak simulation inconsistent');
  // A paytable-scale edit that zeroes XP or coins must fail loudly.
  ok(r.activityRows.every((a) => a.xp >= 0), 'negative XP row');
  ok(r.coinRows.every((c) => c.coinsPerWeek > 0), 'a coin scenario earns nothing — faucet constants broke');
  // DIP-353: the retention faucet must stay a rounding error against the vault —
  // if gift/cache/offer sizing ever rivals the weekly allowance, the study gate
  // is leaking and the constants need re-auditing before they ship wider.
  ok(r.retention.vaultPressure < 0.25, `retention faucet pulls ${fmt(r.retention.vaultPressure * 100, 1)}% of the weekly vault — re-audit DIP-353 sizing`);
  ok(r.retention.arcadeCoinsPerWeekMax < CASINO_WEEKLY_BONUS, 'retention faucet exceeds the weekly coin allowance');
  // DIP-357: at a full pool the jackpot must stay a spectacle, not a second RTP —
  // its upper-bound EV stays under a quarter of the minimum coin bet.
  ok(r.arcadeFeatures.jackpotEVPerSpinAtCapUpperBound < r.arcadeFeatures.minCoinBet * 0.25,
    `jackpot EV upper bound at cap ${fmt(r.arcadeFeatures.jackpotEVPerSpinAtCapUpperBound, 2)} coins/spin >= 25% of min bet — re-audit pool cap`);
  // DIP-362: the level gift must stay a rounding error against the coin-mode house
  // edge (~10% of the 20-coin min bet ≈ 2 coins/spin). The flat gift is bounded;
  // a level-scaled gift would breach this as levels climb.
  ok(r.arcadeFeatures.giftCoinsPerSpinTypical < r.arcadeFeatures.minCoinBet * 0.1,
    `arcade level gift ${fmt(r.arcadeFeatures.giftCoinsPerSpinTypical, 3)} coins/spin >= 10% of min bet — re-audit DIP-362 sizing`);
  if (failures.length) {
    console.error('economy-model self-check FAILED:');
    for (const f of failures.filter(Boolean)) console.error('  - ' + f);
    process.exit(1);
  }
  console.log('economy-model self-check: OK');
}

const isSelfCheck = process.argv.includes('--self-check');
const report = buildReport();
if (isSelfCheck) selfCheck(report); else printReport(report);
