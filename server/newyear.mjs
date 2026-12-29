// Server-owned seasonal policy. Like the birthday window, the device clock and locale never
// decide whether New Year Mode is on; every client reads the server's answer.
import crypto from 'node:crypto';
import {targetInstant} from './countdown.mjs';

export const NEW_YEAR_TIME_ZONE = 'America/New_York';
export const NEW_YEAR_PROMISE_GOAL = 12;

// One self-improvement prompt for every day of the season, chosen deterministically from
// the player and the date so a retry cannot reroll the reflection.
export const NEW_YEAR_PROMPTS = Object.freeze([
  'Name one small habit that would make tomorrow 1% easier.',
  'Pick one thing you want to understand better this year, and write it down.',
  'Choose the smallest step toward your next chapter and start there.',
  'What is one distraction you can set aside for tonight\'s study block?',
  'Write one sentence about the person you are becoming this year.',
  'Pick one lesson from last year that still helps you move forward.',
  'What is one kind thing you can do for your future self today?',
  'Choose a study space or time that makes tomorrow\'s session easier to begin.',
  'Name one question you want this year to answer.',
  'Pick one promise you can keep today, not just someday.',
  'What is one thing you are proud of from this week?',
  'Choose one tiny ritual that will remind you to keep going.'
]);

const MONTH_DAY = new Intl.DateTimeFormat('en-US', {
  timeZone: NEW_YEAR_TIME_ZONE, year: 'numeric', month: '2-digit', day: '2-digit'
});

function localParts(instant) {
  const parts = Object.fromEntries(MONTH_DAY.formatToParts(instant).map(part => [part.type, part.value]));
  return {year: Number(parts.year), month: Number(parts.month), day: Number(parts.day)};
}

function pad(value) {
  return String(value).padStart(2, '0');
}

function dayNumber(isoDay) {
  return Math.round(Date.parse(`${isoDay}T12:00:00Z`) / 86400000);
}

/**
 * New Year Mode runs from December 26 through January 7 in America/New_York.
 * January dates belong to the previous season year so the 12-promise goal and the
 * gear unlocked on the way stay tied to the same New Year. Before January 1 the
 * season is a countdown (eve); from January 1 it is a celebration.
 */
export function newYearStatus({instant = new Date()} = {}) {
  const {year, month, day} = localParts(instant);
  const active = (month === 12 && day >= 26) || (month === 1 && day <= 7);
  if (!active) return {active: false};
  const seasonYear = month === 1 ? year - 1 : year;
  const today = `${year}-${pad(month)}-${pad(day)}`;
  const startDate = `${seasonYear}-12-26`;
  const endDate = `${seasonYear + 1}-01-07`;
  const newYearDay = `${seasonYear + 1}-01-01`;
  const phase = today < newYearDay ? 'eve' : 'celebration';
  const daysLeft = Math.max(0, dayNumber(endDate) - dayNumber(today) + 1);
  // New York midnight on January 1, derived from the IANA zone rather than a fixed offset so a
  // future DST rule change cannot move the countdown target by an hour.
  const targetMs = targetInstant(`${newYearDay}T00:00:00`, NEW_YEAR_TIME_ZONE);
  const zoneName = new Intl.DateTimeFormat('en-US', {timeZone: NEW_YEAR_TIME_ZONE, timeZoneName: 'longOffset'})
    .formatToParts(new Date(targetMs)).find(part => part.type === 'timeZoneName')?.value || 'GMT-05:00';
  const target = `${newYearDay}T00:00:00${zoneName.replace('GMT', '') || '+00:00'}`;
  return {
    active: true,
    season: 'newyear',
    year: seasonYear,
    eventId: `newyear-${seasonYear}`,
    timeZone: NEW_YEAR_TIME_ZONE,
    day: today,
    startDate,
    endDate,
    daysLeft,
    phase,
    target,
    targetAt: new Date(targetMs).toISOString(),
    promiseGoal: NEW_YEAR_PROMISE_GOAL,
    greeting: phase === 'eve' ? 'New Year\'s Eve, Tay!' : 'Happy New Year, Tay!',
    tagline: phase === 'eve' ? 'One small promise for the year ahead.' : 'A new year, one better step at a time.',
    ellieLine: phase === 'eve'
      ? 'Tay, tonight is for one small promise: pick a step that makes tomorrow a little easier, then let the countdown carry you into the new year.'
      : 'Tay, the new year is here. One small promise today is a gift to the person you are becoming.',
    hints: [
      'Tay, one small promise tonight can shape the whole year ahead.',
      'A new year is built from ordinary evenings and one honest step at a time.',
      'Ellie saved you a fresh page. Choose one small improvement and begin there.'
    ]
  };
}

/**
 * One promise per New York day, chosen from the player and the date so a retry cannot
 * reroll the reflection or the reward. New Year's Day is a larger, fixed gift.
 */
export function newYearPromise(playerId, year, day) {
  if (day === `${year + 1}-01-01`) {
    return {
      xp: 50,
      coins: 10,
      label: 'A New Year\'s Day promise',
      prompt: NEW_YEAR_PROMPTS[0]
    };
  }
  const tiers = [
    {xp: 20, coins: 2, label: 'One clear intention'},
    {xp: 15, coins: 4, label: 'A small step forward'},
    {xp: 30, coins: 0, label: 'A quiet reflection'},
    {xp: 25, coins: 2, label: 'A brighter tomorrow'}
  ];
  const digest = crypto.createHash('sha256').update(`${playerId}:${year}:${day}:newyear`).digest('hex');
  const prompt = NEW_YEAR_PROMPTS[Number.parseInt(digest.slice(0, 8), 16) % NEW_YEAR_PROMPTS.length];
  const reward = tiers[Number.parseInt(digest.slice(8, 16), 16) % tiers.length];
  return {...reward, prompt};
}
