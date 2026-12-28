// Notification copy is authored once, on the server, so web, Android, iOS and any
// later PWA surface render the same sentence in the same voice. Clients never
// compose their own notification text: they only choose where to show it.
const TONES=new Set(['info','good','warn','celebrate']);

export const NOTIFICATION_KINDS=Object.freeze([
  'week-funded',
  'evidence-accepted',
  'evidence-rejected',
  'schedule-verified',
  'schedule-flagged',
  'reward-redeemed',
  'reward-fulfilled',
  'milestone-reached',
  'birthday-claimed',
  'birthday-wish',
  'streak-at-risk',
  'weekly-goal',
  'weekly-goal-partial',
  'power-granted',
  'boss-spawned',
  'boss-slain',
  'session-cheer',
  'cheer',
  'system'
]);

// The Game Master's one-tap cheer (DQ-11): prewritten lines in Ellie's voice. No free
// text anywhere — the server owns the list and the rotation, so every client renders
// the same voice and the panel never grows a typing field.
export const CHEER_LINES=Object.freeze([
  'One session down, Tay. Ellie is stamping the book — see you at the next one.',
  'That was real work. Ellie is already warming up the next adventure.',
  'Done and dusted! The vault is counting on this streak.',
  'That is exactly how champions study. Ellie salutes you, Tay.',
  'A quiet win. Take the rest — Ellie has your place saved.'
]);

const dollars=cents=>'$'+(Number(cents||0)/100).toFixed(Number(cents||0)%100?2:0);
const plural=(n,one,many=one+'s')=>`${n} ${n===1?one:many}`;
const name=v=>String(v.playerName||'Tay');

// Every notification answers one question the current device cannot answer by
// itself: something changed on the other side of the account. Study actions the
// player just performed stay local, so the panel never turns into a receipt log.
const COPY={
  'week-funded':v=>({tone:'good',action:'quests',
    title:"This week's vault is funded",
    body:`${dollars(v.cents)} is ready. Regular sessions, milestones and the mystery vault are open.`}),
  'evidence-accepted':v=>({tone:'good',action:'import',
    title:'Evidence accepted',
    body:v.xp?`${v.course} is in your official ledger. +${v.xp} XP.`:`${v.course} is in your official ledger.`}),
  'evidence-rejected':v=>({tone:'warn',action:'import',
    title:'Evidence needs another look',
    body:`${v.course} came back for review. Check the file, then resubmit. Ellie is keeping your place.`}),
  'schedule-verified':v=>({tone:'good',action:'import',
    title:'Your schedule is verified',
    body:`The Game Master confirmed your ${plural(Number(v.count)||0,'course')} schedule.`}),
  'schedule-flagged':v=>({tone:'warn',action:'import',
    title:'Schedule flagged for review',
    body:`There are notes on your ${plural(Number(v.count)||0,'course')} schedule. Open Records & Evidence to read them.`}),
  'reward-redeemed':v=>({tone:'info',action:'claims',
    title:`${name(v)} picked a reward`,
    body:`${v.name} for ${v.coins} study coins. Mark it delivered when it is in her hands.`}),
  'reward-fulfilled':v=>({tone:'good',action:'shop',
    title:'Reward delivered',
    body:`${v.name} is yours. Enjoy it. You earned this one.`}),
  'milestone-reached':v=>({tone:'celebrate',action:'shop',
    title:'Milestone reached',
    body:`${v.name}. Your Game Master added ${dollars(v.cents)} to the vault.`}),
  'birthday-claimed':v=>({tone:'info',action:'claims',
    title:'The birthday present was opened',
    body:`${name(v)} claimed her birthday wish voucher. The wish is hers to write.`}),
  'birthday-wish':v=>({tone:'info',action:'claims',
    title:`${name(v)} wrote her birthday wish`,
    body:'Open the Game Master panel to read it and bring it to life.'}),
  'streak-at-risk':v=>({tone:'warn',action:'quests',
    title:'Your streak is counting on tonight',
    body:v.streak?(v.shields?`Your ${v.streak}-day streak has ${v.shields} shield${v.shields===1?'':'s'} banked — a missed day is covered, but a session tonight keeps the whole chain.`:`Your ${v.streak}-day streak ends at midnight without one study session.`):'Your streak ends at midnight without one study session.'}),
  'weekly-goal':v=>({tone:'celebrate',action:'quests',
    title:'Weekly contract complete',
    body:`${v.coins} bonus coins are yours. The Game Master's contract is fulfilled.`}),
  'weekly-goal-partial':v=>({tone:'info',action:'quests',
    title:'Weekly contract paid in part',
    body:`The funded study-coin budget covered ${v.coins} of the bonus. The rest (${v.remaining} coins) stays claimable once the budget frees up.`}),
  'power-granted':v=>({tone:'good',action:'quests',
    title:`Power granted: ${String(v.name||'').slice(0,40)}`,
    body:`${String(v.detail||'').slice(0,120)}${v.hours?` — ${v.hours} hour${Number(v.hours)===1?'':'s'}`:''}. It is already active.`}),
  'boss-spawned':v=>({tone:'warn',action:'arcade',
    title:`World Boss: ${String(v.name||'').slice(0,40)}`,
    body:`The Game Master funded ${v.name||'the world boss'} — ${v.hp} HP, ${v.bounty}-coin bounty. Strike it down at the arcade.`}),
  'boss-slain':v=>({tone:'celebrate',action:'arcade',
    title:`${String(v.name||'The World Boss').slice(0,40)} defeated!`,
    body:`The World Boss is slain. +${v.coins} arcade coins.`}),
  'session-cheer':v=>({tone:'good',action:'master',
    title:`${name(v)} finished a session`,
    body:`A ${Number(v.minutes)||0}-minute session is in the books. Send a cheer?`}),
  'cheer':v=>({tone:'celebrate',action:'quests',
    title:'A cheer from the Game Master',
    body:String(v.line||'').slice(0,240)}),
  system:v=>({tone:TONES.has(v.tone)?v.tone:'info',action:v.action||null,
    title:String(v.title||'A note from the quest').slice(0,80),
    body:String(v.body||'').slice(0,240)})
};

