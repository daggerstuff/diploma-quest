import crypto from 'node:crypto';
import {spinRound,HR_BET_OPTIONS,HR_LINES,HR_STRIP_LENGTH} from './high-roller.mjs';
import {newYearStatus} from './newyear.mjs';
import {WORLDS,worldIndexFor} from './worlds.mjs';
import {MACHINES,machineById,machinePublic,DEFAULT_MACHINE_ID} from './machines.mjs';

// The wallet, streak, daily-quest and arcade domain. It owns no HTTP and no evidence code; the
// server passes the database helpers, clock helpers and the curriculum map in once, so the
// domain can be reasoned about (and tested through the API) without the route chain.
export function createEconomy({one,all,run,tx,uid,now,localDate,weekId,shiftDate,courseMap,CURRICULUM_MODULES,err,courseTitle=(id)=>courseMap.get(id)?.name||id}){
function ledger(pid,kind,coins,amount_cents,detail){run('INSERT INTO ledger VALUES(?,?,?,?,?,?,?)',uid(),pid,kind,coins,amount_cents,detail,now())}
const funding=(pid,week)=>!!one('SELECT 1 FROM weekly_funds WHERE player_id=? AND week=?',pid,week);
// One shared weekly study-coin budget across the earn kinds; sized to the $15
// regular slice of the $25 weekly fund at 25c per coin (see scripts/economy-model.mjs).
const STUDY_COIN_WEEKLY_CAP=60;
// Weekly fund split: milestone reserve and mystery-vault reserve shares of funded cents.
const FUND_MILESTONE_SHARE=0.3,FUND_MYSTERY_SHARE=0.1;
function regularEarn(pid,wanted,week){if(!funding(pid,week))return 0;const used=one("SELECT COALESCE(SUM(coins),0) as c FROM activity WHERE player_id=? AND week=? AND kind IN ('focus','module','weekly','quiz','weekly-goal')",pid,week).c;return Math.max(0,Math.min(wanted,STUDY_COIN_WEEKLY_CAP-used))}
const FOCUS_PRESETS={
  sprint:{minutes:15,xp:20,coins:6,spins:6},
  classic:{minutes:25,xp:30,coins:10,spins:10},
  deep:{minutes:45,xp:55,coins:14,spins:15}
};
const FOCUS_PRESET_ALIASES={sprint:'sprint','15':'sprint',classic:'classic','25':'classic',deep:'deep','45':'deep'};
function focusPreset(body={}){
  const requested=String(body.preset??'').trim().toLowerCase()||String(body.minutes??'classic');
  const name=FOCUS_PRESET_ALIASES[requested];
  const preset=name&&FOCUS_PRESETS[name];
  if(!preset)throw err(400,'Unknown focus preset');
  return {...preset,name};
}
// Both focus paths pay through here so the daily cap, streak and funding rules cannot drift.
function payFocus(p,preset,courseId=''){
const w=weekId(),day=localDate();
const n=one("SELECT COUNT(*) n FROM activity WHERE player_id=? AND kind='focus' AND ref LIKE ?",p.id,day+'#%').n;
if(n>=2)throw err(409,'Maximum two rewarded focus sessions per day');
const streak=touchStreak(p.id);
const coins=regularEarn(p.id,preset.coins+streak.bonusCoins,w);
const xp=preset.xp+streak.bonusXp+(powerActive(p.id,'focus-xp')?POWER_KINDS['focus-xp'].bonusXp:0);
const r=activity(p.id,'focus',`${day}#${n+1}:${preset.name}${courseId?':'+courseId:''}`,xp,coins,w);
const spins=casinoGrantSpins(p.id,preset.spins);
return {...r,spins,preset:preset.name,minutes:preset.minutes,streak:streakView(p.id)};}
const STREAK_SHIELD_MAX=3,STREAK_SHIELD_EVERY=7,STREAK_REPAIR_COINS=20;
const WEEKLY_GOAL_MIN=50,WEEKLY_GOAL_MAX=2000,WEEKLY_GOAL_COINS_MAX=60;
function streakShieldCount(pid){return one('SELECT COUNT(*) n FROM streak_shields WHERE player_id=?',pid).n}
function grantStreakShield(pid,source){
  if(streakShieldCount(pid)>=STREAK_SHIELD_MAX)return false;
  run('INSERT INTO streak_shields(id,player_id,source,created) VALUES(?,?,?,?)',uid(),pid,source,now());
  return true;
}
function consumeStreakShield(pid,count=1){
  const rows=all('SELECT id FROM streak_shields WHERE player_id=? ORDER BY created ASC LIMIT ?',pid,count);
  for(const row of rows)run('DELETE FROM streak_shields WHERE id=?',row.id);
  return rows.length;
}
function streakView(pid){
  const row=one('SELECT player_id,current,best,last_date FROM study_streaks WHERE player_id=?',pid)||{player_id:pid,current:0,best:0,last_date:''};
  const today=localDate(),yesterday=shiftDate(today,-1);
  const studiedToday=row.last_date===today,studiedYesterday=row.last_date===yesterday;
  // Shields are spent lazily on the next study action, so the view predicts the same
  // outcome: missed days the bank covers leave the chain standing, a bigger gap does not.
  const missed=!studiedToday&&!studiedYesterday&&row.last_date?Math.max(0,daysBetween(row.last_date,today)-1):0;
  const shields=streakShieldCount(pid),held=missed>0&&missed<=shields;
  const current=studiedToday?Math.max(1,row.current):studiedYesterday||held?row.current:0;
  const best=Math.max(row.best,current);
  let repair=null;
  if(row.last_date&&row.last_date<shiftDate(today,-1)&&!held){
    const used=one("SELECT COUNT(*) n FROM activity WHERE player_id=? AND kind='streak-repair'",pid).n;
    const allowed=Math.max(0,Math.floor(row.best/STREAK_SHIELD_EVERY));
    repair={cost:STREAK_REPAIR_COINS,available:used<allowed,used,allowed};
  }
  return {current,best,lastStudyDate:row.last_date,studiedToday,streakAtRisk:current>0&&!studiedToday,shields,repair};
}
function touchStreak(pid){
  const today=localDate(),yesterday=shiftDate(today,-1);
  const row=one('SELECT current,best,last_date FROM study_streaks WHERE player_id=?',pid)||{current:0,best:0,last_date:''};
  let current=row.current,best=row.best,last=row.last_date,incremented=false,bonusXp=0,bonusCoins=0;
  if(last!==today){
    incremented=true;
    if(last===yesterday){
      current+=1;
      bonusXp=Math.min(current,5)*10;
      bonusCoins=current%7===0?3:1;
    }else{
      // Each shield covers exactly one missed day; today's session still extends the
      // chain, but shielded days pay no streak bonus.
      const missed=daysBetween(last,today)-1;
      if(row.current>0&&missed>0&&missed<=streakShieldCount(pid)){
        consumeStreakShield(pid,missed);
        current=row.current+1;
      }else current=1;
    }
    // A 7-day milestone banks a shield whether the day was consecutive or shield-held.
    if(current%STREAK_SHIELD_EVERY===0)grantStreakShield(pid,'streak-'+current);
    best=Math.max(best,current);
    run('INSERT INTO study_streaks(player_id,current,best,last_date) VALUES(?,?,?,?) ON CONFLICT(player_id) DO UPDATE SET current=excluded.current,best=excluded.best,last_date=excluded.last_date',pid,current,best,today);
  }
  return {incremented,bonusXp,bonusCoins,current,best,lastDate:today};
}
// A repair is only possible while the chain is still broken: it rewinds last_date to
// yesterday so the next study day continues the old count. Once the player studies,
// touchStreak has already restarted the chain and there is nothing left to fix.
function streakRepair(p){
  return tx(()=>{
    const row=one('SELECT current,best,last_date FROM study_streaks WHERE player_id=?',p.id);
    const yesterday=shiftDate(localDate(),-1);
    if(!row?.last_date||row.last_date>=yesterday)throw err(409,'There is no broken streak to repair');
    const used=one("SELECT COUNT(*) n FROM activity WHERE player_id=? AND kind='streak-repair'",p.id).n;
    const allowed=Math.max(0,Math.floor(row.best/STREAK_SHIELD_EVERY));
    if(used>=allowed)throw err(409,'Streak repairs used up — build a longer best streak for more');
    const ref=`repair:${row.last_date}`;
    if(one("SELECT 1 FROM activity WHERE player_id=? AND kind='streak-repair' AND ref=?",p.id,ref))throw err(409,'This break was already repaired');
    if(account(p.id).studyCoins<STREAK_REPAIR_COINS)throw err(409,'Not enough study coins for a streak repair');
    ledger(p.id,'redeem',-STREAK_REPAIR_COINS,0,'Streak repair: restored a broken study streak');
    run('INSERT INTO activity(id,player_id,kind,ref,xp,coins,week,created) VALUES(?,?,?,?,0,0,?,?)',uid(),p.id,'streak-repair',ref,weekId(),now());
    run('UPDATE study_streaks SET last_date=? WHERE player_id=?',yesterday,p.id);
    return {ok:true,cost:STREAK_REPAIR_COINS,streak:streakView(p.id)};
  });
}
// The Game Master's weekly XP contract. Progress is the same activity XP the ledger
// already sums for the week; the bonus is a study-coin grant claimed in full or, when the
// week's shared study-coin budget cannot cover it, in instalments: paid_coins records what
// has actually been paid so the remainder stays claimable instead of vanishing silently.
function weeklyGoalView(pid,week=weekId()){
  const row=one('SELECT target_xp,bonus_coins,claimed,paid_coins FROM weekly_goals WHERE player_id=? AND week=?',pid,week);
  const progress=one('SELECT COALESCE(SUM(xp),0) x FROM activity WHERE player_id=? AND week=?',pid,week).x;
  // Remainders left unpaid by an earlier reached contract stay claimable from a later
  // funded week; the card and claim path read them from here.
  const carried=all("SELECT week,target_xp,bonus_coins,paid_coins FROM weekly_goals WHERE player_id=? AND week<? AND paid_coins<bonus_coins ORDER BY week ASC",pid,week)
    .map(r=>({...r,progress:one('SELECT COALESCE(SUM(xp),0) x FROM activity WHERE player_id=? AND week=?',pid,r.week).x}))
    .filter(r=>r.progress>=r.target_xp)
    .reduce((sum,r)=>sum+Math.max(0,r.bonus_coins-Math.max(0,r.paid_coins||0)),0);
  if(!row)return {week,set:false,targetXp:0,progress,bonusCoins:0,paidCoins:0,remainingCoins:0,carriedCoins:carried,claimed:false,complete:false};
  const paid=Math.min(row.bonus_coins,Math.max(0,row.paid_coins||0));
  return {week,set:true,targetXp:row.target_xp,progress,bonusCoins:row.bonus_coins,paidCoins:paid,remainingCoins:Math.max(0,row.bonus_coins-paid),carriedCoins:carried,claimed:!!row.claimed,complete:progress>=row.target_xp};
}
function weeklyGoalSet(p,b){
  return tx(()=>{
    const targetXp=Number(b.targetXp),bonusCoins=Number(b.bonusCoins);
    if(!Number.isInteger(targetXp)||targetXp<WEEKLY_GOAL_MIN||targetXp>WEEKLY_GOAL_MAX)throw err(400,`Weekly goal must be ${WEEKLY_GOAL_MIN}–${WEEKLY_GOAL_MAX} XP`);
    if(!Number.isInteger(bonusCoins)||bonusCoins<1||bonusCoins>WEEKLY_GOAL_COINS_MAX)throw err(400,`Weekly bonus must be 1–${WEEKLY_GOAL_COINS_MAX} coins`);
    const w=weekId();
    // An edit can change what the already-paid amount covers: lowering the bonus below
    // paid_coins settles the contract, raising it above paid_coins reopens the remainder.
    run('INSERT INTO weekly_goals(player_id,week,target_xp,bonus_coins,claimed,created,paid_coins) VALUES(?,?,?,?,0,?,0) ON CONFLICT(player_id,week) DO UPDATE SET target_xp=excluded.target_xp,bonus_coins=excluded.bonus_coins,claimed=CASE WHEN paid_coins>=excluded.bonus_coins THEN 1 ELSE 0 END',p.id,w,targetXp,bonusCoins,now());
    return {ok:true,weeklyGoal:weeklyGoalView(p.id,w)};
  });
}
function weeklyGoalClaim(p){
  return tx(()=>{
    const w=weekId(),current=weeklyGoalView(p.id,w);
    // A partial payout consumes the rest of that week's 60-coin budget, so its remainder
    // cannot be claimed again until a later week's budget is available. Settle the oldest
    // reached, unpaid contract from an earlier week out of the current funded week, so a
    // remainder is never stranded by the week rollover.
    const earlier=all("SELECT week,target_xp,bonus_coins,paid_coins FROM weekly_goals WHERE player_id=? AND week<? AND claimed=0 AND paid_coins<bonus_coins ORDER BY week ASC",p.id,w)
      .map(row=>({...row,progress:one('SELECT COALESCE(SUM(xp),0) x FROM activity WHERE player_id=? AND week=?',p.id,row.week).x}))
      .filter(row=>row.progress>=row.target_xp);
    let target=null,g=current;
    if(current.set&&current.complete&&!current.claimed&&current.remainingCoins>0){
      target=current;
    }else if(earlier.length){
      const row=earlier[0];
      const paid=Math.min(row.bonus_coins,Math.max(0,row.paid_coins||0));
      target={week:row.week,set:true,targetXp:row.target_xp,progress:row.progress,bonusCoins:row.bonus_coins,paidCoins:paid,remainingCoins:Math.max(0,row.bonus_coins-paid),claimed:false,complete:true};
      g=target;
    }
    if(!target){
      if(!current.set)throw err(409,'The Game Master has not set a weekly goal yet');
      if(current.claimed)throw err(409,'This week\'s goal bonus is already claimed');
      if(!current.complete)throw err(409,'The weekly goal is not reached yet');
      throw err(409,'There is no unpaid weekly goal to claim');
    }
    if(!funding(p.id,w))throw err(409,'This week is not funded yet - the Game Master must fund it first');
    // Pay only what the shared weekly study-coin budget still covers. A shortfall keeps the
    // contract open with the unpaid remainder tracked, so the bonus is never silently forfeited.
    const coins=regularEarn(p.id,g.remainingCoins,w);
    if(!coins)throw err(409,'The weekly study-coin budget is spent');
    const paid=g.paidCoins+coins,claimed=paid>=g.bonusCoins?1:0;
    run('UPDATE weekly_goals SET paid_coins=?,claimed=? WHERE player_id=? AND week=?',paid,claimed,p.id,g.week);
    // A remainder can be paid in several instalments, so the activity ref must be unique
    // per payout rather than per week (the table's UNIQUE(player_id,kind,ref)).
    const instalments=one("SELECT COUNT(*) n FROM activity WHERE player_id=? AND kind='weekly-goal' AND ref LIKE ?",p.id,`goal:${g.week}#%`).n;
    activity(p.id,'weekly-goal',`goal:${g.week}#${instalments+1}`,0,coins,w);
    return {ok:true,coins,paidCoins:paid,remainingCoins:Math.max(0,g.bonusCoins-paid),xp:0,weeklyGoal:weeklyGoalView(p.id,w),settledWeek:g.week};
  });
}
// Collection & powers: gear is cosmetic only — titles and avatar frames unlocked by
// milestone rules, granted by the Game Master, or bought with arcade coins (the earn-only
// arcade balance, never study coins). Powers are timed perks the Game
// Master grants; every effect is checked server-side at payout time, never trusted
// from the client.
const GEAR_ITEMS=[
  {id:'frame-none',kind:'frame',label:'None',desc:'A clean portrait.',rule:null},
  {id:'title-recruit',kind:'title',label:'Recruit',desc:'Every adventurer starts here.',rule:null},
  {id:'title-week',kind:'title',label:'Week Warrior',desc:'Hold a 7-day study streak.',rule:{streak:7}},
  {id:'title-ember',kind:'title',label:'Ember',desc:'Hold a 14-day study streak.',rule:{streak:14}},
  {id:'title-month',kind:'title',label:'Month Master',desc:'Hold a 30-day study streak.',rule:{streak:30}},
  {id:'title-scholar',kind:'title',label:'Scholar',desc:'Have five courses evidence-verified.',rule:{verified:5}},
  {id:'title-archivist',kind:'title',label:'Archivist',desc:'Have twelve courses evidence-verified.',rule:{verified:12}},
  {id:'title-legend',kind:'title',label:'Living Legend',desc:'Reach 12 verified credits.',rule:{credits:12}},
  {id:'frame-gilded',kind:'frame',label:'Gilded',desc:'Have ten courses evidence-verified.',rule:{verified:10}},
  {id:'frame-ember',kind:'frame',label:'Ember border',desc:'Hold a 14-day study streak.',rule:{streak:14}},
  {id:'frame-hoard',kind:'frame',label:"Dragon's Hoard",desc:'Reach 20 verified credits.',rule:{credits:20}},
  {id:'title-resolve',kind:'title',label:"New Year's Resolve",desc:'Open 12 New Year promises in one season.',rule:{newyear:12}},
  {id:'frame-fireworks',kind:'frame',label:'Midnight Fireworks',desc:'Open 12 New Year promises in one season.',rule:{newyear:12}},
  {id:'title-highroller',kind:'title',label:'High Roller',desc:'Bought with arcade coins at Ellie\'s Slots.',price:600},
  {id:'frame-neon',kind:'frame',label:'Neon Cabinet',desc:'Bought with arcade coins at Ellie\'s Slots.',price:900},
  {id:'title-vaultkeeper',kind:'title',label:'Vault Keeper',desc:'Bought with arcade coins at Ellie\'s Slots.',price:1500},
  {id:'frame-arcade',kind:'frame',label:'Arcade marquee',desc:'Reach arcade level 3 at the slots.',rule:{arcadeLevel:3}},
  {id:'title-forge',kind:'title',label:'Forge Touched',desc:'Reach arcade level 5 at the slots.',rule:{arcadeLevel:5}},
  {id:'title-highscore',kind:'title',label:'High Score',desc:'Reach arcade level 10 at the slots.',rule:{arcadeLevel:10}},
];
function gearContext(pid){
  const a=account(pid),status=newYearStatus({instant:new Date(now())});
  const newyear=status.active?one('SELECT COUNT(*) n FROM newyear_promises WHERE player_id=? AND year=?',pid,status.year).n:0;
  return {streak:one('SELECT best FROM study_streaks WHERE player_id=?',pid)?.best||0,verified:a.verified.length,credits:a.credits,mastered:moduleSummary(moduleStates(pid)).mastered,newyear,arcadeLevel:casinoRow(pid)?.level||1};
}
function gearView(pid){
  const ctx=gearContext(pid),granted=new Set(all('SELECT item FROM player_gear WHERE player_id=?',pid).map(r=>r.item)),event=activeEvent();
  const items=GEAR_ITEMS.map(g=>({...g,price:g.price||0,unlocked:(g.price>0?granted.has(g.id):!g.rule||Object.entries(g.rule).every(([k,min])=>ctx[k]>=min)||granted.has(g.id))||event?.cosmetic===g.id,event:event?.cosmetic===g.id?event.name:''}));
  const unlocked=new Set(items.filter(g=>g.unlocked).map(g=>g.id));
  const loadout=one('SELECT title,frame FROM player_loadout WHERE player_id=?',pid)||{title:'',frame:''};
  // An equipped item whose unlock lapsed (an ended event, a revoked grant's rule
  // window) falls back to the defaults instead of rendering locked gear.
  const pick=(kind,fallback)=>unlocked.has(loadout[kind])?loadout[kind]:fallback;
  return {items,loadout:{title:pick('title','title-recruit'),frame:pick('frame','frame-none')}};
}
function gearEquip(p,b){
  return tx(()=>{
    const kind=String(b.kind||''),item=String(b.item||'');
    if(!['title','frame'].includes(kind))throw err(400,'Gear kind must be title or frame');
    const g=GEAR_ITEMS.find(x=>x.id===item&&x.kind===kind);
    if(!g)throw err(400,'Unknown gear item');
    if(!gearView(p.id).items.find(x=>x.id===item).unlocked)throw err(409,'That item is not unlocked yet');
    const cur=gearView(p.id).loadout;
    run('INSERT INTO player_loadout(player_id,title,frame) VALUES(?,?,?) ON CONFLICT(player_id) DO UPDATE SET title=excluded.title,frame=excluded.frame',p.id,kind==='title'?item:cur.title,kind==='frame'?item:cur.frame);
    return {ok:true,gear:gearView(p.id)};
  });
}
function gearGrant(p,b){
  return tx(()=>{
    const item=String(b.item||'');
    if(!GEAR_ITEMS.some(g=>g.id===item))throw err(400,'Unknown gear item');
    run('INSERT OR IGNORE INTO player_gear(id,player_id,item,source,created) VALUES(?,?,?,\'gm\',?)',uid(),p.id,item,now());
    return {ok:true,gear:gearView(p.id)};
  });
}
// The arcade's own cosmetic sink: arcade coins (earned at the slots, never bought with
// study coins or money) buy a catalog item once. The spend is a casino-kind ledger row,
// so it reduces arcadeCoins only and cannot touch the study economy.
function gearBuy(p,b){
  return tx(()=>{
    const item=String(b.item||'');
    const g=GEAR_ITEMS.find(x=>x.id===item);
    if(!g)throw err(400,'Unknown gear item');
    if(!g.price)throw err(400,'That item is not sold for arcade coins');
    if(gearView(p.id).items.find(x=>x.id===item).unlocked)throw err(409,'That item is already unlocked');
    if(account(p.id).arcadeCoins<g.price)throw err(409,'Not enough arcade coins — win some at the machine first');
    ledger(p.id,'casino',-g.price,0,'Arcade cosmetic: '+g.label);
    run('INSERT INTO player_gear(id,player_id,item,source,created) VALUES(?,?,?,?,?)',uid(),p.id,item,'arcade',now());
    return {ok:true,gear:gearView(p.id),arcadeCoins:account(p.id).arcadeCoins};
  });
}
function grantGear(pid,item,source='newyear'){
  if(!GEAR_ITEMS.some(g=>g.id===item))throw err(400,'Unknown gear item');
  run('INSERT OR IGNORE INTO player_gear(id,player_id,item,source,created) VALUES(?,?,?,?,?)',uid(),pid,item,source,now());
}
const POWER_KINDS={
  'spin-cap':{label:'Vault surge',detail:'Double the weekly arcade allowance while it lasts',maxHours:168},
  'focus-xp':{label:'Deep focus',detail:'+10 XP on every focus session',bonusXp:10,maxHours:168},
  'quest-xp':{label:'Quest bonus',detail:'+20 XP on the daily quest claim',bonusXp:20,maxHours:168},
};
function powerActive(pid,kind){return !!one('SELECT 1 FROM player_powers WHERE player_id=? AND kind=? AND expires_at>?',pid,kind,now())}
function powersView(pid,{catalog=false}={}){
  const view={active:all('SELECT id,kind,note,expires_at,created FROM player_powers WHERE player_id=? AND expires_at>? ORDER BY expires_at',pid,now())
    .map(r=>({id:r.id,kind:r.kind,label:POWER_KINDS[r.kind]?.label||r.kind,detail:POWER_KINDS[r.kind]?.detail||'',note:r.note,expiresAt:r.expires_at,created:r.created}))};
  if(catalog)view.catalog=Object.entries(POWER_KINDS).map(([kind,v])=>({kind,label:v.label,detail:v.detail,maxHours:v.maxHours}));
  return view;
}
function powerGrant(p,b){
  return tx(()=>{
    const kind=String(b.kind||''),spec=POWER_KINDS[kind];
    if(!spec)throw err(400,'Unknown power');
    const hours=Number(b.hours);
    if(!Number.isFinite(hours)||hours<1||hours>spec.maxHours)throw err(400,`Power duration must be 1–${spec.maxHours} hours`);
    const note=String(b.note||'').slice(0,120),id=uid(),expires=new Date(Date.now()+hours*3600e3).toISOString();
    run('INSERT INTO player_powers(id,player_id,kind,expires_at,note,created) VALUES(?,?,?,?,?,?)',id,p.id,kind,expires,note,now());
    if(kind==='spin-cap')run('UPDATE casino SET week_cap=MAX(COALESCE(week_cap,0),?) WHERE player_id=? AND week=?',weeklyAllowance(p.id),p.id,weekId());
    return {ok:true,power:{id,kind,label:spec.label,detail:spec.detail,note,expiresAt:expires,created:now()},powers:powersView(p.id)};
  });
}
function powerRevoke(p,b){
  return tx(()=>{
    const row=one('SELECT kind FROM player_powers WHERE id=? AND player_id=?',String(b.id||''),p.id);
    if(!row)throw err(404,'Power not found');
    run('DELETE FROM player_powers WHERE id=? AND player_id=?',String(b.id||''),p.id);
    if(row.kind==='spin-cap')run('UPDATE casino SET week_cap=MAX(COALESCE(week_cap,0),?) WHERE player_id=? AND week=?',weeklyAllowance(p.id),p.id,weekId());
    return {ok:true,powers:powersView(p.id)};
  });
}
// Review Battle: three-question sets keyed to a curriculum module. Battles prefer
// modules already due in the spaced-repetition queue, so review effort compounds
// instead of competing with it. Sets are authored once (GM or Ellie) and replayed;
// a battle never calls the model, so it cannot burn the daily Ellie allowance.
function reviewSetsView(pid,states){
  const due=new Set(reviewQueue(pid,states).map(q=>`${q.course_id}::${q.index}`));
  const today=localDate();
  return all('SELECT id,course_id,module_index,title,questions,source,created FROM review_sets WHERE player_id=? ORDER BY created DESC',pid).map(r=>({
    id:r.id,course_id:r.course_id,index:r.module_index,title:r.title,source:r.source,created:r.created,
    questionCount:(JSON.parse(r.questions).questions||[]).length,
    due:due.has(`${r.course_id}::${r.module_index}`),
    battledToday:!!one("SELECT 1 FROM activity WHERE player_id=? AND kind='battle' AND ref=?",pid,`battle:${today}:${r.id}`)
  })).sort((a,b)=>Number(b.due)-Number(a.due));
}
function reviewSetSave(p,b){
  return tx(()=>{
    const course=courseMap.get(String(b.course_id||''));
    if(!course||!Number.isInteger(b.index)||b.index<0||b.index>=course.modules.length)throw err(400,'Invalid module');
    if(!Array.isArray(b.questions)||b.questions.length!==3)throw err(400,'A review set needs exactly 3 questions');
    const module=course.modules[b.index];
    const title=String(b.title||'').trim().slice(0,120)||module.name;
    run('INSERT INTO review_sets(id,player_id,course_id,module_index,title,questions,source,created) VALUES(?,?,?,?,?,?,?,?) ON CONFLICT(player_id,course_id,module_index) DO UPDATE SET title=excluded.title,questions=excluded.questions,source=excluded.source,created=excluded.created',uid(),p.id,course.id,b.index,title,JSON.stringify({questions:b.questions}),b.source==='generated'?'generated':'gm',now());
    return {ok:true};
  });
}
function battleCandidates(pid){
  const due=new Set(reviewQueue(pid).map(q=>`${q.course_id}::${q.index}`));
  const today=localDate();
  return all('SELECT * FROM review_sets WHERE player_id=?',pid).map(s=>({
    ...s,due:due.has(`${s.course_id}::${s.module_index}`),
    battledToday:!!one("SELECT 1 FROM activity WHERE player_id=? AND kind='battle' AND ref=?",pid,`battle:${today}:${s.id}`)
  }));
}
// A battle is scored against the exact question payload the player saw: the start
// route hands out a version hash and the answer route refuses a stale one, so a
// Game Master edit mid-battle can never silently re-key the answers.
function battleVersion(raw){return crypto.createHash('sha256').update(String(raw)).digest('hex').slice(0,16)}
function battlesToday(pid){const today=localDate();return one("SELECT COUNT(*) n FROM activity WHERE player_id=? AND kind='battle' AND ref LIKE ?",pid,`battle:${today}:%`).n}
// Battle coins are arcade-wallet coins inside the same weekly arcade allowance as
// Ellie Slots — review play can never drain the funded study wallet.
function arcadeEarn(pid,wanted,detail='Review Battle coins'){
  const w=weekId(),row=one('SELECT * FROM casino WHERE player_id=?',pid);
  if(row)casinoRollWeek(pid,row,w);
  const used=row&&row.week===w?row.week_coins:0;
  const cap=casinoWeekCap(pid,row,w);
  const grant=Math.min(Math.max(0,wanted),Math.max(0,cap-used));
  if(grant<=0)return 0;
  if(row)run('UPDATE casino SET week=?,week_coins=?,week_cap=? WHERE player_id=?',w,used+grant,cap,pid);
  else run('INSERT INTO casino(player_id,spins,synced_at,week,week_coins,week_cap) VALUES(?,?,?,?,?,?)',pid,CASINO_START,new Date().toISOString(),w,grant,weeklyAllowance(pid));
  ledger(pid,'casino',grant,0,detail);
  return grant;
}
function battleStart(p,setId){
  const sets=battleCandidates(p.id);
  if(!sets.length)throw err(409,'No review sets yet — the Game Master can author one or generate it with Ellie');
  if(battlesToday(p.id)>=REVIEW_DAILY_CAP)throw err(409,'Daily battle limit reached — three reviews a day keeps it spaced');
  let pick;
  if(setId){pick=sets.find(s=>s.id===String(setId));if(!pick)throw err(404,'Review set not found')}
  else{const due=sets.filter(s=>s.due&&!s.battledToday);const pool=due.length?due:sets.filter(s=>!s.battledToday);if(!pool.length)throw err(409,'Every review set is battled for today');pick=pool[crypto.randomInt(pool.length)]}
  if(pick.battledToday)throw err(409,'This review set is already battled today');
  const questions=(JSON.parse(pick.questions).questions||[]).map(q=>({question:q.question,options:q.options}));
  const course=courseMap.get(pick.course_id),module=course?.modules[pick.module_index];
  return {setId:pick.id,version:battleVersion(pick.questions),courseId:pick.course_id,index:pick.module_index,title:pick.title,module:module?.name||'',courseName:course?.name||'',due:pick.due,questions};
}
function battleAnswer(p,b){
  return tx(()=>{
    const set=one('SELECT * FROM review_sets WHERE id=? AND player_id=?',String(b.set_id||''),p.id);
    if(!set)throw err(404,'Review set not found');
    if(String(b.version||'')!==battleVersion(set.questions))throw err(409,'This review set changed since the battle started — start it again');
    const day=localDate(),ref=`battle:${day}:${set.id}`;
    if(one("SELECT 1 FROM activity WHERE player_id=? AND kind='battle' AND ref=?",p.id,ref))throw err(409,'This review set is already battled today');
    if(battlesToday(p.id)>=REVIEW_DAILY_CAP)throw err(409,'Daily battle limit reached — three reviews a day keeps it spaced');
    const questions=JSON.parse(set.questions).questions||[];
    const answers=Array.isArray(b.answers)?b.answers:[];
    if(answers.length!==questions.length)throw err(400,'Answer every question');
    const results=questions.map((q,i)=>{const chosen=answers[i];return {correct:Number.isInteger(chosen)&&chosen===q.correctIndex,correctIndex:q.correctIndex,explanation:q.explanation||''}});
    const score=results.filter(r=>r.correct).length,total=questions.length;
    const streak=touchStreak(p.id);
    const xp=15+score*5+streak.bonusXp;
    const coins=arcadeEarn(p.id,score===total?3:score>0?2:1);
    run('INSERT INTO activity(id,player_id,kind,ref,xp,coins,week,created) VALUES(?,?,?,?,?,?,?,?)',uid(),p.id,'battle',ref,xp,0,weekId(),now());
    // A battle refreshes a practiced module's spaced review; on a module never
    // practiced it must not fabricate one, or first practice would be gated for 7 days.
    if(one("SELECT 1 FROM activity WHERE player_id=? AND kind='module' AND ref=?",p.id,`${set.course_id}::${set.module_index}`))
      run('INSERT OR IGNORE INTO activity(id,player_id,kind,ref,xp,coins,week,created) VALUES(?,?,?,?,0,0,?,?)',uid(),p.id,'module',`${set.course_id}::${set.module_index}#review:${day}:battle`,weekId(),now());
    const course=courseMap.get(set.course_id),module=course?.modules[set.module_index];
    return {xp,coins,score,total,results,setId:set.id,module:module?.name||'',courseId:set.course_id,index:set.module_index,streak:streakView(p.id)};
  });
}
// Daily seeded battle: one shared set per New York day, materialized lazily from
// every review set's questions so all players answer the same questions. The day's
// row freezes on first view; the seed only decides the order, never the content,
// and answers stay server-side until submit (same version-hash contract as battles).
const DAILY_BATTLE_SIZE=5,DAILY_BATTLE_XP=20;
function dailyBattlePool(){
  const seen=new Set(),pool=[];
  for(const row of all('SELECT questions FROM review_sets'))for(const q of (JSON.parse(row.questions).questions||[])){
    const key=String(q.question||'').trim().toLowerCase();
    if(key&&!seen.has(key)){seen.add(key);pool.push(q)}
  }
  return pool;
}
function dailyBattleEnsure(day){
  let row=one('SELECT questions FROM daily_battles WHERE day=?',day);
  if(!row){
    const pool=dailyBattlePool();
    if(pool.length<DAILY_BATTLE_SIZE)return null;
    const digest=crypto.createHash('sha256').update('daily-battle:'+day).digest(),order=pool.map((_,i)=>i);
    let s=digest.readUInt32BE(0);
    const rand=()=>{s=(s+0x6D2B79F5)>>>0;let t=s;t=Math.imul(t^(t>>>15),t|1);t^=t+Math.imul(t^(t>>>7),t|61);return((t^(t>>>14))>>>0)/4294967296};
    for(let i=order.length-1;i>0;i--){const j=Math.floor(rand()*(i+1));[order[i],order[j]]=[order[j],order[i]]}
    const raw=JSON.stringify({questions:order.slice(0,DAILY_BATTLE_SIZE).map(i=>pool[i])});
    run('INSERT OR IGNORE INTO daily_battles(day,questions,created) VALUES(?,?,?)',day,raw,now());
    row=one('SELECT questions FROM daily_battles WHERE day=?',day);
  }
  return row?{raw:row.questions,questions:JSON.parse(row.questions).questions||[]}:null;
}
function dailyBattleView(pid,day=localDate()){
  const ensured=dailyBattleEnsure(day);
  if(!ensured)return {day,available:false,questions:[],version:'',done:false,result:null};
  const result=one('SELECT score,total,xp,coins FROM daily_battle_results WHERE player_id=? AND day=?',pid,day);
  return {day,available:true,questions:ensured.questions.map(q=>({question:q.question,options:q.options})),version:battleVersion(ensured.raw),done:!!result,result:result?{score:result.score,total:result.total,xp:result.xp,coins:result.coins}:null};
}
function dailyBattleAnswer(p,b){
  return tx(()=>{
    const day=localDate(),ensured=dailyBattleEnsure(day);
    if(!ensured)throw err(409,'No daily battle today — the review question pool is still empty');
    if(String(b.version||'')!==battleVersion(ensured.raw))throw err(409,'The daily battle changed — reload and try again');
    if(one('SELECT 1 FROM daily_battle_results WHERE player_id=? AND day=?',p.id,day))throw err(409,'Today\'s daily battle is already scored');
    const questions=ensured.questions,answers=Array.isArray(b.answers)?b.answers:[];
    if(answers.length!==questions.length)throw err(400,'Answer every question');
    const results=questions.map((q,i)=>({correct:Number.isInteger(answers[i])&&answers[i]===q.correctIndex,explanation:q.explanation||''}));
    const score=results.filter(r=>r.correct).length,total=questions.length;
    const streak=touchStreak(p.id);
    const xp=DAILY_BATTLE_XP+score*4+streak.bonusXp;
    const coins=arcadeEarn(p.id,score===total?3:score>0?2:1,'Daily Battle coins');
    run('INSERT INTO daily_battle_results(player_id,day,score,total,xp,coins,created) VALUES(?,?,?,?,?,?,?)',p.id,day,score,total,xp,coins,now());
    // XP only reaches account() through activity rows; the daily-battle ref prefix
    // keeps it out of the review-battle daily cap and set dedupe.
    run('INSERT INTO activity(id,player_id,kind,ref,xp,coins,week,created) VALUES(?,?,?,?,?,?,?,?)',uid(),p.id,'battle',`daily-battle:${day}`,xp,0,weekId(),now());
    return {xp,coins,score,total,results,day,streak:streakView(p.id)};
  });
}
function dailyBattleBoard(days=7){
  const since=shiftDate(localDate(),-(days-1));
  // XP reads back from the activity ledger (the payout truth); coins stay a
  // paid-at-score snapshot because casino ledger rows are not day-attributable.
  return all(`SELECT r.day,r.score,r.total,r.coins,r.created,pl.name AS player_name,
    (SELECT COALESCE(SUM(a.xp),0) FROM activity a WHERE a.player_id=r.player_id AND a.kind='battle' AND a.ref='daily-battle:'||r.day) AS xp
    FROM daily_battle_results r JOIN players pl ON pl.id=r.player_id WHERE r.day>=? ORDER BY r.day DESC,r.score DESC,r.created`,since)
    .map(r=>({day:r.day,player:r.player_name,score:r.score,total:r.total,xp:r.xp,coins:r.coins,created:r.created}));
}
// Ellie seasonal events: the Game Master opens a server-owned window; clients only
// render it. Effects hook the existing payout paths — casino chip grants multiply,
// the daily quest pays its bonus, and the named gear item unlocks for everyone.
// M5 caps the window so a scheduling typo cannot leave an event faucet running.
const EVENT_MAX_DAYS=14,EVENT_MAX_MS=EVENT_MAX_DAYS*86400000;
function activeEvent(){return one('SELECT * FROM game_events WHERE starts_at<=? AND ends_at>? ORDER BY starts_at DESC LIMIT 1',now(),now())}
// Arcade Evolution M5 templates ride the same row: Vault Rush (vault_mult),
// Jackpot Week (jackpot_floor), Machine Spotlight (spotlight_machine+spotlight_xp)
// and Coin Cache Surge (cache_mult) layer on the original casino/quest/cosmetic
// fields. Stacking is explicit multiplication where effects share a path —
// casino_mult and vault_mult both apply to ticket-vault payouts; the jackpot
// floor is a floor, never a multiplier, so it cannot double-dip a hit.
function eventRowView(e){const machine=e?.spotlight_machine?machineById(e.spotlight_machine):null;return e?{id:e.id,name:e.name,startsAt:e.starts_at,endsAt:e.ends_at,casinoMult:e.casino_mult,questBonus:e.quest_bonus,cosmetic:e.cosmetic||'',vaultMult:e.vault_mult||1,jackpotFloor:e.jackpot_floor||0,spotlightMachine:e.spotlight_machine||'',spotlightMachineName:machine?.name||'',spotlightXp:e.spotlight_xp||0,cacheMult:e.cache_mult||1}:null}
function eventView(){return eventRowView(activeEvent())}
// The Game Master authors spotlight events even with no player row, so bootstrap
// carries the unlocked machine catalog separately from the player-scoped casino view.
function machineCatalog(){return MACHINES.map(m=>machinePublic(m,false,''))}
// Scheduled windows are invisible to players but the Game Master must see them to
// cancel a mistaken schedule — the overlap guard would otherwise trap it.
function upcomingEvents(){return all('SELECT * FROM game_events WHERE starts_at>? AND ends_at>? ORDER BY starts_at',now(),now()).map(eventRowView)}
function eventCreate(b){
  return tx(()=>{
    const name=String(b.name||'').trim().slice(0,60);
    if(!name)throw err(400,'An event needs a name');
    const starts=Date.parse(String(b.starts_at||'')),ends=Date.parse(String(b.ends_at||''));
    if(!Number.isFinite(starts)||!Number.isFinite(ends)||ends<=starts)throw err(400,'An event needs a valid start and end');
    // Windows never overlap: activeEvent() resolves one event, so a second window
    // would silently hide the first and resurrect it when ended early.
    // Cancelled rows keep an inverted interval (ends_at moved to now, starts_at still
    // future); ends_at>starts_at excludes them so a cancelled schedule never blocks.
    if(one('SELECT 1 FROM game_events WHERE ends_at>starts_at AND starts_at<? AND ends_at>?',new Date(ends).toISOString(),new Date(starts).toISOString()))throw err(409,'That window overlaps an existing event — end it first');
    const casinoMult=Number.isInteger(b.casino_mult)?b.casino_mult:1,questBonus=Number.isInteger(b.quest_bonus)?b.quest_bonus:0,cosmetic=String(b.cosmetic||'');
    if(casinoMult<1||casinoMult>5)throw err(400,'Casino multiplier must be 1–5');
    if(questBonus<0||questBonus>100)throw err(400,'Quest bonus must be 0–100 XP');
    if(cosmetic&&!GEAR_ITEMS.some(g=>g.id===cosmetic))throw err(400,'Unknown cosmetic item');
    // M5 template parameters: bounded like every other event field, and the window
    // itself is capped so a typo cannot leave a faucet running for a season.
    // Supplied-but-non-integer values are refused rather than silently defaulted:
    // a malformed authoring request must not create different effects than asked.
    const intField=(key,def,min,max,label)=>{
      if(b[key]===undefined||b[key]===null)return def;
      const v=b[key];
      if(!Number.isInteger(v)||v<min||v>max)throw err(400,label+' must be an integer '+min+'–'+max);
      return v;
    };
    const vaultMult=intField('vault_mult',1,1,3,'Vault multiplier');
    const jackpotFloor=intField('jackpot_floor',0,0,CASINO_JACKPOT_CAP,'Jackpot floor');
    const spotlightMachine=String(b.spotlight_machine||'');
    if(spotlightMachine&&!machineById(spotlightMachine))throw err(400,'Unknown machine');
    const spotlightXp=intField('spotlight_xp',0,0,100,'Spotlight XP');
    if(spotlightXp>0&&!spotlightMachine)throw err(400,'Spotlight XP needs a machine');
    const cacheMult=intField('cache_mult',1,1,4,'Cache multiplier');
    if(ends-starts>EVENT_MAX_MS)throw err(400,'An event window can be at most '+EVENT_MAX_DAYS+' days');
    const id=uid();
    run('INSERT INTO game_events(id,name,starts_at,ends_at,casino_mult,quest_bonus,cosmetic,vault_mult,jackpot_floor,spotlight_machine,spotlight_xp,cache_mult,created) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)',id,name,new Date(starts).toISOString(),new Date(ends).toISOString(),casinoMult,questBonus,cosmetic,vaultMult,jackpotFloor,spotlightMachine,spotlightXp,cacheMult,now());
    return {ok:true,event:eventRowView(one('SELECT * FROM game_events WHERE id=?',id))};
  });
}
function eventEnd(b){
  return tx(()=>{
    if(!run('UPDATE game_events SET ends_at=? WHERE id=?',now(),String(b.id||'')).changes)throw err(404,'Event not found');
    return {ok:true,event:eventView()};
  });
}
function activity(pid,kind,ref,xp,coins,week){const id=uid();run('INSERT INTO activity VALUES(?,?,?,?,?,?,?,?)',id,pid,kind,ref,xp,coins,week,now());if(coins)ledger(pid,'earn',coins,0,kind+': '+ref);return {xp,coins}}
const XP_PER_LEVEL=300;
const RANKS=[{level:1,title:'Apprentice Scholar'},{level:3,title:'Trailblazer'},{level:6,title:'Lorekeeper'},{level:10,title:'Scholar Knight'},{level:15,title:'Diploma Grandmaster'}];
function rankForLevel(level){let title=RANKS[0].title;for(const rank of RANKS)if(level>=rank.level)title=rank.title;return title}
function nextRankFor(level){return RANKS.find(rank=>rank.level>level)||null}
// A study day is any rewarded study action, not just a focus session. Module rows carry no
// date in their ref, so their local day comes from created.
function studyDays(pid,week){const rows=all("SELECT kind,ref,created FROM activity WHERE player_id=? AND week=? AND kind IN ('focus','module','quiz','battle')",pid,week);const days=new Set();for(const row of rows){if(row.kind==='focus')days.add(row.ref.split('#')[0]);else if(row.kind==='quiz'){const day=row.ref.split(':')[1];if(day)days.add(day)}else days.add(localDate(new Date(row.created)))}return days}
// Module mastery is derived, never stored twice: the first practice row, any review row and a
// scored quiz are the only facts. A review unlocks seven days after the last practice and pays
// less than the first pass.
const REVIEW_AFTER_DAYS=7,REVIEW_DAILY_CAP=3,PRACTICE_DAILY_CAP=10;
function daysBetween(fromDay,toDay){return Math.round((new Date(toDay+'T12:00:00Z')-new Date(fromDay+'T12:00:00Z'))/86400000)}
function moduleStates(pid){
const rows=all("SELECT ref,created FROM activity WHERE player_id=? AND kind='module' ORDER BY created ASC",pid);
const map=new Map();
for(const row of rows){const key=row.ref.split('#')[0];const entry=map.get(key)||{reviews:0,lastPracticed:''};if(row.ref.includes('#review:'))entry.reviews+=1;if(!entry.lastPracticed||row.created>entry.lastPracticed)entry.lastPracticed=row.created;map.set(key,entry)}
const player=one('SELECT user_id FROM players WHERE id=?',pid);
const quizzes=player?all('SELECT course_id,module_index,score FROM study_quizzes WHERE user_id=? AND claimed=1',player.user_id):[];
const mastered=new Set(quizzes.filter(q=>q.score!=null&&q.score>=3).map(q=>`${q.course_id}::${q.module_index}`));
const states={};
for(const [key,entry] of map){const state=mastered.has(key)?'mastered':entry.reviews>0?'reviewed':'practiced';states[key]={state,lastPracticed:entry.lastPracticed,daysSince:daysBetween(localDate(new Date(entry.lastPracticed)),localDate())}}
for(const key of mastered)if(!states[key])states[key]={state:'mastered',lastPracticed:'',daysSince:null};
return states}
function reviewQueue(pid,states=moduleStates(pid)){
const queue=[];
for(const [key,state] of Object.entries(states)){if(state.state==='mastered'||state.daysSince==null||state.daysSince<REVIEW_AFTER_DAYS)continue;const [courseId,indexText]=key.split('::'),course=courseMap.get(courseId),module=course?.modules[Number(indexText)];if(!module)continue;queue.push({course_id:courseId,index:Number(indexText),name:module.name,course_name:course.name,learn:module.learn,mastery:module.mastery,last_practiced:state.lastPracticed,days_since:state.daysSince})}
return queue.sort((a,b)=>b.days_since-a.days_since)}
// `total` is the size of the whole companion curriculum - the denominator - while the
// three buckets count only the modules this player has actually touched, so `total` is
// intentionally not their sum: a learner who has touched one module is still working
// toward every module in the companion curriculum.
function moduleSummary(states,pid=null){const counts={practiced:0,reviewed:0,mastered:0};for(const state of Object.values(states))counts[state.state]=(counts[state.state]||0)+1;let mastered_this_week=0;if(pid){const since=weekId();mastered_this_week=one("SELECT COUNT(DISTINCT course_id||'::'||module_index) c FROM study_quizzes WHERE user_id=(SELECT user_id FROM players WHERE id=?) AND claimed=1 AND score>=3 AND scored IS NOT NULL AND scored>=?",pid,since).c}return {...counts,total:CURRICULUM_MODULES,mastered_this_week}}
// The ledger carries one kind per row, so the funded study wallet and the arcade play wallet are
// two sums over the same table. `coins` stays the display total for older clients.
// A legacy redemption could leave the study wallet negative; the migration above froze that hole
// so later earnings stay study coins. Players registered after the split simply have no hole.
function legacyDeficit(pid){return one('SELECT legacy_deficit FROM players WHERE id=?',pid)?.legacy_deficit??0}
function account(pid){const xp=one('SELECT COALESCE(SUM(xp),0) x FROM activity WHERE player_id=?',pid).x;
const studyEarned=one("SELECT COALESCE(SUM(coins),0) coins FROM ledger WHERE player_id=? AND kind IN ('earn','mystery','birthday_gift')",pid).coins;
const redeemed=one("SELECT COALESCE(SUM(coins),0) coins FROM ledger WHERE player_id=? AND kind='redeem'",pid).coins;
let studyCoins=studyEarned+redeemed;
let arcadeCoins=one("SELECT COALESCE(SUM(coins),0) coins FROM ledger WHERE player_id=? AND kind='casino'",pid).coins;
const deficit=legacyDeficit(pid);if(deficit>0){studyCoins=Math.max(0,studyCoins+deficit);arcadeCoins-=deficit}
const balance=studyCoins+arcadeCoins;const funded=one('SELECT COALESCE(SUM(amount_cents),0) cents FROM weekly_funds WHERE player_id=?',pid).cents;const bonusIssued=one("SELECT COALESCE(SUM(amount_cents),0) cents FROM ledger WHERE player_id=? AND kind='mystery'",pid).cents;
const milestoneSpent=one("SELECT COALESCE(SUM(amount_cents),0) cents FROM ledger WHERE player_id=? AND kind='milestone'",pid).cents;
const accepted=all('SELECT course_id FROM official WHERE player_id=?',pid).map(r=>r.course_id);const credits=accepted.reduce((s,id)=>s+(courseMap.get(id)?.credits||0),0);
const level=Math.floor(xp/XP_PER_LEVEL)+1,xpIntoLevel=xp%XP_PER_LEVEL,rank=rankForLevel(level),next=nextRankFor(level);
return {xp,coins:balance,studyCoins,arcadeCoins,level,xpIntoLevel,xpForNext:XP_PER_LEVEL,rank,nextRank:next?.title??null,nextRankLevel:next?.level??null,fundedCents:funded,regularFunded:funding(pid,weekId()),milestoneReserveCents:Math.round(funded*FUND_MILESTONE_SHARE)-milestoneSpent,mysteryReserveCents:Math.round(funded*FUND_MYSTERY_SHARE)-bonusIssued,verified:accepted,credits};}
// One daily objective, chosen deterministically from the player id and the America/New_York day
// so every client and every reload agree. Progress reads existing rows; the claim is one
// activity row whose UNIQUE(player_id,kind,ref) is the idempotency guard.
const DAILY_QUESTS=[
{id:'sprint',label:'Finish a 15-minute sprint',target:1},
{id:'practice',label:'Practice two modules',target:2},
{id:'quiz',label:'Score 3/3 on any quiz',target:1},
{id:'ask',label:'Ask Ellie one question',target:1},
{id:'spin',label:'Spin the machine twice',target:2}];
const DAILY_XP=20;
// The player id picks a starting point; the day rotates it, so consecutive local days never repeat
// and every reload of the same day agrees.
function dailyQuestFor(pid,day=localDate()){const seed=crypto.createHash('sha256').update(pid).digest().readUInt32BE(0);const offset=Math.floor(new Date(day+'T12:00:00Z').getTime()/86400000);return DAILY_QUESTS[(seed+offset)%DAILY_QUESTS.length]}
function dailyQuestProgress(pid,day,id){
if(id==='sprint')return one("SELECT COUNT(*) n FROM activity WHERE player_id=? AND kind='focus' AND ref LIKE ?",pid,`${day}#%:sprint%`).n;
if(id==='practice')return all("SELECT ref,created FROM activity WHERE player_id=? AND kind='module'",pid).filter(row=>!row.ref.includes('#review:')&&localDate(new Date(row.created))===day).length;
if(id==='quiz'){const user=one('SELECT user_id FROM players WHERE id=?',pid);if(!user)return 0;return all('SELECT created,scored,score FROM study_quizzes WHERE user_id=? AND claimed=1',user.user_id).filter(row=>row.score===3&&(row.scored??localDate(new Date(row.created)))===day).length}
if(id==='ask'){const user=one('SELECT user_id FROM players WHERE id=?',pid);return user?(one('SELECT count FROM study_questions WHERE player_id=? AND day=?',user.user_id,day)?.count||0):0}
if(id==='spin')return all("SELECT created FROM activity WHERE player_id=? AND kind='casino' AND ref LIKE 'spin:%'",pid).filter(row=>localDate(new Date(row.created))===day).length;
return 0}
function dailyQuestView(pid,day=localDate()){const quest=dailyQuestFor(pid,day);const claimed=!!one("SELECT 1 FROM activity WHERE player_id=? AND kind='daily' AND ref=?",pid,`daily:${day}:${quest.id}`);const progress=Math.min(quest.target,dailyQuestProgress(pid,day,quest.id));return {id:quest.id,label:quest.label,progress,target:quest.target,claimed,day,eventBonus:activeEvent()?.quest_bonus||0}}
// Ellie's Slots: a single server-owned 5x3 video slot. Study grants tickets (one free spin
// each); arcade coins buy paid spins. Ticket spins pay from a weekly allowance so the study
// economy cannot inflate the arcade economy; coin spins pay from the stake, uncapped. Clients
// only render; the server owns every outcome.
const CASINO_TEST=process.env.DQ_CASINO_TEST==='1';
const CASINO_TEST_STOPS=CASINO_TEST&&typeof process.env.DQ_CASINO_TEST_STOPS==='string'?process.env.DQ_CASINO_TEST_STOPS.split(';').map(seq=>seq.split(',').map(Number)):[];
let casinoTestStopsCursor=0;
// The weekly allowance is sized to the expected payout of a week of study tickets (about 235
// tickets at the ticket spin's ~17-coin expected value), so a normal week's tickets all pay.
// It is still the ceiling on arcade coins earned in a week, which keeps the ticket bundle from
// being a money loop. A ticket is worth about 17 arcade coins at the machine, so the five-ticket
// bundle is priced at 20 coins per ticket (100 coins) — the same ~85% return as a coin spin.
const CASINO_START=10,CASINO_WEEKLY_BONUS=4000,CASINO_BUY_SPINS_COST=100,CASINO_BUY_SPINS=5;
// The Vault-surge power ('spin-cap') multiplies the weekly arcade allowance by this.
const CASINO_VAULT_SURGE_MULT=2;
// Arcade Evolution retention pulses (audit DIP-353): all pay arcade coins — the
// sink-only currency — sized so weekly issuance stays a nudge against the sinks
// (ticket bundles, cosmetics, boss strikes). Tickets remain study-earned only.
const CASINO_VISIT_GIFT_COINS=15,CASINO_VISIT_WELCOME_COINS=50;
const CASINO_CACHE_RATE=1,CASINO_CACHE_CAP=12,CASINO_CACHE_MS=3600e3;
// Vault Jackpot (DIP-357): half of each week's unspent arcade allowance rolls into a
// per-player pool at the week boundary; any 5-of-a-kind pays it. The pool is
// house-funded arcade coins, deliberately outside week_coins so ticket-vault
// accounting never sees it. The cap bounds worst-case EV (~4 coins/spin at cap,
// modeled in scripts/economy-model.mjs); the seed keeps the meter alive after a hit.
const CASINO_JACKPOT_SEED=50,CASINO_JACKPOT_CAP=10000,CASINO_JACKPOT_ROLLOVER=0.5;
// Bonus chest (DIP-358): the audit rejected the 3+ star scatter (0.151% — invisible)
// and a dedicated symbol (it would perturb the proven paytable). Any line win of
// 4+ kinds opens a chest; the server decides all three prizes up front.
const CASINO_BONUS_MIN_COUNT=4;
const CASINO_BONUS_TABLE=[
  {kind:'coins',coins:40,weight:30},
  {kind:'tickets',spins:5,weight:25},
  {kind:'respins',count:1,weight:20},
  {kind:'scholar',coins:60,weight:25},
];
// Scholar's Bonus (DIP-359): a chest prize that is really one review-set question.
// Correct pays the base prize doubled; wrong still pays the base. It shares the
// REVIEW_DAILY_CAP budget with battles so it cannot be farmed into free reps.
const CASINO_SCHOLAR_MULT=2;

// ── World machines + arcade level (Arcade Evolution M3) ─────────────────────
// Machines unlock through study: a world-steps machine opens once the player has
// moved that world's trail. trailSteps is derived from the activity ledger, so a
// client can never claim an unlock it did not earn.
function machineUnlocked(pid,m,steps){
  if(!m.unlock)return true;
  if(m.unlock.type==='world-steps')return (steps?.[m.unlock.world]||0)>=m.unlock.steps;
  return false;
}
function machineUnlockHint(m){
  if(m.unlock?.type==='world-steps'){
    const w=WORLDS[m.unlock.world];
    return `Study in ${w?.name||'that world'} to move its trail ${m.unlock.steps} tile${m.unlock.steps===1?'':'s'}`;
  }
  return '';
}
// Arcade XP: participation, not outcome — a losing spin still levels, matching the
// casino convention and honest here because tickets are already paid by study.
const ARCADE_XP_SPIN=2,ARCADE_XP_CHEST=20,ARCADE_XP_SCHOLAR=10,ARCADE_XP_JACKPOT=100,ARCADE_XP_OFFER=15;
const ARCADE_LEVEL_XP=200;
// Flat per-level gift: a level-scaled gift would grow quadratically against linear
// XP and eventually out-earn the coin-mode house edge (see economy-model.mjs).
const ARCADE_LEVEL_GIFT_COINS=25;
function arcadeLevelOf(xp){return 1+Math.floor(xp/ARCADE_LEVEL_XP)}
function arcadeLevelGift(){return ARCADE_LEVEL_GIFT_COINS}
// Awards XP inside the caller's tx and pays each crossed level's coin milestone
// exactly once (the casino.level column only ever moves up).
function arcadeXpAdd(pid,amount){
  if(!amount||amount<=0)return {xp:0,level:1,levelUps:[],gift:0};
  run('UPDATE casino SET xp=xp+? WHERE player_id=?',amount,pid);
  const row=casinoRow(pid),xp=row?.xp|0,newLevel=arcadeLevelOf(xp),oldLevel=Math.max(1,row?.level|0);
  if(newLevel<=oldLevel)return {xp,level:oldLevel,levelUps:[],gift:0};
  let gift=0;for(let l=oldLevel+1;l<=newLevel;l++)gift+=arcadeLevelGift(l);
  if(gift>0)ledger(pid,'casino',gift,0,'Arcade level '+newLevel+' milestone +'+gift+' arcade coins');
  run('UPDATE casino SET level=? WHERE player_id=?',newLevel,pid);
  return {xp,level:newLevel,levelUps:Array.from({length:newLevel-oldLevel},(_,i)=>oldLevel+1+i),gift};
}
function arcadeLevelView(row){
  const xp=row?row.xp|0:0,level=row?Math.max(1,row.level|0):1,into=xp%ARCADE_LEVEL_XP;
  return {level,xp,xpForLevel:ARCADE_LEVEL_XP,intoLevel:into,needed:ARCADE_LEVEL_XP-into};
}
// The weekly arcade allowance doubles while the Master's Vault-surge power is active,
// and an active Vault Rush event multiplies it again — the two stack explicitly.
function weeklyAllowance(pid){return Math.floor(CASINO_WEEKLY_BONUS*(powerActive(pid,'spin-cap')?CASINO_VAULT_SURGE_MULT:1)*(activeEvent()?.vault_mult||1))}
// The week's vault cap is a high-water mark: a Vault Rush event or Vault-surge
// power that ends mid-week must not shrink the room below what the player
// already spun against — the cap only grows within a week, and casinoRollWeek
// resets it at Monday rollover.
function casinoWeekCap(pid,row,w){
  const live=weeklyAllowance(pid);
  return row&&row.week===w?Math.max(live,row.week_cap|0):live;
}
function casinoRow(pid){return one('SELECT * FROM casino WHERE player_id=?',pid)}
function casinoEnsureRow(pid){let row=casinoRow(pid);if(!row){run('INSERT INTO casino(player_id,spins,synced_at,week,week_coins,week_cap) VALUES(?,?,?,?,?,?)',pid,CASINO_START,now(),weekId(),0,weeklyAllowance(pid));row=casinoRow(pid)}return row}
// The stored jackpot column reads 0 both for "never seeded" and "just paid out";
// the seed floor is applied at read/payout time so the meter never shows empty.
function jackpotPool(row){return Math.max(CASINO_JACKPOT_SEED,row?.jackpot|0)}
// Jackpot Week (M5): an event floor lifts what the meter shows and what a 5-kind
// pays, capped at the same pool cap. It is a floor on the prize, not a multiplier —
// it cannot stack with itself or inflate the stored rollover pool.
function jackpotPoolEffective(row){
  const floor=activeEvent()?.jackpot_floor|0;
  return floor>0?Math.min(CASINO_JACKPOT_CAP,Math.max(jackpotPool(row),floor)):jackpotPool(row);
}
// Week rollover, run inside tx on the first casino write of a new week: half of
// the allowance the vault left unspent joins the pool (capped). Lazy by design —
// a player who never opens the arcade banks nothing and loses nothing.
function casinoRollWeek(pid,row,w){
  if(!row||row.week===w)return;
  const cap=weeklyAllowance(pid);
  // A row with no week marker is a fresh/legacy row, not an ended week: start the
  // current week without minting a historical rollover.
  if(!row.week){run('UPDATE casino SET week=?,week_coins=0,week_cap=? WHERE player_id=?',w,cap,pid);row.week=w;row.week_coins=0;row.week_cap=cap;return}
  const endedCap=row.week_cap>0?row.week_cap:cap;
  const unspent=Math.max(0,endedCap-(row.week_coins|0));
  const pool=Math.min(CASINO_JACKPOT_CAP,jackpotPool(row)+Math.floor(unspent*CASINO_JACKPOT_ROLLOVER));
  run('UPDATE casino SET week=?,week_coins=0,jackpot=?,week_cap=? WHERE player_id=?',w,pool,cap,pid);
  row.week=w;row.week_coins=0;row.jackpot=pool;row.week_cap=cap;
}
// ── Bonus chest + Scholar's question (DIP-358/359) ──────────────────────────
// The chest's three prizes are decided when the spin settles; the pick is
// cosmetic. casinoView exposes only counts and post-pick state — never the
// hidden prizes — so a reload cannot leak them either.
function casinoBonusParse(row){if(!row?.bonus)return null;try{return JSON.parse(row.bonus)}catch{return null}}
function casinoBonusView(row){
  const b=casinoBonusParse(row);if(!b)return null;
  if((b.picked??-1)<0)return {pending:true,picked:false,options:(b.options||[]).length};
  const view={pending:false,picked:true,prize:b.prize||null};
  if(b.scholar&&!b.scholar.answered)view.scholar={question:b.scholar.question,options:b.scholar.options,module:b.scholar.module,course:b.scholar.course};
  return view;
}
function scholarToday(pid){const day=localDate();return one("SELECT COUNT(*) n FROM activity WHERE player_id=? AND kind='scholar' AND ref LIKE ?",pid,`scholar:${day}:%`).n}
function scholarEligible(pid){
  return battlesToday(pid)+scholarToday(pid)<REVIEW_DAILY_CAP
    &&!!one('SELECT 1 FROM review_sets WHERE player_id=? LIMIT 1',pid);
}
// One question from the player's review-set pool, preferring modules already due
// in the spaced queue — the same ordering battleCandidates uses.
function scholarDraw(pid){
  const sets=battleCandidates(pid);
  const due=sets.filter(s=>s.due),pool=due.length?due:sets;
  if(!pool.length)return null;
  const set=pool[crypto.randomInt(pool.length)];
  const questions=JSON.parse(set.questions).questions||[];
  if(!questions.length)return null;
  return {setId:set.id,courseId:set.course_id,index:set.module_index,qIndex:crypto.randomInt(questions.length),version:battleVersion(set.questions)};
}
// Three distinct prizes, weighted without replacement; the Scholar's chest only
// appears while the shared daily review budget and the question pool allow it.
function casinoBonusOptions(pid){
  const bag=CASINO_BONUS_TABLE.filter(e=>e.kind!=='scholar'||scholarEligible(pid));
  const options=[];
  while(options.length<3&&bag.length){
    const total=bag.reduce((s,e)=>s+e.weight,0);
    let roll=crypto.randomInt(total),idx=0;
    for(;idx<bag.length;idx++){roll-=bag[idx].weight;if(roll<0)break}
    options.push(bag.splice(idx,1)[0]);
  }
  return options;
}
function casinoBonusPick(p,b){
  return tx(()=>{
    const row=casinoRow(p.id),bonus=casinoBonusParse(row);
    if(!bonus||(bonus.picked??-1)>=0)throw err(409,'No bonus chest waiting');
    const choice=Number(b?.choice);
    if(!Number.isInteger(choice)||choice<0||choice>=(bonus.options||[]).length)throw err(400,'Pick one of the three chests');
    const prize=bonus.options[choice];
    if(prize.kind==='scholar'){
      if(!scholarEligible(p.id))throw err(409,'The Scholar\'s chest is empty today — the review budget is spent');
      const draw=scholarDraw(p.id);
      if(!draw)throw err(409,'No review sets yet — the Scholar\'s chest stays shut');
      const set=one('SELECT * FROM review_sets WHERE id=? AND player_id=?',draw.setId,p.id);
      const q=(JSON.parse(set.questions).questions||[])[draw.qIndex];
      const course=courseMap.get(draw.courseId),module=course?.modules[draw.index];
      bonus.scholar={setId:draw.setId,qIndex:draw.qIndex,version:draw.version,question:q.question,options:q.options,module:module?.name||'',course:course?.name||courseTitle(draw.courseId),answered:false,correct:false};
    }
    bonus.picked=choice;
    bonus.prize=prize.kind==='scholar'?{kind:'scholar',coins:prize.coins}:{kind:prize.kind,...(prize.coins?{coins:prize.coins}:{}),...(prize.spins?{spins:prize.spins}:{}),...(prize.count?{count:prize.count}:{})};
    if(prize.kind==='coins')ledger(p.id,'casino',prize.coins,0,'Bonus chest: coins +'+prize.coins);
    if(prize.kind==='tickets')run('UPDATE casino SET spins=spins+? WHERE player_id=?',prize.spins,p.id);
    if(prize.kind==='respins')run('UPDATE casino SET free_respins=free_respins+? WHERE player_id=?',prize.count,p.id);
    run('UPDATE casino SET bonus=?,synced_at=? WHERE player_id=?',JSON.stringify(bonus),now(),p.id);
    const xpResult=arcadeXpAdd(p.id,ARCADE_XP_CHEST);
    const out={prize:bonus.prize,casino:casinoView(p.id)};
    if(bonus.scholar)out.scholar={question:bonus.scholar.question,options:bonus.scholar.options,module:bonus.scholar.module,course:bonus.scholar.course};
    if(xpResult.levelUps.length)out.levelUp={level:xpResult.level,gift:xpResult.gift,levels:xpResult.levelUps};
    return out;
  });
}
function casinoBonusAnswer(p,b){
  return tx(()=>{
    const row=casinoRow(p.id),bonus=casinoBonusParse(row),scholar=bonus?.scholar;
    if(!bonus||!scholar||scholar.answered)throw err(409,'No Scholar\'s question waiting');
    const day=localDate();
    // Every non-input outcome settles the question so a stale or over-budget card can
    // never stay on screen: void pays nothing, a spent review budget pays the base.
    const settle=(fields,out)=>{
      Object.assign(scholar,{answered:true,correct:false,paid:0},fields);
      run('UPDATE casino SET bonus=?,synced_at=? WHERE player_id=?',JSON.stringify(bonus),now(),p.id);
      return {...out,prize:bonus.prize,casino:casinoView(p.id)};
    };
    const set=one('SELECT * FROM review_sets WHERE id=? AND player_id=?',scholar.setId,p.id);
    if(!set||scholar.version!==battleVersion(set.questions))return settle({void:true},{voided:true,correct:false,paid:0});
    const questions=JSON.parse(set.questions).questions||[];
    const q=questions[scholar.qIndex];
    if(!q)return settle({void:true},{voided:true,correct:false,paid:0});
    const chosen=Number(b?.choice);
    if(!Number.isInteger(chosen)||chosen<0||chosen>=(q.options||[]).length)throw err(400,'Pick an answer');
    const prize=bonus.prize||{kind:'scholar',coins:0};
    if(battlesToday(p.id)+scholarToday(p.id)>=REVIEW_DAILY_CAP){
      const paid=prize.coins||0;
      if(paid>0)ledger(p.id,'casino',paid,0,'Scholar\'s Bonus: daily review limit reached — base +'+paid+' arcade coins');
      return settle({capped:true,paid},{correct:false,capped:true,paid});
    }
    const correct=chosen===q.correctIndex;
    const paid=correct?prize.coins*CASINO_SCHOLAR_MULT:prize.coins;
    if(paid>0)ledger(p.id,'casino',paid,0,'Scholar\'s Bonus: '+(correct?'correct — ':'')+'+'+paid+' arcade coins');
    activity(p.id,'scholar',`scholar:${day}:${uid()}`,0,0,weekId());
    // Same spaced-review refresh a battle writes, so the question counts as review.
    if(one("SELECT 1 FROM activity WHERE player_id=? AND kind='module' AND ref=?",p.id,`${set.course_id}::${set.module_index}`))
      run('INSERT OR IGNORE INTO activity(id,player_id,kind,ref,xp,coins,week,created) VALUES(?,?,?,?,0,0,?,?)',uid(),p.id,'module',`${set.course_id}::${set.module_index}#review:${day}:scholar`,weekId(),now());
    const xpResult=arcadeXpAdd(p.id,ARCADE_XP_SCHOLAR);
    const out=settle({correct,paid},{correct,paid});
    if(xpResult.levelUps.length)out.levelUp={level:xpResult.level,gift:xpResult.gift,levels:xpResult.levelUps};
    return out;
  });
}
// Game Master funding path for the pot (mirrors bossFund): seeds the caller's own
// player pool so the meter never looks dead during testing or a quiet stretch.
function casinoJackpotSeed(p,b){
  return tx(()=>{
    const row=casinoEnsureRow(p.id);
    const amount=Math.floor(Number(b?.coins));
    if(!Number.isInteger(amount)||amount<1||amount>CASINO_JACKPOT_CAP)throw err(400,'Seed must be 1–'+CASINO_JACKPOT_CAP+' coins');
    const pool=Math.min(CASINO_JACKPOT_CAP,jackpotPool(row)+amount);
    run('UPDATE casino SET jackpot=?,synced_at=? WHERE player_id=?',pool,now(),p.id);
    return {pool,casino:casinoView(p.id)};
  });
}
function casinoView(pid,wallet=account(pid)){
  const row=casinoRow(pid),w=weekId();
  const weekCoins=row&&row.week===w?row.week_coins:0;
  let lastRound=null;try{lastRound=row?.last_round?JSON.parse(row.last_round):null}catch{lastRound=null}
  const cap=casinoWeekCap(pid,row,w),day=localDate();
  // World machines: the stored selection wins; unknown ids fall back to the
  // classic machine rather than locking the player out of their own wallet.
  const sel=machineById(row?.machine)||machineById(DEFAULT_MACHINE_ID);
  // Untagged legacy rounds belong to the classic machine; hide a round that does
  // not match the active selection so it never renders under the wrong glyphs.
  if(lastRound&&(lastRound.machine||DEFAULT_MACHINE_ID)!==sel.id)lastRound=null;
  const steps=trailSteps(pid);
  const event=activeEvent();
  const machines=MACHINES.map(m=>({...machinePublic(m,!machineUnlocked(pid,m,steps),machineUnlockHint(m)),featured:event?.spotlight_machine===m.id}));
  return {spins:row?Math.max(0,row.spins|0):CASINO_START,weekCoins,week:w,room:Math.max(0,cap-weekCoins),roomCap:cap,paytable:sel.paytable,betOptions:sel.betOptions||HR_BET_OPTIONS,maxLines:sel.lines||HR_LINES,betPerLine:1,lines:sel.lines||HR_LINES,lastRound,boss:bossView(pid,w),gift:casinoGiftState(row,day),cache:casinoCachePending(row),offers:casinoOffers(pid,day),jackpot:{pool:jackpotPoolEffective(row),cap:CASINO_JACKPOT_CAP,seed:CASINO_JACKPOT_SEED},freeRespins:row?Math.max(0,row.free_respins|0):0,bonus:casinoBonusView(row),machine:sel.id,machines,level:arcadeLevelView(row),event:eventRowView(event),wallet:{studyCoins:wallet.studyCoins,arcadeCoins:wallet.arcadeCoins,coins:wallet.coins}};
}
// The picker posts here; spins may also carry `machine` to switch-and-spin. A
// locked or unknown machine is refused with 409/400 and spends nothing.
function casinoSelectMachine(p,b){
  const id=String(b?.machine||''),m=machineById(id);
  if(!m)throw err(400,'Unknown machine');
  return tx(()=>{
    casinoEnsureRow(p.id);
    if(!machineUnlocked(p.id,m,trailSteps(p.id)))throw err(409,'That machine is still locked — '+machineUnlockHint(m));
    run('UPDATE casino SET machine=?,synced_at=? WHERE player_id=?',id,now(),p.id);
    return {machine:id,casino:casinoView(p.id)};
  });
}
function casinoSpin(p,b){
return tx(()=>{
let row=casinoRow(p.id);
const w=weekId();
if(!row){run('INSERT INTO casino(player_id,spins,synced_at,week,week_coins,week_cap) VALUES(?,?,?,?,?,?)',p.id,CASINO_START,now(),w,0,weeklyAllowance(p.id));row=casinoRow(p.id)}
casinoRollWeek(p.id,row,w);
const weekCoins=row.week_coins|0;
const wallet=account(p.id);
// A free respin from the bonus chest replays the spin without a cost: coin bets
// are not debited, ticket spins do not consume a spin. Ticket-mode payouts still
// draw from the weekly vault room; coin-mode wins stay uncapped as usual.
const comped=(row.free_respins|0)>0;
const mode=b?.mode==='coins'?'coins':'ticket';
// World machines: an explicit `machine` in the body switches-and-spins; otherwise
// the stored selection plays. Locked machines are refused before anything spends.
const requested=typeof b?.machine==='string'&&b.machine?b.machine:(row.machine||DEFAULT_MACHINE_ID);
const sel=machineById(requested);
if(!sel)throw err(400,'Unknown machine');
if(!machineUnlocked(p.id,sel,trailSteps(p.id)))throw err(409,'That machine is still locked — '+machineUnlockHint(sel));
const tickets=Math.max(0,row.spins|0);
const cap=casinoWeekCap(p.id,row,w);
let betPerLine=1,lines=sel.lines||HR_LINES,totalBet=0;
if(mode==='ticket'){
  if(tickets<1&&!comped)throw err(409,'No tickets — finish study blocks to earn more, or bet arcade coins');
  if(cap-weekCoins<=0)throw err(409,'The weekly arcade vault is empty — it refills Monday. Your tickets stay saved.');
}else{
  betPerLine=Number(b?.betPerLine??1);
  if(!(sel.betOptions||HR_BET_OPTIONS).includes(betPerLine))throw err(400,'Bet per line must be '+(sel.betOptions||HR_BET_OPTIONS).join(', '));
  lines=Number(b?.lines??sel.lines??HR_LINES);
  if(!Number.isInteger(lines)||lines<1||lines>(sel.lines||HR_LINES))throw err(400,`Lines must be between 1 and ${sel.lines||HR_LINES}`);
  totalBet=betPerLine*lines;
  if(!comped&&wallet.arcadeCoins<totalBet)throw err(409,'Not enough arcade coins for that bet');
}
const serverSeed=crypto.randomBytes(16).toString('hex');
const serverSeedHash=crypto.createHash('sha256').update(serverSeed).digest('hex');
const clientSeed=typeof b?.clientSeed==='string'&&/^[0-9a-f]{8,64}$/i.test(b.clientSeed)?b.clientSeed:crypto.randomBytes(8).toString('hex');
const nonce=crypto.randomInt(1,1e9);
const bodyStops=CASINO_TEST&&Array.isArray(b?.testStops)&&b.testStops.length===5&&b.testStops.every(n=>Number.isInteger(n)&&n>=0&&n<(sel.stripLength||HR_STRIP_LENGTH))?b.testStops:undefined;
const envStops=CASINO_TEST&&!bodyStops&&CASINO_TEST_STOPS.length?CASINO_TEST_STOPS[Math.min(casinoTestStopsCursor++,CASINO_TEST_STOPS.length-1)]:undefined;
const testStops=bodyStops||(CASINO_TEST&&Array.isArray(envStops)&&envStops.length===5&&envStops.every(n=>Number.isInteger(n)&&n>=0&&n<(sel.stripLength||HR_STRIP_LENGTH))?envStops:undefined);
const round=spinRound({serverSeed,clientSeed,nonce,betPerLine,lines,stops:testStops,machine:sel});
if(CASINO_TEST&&b?.forceScatters===true){round.reels[0]=['star','star','star'];round.scatters=3}
const scatters=round.scatters;
const ticketsWon=scatters>=3?10:0;
const eventMult=activeEvent()?.casino_mult||1;
let payout=Math.floor(round.payout*eventMult);
const room=Math.max(0,cap-weekCoins);
let weekAfter=weekCoins;
if(mode==='ticket'){
  payout=Math.min(payout,room);
  weekAfter=weekCoins+payout;
}
// Vault Jackpot: any 5-of-a-kind on a line empties the pool into the arcade
// wallet. It pays on both spin modes and never touches week_coins — the pool
// is the rollover fund, not the weekly vault.
const jackpotHit=round.wins.some(win=>win.count===5);
const jackpotPaid=jackpotHit?jackpotPoolEffective(row):0;
if(jackpotHit)run('UPDATE casino SET jackpot=? WHERE player_id=?',CASINO_JACKPOT_SEED,p.id);
// Bonus chest: any 4+-of-a-kind opens one pick-1-of-3 round. Only one chest can
// wait at a time; a pending pick does not block spins, just new chests.
const pendingParsed=casinoBonusParse(row);
const bonusPending=!!pendingParsed&&((pendingParsed.picked??-1)<0||(pendingParsed.scholar&&!pendingParsed.scholar.answered));
const bonusOpened=!bonusPending&&round.wins.some(win=>win.count>=CASINO_BONUS_MIN_COUNT);
const bonus=bonusOpened?{at:now(),options:casinoBonusOptions(p.id),picked:-1,prize:null,scholar:null}:null;
const bonusJson=bonus?JSON.stringify(bonus):(row.bonus||'');
if(totalBet>0&&!comped)ledger(p.id,'casino',-totalBet,0,`${sel.name}: ${lines} line${lines===1?'':'s'} at ${betPerLine} — bet`);
if(payout>0)ledger(p.id,'casino',payout,0,`${sel.name}: ${round.wins.length?round.wins.length+' winning line'+(round.wins.length===1?'':'s'):'scatter'}${mode==='ticket'?' (ticket)':''} +${payout} coins`);
if(jackpotPaid>0)ledger(p.id,'casino',jackpotPaid,0,'Vault Jackpot! +'+jackpotPaid+' arcade coins');
activity(p.id,'casino',`spin:${w}:${serverSeedHash.slice(0,10)}`,0,0,w);
const spinsLeft=tickets+ticketsWon-(mode==='ticket'&&!comped?1:0);
const respinsLeft=Math.max(0,(row.free_respins|0)-(comped?1:0));
const last={reels:round.reels,wins:round.wins,payout,scatters,mode,betPerLine,lines,ticketsWon,jackpot:jackpotPaid,bonus:!!bonus,machine:sel.id,serverSeedHash,nonce,at:now()};
// Arcade XP: every spin pays participation XP; a jackpot adds the big bonus, and a
// Machine Spotlight event adds its bonus only on the featured machine.
const event=activeEvent();
const spotlightXp=event&&event.spotlight_machine===sel.id?event.spotlight_xp|0:0;
const xpResult=arcadeXpAdd(p.id,ARCADE_XP_SPIN+(jackpotPaid>0?ARCADE_XP_JACKPOT:0)+spotlightXp);
run('UPDATE casino SET spins=?,synced_at=?,week=?,week_coins=?,week_cap=?,last_round=?,bonus=?,free_respins=?,machine=? WHERE player_id=?',spinsLeft,now(),w,weekAfter,cap,JSON.stringify(last),bonusJson,respinsLeft,sel.id,p.id);
const levelUp=xpResult.levelUps.length?{level:xpResult.level,gift:xpResult.gift,levels:xpResult.levelUps}:null;
return {...round,mode,betPerLine,lines,totalBet,payout,ticketsWon,jackpotPaid,bonus:bonus?{pending:true,options:bonus.options.length}:null,machine:sel.id,tickets:spinsLeft,freeRespins:respinsLeft,levelUp,casino:casinoView(p.id)}})}
// World Boss: a weekly Game Master-funded super encounter. Strikes cost one spin like any
// machine pull; HP and bounty are fixed by the weekly fund. Everything settles in the arcade wallet.
const WORLD_BOSS_NAMES=['Mola Molar','The Finalizer','Dean Worm','Professor Plaque','The Stackmole','Registrar Rex','The Citation Kraken','Deadline Behemoth'];
// Boss tuning: HP and bounty are fixed by the weekly fund; strikes roll uniform
// damage in [DMG_LO,DMG_HI] and pay a uniform chip in [CHIP_LO,CHIP_HI] (times any
// active event casino multiplier).
const WORLD_BOSS_HP=30,WORLD_BOSS_BOUNTY=40,WORLD_BOSS_DMG_LO=3,WORLD_BOSS_DMG_HI=5,WORLD_BOSS_CHIP_LO=1,WORLD_BOSS_CHIP_HI=3;
function bossRow(pid,week){return one('SELECT * FROM world_bosses WHERE player_id=? AND week=?',pid,week)}
function bossView(pid,w=weekId()){const row=bossRow(pid,w);return row?{name:row.name,hp:row.hp,maxHp:row.max_hp,bounty:row.bounty,slain:!!row.slain,week:w}:null}
function bossFund(p,b){
return tx(()=>{
const w=weekId();
const name=String(b.name||'').trim().slice(0,40)||WORLD_BOSS_NAMES[crypto.createHash('sha256').update(w).digest().readUInt32BE(0)%WORLD_BOSS_NAMES.length];
const maxHp=WORLD_BOSS_HP,bounty=WORLD_BOSS_BOUNTY;
run('INSERT INTO world_bosses(player_id,week,name,hp,max_hp,bounty,slain,created) VALUES(?,?,?,?,?,?,0,?) ON CONFLICT(player_id,week) DO UPDATE SET name=excluded.name,hp=excluded.hp,max_hp=excluded.max_hp,bounty=excluded.bounty,slain=0,created=excluded.created',p.id,w,name,maxHp,maxHp,bounty,now());
return {boss:bossView(p.id,w)}})}
function bossStrike(p){
return tx(()=>{
const w=weekId(),boss=bossRow(p.id,w);
if(!boss)throw err(409,'No world boss this week — the Game Master funds one from the Master screen');
if(boss.slain)throw err(409,boss.name+' is already defeated this week');
let row=casinoRow(p.id);
if(!row){run('INSERT INTO casino(player_id,spins,synced_at,week,week_coins,week_cap) VALUES(?,?,?,?,?,?)',p.id,CASINO_START,now(),w,0,weeklyAllowance(p.id));row=casinoRow(p.id)}
casinoRollWeek(p.id,row,w);
let spins=row.spins;
if(spins<1)throw err(409,'No tickets — finish study blocks to earn more');
const cap=casinoWeekCap(p.id,row,w);
if(cap-(row.week===w?row.week_coins:0)<=0)throw err(409,'The weekly arcade vault is empty — the bounty waits for Monday');
spins-=1;
const damage=WORLD_BOSS_DMG_LO+crypto.randomInt(WORLD_BOSS_DMG_HI-WORLD_BOSS_DMG_LO+1);
const hp=Math.max(0,boss.hp-damage),slain=hp<=0;
let weekCoins=row.week===w?row.week_coins:0,room=Math.max(0,cap-weekCoins);
// The bounty is the advertised reward: it is paid before this strike's chip so
// incidental chip rolls can never clip it. Prior strikes' chips still count
// against the shared weekly allowance.
let bountyPaid=0;
if(slain){bountyPaid=Math.min(boss.bounty,room);weekCoins+=bountyPaid;room-=bountyPaid;run('UPDATE world_bosses SET hp=0,slain=1 WHERE player_id=? AND week=?',p.id,w);activity(p.id,'boss',`boss:${w}:${uid()}`,0,0,w)}
else run('UPDATE world_bosses SET hp=? WHERE player_id=? AND week=?',hp,p.id,w);
const chip=Math.min(room,(WORLD_BOSS_CHIP_LO+crypto.randomInt(WORLD_BOSS_CHIP_HI-WORLD_BOSS_CHIP_LO+1))*(activeEvent()?.casino_mult||1));weekCoins+=chip;
run('UPDATE casino SET spins=?,synced_at=?,week=?,week_coins=?,week_cap=? WHERE player_id=?',spins,now(),w,weekCoins,cap,p.id);
const payout=chip+bountyPaid;
if(payout>0)ledger(p.id,'casino',payout,0,'World Boss: '+(slain?'defeated '+boss.name:'struck '+boss.name)+' +'+payout+' coins');
return {damage,hp,slain,bounty:bountyPaid,coins:payout,boss:bossView(p.id,w),casino:casinoView(p.id)}})}
// Focus plots: the server clock alone decides what grows and what withers, so the
// garden can never be faked client-side. Self-reported offline focus pays XP but
// grows no plot — only a completed server session counts.
function focusPlot(pid,kind,preset,courseId){run('INSERT INTO focus_plots VALUES(?,?,?,?,?,?)',uid(),pid,kind,preset,courseId||'',now())}
function focusPlotsView(pid){
  const rows=all('SELECT kind,preset,course_id,created FROM focus_plots WHERE player_id=? ORDER BY rowid DESC LIMIT 48',pid).reverse();
  return {grown:one("SELECT COUNT(*) n FROM focus_plots WHERE player_id=? AND kind='grown'",pid).n,withered:one("SELECT COUNT(*) n FROM focus_plots WHERE player_id=? AND kind='withered'",pid).n,plots:rows.map(r=>({kind:r.kind,preset:r.preset,courseId:r.course_id,created:r.created}))};
}
// The proof portfolio traces every evidence-verified course grant back to the
// stored artifact: course_xp marks the award, official links it to the evidence
// row, and the audit carries the pre-screen verdict and flags.
function proofPortfolio(pid){
  const xpByCourse=new Map(all("SELECT ref,SUM(xp) xp FROM activity WHERE player_id=? AND kind='course' GROUP BY ref",pid).map(r=>[r.ref,r.xp]));
  const rows=all(`SELECT o.course_id,o.evidence_id,e.filename,e.sha256,e.grade,e.state,e.reviewed_at,a.verdict,a.confidence,a.flags
    FROM official o JOIN evidence e ON e.id=o.evidence_id LEFT JOIN evidence_audits a ON a.evidence_id=e.id
    WHERE o.player_id=? ORDER BY o.course_id`,pid);
  return {courses:rows.map(r=>({courseId:r.course_id,name:courseTitle(r.course_id),xp:xpByCourse.get(r.course_id)||0,evidenceId:r.evidence_id,filename:r.filename,sha256:r.sha256,grade:r.grade,state:r.state,reviewedAt:r.reviewed_at,verdict:r.verdict||null,confidence:r.confidence??null,flags:(()=>{try{return JSON.parse(r.flags||'[]')}catch{return []}})()})),totalXp:[...xpByCourse.values()].reduce((a,b)=>a+b,0)};
}
// The split wallet needs a sink: arcade coins buy ticket bundles, never study coins.
function casinoBuy(p,b){
return tx(()=>{
const item=String(b.item||'');
if(item!=='spins')throw err(400,'Buy tickets');
const price=CASINO_BUY_SPINS_COST;
let row=casinoRow(p.id);
if(!row){run('INSERT INTO casino(player_id,spins,synced_at,week,week_coins,week_cap) VALUES(?,?,?,?,?,?)',p.id,CASINO_START,now(),weekId(),0,weeklyAllowance(p.id));row=casinoRow(p.id)}
casinoRollWeek(p.id,row,weekId());
if(account(p.id).arcadeCoins<price)throw err(409,'Not enough arcade coins — win some at the machine first');
ledger(p.id,'casino',-price,0,'Ellie Slots: bought '+CASINO_BUY_SPINS+' tickets');
run('UPDATE casino SET spins=spins+?,synced_at=? WHERE player_id=?',CASINO_BUY_SPINS,now(),p.id);
return {item:'spins',cost:price,spins:CASINO_BUY_SPINS,casino:casinoView(p.id)}})}
// Study loads the machine: focus, practice, vault weeks and accepted courses grant tickets.
function casinoGrantSpins(pid,n){
let row=casinoRow(pid);
if(!row){run('INSERT INTO casino(player_id,spins,synced_at,week,week_coins,week_cap) VALUES(?,?,?,?,?,?)',pid,CASINO_START+n,now(),weekId(),0,weeklyAllowance(pid));return n}
run('UPDATE casino SET spins=spins+?,synced_at=? WHERE player_id=?',n,now(),pid);return n}
// ── Arcade Evolution: visit gift, coin cache, study offers ─────────────────
// The House Gift is a once-per-New-York-day arcade-coin reward for opening the
// machine; the first-ever visit pays the welcome amount instead. Both are claimed
// by POST /api/casino/visit, which also settles the Coin Cache accrual.
function casinoGiftState(row,day=localDate()){
  const first=!row?.welcomed&&!row?.last_round&&!(row?.week_coins>0);
  return {available:!row||row.visit_day!==day,amount:first?CASINO_VISIT_WELCOME_COINS:CASINO_VISIT_GIFT_COINS,first};
}
// The Coin Cache accrues CASINO_CACHE_RATE coins per CASINO_CACHE_MS up to
// CASINO_CACHE_CAP unclaimed. Reads are pure: casinoView shows banked+accrued;
// only casinoVisit writes the ledger credit and resets the anchor.
function casinoCachePending(row){
  const banked=Math.min(CASINO_CACHE_CAP,Math.max(0,row?.cache_bank|0));
  const anchor=Date.parse(row?.cache_anchor||'')||0;
  const nowMs=Date.now();
  const elapsed=anchor?Math.max(0,nowMs-anchor):0;
  const ticks=anchor?Math.floor(elapsed/CASINO_CACHE_MS):0;
  // Coin Cache Surge (M5): each hourly tick pays rate × the multiplier of the
  // event window covering the tick instant, so accrual never outruns ends_at and
  // a boost cannot reach back before the event started. Events never overlap.
  let paid=ticks;
  if(ticks>0){
    const windows=all('SELECT starts_at,ends_at,cache_mult FROM game_events WHERE ends_at>starts_at AND ends_at>? AND starts_at<?',
      new Date(anchor).toISOString(),new Date(nowMs).toISOString());
    for(const ev of windows){
      const mult=ev.cache_mult|0;
      if(mult<=1)continue;
      const s=Date.parse(ev.starts_at),e=Date.parse(ev.ends_at);
      const lo=Math.max(1,Math.ceil((s-anchor)/CASINO_CACHE_MS));
      const hi=Math.min(ticks+1,Math.ceil((e-anchor)/CASINO_CACHE_MS));
      if(hi>lo)paid+=(hi-lo)*(mult-1);
    }
  }
  const accrued=Math.min(CASINO_CACHE_CAP-banked,paid*CASINO_CACHE_RATE);
  const coins=banked+accrued;
  const into=elapsed%CASINO_CACHE_MS;
  const rate=CASINO_CACHE_RATE*(activeEvent()?.cache_mult||1);
  return {coins,cap:CASINO_CACHE_CAP,rate,nextInMs:coins>=CASINO_CACHE_CAP?null:CASINO_CACHE_MS-into};
}
function casinoVisit(p){
return tx(()=>{
  const row=casinoEnsureRow(p.id),day=localDate();
  casinoRollWeek(p.id,row,weekId());
  const gift=casinoGiftState(row,day);
  const cache=casinoCachePending(row);
  const giftCoins=gift.available?gift.amount:0;
  if(cache.coins>0)ledger(p.id,'casino',cache.coins,0,'Coin Cache +'+cache.coins+' arcade coins');
  if(giftCoins>0)ledger(p.id,'casino',giftCoins,0,(gift.first?'Welcome to the arcade':'Daily house gift')+' +'+giftCoins+' arcade coins');
  // Keep the fractional hour: advance the anchor by the whole hours this visit settled.
  const anchorMs=Date.parse(row.cache_anchor||'')||0;
  const settledMs=anchorMs?Math.floor(Math.max(0,Date.now()-anchorMs)/CASINO_CACHE_MS)*CASINO_CACHE_MS:0;
  const cacheAnchor=anchorMs?new Date(anchorMs+settledMs).toISOString():now();
  run('UPDATE casino SET visit_day=?,welcomed=1,cache_anchor=?,cache_bank=0,synced_at=?,week_cap=? WHERE player_id=?',day,cacheAnchor,now(),casinoWeekCap(p.id,row,weekId()),p.id);
  return {gift:giftCoins,cacheCoins:cache.coins,coins:giftCoins+cache.coins,casino:casinoView(p.id)};
})}
// Study Offers: up to two deterministic per-day deals that pay arcade coins (and at
// most one ticket grant, only for a focus offer) for study actions the player can
// still do today. Generation mirrors dailyQuestFor: player id + New York day seed,
// so every client agrees. Progress is derived from existing activity rows; the
// claim is one activity row whose UNIQUE(player_id,kind,ref) is the guard.
const CASINO_OFFER_DEFS={
  focus:{label:'Complete a focus session',detail:'Any focus preset today',reward:{tickets:2}},
  daily:{label:"Claim today's daily quest",detail:'The daily quest on the Quest Board',reward:{coins:40}},
  battle:{label:'Finish a review battle',detail:'Any review set, once today',reward:{coins:60}},
  practice:{label:'Complete a module practice',detail:'Any course module, once today',reward:{coins:30}},
  quiz:{label:'Score a study quiz',detail:'Any scored quiz today',reward:{coins:40}},
};
function studyConfigured(){return !!(process.env.STUDY_API_KEY||process.env.CLOUDFLARE_AI_API_KEY||process.env.GEMINI_API_KEY||process.env.GOOGLE_API_KEY)}
function offerProgress(pid,kind,day){
  if(kind==='focus')return one("SELECT COUNT(*) n FROM activity WHERE player_id=? AND kind='focus' AND ref LIKE ?",pid,`${day}#%`).n>=1;
  if(kind==='daily')return !!one("SELECT 1 FROM activity WHERE player_id=? AND kind='daily' AND ref LIKE ?",pid,`daily:${day}:%`);
  if(kind==='battle')return !!one("SELECT 1 FROM activity WHERE player_id=? AND kind='battle' AND ref LIKE ?",pid,`battle:${day}:%`);
  if(kind==='practice')return all("SELECT ref,created FROM activity WHERE player_id=? AND kind='module'",pid).some(row=>!row.ref.includes('#review:')&&localDate(new Date(row.created))===day);
  if(kind==='quiz'){const u=one('SELECT user_id FROM players WHERE id=?',pid);return !!u&&!!one('SELECT 1 FROM study_quizzes WHERE user_id=? AND claimed=1 AND scored=?',u.user_id,day)}
  return false;
}
function offerFeasible(pid,kind){
  if(kind==='battle')return !!one('SELECT 1 FROM review_sets WHERE player_id=? LIMIT 1',pid);
  if(kind==='quiz')return studyConfigured();
  return true;
}
function casinoOffers(pid,day=localDate()){
  const claimed=new Set(all("SELECT ref FROM activity WHERE player_id=? AND kind='offer' AND ref LIKE ?",pid,`offer:${day}:%`).map(r=>r.ref.slice(`offer:${day}:`.length)));
  let row=casinoRow(pid),picks=null;
  if(row&&row.offer_day===day){
    try{const saved=JSON.parse(row.offer_picks||'[]');if(Array.isArray(saved))picks=saved.filter(kind=>CASINO_OFFER_DEFS[kind])}catch{picks=null}
  }
  if(!picks?.length){
    const pool=Object.keys(CASINO_OFFER_DEFS).filter(kind=>claimed.has(kind)||offerProgress(pid,kind,day)||offerFeasible(pid,kind));
    const seed=crypto.createHash('sha256').update(`offers:${pid}:${day}`).digest().readUInt32BE(0);
    picks=[];
    for(let i=0;i<2&&pool.length>0;i++){
      const idx=(seed>>>(i*8))%pool.length;picks.push(pool[idx]);pool.splice(idx,1);
    }
    if(!row)row=casinoEnsureRow(pid);
    if(row)run('UPDATE casino SET offer_day=?,offer_picks=? WHERE player_id=?',day,JSON.stringify(picks),pid);
  }
  return picks.map(kind=>{
    const def=CASINO_OFFER_DEFS[kind],done=offerProgress(pid,kind,day);
    return {kind,label:def.label,detail:def.detail,reward:def.reward,progress:done?1:0,claimed:claimed.has(kind),day};
  });
}
function casinoOfferClaim(p,b){
  const day=localDate(),kind=String(b?.kind||'');
  const def=CASINO_OFFER_DEFS[kind];
  if(!def)throw err(400,'Unknown offer');
  return tx(()=>{
    const offers=casinoOffers(p.id,day);
    if(!offers.some(o=>o.kind===kind))throw err(409,'That offer is not active today');
    const ref=`offer:${day}:${kind}`;
    if(one("SELECT 1 FROM activity WHERE player_id=? AND kind='offer' AND ref=?",p.id,ref))throw err(409,'That offer is already claimed');
    if(!offerProgress(p.id,kind,day))throw err(409,'Finish the study action first — '+def.label.toLowerCase());
    activity(p.id,'offer',ref,0,0,weekId());
    if(def.reward.tickets)casinoGrantSpins(p.id,def.reward.tickets);
    if(def.reward.coins)ledger(p.id,'casino',def.reward.coins,0,'Study Offer: '+def.label+' +'+def.reward.coins+' arcade coins');
    const xpResult=arcadeXpAdd(p.id,ARCADE_XP_OFFER);
    const out={kind,reward:def.reward,casino:casinoView(p.id)};
    if(xpResult.levelUps.length)out.levelUp={level:xpResult.level,gift:xpResult.gift,levels:xpResult.levelUps};
    return out;
  });
}
// ── The study trail ─────────────────────────────────────────────────────────
// Each world carries a ten-tile trail: tile 0 is the start and tile 9 is the world crest. Every
// rewarded study action in that world's courses moves the token one tile (an accepted course
// moves it two), so the position is derived from the activity ledger and cannot drift from what
// was actually studied. Reaching a tile makes its ticket reward claimable; the crest is the
// world's album collectible.
const TRAIL_LENGTH=10;
const TRAIL_REWARDS=[null,{tickets:3},{tickets:4},{tickets:5},{tickets:6},{tickets:8},{tickets:10},{tickets:12},{tickets:15},{tickets:20,crest:true}];
function trailSteps(pid){
  const steps=new Array(WORLDS.length).fill(0);
  const add=(courseId,n=1)=>{const i=worldIndexFor(courseMap.get(courseId));if(i>=0)steps[i]+=n};
  for(const row of all("SELECT kind,ref FROM activity WHERE player_id=? AND kind IN ('focus','module','quiz','course')",pid)){
    // Casino/battle review refreshes (`#review:<day>:battle` / `:scholar`) are synthetic
    // module rows; the trail counts study actions — including spaced-review practices,
    // which carry a numeric suffix — so only those two sources walk nothing.
    if(row.kind==='module'){if(!row.ref.match(/#review:[^:]+:(?:battle|scholar)$/))add(row.ref.split('::')[0])}
    else if(row.kind==='course')add(row.ref,2);
    else if(row.kind==='quiz'){const id=row.ref.split(':')[2];if(id)add(id.split('::')[0])}
    else if(row.kind==='focus'){const parts=row.ref.split(':');if(parts.length>=3&&parts[2])add(parts[2])}
  }
  return steps;
}
function trailView(pid){
  const steps=trailSteps(pid);
  const claimed=new Set(all('SELECT world,tile FROM trail_claims WHERE player_id=?',pid).map(r=>`${r.world}:${r.tile}`));
  const worlds=WORLDS.map((w,i)=>{
    const position=Math.min(TRAIL_LENGTH-1,steps[i]);
    return {world:i,name:w.name,subtitle:w.subtitle,steps:steps[i],position,crestClaimed:claimed.has(`${i}:${TRAIL_LENGTH-1}`),
      tiles:TRAIL_REWARDS.map((reward,tile)=>({tile,tickets:reward?.tickets||0,crest:!!reward?.crest,reached:tile<=position,claimed:claimed.has(`${i}:${tile}`)}))};
  });
  return {length:TRAIL_LENGTH,worlds,crests:worlds.filter(w=>w.crestClaimed).length};
}
// The album is derived too: seven world crests from the trail and one stamp per verified course.
function albumView(pid){
  const trail=trailView(pid);
  const verified=new Set(all('SELECT course_id FROM official WHERE player_id=?',pid).map(r=>r.course_id));
  const stamps=[...courseMap.values()].map(c=>({courseId:c.id,code:c.code,name:courseTitle(c.id),credits:c.credits,world:worldIndexFor(c),earned:verified.has(c.id)}));
  return {crests:trail.worlds.map(w=>({world:w.world,name:w.name,earned:w.crestClaimed})),stamps,stampsEarned:stamps.filter(s=>s.earned).length,totalStamps:stamps.length};
}
function trailClaim(p,b){
  const world=Number(b?.world),tile=Number(b?.tile);
  if(!Number.isInteger(world)||world<0||world>=WORLDS.length)throw err(400,'Unknown world');
  if(!Number.isInteger(tile)||tile<1||tile>=TRAIL_LENGTH)throw err(400,'Unknown trail tile');
  return tx(()=>{
    const position=Math.min(TRAIL_LENGTH-1,trailSteps(p.id)[world]);
    if(tile>position)throw err(409,'Reach this tile with study first');
    if(one('SELECT 1 FROM trail_claims WHERE player_id=? AND world=? AND tile=?',p.id,world,tile))throw err(409,'That tile is already claimed');
    const reward=TRAIL_REWARDS[tile];
    run('INSERT INTO trail_claims(player_id,world,tile,claimed_at) VALUES(?,?,?,?)',p.id,world,tile,now());
    const spins=reward.tickets?casinoGrantSpins(p.id,reward.tickets):0;
    return {world,tile,tickets:spins,crest:!!reward.crest,trail:trailView(p.id),album:albumView(p.id)};
  });
}
  return {ledger,funding,regularEarn,arcadeEarn,focusPreset,payFocus,streakView,touchStreak,streakRepair,weeklyGoalView,weeklyGoalSet,weeklyGoalClaim,reviewSetsView,reviewSetSave,battleStart,battleAnswer,grantStreakShield,streakShieldCount,gearView,gearEquip,gearBuy,gearGrant,grantGear,powerActive,powersView,powerGrant,powerRevoke,POWER_KINDS,activity,studyDays,moduleStates,reviewQueue,moduleSummary,account,dailyQuestFor,dailyQuestProgress,dailyQuestView,casinoView,casinoSpin,casinoSelectMachine,casinoBuy,casinoGrantSpins,casinoVisit,casinoOfferClaim,casinoOffers,casinoBonusPick,casinoBonusAnswer,casinoJackpotSeed,bossFund,bossStrike,bossView,focusPlot,focusPlotsView,proofPortfolio,dailyBattleView,dailyBattleAnswer,dailyBattleBoard,eventView,eventCreate,eventEnd,activeEvent,upcomingEvents,machineCatalog,DAILY_XP,REVIEW_AFTER_DAYS,REVIEW_DAILY_CAP,PRACTICE_DAILY_CAP,daysBetween,trailView,albumView,trailClaim,
    // Pure economy constants, exposed so scripts/economy-model.mjs and friends can model the
    // live rules instead of copying them. They are still defined once, here, next to the code
    // that enforces them.
    FOCUS_PRESETS,FOCUS_PRESET_ALIASES,XP_PER_LEVEL,RANKS,
    STREAK_SHIELD_MAX,STREAK_SHIELD_EVERY,STREAK_REPAIR_COINS,
    WEEKLY_GOAL_MIN,WEEKLY_GOAL_MAX,WEEKLY_GOAL_COINS_MAX,
    CASINO_START,CASINO_WEEKLY_BONUS,CASINO_BUY_SPINS_COST,CASINO_BUY_SPINS,CASINO_VAULT_SURGE_MULT,
    CASINO_VISIT_GIFT_COINS,CASINO_VISIT_WELCOME_COINS,CASINO_CACHE_RATE,CASINO_CACHE_CAP,CASINO_CACHE_MS,CASINO_OFFER_DEFS,
    CASINO_JACKPOT_SEED,CASINO_JACKPOT_CAP,CASINO_JACKPOT_ROLLOVER,CASINO_BONUS_MIN_COUNT,CASINO_BONUS_TABLE,CASINO_SCHOLAR_MULT,
    ARCADE_XP_SPIN,ARCADE_XP_CHEST,ARCADE_XP_SCHOLAR,ARCADE_XP_JACKPOT,ARCADE_XP_OFFER,ARCADE_LEVEL_XP,ARCADE_LEVEL_GIFT_COINS,
    FUND_MILESTONE_SHARE,FUND_MYSTERY_SHARE,
    WORLD_BOSS_HP,WORLD_BOSS_BOUNTY,WORLD_BOSS_DMG_LO,WORLD_BOSS_DMG_HI,WORLD_BOSS_CHIP_LO,WORLD_BOSS_CHIP_HI,
    TRAIL_LENGTH,TRAIL_REWARDS,DAILY_BATTLE_SIZE,DAILY_BATTLE_XP,STUDY_COIN_WEEKLY_CAP};
}
