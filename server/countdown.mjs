// Server-owned countdown policy. Every surface (web PWA, Android widget, iOS Live Activity,
// the daily wallpaper PNG) reads this one target instead of rasterizing a date into a file.
export const COUNTDOWN_TIME_ZONE = 'America/New_York';
export const COUNTDOWN_DEFAULTS = Object.freeze({
  title: 'GRADUATION DAY',
  target: '2027-05-15T09:00:00',
  timeZone: COUNTDOWN_TIME_ZONE
});

const DAY_MS = 86400000;
const HAS_ZONE = /(?:Z|[+-]\d{2}:?\d{2})$/i;
const MONTH_NAMES = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
// Indexed by `Date#getUTCDay`, so the spelled day can be compared with the date it names.
const WEEKDAY_NAMES = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
// An RFC 2822 date spells the weekday and the month, so the ISO reader never matches it. Its
// numeric offset still names one instant exactly, and the form is the one an operator pastes
// from a mail client or a calendar invite. It is read strictly here rather than handed to
// `Date.parse`, which turns `30 Feb 2027` into March 2nd - the normalization the ISO path
// refuses - so a typo would silently become a countdown nobody configured.
const RFC_2822 = /^(?:([a-z]{3}),\s*)?(\d{1,2})\s+([a-z]{3})\s+(\d{4})\s+(\d{2}):(\d{2})(?::(\d{2}))?\s+([+-])(\d{2})(\d{2})$/i;

function rfc2822Instant(value) {
  const match = RFC_2822.exec(value);
  if (!match) return null;
  // The spelled day is decorative in RFC 2822, but a named day that disagrees with the date
  // it precedes is a typo the operator cannot see from the accepted target: `Fri, 15 May 2027`
  // names a Saturday, so reading the numbers and dropping the word would accept a countdown
  // nobody configured.
  const weekday = match[1] ? WEEKDAY_NAMES.indexOf(match[1].toLowerCase()) : -1;
  if (match[1] && weekday < 0) return null;
  const month = MONTH_NAMES.indexOf(match[3].toLowerCase()) + 1;
  if (!month) return null;
  // The offset is two digits of hours and two of minutes, and the minutes count within the
  // hour: `-0460` is not a zone, and folding its 60 minutes into the hour would move the
  // target by one silently - the same date in the same form would then name two instants.
  if (Number(match[10]) > 59) return null;
  const parts = [Number(match[4]), month, Number(match[2]), Number(match[5]), Number(match[6]),
    Number(match[7] ?? '00')];
  const back = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2], parts[3], parts[4], parts[5]));
  const calendar = back.getUTCFullYear() === parts[0] && back.getUTCMonth() === parts[1] - 1
    && back.getUTCDate() === parts[2] && back.getUTCHours() === parts[3]
    && back.getUTCMinutes() === parts[4] && back.getUTCSeconds() === parts[5];
  if (!calendar) return null;
  // The spelled day names the wall-clock date the offset is applied to, so it is checked
  // before the shift rather than against the instant.
  if (weekday >= 0 && back.getUTCDay() !== weekday) return null;
  const offset = (Number(match[9]) * 60 + Number(match[10])) * (match[8] === '-' ? -1 : 1);
  return back.getTime() - offset * 60000;
}

function zoneOffsetMs(utcMs, timeZone) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-US', {
    timeZone, hour12: false, year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit'
  }).formatToParts(new Date(utcMs)).map(part => [part.type, part.value]));
  const asUtc = Date.UTC(Number(parts.year), Number(parts.month) - 1, Number(parts.day),
    Number(parts.hour) % 24, Number(parts.minute), Number(parts.second));
  return asUtc - utcMs;
}

// Date.UTC normalizes rather than rejects: 2027-02-30 becomes March 2nd and 25:00 rolls into the
// next day, so a typo would silently become a countdown nobody configured and would never reach
// the invalid-target fallback. Only a value that survives the round trip is a date, and the
// literal components are checked before any offset is applied — otherwise `2027-02-30T09:00:00Z`
// would be accepted as March 2nd while the same date without an offset is rejected.
//
// `24:00` is the one late hour ISO 8601 allows, as the end of the named day, and a target written
// that way means the following midnight. It is rolled over explicitly so the round-trip check
// below never has to accept an hour of 24, and the calendar date is validated on its own first so
// a rollover cannot carry an impossible date such as `2027-02-30T24:00:00` into March.
function calendarParts(value) {
  const match = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?)?/.exec(value);
  if (!match) return null;
  let parts = [match[1], match[2], match[3], match[4] ?? '00', match[5] ?? '00', match[6] ?? '00'].map(Number);
  const day = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2]));
  if (day.getUTCFullYear() !== parts[0] || day.getUTCMonth() !== parts[1] - 1
    || day.getUTCDate() !== parts[2]) return null;
  if (parts[3] === 24) {
    if (parts[4] !== 0 || parts[5] !== 0) return null;
    const next = new Date(day.getTime() + DAY_MS);
    parts = [next.getUTCFullYear(), next.getUTCMonth() + 1, next.getUTCDate(), 0, 0, 0];
  }
  const back = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2], parts[3], parts[4], parts[5]));
  const calendar = back.getUTCFullYear() === parts[0] && back.getUTCMonth() === parts[1] - 1
    && back.getUTCDate() === parts[2] && back.getUTCHours() === parts[3]
    && back.getUTCMinutes() === parts[4] && back.getUTCSeconds() === parts[5];
  return calendar ? parts : null;
}

