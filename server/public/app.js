import {parseSchedule} from './usci-schedule.js';
import {computeProgressSummary} from './usci-verify.js';
import {createBirthdayController} from './birthday.js';
import {applyNewYearMode,sceneFor,renderNewYearCard,startNewYearCountdown} from './newyear.js';
import {renderIntro,introSlides} from './intro.js';
import {createNotificationCenter} from './notifications.js';
import {icon,CRESTS,WORLDCREST,AVATARS} from './icons.js';
import {createArcade} from './arcade.js';
const EMOJI_TO_KEY={'🦊':'fox','🐉':'dragon','🐈':'cat','🦄':'unicorn','🦉':'owl','🐼':'panda','🐺':'wolf','🦋':'butterfly','🐘':'elephant'};
const avatarSvg=em=>icon(AVATARS[EMOJI_TO_KEY[em]]||'fox');
// The lock wallpaper lives on the deployment's own host, advertised by /api/bootstrap;
// the hardcoded default only covers an offline shell that never reached the server.
const lockWallpaperUrl=()=>model?.lockWallpaper||'https://lock.pixelthis.app/';
const app=document.querySelector('#app'),overlay=document.querySelector('#overlay');
if('serviceWorker' in navigator&&/^https?:$/.test(location.protocol))navigator.serviceWorker.register('/sw.js').catch(()=>{});
let model=null,lastUserId=null,screen='dashboard',worldIndex=0,selectedCourse=null,authMode='login',introPage=0,introReplay=false,pickAvatar=false,pickedAvatar='🦊',focusPreset='sprint',focusCourse='',battle=null,battleResult=null,dailyAnswers=null,dailyScored=null;
// Two-step sign-in (DIP-175) holds three pieces of client state: the challenge token between
// the password and the code, the pending enrollment shown once, and the recovery codes the
// confirm response returns once.
let mfaChallenge=null,mfaEnroll=null,mfaRecovery=[];
// The timed focus session lives in sessionStorage so a reload can still finish it; the server
// still owns the clock and the payout.
let focusSession=loadFocusSession(),focusTicker=null;
// The open Ellie study panel on a module: ask a question or take the three-question mastery quiz.
let ellieStudy=null;
// The public countdown is server-owned; the client keeps the last answer so the dashboard card
// still ticks offline, exactly like the /lock/ surface. It carries no account state.
let countdown=null,lockTimer=null,countdownSync=null;