// Quiet hours are a New York wall-clock window, never the device's: a phone in another
// timezone must not decide when the account is allowed to be told something. Both ends
// are minutes after local midnight, and equal values mean the account has no window.
function nyClock(d){
  const parts=new Intl.DateTimeFormat('en-CA',{timeZone:'America/New_York',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).formatToParts(d);
  const p=parts.reduce((a,x)=>(a[x.type]=x.value,a),{});
  return {y:Number(p.year),m:Number(p.month),d:Number(p.day),hh:Number(p.hour),mm:Number(p.minute),minutes:Number(p.hour)*60+Number(p.minute)};
}
const nyOffsetMs=instant=>{const c=nyClock(instant);return Date.UTC(c.y,c.m-1,c.d,c.hh,c.mm)-instant.getTime()};
// The instant of a New York wall time, resolved twice so a window that crosses a DST
// change still lands on the local hour it names.
function nyWallInstant(y,m,d,hh,mm){
  const wall=Date.UTC(y,m-1,d,hh,mm);
  let instant=wall-nyOffsetMs(new Date(wall));
  instant=wall-nyOffsetMs(new Date(instant));
  return new Date(instant).toISOString();
}
/** The instant a note must wait for, or null when the clock is outside the window. */
export function quietDeliverAfter(at=new Date(),start=1290,end=420){
  if(start===end)return null;
  const c=nyClock(at);
  const hh=Math.floor(end/60),mm=end%60;
  if(start<end)return c.minutes>=start&&c.minutes<end?nyWallInstant(c.y,c.m,c.d,hh,mm):null;
  // The ordinary window crosses midnight: the evening half waits for tomorrow's end,
  // the small hours wait for the end that is still ahead of them today.
  if(c.minutes>=start){
    const tomorrow=new Date(Date.UTC(c.y,c.m-1,c.d)+86400000);
    return nyWallInstant(tomorrow.getUTCFullYear(),tomorrow.getUTCMonth()+1,tomorrow.getUTCDate(),hh,mm);
  }
  return c.minutes<end?nyWallInstant(c.y,c.m,c.d,hh,mm):null;
}

// A coalesced burst still reads like one sentence. The count replaces the singular
// body so a panel never shows ten rows that all say the same thing.
const BURST={
  'evidence-rejected':n=>`${n} records need another look. Check the files, then resubmit. Ellie is keeping your place.`,
  'evidence-accepted':n=>`${plural(n,'course')} ${n===1?'is':'are'} in your official ledger.`,
  'schedule-verified':n=>`The Game Master confirmed your ${plural(n,'course')} schedule.`,
  'schedule-flagged':n=>`There are notes on your ${plural(n,'course')} schedule. Open Records & Evidence to read them.`,
  'reward-redeemed':n=>`${plural(n,'reward')} picked from the vault. Mark them delivered when they are in her hands.`,
  'reward-fulfilled':n=>`${plural(n,'reward')} delivered. Enjoy them. You earned these.`,
  'milestone-reached':n=>`${plural(n,'milestone')} reached. Your Game Master added to the vault.`,
  'birthday-claimed':n=>`${plural(n,'birthday present')} opened. The wish is hers to write.`
};

export function notificationCopy(kind,vars={}){
  const build=COPY[kind];
  if(!build)return null;
  const copy=build(vars);
  const count=Number(vars.count)||1;
  if(count>1&&BURST[kind]){const subjects=Number(vars.distinct)||count;copy.body=BURST[kind](subjects)}
  return {...copy,tone:TONES.has(copy.tone)?copy.tone:'info',action:copy.action||null};
}

export function notificationView(row){
  return {
    id:row.id,
    kind:row.kind,
    title:row.title,
    body:row.body,
    tone:row.tone,
    action:row.action||null,
    created:row.created,
    read:!!row.read_at,
    readAt:row.read_at||null
  };
}
