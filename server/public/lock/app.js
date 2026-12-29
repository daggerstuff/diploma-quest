// The lock surface keeps its own clock: the payload supplies the target instant once, and the
// countdown is recomputed every second locally, so the number turns over at midnight with no
// reload and no network. A still wallpaper cannot do that; this page and the native surfaces can.
const STORAGE_KEY = 'dq_lock_countdown';
const DAY_MS = 86400000;

const nodes = {
  title: document.querySelector('[data-title]'),
  days: document.querySelector('[data-days]'),
  label: document.querySelector('[data-label]'),
  clock: document.querySelector('[data-clock]'),
  date: document.querySelector('[data-date]'),
  summary: document.querySelector('[data-summary]'),
  state: document.querySelector('[data-state]'),
  stateText: document.querySelector('[data-state-text]'),
  install: document.querySelector('[data-install]'),
  copy: document.querySelector('[data-copy]'),
  wallpaperLink: document.querySelector('[data-wallpaper-link]'),
  wallpaperUrl: document.querySelector('[data-wallpaper-url]'),
  mark: document.querySelector('.lock-mark'),
  brandEyebrow: document.querySelector('.lock-brand .eyebrow')
};

let payload = null;
let targetMs = Number.NaN;
let timeZone = 'America/New_York';
let lastSummaryMinute = -1;
let installPrompt = null;

function zoneDate(instant, zone) {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit'
  }).format(new Date(instant));
}

function calendarDays(target, now) {
  const remaining = Date.parse(zoneDate(target, timeZone)) - Date.parse(zoneDate(now, timeZone));
  return Math.max(0, Math.round(remaining / DAY_MS));
}

function clockText(remainingMs) {
  const total = Math.max(0, Math.floor(remainingMs / 1000));
  return [Math.floor(total / 3600) % 24, Math.floor(total / 60) % 60, total % 60]
    .map(value => String(value).padStart(2, '0'))
    .join(':');
}

function paint() {
  if (!Number.isFinite(targetMs)) return;
  const now = Date.now();
  const remaining = Math.max(0, targetMs - now);
  const reached = remaining === 0;
  const days = reached ? 0 : calendarDays(targetMs, now);

  nodes.title.textContent = payload.title;
  nodes.days.textContent = String(days).padStart(3, '0');
  nodes.label.textContent = reached ? 'THE DAY IS HERE' : 'DAYS TO GO';
  nodes.clock.textContent = reached ? '00:00:00' : clockText(remaining);
  nodes.date.textContent = payload.dateLabel;

  const minute = Math.floor(now / 60000);
  if (minute !== lastSummaryMinute) {
    lastSummaryMinute = minute;
    nodes.summary.textContent = reached
      ? `${payload.title} is today.`
      : `${days} days until ${payload.title}, on ${payload.dateLabel}.`;
    document.title = reached ? `${payload.title} · today` : `T-${days}D · Quest Lock`;
  }
}

function markSynced(label) {
  nodes.state.dataset.mode = label === 'LIVE' ? 'live' : 'cached';
  nodes.stateText.textContent = label;
}

function paintNewYear(active) {
  if (active) document.documentElement.dataset.season = 'newyear';
  else delete document.documentElement.dataset.season;
  if (nodes.mark) nodes.mark.src = active ? '/art/ellie-newyear-welcome.webp' : '/art/ellie-welcome.webp';
  if (nodes.brandEyebrow) nodes.brandEyebrow.textContent = active ? 'DIPLOMA QUEST · NEW YEAR' : 'DIPLOMA QUEST';
}

function adopt(next, {persist = true} = {}) {
  payload = {
    title: String(next.title || 'GRADUATION DAY'),
    target: next.target,
    dateLabel: String(next.dateLabel || ''),
    timeZone: String(next.timeZone || timeZone),
    // A payload saved before the New Year release carries `christmas` instead of `newyear`;
    // keep reading it so the first offline boot after the cache bump still shows the skin.
    newyear: typeof next.newyear === 'boolean' ? next.newyear
      : next.newyear?.active === true || next.christmas === true || next.christmas?.active === true
  };
  paintNewYear(payload.newyear);
  timeZone = payload.timeZone;
  targetMs = Date.parse(payload.target);
  if (!Number.isFinite(targetMs)) throw new Error('Countdown payload has no usable target');
  if (persist) {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify({...payload, savedAt: Date.now()}));
    } catch {}
  }
  paint();
}

// The page opens before the network answers, and on a lock screen the request may hang rather
// than fail. The last saved target therefore paints first; a live payload replaces it after.
function restore() {
  let saved = null;
  try { saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null'); } catch {}
  if (!saved?.target) return false;
  try {
    adopt(saved, {persist: false});
    return true;
  } catch {
    return false;
  }
}

async function sync() {
  try {
    const response = await fetch('/api/countdown', {headers: {Accept: 'application/json'}, cache: 'no-store'});
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    adopt(await response.json());
    markSynced('LIVE');
  } catch {
    // Offline is expected on a lock screen; the last target still counts down correctly.
    markSynced(restore() ? 'OFFLINE' : 'RETRYING');
  }
}

function wireWallpaper() {
  const url = new URL('/api/countdown.png', location.origin).toString();
  nodes.wallpaperLink.href = url;
  nodes.wallpaperUrl.textContent = url;
  nodes.copy.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(url);
      nodes.copy.textContent = 'Copied';
    } catch {
      nodes.copy.textContent = url;
    }
    setTimeout(() => { nodes.copy.textContent = 'Copy wallpaper URL'; }, 2000);
  });
}

function wireInstall() {
  window.addEventListener('beforeinstallprompt', event => {
    event.preventDefault();
    installPrompt = event;
    nodes.install.hidden = false;
  });
  nodes.install.addEventListener('click', async () => {
    if (!installPrompt) return;
    installPrompt.prompt();
    await installPrompt.userChoice;
    installPrompt = null;
    nodes.install.hidden = true;
  });
  window.addEventListener('appinstalled', () => { nodes.install.hidden = true; });
}

function registerWorker() {
  if (!('serviceWorker' in navigator)) return;
  navigator.serviceWorker.register('/lock/sw.js', {scope: '/lock/'}).catch(() => {});
}

if (restore()) markSynced('CACHED');
wireWallpaper();
wireInstall();
registerWorker();
sync();
paint();
setInterval(paint, 1000);
setInterval(sync, 15 * 60000);
document.addEventListener('visibilitychange', () => { if (!document.hidden) sync(); });
