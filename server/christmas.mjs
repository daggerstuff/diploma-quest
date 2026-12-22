// Server-owned seasonal policy. Like the birthday window, the device clock and locale never
// decide whether Christmas Mode is on; every client reads the server's answer.
import crypto from 'node:crypto';

export const CHRISTMAS_TIME_ZONE = 'America/New_York';
export const CHRISTMAS_CRACKER_GOAL = 12;

const MONTH_DAY = new Intl.DateTimeFormat('en-US', {
  timeZone: CHRISTMAS_TIME_ZONE, year: 'numeric', month: '2-digit', day: '2-digit'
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
 * Christmas Mode runs from December 1 through January 6 in America/New_York.
 * January dates belong to the previous season year so the 12-cracker goal and the
 * gear unlocked on the way stay tied to the same Christmas.
 */
export function christmasStatus({instant = new Date()} = {}) {
  const {year, month, day} = localParts(instant);
  const active = (month === 12 && day >= 1) || (month === 1 && day <= 6);
  if (!active) return {active: false};
  const seasonYear = month === 1 ? year - 1 : year;
  const today = `${year}-${pad(month)}-${pad(day)}`;
  const startDate = `${seasonYear}-12-01`;
  const endDate = `${seasonYear + 1}-01-06`;
  const daysLeft = Math.max(0, dayNumber(endDate) - dayNumber(today) + 1);
  return {
    active: true,
    season: 'christmas',
    year: seasonYear,
    eventId: `christmas-${seasonYear}`,
    timeZone: CHRISTMAS_TIME_ZONE,
    day: today,
    startDate,
    endDate,
    daysLeft,
    crackerGoal: CHRISTMAS_CRACKER_GOAL,
    greeting: 'Merry Christmas, Tay!',
    tagline: 'A quiet Christmas chapter awaits.',
    ellieLine: 'Merry Christmas, Tay! The room is warm, the snow is soft, and your next chapter can wait until you are ready.',
    hints: [
      'Tay, the room is a little brighter tonight. One small lesson is enough, then rest by the fire.',
      'Even in December, a quiet page turned is a gift you give your future self.',
      'Ellie hung a snowflake by the window. Your next chapter is waiting whenever you are.'
    ]
  };
}

/**
 * One cracker per New York day, chosen from the player and the date so a retry cannot
 * reroll the surprise. Christmas Day is a larger, fixed gift.
 */
export function christmasCrackerReward(playerId, year, day) {
  if (day === `${year}-12-25`) {
    return {xp: 50, coins: 10, label: 'A Christmas Day cracker'};
  }
  const tiers = [
    {xp: 20, coins: 2, label: 'A little spark'},
    {xp: 15, coins: 4, label: 'A handful of tinsel'},
    {xp: 30, coins: 0, label: 'A warm cup of cocoa'},
    {xp: 25, coins: 2, label: 'A snowflake surprise'}
  ];
  const digest = crypto.createHash('sha256').update(`${playerId}:${year}:${day}`).digest('hex');
  const index = Number.parseInt(digest.slice(0, 8), 16) % tiers.length;
  return {...tiers[index]};
}
