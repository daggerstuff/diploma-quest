// New Year Mode presentation. The server owns whether the season is active, the daily
// promise, the reward and the gear unlock; this module only paints the seasonal skin.
export const NEW_YEAR_SCENES = Object.freeze({
  dashboard: {title:'New Year Command Center', eyebrow:'A FRESH YEAR, TAY', hint:'One small promise for the year ahead. Pick a step, then begin.', visual:'library'},
  quests: {title:'Quest Board', eyebrow:'TODAY\'S FRESH START', hint:'One focused session is plenty. Choose a small step toward the year you want.', visual:'focus'},
  arcade: {title:'Ellie\'s Arcade', eyebrow:'THE MIDNIGHT VALLEY', hint:'Play money only. A little festive play between lessons; study coins stay in the vault.', visual:'treasure'},
  map: {title:'Chapter Map', eyebrow:'YOUR YEAR OF WORLDS', hint:'Choose a world and find the next small step for the year ahead.', visual:'world'},
  shop: {title:'Reward Vault', eyebrow:'TREASURE & NEW YEAR CHEER', hint:'Celebrate the progress you have actually earned and the year ahead.', visual:'treasure'},
  import: {title:'Records & Evidence', eyebrow:'USCI EVIDENCE LAB', hint:'Track your school evidence here. Official records stay with USCI.', visual:'records'},
  master: {title:'Game Master', eyebrow:'ADVENTURE CONTROL', hint:'Manage invitations, review evidence and fund rewards.', visual:'master'},
  coursework: {title:'Coursework', eyebrow:'YOUR OWN WORK', hint:'Drafts live here so you can stop and come back on any device. Nothing is submitted for you.', visual:'records'},
  users: {title:'Registered Users', eyebrow:'GUILD REGISTER', hint:'Manage access to your private adventure.', visual:'users'},
  profile: {title:'Profile & Settings', eyebrow:'YOUR CHARACTER', hint:'Your adventure, your character. I can show you around again whenever you like.', visual:'library'}
});

const LAYER_ID = 'dq-newyear-layer';

function pad(value) {
  return String(value).padStart(2, '0');
}

export function newYearCountdown(targetAt, now = Date.now()) {
  const target = Date.parse(targetAt);
  if (!Number.isFinite(target)) return {remaining:0, text:'The new year is here'};
  const remaining = Math.max(0, target - now);
  const total = Math.floor(remaining / 1000);
  const days = Math.floor(total / 86400);
  const hours = Math.floor(total / 3600) % 24;
  const minutes = Math.floor(total / 60) % 60;
  const seconds = total % 60;
  return {remaining, days, hours, minutes, seconds, text:remaining > 0 ? `${days}d ${pad(hours)}:${pad(minutes)}:${pad(seconds)}` : 'The new year is here'};
}

let countdownTicker = null;

export function startNewYearCountdown() {
  if (countdownTicker) {
    clearInterval(countdownTicker);
    countdownTicker = null;
  }
  const nodes = document.querySelectorAll('[data-newyear-countdown]');
  if (!nodes.length) return;
  const paint = () => {
    for (const node of nodes) {
      const target = node.getAttribute('data-newyear-target');
      if (target) node.textContent = newYearCountdown(target).text;
    }
  };
  paint();
  countdownTicker = setInterval(paint, 1000);
}

export function applyNewYearMode(active) {
  const root = document.documentElement;
  if (active) root.dataset.season = 'newyear';
  else delete root.dataset.season;
  let layer = document.getElementById(LAYER_ID);
  if (active && !layer) {
    layer = document.createElement('div');
    layer.id = LAYER_ID;
    layer.className = 'dq-newyear-layer';
    layer.setAttribute('aria-hidden', 'true');
    document.body.prepend(layer);
  } else if (!active && layer) {
    layer.remove();
  }
}

export function sceneFor(screen, baseScenes, newyear) {
  return newyear?.active && NEW_YEAR_SCENES[screen] ? NEW_YEAR_SCENES[screen] : baseScenes[screen];
}

export function newYearRewardText(reward) {
  const bits = [];
  if (reward?.xp) bits.push(`+${reward.xp} XP`);
  if (reward?.coins) bits.push(`+${reward.coins} arcade coins`);
  return bits.join(' · ') || 'A small New Year surprise';
}

