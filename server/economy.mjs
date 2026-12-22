import crypto from 'node:crypto';
import {spinRound,HR_BET_OPTIONS,HR_LINES,HR_PAYTABLE} from './high-roller.mjs';
import {christmasStatus} from './christmas.mjs';

// The wallet, streak, daily-quest and arcade domain. It owns no HTTP and no evidence code; the
// server passes the database helpers, clock helpers and the curriculum map in once, so the
// domain can be reasoned about (and tested through the API) without the route chain.
export function createEconomy({one,all,run,tx,uid,now,localDate,weekId,shiftDate,courseMap,CURRICULUM_MODULES,err}){
function ledger(pid,kind,coins,amount_cents,detail){run('INSERT INTO ledger VALUES(?,?,?,?,?,?,?)',uid(),pid,kind,coins,amount_cents,detail,now())}
const funding=(pid,week)=>!!one('SELECT 1 FROM weekly_funds WHERE player_id=? AND week=?',pid,week);
function regularEarn(pid,wanted,week){if(!funding(pid,week))return 0;const used=one("SELECT COALESCE(SUM(coins),0) as c FROM activity WHERE player_id=? AND week=? AND kind IN ('focus','module','weekly','quiz','weekly-goal')",pid,week).c;return Math.max(0,Math.min(wanted,60-used))}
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
// already sums for the week; the bonus is a flat study-coin grant claimed once.
function weeklyGoalView(pid,week=weekId()){
  const row=one('SELECT target_xp,bonus_coins,claimed FROM weekly_goals WHERE player_id=? AND week=?',pid,week);
  const progress=one('SELECT COALESCE(SUM(xp),0) x FROM activity WHERE player_id=? AND week=?',pid,week).x;
  if(!row)return {week,set:false,targetXp:0,progress,bonusCoins:0,claimed:false,complete:false};
  return {week,set:true,targetXp:row.target_xp,progress,bonusCoins:row.bonus_coins,claimed:!!row.claimed,complete:progress>=row.target_xp};
}
function weeklyGoalSet(p,b){
  return tx(()=>{
    const targetXp=Number(b.targetXp),bonusCoins=Number(b.bonusCoins);
    if(!Number.isInteger(targetXp)||targetXp<WEEKLY_GOAL_MIN||targetXp>WEEKLY_GOAL_MAX)throw err(400,`Weekly goal must be ${WEEKLY_GOAL_MIN}–${WEEKLY_GOAL_MAX} XP`);
    if(!Number.isInteger(bonusCoins)||bonusCoins<1||bonusCoins>WEEKLY_GOAL_COINS_MAX)throw err(400,`Weekly bonus must be 1–${WEEKLY_GOAL_COINS_MAX} coins`);
    const w=weekId();
    run('INSERT INTO weekly_goals(player_id,week,target_xp,bonus_coins,claimed,created) VALUES(?,?,?,?,0,?) ON CONFLICT(player_id,week) DO UPDATE SET target_xp=excluded.target_xp,bonus_coins=excluded.bonus_coins',p.id,w,targetXp,bonusCoins,now());
    return {ok:true,weeklyGoal:weeklyGoalView(p.id,w)};
  });
}
function weeklyGoalClaim(p){
  return tx(()=>{
    const w=weekId(),g=weeklyGoalView(p.id,w);
    if(!g.set)throw err(409,'The Game Master has not set a weekly goal yet');
    if(g.claimed)throw err(409,'This week\'s goal bonus is already claimed');
    if(!g.complete)throw err(409,'The weekly goal is not reached yet');
    if(!funding(p.id,w))throw err(409,'This week is not funded yet - the Game Master must fund it first');
    const coins=regularEarn(p.id,g.bonusCoins,w);
    if(!coins)throw err(409,'The weekly study-coin budget is spent');
    run('UPDATE weekly_goals SET claimed=1 WHERE player_id=? AND week=?',p.id,w);
    activity(p.id,'weekly-goal',`goal:${w}`,0,coins,w);
    return {ok:true,coins,xp:0,weeklyGoal:weeklyGoalView(p.id,w)};
  });
}
// Collection & powers: gear is cosmetic only — titles and avatar frames unlocked by
// milestone rules or granted by the Game Master. Powers are timed perks the Game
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
  {id:'title-festive',kind:'title',label:'Christmas Spirit',desc:'Open 12 Christmas crackers in one season.',rule:{christmas:12}},
  {id:'frame-frost',kind:'frame',label:'Frosted Holly',desc:'Open 12 Christmas crackers in one season.',rule:{christmas:12}},
];
function gearContext(pid){
  const a=account(pid),status=christmasStatus({instant:new Date(now())});
  const christmas=status.active?one('SELECT COUNT(*) n FROM christmas_crackers WHERE player_id=? AND year=?',pid,status.year).n:0;
  return {streak:one('SELECT best FROM study_streaks WHERE player_id=?',pid)?.best||0,verified:a.verified.length,credits:a.credits,mastered:moduleSummary(moduleStates(pid)).mastered,christmas};
}
function gearView(pid){
  const ctx=gearContext(pid),granted=new Set(all('SELECT item FROM player_gear WHERE player_id=?',pid).map(r=>r.item)),event=activeEvent();
  const items=GEAR_ITEMS.map(g=>({...g,unlocked:!g.rule||Object.entries(g.rule).every(([k,min])=>ctx[k]>=min)||granted.has(g.id)||event?.cosmetic===g.id,event:event?.cosmetic===g.id?event.name:''}));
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
function grantGear(pid,item,source='christmas'){
  if(!GEAR_ITEMS.some(g=>g.id===item))throw err(400,'Unknown gear item');
  run('INSERT OR IGNORE INTO player_gear(id,player_id,item,source,created) VALUES(?,?,?,?,?)',uid(),pid,item,source,now());
}
const POWER_KINDS={
  'spin-cap':{label:'Spin surge',detail:'+10 casino spin cap while it lasts',bonus:10,maxHours:168},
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
    return {ok:true,power:{id,kind,label:spec.label,detail:spec.detail,note,expiresAt:expires,created:now()},powers:powersView(p.id)};
  });
}
function powerRevoke(p,b){
  return tx(()=>{
    if(!run('DELETE FROM player_powers WHERE id=? AND player_id=?',String(b.id||''),p.id).changes)throw err(404,'Power not found');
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
  const w=weekId(),row=one('SELECT week,week_coins FROM casino WHERE player_id=?',pid);
  const used=row&&row.week===w?row.week_coins:0;
  const grant=Math.min(Math.max(0,wanted),Math.max(0,CASINO_WEEKLY_BONUS-used));
  if(grant<=0)return 0;
  if(row)run('UPDATE casino SET week=?,week_coins=? WHERE player_id=?',w,used+grant,pid);
  else run('INSERT INTO casino(player_id,spins,synced_at,week,week_coins) VALUES(?,?,?,?,?)',pid,CASINO_START,new Date().toISOString(),w,grant);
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
    const results=questions.map((q,i)=>{const chosen=answers[i];return {correct:Number.isInteger(chosen)&&chosen===q.correctIndex,explanation:q.explanation||''}});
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
function activeEvent(){return one('SELECT * FROM game_events WHERE starts_at<=? AND ends_at>? ORDER BY starts_at DESC LIMIT 1',now(),now())}
function eventRowView(e){return e?{id:e.id,name:e.name,startsAt:e.starts_at,endsAt:e.ends_at,casinoMult:e.casino_mult,questBonus:e.quest_bonus,cosmetic:e.cosmetic||''}:null}
function eventView(){return eventRowView(activeEvent())}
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
    const id=uid();
    run('INSERT INTO game_events(id,name,starts_at,ends_at,casino_mult,quest_bonus,cosmetic,created) VALUES(?,?,?,?,?,?,?,?)',id,name,new Date(starts).toISOString(),new Date(ends).toISOString(),casinoMult,questBonus,cosmetic,now());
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
const REVIEW_AFTER_DAYS=7,REVIEW_DAILY_CAP=3;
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
function moduleSummary(states){const counts={practiced:0,reviewed:0,mastered:0};for(const state of Object.values(states))counts[state.state]=(counts[state.state]||0)+1;return {...counts,total:CURRICULUM_MODULES}}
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
return {xp,coins:balance,studyCoins,arcadeCoins,level,xpIntoLevel,xpForNext:XP_PER_LEVEL,rank,nextRank:next?.title??null,nextRankLevel:next?.level??null,fundedCents:funded,regularFunded:funding(pid,weekId()),milestoneReserveCents:Math.round(funded*.3)-milestoneSpent,mysteryReserveCents:Math.round(funded*.1)-bonusIssued,verified:accepted,credits};}
// One daily objective, chosen deterministically from the player id and the America/New_York day
// so every client and every reload agree. Progress reads existing rows; the claim is one
// activity row whose UNIQUE(player_id,kind,ref) is the idempotency guard.
const DAILY_QUESTS=[
{id:'sprint',label:'Finish a 15-minute sprint',target:1},
{id:'practice',label:'Practice two modules',target:2},
{id:'quiz',label:'Score 3/3 on any quiz',target:1},
{id:'ask',label:'Ask Ellie one question',target:1},
{id:'raid',label:'Clear one arcade raid',target:1}];
const DAILY_XP=20;
// The player id picks a starting point; the day rotates it, so consecutive local days never repeat
// and every reload of the same day agrees.
function dailyQuestFor(pid,day=localDate()){const seed=crypto.createHash('sha256').update(pid).digest().readUInt32BE(0);const offset=Math.floor(new Date(day+'T12:00:00Z').getTime()/86400000);return DAILY_QUESTS[(seed+offset)%DAILY_QUESTS.length]}
function dailyQuestProgress(pid,day,id){
if(id==='sprint')return one("SELECT COUNT(*) n FROM activity WHERE player_id=? AND kind='focus' AND ref LIKE ?",pid,`${day}#%:sprint%`).n;
if(id==='practice')return all("SELECT created FROM activity WHERE player_id=? AND kind='module'",pid).filter(row=>localDate(new Date(row.created))===day).length;
if(id==='quiz'){const user=one('SELECT user_id FROM players WHERE id=?',pid);if(!user)return 0;return all('SELECT created,scored,score FROM study_quizzes WHERE user_id=? AND claimed=1',user.user_id).filter(row=>row.score===3&&(row.scored??localDate(new Date(row.created)))===day).length}
if(id==='ask'){const user=one('SELECT user_id FROM players WHERE id=?',pid);return user?(one('SELECT count FROM study_questions WHERE player_id=? AND day=?',user.user_id,day)?.count||0):0}
if(id==='raid')return one("SELECT COUNT(*) n FROM activity WHERE player_id=? AND kind='raid' AND ref LIKE ?",pid,`raid:${day}:%`).n;
return 0}
function dailyQuestView(pid,day=localDate()){const quest=dailyQuestFor(pid,day);const claimed=!!one("SELECT 1 FROM activity WHERE player_id=? AND kind='daily' AND ref=?",pid,`daily:${day}:${quest.id}`);const progress=Math.min(quest.target,dailyQuestProgress(pid,day,quest.id));return {id:quest.id,label:quest.label,progress,target:quest.target,claimed,day,eventBonus:activeEvent()?.quest_bonus||0}}
// Ellie's Slots: server-owned Coin Master-style machine. Reels, spins and rival camps are
// decided here; clients only render. The machine refills itself and pays from its own
// weekly jackpot allowance — separate from the funded study allowance — so it is always
// playable and never touches the study economy.
const CASINO_TEST=process.env.DQ_CASINO_TEST==='1';
const CASINO_INTERVAL_MS=2*60000,CASINO_CAP=50,CASINO_START=10,CASINO_SHIELD_MAX=3,CASINO_WEEKLY_BONUS=60;
const CASINO_CAP_BONUS_MAX=10,CASINO_TRAP_COST=3,CASINO_BUY_SPINS_COST=20,CASINO_BUY_SHIELD_COST=30,CASINO_BUY_SPINS=5;
const CASINO_SYMBOLS=['bag','stack','attack','raid','shield','energy'],CASINO_WEIGHTS=[32,14,17,16,10,11];
const CASINO_RIVALS=[{name:'Procrastination Station',world:'Wordsmith Citadel',hp:3,vault:6,bonus:25},{name:'Snooze Bunker',world:'Number Forge',hp:4,vault:8,bonus:30},{name:'Deadline Dungeon',world:'Discovery Wilds',hp:5,vault:10,bonus:40},{name:'Cram Café Cartel',world:'History Archives',hp:6,vault:12,bonus:50},{name:'All-Nighter Fortress',world:'Skill Trials',hp:7,vault:14,bonus:65},{name:'Midterm Mansion',world:'Horizon Isles',hp:8,vault:16,bonus:80},{name:'Final Exam Fortress',world:'Wildcard Realm',hp:10,vault:20,bonus:100},{name:'Diploma Dragon Den',world:'the whole map',hp:12,vault:24,bonus:125}];
function casinoRival(index){const tier=Math.floor(index/CASINO_RIVALS.length),r=CASINO_RIVALS[index%CASINO_RIVALS.length];return {index,tier,name:r.name,world:r.world,hp:r.hp+tier*2,vault:r.vault+tier*2,bonus:r.bonus+tier*25}}
function casinoRow(pid){return one('SELECT * FROM casino WHERE player_id=?',pid)}
function casinoSpinCap(row,pid=row?.player_id){const cap=CASINO_CAP+Math.min(CASINO_CAP_BONUS_MAX,row?.cycles??0);return cap+(pid&&powerActive(pid,'spin-cap')?POWER_KINDS['spin-cap'].bonus:0)}
function casinoEffectiveSpins(row,pid){if(!row)return {spins:CASINO_START,nextIn:0,cap:casinoSpinCap(null,pid)};const cap=casinoSpinCap(row,pid),elapsed=Math.max(0,Date.now()-Date.parse(row.synced_at));let spins=row.spins,nextIn=0;if(spins>=cap)nextIn=0;else{const gained=Math.floor(elapsed/CASINO_INTERVAL_MS);spins=Math.min(cap,spins+gained);nextIn=spins>=cap?0:Math.ceil((CASINO_INTERVAL_MS-elapsed%CASINO_INTERVAL_MS)/1000)}return {spins,nextIn,cap}}
// Keep one scouted tile stable across digs, refreshes and app restarts.
function raidScout(id,trap){const safe=[0,1,2,3].filter(i=>i!==trap);return safe[crypto.createHash('sha256').update(id).digest().readUInt32BE(0)%safe.length]}
function casinoView(pid,wallet=account(pid)){const row=casinoRow(pid),w=weekId(),rival=casinoRival(row?.rival_index??0);
const {spins:effective,nextIn,cap}=casinoEffectiveSpins(row,pid);
const digs=row?(row.raid_mask.toString(2).match(/1/g)||[]).length:0;
const raid=row&&row.raid_loots!=='[]'?{scoutedHole:raidScout(row.raid_id,row.raid_trap),holes:JSON.parse(row.raid_loots).map((loot,i)=>({dug:!!(row.raid_mask>>i&1),loot:(row.raid_mask>>i&1)?loot:null})),digs,bank:row.raid_bank??0,gambleAvailable:digs>=3}:null;
const weekCoins=row&&row.week===w?row.week_coins:0;
const cycles=row?.cycles??0,cleared=rival.index;
const perTier=CASINO_RIVALS.map((_,tier)=>({tier:tier+1,cleared:Math.max(0,Math.min(CASINO_RIVALS.length,cleared-tier*CASINO_RIVALS.length)),total:CASINO_RIVALS.length}));
return {spins:effective,spinsCap:cap,nextSpinInSec:nextIn,shields:row?.shields??0,rivalIndex:rival.index,rivalName:rival.name,rivalWorld:rival.world,rivalTier:rival.tier,rivalVault:rival.vault,rivalBonus:rival.bonus,rivalHp:row?row.rival_hp:rival.hp,rivalMaxHp:rival.hp,trophies:rival.index,week:w,weekCoins,room:Math.max(0,CASINO_WEEKLY_BONUS-weekCoins),roomCap:CASINO_WEEKLY_BONUS,raid,boss:bossView(pid,w),collection:{cycles,cleared,perTier},wallet:{studyCoins:wallet.studyCoins,arcadeCoins:wallet.arcadeCoins,coins:wallet.coins}}}
function casinoPick(){let n=crypto.randomInt(100);for(let i=0;i<CASINO_SYMBOLS.length;i++){if(n<CASINO_WEIGHTS[i])return CASINO_SYMBOLS[i];n-=CASINO_WEIGHTS[i]}return CASINO_SYMBOLS[0]}
// The force hooks are honored only when DQ_CASINO_TEST=1 so integration tests can reach
// attack, raid, counter and jackpot branches without waiting on probability.
function casinoReels(test){if(typeof test==='string'&&CASINO_SYMBOLS.includes(test))return[test,test,test];if(Array.isArray(test)&&test.length===3&&test.every(s=>CASINO_SYMBOLS.includes(s)))return test.slice();return [casinoPick(),casinoPick(),casinoPick()]}
function casinoSpin(p,b){
return tx(()=>{
let row=casinoRow(p.id);
if(!row){run('INSERT INTO casino(player_id,spins,synced_at) VALUES(?,?,?)',p.id,CASINO_START,now());row=casinoRow(p.id)}
if(row.raid_loots!=='[]')throw err(409,(row.raid_mask.toString(2).match(/1/g)||[]).length>=3?'Settle the raid first — bank the loot or risk it':'Finish your raid first — pick the remaining dig spots');
const cap=casinoSpinCap(row);
let spins=row.spins,synced=Date.parse(row.synced_at);
if(spins>=cap)synced=Date.now();
else{const gained=Math.floor(Math.max(0,Date.now()-synced)/CASINO_INTERVAL_MS);if(gained>0){spins=Math.min(cap,spins+gained);synced+=gained*CASINO_INTERVAL_MS}}
if(spins<1)throw err(409,'No spins left — the machine refills one spin every 2 minutes');
spins-=1;
const w=weekId(),rival=casinoRival(row.rival_index),eventMult=activeEvent()?.casino_mult||1;
let weekCoins=row.week===w?row.week_coins:0,room=Math.max(0,CASINO_WEEKLY_BONUS-weekCoins);
const reels=casinoReels(CASINO_TEST?(Array.isArray(b.forceReels)&&b.forceReels.length===3?b.forceReels:b.force):null);
const jackpot=reels[0]===reels[1]&&reels[1]===reels[2];
const counts={};for(const s of reels)counts[s]=(counts[s]||0)+1;
const grant=wanted=>{const g=Math.min(Math.max(0,wanted*eventMult),room);room-=g;weekCoins+=g;return g};
let shields=row.shields,rivalIndex=row.rival_index,rivalHp=row.rival_hp,coins=0,spinsDelta=0,shieldDelta=0,raidLoots=null,attackInfo=null,bonusTotal=0,raidTrap=-1,raidId='',cycles=row.cycles??0;
if(counts.bag)coins+=grant(jackpot?60:4*counts.bag);
if(counts.stack)coins+=grant(jackpot?90:10*counts.stack);
if(counts.shield){const before=shields;shields=Math.min(CASINO_SHIELD_MAX,shields+counts.shield);shieldDelta=shields-before;if(shieldDelta===0)coins+=grant(5)}
if(counts.energy)spinsDelta+=3*counts.energy;
if(counts.attack){const damage=jackpot?2:1;rivalHp-=damage;const steal=grant((crypto.randomInt(2,7)+rival.tier*2)*(jackpot?2:1));coins+=steal;let destroyed=false;if(rivalHp<=0){destroyed=true;rivalIndex+=1;rivalHp=casinoRival(rivalIndex).hp;bonusTotal=grant(rival.bonus);ledger(p.id,'casino',bonusTotal,0,'Ellie Slots: leveled '+rival.name+' — campus bonus +'+bonusTotal+' coins');if(rivalIndex%CASINO_RIVALS.length===0)cycles+=1}attackInfo={damage,steal,destroyed,cycleReward:destroyed&&rivalIndex%CASINO_RIVALS.length===0?'+1 spin cap':null}}
if(counts.raid){const forced=CASINO_TEST&&Array.isArray(b.forceLoot)&&b.forceLoot.length===4&&b.forceLoot.every(n=>Number.isInteger(n)&&n>=0&&n<=99)?b.forceLoot:null;const loots=[0,0,0,0],spots=[0,1,2,3];for(let i=3;i>0;i--){const j=crypto.randomInt(i+1);[spots[i],spots[j]]=[spots[j],spots[i]]}const paid=spots.slice(0,3);if(forced)for(let i=0;i<4;i++)loots[i]=forced[i];else for(const idx of paid)loots[idx]=(crypto.randomInt(2,7)+rival.tier*2)*(jackpot?2:1);raidLoots=loots;raidId=uid();raidTrap=CASINO_TEST&&Number.isInteger(b.forceTrap)&&b.forceTrap>=-1&&b.forceTrap<4?b.forceTrap:paid[crypto.randomInt(paid.length)]}
spins+=spinsDelta;
const kind=raidLoots?'raid':attackInfo?'attack':counts.energy?'energy':shieldDelta>0?'shield':'coins';
let label=jackpot?'MEGA JACKPOT! ':'';
if(kind==='raid')label+='Raid time — Ellie scouted spot '+(raidScout(raidId,raidTrap)+1)+'. Safe from traps.';
else if(kind==='attack')label+=attackInfo.destroyed?'You leveled '+rival.name+'!':'Hammer time — '+rival.name+' takes a hit';
else if(kind==='energy')label+='Energy boost — extra spins';
else if(kind==='shield')label+='Ellie grabbed a shield for you';
else label+=coins?'Coins for the wallet!':'Weekly arcade allowance filled';
if(kind!=='raid')label+=' · '+(attackInfo?.destroyed?'Next: '+casinoRival(rivalIndex).name:rival.name+' · '+rivalHp+' HP left');
const earned=coins;
coins+=bonusTotal;
if(earned>0)ledger(p.id,'casino',earned,0,'Ellie Slots: '+label.replace('MEGA JACKPOT! ','')+' +'+earned+' coins');
let counter=null;
const counterRoll=CASINO_TEST?b.forceCounter===true:crypto.randomInt(100)<12;
if(counterRoll){if(shields>0){shields-=1;counter={blocked:true,steal:0,label:'A rival camp tried to raid you — Ellie\'s shield soaked it up!'}}else{// A rival can only take play money: the arcade wallet, capped by this week's arcade winnings.
const wallet=account(p.id);const stealable=Math.min(wallet.arcadeCoins,Math.max(0,weekCoins));if(stealable>0){const steal=Math.min(stealable,crypto.randomInt(1,rival.vault+1));ledger(p.id,'casino',-steal,0,'Ellie Slots: a rival snuck in and took '+steal+' arcade coins');counter={blocked:false,steal,label:'A rival snuck in and grabbed '+steal+' arcade coins!'}}else counter={blocked:false,steal:0,label:'A rival tried to raid you — but your arcade wallet was empty!'}}}
run('UPDATE casino SET spins=?,synced_at=?,shields=?,rival_index=?,rival_hp=?,week=?,week_coins=?,raid_loots=?,raid_mask=?,raid_trap=?,raid_id=?,raid_bank=0,cycles=? WHERE player_id=?',spins,new Date(synced).toISOString(),shields,rivalIndex,rivalHp,w,weekCoins,raidLoots?JSON.stringify(raidLoots):'[]',0,raidLoots?raidTrap:-1,raidLoots?raidId:'',cycles,p.id);
return {reels,jackpot,result:{kind,label,coins,spinsDelta,shieldDelta,attack:attackInfo,counter},casino:casinoView(p.id)}})}
function casinoDig(p,b){
return tx(()=>{
const row=casinoRow(p.id);
if(!row||row.raid_loots==='[]')throw err(409,'No raid in progress — spin a raid first');
const hole=b.hole;
if(!Number.isInteger(hole)||hole<0||hole>3)throw err(400,'Pick one of the four dig spots');
if(row.raid_mask>>hole&1)throw err(409,'Already dug that spot');
const digs=(row.raid_mask.toString(2).match(/1/g)||[]).length;
if(digs>=3)throw err(409,'Settle the raid first — bank the loot or risk it');
const loots=JSON.parse(row.raid_loots),w=weekId(),rival=casinoRival(row.rival_index);
let weekCoins=row.week===w?row.week_coins:0,spins=row.spins,synced=Date.parse(row.synced_at);
// The trap is server-chosen and hidden until the dig. It costs 3 arcade coins, or one spin when
// the play wallet is empty, and ends the raid with the remaining holes untouched.
if(row.raid_trap===hole){
const wallet=account(p.id);let paid='coins',cost=CASINO_TRAP_COST;
if(wallet.arcadeCoins>=CASINO_TRAP_COST){ledger(p.id,'casino',-CASINO_TRAP_COST,0,'Ellie Slots: a trap sprung at '+rival.name+' — '+CASINO_TRAP_COST+' arcade coins lost')}
else{const cap=casinoSpinCap(row);if(spins>=cap)synced=Date.now();else{const gained=Math.floor(Math.max(0,Date.now()-synced)/CASINO_INTERVAL_MS);if(gained>0){spins=Math.min(cap,spins+gained);synced+=gained*CASINO_INTERVAL_MS}}if(spins<1){paid='none';cost=0}else{spins-=1;paid='spin';cost=1}}
run('UPDATE casino SET spins=?,synced_at=?,raid_loots=?,raid_mask=?,raid_trap=-1,raid_id=\'\',raid_bank=0 WHERE player_id=?',spins,new Date(synced).toISOString(),'[]',0,p.id);
return {hole,trap:true,loot:0,raw:0,cost,paid,done:true,casino:casinoView(p.id)}}
const room=Math.max(0,CASINO_WEEKLY_BONUS-weekCoins),raw=loots[hole],loot=Math.min(raw*(activeEvent()?.casino_mult||1),room),mask=row.raid_mask|1<<hole,dug=digs+1,done=dug>=3;
if(done){
// The final dig holds its loot until the player banks or risks it; a new week starts the
// allowance clean so settlement never reads last week's winnings as this week's spending.
run('UPDATE casino SET week=?,week_coins=?,raid_mask=?,raid_bank=? WHERE player_id=?',w,row.week===w?row.week_coins:0,mask,loot,p.id);
return {hole,trap:false,loot,raw,done:true,bank:loot,gambleAvailable:true,casino:casinoView(p.id)}}
if(loot>0){weekCoins+=loot;ledger(p.id,'casino',loot,0,'Ellie Slots: dug up '+loot+' coins at '+rival.name)}
run('UPDATE casino SET week=?,week_coins=?,raid_mask=? WHERE player_id=?',w,weekCoins,mask,p.id);
return {hole,trap:false,loot,raw,done:false,casino:casinoView(p.id)}})}
// Double-or-nothing on the final dig: the server decides, and settling clears the raid so a replay
// can never pay twice.
function casinoGamble(p,b){
return tx(()=>{
const row=casinoRow(p.id);
if(!row||row.raid_loots==='[]')throw err(409,'No raid to settle');
const raidId=row.raid_id||'pre-split';
const digs=(row.raid_mask.toString(2).match(/1/g)||[]).length;
if(digs<3)throw err(409,'Finish the three digs first');
const risk=b.risk===true,w=weekId(),room0=Math.max(0,CASINO_WEEKLY_BONUS-(row.week===w?row.week_coins:0)),bank=row.raid_bank??0;let weekCoins=row.week===w?row.week_coins:0,room=room0;
let won=null,payout=Math.min(bank,room);
if(risk){won=CASINO_TEST&&typeof b.forceRiskWin==='boolean'?b.forceRiskWin:crypto.randomInt(2)===0;payout=won?Math.min(bank*2,room):0}
if(payout>0){weekCoins+=payout;ledger(p.id,'casino',payout,0,'Ellie Slots: '+(risk?(won?'double-or-nothing win':'double-or-nothing loss'):'banked raid loot')+' +'+payout+' coins')}
run('UPDATE casino SET week=?,week_coins=?,raid_loots=?,raid_mask=?,raid_trap=-1,raid_id=\'\',raid_bank=0 WHERE player_id=?',w,weekCoins,'[]',0,p.id);
activity(p.id,'raid',`raid:${localDate()}:${raidId}`,0,0,weekId());
return {risk,won,bank,payout,casino:casinoView(p.id)}})}
// World Boss: a weekly Game Master-funded super encounter. Strikes cost one spin like any
// machine pull; HP, bounty and chip loot scale with cleared camp cycles so a veteran's
// weekly hunt is bigger — and so is the payout. Everything settles in the arcade wallet.
const WORLD_BOSS_NAMES=['Mola Molar','The Finalizer','Dean Worm','Professor Plaque','The Stackmole','Registrar Rex','The Citation Kraken','Deadline Behemoth'];
function bossRow(pid,week){return one('SELECT * FROM world_bosses WHERE player_id=? AND week=?',pid,week)}
function bossView(pid,w=weekId()){const row=bossRow(pid,w);return row?{name:row.name,hp:row.hp,maxHp:row.max_hp,bounty:row.bounty,slain:!!row.slain,week:w}:null}
function bossFund(p,b){
return tx(()=>{
const w=weekId(),cycles=casinoRow(p.id)?.cycles??0;
const name=String(b.name||'').trim().slice(0,40)||WORLD_BOSS_NAMES[crypto.createHash('sha256').update(w).digest().readUInt32BE(0)%WORLD_BOSS_NAMES.length];
const maxHp=30+cycles*5,bounty=40+cycles*10;
run('INSERT INTO world_bosses(player_id,week,name,hp,max_hp,bounty,slain,created) VALUES(?,?,?,?,?,?,0,?) ON CONFLICT(player_id,week) DO UPDATE SET name=excluded.name,hp=excluded.hp,max_hp=excluded.max_hp,bounty=excluded.bounty,slain=0,created=excluded.created',p.id,w,name,maxHp,maxHp,bounty,now());
return {boss:bossView(p.id,w),cycles}})}
function bossStrike(p){
return tx(()=>{
const w=weekId(),boss=bossRow(p.id,w);
if(!boss)throw err(409,'No world boss this week — the Game Master funds one from the Master screen');
if(boss.slain)throw err(409,boss.name+' is already defeated this week');
let row=casinoRow(p.id);
if(!row){run('INSERT INTO casino(player_id,spins,synced_at) VALUES(?,?,?)',p.id,CASINO_START,now());row=casinoRow(p.id)}
if(row.raid_loots!=='[]')throw err(409,'Finish your raid first — pick the remaining dig spots or settle it');
const cap=casinoSpinCap(row);
let spins=row.spins,synced=Date.parse(row.synced_at);
if(spins>=cap)synced=Date.now();else{const gained=Math.floor(Math.max(0,Date.now()-synced)/CASINO_INTERVAL_MS);if(gained>0){spins=Math.min(cap,spins+gained);synced+=gained*CASINO_INTERVAL_MS}}
if(spins<1)throw err(409,'No spins left — the machine refills one spin every 2 minutes');
spins-=1;
const cycles=row.cycles??0,damage=3+crypto.randomInt(3)+Math.min(5,Math.floor(cycles/2));
const hp=Math.max(0,boss.hp-damage),slain=hp<=0;
let weekCoins=row.week===w?row.week_coins:0,room=Math.max(0,CASINO_WEEKLY_BONUS-weekCoins);
// The bounty is the advertised reward: it is paid before this strike's chip so
// incidental chip rolls can never clip it. Prior strikes' chips still count
// against the shared weekly allowance.
let bountyPaid=0;
if(slain){bountyPaid=Math.min(boss.bounty,room);weekCoins+=bountyPaid;room-=bountyPaid;run('UPDATE world_bosses SET hp=0,slain=1 WHERE player_id=? AND week=?',p.id,w);activity(p.id,'boss',`boss:${w}:${uid()}`,0,0,w)}
else run('UPDATE world_bosses SET hp=? WHERE player_id=? AND week=?',hp,p.id,w);
const chip=Math.min(room,(1+crypto.randomInt(3))*(activeEvent()?.casino_mult||1));weekCoins+=chip;
run('UPDATE casino SET spins=?,synced_at=?,week=?,week_coins=? WHERE player_id=?',spins,new Date(synced).toISOString(),w,weekCoins,p.id);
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
  return {courses:rows.map(r=>({courseId:r.course_id,name:courseMap.get(r.course_id)?.name||r.course_id,xp:xpByCourse.get(r.course_id)||0,evidenceId:r.evidence_id,filename:r.filename,sha256:r.sha256,grade:r.grade,state:r.state,reviewedAt:r.reviewed_at,verdict:r.verdict||null,confidence:r.confidence??null,flags:(()=>{try{return JSON.parse(r.flags||'[]')}catch{return []}})()})),totalXp:[...xpByCourse.values()].reduce((a,b)=>a+b,0)};
}
// The split wallet needs sinks: arcade coins buy spins and shields, never study coins.
function casinoBuy(p,b){
return tx(()=>{
const item=String(b.item||''),price=item==='spins'?CASINO_BUY_SPINS_COST:item==='shield'?CASINO_BUY_SHIELD_COST:null;
if(price===null)throw err(400,'Buy spins or a shield');
let row=casinoRow(p.id);
if(!row){run('INSERT INTO casino(player_id,spins,synced_at) VALUES(?,?,?)',p.id,CASINO_START,now());row=casinoRow(p.id)}
if(account(p.id).arcadeCoins<price)throw err(409,'Not enough arcade coins — win some at the machine first');
if(item==='shield'&&row.shields>=CASINO_SHIELD_MAX)throw err(409,'Your shields are full');
const cap=casinoSpinCap(row);
let spins=row.spins,synced=Date.parse(row.synced_at);
if(spins>=cap)synced=Date.now();else{const gained=Math.floor(Math.max(0,Date.now()-synced)/CASINO_INTERVAL_MS);if(gained>0){spins=Math.min(cap,spins+gained);synced+=gained*CASINO_INTERVAL_MS}}
if(item==='spins'&&spins+CASINO_BUY_SPINS>cap)throw err(409,'Your spin meter needs '+CASINO_BUY_SPINS+' free slots — wait for it to drain before buying spins');
if(item==='spins')spins=Math.min(cap,spins+CASINO_BUY_SPINS);
ledger(p.id,'casino',-price,0,item==='spins'?'Ellie Slots: bought '+CASINO_BUY_SPINS+' spins':'Ellie Slots: bought a shield');
run('UPDATE casino SET spins=?,synced_at=?,shields=? WHERE player_id=?',spins,new Date(synced).toISOString(),item==='shield'?row.shields+1:row.shields,p.id);
return {item,cost:price,spins:item==='spins'?CASINO_BUY_SPINS:0,shields:item==='shield'?1:0,casino:casinoView(p.id)}})}
// Study loads the machine: focus, practice, the weekly vault and accepted courses grant bonus spins.
function highRollerRow(pid){return one('SELECT * FROM high_roller WHERE player_id=?',pid)}
function highRollerView(pid,wallet=account(pid)){
  const row=highRollerRow(pid);
  let last=null;try{last=row?.last_round?JSON.parse(row.last_round):null}catch{}
  return {freeSpins:row?.free_spins??0,betPerLine:row?.bet_per_line??1,lines:row?.lines??HR_LINES,betOptions:HR_BET_OPTIONS,maxLines:HR_LINES,paytable:HR_PAYTABLE,lastRound:last,wallet};
}
function highRollerSpin(p,b){
  return tx(()=>{
    let row=highRollerRow(p.id);
    if(!row){run('INSERT INTO high_roller(player_id,updated) VALUES(?,?)',p.id,now());row=highRollerRow(p.id)}
    const free=row.free_spins>0;
    // A free spin pays at the wager that awarded it; the client cannot raise the wager
    // while the spins are free. Paid spins keep the requested, validated wager.
    const betPerLine=free?Number(row.bet_per_line??1):Number(b.betPerLine??row.bet_per_line??1);
    const lines=free?Number(row.lines??HR_LINES):Number(b.lines??row.lines??HR_LINES);
    if(!HR_BET_OPTIONS.includes(betPerLine))throw err(400,'Bet per line must be 1, 2, 5 or 10');
    if(!Number.isInteger(lines)||lines<1||lines>HR_LINES)throw err(400,'Choose between 1 and 20 paylines');
    const totalBet=betPerLine*lines;
    if(!free&&account(p.id).arcadeCoins<totalBet)throw err(409,'Not enough arcade coins for that bet');
    if(!free)ledger(p.id,'casino',-totalBet,0,`High Roller: ${lines} line${lines===1?'':'s'} at ${betPerLine} — bet`);
    const serverSeed=crypto.randomBytes(16).toString('hex');
    const serverSeedHash=crypto.createHash('sha256').update(serverSeed).digest('hex');
    const clientSeed=typeof b.clientSeed==='string'&&/^[0-9a-f]{8,64}$/i.test(b.clientSeed)?b.clientSeed:crypto.randomBytes(8).toString('hex');
    const nonce=crypto.randomInt(1,1e9);
    const round=spinRound({serverSeed,clientSeed,nonce,betPerLine,lines,free});
    if(round.payout>0){
      ledger(p.id,'casino',round.payout,0,`High Roller: ${round.wins.length} winning line${round.wins.length===1?'':'s'}`);
      activity(p.id,'casino',`high-roller:${serverSeedHash}`,0,0,weekId());
    }
    const freeSpins=free?Math.max(0,row.free_spins-1):round.freeSpinsAwarded;
    const last={reels:round.reels,wins:round.wins,payout:round.payout,scatters:round.scatters,free,freeSpinsAwarded:round.freeSpinsAwarded,serverSeedHash,nonce,at:now()};
    run('UPDATE high_roller SET free_spins=?,bet_per_line=?,lines=?,last_round=?,updated=? WHERE player_id=?',freeSpins,betPerLine,lines,JSON.stringify(last),now(),p.id);
    return {...round,freeSpins,totalBet,highRoller:highRollerView(p.id)};
  });
}
function casinoGrantSpins(pid,n){
let row=casinoRow(pid);if(!row){run('INSERT INTO casino(player_id,spins,synced_at) VALUES(?,?,?)',pid,CASINO_START,now());row=casinoRow(pid)}
// Settle elapsed refill time first: the passive cap must not swallow a study award.
const {spins,cap}=casinoEffectiveSpins(row,pid),before=Date.parse(row.synced_at);
const synced=spins+n>=cap?Date.now():before+(spins-row.spins)*CASINO_INTERVAL_MS;
run('UPDATE casino SET spins=?,synced_at=? WHERE player_id=?',spins+n,new Date(synced).toISOString(),pid);return n}
  return {ledger,funding,regularEarn,arcadeEarn,focusPreset,payFocus,streakView,touchStreak,streakRepair,weeklyGoalView,weeklyGoalSet,weeklyGoalClaim,reviewSetsView,reviewSetSave,battleStart,battleAnswer,grantStreakShield,streakShieldCount,gearView,gearEquip,gearGrant,grantGear,powerActive,powersView,powerGrant,powerRevoke,POWER_KINDS,activity,studyDays,moduleStates,reviewQueue,moduleSummary,account,dailyQuestFor,dailyQuestProgress,dailyQuestView,casinoView,highRollerView,casinoSpin,casinoDig,casinoGamble,casinoBuy,highRollerSpin,casinoGrantSpins,bossFund,bossStrike,bossView,focusPlot,focusPlotsView,proofPortfolio,dailyBattleView,dailyBattleAnswer,dailyBattleBoard,eventView,eventCreate,eventEnd,activeEvent,upcomingEvents,DAILY_XP,REVIEW_AFTER_DAYS,REVIEW_DAILY_CAP,daysBetween};
}