const OFFLINE_USER_KEY='dq_offline_user';
function loadOfflineUser(){try{return JSON.parse(localStorage.getItem(OFFLINE_USER_KEY)||'null')}catch{return null}}
function saveOfflineUser(user){try{if(user?.id)localStorage.setItem(OFFLINE_USER_KEY,JSON.stringify({id:user.id,role:user.role,username:user.username}));else localStorage.removeItem(OFFLINE_USER_KEY)}catch{}}
function focusKey(uid){return uid?`dq_focus:${uid}`:'dq_focus'}
function readFocusRaw(storageKey){
  try{const v=localStorage.getItem(storageKey);if(v)return v}catch{}
  try{return sessionStorage.getItem(storageKey)}catch{return null}
}
function writeFocusStores(storageKey,raw){
  try{
    localStorage.setItem(storageKey,raw);
    try{sessionStorage.removeItem(storageKey)}catch{}
    return true;
  }catch{}
  try{
    sessionStorage.setItem(storageKey,raw);
    return true;
  }catch{}
  return false;
}
function removeFocusStores(storageKey){
  try{localStorage.removeItem(storageKey)}catch{}
  try{sessionStorage.removeItem(storageKey)}catch{}
}
function parseFocusRaw(raw){
  try{
    const parsed=raw?JSON.parse(raw):null;
    if(!parsed?.sessionId)return null;
    // A paused receipt outlives the 24h active-session TTL: the player may resume days later and
    // the server block is still finishable, so expiry is measured from pausedAt instead. A
    // resumed receipt starts a fresh 24h window from resumedAt, or the original startedAt would
    // discard it on the next reload after a multi-day pause.
    if(parsed.pausedLeft==null){if(Date.parse(parsed.resumedAt||parsed.startedAt)<Date.now()-86400000)return null}
    else if(Date.parse(parsed.pausedAt)<Date.now()-7*86400000)return null;
    return parsed;
  }catch{return null}
}
function loadFocusSession(uid){
  const key=focusKey(uid);
  const direct=parseFocusRaw(readFocusRaw(key));
  if(direct)return direct;
  if(!uid)return null;
  const legacy=parseFocusRaw(readFocusRaw('dq_focus'));
  const offlineId=loadOfflineUser()?.id;
  if(!legacy||(offlineId&&offlineId!==uid))return null;
  if(writeFocusStores(key,JSON.stringify(legacy)))removeFocusStores('dq_focus');
  return legacy;
}
const COUNTDOWN_KEY='dq_countdown_cache';
function calendarDays(target,now){const zone=countdown?.timeZone||'America/New_York';const day=instant=>new Intl.DateTimeFormat('en-CA',{timeZone:zone,year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(instant));return Math.max(0,Math.round((Date.parse(day(target))-Date.parse(day(now)))/86400000))}
function clockText(remainingMs){const total=Math.max(0,Math.floor(remainingMs/1000));return [Math.floor(total/3600)%24,Math.floor(total/60)%60,total%60].map(v=>String(v).padStart(2,'0')).join(':')}
function loadCountdown(){try{const saved=JSON.parse(localStorage.getItem(COUNTDOWN_KEY)||'null');return saved&&Number.isFinite(Date.parse(saved.target))?{...saved,live:false}:null}catch{return null}}
function saveCountdown(value){try{localStorage.setItem(COUNTDOWN_KEY,JSON.stringify({...value,savedAt:Date.now()}))}catch{}}
async function fetchCountdown(){
  try{
    const response=await fetch('/api/countdown',{headers:{Accept:'application/json'},cache:'no-store'});
    if(!response.ok)return;
    const payload=await response.json();
    if(!Number.isFinite(Date.parse(payload.target)))return;
    countdown={title:String(payload.title||'GRADUATION DAY'),target:payload.target,dateLabel:String(payload.dateLabel||''),timeZone:String(payload.timeZone||'America/New_York'),live:true};
    saveCountdown(countdown);paintLock();
  }catch{}
}
function paintLock(){
  if(!countdown||!Number.isFinite(Date.parse(countdown.target)))return;
  const target=Date.parse(countdown.target),remaining=Math.max(0,target-Date.now()),reached=remaining===0;
  const days=reached?0:calendarDays(target,Date.now()),clock=reached?'00:00:00':clockText(remaining);
  const set=(selector,value)=>document.querySelectorAll(selector).forEach(node=>{node.textContent=value});
  set('[data-lock-days]',String(days).padStart(3,'0'));
  set('[data-lock-clock]',clock);
  set('[data-lock-label]',reached?'THE DAY IS HERE':'DAYS');
  set('[data-lock-title]',countdown.title);
  set('[data-lock-date]',countdown.dateLabel);
  document.querySelectorAll('[data-lock-state]').forEach(node=>{node.dataset.mode=countdown.live?'live':'cached';const text=node.querySelector('span');if(text)text.textContent=countdown.live?'LIVE':'CACHED'});
}
function startCountdown(){
  countdown=loadCountdown();paintLock();fetchCountdown();
  if(!lockTimer)lockTimer=setInterval(paintLock,1000);
  if(!countdownSync)countdownSync=setInterval(fetchCountdown,15*60000);
  document.addEventListener('visibilitychange',()=>{if(!document.hidden)fetchCountdown()});
}
function saveFocusSession(session){
  focusSession=session;
  const uid=model?.user?.id;
  if(session){
    writeFocusStores(focusKey(uid),JSON.stringify(session));
  }else{
    removeFocusStores(focusKey(uid));
    removeFocusStores('dq_focus');
  }
}
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const arcadeUI=createArcade({get model(){return model},api,action,render,refresh,notify,popup,esc,icon,has,celebrate:celebrateBeat});
const groups=[{name:'The Wordsmith Citadel',subtitle:'English',tint:'#3d2969',codes:['EL001','EL002','EL003','EL004']},{name:'The Number Forge',subtitle:'Mathematics',tint:'#574125',codes:['MT001','MT002','MT003','MT004']},{name:'The Discovery Wilds',subtitle:'Science',tint:'#17584e',codes:['SN001','SN002','SN003','SN006']},{name:'The History Archives',subtitle:'Social Science',tint:'#584029',codes:['SS005','SS004','SS006','SS001','SS003']},{name:'The Skill Trials',subtitle:'Required electives',tint:'#593744',codes:['HS002','CT001','FTXXX','FTXXX-19','FTXXX-20']},{name:'The Horizon Isles',subtitle:'General Education',tint:'#244764',codes:['EL008','HU001','AH001','PS001','SP001','CO001']},{name:'The Wildcard Realm',subtitle:'Additional electives',tint:'#4b345e',codes:['ELEC']}];
// Regions unseal as verified credits accumulate; world i asks for i*3 verified credits. The last world stays open: it carries the concealed birthday easter egg.
const WORLD_CREDIT_GATE=[0,3,6,9,12,15,18];
const worldGate=i=>WORLD_CREDIT_GATE[i]||0;
const worldLocked=i=>i>0&&i<6&&((model?.player?.credits)||0)<worldGate(i);
// The quest card's course select links a focus session to a world's trail, so it offers only
// unsealed regions: the Chapter Map hides a sealed world's courses, and a linked session there
// would walk a trail the player has not earned the credits to open.
const worldOfCourse=c=>groups.findIndex(g=>g.codes.includes(c.id)||g.codes.includes(c.code));
const courseUnsealed=c=>!worldLocked(worldOfCourse(c));
const focusCourseAllowed=()=>{const c=(model?.curriculum||[]).find(x=>x.id===focusCourse);return c&&courseUnsealed(c)?focusCourse:''};
const gearItem=id=>(model?.gear?.items||[]).find(g=>g.id===id);
const gearLabel=id=>gearItem(id)?.label||'';
const courseNameFor=id=>(model?.curriculum||[]).find(c=>c.id===id)?.name||id;
const icons={dashboard:'dashboard',quests:'quests',arcade:'sparkle',map:'map',shop:'shop',import:'import',profile:'settings',master:'master',users:'users'};
function notify(message){document.querySelector('.toast')?.remove();const n=document.createElement('div');n.className='toast';n.setAttribute('role','status');n.setAttribute('aria-live','polite');n.textContent=message;document.body.append(n);setTimeout(()=>n.remove(),4000)}
let popupFocus=null;
// Profile folds remember whether they were open across a re-render, so toggling a consent or
// note preference inside one does not collapse it under the player's finger.
const openFolds=new Set();
function popupButtons(dialog){return [...dialog.querySelectorAll('button:not([disabled]),[href],input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])')].filter(el=>el.getClientRects().length&&el.tabIndex>=0)}
function closePopup(){
  if(!overlay.querySelector('[data-quest-dialog]'))return;
  overlay.replaceChildren();app.inert=false;
  const focus=popupFocus?.isConnected&&popupFocus.getClientRects().length?popupFocus:[...app.querySelectorAll('button:not([disabled]),a[href],input')].find(el=>el.getClientRects().length);
  popupFocus=null;focus?.focus();syncBirthday();
}
function popup(title,content,em='trophy',celebrate=false,ellieState='celebrate'){
  popupFocus=document.activeElement===document.body?null:document.activeElement;
  const isMilestone=celebrate||/(quest|mastered|reward|achievement|congrat|milestone|vault|unlocked|earned|level)/i.test(title);
  overlay.innerHTML=`<div class="overlay" data-close="1">${celebrate?'<div class="dq-scene-wash" aria-hidden="true"></div>':''}<section class="modal ${isMilestone?'dq-celebration-modal':''}" data-quest-dialog role="dialog" aria-modal="true" aria-labelledby="dq-celebration-title" tabindex="-1">
    ${isMilestone?`<div class="dq-celebration-ellie" data-ellie-state="${esc(ellieState)}"><div class="dq-ellie-character" role="img" aria-label="Ellie celebrates your achievement"></div><div class="dq-ellie-effects" aria-hidden="true"><span class="dq-ellie-star"></span><span class="dq-ellie-star"></span><span class="dq-ellie-star"></span></div></div>`:''}
    <div class="huge">${/^[a-z0-9]+$/i.test(em)?icon(em):esc(em)}</div><h2 id="dq-celebration-title">${esc(title)}</h2>${content}
    <div class="row" style="justify-content:center;margin-top:20px"><button class="btn primary" data-close="1">Continue adventure</button></div></section></div>`;
  app.inert=true;
  const dialog=overlay.querySelector('[data-quest-dialog]');
  (popupButtons(dialog)[0]||dialog).focus();
}
overlay.addEventListener('keydown',event=>{
  const dialog=overlay.querySelector('[data-quest-dialog]');if(!dialog||overlay.inert)return;
  if(event.key==='Escape'){event.preventDefault();closePopup();return}
  if(event.key==='Tab'){
    event.preventDefault();const controls=popupButtons(dialog);
    if(!controls.length){dialog.focus();return}
    const index=controls.indexOf(document.activeElement);
    const next=index<0?(event.shiftKey?controls.length-1:0):(index+(event.shiftKey?-1:1)+controls.length)%controls.length;
    controls[next].focus();
  }
});
async function api(url,payload,method){const r=await fetch('/api/'+url,{method:method||(payload===undefined?'GET':'POST'),headers:payload===undefined?{}:{'Content-Type':'application/json'},credentials:'same-origin',body:payload===undefined?undefined:JSON.stringify(payload)});let obj;try{obj=await r.json()}catch{throw Error('Unexpected server response')}if(!r.ok){const error=Error(obj.error||'Request failed');error.status=r.status;error.payload=obj;throw error}return obj}
async function action(url,payload,done){try{const r=await api(url,payload);await refresh();if(done)done(r);else notify('Saved successfully');return r}catch(e){notify(e.message);return null}}
const birthday = createBirthdayController({api,app,overlay,onStatus:status=>{if(model)model.birthday=status}});
const notifications = createNotificationCenter({api,onNavigate:target=>{if(target)nav(target,true)}});
function syncBirthday(){birthday.update(model?.birthday,model?.user?.role==='player'&&model.onboardingComplete&&!introReplay&&!pickAvatar,model?.user?.role==='master')}
async function checkBirthday(){if(!model?.authenticated)return;const revision=birthday.revision;try{const status=await api('birthday');if(revision===birthday.revision){const hintsChanged=JSON.stringify(model.birthday?.hints)!==JSON.stringify(status.hints);model.birthday=status;if(hintsChanged)render();else syncBirthday()}}catch{if(revision===birthday.revision){model.birthday={eligible:false,hints:model.birthday?.hints};syncBirthday()}}}
setInterval(checkBirthday,30000);
let dirtyForm=false;
let newYearPollTicket=0;
async function checkNewYear(){
  if(!model)return;
  const ticket=++newYearPollTicket;
  try{
    const next=model.authenticated?await api('newyear'):(await api('bootstrap')).newyear;
    if(ticket!==newYearPollTicket||!model||!next)return;
    if(JSON.stringify(next)!==JSON.stringify(model.newyear)){
      model.newyear=next;
      applyNewYearMode(next.active===true);
      if(!dirtyForm)render();
    }
  }catch{}
}
setInterval(checkNewYear,60000);
// The event banner's remaining-time chip ticks locally between syncs; the window
// itself stays server-owned (model.event.endsAt), this only re-labels the span.
setInterval(()=>{if(!model?.event)return;document.querySelectorAll('[data-event-left]').forEach(node=>{node.textContent=eventRemainingLabel()})},30000);
document.addEventListener('visibilitychange',()=>{
  if(document.hidden)return;
  checkBirthday();
  checkNewYear();
  // Returning from the USCI portal is the only "sync" this app can do without a
  // connection: re-read the school copy and the lesson's saved state. A draft the
  // person is still editing is never re-rendered underneath them.
  if(screen==='map'&&selectedCourse&&model.user?.role==='player')loadWorkspace(selectedCourse);
  if(screen==='coursework'&&!draftEdit)refreshDraftList().then(()=>{if(screen==='coursework'&&!draftEdit)render()});
});
window.addEventListener('focus',()=>{checkBirthday();checkNewYear()});
// A connectivity change must not replace a form the person is still filling in, so a
// dirty screen keeps its DOM and only the status moves; the next deliberate action
// fetches state. A clean screen is rebuilt as before.
document.addEventListener('input',event=>{if(event.target.closest?.('#app form,#app input,#app textarea,#app select'))dirtyForm=true},true);
window.addEventListener('online',()=>{const keep=dirtyForm;if(model?.offline){model={...model,offline:false};if(!keep)render()}notifications.setOffline(false);refresh(keep).catch(e=>notify(e.message))});
window.addEventListener('offline',()=>{if(model?.authenticated&&!model.offline){model={...model,offline:true};notifications.setOffline(true);if(dirtyForm)notify('You are offline. What you have typed stays on this screen.');else render()}});
let firstBootstrap=true;
async function refresh(keepDraft=false){
  newYearPollTicket++;
  const prevCredits=model?.player?.credits,prevUserId=model?.user?.id;
  try{
    model=await api('bootstrap');
    // Drafts and the course workspace are learner data. A different account (or a
    // logout) must not inherit the previous session's cached copy.
    const userId=model.user?.id||null;
    if(userId!==lastUserId){
      coursework={drafts:[],checkpoints:[],loaded:false,error:''};draftEdit=null;draftReturnCourse=null;workspace={courseId:null,data:null,loading:false,error:'',checkedAt:null};
      mfaChallenge=null;mfaEnroll=null;mfaRecovery=[];
      focusSession=loadFocusSession(userId);
      // A different account must not keep looking at the previous one's dialog or form,
      // so this render happens even when the caller asked to preserve a dirty draft.
      closePopup();keepDraft=false;battleResult=null;dailyAnswers=null;dailyScored=null;focusCourse='';lastUserId=userId;
    }
    saveOfflineUser(model.authenticated?model.user:null);
    notifications.setUser(model.user?.id||null);
    if(firstBootstrap)resetPickerFromProfile();
    firstBootstrap=false;
    // Bootstrap already carries the inbox, so the bell paints with the first frame and
    // the stream only has to keep it current afterwards.
    if(model.authenticated){notifications.mount();notifications.setSummary(model.notifications)}
    else notifications.reset();
    // A world unseals when verified credits cross its gate (i*3 for worlds 1-5). The
    // transition is read from two snapshots of the same player, so the first load of a
    // session never replays it and another account's credits never trigger it.
    const nextCredits=model.player?.credits;
    if(model.user?.role==='player'&&prevUserId&&prevUserId===userId&&typeof prevCredits==='number'&&typeof nextCredits==='number'&&nextCredits>prevCredits){
      const opened=[];
      for(let i=1;i<6;i++)if(prevCredits<worldGate(i)&&nextCredits>=worldGate(i))opened.push(groups[i].name);
      if(opened.length&&!overlay.querySelector('[data-quest-dialog]')){
        celebrateBeat(opened.length===1?'A new region unsealed!':`${opened.length} new regions unsealed!`,opened.length===1?[opened[0],`${nextCredits} verified credits`]:opened,'map');
      }
    }
    if(!keepDraft)render();
  }catch(e){
    const user=loadOfflineUser();
    if(user?.id)notifications.setUser(user.id);
    const restored=user?.id?notifications.restore():false;
    if(restored){
      model={authenticated:true,offline:true,user,player:null,onboardingComplete:true,birthday:{eligible:false,hints:[]},newyear:model?.newyear,notifications:{items:[],unread:0},release:model?.release};
      notifications.mount();
      if(!keepDraft)render();
      return;
    }
    throw e;
  }
}
async function nav(name,fresh){
  notifications.close();
  if(name==='claims')name='shop';
  // Coursework is a sub-screen of the Quest Board, not a tab of its own: the phone tab
  // bar has no room for a seventh destination.
  if(name==='coursework'){
    if(model.user?.role!=='player')return;
    draftEdit=null;draftReturnCourse=null;screen=name;selectedCourse=null;render();
    if(!coursework.loaded)loadCoursework();
    scrollTo({top:0,behavior:'auto'});
    return;
  }
  screen=name;selectedCourse=null;if(name==='users')usersCache=null;
  if(fresh){
    try{await refresh(true)}
    catch(e){notify(e?.message||'Could not reach the server, showing the last known state.')}
  }
  render();scrollTo({top:0,behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'auto':'smooth'})}
function has(kind,ref){return model.activities?.some(a=>a.kind===kind&&a.ref===ref)}
const fmt=n=>'$'+(n/100).toFixed(2);
const FOCUS_PRESETS={sprint:{label:'15m Sprint',minutes:15,xp:20,coins:6,spins:6},classic:{label:'25m Classic',minutes:25,xp:30,coins:10,spins:10},deep:{label:'45m Deep',minutes:45,xp:55,coins:14,spins:15}};
const PAGE_SCENES={
 dashboard:{title:'Command Center',eyebrow:'YOUR ADVENTURE',hint:'Welcome back! Your next study session is waiting.',visual:'library'},
 quests:{title:'Quest Board',eyebrow:'TODAY\'S ADVENTURE',hint:'One focused session is plenty. Begin when you are ready.',visual:'focus'},
 arcade:{title:'Ellie\'s Arcade',eyebrow:'THE LIT VALLEY',hint:'Play money only. The machine pays arcade coins; study coins stay in the vault.',visual:'treasure'},
 map:{title:'Chapter Map',eyebrow:'EXPLORE YOUR WORLDS',hint:'Choose a world and find your next chapter.',visual:'world'},
 shop:{title:'Reward Vault',eyebrow:'TREASURE & CELEBRATIONS',hint:'Celebrate the progress you have actually earned.',visual:'treasure'},
 import:{title:'Records & Evidence',eyebrow:'USCI EVIDENCE LAB',hint:'Track your school evidence here. Official records stay with USCI.',visual:'records'},
 master:{title:'Game Master',eyebrow:'ADVENTURE CONTROL',hint:'Manage invitations, review evidence and fund rewards.',visual:'master'},
 coursework:{title:'Coursework',eyebrow:'YOUR OWN WORK',hint:'Drafts live here so you can stop and come back on any device. Nothing is submitted for you.',visual:'records'},
 users:{title:'Registered Users',eyebrow:'GUILD REGISTER',hint:'Manage access to your private adventure.',visual:'users'},
 profile:{title:'Profile & Settings',eyebrow:'YOUR CHARACTER',hint:'Your adventure, your character. I can show you around again whenever you like.',visual:'library'}
};
function top(){
 const p=model.player,isMaster=model.user?.role==='master';
 const name=isMaster?'Game Master':(p?p.name:'Awaiting an adventurer');
 const title=!isMaster&&p?gearLabel(p.title):'';
 const sub=isMaster?(p?`Guide · ${p.name} (Lv ${p.level})`:'Administrator'):(p?`Lv ${p.level} · ${p.rank}${title?` · ${title}`:''}`:'');
 const pill=isMaster?(p?`Game Master · ${p.name}`:'Game Master'):(p?`Level ${p.level} · ${p.rank}`:'The Next Chapter');
 const frame=p&&!isMaster&&p.frame&&p.frame!=='frame-none'?` gear-${p.frame}`:'';
 return `<div class="dq-topbar">
    <div class="dq-player">${p?`<span class="dq-avatar${frame}" role="img" aria-label="Your hero portrait">${avatarSvg(p.avatar)}</span>`:''}<span class="dq-player-text"><span class="dq-player-name">${esc(name)}${title?` <span class="dq-title">${esc(title)}</span>`:''}</span>${sub?`<span class="dq-player-sub">${esc(sub)}</span>`:''}</span></div>
    <span class="dq-level">${icon(isMaster?'master':'sparkle')} ${esc(pill)}</span>
    <div class="dq-hud-actions">
      <span class="tag" role="img" title="Study coins redeem in the Reward Vault" aria-label="${p?.studyCoins??0} study coins">${icon('coin')}<span class="tag-value">${p?.studyCoins??0}<span class="tag-word"> study coins</span></span></span>
      <span class="tag" role="img" title="Arcade coins are play money" aria-label="${p?.arcadeCoins??0} arcade coins">${icon('sparkle')}<span class="tag-value">${p?.arcadeCoins??0}<span class="tag-word"> arcade coins</span></span></span>
      <button class="dq-hud-bell" type="button" data-notifications-toggle aria-label="Quest notes" aria-expanded="false" title="Quest notes">${icon('bell')}<span class="dq-note-badge" data-note-badge hidden></span></button>
      <button class="dq-hud-settings" type="button" data-nav="profile" aria-label="Profile and settings" title="Profile and settings"${screen==='profile'?' aria-current="page"':''}>${icon('settings')}</button>
    </div>
  </div>`;
}
function rpgPanel({title,iconName='star',content,variant='',footer=''}) {
  return `<section class="dq-rpg-panel ${variant}"><div class="dq-rpg-panel-heading"><span aria-hidden="true">${icon(iconName)}</span><h2>${esc(title)}</h2></div><div class="dq-rpg-panel-body">${content}</div>${footer?`<div class="dq-rpg-panel-footer">${footer}</div>`:''}</section>`;
}
const ELLIE_STATES=Object.freeze({welcome:'welcome',guide:'guide',thinking:'thinking',celebrate:'celebrate',encourage:'encourage'});
function ellieGuide(message, {title='Ellie',variant='',mood='welcome',showHint=false}={}) {
  const state=ELLIE_STATES[mood]||ELLIE_STATES.welcome;
  const aria=model?.newyear?.active?'Ellie, the grey elephant guide with gold bow, teal cape, purple spellbook, star wand and a New Year star headband':'Ellie, the original grey elephant guide with gold bow, teal cape, purple spellbook and star wand';
  return `<div class="dq-ellie-guide ${variant}" data-ellie-state="${state}">
    <div class="dq-ellie-portrait">
      <div class="dq-ellie-character" role="img" aria-label="${aria}"></div>
      <div class="dq-ellie-effects" aria-hidden="true"><span class="dq-ellie-star"></span><span class="dq-ellie-star"></span><span class="dq-ellie-star"></span></div>
    </div>
    <div class="dq-ellie-dialogue"><span class="dq-ellie-name">${esc(title)}</span><p>${esc(message)}</p>
    ${showHint?`<button type="button" class="dq-ellie-hint" data-ellie-tip>${icon('sparkle')} A tip from Ellie</button>`:''}
    </div>
  </div>`;
}
let ellieHintIndex=0;
function availableEllieHints(){
  if(model?.user?.role!=='player'||!model.onboardingComplete)return [];
  const hints=[];
  if(model.newyear?.active&&Array.isArray(model.newyear.hints))hints.push(...model.newyear.hints);
  if(Array.isArray(model.birthday?.hints))hints.push(...model.birthday.hints);
  return hints;
}
function commandCenterScene(p) {
  const hints=availableEllieHints(),newyear=model?.newyear?.active===true,master=model?.user?.role==='master';
  // The scene's one primary action follows the signed-in role: the player starts a session,
  // the Game Master lands on the screen where evidence is reviewed.
  const primary=master
    ?{nav:'master',icon:'master',label:'Review evidence',hint:'Open the Game Master screen'}
    :{nav:'quests',icon:'scroll',label:'Start Study Session',hint:'Continue your adventure'};
  const fallback=newyear?(model.newyear.ellieLine||`Happy New Year, ${p.name}! One small promise for the year ahead.`):`Welcome back, ${p.name}! Every chapter begins with one lesson. Ready for your next adventure?`;
  return `<section class="dq-command-scene" aria-labelledby="dq-command-title">
    <div class="dq-command-scenery" aria-hidden="true"><div class="dq-scenery-depth dq-depth-far"></div><div class="dq-scenery-depth dq-depth-near"></div><div class="dq-lantern-glow"></div><div class="dq-scene-dust dq-scene-dust-a"></div><div class="dq-scene-dust dq-scene-dust-b"></div></div>
    <div class="dq-command-heading"><span>DIPLOMA QUEST</span><h1 id="dq-command-title">Command Center</h1></div>
    ${ellieGuide(hints.length?hints[ellieHintIndex%hints.length]:fallback,{variant:'dq-command-ellie',mood:'welcome',showHint:true})}
    <button type="button" class="dq-command-primary" data-nav="${primary.nav}">
       <span class="dq-command-primary-icon" aria-hidden="true">${icon(primary.icon)}</span><span>${primary.label}<small>${primary.hint}</small></span><span class="dq-command-arrow" aria-hidden="true">→</span>
    </button>
  </section>`;
}
function sceneHeader(){
 const current=sceneFor(screen,PAGE_SCENES,model?.newyear)||PAGE_SCENES.dashboard;
 if(screen==='dashboard'&&model.player)return commandCenterScene(model.player);
 if(screen==='arcade')return '';
 const hints=availableEllieHints();
 const mood=({quests:'guide',map:'thinking',shop:'encourage',import:'thinking',profile:'welcome',master:'guide',users:'thinking'})[screen]||'welcome';
 return `<section class="dq-scene dq-scene-${current.visual}" aria-label="${esc(current.title)}">
   <div class="dq-scene-world" aria-hidden="true"></div>
   <div class="dq-scene-content">
     <span class="dq-scene-eyebrow">${esc(current.eyebrow)}</span>
     <h1>${esc(current.title)}</h1>
     ${ellieGuide(hints.length?hints[ellieHintIndex%hints.length]:current.hint,{variant:'dq-scene-ellie',mood:hints.length?'thinking':mood,showHint:hints.length>0})}
   </div>
 </section>`;
}
function versionChip(){
 const r=model.release||{},web=r.web||{},pub=r.published||{};
 if(!web.versionName)return '';
 // Only a published manifest the server could actually read proves anything about
 // updates: without one the chip states the version and claims nothing else.
 const verified=pub.available&&Number.isInteger(pub.versionCode)&&Number.isInteger(web.versionCode);
 const newer=verified&&pub.versionCode>web.versionCode;
 const label=newer?`Version ${web.versionName} — a newer version (${pub.versionName}) is available`:verified?`Version ${web.versionName} — up to date`:`Version ${web.versionName} — release info unavailable`;
 const body=`${verified?icon(newer?'up':'check'):''}<span>v${esc(web.versionName)}</span>`;
 return newer?`<a class="dq-version-chip is-new" href="${esc(pub.downloadPath||'#')}" download aria-label="${esc(label)}" title="${esc(label)}">${body}</a>`:`<span class="dq-version-chip" aria-label="${esc(label)}" title="${esc(label)}">${body}</span>`;
}
function shell(content){
 // Third column is the short label for the phone tab bar, where the full names do not fit.
 const tabs=[['dashboard','Command Center','Home'],['quests','Quest Board','Quests'],['arcade','Arcade','Arcade'],['map','Chapter Map','Worlds'],['shop','Reward Vault','Vault'],['import','Records & Evidence','Records'],['profile','Profile & Settings','Profile'],['master','Game Master','Master'],['users','Registered Users','Users']];
 const allowed=t=>t[0]==='arcade'?model.user?.role==='player':model.user?.role==='master'||!['master','users'].includes(t[0]);
 const visible=tabs.filter(allowed);
 // The phone bar keeps four primary destinations plus a More sheet; the desktop rail
 // still shows every tab in one column.
 const phonePrimary=new Set(['dashboard','quests','arcade','map']);
 const overflow=visible.filter(([id])=>!phonePrimary.has(id));
 app.innerHTML=`<div class="shell dq-adventure">
   <aside class="sidebar">
     <div class="dq-brand-crest">${icon('scroll')}<span class="dq-brand-title">DIPLOMA<br>QUEST</span><small>THE NEXT CHAPTER</small></div>
     <div class="navs" role="navigation" aria-label="Adventure navigation">
       ${visible.map(([id,label,short])=>`<button type="button" class="nav ${screen===id||(screen==='coursework'&&id==='quests')?'active':''}${phonePrimary.has(id)?'':' nav-overflow'}" data-nav="${id}" title="${label}" ${screen===id?'aria-current="page"':''}>${icon(icons[id])}<span class="nav-label"><span class="nav-wide">${label}</span><span class="nav-compact">${short}</span></span></button>`).join('')}
       <button type="button" class="nav nav-more-toggle" data-nav-more aria-expanded="false" aria-controls="nav-more" title="More destinations">${icon('sparkle')}<span class="nav-label"><span class="nav-wide">More</span><span class="nav-compact">More</span></span></button>
     </div>
     <div class="nav-more" id="nav-more" hidden>${overflow.filter(([id])=>id!=='profile').map(([id,label])=>`<button type="button" class="nav-more-item" data-nav="${id}" ${screen===id?'aria-current="page"':''}>${icon(icons[id])}<span>${label}</span></button>`).join('')}</div>
     <div class="dq-side-banner" aria-hidden="true"><img src="${model?.newyear?.active?'/art/ellie-newyear-welcome.webp':'/art/ellie-welcome.webp'}" alt="" width="64" height="64"><span class="dq-side-banner-label">${icon('sparkle')} Ellie's study nook</span></div>
     <div class="spacer"></div>
     <div class="sidefoot"><button class="btn small" data-intro-replay>Ellie's walkthrough</button>
       <p>Private progress. School credits require evidence review.</p>
       <button class="btn small" data-action="logout">Sign out</button>
     </div>
   </aside>
   <main class="main">${top()}<div class="dq-event-entry" data-event-slot></div>${sceneHeader()}<div class="dq-page-content dq-page-${screen}">${content}</div>
   <div class="footer"><p>Independent educational companion, not affiliated with USCI. Evidence review here is not school-authenticated synchronization.</p>${versionChip()}</div>
   </main>
 </div>`;
}
function authScreen(){
  if(mfaChallenge)return mfaChallengeScreen();
  const init=model.initialized, joining=init&&authMode==="register";
  const formType=!init?"setup":joining?"register":"login";
  const fields=joining?`<label class="field">Invitation code<input name="invite" required autocomplete="off" placeholder="Paste your invitation code"><span class="field-help">The Game Master sent you this code. It works once.</span></label><label class="field">What should we call you?<input name="name" required maxlength="30" autocomplete="nickname" placeholder="Tay"></label>`:"";
  // Signup is the only place the notice has to be accepted explicitly: the server refuses a
  // registration without it, so the box is required rather than pre-ticked.
  const consentField=joining?`<label class="field checkbox"><input type="checkbox" name="acceptPolicy" required><span>I have read the <a href="/privacy" target="_blank" rel="noopener">privacy notice</a> and the <a href="/terms" target="_blank" rel="noopener">terms of use</a>, and I agree to them.</span></label>`:"";
  // A deployed server advertises that first-run setup needs the operator token; a local
  // loopback setup does not, so the field only appears when it will be checked.
  const setupTokenField=!init&&model.setupRequiresToken?`<label class="field">Operator setup token<input name="token" type="password" required autocomplete="off"><span class="field-help">From DQ_SETUP_TOKEN in the deployment environment. Asked once, on the first run.</span></label>`:"";
  app.innerHTML=`<div class="welcome-layout"><section class="welcome-explain"><div class="welcome-guide">${icon("elliehero","guide-elephant")}<div class="welcome-guide-bubble">${model?.newyear?.active?"Happy New Year! I'm Ellie. I'll keep your quest on track.":"Hi! I'm Ellie. I'll keep your quest on track."}</div></div><div class="eyebrow brand-row">${icon("emblem")} DIPLOMA QUEST${model?.newyear?.active?' · NEW YEAR MODE':''}</div><h1>A little progress.<br><span>A big adventure.</span></h1><p>Your personal companion to finishing your high school diploma. Do your real classes in the school portal, then track your effort, build momentum, and earn optional rewards here.</p><div class="intro-benefits"><div><b>01</b> Pick something to study</div><div><b>02</b> Record your study time or practice</div><div><b>03</b> Watch your progress grow</div></div><p class="muted small">No school password needed. No pressure to learn everything today.</p></section><section class="panel auth auth-friendly"><div class="eyebrow">${!init?"GAME MASTER SETUP":joining?"WELCOME, NEW ADVENTURER":"WELCOME BACK"}</div><h2>${!init?"Set up Game Master":joining?"Join your quest":"Sign in"}</h2><p class="muted">${!init?"Create the account that manages rewards.":joining?"This takes about a minute. We will show you around afterwards.":"Your progress will be right where you left it."}</p>${init?`<div class="auth-switch"><button type="button" class="${!joining?"selected":""}" data-auth-mode="login" aria-pressed="${!joining}">Sign in</button><button type="button" class="${joining?"selected":""}" data-auth-mode="register" aria-pressed="${joining}">I am new</button></div>`:""}<form data-form="${formType}" class="friendly-form">${setupTokenField}${fields}<label class="field">${joining?"Choose a username":"Username"}<input name="username" required minlength="3" maxlength="30" pattern="[A-Za-z0-9_.\\-]{3,30}" autocomplete="username" placeholder="3–30 letters, numbers, . _ or -"></label><label class="field">${joining||!init?"Create a password":"Password"}<span class="password-control"><input name="password" type="password" required minlength="12" maxlength="256" autocomplete="${joining||!init?"new-password":"current-password"}" placeholder="${joining||!init?"At least 12 characters":"Your password"}"><button type="button" data-show-password class="show-password">Show</button></span>${joining||!init?`<span class="field-help">A phrase with 12 or more characters works well.</span>`:""}</label>${consentField}<p class="form-feedback" role="alert" aria-live="polite" hidden></p><button class="btn primary auth-submit" type="submit">${!init?"Create account":joining?"Create my account":"Sign in"}</button></form><p class="auth-footnote">Independent of USCI. Actual school credits are reviewed separately.</p>${versionChip()}</section></div>`;
}
// The second step of a two-step sign-in: the password was right and no session exists yet.
function mfaChallengeScreen(){
  app.innerHTML=`<div class="welcome-layout"><section class="welcome-explain"><div class="welcome-guide">${icon("elliehero","guide-elephant")}<div class="welcome-guide-bubble">Almost in! One more code.</div></div><div class="eyebrow brand-row">${icon("emblem")} DIPLOMA QUEST</div><h1>One more<br><span>step inside.</span></h1><p>A second code keeps your record safe even if someone learns your password.</p></section><section class="panel auth auth-friendly"><div class="eyebrow">TWO-STEP SIGN-IN</div><h2>One more code</h2><p class="muted">Type the six-digit code from your authenticator app, or one of the recovery codes you saved.</p><form data-form="login-mfa" class="friendly-form"><label class="field">Code<input name="code" required autocomplete="one-time-code" maxlength="11" placeholder="123456 or ABCDE-FGHIJ"></label><p class="form-feedback" role="alert" aria-live="polite" hidden></p><button class="btn primary auth-submit" type="submit">Continue</button></form><p class="auth-footnote"><button type="button" class="btn small" data-mfa-cancel>Start over</button></p></section></div>`;
}
function offlineScreen(){
  return `<section class="panel dq-offline-panel"><h2>You're offline</h2><p>Quest notes are read-only until the connection returns. Your last synced notes are in the bell.</p><button class="btn primary" type="button" data-offline-retry>Try again</button></section>`;
}
async function finishIntro(startStudy){
  if(!introReplay){try{await api("onboarding/complete",{});model.onboardingComplete=true}catch(e){notify("Could not save your introduction: "+e.message);return}}
  introReplay=false;introPage=0;screen=startStudy?"quests":"dashboard";render();window.scrollTo(0,0);
}
// Activity rows carry internal refs (a focus session is `2026-11-18#1:Classic`, a
// module is `HS002::3` or `HS002::3#review:2026-11-18:1`). The dashboard shows what
// the player did, never the raw ref.
function activityDay(day){
 if(!/^\d{4}-\d{2}-\d{2}$/.test(String(day||'')))return '';
 return new Date(day+'T12:00:00Z').toLocaleDateString('en-US',{month:'short',day:'numeric',timeZone:'UTC'});
}
function activityCourse(id){
 const course=model.curriculum?.find(c=>c.id===id||c.code===id);
 return course?{name:course.name,code:course.code||course.id,modules:course.modules||[]}:null;
}
function activityDetail(a){
 const ref=String(a.ref||'');
 if(a.kind==='focus'){
  const m=/^(\d{4}-\d{2}-\d{2})#\d+:([^:]+)(?::(.+))?$/.exec(ref);
  if(m){const course=m[3]?activityCourse(m[3]):null;return [activityDay(m[1]),m[2],course?.code].filter(Boolean).join(' · ')}
 }
 if(a.kind==='module'){
  const m=/^([^#]+)::(\d+)(?:#review:(\d{4}-\d{2}-\d{2}))?/.exec(ref);
  if(m){const course=activityCourse(m[1]),module=course?.modules[Number(m[2])];const label=course&&module?`${course.code} · ${module.name}`:`Module ${Number(m[2])+1}`;return m[3]?`${activityDay(m[3])} · Review · ${label}`:label}
 }
 if(a.kind==='daily')return `${activityDay(ref.split(':')[1])} · Daily quest`;
 if(a.kind==='weekly')return `${activityDay(ref)} · Mystery vault`;
 if(a.kind==='course')return activityCourse(ref)?.name||'Course completed';
 if(a.kind==='quiz')return 'Module quiz';
 if(a.kind==='raid')return 'Arcade raid';
 if(a.kind==='casino')return 'High Roller spin';
 return 'Recorded activity';
}
function dashboard(){
 const p=model.player;
 if(!p)return rpgPanel({title:'Invite your adventurer',iconName:'scroll',variant:'dq-empty',content:'<p>Create the private invitation before the first chapter can begin.</p>',footer:'<button class="btn primary" data-nav="master">Open Game Master</button>'});
 const xp=p.xp, step=xp%300, recent=(model.activities||[]).slice(0,3);
 const masteredWeek=Number(model.moduleSummary?.mastered_this_week)||0;
 const masteredLine=masteredWeek>0?`<p class="dq-mastered-week" data-mastered-week>You now know: <strong>${masteredWeek}</strong> module${masteredWeek===1?'':'s'} mastered this week.</p>`:'';
 const progressContent=`<div class="dq-progress-identity"><span class="dq-rank-medallion">Lv.<strong>${p.level}</strong></span><div><strong>${esc(p.rank)}</strong><p>Keep earning XP through real study.</p><p class="muted small">${p.nextRank?`Next rank: ${esc(p.nextRank)} at level ${p.nextRankLevel}`:'Highest rank reached'}</p></div></div>
 <div class="dq-progress-meter" role="progressbar" aria-label="XP to next level" aria-valuenow="${step}" aria-valuemin="0" aria-valuemax="300"><span style="width:${Math.floor(step/3)}%"></span></div>
 <div class="dq-progress-measure"><strong>${step} / 300 XP</strong><small>Next level</small></div>
 <div class="dq-progress-total">${icon('quests')} <strong>${xp.toLocaleString('en-US')}</strong> total XP</div>
 ${masteredLine}`;
 const recentContent=recent.length?recent.map(a=>`<div class="dq-activity-entry"><div class="dq-activity-mark">${icon(a.kind==='focus'?'quests':a.kind==='module'?'scroll':a.kind==='weekly'?'shop':'star')}</div><div><strong>${esc(a.kind==='focus'?'Study session':a.kind==='module'?'Companion module':a.kind==='weekly'?'Mystery vault':'Study progress')}</strong><span>${esc(activityDetail(a))}</span></div><span class="dq-activity-check" aria-label="Recorded">✓</span></div>`).join(''):'<p class="dq-empty-history">Your completed study sessions and chapters will appear here.</p>';
 const rewardContent=`<div class="dq-treasure-summary"><div class="dq-coin-list"><div class="dq-coin-total">${icon('coin')}<strong>${p.studyCoins}</strong> <span>study coins</span></div><div class="dq-coin-total">${icon('sparkle')}<strong>${p.arcadeCoins}</strong> <span>arcade coins</span></div></div><div class="dq-treasure-picture" aria-hidden="true"></div></div>
 <div class="dq-fund-status">Current week: <span class="dq-status ${p.regularFunded?'is-funded':'is-unfunded'}">${p.regularFunded?'Funded':'Not funded'}</span></div>`;
 return `<div class="dq-command-panels">
  ${eventBanner()}
  ${lockCard(p)}
  ${renderNewYearCard(model.newyear,{esc,icon})}
 ${rpgPanel({title:'Your Progress',iconName:'trophy',variant:'dq-progress-panel',content:progressContent,footer:'<button class="dq-text-action" data-nav="profile">View your profile →</button>'})}
 ${rpgPanel({title:'Recent Progress',iconName:'scroll',variant:'dq-recent-panel',content:recentContent,footer:'<button class="dq-text-action" data-nav="map">Explore your chapters →</button>'})}
 ${rpgPanel({title:'Your Rewards',iconName:'shop',variant:'dq-reward-panel',content:rewardContent,footer:'<button class="dq-text-action" data-nav="shop">Open Reward Vault →</button>'})}
 </div>`;
}
// The lock page's live activity card, carried onto the dashboard: one glass card with the
// server-owned countdown, the credit bar and the next gate. It is the same layout a player
// sees on the lock screen, so the product reads as one surface across web and phone.
function lockCard(p){
 const total=Math.max(1,(model.curriculum||[]).reduce((sum,course)=>sum+(Number(course.credits)||0),0));
 const credits=Math.max(0,Number(p.credits)||0);
 const percent=Math.max(0,Math.min(100,Math.round(credits/total*100)));
 const gate=p.nextRank?`Next rank: ${p.nextRank} · Level ${p.nextRankLevel}`:'Highest rank reached';
 return `<section class="panel dq-lock-card" aria-labelledby="dq-lock-title">
   <div class="dq-lock-top">
     <span class="dq-lock-badge">${icon('scroll')}<span id="dq-lock-title" data-lock-title>${esc(countdown?.title||'GRADUATION DAY')}</span></span>
     <span class="dq-lock-state" data-lock-state data-mode="${countdown?.live?'live':'cached'}"><i aria-hidden="true"></i><span>${countdown?.live?'LIVE':'CACHED'}</span></span>
   </div>
   <div class="dq-lock-count">
     <div class="dq-lock-days"><strong data-lock-days>---</strong><span data-lock-label>DAYS</span></div>
     <div class="dq-lock-clock" data-lock-clock>--:--:--</div>
   </div>
   <p class="dq-lock-date" data-lock-date>${esc(countdown?.dateLabel||'SYNCING COUNTDOWN')}</p>
   <div class="dq-lock-progress">
     <div class="dq-lock-bar" role="progressbar" aria-label="Credits earned" aria-valuenow="${credits}" aria-valuemin="0" aria-valuemax="${total}"><i style="width:${percent}%"></i></div>
     <p><strong>${credits} / ${total}</strong> credits earned · ${percent}%</p>
   </div>
   <div class="dq-lock-gate">${icon('sparkle')}<span>${esc(gate)}</span></div>
 </section>`;
}
function profileScreen(){
 const p=model.player;
 // The wallpaper generator is a public external page, so it stays reachable before the
 // adventurer registers - the Game Master sets a lock screen up from the web app too.
 if(!p)return `<div class="dq-profile-settings"><section class="panel"><h2>Character not ready</h2><p>The adventurer has not joined yet.</p></section><section class="panel dq-lockscreen-panel"><h2>Lock Screen Wallpaper</h2><p>Take your streak to your phone: the wallpaper keeps today's countdown and Ellie's encouragement in sight.</p>
   <a href="${esc(lockWallpaperUrl())}" target="_blank" rel="noopener" class="dq-lockscreen-link" title="Generate your personalized 1080×1920 mobile countdown lock screen">${icon('sparkle')} Lock Screen Wallpaper ↗</a></section>
  ${securityPanel()}${sessionPanel()}</div>`;
 const avatars=[['🦊','Fox'],['🐉','Dragon'],['🐈','Cat'],['🦄','Unicorn'],['🦉','Owl'],['🐼','Panda'],['🐺','Wolf'],['🦋','Butterfly'],['🐘','Ellie']];
 return `<div class="dq-profile-settings">
   <section class="panel dq-profile-hero">
     <div class="dq-profile-portrait">${avatarSvg(p.avatar)}</div>
     <div><h2>${esc(p.name)}</h2><p class="level">Level ${p.level} · ${esc(p.rank)}</p>
       <p class="muted">${p.xp%300} / 300 XP toward the next level</p>
       <div class="progress goal"><i style="width:${Math.floor((p.xp%300)/3)}%"></i></div>
     </div>
   </section>
   <section class="panel">
     <h2>Character Settings</h2>
     ${model.user.role==='player'? `<form data-form="profile">
       <label class="field">Adventurer name<input name="name" required minlength="1" maxlength="30" value="${esc(p.name)}"></label>
       <label class="field">Choose a character<select name="avatar">${avatars.map(([v,label])=>`<option value="${v}" ${p.avatar===v?'selected':''}>${label}</option>`).join('')}</select></label>
       <button class="btn primary" type="submit">Save character</button>
     </form>`:'<p class="muted">Character changes are available when signed in as the player.</p>'}
   </section>
   ${model.user.role==='player'&&model.gear?`<section class="panel">
     <h2>Loadout</h2>
     <p class="muted small">Cosmetic titles and portrait frames. Earn them from streaks and verified evidence, your Game Master can grant them, or buy arcade pieces with arcade coins at the slots.</p>
     ${['title','frame'].map(kind=>`<div class="section">${kind==='title'?'Title':'Portrait frame'}</div><div class="loot">${(model.gear.items||[]).filter(g=>g.kind===kind).map(g=>`<div class="record row between"><div><b>${esc(g.label)}</b><br><span class="muted small">${esc(g.desc)}${!g.unlocked&&g.price>0?` · ${g.price} arcade coins`:''}</span></div>${g.unlocked?`<button class="btn small ${model.gear.loadout?.[kind]===g.id?'':'mint'}" data-gear="${kind}:${g.id}" ${model.gear.loadout?.[kind]===g.id?'disabled':''}>${model.gear.loadout?.[kind]===g.id?'Equipped':'Equip'}</button>`:g.price>0?`<button class="btn small mint" data-gear-buy="${g.id}" ${(model.player?.arcadeCoins||0)<g.price?'disabled':''}>Buy · ${g.price}</button>`:'<span class="pill">Locked</span>'}</div>`).join('')}</div>`).join('')}
   </section>`:''}
   ${model.powers?`<section class="panel">
     <h2>Active powers</h2>
     ${(model.powers.active||[]).length?model.powers.active.map(pw=>`<div class="record row between"><div><b>${esc(pw.label)}</b><br><span class="muted small">${esc(pw.detail)}${pw.note?' · '+esc(pw.note):''}</span></div><span class="pill good">until ${esc(new Date(pw.expiresAt).toLocaleString([],{year:'numeric',month:'short',day:'numeric',hour:'numeric',minute:'2-digit'}))}</span></div>`).join(''):'<p class="muted">No powers active right now.</p>'}
   </section>`:''}
   <section class="panel dq-ellie-gallery-panel"><h2>Meet Ellie</h2><p>She has a different expression for each part of your adventure. Say hello!</p>
     <div class="dq-ellie-gallery" data-ellie-state="welcome">
       <div class="dq-ellie-character" role="img" aria-label="Ellie greeting you with her magical wand"></div>
       <p class="dq-ellie-gallery-caption" aria-live="polite">Welcome to your adventure!</p>
     </div>
     <div class="dq-ellie-gallery-actions" role="group" aria-label="Choose how Ellie reacts">
       ${[['welcome','Hello'],['guide','Guide'],['thinking','Thinking'],['celebrate','Celebrate'],['encourage','Encourage']].map(([state,label])=>`<button type="button" class="dq-ellie-gallery-choice" data-ellie-preview="${state}" aria-pressed="${state==='welcome'}">${label}</button>`).join('')}
     </div>
   </section>
   <section class="panel dq-tour-again"><h2>Ellie's Field Guide</h2><p>Want to revisit the controls and your first steps? Ellie will walk you through the adventure again.</p>
   <button type="button" class="btn gold" data-intro-replay>Replay walkthrough</button></section>
   <section class="panel dq-lockscreen-panel"><h2>Lock Screen Wallpaper</h2><p>Take your streak to your phone: the wallpaper keeps today's countdown and Ellie's encouragement in sight.</p>
   <a href="${esc(lockWallpaperUrl())}" target="_blank" rel="noopener" class="dq-lockscreen-link" title="Generate your personalized 1080×1920 mobile countdown lock screen">${icon('sparkle')} Lock Screen Wallpaper ↗</a></section>
   <details class="dq-fold" data-fold="privacy" ${openFolds.has('privacy')?'open':''}>
     <summary>Privacy &amp; data</summary>
     ${consentPanel()}
     ${dataPanel()}
     <section class="panel"><h2>Privacy & Learning</h2><p>Academic records are manually reviewed in this companion app. USCI remains the authority for official course credits.</p><button class="btn" data-nav="import">Review evidence</button></section>
   </details>
   <details class="dq-fold" data-fold="notes" ${openFolds.has('notes')?'open':''}>
     <summary>Quest Notes</summary>
     ${noteSettingsPanel()}
   </details>
   <details class="dq-fold" data-fold="session" ${openFolds.has('session')?'open':''}>
     <summary>Session</summary>
     ${securityPanel()}
     ${sessionPanel()}
   </details>
 </div>`;
}
// Self-service export and deletion: the two rights the notice promises, next to the consent
// toggles that control what is collected in the first place.
function dataPanel(){
 if(model.user.role!=='player')return '';
 const policy=model.policy||{};
 return `<section class="panel dq-data">
   <h2>Privacy & data</h2>
   <p class="muted small">Read the <a href="/privacy" target="_blank" rel="noopener">privacy notice</a> and the <a href="/terms" target="_blank" rel="noopener">terms of use</a>. Current version ${esc(String(policy.version||1))}.</p>
   ${policy.accepted?'<p class="muted small">You accepted this version.</p>':'<p class="muted small">This account has not accepted the current version yet.</p><button class="btn gold" type="button" data-accept-policy>Accept the notice and terms</button>'}
   <p class="muted small">Export takes everything: your records and the evidence you uploaded, as one zip.</p>
   <button class="btn" type="button" data-export-data>Export my data</button>
   <form data-form="change-password" class="dq-password-form">
     <h3>Change password</h3>
     <p class="muted small">If your password is ever at risk, change it here. Every other signed-in device is signed out; this one stays signed in.</p>
     <label class="field">Current password<input name="current" type="password" required autocomplete="current-password"></label>
     <label class="field">New password<input name="new" type="password" required minlength="12" maxlength="256" autocomplete="new-password"></label>
     <label class="field">Confirm new password<input name="confirm" type="password" required minlength="12" maxlength="256" autocomplete="new-password"></label>
     <button class="btn" type="submit">Change password</button>
   </form>
   <form data-form="delete-account" class="dq-danger-zone">
     <h3>Delete my account</h3>
     <p class="muted small">This removes your account, progress, drafts and evidence, and cannot be undone. Backups age out within about two weeks.</p>
     <label class="field">Your password<input name="password" type="password" required autocomplete="current-password"></label>
     <label class="field">Type DELETE to confirm<input name="confirm" required pattern="DELETE" placeholder="DELETE" autocomplete="off"></label>
     <button class="btn" type="submit">Delete my account</button>
   </form>
 </section>`;
}
// Consent is per data category and recorded on the server with the copy the player agreed to.
// Withdrawing one stops new writes; it never hides or keeps what is already stored.
function consentPanel(){
 const rows=model.consent||[];
 if(!rows.length)return '';
 return `<section class="panel dq-consent"><h2>Privacy & consent</h2>
   <p class="muted small">You choose what this app may read or store. Turning one off stops new writes; it never hides or keeps what you already stored.</p>
   ${rows.map(r=>`<div class="row between dq-consent-row"><div><strong>${esc(r.label)}</strong><p class="muted small">${esc(r.detail)}</p>${r.enforced?'<p class="tiny">Required before saving a draft.</p>':''}</div><button type="button" class="btn small ${r.granted?'primary':''}" data-consent="${esc(r.key)}" aria-pressed="${r.granted}">${r.granted?'Allowed':'Off'}</button></div>`).join('')}
   <p class="muted small">There is no USCI connection in this app: nothing is read from the school and nothing is submitted to it.</p></section>`;
}
// Opt-out is enforced on the server at produce time, so a kind switched off here stays
// quiet on every device - Android and iOS need no setting of their own.
const NOTE_KIND_LABELS={
 'week-funded':'A week is funded','evidence-accepted':'Evidence accepted','evidence-rejected':'Evidence needs another look',
 'schedule-verified':'Schedule verified','schedule-flagged':'Schedule flagged','reward-redeemed':'A reward was picked',
 'reward-fulfilled':'Reward delivered','milestone-reached':'Milestone reached','birthday-claimed':'Birthday present opened',
 'birthday-wish':'Birthday wish written','weekly-goal-partial':'Weekly contract paid in part'};
function noteSettingsPanel(){
 const prefs=model.notifications?.prefs||{};
 return `<section class="panel dq-note-settings"><h2>Quest Notes</h2><p class="muted small">One quiet inbox for every device. Turn off the notes you never want to see; the event itself still happens.</p>
   <div class="dq-note-prefs">${Object.entries(NOTE_KIND_LABELS).map(([kind,label])=>{const on=prefs[kind]!==false;return `<div class="row between"><span>${esc(label)}</span><button type="button" class="btn small ${on?'primary':''}" data-note-pref="${kind}" aria-pressed="${on}">${on?'On':'Off'}</button></div>`}).join('')}</div>
   <p class="muted small">Notes never arrive between 9:30 pm and 7:00 am New York time; they wait for your first morning sync.</p></section>`;
}
// Two-step sign-in: enrolling shows the secret once, confirming returns the recovery codes
// once, and turning it off needs the password and a live code. The server owns every step.
function securityPanel(){
 const mfa=model.user?.mfa||{};
 if(mfaEnroll)return `<section class="panel dq-mfa"><h2>Two-step sign-in</h2>
   <p class="muted small">Add this account to your authenticator app with the key below, then type the six-digit code it shows. Nothing changes until that code is confirmed.</p>
   <p class="dq-mfa-secret"><code>${esc(mfaEnroll.secret)}</code></p>
   <p class="muted small"><a href="${esc(mfaEnroll.otpauth)}">Open in your authenticator app</a> (if this device has one).</p>
   <form data-form="mfa-confirm"><label class="field">Code from the app<input name="code" required autocomplete="one-time-code" inputmode="numeric" maxlength="6" pattern="[0-9]{6}"></label><button class="btn primary" type="submit">Turn on two-step sign-in</button></form>
   <button type="button" class="btn small" data-mfa-cancel>Cancel</button></section>`;
 if(mfa.enabled)return `<section class="panel dq-mfa"><h2>Two-step sign-in</h2>
   <p class="muted small">On. Signing in needs your password and a code from your authenticator app. ${mfa.recoveryRemaining} recovery code${mfa.recoveryRemaining===1?'':'s'} left; each one works once.</p>
   <form data-form="mfa-disable"><h3>Turn it off</h3><p class="muted small">Needs your password and a current code. Every other device is signed out.</p>
   <label class="field">Password<input name="password" type="password" required autocomplete="current-password"></label>
   <label class="field">Code<input name="code" required autocomplete="one-time-code" maxlength="11" placeholder="123456 or ABCDE-FGHIJ"></label>
   <button class="btn" type="submit">Turn off two-step sign-in</button></form></section>`;
 return `<section class="panel dq-mfa"><h2>Two-step sign-in</h2>
   <p class="muted small">Off. A code from an authenticator app on your phone, on top of your password, keeps your record safe if the password is ever leaked. You will get ten recovery codes to save.</p>
   <form data-form="mfa-enroll"><label class="field">Your password<input name="password" type="password" required autocomplete="current-password"></label><button class="btn primary" type="submit">Set up two-step sign-in</button></form></section>`;
}
function recoveryPopup(codes){
 mfaRecovery=codes;
 popup('Two-step sign-in is on',`<p>Save these recovery codes somewhere safe. Each one signs you in once if you lose your phone. They are shown only now.</p><ol class="dq-recovery-codes">${codes.map(code=>`<li><code>${esc(code)}</code></li>`).join('')}</ol><button class="btn" type="button" data-mfa-download>Download the codes</button>`,'shield');
}
// Phones hide the sidebar footer, so the account actions live on the profile screen.
function sessionPanel(){
 return `<section class="panel dq-session-panel"><h2>Session</h2><p class="muted small">Signed in as ${esc(model.user?.username||'this device')}. Progress and rewards stay on this server, not on the device.</p><button type="button" class="btn" data-action="logout">Sign out</button></section>`;
}
// The board's one-line objective is the server's own ranked target; the client never
// re-ranks modules. Study coins are the only funding-gated reward, so a session that has
// not started yet reads "funded-session not started" - never "unfunded session".
function nextStepLine(){
  const t=model?.next_study_target;
  if(!t)return '';
  const where=`${esc(t.course_id)} · Module ${Number(t.index)+1}: ${esc(t.name)}`;
  const state=t.type==='review'?esc(t.reason||'Due for spaced-repetition review'):'funded-session not started';
  return `<p class="notice dq-next-step" data-next-step><b>Next step:</b> ${t.type==='review'?'review ':''}${where} — ${state}</p>`;
}
function quests(){
  const p=model.player;
  if(!p)return '<div class="notice">A player must register first.</div>';
  const newyear=model?.newyear?.active===true;
  const today=model.today;
  const studied=model.activities.filter(a=>a.kind==='focus'&&a.ref.startsWith(today)).length;
  const days=new Set(model.weeklyDays||[]);
  const streak=model.streak||{};
  const preset=FOCUS_PRESETS[focusPreset]||FOCUS_PRESETS.classic;
  return `<div class="quest-quiet">
    ${nextStepLine()}
    ${eventBanner()}
    ${newyear?`<div class="notice dq-newyear-notice" role="status"><b>${icon('sparkle')} New Year Mode is on</b> — ${esc(model.newyear.tagline||'One small promise for the year ahead.')}${model.newyear.daysLeft?` · ${model.newyear.daysLeft} day${model.newyear.daysLeft===1?'':'s'} left`:''}</div>`:''}
    <div class="quest-welcome"><div><span class="eyebrow">${newyear?'A FRESH STEP FOR THE NEW YEAR':'YOUR NEXT STEP'}</span><h2>${newyear?'One small promise for the year ahead.':'A little progress today is enough.'}</h2><p>${newyear?'Choose a real lesson from your school portal, then come back and record it. Small steps count double at the start of a year.':"Choose a real lesson from your school portal. When you've finished studying, record your session here."}</p></div></div>
    ${!p.regularFunded?'<div class="notice warnNotice"><b>This week is not funded yet.</b> XP still counts, but coins will be zero until the Game Master funds the week.</div>':''}
    ${dailyQuestCard()}
    ${weeklyGoalCard()}
    ${model.user.role==='player'?battleCard():''}
    ${model.user.role==='player'?dailyBattleCard():''}
    ${model.user.role==='player'?`<section class="panel dq-coursework-entry"><div class="row between"><div><span class="eyebrow">YOUR OWN WORK</span><h3>Coursework drafts</h3><p class="muted small">Write an answer here and finish it on any device. Nothing is submitted for you.</p></div><button class="btn small" data-nav="coursework">Open drafts</button></div></section>`:''}
    <section class="quest-main panel">
      <span class="eyebrow">TODAY'S QUEST</span>
      <h2>One focused study session</h2>
      <p>Recall what you know, learn something new, practice, then correct what you missed.</p>
      <div class="row quest-presets">${Object.entries(FOCUS_PRESETS).map(([key,p])=>`<button class="btn small quest-preset ${focusPreset===key?'primary':''}" data-focus-preset="${key}"><span>${p.label}</span><small>${p.xp} XP · ${p.coins} coins · ${p.spins} tickets</small></button>`).join('')}</div>
      <label class="field">Course (optional — links the session to its world's study trail; sealed regions join the list as credits unseal them)<select data-focus-course><option value="">No course</option>${(model.curriculum||[]).filter(courseUnsealed).map(c=>`<option value="${esc(c.id)}" ${focusCourseAllowed()===c.id?'selected':''}>${esc(c.code)} · ${esc(c.name)}</option>`).join('')}</select></label>
      <div class="quest-main-foot">
        <div class="quest-action-row">${focusSession?`<span class="pill" data-focus-countdown>${focusRemainingLabel()}</span><button class="btn primary" data-focus-finish ${focusServerRemaining()>0?'disabled':''}>Finish ${esc(FOCUS_PRESETS[focusSession.preset]?.label||'timed')} session</button><button class="btn small" type="button" data-focus-pause>${focusPaused()?'Resume timer':'Pause timer'}</button><button class="btn small" type="button" data-focus-cancel>Cancel timer</button>`:`<button class="btn primary" data-focus-start ${studied>=2?'disabled':''}>Start ${preset.minutes}-minute timer</button>`}<button class="btn small" data-action="focus" ${studied>=2?'disabled':''}>Record an offline session</button></div>
        <div class="quest-meta-row"><span class="pill">${studied}/2 rewarded sessions today</span><span class="pill${streak.streakAtRisk?' warn':''}">${streak.current||0}-day streak${streak.best?` · best ${streak.best}`:''}${streak.streakAtRisk?' · at risk':''}${streak.shields?` · ${streak.shields} shield${streak.shields===1?'':'s'}`:''}</span>${streak.repair&&model.user.role==='player'?`<button class="btn small" data-streak-repair ${!streak.repair.available||p.studyCoins<streak.repair.cost?'disabled':''} title="${streak.repair.available?'':'Repair limit reached for this best streak'}">Repair streak · ${streak.repair.cost} study coins</button>`:''}</div>
      </div>
      <p class="quest-assurance">The timer is checked against the server clock. Record an offline session only when you studied away from this device.</p>
    </section>
    ${(model.reviewQueue||[]).length?`<section class="panel quest-review"><span class="eyebrow">SPACED REVIEW</span><h3>${model.reviewQueue.length} module${model.reviewQueue.length===1?'':'s'} due</h3><p class="muted small">A short review after seven days keeps it in memory. Reviews pay +15 XP.</p>${model.reviewQueue.slice(0,3).map(q=>`<div class="row between"><span>${esc(q.course_id)} · ${esc(q.name)} <span class="muted small">${q.days_since}d</span></span><button class="btn small" data-module="${q.course_id}:${q.index}">Review</button></div>`).join('')}</section>`:''}
    <section class="quest-next" aria-label="Other things to explore">
      <div class="quest-progress"><span class="eyebrow">THIS WEEK</span><strong>${days.size} of 4 study days</strong><div class="progress goal"><i style="width:${Math.min(100,days.size/4*100)}%"></i></div><span class="muted small">A mystery reward unlocks after four separate study days.</span><button class="btn small" data-action="weekly" ${days.size<4?'disabled':''}>Open weekly vault</button></div>
      <div class="quest-explore"><span class="eyebrow">WHEN YOU'RE READY</span><h3>Explore your chapters</h3><p>Pick a companion module without changing anything in your school portal.</p><button class="btn small" data-nav="map">See the Adventure Map</button></div>
    </section>
  </div>`;
}
function dailyQuestCard(){
  const q=model.dailyQuest;if(!q)return '';
  const pct=Math.round(Math.min(1,q.progress/q.target)*100);
  const hint=(q.id==='quiz'||q.id==='ask')&&q.progress<q.target?' Open any module in a chapter and use Ask Ellie or Quiz me.':'';
  return `<section class="panel quest-daily" aria-labelledby="dq-daily-title"><div class="row between"><div><span class="eyebrow">DAILY QUEST</span><h3 id="dq-daily-title">${esc(q.label)}</h3><p class="muted small">A fresh objective every day. 20 XP and no coins, so it never touches the weekly budget.${hint}</p></div><span class="pill ${q.claimed?'good':''}">${q.claimed?'✓ Claimed':'+20 XP'}</span></div><div class="progress goal" role="progressbar" aria-label="Daily quest progress" aria-valuemin="0" aria-valuemax="${q.target}" aria-valuenow="${q.progress}"><i style="width:${pct}%"></i></div><div class="row between"><span class="pill">${q.progress}/${q.target}</span>${q.claimed?'<span class="muted small">Come back tomorrow for a new one.</span>':`<button class="btn primary small" data-daily-claim ${q.progress<q.target?'disabled':''}>Claim +20 XP</button>`}</div></section>`;
}
function weeklyGoalCard(){
  const g=model.weeklyGoal;if(!g?.set||model.user?.role!=='player')return '';
  const pct=Math.min(100,Math.round(g.progress/g.targetXp*100));
  const outstanding=Math.max(0,(g.bonusCoins||0)-(g.paidCoins||0));
  const carried=Math.max(0,g.carriedCoins||0);
  const done=g.claimed&&outstanding<=0&&carried<=0;
  const claimable=outstanding>0&&(g.complete||g.paidCoins>0);
  const pill=done?'✓ Claimed':carried>0?`${carried} carried`:(claimable?(g.paidCoins>0?`${outstanding} left`:'Ready'):`${g.progress}/${g.targetXp} XP`);
  return `<section class="panel quest-weekly-goal" aria-labelledby="dq-goal-title"><div class="row between"><div><span class="eyebrow">WEEKLY CONTRACT</span><h3 id="dq-goal-title">${g.targetXp} XP this week</h3><p class="muted small">Set by your Game Master. Reach it for ${g.bonusCoins} bonus coins.${carried>0?` ${carried} bonus coins from an earlier week are still owed.`:''}</p></div><span class="pill ${done?'good':''}">${pill}</span></div><div class="progress goal" role="progressbar" aria-label="Weekly goal progress" aria-valuemin="0" aria-valuemax="${g.targetXp}" aria-valuenow="${g.progress}"><i style="width:${pct}%"></i></div><div class="row between"><span class="pill">${g.progress}/${g.targetXp} XP</span>${done?'<span class="muted small">See you next week.</span>':`<button class="btn primary small" data-weekly-goal-claim ${!claimable&&carried<=0?'disabled':''}>${carried>0?`Claim ${carried} carried`:(g.paidCoins>0?`Claim ${outstanding} remaining`:`Claim ${g.bonusCoins} coins`)}</button>`}</div></section>`;
}
// Results review (Q1): a scored payload carries each question's correctIndex, so one list
// renders both an Ellie quiz and a review battle. Each option is marked as the player's pick
// and/or the correct answer; the explanation is the server's own copy.
function resultsList(questions,answers,results){
  const rows=(questions||[]).map((q,i)=>{
    const res=(results||[])[i]||{};
    const chosen=Number.isInteger(answers?.[i])?answers[i]:null;
    const correct=Number.isInteger(res.correctIndex)?res.correctIndex:null;
    const options=(q.options||[]).map((o,oi)=>{
      const marks=[];
      if(oi===correct)marks.push('<span class="pill good">correct</span>');
      if(oi===chosen)marks.push(`<span class="pill ${res.correct?'good':'warn'}">your answer</span>`);
      return `<li>${esc(o)}${marks.length?' '+marks.join(' '):''}</li>`;
    }).join('');
    return `<li data-result-row><b>${res.correct?'✓':'✗'} ${esc(q.question)}</b><ul>${options}</ul>${res.explanation?`<span class="muted small">${esc(res.explanation)}</span>`:''}</li>`;
  }).join('');
  return `<ol class="dq-ellie-results" data-results-list>${rows}</ol>`;
}
function battleCard(){
  if(battle)return battlePanel();
  if(battleResult)return battleResultPanel();
  const sets=model.reviewSets||[];if(!sets.length)return '';
  const due=sets.filter(s=>s.due).length;
  return `<section class="panel quest-battle" aria-labelledby="dq-battle-title"><span class="eyebrow">REVIEW BATTLE</span><h3 id="dq-battle-title">${due?`${due} module${due===1?'':'s'} due for review`:'Practice sets ready'}</h3><p class="muted small">Three-question reviews drawn from your spaced-repetition queue. Each set battles once a day; the server picks a due module first.</p>${due?'<div class="row"><button class="btn small primary" data-battle-auto>Battle a due set</button></div>':''}<div class="row">${sets.map(s=>`<button class="btn small ${s.due?'primary':''}" data-battle-set="${esc(s.id)}" ${s.battledToday?'disabled':''}>${esc(s.title)}${s.due?' · due':''}${s.battledToday?' · done':''}</button>`).join('')}</div></section>`;
}
function battlePanel(){
  const b=battle;if(!b?.questions)return '';
  return `<section class="panel quest-battle" aria-labelledby="dq-battle-title"><span class="eyebrow">REVIEW BATTLE</span><h3 id="dq-battle-title">${esc(b.title)} — ${esc(b.module||b.courseName||'')}</h3>${b.questions.map((q,qi)=>`<div class="battle-q"><p><b>${qi+1}.</b> ${esc(q.question)}</p><div class="row">${q.options.map((o,oi)=>`<button class="btn small ${b.answers?.[qi]===oi?'primary':''}" data-battle-opt="${qi}:${oi}">${esc(o)}</button>`).join('')}</div></div>`).join('')}<div class="row"><button class="btn primary" data-battle-submit ${(b.answers||[]).some(a=>a==null)?'disabled':''}>Submit answers</button><button class="btn small" data-battle-cancel>Back</button></div></section>`;
}
function battleResultPanel(){
  const r=battleResult;if(!r)return '';
  return `<section class="panel quest-battle" data-battle-results aria-labelledby="dq-battle-title"><span class="eyebrow">REVIEW BATTLE</span><h3 id="dq-battle-title">${esc(r.title||r.module||'Review battle')} — ${r.score}/${r.total} correct</h3><p class="muted small">+${r.xp} XP · +${r.coins} arcade coins</p>${resultsList(r.questions,r.answers,r.results)}<div class="row"><button class="btn small" data-battle-result-close>Done</button></div></section>`;
}
async function startBattle(setId){try{battleResult=null;battle={...(await api('battle/start',{set_id:setId})),answers:Array(3).fill(null)};render()}catch(ex){notify(ex.message)}}
async function submitBattle(){try{const r=await api('battle/answer',{set_id:battle.setId,version:battle.version,answers:battle.answers});battleResult={...r,title:battle.title,questions:battle.questions,answers:battle.answers};battle=null;await refresh();popup(r.score===r.total?'Flawless victory!':'Battle complete!',`<p>${r.score}/${r.total} correct on ${esc(r.module||'review')} · +${r.xp} XP · +${r.coins} arcade coins</p>`,'star')}catch(ex){notify(ex.message)}}
function eventEffects(e){
  const parts=[`casino ×${e.casinoMult||1}`,`daily quest +${e.questBonus||0} XP`];
  if(e.vaultMult>1)parts.push(`vault ×${e.vaultMult}`);
  if(e.jackpotFloor>0)parts.push(`jackpot floor ${e.jackpotFloor}`);
  if(e.spotlightMachine)parts.push(`spotlight ${e.spotlightMachineName||e.spotlightMachine}${e.spotlightXp>0?` +${e.spotlightXp} XP`:''}`);
  if(e.cacheMult>1)parts.push(`coin cache ×${e.cacheMult}`);
  if(e.cosmetic){const gear=(model.gear?.items||[]).find(g=>g.id===e.cosmetic);parts.push(gear?`${gear.kind}: ${gear.label}`:'limited cosmetic')}
  return parts.join(' · ');
}
function eventRemainingLabel(){
  const e=model.event;if(!e)return '';
  const left=Date.parse(e.endsAt)-Date.now();
  if(!Number.isFinite(left)||left<=0)return 'ending now';
  const minutes=Math.floor(left/60000),days=Math.floor(minutes/1440),hours=Math.floor((minutes%1440)/60),mins=minutes%60;
  if(days>0)return `${days}d ${hours}h left`;
  if(hours>0)return `${hours}h ${mins}m left`;
  return `${Math.max(1,mins)}m left`;
}
function eventBanner(){
  const e=model.event;if(!e)return '';
  return `<div class="notice event-banner" role="status"><b>Ellie event: ${esc(e.name)}</b> — ends ${esc(new Date(e.endsAt).toLocaleString())} (<span data-event-left>${esc(eventRemainingLabel())}</span>) · ${esc(eventEffects(e))}</div>`;
}
function dailyBattleCard(){
  const db=model.dailyBattle;if(!db)return '';
  const scored=db.done?db.result:(dailyScored?.day===db.day?dailyScored.result:null);
  // An unseeded pool is not a feature the player can act on: render no panel at all
  // rather than a grey card that reads like a broken or coming-soon screen.
  if(!db.available)return '';
  if(scored)return `<section class="panel quest-battle" aria-labelledby="dq-daily-battle-title"><span class="eyebrow">DAILY BATTLE</span><h3 id="dq-daily-battle-title">Today's battle is scored</h3><p class="muted small">${scored.score}/${scored.total} correct · +${scored.xp} XP · +${scored.coins} arcade coins. A fresh seeded set arrives with the next New York day.</p></section>`;
  if(!dailyAnswers||dailyAnswers.day!==db.day||dailyAnswers.version!==db.version)dailyAnswers={day:db.day,version:db.version,answers:Array(db.questions.length).fill(null)};
  return `<section class="panel quest-battle" aria-labelledby="dq-daily-battle-title"><span class="eyebrow">DAILY BATTLE</span><h3 id="dq-daily-battle-title">The same five questions for everyone today</h3><p class="muted small">Seeded daily from the shared review pool — one scored attempt per day, checked entirely on the server.</p>${db.questions.map((q,qi)=>`<div class="battle-q"><p><b>${qi+1}.</b> ${esc(q.question)}</p><div class="row">${q.options.map((o,oi)=>`<button class="btn small ${dailyAnswers.answers[qi]===oi?'primary':''}" data-daily-opt="${qi}:${oi}">${esc(o)}</button>`).join('')}</div></div>`).join('')}<div class="row"><button class="btn primary" data-daily-submit ${dailyAnswers.answers.some(a=>a==null)?'disabled':''}>Submit answers</button></div></section>`;
}
async function submitDailyBattle(){try{const db=model.dailyBattle;const r=await api('daily-battle/answer',{version:db.version,answers:dailyAnswers.answers});dailyScored={day:db.day,result:r};dailyAnswers=null;await refresh();popup(r.score===r.total?'Flawless victory!':'Daily battle complete!',`<p>${r.score}/${r.total} correct · +${r.xp} XP · +${r.coins} arcade coins</p>`,'star')}catch(ex){notify(ex.message)}}
// Pause holds the displayed countdown only: the server block keeps its own clock, so finishing
// after a pause still pays. Resuming re-anchors the display to the frozen remainder, matching
// the Android timer's pause/resume.
function focusPaused(){return !!(focusSession&&focusSession.pausedLeft!=null)}
function focusRemaining(){if(!focusSession)return 0;if(focusPaused())return Math.max(0,focusSession.pausedLeft);return Math.max(0,Math.ceil((Date.parse(focusSession.endsAt)-Date.now())/1000))}
// Finish readiness follows the server's wall clock, not the frozen display: serverEndsAt keeps
// the real deadline because resume re-anchors endsAt for the display, and without it the check
// would stay disabled for the whole frozen remainder even though the block already elapsed.
function focusServerRemaining(){if(!focusSession)return 0;return Math.max(0,Math.ceil((Date.parse(focusSession.serverEndsAt||focusSession.endsAt)-Date.now())/1000))}
function pauseFocus(){if(!focusSession||focusPaused())return;focusSession.pausedLeft=focusRemaining();focusSession.pausedAt=new Date().toISOString();saveFocusSession(focusSession);render()}
function resumeFocus(){if(!focusPaused())return;const left=focusSession.pausedLeft;focusSession.serverEndsAt=focusSession.serverEndsAt||focusSession.endsAt;focusSession.endsAt=new Date(Date.now()+left*1000).toISOString();focusSession.resumedAt=new Date().toISOString();focusSession.pausedLeft=null;focusSession.pausedAt=null;saveFocusSession(focusSession);render()}
function focusRemainingLabel(){const left=focusRemaining();if(!left)return focusPaused()?'Paused':'Ready to finish';const m=Math.floor(left/60),s=left%60;return `${m}:${String(s).padStart(2,'0')} left${focusPaused()?' · paused':''}`}
function moduleState(courseId,index){return model.modules?.[`${courseId}::${index}`]||null}
function moduleUi(courseId,index){const state=moduleState(courseId,index);if(!state)return {badge:'Available',badgeClass:'',button:'Mark practiced · +40 XP',disabled:false};if(state.state==='mastered')return {badge:'★ Mastered',badgeClass:'good',button:'Mastered',disabled:true};const due=(state.daysSince??0)>=7;return {badge:due?'Review due':state.state==='reviewed'?'✓ Reviewed':'✓ Practiced',badgeClass:due?'warn':'good',button:due?'Review · +15 XP':`Practiced ${state.daysSince??0}d ago`,disabled:!due}}
// Ellie on the web: the same /api/study/* routes the native apps call. Ask answers a question
// in the module's context; Quiz generates three questions server-side, scores them once and
// masters the module on a perfect score. The model key and answers never reach the client.
function openEllieAsk(key){ellieStudy={key,mode:'ask',loading:false,question:'',answer:'',remaining:null,error:''};render()}
async function openEllieQuiz(key){
  if(ellieStudy?.key===key&&ellieStudy.mode==='quiz'&&ellieStudy.quiz&&!ellieStudy.result){render();return}
  const [course_id,index]=key.split(':');
  ellieStudy={key,mode:'quiz',loading:true,quiz:null,answers:[],result:null,error:''};
  render();
  try{
    const r=await api('study/quiz',{course_id,index:Number(index)});
    if(ellieStudy?.key!==key)return;
    ellieStudy.quiz={id:r.quiz_id,total:r.total,questions:r.questions||[]};
    ellieStudy.answers=Array((r.questions||[]).length).fill(null);
    ellieStudy.loading=false;
  }catch(ex){if(ellieStudy?.key===key){ellieStudy.loading=false;ellieStudy.error=ex.message}notify(ex.message)}
  render();
}
async function submitEllieQuiz(){
  const s=ellieStudy;if(!s?.quiz||s.loading)return;
  if(s.answers.some(a=>a==null)){notify('Answer every question first');return}
  s.loading=true;s.error='';render();
  try{
    const r=await api('study/quiz/score',{quiz_id:s.quiz.id,answers:s.answers});
    s.result=r;s.loading=false;
    await refresh();
    popup(r.score===r.total?'Module mastered!':'Quiz complete',`<p>${r.score}/${r.total} correct · +${r.xp} XP · +${r.coins} coins${r.mastered?' · ★ Mastered':''}</p>`,'star');
  }catch(ex){s.loading=false;s.error=ex.message;notify(ex.message)}
  render();
}
function ellieStudyPanel(course,m){
  const s=ellieStudy;if(!s||s.key!==`${course.id}:${m.index}`)return '';
  const close='<button class="btn small" type="button" data-ellie-close>Close</button>';
  if(s.mode==='ask')return `<div class="dq-ellie-study" data-ellie-panel aria-label="Ask Ellie about ${esc(m.name)}">
      <span class="eyebrow">ASK ELLIE</span>
      <form data-form="ellie-ask"><input type="hidden" name="course_id" value="${esc(course.id)}"><input type="hidden" name="index" value="${m.index}">
        <label class="field">Your question about ${esc(m.name)}<input name="question" maxlength="600" required placeholder="What should I understand here?" value="${esc(s.question||'')}" ${s.loading?'disabled':''}></label>
        <div class="row"><button class="btn small primary" type="submit" ${s.loading?'disabled':''}>${s.loading?'Asking Ellie…':'Ask Ellie'}</button>${close}</div>
      </form>
      ${s.answer?`<div class="dq-ellie-answer" role="status"><span class="eyebrow">ELLIE SAYS</span><p>${esc(s.answer)}</p>${s.remaining!=null?`<p class="muted small">${s.remaining} Ellie question${s.remaining===1?'':'s'} left today.</p>`:''}</div>`:''}
      ${s.error?`<p class="muted small" role="alert">${esc(s.error)}</p>`:''}
    </div>`;
  if(s.result){
    const r=s.result;
    return `<div class="dq-ellie-study" data-ellie-panel aria-label="Ellie quiz result"><span class="eyebrow">ELLIE'S QUIZ</span>
      <h4>${r.score}/${r.total} correct${r.mastered?' · ★ Mastered':''}</h4>
      <p>+${r.xp} XP · +${r.coins} coins</p>
      ${resultsList(s.quiz?.questions,s.answers,r.results)}
      <div class="row">${close}</div></div>`;
  }
  if(!s.quiz)return `<div class="dq-ellie-study" data-ellie-panel><p class="muted small">${s.loading?'Ellie is writing three questions…':''}</p>${s.error?`<p class="muted small" role="alert">${esc(s.error)}</p>`:''}<div class="row">${close}</div></div>`;
  const answers=s.answers||[];
  return `<div class="dq-ellie-study" data-ellie-panel aria-label="Ellie quiz on ${esc(m.name)}"><span class="eyebrow">ELLIE'S QUIZ · ${esc(m.name)}</span>
    ${s.quiz.questions.map((q,qi)=>`<div class="battle-q"><p><b>${qi+1}.</b> ${esc(q.question)}</p><div class="row">${q.options.map((o,oi)=>`<button class="btn small ${answers[qi]===oi?'primary':''}" type="button" data-ellie-opt="${qi}:${oi}">${esc(o)}</button>`).join('')}</div></div>`).join('')}
    <div class="row"><button class="btn primary" type="button" data-ellie-submit ${answers.some(a=>a==null)||s.loading?'disabled':''}>${s.loading?'Scoring…':'Submit answers'}</button>${close}</div>
    ${s.error?`<p class="muted small" role="alert">${esc(s.error)}</p>`:''}
  </div>`;
}
// ── USCI coursework workspace (DIP-52) and handoff (DIP-56) ───────────────
// The workspace joins the local lesson list with the schedule copy, the last
// checkpoint and any lesson draft. There is no USCI connection: every link that
// leaves the app is labelled "Opens USCI", and nothing here submits.
let workspace={courseId:null,data:null,loading:false,error:'',checkedAt:null};
function usciInfo(){return model?.usci||{name:'USCI',portal:'https://my.uscareerinstitute.edu/',connected:false,notice:'Diploma Quest has no USCI connection.'}}
// The checkpoint write must not delay the portal opening, or the browser treats
// the new tab as a popup. It is fire-and-forget; the next load reads it back.
// A client that has seen a checkpoint passes its revision; a stale one gets a
// 409 with the current row (DIP-55), which the promise resolves with so the
// caller can re-read the workspace instead of keeping the lost write.
function saveCheckpoint(ref,position='opened',baseRevision=null){
  const payload={source:'usci',scope:'module',ref,position};
  if(baseRevision!=null)payload.base_revision=baseRevision;
  return fetch('/api/checkpoints',{method:'PUT',headers:{'Content-Type':'application/json'},credentials:'same-origin',body:JSON.stringify(payload)})
    .then(r=>{
      if(r.ok)return null;
      if(r.status===409)return r.json().catch(()=>({}));
      throw new Error('checkpoint save failed');
    })
    .catch(()=>null);
}
async function openCourse(id){
  selectedCourse=id;
  // The school record, checkpoints and drafts are the player's own data; a Game
  // Master opening the course sees the local lesson list without them.
  if(model.user?.role!=='player'){
    workspace={courseId:id,data:null,loading:false,error:'',checkedAt:null,playerOnly:true};
    render();scrollTo({top:0,behavior:'auto'});
    return;
  }
  workspace={courseId:id,data:null,loading:true,error:'',checkedAt:null};
  render();scrollTo({top:0,behavior:'auto'});
  await loadWorkspace(id);
}
async function loadWorkspace(id){
  if(model.user?.role!=='player')return;
  try{
    const data=await api('workspace/'+encodeURIComponent(id));
    if(selectedCourse!==id)return;
    workspace={courseId:id,data,loading:false,error:'',checkedAt:Date.now()};
    render();
  }catch(e){
    if(selectedCourse!==id)return;
    workspace={courseId:id,data:null,loading:false,error:e.message,checkedAt:Date.now()};
    render();
  }
}
function openLesson(index){
  const course=workspace.data?.courses?.[0];
  if(!course)return;
  const updated=new Date().toISOString();
  const baseRevision=course.modules[index]?.checkpoint?.revision??null;
  saveCheckpoint(`${course.id}#${index}`,'opened',baseRevision).then(conflict=>{
    if(!conflict)return;
    // A newer position won on another device; the reload shows that one.
    loadWorkspace(selectedCourse);
    notify('A checkpoint changed on another device - the latest position is shown.');
  });
  if(course.modules[index])course.modules[index].checkpoint={position:'opened',updated,revision:(baseRevision??0)+1};
  course.lastVisited={index,updated};
  render();
  document.querySelector(`#lesson-${index}`)?.scrollIntoView({block:'center',behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'auto':'smooth'});
  notify('Lesson checkpoint saved.');
}
async function openLessonDraft(index){
  const course=workspace.data?.courses?.[0];
  if(!course)return;
  draftReturnCourse=course.id;
  const existing=course.modules[index]?.draft;
  if(existing){screen='coursework';render();loadCoursework();return openDraft(existing.id)}
  try{
    const r=await api('drafts',{source:'usci',assignment_ref:`usci:${course.id}/module-${index+1}`,title:`${course.name} · ${course.modules[index]?.name||'lesson'}`,body:''});
    draftNew=false;
    draftEdit={id:r.draft.id,assignment_ref:r.draft.assignment_ref,title:r.draft.title,body:'',revision:r.draft.revision,dirty:false,saving:false};
    screen='coursework';render();
  }catch(e){
    if(e.status===403)notify('Allow coursework drafts in Profile & Settings first.');
    else notify(e.message);
  }
}
function schoolFigures(row){
  return `<div class="dq-school-figures"><div><strong>${row.grade==null?'—':esc(row.grade)+'%'}</strong><span>Grade</span></div><div><strong>${esc(row.submitted)} / ${esc(row.total)}</strong><span>Submitted</span></div><div><strong>${row.percent==null?'—':esc(row.percent)+'%'}</strong><span>Complete</span></div></div>`;
}
// DIP-51: say plainly whether the school record came from an approved sync,
// from a manual copy, or from a source that refused or went stale. Never let a
// refused attempt read as current data.
function syncText(s){
  if(!s||s.status==='unknown')return 'No approved USCI sync yet. The school record above is a copy you pasted, not a live connection.';
  if(['unauthorized','expired','rate_limited','unavailable','error'].includes(s.status))return `The last USCI sync was refused (${s.status}). Nothing was applied; the copy above still stands.`;
  const when=s.ageDays==null?'':s.ageDays===0?'today':`${s.ageDays} day${s.ageDays===1?'':'s'} ago`;
  if(!s.applied)return `The last sync attempt was not applied (${s.status}). The record is from the last approved sync: ${when||'never'}.`;
  if(s.stale)return `The last synced copy is ${when||'older than the freshness window'} and is marked stale. Update the copy.`;
  return `Last approved sync: ${when}.`;
}
function courseWorkspace(){
  const course=model.curriculum.find(c=>c.id===selectedCourse);
  if(!course){selectedCourse=null;return chapterMap()}
  const info=usciInfo();
  const playerView=model.user?.role==='player';
  const data=workspace.courseId===course.id?workspace.data:null;
  const view=data?.courses?.[0]||null;
  const claimed=view?.school?.claimed||null,verified=view?.school?.verified||null,last=view?.lastVisited||null;
  const modules=view?.modules||course.modules.map((m,i)=>({...m,index:i}));
  const checked=workspace.checkedAt?new Date(workspace.checkedAt).toLocaleTimeString([],{hour:'2-digit',minute:'2-digit'}):null;
  const school=!playerView?'<p class="muted">School record, resume checkpoints and drafts belong to the player. This view shows the local lesson plan only.</p>':workspace.loading?'<p class="muted">Loading your school copy…</p>':workspace.error?`<div class="notice warnNotice">Could not load the workspace: ${esc(workspace.error)}</div>`:claimed?`${schoolFigures(claimed)}<p class="muted small">${esc(claimed.code)} · ${esc(claimed.title)} · ${view.school.saved?`copied ${esc(new Date(view.school.saved).toLocaleDateString())}`:''}. A copy you pasted from the portal, not a live connection.</p>`:'<p class="muted">No schedule copy includes this course yet. Paste one in Records & Evidence to see the school record here.</p>';
  // DIP-55 reconciliation items, computed server-side from the snapshot
  // history. Player-only: the Game Master sees the raw verification queue.
  const attentionItems=playerView&&!workspace.loading&&!workspace.error?(view?.reconciliation?.items||[]):[];
  const external=`<a class="btn small" href="${esc(info.portal)}" target="_blank" rel="noopener" data-usci-open>Opens USCI portal ↗</a>`;
  return `<div class="dq-workspace">
    <div class="row between dq-workspace-bar"><button class="btn small" data-world="${worldIndex}">← Return to World</button><span class="muted small">${checked?`Checked ${esc(checked)}`:''}</span></div>
    <section class="panel hero dq-workspace-hero">
      <div class="eyebrow">${esc(course.code)} / ${course.credits} ${Number(course.credits)===1?'CREDIT':'CREDITS'}</div>
      <h2>${esc(course.name)}</h2>
      <p class="muted">${model.player.verified.includes(course.id)?'✓ Course completion evidence manually reviewed':'Official completion not yet reviewed'}</p>
      <div class="row"><span class="pill">${course.modules.filter((_,i)=>moduleState(course.id,i)).length} / ${course.modules.length} practice modules</span>${playerView&&verified?'<span class="pill good">✓ School copy verified</span>':playerView&&claimed?'<span class="pill warn">School copy claimed</span>':''}</div>
    </section>
    ${playerView&&workspace.loading?'<section class="panel dq-workspace-loading" aria-busy="true"><span class="eyebrow">FROM USCI · MANUAL COPY</span><h3>School record</h3><p class="muted">Loading your school copy…</p></section>':`<section class="panel dq-school-record" aria-labelledby="dq-school-title">
      <div class="row between"><div><span class="eyebrow">FROM USCI · MANUAL COPY</span><h3 id="dq-school-title">School record</h3></div>${playerView?(verified?'<span class="pill good">Verified by your Game Master</span>':claimed?'<span class="pill warn">Claimed copy</span>':'<span class="pill">Not copied yet</span>'):''}</div>
      ${school}
      ${playerView&&data?.sync?`<p class="muted small" data-sync-status>${esc(syncText(data.sync))}</p>`:''}
      <div class="row dq-workspace-actions">
        ${external}
        ${playerView?'<button class="btn small" data-nav="import">Update schedule copy</button><button class="btn small" data-nav="quests">Start a focus session</button>':''}
      </div>
      <p class="muted small">${esc(info.notice)}</p>
    </section>`}
    ${attentionItems.length?`<section class="panel dq-attention" aria-labelledby="dq-attention-title">
      <div class="row between"><div><span class="eyebrow">NEEDS ATTENTION</span><h3 id="dq-attention-title">School copy vs. verified copy</h3></div><span class="pill warn">${attentionItems.length} item${attentionItems.length>1?'s':''}</span></div>
      ${attentionItems.map(it=>`<div class="dq-attention-item ${it.severity}"><p>${esc(it.text)}</p>${it.action==='update_copy'?`<div class="row"><button class="btn small" data-nav="import">Update schedule copy</button></div>`:'<p class="muted small">The verified copy stays on record until your Game Master re-reviews it.</p>'}</div>`).join('')}
    </section>`:''}
    ${playerView?`<section class="panel dq-workspace-resume">
      <div class="row between">
        <div><span class="eyebrow">WHERE YOU LEFT OFF</span><h3>${last?`Lesson ${last.index+1}: ${esc(modules[last.index]?.name||'')}`:'Start with lesson 1'}</h3><p class="muted small">${last?`Last opened ${esc(draftAge(last.updated))}.`:'A checkpoint is saved when you open a lesson.'}</p></div>
        <div class="row"><button class="btn small primary" data-resume="${last?last.index:0}">${last?'Resume lesson':'Open lesson 1'}</button></div>
      </div>
    </section>`:''}
    <div class="section">Lessons</div>
    ${modules.length?modules.map(m=>{const ui=moduleUi(course.id,m.index);const isLast=playerView&&last?.index===m.index;return `<section class="module ${isLast?'dq-module-last':''}" id="lesson-${m.index}">
      <div class="row between"><h4>${m.index+1}. ${esc(m.name)}</h4><span class="row"><span class="pill ${ui.badgeClass}">${ui.badge}</span>${isLast?'<span class="pill good">Last opened</span>':''}</span></div>
      <p class="muted small">${esc(m.learn)}</p>
      <p><b>Mastery goal:</b> ${esc(m.mastery)}</p>
      <div class="row dq-module-actions">
        ${playerView?`<button class="btn small ${ui.disabled?'':'mint'}" data-module="${course.id}:${m.index}" ${ui.disabled?'disabled':''}>${ui.button}</button>`:''}
        ${playerView?`<button class="btn small" data-resume="${m.index}">${m.checkpoint?'Resume':'Open lesson'}</button>`:''}
        ${playerView?`<button class="btn small dq-btn-quiet" data-lesson-draft="${m.index}">${m.draft?`Draft r${m.draft.revision}`:'Draft'}</button>`:''}
        ${playerView?`<button class="btn small dq-btn-quiet" type="button" data-ellie-ask="${course.id}:${m.index}">Ask Ellie</button>`:''}
        ${playerView?`<button class="btn small dq-btn-quiet" type="button" data-ellie-quiz="${course.id}:${m.index}">Quiz me</button>`:''}
        <a class="btn small dq-btn-quiet" href="${esc(info.portal)}" target="_blank" rel="noopener" data-usci-module="${m.index}">Opens USCI ↗</a>
      </div>
      ${playerView?ellieStudyPanel(course,m):''}
    </section>`}).join(''):'<div class="notice">Placeholder elective allocation. Actual selected elective course(s) will be mapped from portal records.</div>'}
    <p class="muted small dq-workspace-foot">In-app lessons are Diploma Quest practice. Anything marked "Opens USCI" happens in the official portal; USCI remains the authority for submissions, grades and completion.</p>
  </div>`;
}
function focusGarden(){const fp=model.focusPlots;if(!fp?.plots?.length)return '';return `<div class="dq-garden" aria-label="Focus garden"><div class="dq-garden-head"><span class="eyebrow">FOCUS GARDEN</span><span class="muted small">${fp.grown} grown · ${fp.withered} withered</span></div><div class="dq-plots">${fp.plots.map(pl=>`<span class="dq-plot ${pl.kind}" title="${esc(pl.kind==='grown'?'Session completed':'Session ended early')} · ${esc(pl.preset)}${pl.courseId?' · '+esc(pl.courseId):''} · ${esc(String(pl.created).slice(0,10))}"></span>`).join('')}</div></div>`}
// The study trail: a ten-tile board per world, derived from the activity ledger on the server.
// Reaching a tile makes its ticket reward claimable; tile 9 is the world crest for the album.
function trailPanel(worldIndex){
  const trail=model.trail,w=trail?.worlds?.[worldIndex];
  if(!w)return '';
  const tiles=w.tiles.map(t=>{
    const cls=t.claimed?'is-claimed':t.reached?'is-reached':'is-locked';
    const canClaim=t.reached&&!t.claimed&&t.tile>0;
    const reward=t.tile===0?'START':t.crest?`★ ${t.tickets} TKT`:`+${t.tickets} TKT`;
    return `<li class="dq-trail-tile ${cls}"${t.crest?' data-crest':''}><span class="dq-trail-num">${t.tile}</span><span class="dq-trail-reward">${reward}</span>${canClaim?`<button class="btn small primary" type="button" data-trail-claim="${w.world}:${t.tile}">Claim</button>`:t.claimed?'<span class="dq-trail-done" aria-label="Claimed">✓</span>':'<span class="dq-trail-done" aria-hidden="true"></span>'}</li>`}).join('');
  return `<section class="panel dq-trail" aria-label="${esc(w.name)} study trail">
    <div class="row between"><div><span class="eyebrow">STUDY TRAIL</span><h3>${w.position} of ${trail.length-1} tiles walked</h3><p class="muted small">Every module practice, review or quiz in this world moves the token one tile, and so does a focus session started for one of its courses; an accepted course moves it two. Reaching a tile makes its tickets claimable.</p></div><span class="pill ${w.crestClaimed?'good':''}">${w.crestClaimed?'★ Crest earned':`${w.steps} step${w.steps===1?'':'s'}`}</span></div>
    <ol class="dq-trail-track">${tiles}</ol>
  </section>`;
}
function albumPanel(){
  const a=model.album;if(!a)return '';
  const crests=a.crests.map(c=>`<span class="dq-album-item dq-album-crest ${c.earned?'is-earned':''}" title="${esc(c.name)}"><span class="dq-album-mark" aria-hidden="true">${c.earned?'★':'☆'}</span><small>${esc(c.name.replace(/^The /,''))}</small></span>`).join('');
  // A stamp names its world under the code once that world is unlocked; a sealed world keeps the
  // bare course code. Sealed stamps stay dimmed even when earned, so the album maps places
  // without spoiling the regions the player has not unsealed yet.
  const stamps=a.stamps.map(s=>{const locked=worldLocked(s.world),short=locked?'':(a.crests.find(c=>c.world===s.world)?.name||'').replace(/^The /,'');return `<span class="dq-album-item dq-album-stamp ${s.earned?'is-earned':''}" title="${esc(s.name)}"${locked?' style="opacity:.55"':''}><span class="dq-album-mark">${esc(s.courseId)}</span><small>${short?`${s.earned?'✓ ':''}${esc(short)}`:(s.earned?'✓':'·')}</small></span>`}).join('');
  const crestCount=a.crests.filter(c=>c.earned).length;
  return `<section class="panel dq-album" aria-label="Your album">
    <div class="row between"><div><span class="eyebrow">YOUR ALBUM</span><h3>${crestCount} / ${a.crests.length} world crests · ${a.stampsEarned} / ${a.totalStamps} course stamps</h3><p class="muted small">A crest is earned by finishing a world's study trail. A stamp is earned when your Game Master accepts evidence for that course.</p></div></div>
    <div class="dq-album-crests">${crests}</div>
    <div class="dq-album-stamps">${stamps}</div>
  </section>`;
}
function chapterMap(){if(!model.player)return '<div class="notice">A player must register first.</div>';if(selectedCourse)return courseWorkspace();
if(worldIndex>=0&&screen==='map'&&window.location.hash.startsWith('#world')){const g=groups[worldIndex];if(worldLocked(worldIndex))return `<button class="btn small" data-world="-1">← All seven worlds</button><section class="panel hero" style="margin:17px 0"><div class="eyebrow">SEALED REGION</div><h2 style="font-size:29px">${icon(WORLDCREST[worldIndex]||'map')} ${esc(g.name)}</h2><p class="muted">${esc(g.subtitle)}</p><p>This region stays sealed until the adventurer holds <b>${worldGate(worldIndex)} verified credits</b> — ${model.player?.credits||0} so far. Each piece of evidence your Game Master accepts unseals more of the map.</p></section>`;const courseList=model.curriculum.filter(c=>g.codes.includes(c.id)||g.codes.includes(c.code));return `<button class="btn small" data-world="-1">← All seven worlds</button><section class="panel hero" style="margin:17px 0"><div class="eyebrow">WORLD ${worldIndex+1} OF 7</div><h2 ${worldIndex===6&&model.user.role==='player'?'data-treasure tabindex="0"':''} style="font-size:29px">${icon(WORLDCREST[worldIndex]||'map')} ${esc(g.name)}</h2><p class="muted">${esc(g.subtitle)} · ${courseList.length} course entries</p></section>${trailPanel(worldIndex)}<div class="worlds">${courseList.map((c,i)=>`<section class="world" style="--tint:${g.tint}"><div class="number">${i+1}</div><div class="crest">${icon(model.player.verified.includes(c.id)?'trophy':(CRESTS[c.id]||CRESTS[c.code]||'star'))}</div><h3>${esc(c.name)}</h3><p>${c.credits} ${Number(c.credits)===1?'credit':'credits'} · ${c.modules.length} companion ${c.modules.length===1?'module':'modules'}</p><span class="pill ${model.player.verified.includes(c.id)?'good':'warn'}">${model.player.verified.includes(c.id)?'Evidence reviewed':'Not academically verified'}</span><div style="margin-top:12px"><button class="btn primary small" data-course="${c.id}">Enter chapter →</button></div></section>`).join('')}</div>`}
return `<div class="dq-overworld" aria-label="Choose one of seven adventure worlds">
   <div class="dq-overworld-landscape" aria-hidden="true"></div>
   <div class="dq-map-heading"><h2>Your Seven Worlds</h2><p>Explore companion courses by subject. These are game regions, not live school grades.</p></div>
   <div class="dq-locations">
    ${groups.map((g,i)=>{
      const cs=model.curriculum.filter(c=>g.codes.includes(c.id)||g.codes.includes(c.code));
      const doneCredits=cs.filter(c=>model.player.verified.includes(c.id)).reduce((sum,c)=>sum+(Number(c.credits)||0),0);
      const worldCredits=cs.reduce((sum,c)=>sum+(Number(c.credits)||0),0);
      const locked=worldLocked(i);
      // A sealed card still names what waits inside: the world's first course and that course's
      // first lesson, read from the world table and the curriculum already on the client.
      const first=cs[0],firstLesson=first?.modules?.[0]?.name;
      const sealedLine=locked?`<small class="dq-location-teaser">${esc(first?.name||g.subtitle)}${firstLesson?` · ${esc(firstLesson)}`:''}</small>`:'';
      return `<button type="button" class="dq-location dq-location-${i}${locked?' sealed':''}" data-world="${i}" aria-label="${locked?`Sealed ${esc(g.name)}`:`Explore ${esc(g.name)}, ${doneCredits} of ${worldCredits} credits verified`}">
        <span class="dq-location-art world-visual-${i}" aria-hidden="true"></span>
        <span class="dq-location-text"><span class="dq-location-icon">${icon(WORLDCREST[i]||'map')}</span><strong>${esc(g.name)}</strong><small>${esc(g.subtitle)} · ${locked?`${worldGate(i)} verified credits to unseal`:`${doneCredits} / ${worldCredits} credits verified`}</small>${sealedLine}
        ${locked?`<span class="dq-location-seal">${icon('shield')} SEALED</span>`:`<span class="dq-location-progress"><i style="width:${worldCredits?Math.min(100,100*doneCredits/worldCredits):0}%"></i></span>`}</span>
      </button>`}).join('')}
   </div>
 </div>
 ${albumPanel()}
 ${focusGarden()}
 <div class="notice dq-world-note">Some elective allocations remain placeholders until actual USCI school records are available. Reviewed entries here are manually inspected evidence, not independently authenticated grades.</div>`}

function claimLabel(id){if(id==='birthday-wish-2026')return 'Birthday wish voucher';if(String(id).startsWith('milestone:'))return model.milestones?.find(m=>'milestone:'+m.id===id)?.name||id;return model.rewards?.find(r=>r.id===id)?.name||id}
function shop(){const p=model.player;if(!p)return '<div class="notice">Create a player first.</div>';return `<div class="panel hero dq-vault-hero"><div class="dq-vault-illustration" role="img" aria-label="An ornate purple-and-gold treasure chest"></div><div class="row between"><div><div class="eyebrow">REWARD TREASURY</div><h2>${icon('coin')} ${p.studyCoins} study coins</h2><p>4 study coins = $1. Study coins come from funded weekly allocations and carry forward. <b>${p.arcadeCoins} arcade coins</b> are play money from Ellie's Arcade and never redeem here.</p></div><div><p class="muted small">Milestone reserve</p><h3>${fmt(p.milestoneReserveCents)}</h3></div></div></div>${birthdayWishPanel()}<div class="section">Reward Shop</div><div class="loot">${model.rewards.map(r=>`<section class="panel dq-loot-card"><div class="dq-loot-icon">${icon({treat:'coin',shopping:'shop',food:'shop',special:'star',saving:'coin'}[r.id]||'coin')}</div><h3>${esc(r.name)}</h3><p class="muted">Worth ${fmt(r.coins*25)} in treats, shopping or experiences.</p><div class="row between"><span class="coin">${r.coins} coins</span><button class="btn primary small" data-reward="${r.id}" ${p.studyCoins<r.coins?'disabled':''}>Redeem</button></div></section>`).join('')}</div><div class="section row between"><span>Milestone Celebrations</span><span class="muted small">Reserve pool: ${fmt(p.milestoneReserveCents)}</span></div><div class="panel dq-milestone-list">${model.milestones.map(m=>{const eligible=m.credits?p.credits>=m.credits:p.verified.length>=m.courses;return `<div class="record row between"><div><b>${icon('trophy')} ${esc(m.name)}</b><br><span class="muted small">${fmt(m.cents)} · ${eligible?'Ready to award':'Locked'}</span></div>${model.user.role==='master'?`<button class="btn small" data-milestone="${m.id}" ${!eligible||p.milestoneReserveCents<m.cents?'disabled':''}>Award</button>`:''}</div>`}).join('')}</div><div class="section">Recent Redemptions</div><div class="panel">${model.claims?.length?model.claims.map(c=>`<div class="record row between"><span>${esc(claimLabel(c.reward_id))} · ${c.reward_id==='birthday-wish-2026'?'Your choice':fmt(c.amount_cents)}<br><span class="muted small">${esc(c.created.slice(0,10))}</span></span><span class="pill ${c.fulfilled?'good':'warn'}">${c.fulfilled?'Delivered':'Owed'}</span>${model.user.role==='master'&&!c.fulfilled?`<button class="btn small" data-fulfill="${c.id}">Mark delivered</button>`:''}</div>`).join(''):'<p class="muted">No reward redemptions yet.</p>'}</div>`}
function scheduleTable(courses) {
  return '<table><thead><tr><th>Course</th><th>Submitted</th><th>Progress</th><th>Grade</th><th>Deadline</th></tr></thead><tbody>' + courses.map(c => {
    const progress = c.canceled !== '-' ? 'Canceled' : c.completed !== '-' ? 'Completed' : c.started === '-' ? 'Upcoming' : c.percent === null ? 'In progress' : c.percent + '%';
    return `<tr><td>${esc(c.code)} · ${esc(c.title)}</td><td>${c.submitted} of ${c.total}</td><td>${esc(progress)}</td><td>${c.grade === null ? '—' : c.grade + (c.submitted === 0 ? '% (no submissions)' : '%')}</td><td>${esc(c.deadline)}</td></tr>`;
  }).join('') + '</tbody></table>';
}
const nyDate=new Intl.DateTimeFormat('en-US',{timeZone:'America/New_York',month:'short',day:'numeric',year:'numeric'});
function schoolSchedule() {
  const snapshot=model.schoolSnapshot;
  const verifiedSnap=model.verifiedSchoolSnapshot||model.verifiedSnapshot;
  const form=model.user.role==='player' ? '<form data-form="schedule"><label class="field">Copy the Course Schedule table in USCI, including the column headings, and paste it here.<textarea name="schedule" required maxlength="120000"></textarea></label><label class="field">Optional proof attachment (portal screenshot or PDF)<input type="file" name="schedule_file" accept=".png,.jpg,.jpeg,.pdf"></label><button class="btn" type="submit">Preview schedule</button></form><div id="schedule-preview"></div>' : '';

  let snapshotDetails = '';
  if (snapshot) {
    const vStatus = snapshot.verification_status || 'unverified_paste';
    const statusLabel = vStatus === 'verified' ? 'Verified' : vStatus === 'evidence_attached' ? 'Evidence Attached' : vStatus === 'flagged' ? 'Flagged' : 'Unverified Paste';
    const statusPillClass = vStatus === 'verified' || vStatus === 'evidence_attached' ? 'good' : vStatus === 'flagged' ? 'bad' : 'warn';
    const scorePillClass = snapshot.proof_score >= 80 ? 'good' : snapshot.proof_score >= 50 ? 'warn' : 'bad';

    const claimed = snapshot.summary || computeProgressSummary(snapshot.courses);
    const verified = verifiedSnap?.summary || model.verifiedProgress;

    const inspectProof = snapshot.evidence_ref ? `<a class="btn small" href="/api/import/schedule/${snapshot.id}/file" target="_blank" rel="noopener">Inspect proof</a>` : '';
    const gmControls = model.user.role === 'master' ? `
      <div class="row" style="margin-top:8px">
        ${inspectProof}
        <button class="btn mint small" data-review-schedule="${snapshot.id}:verify">Verify snapshot</button>
        <button class="btn danger small" data-review-schedule="${snapshot.id}:flag">Flag snapshot</button>
      </div>
    ` : '';

    const reviewNotes = snapshot.review_notes ? `<p class="small muted">Review notes: ${esc(snapshot.review_notes)}</p>` : '';

    snapshotDetails = `
      <div class="panel" style="margin-top:12px">
        <div class="row between">
          <div>
            <b>Schedule Status:</b> <span class="pill ${statusPillClass}">${esc(statusLabel)}</span>
            <span class="pill ${scorePillClass}">Proof Score: ${snapshot.proof_score}/100</span>
          </div>
          <span class="muted small">Saved ${esc(nyDate.format(new Date(snapshot.saved)))}</span>
        </div>
        <div class="record" style="margin-top:8px">
          <div class="row between">
            <div><b>Claimed Progress:</b> ${claimed ? `${claimed.earnedCredits} of ${claimed.totalCredits} credits (${claimed.percentComplete}%) · ${claimed.completedCourses} courses · GPA ${claimed.gpa ?? '—'}` : '—'}</div>
            <div><b>Verified Progress:</b> ${verified ? `${verified.earnedCredits} credits · ${verified.completedCourses} courses · GPA ${verified.gpa ?? '—'}` : '<span class="muted">None verified yet</span>'}</div>
          </div>
        </div>
        ${reviewNotes}
        ${gmControls}
        <details style="margin-top:8px"><summary>View course rows (${snapshot.courses.length})</summary>${scheduleTable(snapshot.courses)}</details>
      </div>
    `;
  }

  return `<section class="panel span12"><h2>USCI course schedule</h2>${form}${snapshotDetails}</section>`;
}
let schedulePreviewRev = 0;
async function previewSchedule(form) {
  const result=document.querySelector('#schedule-preview');
  result.replaceChildren();
  const fileInput = form.elements.schedule_file;
  form.elements.schedule.oninput = () => { schedulePreviewRev++; result.replaceChildren(); };
  if (fileInput) fileInput.onchange = () => { schedulePreviewRev++; result.replaceChildren(); };
  const rev = ++schedulePreviewRev;
  try {
    const text = form.elements.schedule.value;
    const courses = parseSchedule(text);
    const file = fileInput?.files?.[0];
    let fileBase64 = null;
    if (file) {
      if (file.size > 5 * 1024 * 1024) throw Error('File too large (5MB maximum)');
      fileBase64 = await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result).split(',')[1]);
        reader.onerror = () => reject(Error('File read failed'));
        reader.readAsDataURL(file);
      });
      if (rev !== schedulePreviewRev) return;
    }

    let previewData;
    try {
      previewData = await api('import/schedule/preview', {
        courses,
        summary: courses.summary,
        file: fileBase64,
      });
      if (rev !== schedulePreviewRev) return;
    } catch (err) {
      if (rev !== schedulePreviewRev) return;
      notify(err.message || 'Preview failed', 'bad');
      result.innerHTML = `<div class="panel" style="margin-top:12px;border-color:var(--bad,#dc2626)"><p style="color:var(--bad,#dc2626);margin:0"><strong>Preview failed:</strong> ${esc(err.message || 'Invalid schedule or evidence')}</p></div>`;
      return;
    }

    const checks = previewData.integrity_checks || {};
    const passedList = (checks.passed || []).map(p => `<li>✓ ${esc(p)}</li>`).join('');
    const warnList = (checks.warnings || []).map(w => `<li style="color:#d97706">⚠ ${esc(w)}</li>`).join('');
    const failList = (checks.failures || []).map(f => `<li style="color:#dc2626">✗ ${esc(f)}</li>`).join('');

    const vStatus = previewData.verification_status;
    const statusLabel = vStatus === 'flagged' ? 'Flagged' : vStatus === 'evidence_attached' ? 'Evidence Attached' : 'Unverified Paste';
    const statusPillClass = vStatus === 'flagged' ? 'bad' : vStatus === 'evidence_attached' ? 'good' : 'warn';

    const checkHtml = `
      <div class="panel" style="margin-top:12px">
        <div class="row between">
          <h3>Integrity & Proof Analysis</h3>
          <div>
            <span class="pill ${statusPillClass}">${esc(statusLabel)}</span>
            <span class="pill ${previewData.proof_score >= 80 ? 'good' : previewData.proof_score >= 50 ? 'warn' : 'bad'}">Proof Score: ${previewData.proof_score}/100</span>
          </div>
        </div>
        <p class="muted small">Summary: ${previewData.summary ? `${previewData.summary.earnedCredits} credits · ${previewData.summary.completedCourses} completed · GPA ${previewData.summary.gpa ?? '—'}` : '—'}</p>
        <ul class="small" style="list-style:none;padding-left:0;margin:8px 0">
          ${failList}
          ${warnList}
          ${passedList}
        </ul>
        <button class="btn primary" type="button" id="save-schedule-btn">Save this schedule</button>
      </div>
    `;

    result.innerHTML = checkHtml + '<details><summary>Preview course table</summary>' + scheduleTable(courses) + '</details>';
    result.querySelector('#save-schedule-btn').onclick = () => action('import/schedule', {
      courses,
      summary: courses.summary,
      file: fileBase64,
    });
    form.elements.schedule.oninput = () => { schedulePreviewRev++; result.replaceChildren(); };
    if (fileInput) fileInput.onchange = () => { schedulePreviewRev++; result.replaceChildren(); };
  } catch (ex) { if (rev === schedulePreviewRev) notify(ex.message); }
}
const EVIDENCE_LABELS={completed:'Completed',in_progress:'In progress',portal_export:'Portal export',portal_screenshot:'Portal file',csv:'CSV import',manual:'Manual'};
function humanEvidence(value){return EVIDENCE_LABELS[value]||String(value||'').replace(/_/g,' ')}
function ledgerDetail(e){
  const text=String(e?.detail||'');
  let m=/^focus:\s*(\d{4}-\d{2}-\d{2})#\d+:([^:]+)(?::(.+))?$/.exec(text);
  if(m){const c=m[3]?activityCourse(m[3]):null;return ['Timed study',activityDay(m[1]),m[2],c?.code].filter(Boolean).join(' · ')}
  m=/^module:\s*([^#]+)::(\d+)(?:#review:(\d{4}-\d{2}-\d{2}))?/.exec(text);
  if(m){const c=activityCourse(m[1]),mod=c?.modules[Number(m[2])];const label=c&&mod?`${c.code} · ${mod.name}`:`Module ${Number(m[2])+1}`;return m[3]?`Review · ${activityDay(m[3])} · ${label}`:`Practiced · ${label}`}
  return text;
}
function imports(){const p=model.player;if(!p)return '<div class="notice">Create a player first.</div>';return `<div class="notice warnNotice"><b>No live USCI connection yet.</b> Portal exports are staged as claims until school evidence is attached and inspected by the Game Master. Even accepted records mean manual review, not independent school authentication. Do not enter USCI passwords here.</div><div class="grid">${schoolSchedule()}<section class="panel span6"><h2>Import from CSV</h2><p class="muted small">Expected columns: <code>course_code,status,grade</code>. Unknown courses remain unmatched. No CSV record alone unlocks credits.</p><form data-form="csv"><label class="field">Paste a USCI-format CSV<textarea name="csv" placeholder="course_code,status,grade&#10;HS002,completed,91%"></textarea></label><button class="btn primary" type="submit">Preview and stage metadata</button></form><div id="csv-result"></div></section><section class="panel span6"><h2>Attach school evidence</h2><form data-form="evidence"><label class="field">Course<select name="course_id">${model.curriculum.map(c=>`<option value="${c.id}">${esc(c.code)} · ${esc(c.name)}</option>`).join('')}</select></label><div class="formgrid"><label class="field">Status<select name="status"><option value="completed">Completed</option><option value="in_progress">In progress</option></select></label><label class="field">Grade (optional)<input name="grade" maxlength="60"></label></div><label class="field">Original portal screenshot/export (PNG, JPG, PDF, max 5MB)<input type="file" name="file" accept=".png,.jpg,.jpeg,.pdf"></label><button class="btn primary" type="submit">Submit for review</button></form></section><section class="panel span12"><h2>Verification inbox</h2>${model.evidence.length?model.evidence.map(e=>`<div class="record row between" id="evidence-${esc(e.id)}"><div><b>${esc(courseNameFor(e.course_id))}</b> <span class="muted small">${esc(e.course_id)}</span> <span class="pill ${e.state==='accepted'?'good':e.state==='rejected'?'bad':'warn'}">${esc(e.state)}</span><br><span class="muted small">${esc(humanEvidence(e.status))} · ${esc(e.grade||'grade not provided')} · ${esc(humanEvidence(e.source))} ${e.filename?'· Original file attached':'· Metadata only'}</span></div>${model.user.role==='master'&&e.state==='pending'?`<div class="row">${e.filename?`<a class="btn small" href="/api/evidence/${e.id}/file">Inspect proof</a>`:''}<button class="btn mint small" data-review="${e.id}:accept" ${e.status!=='completed'||!e.filename?'disabled':''}>Accept after inspection</button><button class="btn danger small" data-review="${e.id}:reject">Reject</button></div>`:''}</div>`).join(''):'<p class="muted">No imported progress yet. Her first portal evidence can go here.</p>'}</section></div>`}
const AVATAR_LABELS={'🦊':'Fox','🐉':'Dragon','🐈':'Cat','🦄':'Unicorn','🦉':'Owl','🐼':'Panda','🐺':'Wolf','🦋':'Butterfly','🐘':'Ellie'};
function master(){if(model.user.role!=='master')return '<div class="notice">Game Master only.</div>';const p=model.player;return `<div class="grid">${p&&!p.regularFunded?'<div class="notice warnNotice span12"><b>This week is not funded yet.</b> The player earns XP but no coins until you record the weekly funding.</div>':''}<section class="panel span6"><h2>Player account status</h2><button class="btn small" data-event-preview>Preview birthday event</button><p class="muted">Check whether the invitation was used and whether the first-time introduction is complete. Only Game Masters can read this.</p><button class="btn" data-account-status>Check player status</button><div id="account-status" role="status" aria-live="polite"></div></section><section class="panel span6"><h2>Cheer</h2><p class="muted small">One tap sends a prewritten cheer in Ellie's voice — no typing, no free text. The player gets a Quest Note when it lands.</p><button class="btn" data-cheer ${p?'':'disabled'}>Send a cheer</button></section><section class="panel span6"><h2>Invite the player</h2><p class="muted">Create a 72-hour single-use registration code. Only someone you share it with can register the player account.</p><button class="btn primary" data-action="invite">Generate invitation</button><div id="invite-result"></div></section><section class="panel span6"><h2>Weekly funding</h2><p>$25 / week: $15 regular, $7.50 milestones, $2.50 surprises.</p><p class="muted">Funding is bookkeeping. No payment is processed.</p><button class="btn mint" data-action="fund" ${!p||p.regularFunded?'disabled':''}>${p?.regularFunded?'✓ Current week funded':'Record $25 funding'}</button></section><section class="panel span6"><h2>Reward names</h2><p class="muted small">Price points stay fixed at 10/20/40/60/200 coins — rename what the player sees in the Reward Shop.</p><form data-form="reward-names">${(model.rewards||[]).map(r=>`<label class="field">${r.coins} coins<input name="${r.id}" maxlength="40" required value="${esc(r.name)}"></label>`).join('')}<button class="btn" type="submit">Save reward names</button></form></section><section class="panel span6"><h2>Character profile</h2>${p?`<form data-form="profile"><label class="field">Display name<input name="name" maxlength="30" value="${esc(p.name)}"></label><label class="field">Avatar<select name="avatar">${['🦊','🐉','🐈','🦄','🦉','🐼','🐺','🦋','🐘'].map(a=>`<option value="${a}" ${p.avatar===a?'selected':''}>${esc(AVATAR_LABELS[a]||a)}</option>`).join('')}</select></label><button class="btn" type="submit">Save avatar</button></form>`:'<p class="muted">Invite the player first.</p>'}</section><section class="panel span6"><h2>Weekly contract</h2>${(()=>{const g=model.weeklyGoal;return g?.set?`<p class="muted">This week: ${g.progress}/${g.targetXp} XP · ${g.claimed?'bonus claimed':'+'+g.bonusCoins+' coins when reached'}.</p>`:'<p class="muted">No weekly goal set for this week.</p>'})()}<form data-form="weekly-goal"><label class="field">Target XP<input name="targetXp" type="number" min="50" max="2000" step="10" value="${model.weeklyGoal?.set?model.weeklyGoal.targetXp:300}" required></label><label class="field">Bonus coins<input name="bonusCoins" type="number" min="1" max="60" value="${model.weeklyGoal?.set?model.weeklyGoal.bonusCoins:15}" required></label><button class="btn" type="submit">Set this week's goal</button></form></section><section class="panel span6"><h2>Powers</h2>${(model.powers?.active||[]).length?model.powers.active.map(pw=>`<div class="record row between"><div><b>${esc(pw.label)}</b> <span class="muted small">${esc(pw.detail)}</span><br><span class="muted small">until ${esc(String(pw.expiresAt).slice(0,16).replace('T',' '))}${pw.note?' · '+esc(pw.note):''}</span></div><button class="btn small" data-power-revoke="${pw.id}">Revoke</button></div>`).join(''):'<p class="muted">No powers active.</p>'}<form data-form="power-grant"><label class="field">Power<select name="kind">${(model.powers?.catalog||[]).map(c=>`<option value="${c.kind}">${esc(c.label)} — ${esc(c.detail)}</option>`).join('')}</select></label><label class="field">Hours<input name="hours" type="number" min="1" max="168" value="24" required></label><label class="field">Note (optional)<input name="note" maxlength="120"></label><button class="btn" type="submit">Grant power</button></form><p class="muted small">Powers expire on their own and the player gets a Quest Note when one lands.</p></section><section class="panel span6"><h2>Gear grants</h2><form data-form="gear-grant"><label class="field">Item<select name="item">${(model.gear?.items||[]).map(g=>`<option value="${g.id}">${esc(g.label)} (${g.kind})</option>`).join('')}</select></label><button class="btn" type="submit">Grant item</button></form><p class="muted small">Granted items unlock for the player immediately; equipping stays their choice.</p></section><section class="panel span6"><h2>Elective allocations</h2>${(()=>{const placeholders=model.curriculum.filter(c=>c.id==='ELEC'||c.id.startsWith('FTXXX-'));if(!placeholders.length)return '<p class="muted">No elective placeholders in the curriculum.</p>';return `<p class="muted small">Placeholders carry credit but no course of their own. Map each one to the elective she actually took; evidence for it can then be accepted.</p>${placeholders.map(c=>`<form data-form="elective-map" class="dq-elective-row"><input type="hidden" name="placeholder" value="${esc(c.id)}"><p><b>${esc(c.name)}</b> <span class="muted small">${c.credits} credits · ${esc(c.id)}</span></p><div class="row"><label class="field" style="flex:1">Actual elective<input name="title" maxlength="80" required value="${c.mappedElective?esc(c.name):''}" placeholder="e.g. Art Appreciation"></label><button class="btn small" type="submit">${c.mappedElective?'Update':'Map elective'}</button></div></form>`).join('')}`})()}</section><section class="panel span6"><h2>World boss</h2>${(()=>{const boss=model.casino?.boss;return boss?`<p class="muted">${esc(boss.name)} · ${boss.hp}/${boss.maxHp} HP · ${boss.bounty}-coin bounty${boss.slain?' · already slain':''}.</p>`:'<p class="muted">No boss funded this week.</p>'})()}<form data-form="boss-fund"><label class="field">Boss name (optional)<input name="name" maxlength="40" placeholder="Random weekly boss"></label><button class="btn" type="submit">Fund this week's boss</button></form><p class="muted small">30 HP, 40-coin bounty. Each strike costs 1 ticket and deals 3–5 damage; payouts come from the weekly arcade vault.</p></section><section class="panel span6"><h2>Review battle sets</h2>${(model.reviewSets||[]).length?model.reviewSets.map(s=>`<div class="row between"><span>${esc(s.title)} <span class="muted small">${esc(s.course_id)} · module ${s.index+1} · ${s.questionCount} questions${s.due?' · due':''}</span></span><span class="pill">${esc(s.source)}</span></div>`).join(''):'<p class="muted">No sets yet. Generate one with Ellie below, or the player sees an empty battle card.</p>'}<form data-form="review-generate"><label class="field">Course<select name="course_id">${model.curriculum.map(c=>`<option value="${c.id}">${esc(c.code)} · ${esc(c.name)}</option>`).join('')}</select></label><label class="field">Module index<input name="index" type="number" min="0" max="30" value="0" required></label><button class="btn" type="submit">Generate set with Ellie</button></form><p class="muted small">Generation spends one of the day's Ellie questions and replaces any existing set for that module.</p></section><section class="panel span12"><h2>Proof portfolio</h2>${(()=>{const pr=model.proof;if(!pr)return '<p class="muted">No player account yet.</p>';if(!pr.courses.length)return '<p class="muted">No evidence-verified courses yet. Accepted evidence appears here traced back to its stored artifact and audit.</p>';return `<p class="muted small">${pr.courses.length} verified ${pr.courses.length===1?'course':'courses'} · ${pr.totalXp} evidence XP traced to stored artifacts.</p><div class="tablewrap"><table class="dq-responsive-table"><thead><tr><th>Course</th><th>XP</th><th>Grade</th><th>Audit</th><th>Artifact</th></tr></thead><tbody>${pr.courses.map(c=>`<tr><td data-label="Course"><b>${esc(courseNameFor(c.courseId))}</b><br><span class="muted small">${esc(c.courseId)}</span></td><td data-label="XP">${c.xp}</td><td data-label="Grade">${esc(c.grade||'—')}</td><td data-label="Audit">${c.verdict?`<span class="pill ${c.verdict==='reject_recommended'?'bad':c.flags.length?'warn':'good'}">${esc(c.verdict)}</span>${c.flags.length?`<br><span class="muted small">${esc(c.flags.join('; '))}</span>`:''}`:'<span class="muted">—</span>'}</td><td data-label="Artifact">${c.filename?`<a class="btn small" href="/api/evidence/${esc(c.evidenceId)}/file">Inspect proof</a>`:'<span class="muted small">no file</span>'}<br><span class="muted small">${esc(String(c.sha256||'').slice(0,12))}…</span></td></tr>`).join('')}</tbody></table></div>`})()}</section><section class="panel span6"><h2>Daily battle board</h2>${(()=>{const board=model.dailyBattleBoard||[];if(!board.length)return '<p class="muted">No daily battles scored yet this week.</p>';return `<div class="tablewrap"><table class="dq-responsive-table"><thead><tr><th>Day</th><th>Player</th><th>Score</th><th>XP</th><th>Coins</th></tr></thead><tbody>${board.map(r=>`<tr><td data-label="Day">${esc(r.day)}</td><td data-label="Player">${esc(r.player)}</td><td data-label="Score">${r.score}/${r.total}</td><td data-label="XP">${r.xp}</td><td data-label="Coins">${r.coins}</td></tr>`).join('')}</tbody></table></div>`})()}</section><section class="panel span6"><h2>Ellie events</h2>${model.event?`<p><span class="pill good">Active</span> <b>${esc(model.event.name)}</b> — ends ${esc(new Date(model.event.endsAt).toLocaleString())}<br><span class="muted small">${esc(eventEffects(model.event))}</span></p><button class="btn small" data-event-end="${esc(model.event.id)}">End event now</button>`:'<p class="muted">No event is running. Open a window and every client picks it up on the next sync.</p>'}${(()=>{const up=model.upcomingEvents||[];return up.length?`<div class="tablewrap"><table class="dq-responsive-table"><thead><tr><th>Event</th><th>Starts</th><th>Ends</th><th>Effects</th><th></th></tr></thead><tbody>${up.map(e2=>`<tr><td data-label="Event"><b>${esc(e2.name)}</b></td><td data-label="Starts">${esc(new Date(e2.startsAt).toLocaleString())}</td><td data-label="Ends">${esc(new Date(e2.endsAt).toLocaleString())}</td><td data-label="Effects">${esc(eventEffects(e2))}</td><td data-label=""><button class="btn small" data-event-end="${esc(e2.id)}">Cancel</button></td></tr>`).join('')}</tbody></table></div>`:''})()}<form data-form="event" class="formgrid"><label class="field">Name<input name="name" required maxlength="60" placeholder="Harvest Festival"></label><label class="field">Starts<input name="starts_at" type="datetime-local" required></label><label class="field">Ends<input name="ends_at" type="datetime-local" required></label><label class="field">Casino ×<input name="casino_mult" type="number" min="1" max="5" value="1"></label><label class="field">Quest bonus XP<input name="quest_bonus" type="number" min="0" max="100" value="0"></label><label class="field">Cosmetic unlock<select name="cosmetic"><option value="">None</option>${(model.gear?.items||[]).map(g=>`<option value="${esc(g.id)}">${esc(g.kind)}: ${esc(g.label)}</option>`).join('')}</select></label><label class="field">Vault ×<input name="vault_mult" type="number" min="1" max="3" value="1"></label><label class="field">Jackpot floor<input name="jackpot_floor" type="number" min="0" max="10000" value="0"></label><label class="field">Spotlight machine<select name="spotlight_machine"><option value="">None</option>${((model.casino?.machines||model.casinoMachines)||[]).map(m=>`<option value="${esc(m.id)}">${esc(m.name)}</option>`).join('')}</select></label><label class="field">Spotlight XP<input name="spotlight_xp" type="number" min="0" max="100" value="0"></label><label class="field">Coin cache ×<input name="cache_mult" type="number" min="1" max="4" value="1"></label><button class="btn" type="submit">Open event</button></form></section><section class="panel span6"><h2>Verification boundaries</h2><p>Only the Game Master can accept school evidence, award milestones, and mark rewards delivered.</p><p class="muted small">Academic records stay local to this server behind password sign-in and private file storage. Before inviting outside learners, confirm multi-learner account separation, provider data-processing terms, deployment approvals, and an updated mobile release.</p></section><section class="panel span12"><h2>Auditable ledger</h2><div class="tablewrap"><table class="dq-responsive-table dq-ledger-table"><thead><tr><th>Date</th><th>Kind</th><th>Coins</th><th>Amount</th><th>Detail</th></tr></thead><tbody>${model.ledger?.length?model.ledger.map(e=>`<tr><td data-label="Date">${esc(e.created.slice(0,10))}</td><td data-label="Kind">${esc(e.kind)}</td><td data-label="Coins">${e.coins}</td><td data-label="Amount">${fmt(e.amount_cents)}</td><td data-label="Detail">${esc(ledgerDetail(e))}</td></tr>`).join(''):'<tr><td colspan="5">No ledger entries yet</td></tr>'}</tbody></table></div></section>${operationsPanel()}</div>`}
// DIP-195: request latency, the host gauges and the last error traces, read on demand from
// the master-only ops routes. The bars are inline SVG so the CSP needs nothing new.
let opsCache=null;
function opsBars(series){
  if(!series?.length)return '<p class="muted small">No requests in the last hour.</p>';
  const peak=Math.max(1,...series.map(point=>point.p95));
  const width=series.length*10,height=48;
  return `<svg class="dq-ops-chart" viewBox="0 0 ${width} ${height}" role="img" aria-label="Request p95 latency per minute, peak ${peak} ms" preserveAspectRatio="none">${series.map((point,index)=>{const bar=Math.max(1,Math.round((point.p95/peak)*(height-6)));const x=index*(width/series.length);const w=Math.max(2,width/series.length-2);return `<rect x="${x.toFixed(1)}" y="${height-bar}" width="${w.toFixed(1)}" height="${bar}" fill="${point.errors?'#ff77a8':'#ffd46c'}"><title>${esc(point.at.slice(11,16))} · p95 ${point.p95} ms · ${point.count} request${point.count===1?'':'s'}${point.errors?' · '+point.errors+' error'+(point.errors===1?'':'s'):''}</title></rect>`}).join('')}</svg>`;
}
function opsGauge(label,value,detail){
  const percent=Number.isFinite(value)?Math.max(0,Math.min(100,value)):null;
  return `<div class="dq-ops-gauge"><span>${esc(label)}</span><b>${percent===null?'—':percent+'%'}</b>${detail?`<small>${esc(detail)}</small>`:''}<i style="width:${percent===null?0:percent}%"></i></div>`;
}
// The activation funnel (DIP-23) reads as five counts; the first step is the widest bar.
function opsFunnel(funnel){
  if(!funnel?.steps?.length)return '';
  const peak=Math.max(1,...funnel.steps.map(step=>step.count));
  return `<div class="dq-ops-funnel">${funnel.steps.map(step=>`<div><span>${esc(step.label)}</span><i style="width:${Math.round((step.count/peak)*100)}%"></i><b>${step.count}</b></div>`).join('')}<p class="muted small">${funnel.weeklyActive} account${funnel.weeklyActive===1?'':'s'} active in the last seven days.</p></div>`;
}
// Three 0-100 lines over the same hour, so a spike between reads is visible (DIP-195).
function opsHostChart(series){
  if(!series?.length)return '';
  const width=600,height=48,step=width/Math.max(1,series.length-1);
  // A null sample is a gap, not 0%: the line breaks rather than dipping to the floor.
  const line=(key,color)=>{
    const runs=[];let run=[];
    series.forEach((point,index)=>{const value=point[key];if(value===null||value===undefined){if(run.length>1)runs.push(run);run=[]}else run.push([index,Number(value)])});
    if(run.length>1)runs.push(run);
    return runs.map(points=>`<polyline fill="none" stroke="${color}" stroke-width="2" points="${points.map(([index,value])=>`${(index*step).toFixed(1)},${(height-(value/100)*(height-4)-2).toFixed(1)}`).join(' ')}"/>`).join('');
  };
  return `<svg class="dq-ops-chart" viewBox="0 0 ${width} ${height}" role="img" aria-label="CPU, memory and disk over the last hour" preserveAspectRatio="none">${line('cpuPercent','#ffd46c')}${line('memoryPercent','#65d7af')}${line('diskPercent','#5fe0db')}</svg><p class="muted small">CPU gold · memory mint · disk teal, over the last ${series.length} samples; a gap is a reading the host did not give.</p>`;
}
function operationsPanel(){
  const metrics=opsCache;
  const body=metrics?`<div class="dq-ops-gauges">${opsGauge('CPU',metrics.host?.cpuPercent,metrics.host?.loadAverage?`load ${metrics.host.loadAverage.map(value=>value.toFixed(2)).join(' ')}`: '')}${opsGauge('Memory',metrics.host?.memoryPercent)}${opsGauge('Disk',metrics.host?.diskPercent)}</div><div class="dq-ops-latency"><span><b>${metrics.latency.p50} ms</b> p50</span><span><b>${metrics.latency.p95} ms</b> p95</span><span><b>${metrics.latency.p99} ms</b> p99</span><span><b>${metrics.requests.lifetimeTotal}</b> requests since start</span><span><b>${Object.entries(metrics.requests.byStatus||{}).filter(([status])=>Number(status)>=500).reduce((sum,[,count])=>sum+Number(count),0)}</b> server errors</span></div>${opsBars(metrics.series)}${opsHostChart(metrics.host?.series)}${opsFunnel(metrics.funnel)}${metrics.recentErrors?.length?`<div class="dq-ops-errors">${metrics.recentErrors.map(error=>`<p><code>${esc(error.id)}</code> ${esc(error.method)} ${esc(error.path)} · ${error.status} · ${esc(error.at.slice(11,19))} · ${esc(error.message)}</p>`).join('')}</div>`:'<p class="muted small">No server errors recorded since the last restart.</p>'}<p class="muted small">Up ${Math.floor(metrics.uptimeSec/3600)}h ${Math.floor(metrics.uptimeSec%3600/60)}m · RSS ${(metrics.process.rssBytes/1048576).toFixed(1)} MB. A 5xx response carries an <code>X-DQ-Error-Id</code> that matches the id here.</p>`:'<p class="muted small">Request latency, host CPU/memory/disk and the last error traces. Loaded on demand; nothing leaves this server.</p>';
  return `<section class="panel span12 dq-ops"><div class="row between"><h2>Operations</h2><button class="btn small" type="button" data-ops-refresh>${metrics?'Refresh':'Load metrics'}</button></div>${body}</section>`;
}
let usersCache=null;
async function loadUsers(){try{usersCache=await api('admin/users')}catch(e){usersCache={error:e.message}};render()}
function usersScreen(){if(model.user?.role!=='master')return '<div class="notice">Game Master only.</div>';if(!usersCache){loadUsers();return '<div class="boot">Loading users...</div>'}if(usersCache.error)return `<div class="notice">${esc(usersCache.error)}</div><button class="btn" data-refresh-users>Retry</button>`;const u=usersCache.users||[];return `<div class="grid"><section class="panel span12"><div class="row between"><h2>Registered users</h2><span class="pill good">${usersCache.count} account${usersCache.count===1?'':'s'} · ${usersCache.activeSessions} active session${usersCache.activeSessions===1?'':'s'}</span></div><p class="muted small">Master-only view. Password hashes and session tokens are never shown.</p><div class="tablewrap"><table class="dq-responsive-table dq-users-table"><thead><tr><th>Username</th><th>Role</th><th>Player</th><th>Registered</th></tr></thead><tbody>${u.map(x=>`<tr><td data-label="Username"><b>${esc(x.username)}</b></td><td data-label="Role"><span class="pill ${x.role==='master'?'good':''}">${x.role==='master'?'Game Master':'Player'}</span></td><td data-label="Player">${x.role==='player'?esc(x.playerName||'—')+' '+avatarSvg(x.avatar):'—'}</td><td data-label="Registered">${esc(String(x.registeredAt).slice(0,10))}</td></tr>`).join('')||'<tr><td colspan="4">No registered users yet</td></tr>'}</tbody></table></div><button class="btn small" data-refresh-users>Refresh</button></section></div>`}

const AVATAR_CHOICES=['🦊','🐉','🐈','🦄','🦉','🐼','🐺','🦋','🐘'];
function resetPickerFromProfile(){
  pickAvatar=model.user?.role==='player'&&!model.onboardingComplete;
  pickedAvatar=AVATAR_CHOICES.includes(model.player?.avatar)?model.player.avatar:AVATAR_CHOICES[0];
}
function renderAvatarPicker(){
  const names={'🦊':'Fox','🐉':'Dragon','🐈':'Cat','🦄':'Unicorn','🦉':'Owl','🐼':'Panda','🐺':'Wolf','🦋':'Butterfly','🐘':'Ellie'};
  app.innerHTML=`<main class="onboard avatar-stage">
    <div class="onboard-brand">${icon('elephantbow')} DIPLOMA QUEST</div>
    <section class="onboard-card avatar-stage-card">
      <div class="onboard-top"><span class="eyebrow">CREATE YOUR ADVENTURE</span><span class="muted small">FIRST STEP</span></div>
      <div class="avatar-stage-intro"><div class="avatar-stage-ellie" role="img" aria-label="Ellie the elephant, your quest guide"></div><div><h1>Choose your hero</h1><p>Hey, Tay! Choose the character you want to explore with. Ellie can be your avatar too.</p></div></div>
      <div class="picker-row" role="group" aria-label="Choose your avatar">${AVATAR_CHOICES.map(a=>`<button type="button" class="avatar-choice ${pickedAvatar===a?'selected':''}" aria-label="${names[a]} avatar" aria-pressed="${pickedAvatar===a}" data-pick-avatar="${a}">${avatarSvg(a)}<span>${names[a]}</span></button>`).join('')}</div>
      <p class="muted small">You can change your character anytime in Profile &amp; Settings.</p>
      <div class="onboard-actions"><button type="button" class="btn" data-action="logout">Sign out</button><button class="btn primary" data-avatar-confirm>Continue with ${names[pickedAvatar]} →</button></div>
    </section>
    ${versionChip()}
  </main>`;
}

async function startFocus(){
  try{const r=await api('focus/start',{preset:focusPreset,...(focusCourseAllowed()?{course_id:focusCourseAllowed()}:{})});saveFocusSession(r);render();notify(`Timer started — ${r.minutes} minutes on the server clock.`)}
  catch(e){notify(e.status===409?'A timer is already running on another tab or device. Finish it there or use Record an offline session if you finished studying.':e.message)}
}
async function cancelFocus(){
  if(!focusSession)return;
  try{await api('focus/cancel',{sessionId:focusSession.sessionId});saveFocusSession(null);render();notify('Timer cancelled.')}
  catch(e){if(e.status===409){saveFocusSession(null);render()}notify(e.message)}
}
async function completeFocus(){
  if(!focusSession)return;
  try{const r=await api('focus/complete',{sessionId:focusSession.sessionId});saveFocusSession(null);await refresh();celebrateFocusComplete(r)}
  catch(e){notify(e.message)}
}
// The victory beats share one treatment: the Ellie celebrate pose (the popup's milestone
// treatment), the server's numbers popping in, and a short wash over the scene. Session
// complete, arcade jackpot / four of a kind, world unseal and the world crest claim call it;
// render() never emits the beat markup, so re-rendering a completed state cannot replay it.
// Under prefers-reduced-motion the same markup settles to a static end state (numbers
// visible, no motion) through style.css.
function celebrateBeat(title,parts,em='trophy',ellieState='celebrate'){
  popup(title,`<p class="dq-payout-beat" aria-label="${parts.join(', ')}">${parts.map((part,i)=>`<span class="dq-payout-pop" data-beat="${i}">${esc(part)}</span>${i<parts.length-1?'<span class="dq-payout-sep" aria-hidden="true"> · </span>':''}`).join('')}</p>`,em,true,ellieState)
}
function celebrateFocusComplete(r){
  celebrateBeat('Timed session complete!',[`+${r.xp} XP`,`+${r.coins} study coins`,`+${r.spins} tickets`],'quests')
}
function startFocusTicker(){
  clearInterval(focusTicker);focusTicker=null;
  if(screen!=='quests'||!focusSession)return;
  focusTicker=setInterval(()=>{
    const el=document.querySelector('[data-focus-countdown]');if(!el)return;
    el.textContent=focusRemainingLabel();
    const finish=document.querySelector('[data-focus-finish]');if(finish)finish.disabled=focusServerRemaining()>0;
  },1000);
}
// A draft is local work-in-progress: it never implies a submission, a grade or USCI
// state. The server owns the revision number, and this screen shows it, so two devices
// cannot silently overwrite each other's work.
let coursework={drafts:[],checkpoints:[],loaded:false,error:''};
let draftEdit=null,draftNew=false,draftTimer=null,draftConflictRevision=null,draftReturnCourse=null;
const draftAge=iso=>{const m=Math.floor((Date.now()-Date.parse(iso))/60000);if(!Number.isFinite(m))return '';if(m<1)return 'just now';if(m<60)return m+'m ago';const h=Math.floor(m/60);return h<24?h+'h ago':Math.floor(h/24)+'d ago'};
function setDraftStatus(text,tone){const el=document.querySelector('[data-draft-status]');if(!el)return;el.textContent=text;el.dataset.tone=tone||''}
function clearDraftTimer(){if(draftTimer){clearTimeout(draftTimer);draftTimer=null}}
async function loadCoursework(){
  try{const r=await api('drafts');coursework={drafts:r.drafts||[],checkpoints:r.checkpoints||[],loaded:true,error:''}}
  catch(e){coursework={drafts:[],checkpoints:[],loaded:true,error:e.message}}
  render();
}
async function refreshDraftList(){
  try{const r=await api('drafts');coursework={drafts:r.drafts||[],checkpoints:r.checkpoints||[],loaded:true,error:''}}catch{}
}
function draftEditor(){
  const d=draftEdit;
  return `<div class="dq-coursework">
    <div class="row between dq-draft-bar">
      <button class="btn small" data-draft-back>${draftReturnCourse?'← Back to lesson':'← All drafts'}</button>
      <span class="pill">${d.id?`Revision ${d.revision}`:'New draft'}</span>
    </div>
    <section class="panel dq-draft-editor">
      <label class="field">Assignment reference<input data-draft-ref value="${esc(d.assignment_ref)}" maxlength="200" placeholder="e.g. usci:course/lesson/assignment" ${d.id?'readonly':''}></label>
      <label class="field">Title<input data-draft-title value="${esc(d.title)}" maxlength="200" placeholder="What is this work?"></label>
      <label class="field">Draft<textarea data-draft-body rows="14" maxlength="200000" placeholder="Write your answer here. It saves to this account, so it follows you to another device.">${esc(d.body)}</textarea></label>
      <div class="dq-draft-conflict" data-draft-conflict hidden></div>
      <p class="muted small" data-draft-status aria-live="polite"></p>
      <div class="row dq-draft-actions">
        <button class="btn primary" data-draft-save>Save now</button>
        <button class="btn small" data-draft-copy>Copy text</button>
        <a class="btn small" href="${esc(usciInfo().portal)}" target="_blank" rel="noopener">Open USCI ↗</a>
        ${d.id?`<a class="btn small" href="/api/drafts/${esc(d.id)}/export" download="draft-${esc(d.assignment_ref.replace(/[^a-z0-9]+/gi,'-'))}.json">Export JSON</a><button class="btn small" data-draft-discard>Discard draft</button>`:''}
      </div>
      <p class="muted small">This is a local draft. Nothing is submitted to USCI, and no grade or credit comes from it. Use Copy text, then paste it into the official assignment in USCI; USCI remains the authority for both.</p>
    </section>
  </div>`;
}
function humanAssignmentRef(ref){
  const text=String(ref||'');
  const mod=/^usci:([^/]+)\/module-(\d+)$/i.exec(text);
  if(mod){const c=activityCourse(mod[1]);return c?`${c.code} · Lesson ${mod[2]}`:`${mod[1]} · Lesson ${mod[2]}`}
  const path=/^usci:([^/]+)\/(.+)$/i.exec(text);
  if(path){const c=activityCourse(path[1]);return c?`${c.code} · ${path[2].replace(/\//g,' / ')}`:`${path[1]} · ${path[2]}`}
  return text;
}
function humanCheckpoint(c){
  const ref=String(c?.ref||'');
  const m=/^([^#]+)#(\d+)$/.exec(ref);
  const label=m?(()=>{const course=activityCourse(m[1]);const mod=course?.modules[Number(m[2])];return course?(mod?`${course.code} · Lesson ${Number(m[2])+1}: ${mod.name}`:`${course.code} · Lesson ${Number(m[2])+1}`):`${m[1]} · Lesson ${Number(m[2])+1}`})():humanAssignmentRef(ref);
  const pos=c?.position==='opened'?'Opened':String(c?.position||'Saved');
  return `${label} · ${pos}`;
}
function courseworkScreen(){
  // An editor opened from a lesson is usable before the list has been fetched.
  if(draftEdit)return draftEditor();
  if(!coursework.loaded)return '<div class="notice">Loading your drafts…</div>';
  const list=coursework.drafts.length
    ?coursework.drafts.map(d=>`<article class="panel dq-draft-row">
        <div class="row between"><strong>${esc(d.title||humanAssignmentRef(d.assignment_ref))}</strong><span class="pill">r${d.revision}</span></div>
        <p class="muted small">${esc(humanAssignmentRef(d.assignment_ref))} · ${esc(draftAge(d.updated))}</p>
        <p class="dq-draft-excerpt">${esc(d.excerpt||'Empty draft')}</p>
        <div class="row"><button class="btn small primary" data-draft-open="${esc(d.id)}">Open</button><a class="btn small" href="/api/drafts/${esc(d.id)}/export" download="draft-${esc(d.assignment_ref.replace(/[^a-z0-9]+/gi,'-'))}.json">Export</a></div>
      </article>`).join('')
    :'<p class="muted">No drafts yet. A draft is your own work-in-progress; it never counts as a submission.</p>';
  return `<div class="dq-coursework">
    <section class="panel dq-draft-new">
      <h2>Coursework drafts</h2>
      <p class="muted small">Write here, close the app, and pick the work back up on your phone. Every save carries a revision, so a device that was offline cannot overwrite newer work without you seeing it.</p>
      ${draftNew?`<div class="row dq-draft-create"><input data-new-ref maxlength="200" placeholder="Assignment reference (e.g. usci:EL001/w3/a2)"><input data-new-title maxlength="200" placeholder="Title"><button class="btn primary small" data-draft-create>Start draft</button><button class="btn small" data-draft-cancel>Cancel</button></div>`:`<button class="btn primary" data-draft-new>Start a new draft</button>`}
    </section>
    ${coursework.error?`<div class="notice warnNotice">Could not load drafts: ${esc(coursework.error)}</div>`:''}
    ${list}
    ${coursework.checkpoints.length?`<section class="panel"><h3>Reading positions</h3>${coursework.checkpoints.slice(0,8).map(c=>`<p class="muted small">${esc(humanCheckpoint(c))} <span class="tiny">${esc(draftAge(c.updated))}</span></p>`).join('')}</section>`:''}
  </div>`;
}
async function openDraft(id){
  try{const d=await api('drafts/'+encodeURIComponent(id));draftEdit={id:d.id,assignment_ref:d.assignment_ref,title:d.title,body:d.body,revision:d.revision,dirty:false,saving:false};render()}
  catch(e){notify(e.message)}
}
async function saveDraft(){
  const d=draftEdit;
  if(!d||d.saving)return;
  clearDraftTimer();
  if(!d.dirty)return;
  if(!d.assignment_ref.trim()){setDraftStatus('Give the draft an assignment reference first.','warn');return}
  d.saving=true;setDraftStatus('Saving…');
  const payload={source:'usci',assignment_ref:d.assignment_ref.trim(),title:d.title,body:d.body};
  if(d.id){payload.draft_id=d.id;payload.revision=d.revision}
  try{
    const r=await api('drafts',payload);
    d.id=r.draft.id;d.revision=r.draft.revision;d.dirty=false;
    setDraftStatus(`Saved · revision ${d.revision}`);
    refreshDraftList();
  }catch(e){
    if(e.status===409&&e.payload&&e.payload.revision!=null)showDraftConflict(e.payload);
    else setDraftStatus('Not saved: '+e.message+' Your text is still here.','warn');
  }finally{d.saving=false}
}
function showDraftConflict(payload){
  const box=document.querySelector('[data-draft-conflict]');
  if(!box)return;
  const revision=Number(payload.revision);
  draftConflictRevision=revision;
  box.hidden=false;
  box.innerHTML=`<strong>This draft changed on another device.</strong><p class="small">The server holds revision ${revision}. Loading it replaces what is in this box; overwriting keeps yours and moves the revision forward.</p><div class="row"><button class="btn small" data-draft-resolve="theirs">Load revision ${revision}</button><button class="btn small primary" data-draft-resolve="mine">Overwrite with mine</button></div>`;
  setDraftStatus('Not saved — the draft changed elsewhere.','warn');
}
// V6: above 1100px the arcade becomes two columns - the cabinet on the left and a
// rail (paytable & rules, weekly allowance, World Boss) on the right. The rail is
// assembled at runtime so the phone and tablet flow keep the exact single-column
// DOM arcade.js renders; a breakpoint change re-files the same nodes.
const arcadeWide=matchMedia('(min-width:1101px)');
function layoutArcade(){
  const arcade=app.querySelector('[data-arcade]');
  if(!arcade)return;
  const hr=arcade.querySelector('.dq-hr'),meter=arcade.querySelector('.dq-arcade-meter'),boss=arcade.querySelector('.dq-boss'),paytable=arcade.querySelector('.dq-hr-paytable'),side=arcade.querySelector('.dq-arcade-side');
  if(!hr||!meter)return;
  if(arcadeWide.matches){
    if(side)return;
    const rail=document.createElement('div');
    rail.className='dq-arcade-side';
    arcade.insertBefore(rail,hr.nextSibling);
    if(paytable){paytable.open=true;rail.appendChild(paytable)}
    rail.appendChild(meter);
    if(boss)rail.appendChild(boss);
  }else if(side){
    if(paytable){paytable.open=false;hr.querySelector('.dq-hr-controls')?.appendChild(paytable)}
    arcade.insertBefore(meter,side);
    if(boss)arcade.insertBefore(boss,side);
    side.remove();
  }
}
arcadeWide.addEventListener('change',layoutArcade);
function renderContent(){if(!model){app.innerHTML=`<div class="boot">${icon('elliehero')}<br>Loading...</div>`;return}if(!model.authenticated){authScreen();return}if(model.offline){shell(offlineScreen());return}if(model.user?.role==='player'&&pickAvatar){renderAvatarPicker();return}
if(model.user?.role==='player'&&(!model.onboardingComplete||introReplay)){screen='quests';shell(quests());renderIntro(app,esc,introPage);return}shell(({dashboard,quests,arcade:arcadeUI.render,map:chapterMap,shop,import:imports,profile:profileScreen,master,users:usersScreen,coursework:courseworkScreen})[screen]());if(screen==='arcade')arcadeUI.maybeVisit()}
function render(){applyNewYearMode(model?.newyear?.active===true);renderContent();layoutArcade();syncBirthday();startFocusTicker();startNewYearCountdown();notifications.renderBadge();paintLock();dirtyForm=false}
app.addEventListener('change',e=>{const sel=e.target.closest?.('[data-focus-course]');if(!sel)return;focusCourse=sel.value;render()});
// Typing marks the draft dirty and schedules a save; nothing here ever submits it anywhere.
app.addEventListener('input',e=>{
  const body=e.target.closest('[data-draft-body]'),title=e.target.closest('[data-draft-title]'),ref=e.target.closest('[data-draft-ref]');
  if((!body&&!title&&!ref)||!draftEdit)return;
  if(body)draftEdit.body=body.value;
  if(title)draftEdit.title=title.value;
  if(ref&&!draftEdit.id)draftEdit.assignment_ref=ref.value;
  draftEdit.dirty=true;
  setDraftStatus('Unsaved changes…','warn');
  clearDraftTimer();
  draftTimer=setTimeout(()=>saveDraft(),1200);
});
document.addEventListener('click',e=>{const panel=document.getElementById('nav-more');if(!panel||panel.hidden)return;if(e.target.closest('#nav-more')||e.target.closest('[data-nav-more]'))return;panel.hidden=true;document.querySelector('[data-nav-more]')?.setAttribute('aria-expanded','false')});
app.addEventListener('toggle',e=>{const fold=e.target.closest?.('details[data-fold]');if(!fold)return;if(fold.open)openFolds.add(fold.dataset.fold);else openFolds.delete(fold.dataset.fold)},{capture:true});
document.addEventListener('keydown',e=>{if(e.key!=='Escape')return;const panel=document.getElementById('nav-more');if(!panel||panel.hidden)return;panel.hidden=true;document.querySelector('[data-nav-more]')?.setAttribute('aria-expanded','false')});
app.addEventListener('click',async e=>{const b=e.target.closest('button');if(!b)return;if(b.dataset.newyearPromise!==undefined){b.disabled=true;try{const r=await api('newyear/promise',{});await refresh();const reward=r.reward||{},bits=[];if(reward.xp)bits.push(`+${reward.xp} XP`);if(reward.coins)bits.push(`+${reward.coins} arcade coins`);const milestone=r.milestone?.unlocked?.length?`<p><b>${esc(r.milestone.label||'Seasonal gear unlocked')}</b> — equip it in your Profile.</p>`:'';popup("New Year's promise!",`<p>${esc(r.prompt||'One small step toward the year ahead.')}</p><p>${esc(reward.label||'A small New Year surprise')}</p><p><b>${esc(bits.join(' · '))}</b></p>${milestone}`,'sparkle')}catch(ex){b.disabled=false;notify(ex.message)}return}if(b.dataset.navMore!==undefined){const panel=document.getElementById('nav-more');if(panel){const open=panel.hidden;panel.hidden=!open;b.setAttribute('aria-expanded',String(open))}return}if(b.dataset.eventPreview!==undefined){try{await birthday.preview()}catch(ex){notify(ex.message)}return}if(b.dataset.authMode){authMode=b.dataset.authMode;authScreen();return}if(b.dataset.showPassword!==undefined){const input=b.parentElement.querySelector('input');input.type=input.type==='password'?'text':'password';b.textContent=input.type==='password'?'Show':'Hide';return}if(b.dataset.offlineRetry!==undefined){refresh().catch(e=>notify(e.message));return}
if(b.dataset.draftNew!==undefined){draftNew=true;draftReturnCourse=null;render();return}
if(b.dataset.draftCancel!==undefined){draftNew=false;render();return}
if(b.dataset.draftCreate!==undefined){const ref=document.querySelector('[data-new-ref]')?.value.trim()||'',title=document.querySelector('[data-new-title]')?.value.trim()||'';if(!ref)return notify('Give the draft an assignment reference.');try{const r=await api('drafts',{source:'usci',assignment_ref:ref,title,body:''});draftNew=false;draftReturnCourse=null;draftEdit={id:r.draft.id,assignment_ref:r.draft.assignment_ref,title:r.draft.title,body:'',revision:r.draft.revision,dirty:false,saving:false};render()}catch(ex){notify(ex.message)}return}
if(b.dataset.draftOpen){draftReturnCourse=null;openDraft(b.dataset.draftOpen);return}
if(b.dataset.draftCopy!==undefined){navigator.clipboard?.writeText(draftEdit?.body||'').then(()=>notify('Draft text copied. Paste it into the official USCI assignment.')).catch(()=>notify('Copy manually from the draft box.'));return}
if(b.dataset.resume!==undefined){openLesson(Number(b.dataset.resume));return}
if(b.dataset.lessonDraft!==undefined){openLessonDraft(Number(b.dataset.lessonDraft));return}
if(b.dataset.draftSave!==undefined){draftEdit.dirty=true;saveDraft();return}
if(b.dataset.draftBack!==undefined){
  // Leaving with unsaved text would silently drop it, so save first and stay put
  // if the save conflicts or fails; the conflict panel then owns the decision.
  if(draftEdit?.dirty){await saveDraft();if(draftEdit?.dirty){notify('Not saved yet. Resolve the draft before leaving.');return}}
  clearDraftTimer();
  const backTo=draftReturnCourse;
  draftEdit=null;draftReturnCourse=null;
  if(backTo){selectedCourse=backTo;screen='map';render();loadWorkspace(backTo)}
  else{render();loadCoursework()}
  return
}
if(b.dataset.draftDiscard!==undefined){if(!draftEdit?.id)return;if(!confirm('Discard this draft? The text is removed from every device and cannot be recovered.'))return;try{await api('drafts/'+encodeURIComponent(draftEdit.id)+'?revision='+draftEdit.revision,undefined,'DELETE');clearDraftTimer();draftEdit=null;notify('Draft discarded');loadCoursework()}catch(ex){notify(ex.status===409?'That draft changed elsewhere. Reload it before discarding.':ex.message)}return}
if(b.dataset.draftResolve){const mode=b.dataset.draftResolve,box=document.querySelector('[data-draft-conflict]');if(box)box.hidden=true;
  if(mode==='theirs'){const id=draftEdit?.id;if(id)openDraft(id).then(()=>setDraftStatus('Loaded the newer revision.'));return}
  // Overwriting means: accept the server's revision number as the base, then write over it.
  if(draftConflictRevision!=null)draftEdit.revision=draftConflictRevision;
  draftConflictRevision=null;draftEdit.dirty=true;saveDraft();return}if(b.dataset.elliePreview!==undefined){
  const moods={welcome:'Welcome to your adventure!',guide:'One lesson at a time. I can help!',thinking:'What would you like to explore next?',celebrate:'You did it! I knew you could!',encourage:'Keep going. You have got this!'};
  const mood=b.dataset.elliePreview;
  const gallery=b.closest('.dq-ellie-gallery-panel')?.querySelector('.dq-ellie-gallery');
  if(gallery&&Object.hasOwn(moods,mood)){
    gallery.dataset.ellieState=mood;
    gallery.querySelector('.dq-ellie-gallery-caption').textContent=moods[mood];
    b.parentElement.querySelectorAll('[data-ellie-preview]').forEach(x=>x.setAttribute('aria-pressed',String(x===b)));
  }return;
}
if(b.dataset.consent){const key=b.dataset.consent;const on=b.getAttribute('aria-pressed')!=='true';try{const r=await api('consent',{category:key,granted:on});model.consent=r.categories;notify(on?'Consent granted':'Consent withdrawn');render()}catch(ex){notify(ex.message)}return}
if(b.dataset.notePref){const kind=b.dataset.notePref;const on=b.getAttribute('aria-pressed')!=='true';try{model.notifications=await api('notifications/prefs',{kind,enabled:on});b.setAttribute('aria-pressed',String(on));b.textContent=on?'On':'Off';b.classList.toggle('primary',on);notify(on?'Note turned on':'Note turned off')}catch(ex){notify(ex.message)}return}
if(b.dataset.ellieEncourage!==undefined){
  const guide=b.closest('.dq-ellie-guide');
  if(guide){guide.dataset.ellieState='encourage';const message=guide.querySelector('.dq-ellie-dialogue p');if(message)message.textContent='You can do this! One lesson at a time. I’ll celebrate every real step with you.';b.innerHTML=`${icon('sparkle')} Back to the adventure`;b.removeAttribute('aria-label');b.disabled=true;}
  return;
}
if(b.dataset.ellieTip!==undefined){
  const guide=b.closest('.dq-ellie-guide');
  if(guide){const message=guide.querySelector('.dq-ellie-dialogue p');
    const hints=availableEllieHints();
    if(hints.length){ellieHintIndex=(ellieHintIndex+1)%hints.length;if(message)message.textContent=hints[ellieHintIndex];guide.dataset.ellieState='thinking';return;}
    if(message)message.textContent='Pick one lesson. Study for 25 minutes. Then record your session here. Small steps add up!';
    guide.dataset.ellieState='thinking';b.innerHTML=`${icon('sparkle')} Encourage me`;b.setAttribute('aria-label','Encourage me');b.removeAttribute('data-ellie-tip');b.setAttribute('data-ellie-encourage','');
  }return;
}
if(b.dataset.mfaCancel!==undefined){mfaChallenge=null;mfaEnroll=null;render();return}
if(b.dataset.acceptPolicy!==undefined){return action('policy/accept',{})}
if(b.dataset.exportData!==undefined){try{const r=await fetch('/api/export',{credentials:'same-origin'});if(!r.ok)throw Error('Export failed ('+r.status+')');const blob=await r.blob();const link=document.createElement('a');const href=URL.createObjectURL(blob);link.href=href;link.download='diploma-quest-export.zip';document.body.append(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(href),10000);notify('Your export is downloading.')}catch(ex){notify(ex.message)}return}
if(b.dataset.introReplay!==undefined){introReplay=true;introPage=0;render();return}if(b.dataset.introBack!==undefined){introPage=Math.max(0,introPage-1);render();return}if(b.dataset.introNext!==undefined){if(introPage<introSlides.length-1){introPage++;render()}else await finishIntro(true);return}if(b.dataset.introSkip!==undefined){await finishIntro(false);return}
if(b.dataset.pickAvatar!==undefined){pickedAvatar=b.dataset.pickAvatar;render();return}
if(b.dataset.avatarConfirm!==undefined){try{await api('profile',{name:model.player?.name||'Player',avatar:pickedAvatar});pickAvatar=false;model=await api('bootstrap');introPage=0;render()}catch(ex){notify(ex.message)}return}
if(b.dataset.opsRefresh!==undefined){try{const [metrics,funnel]=await Promise.all([api('ops/metrics'),api('ops/funnel')]);opsCache={...metrics,funnel};render()}catch(ex){notify(ex.message)}return}
if(b.dataset.refreshUsers!==undefined){usersCache=null;loadUsers();return}if(b.dataset.accountStatus!==undefined){try{const result=await api('admin/status');const container=document.querySelector('#account-status');container.textContent=result.playerRegistered?'Registered: '+result.player.name+' ('+result.player.username+'). Intro: '+(result.player.onboardingComplete?'completed':'not completed')+'. Study activities: '+result.player.activityCount+'.':'No player account has been registered yet.'}catch(ex){notify(ex.message)}return}if(b.dataset.nav)return nav(b.dataset.nav);if(arcadeUI.handleClick(b))return;if(b.dataset.ellieAsk!==undefined){openEllieAsk(b.dataset.ellieAsk);return}if(b.dataset.ellieQuiz!==undefined){openEllieQuiz(b.dataset.ellieQuiz);return}if(b.dataset.ellieOpt!==undefined){if(ellieStudy){const [qi,oi]=b.dataset.ellieOpt.split(':').map(Number);ellieStudy.answers[qi]=oi;render()}return}if(b.dataset.ellieSubmit!==undefined){submitEllieQuiz();return}if(b.dataset.ellieClose!==undefined){ellieStudy=null;render();return}if(b.dataset.trailClaim!==undefined){const [world,tile]=b.dataset.trailClaim.split(':').map(Number);return action('trail/claim',{world,tile},r=>{const w=r.trail?.worlds?.[world];if(r.crest)return celebrateBeat('World crest earned!',[`${w?.name||'World'} crest`,`+${r.tickets} tickets`],'trophy');popup('Trail reward!',`<p>+${r.tickets} tickets</p>`,'star')})}if(b.dataset.focusStart!==undefined)return startFocus();if(b.dataset.focusFinish!==undefined)return completeFocus();if(b.dataset.focusCancel!==undefined)return cancelFocus();if(b.dataset.focusPause!==undefined){focusPaused()?resumeFocus():pauseFocus();return}if(b.dataset.dailyClaim!==undefined)return action('daily/claim',{},r=>popup('Daily quest complete!',`<p>+${r.xp} XP</p>`,'star'));if(b.dataset.streakRepair!==undefined)return action('streak/repair',{},r=>popup('Streak repaired!',`<p>Your ${r.streak.current}-day streak is safe — keep studying to grow it.</p>`,'star'));if(b.dataset.weeklyGoalClaim!==undefined)return action('weekly-goal/claim',{},r=>popup(r.remainingCoins>0?'Weekly contract paid in part':'Weekly contract complete!',r.remainingCoins>0?`<p>+${r.coins} coins now. <strong>${r.remainingCoins}</strong> stay claimable once the funded budget frees up.</p>`:`<p>+${r.coins} bonus coins</p>`,'star'));if(b.dataset.gear!==undefined){const [kind,item]=b.dataset.gear.split(':');return action('gear/equip',{kind,item})}if(b.dataset.gearBuy!==undefined)return action('gear/buy',{item:b.dataset.gearBuy},()=>notify('Cosmetic unlocked!'));if(b.dataset.powerRevoke!==undefined)return action('powers/revoke',{id:b.dataset.powerRevoke});if(b.dataset.battleSet!==undefined)return startBattle(b.dataset.battleSet);if(b.dataset.battleAuto!==undefined)return startBattle();if(b.dataset.battleOpt!==undefined){const [qi,oi]=b.dataset.battleOpt.split(':').map(Number);battle.answers[qi]=oi;render();return}if(b.dataset.battleSubmit!==undefined)return submitBattle();if(b.dataset.battleCancel!==undefined){battle=null;render();return}if(b.dataset.battleResultClose!==undefined){battleResult=null;render();return}if(b.dataset.dailyOpt!==undefined){const [qi,oi]=b.dataset.dailyOpt.split(':').map(Number);if(dailyAnswers){dailyAnswers.answers[qi]=oi;render()}return}if(b.dataset.dailySubmit!==undefined)return submitDailyBattle();if(b.dataset.eventEnd!==undefined)return action('events/end',{id:b.dataset.eventEnd},()=>notify('Event ended'));if(b.dataset.focusPreset!==undefined){focusPreset=b.dataset.focusPreset;render();return}if(b.dataset.world!==undefined){worldIndex=Number(b.dataset.world);selectedCourse=null;location.hash=worldIndex===-1?'':'world'+worldIndex;return render()}if(b.dataset.course)return openCourse(b.dataset.course);if(b.dataset.module){const [course_id,index]=b.dataset.module.split(':');if(!confirm('Record independent practice for this module? Reviews unlock seven days after the last practice.'))return;return action('practice',{course_id,index:Number(index)},r=>popup(r.review?'Review complete!':'Module practiced!',`<p>+${r.xp} XP · +${r.coins} coins · +${r.spins} tickets</p>`,r.review?'star':'scroll'))}
if(b.dataset.reward){if(confirm('Redeem this reward? The Game Master will mark it delivered later.'))return action('redeem',{id:b.dataset.reward})}if(b.dataset.milestone){if(confirm('Award this verified milestone from the funded reserve?'))return action('milestone',{id:b.dataset.milestone})}if(b.dataset.fulfill)return action('fulfill',{id:b.dataset.fulfill});if(b.dataset.cheer!==undefined)return action('cheer',{},r=>popup('A cheer for '+(model.player?.name||'Tay'),`<p>${esc(r?.line||'The line is on its way.')}</p>`,'star'));if(b.dataset.review){const [id,decision]=b.dataset.review.split(':');if(!confirm(decision==='accept'?'Confirm you personally inspected the original USCI portal evidence and it shows completed?':'Reject this record?'))return;return action('evidence/review',{id,decision})}if(b.dataset.reviewSchedule){const [id,decision]=b.dataset.reviewSchedule.split(':');if(!confirm(decision==='verify'?'Confirm verifying this USCI course schedule snapshot?':'Flag this USCI schedule snapshot?'))return;return action('import/schedule/review',{id,decision})}
if(b.dataset.action==='focus'){const preset=FOCUS_PRESETS[focusPreset]||FOCUS_PRESETS.classic;if(confirm(`Confirm a completed ${preset.minutes}-minute study session?`))return action('focus',{preset:focusPreset,...(focusCourseAllowed()?{course_id:focusCourseAllowed()}:{})},r=>popup('Quest complete!',`<p>+${r.xp} XP · +${r.coins} study coins · +${r.spins} tickets earned.</p>`,'quests'))}if(b.dataset.action==='weekly')return action('weekly',{},r=>popup('Mystery vault opened!',`<p>${esc(r.prize)} · +${r.xp} XP · +${r.spins} tickets</p>`,'star'));if(b.dataset.action==='fund'){if(confirm('Record this week’s $25 budget allocation?'))return action('fund',{})}if(b.dataset.action==='invite'){try{const r=await api('invite',{});document.querySelector('#invite-result').innerHTML=`<div class="notice"><div class="tiny">Share this single-use code privately (expires in 72 hours):</div><p class="code">${esc(r.invite)}</p><button class="btn small" data-copy="${esc(r.invite)}">Copy invitation</button></div>`}catch(e){notify(e.message)}}if(b.dataset.copy){navigator.clipboard?.writeText(b.dataset.copy).then(()=>notify('Copied')).catch(()=>notify('Copy manually'))}if(b.dataset.action==='logout'){authMode='login';mfaEnroll=null;mfaChallenge=null;focusSession=null;ellieStudy=null;lastUserId=null;await action('logout',{});screen='dashboard';model=await api('bootstrap');render()}});
let treasureHold;
function birthdayWishPanel(){
  const gift=model.claims?.find(c=>c.reward_id==='birthday-wish-2026');if(!gift)return '';
  const wish=gift.birthday_wish||'';
  return `<section class="panel"><h3>Your birthday wish</h3><p>The wish is entirely your choice, Tay. Choose anything you wish for. No coins to spend.</p>${model.user.role==='player'&&!gift.fulfilled?`<form data-form="birthday/wish"><label class="field">What is your birthday wish?<textarea name="wish" required maxlength="500" rows="3">${esc(wish)}</textarea></label><button class="btn primary" type="submit">Save my wish</button></form>`:`<p>${esc(wish||'Tay can choose her wish whenever she is ready.')}</p>`}</section>`;
}
function revealTreasure(){
  const claimed=model.claims?.some(c=>c.reward_id==='birthday-wish-2026');
  popup('A treasure just for you',`<p>I love you, Tailer. Some treasures are simply yours. ♡</p><p><b>Birthday wish voucher</b></p><p>The wish is entirely your choice, Tay. Choose anything you wish for. Save your choice in the Reward Vault whenever you are ready. No coins to spend.</p>${claimed?'<p>Saved in your Reward Vault. This present is already yours.</p>':'<button class="btn primary" data-birthday-present>Claim my birthday present</button>'}`,'heart');
}
app.addEventListener('pointerdown',e=>{if(e.target.closest('[data-treasure]'))treasureHold=setTimeout(revealTreasure,700)});
for(const name of ['pointerup','pointercancel','pointerleave'])app.addEventListener(name,()=>clearTimeout(treasureHold));
app.addEventListener('keydown',e=>{if(e.target.closest('[data-treasure]')&&['Enter',' '].includes(e.key)){e.preventDefault();revealTreasure()}});
arcadeUI.bind(app);
overlay.addEventListener('click',async e=>{
  if(e.target.dataset.close!==undefined)closePopup();
  // The recovery codes are shown once, inside this dialog, so the download lives here:
  // the app behind it is inert and would never see the click.
  if(e.target.closest('[data-mfa-download]')){const text=`Diploma Quest recovery codes\nEach code works once. Keep this file somewhere safe.\n\n${mfaRecovery.join('\n')}\n`;const blob=new Blob([text],{type:'text/plain'});const link=document.createElement('a');const href=URL.createObjectURL(blob);link.href=href;link.download='diploma-quest-recovery-codes.txt';document.body.append(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(href),10000);return}
  if(e.target.closest('[data-birthday-present]')){
    const button=e.target.closest('button');button.disabled=true;
    try{await api('birthday/present',{});await refresh();revealTreasure()}catch(error){button.disabled=false;notify(error.message)}
  }
});
// A lesson's "Opens USCI" link records which lesson was opened before the new tab
// leaves; the link is a normal anchor, so the browser still opens it.
app.addEventListener('click',e=>{const link=e.target.closest('a[data-usci-module]');if(!link)return;const course=workspace.data?.courses?.[0];if(course&&model.user?.role==='player')saveCheckpoint(`${course.id}#${Number(link.dataset.usciModule)}`)});
app.addEventListener('submit',async e=>{const f=e.target.closest('form[data-form]');if(!f)return;e.preventDefault();const type=f.dataset.form,v=Object.fromEntries(new FormData(f).entries());if(type==='register')v.acceptPolicy=v.acceptPolicy==='on';if(['setup','login','register'].includes(type)){const button=f.querySelector('[type=submit]'),feedback=f.querySelector('.form-feedback');if(feedback)feedback.hidden=true;button.disabled=true;try{const result=await api(type,v);if(result?.mfaRequired){mfaChallenge=result.challenge;button.disabled=false;render();return}await refresh();introPage=0;introReplay=false;screen='dashboard';resetPickerFromProfile();render();window.scrollTo(0,0);applyDeepLink()}catch(ex){if(feedback){feedback.textContent=ex.message;feedback.hidden=false}else notify(ex.message);button.disabled=false}return}
// The second step of a two-step login. A wrong code keeps the challenge; an expired one
// sends the person back to the password form rather than retrying a dead token.
if(type==='login-mfa'){const button=f.querySelector('[type=submit]'),feedback=f.querySelector('.form-feedback');if(feedback)feedback.hidden=true;button.disabled=true;try{await api('login/mfa',{challenge:mfaChallenge,code:v.code});mfaChallenge=null;await refresh();introPage=0;introReplay=false;screen='dashboard';resetPickerFromProfile();render();window.scrollTo(0,0);applyDeepLink()}catch(ex){if(ex.status===401&&/expired|again/i.test(ex.message)){mfaChallenge=null;render();return}if(feedback){feedback.textContent=ex.message;feedback.hidden=false}button.disabled=false}return}
if(type==='mfa-enroll'){const button=f.querySelector('[type=submit]');if(button)button.disabled=true;try{const r=await api('mfa/enroll',{password:v.password});mfaEnroll={secret:r.secret,otpauth:r.otpauth};render()}catch(ex){notify(ex.message);if(button)button.disabled=false}return}
if(type==='mfa-confirm'){const button=f.querySelector('[type=submit]');if(button)button.disabled=true;try{const r=await api('mfa/confirm',{code:v.code});mfaEnroll=null;const codes=r.recoveryCodes||[];if(model?.user)model.user.mfa={enabled:true,pending:false,recoveryRemaining:codes.length};render();recoveryPopup(codes);refresh().catch(()=>{})}catch(ex){notify(ex.message);if(button)button.disabled=false}return}
if(type==='mfa-disable'){const button=f.querySelector('[type=submit]');if(button)button.disabled=true;try{await action('mfa/disable',{password:v.password,code:v.code},()=>notify('Two-step sign-in is off. Your other devices were signed out.'))}finally{if(button)button.disabled=false}return}if(type==='delete-account'){if(!confirm('Delete your account, progress, drafts and evidence? This cannot be undone.'))return;try{await api('account',{password:v.password,confirm:v.confirm},'DELETE');notify('Your account was deleted. Signing out.');setTimeout(()=>location.reload(),1500)}catch(ex){notify(ex.message)}return}
// Confirm-match is checked before anything is sent; the server's own error text is shown on
// failure (via action's notify), and the success notice names what happened to other devices.
// The passwords go only into the request body - nothing is logged or left in the toast.
if(type==='change-password'){if(v.new!==v.confirm){notify('The new passwords do not match');return}const button=f.querySelector('[type=submit]');if(button)button.disabled=true;try{await action('password',{current:v.current,new:v.new},()=>notify('Password changed. Your other devices were signed out.'))}finally{if(button)button.disabled=false}return}
if(type==='ellie-ask'){const s=ellieStudy;if(!s)return;const question=String(v.question||'').trim();if(!question){notify('Ask Ellie a question first');return}const course=model.curriculum.find(c=>c.id===v.course_id),m=course?.modules[Number(v.index)];s.question=question;s.loading=true;s.error='';render();try{const r=await api('study/ask',{question,course:course?.id||'',module:m?.name||'',learn:m?.learn||'',mastery:m?.mastery||''});if(ellieStudy!==s)return;s.answer=r.answer||'';s.remaining=r.remaining??null;s.loading=false;render();refresh().catch(()=>{})}catch(ex){if(ellieStudy!==s)return;s.loading=false;s.error=ex.message;notify(ex.message);render()}return}
if(type==='birthday/wish')return action('birthday/wish',v,()=>notify('Your birthday wish is saved. Your Game Master can see your choice.'));if(type==='profile')return action('profile',v);if(type==='weekly-goal')return action('weekly-goal',{targetXp:Number(v.targetXp),bonusCoins:Number(v.bonusCoins)});
if(type==='reward-names'){
  const current=Object.fromEntries((model.rewards||[]).map(r=>[r.id,r.name]));
  const changed=Object.entries(v).filter(([id,name])=>current[id]!==undefined&&name.trim()&&name.trim()!==current[id]);
  if(!changed.length){notify('No reward names changed');return}
  const button=f.querySelector('[type=submit]');if(button)button.disabled=true;
  try{for(const [id,name] of changed)await api('rewards/name',{id,name});await refresh();notify('Reward names saved — the Reward Shop shows them right away')}catch(ex){notify(ex.message)}finally{if(button)button.disabled=false}
  return;
}if(type==='power-grant')return action('powers',{kind:v.kind,hours:Number(v.hours),note:v.note||''},()=>notify('Power granted — the player has been notified'));if(type==='gear-grant')return action('gear/grant',{item:v.item},()=>notify('Item granted — the player can equip it now'));if(type==='elective-map')return action('electives/map',{placeholder:v.placeholder,title:v.title},()=>notify('Elective mapped — the player can submit evidence for it now'));if(type==='review-generate')return action('review-sets/generate',{course_id:v.course_id,index:Number(v.index)});if(type==='boss-fund')return action('boss/fund',{name:v.name||''},()=>notify('World boss funded — the player has been notified'));if(type==='event')return action('events',{name:v.name,starts_at:new Date(v.starts_at).toISOString(),ends_at:new Date(v.ends_at).toISOString(),casino_mult:Number(v.casino_mult)||1,quest_bonus:Number(v.quest_bonus)||0,cosmetic:v.cosmetic||'',vault_mult:Number(v.vault_mult)||1,jackpot_floor:Number(v.jackpot_floor)||0,spotlight_machine:v.spotlight_machine||'',spotlight_xp:Number(v.spotlight_xp)||0,cache_mult:Number(v.cache_mult)||1},()=>notify('Event opened — clients pick it up on the next sync'));if(type==='schedule')return previewSchedule(f);if(type==='csv'){try{const prev=await api('import/preview',{csv:v.csv});if(!prev.matched.length){notify('No matched course records');return}const result=document.querySelector('#csv-result');result.innerHTML=`<div class="notice">${prev.matched.length} matched courses; ${prev.unknown.length} unmatched. These are unverified claims.</div><button class="btn" id="stage-csv">Stage matched records</button>`;result.querySelector('button').onclick=()=>action('import/stage',{csv:v.csv})}catch(ex){notify(ex.message)}return}if(type==='evidence'){try{const file=f.querySelector('input[type=file]').files[0];if(!file){notify('Please attach an original record');return}if(file.size>5*1024*1024){notify('File too large (5MB maximum)');return}const data=await new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(String(reader.result).split(',')[1]);reader.onerror=()=>reject(Error('File read failed'));reader.readAsDataURL(file)});await action('evidence',{course_id:v.course_id,status:v.status,grade:v.grade,source:'portal_screenshot',file:data},r=>{if(r?.priorAudit){notify('Your last upload for this course needed a second look: '+(r.priorAudit.notes||r.priorAudit.verdict))}else notify('Evidence submitted for review')})}catch(ex){notify(ex.message)}}});
startCountdown();
// A native client can link straight to one evidence row (DIP-183). The hash survives a
// sign-in redirect, so this runs again after the auth screen hands over to the app.
function applyDeepLink(){
  const match=/^#evidence-([\w-]+)$/.exec(window.location.hash);
  if(!match)return false;
  // The inbox rows live on the import screen, not the Game Master dashboard.
  screen='import';render();
  const row=document.getElementById('evidence-'+match[1]);
  if(row){row.scrollIntoView({block:'center'});row.classList.add('deep-linked')}
  return true;
}
refresh().then(applyDeepLink).catch(e=>{app.textContent='Could not contact local server: '+e.message});