function countdownLine(newyear, esc, icon) {
  if (newyear.phase !== 'eve' || !newyear.targetAt) return '';
  const countdown = newYearCountdown(newyear.targetAt);
  return `<p class="dq-newyear-countdown-line">${icon('sparkle')} Countdown to midnight: <b data-newyear-countdown data-newyear-target="${esc(newyear.targetAt)}">${esc(countdown.text)}</b> <span class="muted small">${esc(newyear.timeZone || 'America/New_York')}</span></p>`;
}

export function renderNewYearCard(newyear, {esc = value => String(value ?? ''), icon = () => ''} = {}) {
  if (!newyear?.active) return '';
  const daysLeft = Math.max(0, Number(newyear.daysLeft) || 0);
  const promise = newyear.promise;
  const phaseLabel = newyear.phase === 'eve' ? 'NEW YEAR\'S EVE' : 'HAPPY NEW YEAR';
  const daysLabel = `${daysLeft} DAY${daysLeft === 1 ? '' : 'S'} LEFT`;
  if (!promise) {
    return `<section class="panel dq-newyear-card dq-newyear-card-master" aria-labelledby="dq-newyear-title">
      <div class="dq-newyear-card-head"><span class="dq-newyear-badge">${icon('firework')} NEW YEAR MODE · ${daysLabel}</span></div>
      <div class="dq-newyear-copy"><span class="eyebrow">${phaseLabel}</span><h3 id="dq-newyear-title">${esc(newyear.greeting || 'New Year\'s Eve, Tay!')}</h3><p>${esc(newyear.tagline || 'One small promise for the year ahead.')}</p>${countdownLine(newyear, esc, icon)}</div>
    </section>`;
  }
  const opened = Math.max(0, Number(promise.opened) || 0);
  const goal = Math.max(1, Number(promise.goal) || 12);
  const remaining = Math.max(0, goal - opened);
  const claimed = promise.claimed === true;
  const reward = promise.reward;
  const pct = Math.min(100, Math.round(opened / goal * 100));
  const prompt = promise.prompt || 'Pick one small step toward the year you want.';
  const rewardLine = claimed
    ? `<p class="dq-newyear-reward"><b>Today's promise is open:</b> ${esc(reward?.label || 'A small New Year surprise')} · ${esc(newYearRewardText(reward))}</p>`
    : '<p class="muted small">One promise each day of New Year Mode. Make today\'s promise for a small reward and a clearer step into the year.</p>';
  const unlockLine = promise.bonusUnlocked
    ? `<p class="dq-newyear-unlocked">${icon('sparkle')} New Year's Resolve and Midnight Fireworks unlocked</p>`
    : `<p class="muted small">Open ${remaining} more promise${remaining === 1 ? '' : 's'} for the New Year's Resolve title and Midnight Fireworks frame.</p>`;
  return `<section class="panel dq-newyear-card" aria-labelledby="dq-newyear-title">
    <div class="dq-newyear-card-head">
      <span class="dq-newyear-badge">${icon('firework')} NEW YEAR MODE · ${daysLabel}</span>
      <span class="dq-newyear-goal">${opened} / ${goal} promises</span>
    </div>
    <div class="dq-newyear-card-body">
      <div class="dq-newyear-ellie" aria-hidden="true"><img src="/art/ellie-newyear-welcome.webp" alt="" width="112" height="140"></div>
      <div class="dq-newyear-copy">
        <span class="eyebrow">ELLIE'S NEW YEAR'S PROMISE</span>
        <h3 id="dq-newyear-title">${esc(newyear.greeting || 'New Year\'s Eve, Tay!')}</h3>
        <p>${esc(newyear.tagline || 'One small promise for the year ahead.')}</p>
        ${countdownLine(newyear, esc, icon)}
        <p class="dq-newyear-prompt"><b>Today's promise:</b> ${esc(prompt)}</p>
        ${rewardLine}
        ${unlockLine}
      </div>
    </div>
    ${claimed ? '' : `<button type="button" class="btn primary dq-newyear-promise" data-newyear-promise>${icon('sparkle')} Make today's promise</button>`}
    <div class="dq-newyear-progress" role="progressbar" aria-label="New Year promises opened" aria-valuemin="0" aria-valuemax="${goal}" aria-valuenow="${opened}"><i style="width:${pct}%"></i></div>
  </section>`;
}
