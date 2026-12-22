// Christmas Mode presentation. The server owns whether the season is active, the daily
// cracker, the reward and the gear unlock; this module only paints the seasonal skin.
export const CHRISTMAS_SCENES = Object.freeze({
  dashboard: {title:'Christmas Command Center', eyebrow:'MERRY CHRISTMAS, TAY', hint:'A quiet Christmas chapter awaits. One small lesson is enough tonight.', visual:'library'},
  quests: {title:'Quest Board', eyebrow:'TODAY\'S CHRISTMAS ADVENTURE', hint:'One focused session is plenty. Warm up with a lesson when you are ready.', visual:'focus'},
  arcade: {title:'Ellie\'s Arcade', eyebrow:'THE FROSTED VALLEY', hint:'Play money only. A little festive play between lessons; study coins stay in the vault.', visual:'treasure'},
  map: {title:'Chapter Map', eyebrow:'YOUR WINTER WORLDS', hint:'Choose a world and find your next chapter by the fire.', visual:'world'},
  shop: {title:'Reward Vault', eyebrow:'TREASURE & CHRISTMAS CHEER', hint:'Celebrate the progress you have actually earned this year.', visual:'treasure'},
  import: {title:'Records & Evidence', eyebrow:'USCI EVIDENCE LAB', hint:'Track your school evidence here. Official records stay with USCI.', visual:'records'},
  master: {title:'Game Master', eyebrow:'ADVENTURE CONTROL', hint:'Manage invitations, review evidence and fund rewards.', visual:'master'},
  coursework: {title:'Coursework', eyebrow:'YOUR OWN WORK', hint:'Drafts live here so you can stop and come back on any device. Nothing is submitted for you.', visual:'records'},
  users: {title:'Registered Users', eyebrow:'GUILD REGISTER', hint:'Manage access to your private adventure.', visual:'users'},
  profile: {title:'Profile & Settings', eyebrow:'YOUR CHARACTER', hint:'Your adventure, your character. I can show you around again whenever you like.', visual:'library'}
});

const SNOW_ID = 'dq-snow-layer';

export function applyChristmasMode(active) {
  const root = document.documentElement;
  if (active) root.dataset.season = 'christmas';
  else delete root.dataset.season;
  let layer = document.getElementById(SNOW_ID);
  if (active && !layer) {
    layer = document.createElement('div');
    layer.id = SNOW_ID;
    layer.className = 'dq-snow-layer';
    layer.setAttribute('aria-hidden', 'true');
    document.body.prepend(layer);
  } else if (!active && layer) {
    layer.remove();
  }
}

export function sceneFor(screen, baseScenes, christmas) {
  return christmas?.active && CHRISTMAS_SCENES[screen] ? CHRISTMAS_SCENES[screen] : baseScenes[screen];
}

export function christmasRewardText(reward) {
  const bits = [];
  if (reward?.xp) bits.push(`+${reward.xp} XP`);
  if (reward?.coins) bits.push(`+${reward.coins} arcade coins`);
  return bits.join(' · ') || 'A small Christmas surprise';
}

export function renderChristmasCard(christmas, {esc = value => String(value ?? ''), icon = () => ''} = {}) {
  if (!christmas?.active) return '';
  const daysLeft = Math.max(0, Number(christmas.daysLeft) || 0);
  const cracker = christmas.cracker;
  if (!cracker) {
    return `<section class="panel dq-christmas-card dq-christmas-card-master" aria-labelledby="dq-christmas-title">
      <div class="dq-christmas-card-head"><span class="dq-christmas-badge">${icon('snowflake')} CHRISTMAS MODE · ${daysLeft} DAY${daysLeft === 1 ? '' : 'S'} LEFT</span></div>
      <div class="dq-christmas-copy"><span class="eyebrow">MERRY CHRISTMAS</span><h3 id="dq-christmas-title">${esc(christmas.greeting || 'Merry Christmas, Tay!')}</h3><p>${esc(christmas.tagline || 'A quiet Christmas chapter awaits.')}</p></div>
    </section>`;
  }
  const opened = Math.max(0, Number(cracker.opened) || 0);
  const goal = Math.max(1, Number(cracker.goal) || 12);
  const remaining = Math.max(0, goal - opened);
  const claimed = cracker.claimed === true;
  const reward = cracker.reward;
  const pct = Math.min(100, Math.round(opened / goal * 100));
  const rewardLine = claimed
    ? `<p class="dq-christmas-reward"><b>Today's cracker is open:</b> ${esc(reward?.label || 'A small Christmas surprise')} · ${esc(christmasRewardText(reward))}</p>`
    : '<p class="muted small">One cracker each day of Christmas Mode. Pull today\'s cracker for a small surprise.</p>';
  const unlockLine = cracker.bonusUnlocked
    ? `<p class="dq-christmas-unlocked">${icon('sparkle')} Christmas Spirit and Frosted Holly unlocked</p>`
    : `<p class="muted small">Open ${remaining} more cracker${remaining === 1 ? '' : 's'} for the Christmas Spirit title and Frosted Holly frame.</p>`;
  return `<section class="panel dq-christmas-card" aria-labelledby="dq-christmas-title">
    <div class="dq-christmas-card-head">
      <span class="dq-christmas-badge">${icon('snowflake')} CHRISTMAS MODE · ${daysLeft} DAY${daysLeft === 1 ? '' : 'S'} LEFT</span>
      <span class="dq-christmas-goal">${opened} / ${goal} crackers</span>
    </div>
    <div class="dq-christmas-card-body">
      <div class="dq-christmas-ellie" aria-hidden="true"><img src="/art/ellie-christmas-welcome.webp" alt="" width="112" height="140"></div>
      <div class="dq-christmas-copy">
        <span class="eyebrow">ELLIE'S CHRISTMAS CRACKER</span>
        <h3 id="dq-christmas-title">${esc(christmas.greeting || 'Merry Christmas, Tay!')}</h3>
        <p>${esc(christmas.tagline || 'A quiet Christmas chapter awaits.')}</p>
        ${rewardLine}
        ${unlockLine}
      </div>
    </div>
    ${claimed ? '' : `<button type="button" class="btn primary dq-christmas-pull" data-christmas-cracker>${icon('snowflake')} Pull today's cracker</button>`}
    <div class="dq-christmas-progress" role="progressbar" aria-label="Christmas crackers opened" aria-valuemin="0" aria-valuemax="${goal}" aria-valuenow="${opened}"><i style="width:${pct}%"></i></div>
  </section>`;
}
