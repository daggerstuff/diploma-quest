// Server-owned event policy. Device locale and onboarding never determine eligibility.
export const BIRTHDAY_TIME_ZONE = 'America/New_York';
export function birthdayStatus({instant = new Date(), viewedAt = null, dismissedAt = null} = {}) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-US', {
    timeZone: BIRTHDAY_TIME_ZONE, year: 'numeric', month: '2-digit', day: '2-digit'
  }).formatToParts(instant).map(p => [p.type, p.value]));
  const year = Number(parts.year);
  const hints = `${parts.year}-${parts.month}-${parts.day}` >= '2026-11-16' ? [
    'Tay, not every treasure is on the quest board. Some are waiting right here at home.',
    'Your hero portrait keeps you company on every adventure. Maybe it has a little magic of its own.',
    'Seven worlds, one adventurer. A little persistence can uncover something made just for you.'
  ] : [];
  const eligible = year >= 2026 && parts.month === '11' && parts.day === '16';
  if (!eligible) return hints.length ? {eligible: false, hints} : {eligible: false};
  return {
    eligible: true, eventId: `tailer-${year}`, year,
    firstReveal: year === 2026, timeZone: BIRTHDAY_TIME_ZONE,
    viewedAt, dismissedAt, shouldShow: !dismissedAt, hints
  };
}
