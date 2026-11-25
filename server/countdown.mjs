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

function zoneOffsetMs(utcMs, timeZone) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-US', {
    timeZone, hour12: false, year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit'
  }).formatToParts(new Date(utcMs)).map(part => [part.type, part.value]));
  const asUtc = Date.UTC(Number(parts.year), Number(parts.month) - 1, Number(parts.day),
    Number(parts.hour) % 24, Number(parts.minute), Number(parts.second));
  return asUtc - utcMs;
}

// A target written without an offset is a wall-clock time in the project time zone, the same
// way week IDs are counted. A target that carries an offset is already an instant.
export function targetInstant(text, timeZone = COUNTDOWN_TIME_ZONE) {
  const value = String(text ?? '').trim();
  if (!value) throw new Error('Countdown target is empty');
  if (HAS_ZONE.test(value)) {
    const parsed = Date.parse(value);
    if (!Number.isFinite(parsed)) throw new Error(`Countdown target is not a date: ${value}`);
    return parsed;
  }
  const match = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2}))?)?$/.exec(value);
  if (!match) throw new Error(`Countdown target is not a date: ${value}`);
  const [, year, month, day, hour = '00', minute = '00', second = '00'] = match;
  const wallClock = Date.UTC(Number(year), Number(month) - 1, Number(day),
    Number(hour), Number(minute), Number(second));
  let instant = wallClock - zoneOffsetMs(wallClock, timeZone);
  // One correction settles both sides of a DST change.
  instant = wallClock - zoneOffsetMs(instant, timeZone);
  return instant;
}

export function countdownConfig(env = process.env) {
  const timeZone = String(env.DQ_COUNTDOWN_TIME_ZONE || COUNTDOWN_DEFAULTS.timeZone).trim() || COUNTDOWN_DEFAULTS.timeZone;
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