// A target written without an offset is a wall-clock time in the project time zone, the same
// way week IDs are counted. A target that carries an offset is already an instant.
export function targetInstant(text, timeZone = COUNTDOWN_TIME_ZONE) {
  const value = String(text ?? '').trim();
  if (!value) throw new Error('Countdown target is empty');
  const parts = calendarParts(value);
  if (!parts) {
    // A shape the ISO reader does not know is still a date when it carries a numeric offset.
    const instant = rfc2822Instant(value);
    if (instant !== null) return instant;
    throw new Error(`Countdown target is not a date: ${value}`);
  }
  if (HAS_ZONE.test(value)) {
    const parsed = Date.parse(value);
    if (!Number.isFinite(parsed)) throw new Error(`Countdown target is not a date: ${value}`);
    return parsed;
  }
  if (!/^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2}))?)?$/.test(value)) {
    throw new Error(`Countdown target is not a date: ${value}`);
  }
  const wallClock = Date.UTC(parts[0], parts[1] - 1, parts[2], parts[3], parts[4], parts[5]);
  let instant = wallClock - zoneOffsetMs(wallClock, timeZone);
  // One correction settles both sides of a DST change.
  instant = wallClock - zoneOffsetMs(instant, timeZone);
  return instant;
}

// `Intl.DateTimeFormat` throws on a zone it does not know, and every formatter below takes the
// zone straight from the config. A zone that cannot be named is replaced here, so an invalid
// DQ_COUNTDOWN_TIME_ZONE degrades to the project zone instead of failing both endpoints.
function usableZone(zone) {
  try {
    new Intl.DateTimeFormat('en-US', {timeZone: zone});
    return zone;
  } catch {
    return COUNTDOWN_TIME_ZONE;
  }
}

export function countdownConfig(env = process.env) {
  const timeZone = usableZone(String(env.DQ_COUNTDOWN_TIME_ZONE || COUNTDOWN_DEFAULTS.timeZone).trim() || COUNTDOWN_DEFAULTS.timeZone);
  const title = String(env.DQ_COUNTDOWN_TITLE || COUNTDOWN_DEFAULTS.title).trim() || COUNTDOWN_DEFAULTS.title;
  const raw = String(env.DQ_COUNTDOWN_TARGET || COUNTDOWN_DEFAULTS.target).trim() || COUNTDOWN_DEFAULTS.target;
  let target;
  try {
    target = targetInstant(raw, timeZone);
  } catch {
    target = targetInstant(COUNTDOWN_DEFAULTS.target, COUNTDOWN_TIME_ZONE);
  }
  return {title, target, timeZone};
}

function localDate(instant, timeZone) {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone, year: 'numeric', month: '2-digit', day: '2-digit'
  }).format(new Date(instant));
}

export function countdownStatus({now = new Date(), target, title = COUNTDOWN_DEFAULTS.title, timeZone = COUNTDOWN_TIME_ZONE} = {}) {
  const targetMs = typeof target === 'number' ? target : targetInstant(target, timeZone);
  const nowMs = now instanceof Date ? now.getTime() : Number(now);
  const remaining = Math.max(0, targetMs - nowMs);
  const reached = targetMs <= nowMs;
  // Days are calendar days in the project zone: "T-142D" means 142 sleeps, not 141 full days.
  const days = reached ? 0 : Math.max(0, Math.round(
    (Date.parse(localDate(targetMs, timeZone)) - Date.parse(localDate(nowMs, timeZone))) / DAY_MS));
  const hours = Math.floor(remaining / 3600000) % 24;
  const minutes = Math.floor(remaining / 60000) % 60;
  const seconds = Math.floor(remaining / 1000) % 60;
  const dayLabel = new Intl.DateTimeFormat('en-US', {
    timeZone, month: 'short', day: 'numeric', year: 'numeric'
  }).format(new Date(targetMs)).toUpperCase();
  const timeLabel = new Intl.DateTimeFormat('en-US', {
    timeZone, hour: 'numeric', minute: '2-digit', timeZoneName: 'short'
  }).format(new Date(targetMs)).toUpperCase();
  const dateLabel = `${dayLabel} · ${timeLabel}`;
  return {
    title,
    target: new Date(targetMs).toISOString(),
    targetDate: localDate(targetMs, timeZone),
    timeZone,
    reached,
    days, hours, minutes, seconds,
    totalSeconds: Math.floor(remaining / 1000),
    label: reached ? 'REACHED' : `T-${days}D`,
    clock: [hours, minutes, seconds].map(value => String(value).padStart(2, '0')).join(':'),
    dateLabel
  };
}

export function countdownPayload(config = countdownConfig(), now = new Date()) {
  return {...countdownStatus({now, ...config}), generatedAt: now.toISOString()};
}
