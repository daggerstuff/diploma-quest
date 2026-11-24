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
  'system'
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
  system:v=>({tone:TONES.has(v.tone)?v.tone:'info',action:v.action||null,
    title:String(v.title||'A note from the quest').slice(0,80),
    body:String(v.body||'').slice(0,240)})
};

export function notificationCopy(kind,vars={}){
  const build=COPY[kind];
  if(!build)return null;
  const copy=build(vars);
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
