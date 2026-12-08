import {parseSchedule} from './usci-schedule.js';
import {computeProgressSummary} from './usci-verify.js';
import {createBirthdayController} from './birthday.js';
import {renderIntro,introSlides} from './intro.js';
import {createNotificationCenter} from './notifications.js';
import {icon,CRESTS,WORLDCREST,AVATARS} from './icons.js';
const EMOJI_TO_KEY={'🦊':'fox','🐉':'dragon','🐈':'cat','🦄':'unicorn','🦉':'owl','🐼':'panda','🐺':'wolf','🦋':'butterfly','🐘':'elephant'};
const avatarSvg=em=>icon(AVATARS[EMOJI_TO_KEY[em]]||'fox');
// The lock wallpaper lives on the deployment's own host, advertised by /api/bootstrap;
// the hardcoded default only covers an offline shell that never reached the server.
const lockWallpaperUrl=()=>model?.lockWallpaper||'https://lock.pixelthis.app/';
const app=document.querySelector('#app'),overlay=document.querySelector('#overlay');
if('serviceWorker' in navigator&&/^https?:$/.test(location.protocol))navigator.serviceWorker.register('/sw.js').catch(()=>{});
let model=null,lastUserId=null,screen='dashboard',worldIndex=0,selectedCourse=null,authMode='login',introPage=0,introReplay=false,pickAvatar=false,pickedAvatar='🦊',focusPreset='classic';
// The timed focus session lives in sessionStorage so a reload can still finish it; the server
// still owns the clock and the payout.
let focusSession=loadFocusSession(),focusTicker=null,arcadeBusy=false,arcadeLastLabel='Pull the lever when you are ready.',arcadeSound=loadArcadeSound(),arcadeDrag=null,arcadeAudio=null;
let arcadeLastReels=['bag','bag','bag'];
let arcadeMode='slots',hrBet=null,hrLines=null,hrBusy=false,hrSpinning=false,hrPreview=null,hrPending=null,hrReveal=5,hrLastLabel='Match 3+ from the left on any of 20 lines.';
function loadArcadeSound(){try{return localStorage.getItem('dq_arcade_sound')!=='off'}catch{return true}}
const OFFLINE_USER_KEY='dq_offline_user';
function loadOfflineUser(){try{return JSON.parse(localStorage.getItem(OFFLINE_USER_KEY)||'null')}catch{return null}}
function saveOfflineUser(user){try{if(user?.id)localStorage.setItem(OFFLINE_USER_KEY,JSON.stringify({id:user.id,role:user.role,username:user.username}));else localStorage.removeItem(OFFLINE_USER_KEY)}catch{}}
function loadFocusSession(){try{const raw=sessionStorage.getItem('dq_focus');return raw?JSON.parse(raw):null}catch{return null}}
function saveFocusSession(session){focusSession=session;try{if(session)sessionStorage.setItem('dq_focus',JSON.stringify(session));else sessionStorage.removeItem('dq_focus')}catch{}}
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const groups=[{name:'The Wordsmith Citadel',subtitle:'English',tint:'#3d2969',codes:['EL001','EL002','EL003','EL004']},{name:'The Number Forge',subtitle:'Mathematics',tint:'#574125',codes:['MT001','MT002','MT003','MT004']},{name:'The Discovery Wilds',subtitle:'Science',tint:'#17584e',codes:['SN001','SN002','SN003','SN006']},{name:'The History Archives',subtitle:'Social Science',tint:'#584029',codes:['SS005','SS004','SS006','SS001','SS003']},{name:'The Skill Trials',subtitle:'Required electives',tint:'#593744',codes:['HS002','CT001','FTXXX','FTXXX-19','FTXXX-20']},{name:'The Horizon Isles',subtitle:'General Education',tint:'#244764',codes:['EL008','HU001','AH001','PS001','SP001','CO001']},{name:'The Wildcard Realm',subtitle:'Additional electives',tint:'#4b345e',codes:['ELEC']}];
const icons={dashboard:'dashboard',quests:'quests',arcade:'sparkle',map:'map',shop:'shop',import:'import',profile:'users',master:'master',users:'users'};
function notify(message){document.querySelector('.toast')?.remove();const n=document.createElement('div');n.className='toast';n.setAttribute('role','status');n.setAttribute('aria-live','polite');n.textContent=message;document.body.append(n);setTimeout(()=>n.remove(),4000)}
let popupFocus=null;
function popupButtons(dialog){return [...dialog.querySelectorAll('button:not([disabled]),[href],input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])')].filter(el=>el.getClientRects().length&&el.tabIndex>=0)}
function closePopup(){
  if(!overlay.querySelector('[data-quest-dialog]'))return;
  overlay.replaceChildren();app.inert=false;
  const focus=popupFocus?.isConnected&&popupFocus.getClientRects().length?popupFocus:[...app.querySelectorAll('button:not([disabled]),a[href],input')].find(el=>el.getClientRects().length);
  popupFocus=null;focus?.focus();syncBirthday();
}
function popup(title,content,em='trophy'){
  popupFocus=document.activeElement===document.body?null:document.activeElement;
  const isMilestone=/(quest|mastered|reward|achievement|congrat|milestone|vault|unlocked|earned|level)/i.test(title);
  overlay.innerHTML=`<div class="overlay" data-close="1"><section class="modal ${isMilestone?'dq-celebration-modal':''}" data-quest-dialog role="dialog" aria-modal="true" aria-labelledby="dq-celebration-title" tabindex="-1">
    ${isMilestone?'<div class="dq-celebration-ellie" data-ellie-state="celebrate"><div class="dq-ellie-character" role="img" aria-label="Ellie celebrates your achievement"></div><div class="dq-ellie-effects" aria-hidden="true"><span class="dq-ellie-star">✦</span><span class="dq-ellie-star">✧</span><span class="dq-ellie-star">✦</span></div></div>':''}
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
document.addEventListener('visibilitychange',()=>{
  if(document.hidden)return;
  checkBirthday();
  // Returning from the USCI portal is the only "sync" this app can do without a
  // connection: re-read the school copy and the lesson's saved state. A draft the
  // person is still editing is never re-rendered underneath them.
  if(screen==='map'&&selectedCourse&&model.user?.role==='player')loadWorkspace(selectedCourse);
  if(screen==='coursework'&&!draftEdit)refreshDraftList().then(()=>{if(screen==='coursework'&&!draftEdit)render()});
});
window.addEventListener('focus',checkBirthday);
// A connectivity change must not replace a form the person is still filling in, so a
// dirty screen keeps its DOM and only the status moves; the next deliberate action
// fetches state. A clean screen is rebuilt as before.
let dirtyForm=false;
document.addEventListener('input',event=>{if(event.target.closest?.('#app form,#app input,#app textarea,#app select'))dirtyForm=true},true);
window.addEventListener('online',()=>{const keep=dirtyForm;if(model?.offline){model={...model,offline:false};if(!keep)render()}notifications.setOffline(false);refresh(keep).catch(e=>notify(e.message))});
window.addEventListener('offline',()=>{if(model?.authenticated&&!model.offline){model={...model,offline:true};notifications.setOffline(true);if(dirtyForm)notify('You are offline. What you have typed stays on this screen.');else render()}});
let firstBootstrap=true;
async function refresh(keepDraft=false){
  try{
    model=await api('bootstrap');
    // Drafts and the course workspace are learner data. A different account (or a
    // logout) must not inherit the previous session's cached copy.
    const userId=model.user?.id||null;
    if(userId!==lastUserId){coursework={drafts:[],checkpoints:[],loaded:false,error:''};draftEdit=null;draftReturnCourse=null;workspace={courseId:null,data:null,loading:false,error:'',checkedAt:null};lastUserId=userId}
    saveOfflineUser(model.authenticated?model.user:null);
    notifications.setUser(model.user?.id||null);
    if(firstBootstrap)resetPickerFromProfile();
    firstBootstrap=false;
    // Bootstrap already carries the inbox, so the bell paints with the first frame and
    // the stream only has to keep it current afterwards.
    if(model.authenticated){notifications.mount();notifications.setSummary(model.notifications)}
    else notifications.reset();
    if(!keepDraft)render();
  }catch(e){
    const user=loadOfflineUser();
    if(user?.id)notifications.setUser(user.id);
    const restored=user?.id?notifications.restore():false;
    if(restored){
      model={authenticated:true,offline:true,user,player:null,onboardingComplete:true,birthday:{eligible:false,hints:[]},notifications:{items:[],unread:0},release:model?.release};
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
const FOCUS_PRESETS={sprint:{label:'15m Sprint',minutes:15},classic:{label:'25m Classic',minutes:25},deep:{label:'45m Deep',minutes:45}};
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
 const p=model.player;
 return `<div class="dq-topbar">
    <div class="dq-player">${p?`<span class="dq-avatar" role="img" aria-label="Your hero portrait">${avatarSvg(p.avatar)}</span><span class="dq-player-text"><span class="dq-player-name">${esc(p.name)}</span><span class="dq-player-sub">Lv ${p.level} · ${esc(p.rank)}</span></span>`:'<span class="dq-player-text"><span class="dq-player-name">Awaiting an adventurer</span></span>'}</div>
    <span class="dq-level">✦ ${p?`Level ${p.level} · ${esc(p.rank)}`:'The Next Chapter'} ✦</span>
    <div class="dq-hud-actions">
      <span class="tag" role="img" title="Study coins redeem in the Reward Vault" aria-label="${p?.studyCoins??0} study coins">${icon('coin')}<span class="tag-value">${p?.studyCoins??0}<span class="tag-word"> study</span></span></span>
      <span class="tag" role="img" title="Arcade coins are play money" aria-label="${p?.arcadeCoins??0} arcade coins">${icon('sparkle')}<span class="tag-value">${p?.arcadeCoins??0}<span class="tag-word"> arcade</span></span></span>
      <button class="dq-hud-bell" type="button" data-notifications-toggle aria-label="Quest notes" aria-expanded="false" title="Quest notes">${icon('bell')}<span class="dq-note-badge" data-note-badge hidden></span></button>
      <button class="dq-hud-settings" type="button" data-nav="profile" aria-label="Profile and settings" title="Profile and settings"${screen==='profile'?' aria-current="page"':''}>${icon('master')}</button>
    </div>
  </div>`;
}
function rpgPanel({title,iconName='star',content,variant='',footer=''}) {
  return `<section class="dq-rpg-panel ${variant}"><div class="dq-rpg-panel-heading"><span aria-hidden="true">${icon(iconName)}</span><h2>${esc(title)}</h2></div><div class="dq-rpg-panel-body">${content}</div>${footer?`<div class="dq-rpg-panel-footer">${footer}</div>`:''}</section>`;
}
const ELLIE_STATES=Object.freeze({welcome:'welcome',guide:'guide',thinking:'thinking',celebrate:'celebrate',encourage:'encourage'});
function ellieGuide(message, {title='Ellie',variant='',mood='welcome',showHint=false}={}) {
  const state=ELLIE_STATES[mood]||ELLIE_STATES.welcome;
  return `<div class="dq-ellie-guide ${variant}" data-ellie-state="${state}">
    <div class="dq-ellie-portrait">
      <div class="dq-ellie-character" role="img" aria-label="Ellie, the original grey elephant guide with gold bow, teal cape, purple spellbook and star wand"></div>
      <div class="dq-ellie-effects" aria-hidden="true"><span class="dq-ellie-star">✦</span><span class="dq-ellie-star">✧</span><span class="dq-ellie-star">✦</span></div>
    </div>
    <div class="dq-ellie-dialogue"><span class="dq-ellie-name">${esc(title)} ♡</span><p>${esc(message)}</p><span class="dq-dialogue-flourish" aria-hidden="true">✧</span>
    ${showHint?'<button type="button" class="dq-ellie-hint" data-ellie-tip>A tip from Ellie ✦</button>':''}
    </div>
  </div>`;
}
let ellieHintIndex=0;
function availableEllieHints(){return model?.user?.role==='player'&&model.onboardingComplete?model.birthday?.hints||[]:[]}
function commandCenterScene(p) {
  const hints=availableEllieHints();
  return `<section class="dq-command-scene" aria-labelledby="dq-command-title">
    <div class="dq-command-scenery" aria-hidden="true"><div class="dq-scenery-depth dq-depth-far"></div><div class="dq-scenery-depth dq-depth-near"></div><div class="dq-lantern-glow"></div><div class="dq-scene-dust dq-scene-dust-a"></div><div class="dq-scene-dust dq-scene-dust-b"></div></div>
    <div class="dq-command-heading"><span>DIPLOMA QUEST</span><h1 id="dq-command-title">Command Center</h1></div>
    ${ellieGuide(hints.length?hints[ellieHintIndex%hints.length]:`Welcome back, ${p.name}! Every chapter begins with one lesson. Ready for your next adventure?`,{variant:'dq-command-ellie',mood:'welcome',showHint:true})}
    <button type="button" class="dq-command-primary" data-nav="quests">
       <span class="dq-command-primary-icon" aria-hidden="true">${icon('scroll')}</span><span>Start Study Session<small>Continue your adventure</small></span><span class="dq-command-arrow" aria-hidden="true">→</span>
    </button>
  </section>`;
}
function sceneHeader(){
 const current=PAGE_SCENES[screen]||PAGE_SCENES.dashboard;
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
 app.innerHTML=`<div class="shell dq-adventure">
   <aside class="sidebar">
     <div class="dq-brand-crest">${icon('scroll')}<span class="dq-brand-title">DIPLOMA<br>QUEST</span><small>THE NEXT CHAPTER</small></div>
     <div class="navs" role="navigation" aria-label="Adventure navigation">
       ${tabs.filter(allowed).map(([id,label,short])=>`<button type="button" class="nav ${screen===id||(screen==='coursework'&&id==='quests')?'active':''}" data-nav="${id}" title="${label}" ${screen===id?'aria-current="page"':''}>${icon(icons[id])}<span class="nav-label"><span class="nav-wide">${label}</span><span class="nav-compact">${short}</span></span></button>`).join('')}
     </div>
     <div class="dq-side-banner" aria-hidden="true">${icon('scroll')}<span>✦</span></div>
     <div class="spacer"></div>
     <div class="sidefoot"><button class="btn small" data-intro-replay>Ellie's walkthrough</button>
       <p>Private progress. School credits require evidence review.</p>
       <button class="btn small" data-action="logout">Sign out</button>
     </div>
   </aside>
   <main class="main">${top()}<div class="dq-event-entry" data-event-slot></div>${sceneHeader()}<div class="dq-page-content dq-page-${screen}">${content}</div>
   <div class="footer">Independent educational companion, not affiliated with USCI. Evidence review here is not school-authenticated synchronization.</div>
   </main>
 ${versionChip()}
 </div>`;
}
function authScreen(){
  const init=model.initialized, joining=init&&authMode==="register";
  const formType=!init?"setup":joining?"register":"login";
  const fields=joining?`<label class="field">Invitation code<input name="invite" required autocomplete="off" placeholder="Paste your invitation code"><span class="field-help">The Game Master sent you this code. It works once.</span></label><label class="field">What should we call you?<input name="name" required maxlength="30" autocomplete="nickname" placeholder="Tay"></label>`:"";
  // Signup is the only place the notice has to be accepted explicitly: the server refuses a
  // registration without it, so the box is required rather than pre-ticked.
  const consentField=joining?`<label class="field checkbox"><input type="checkbox" name="acceptPolicy" required><span>I have read the <a href="/privacy" target="_blank" rel="noopener">privacy notice</a> and the <a href="/terms" target="_blank" rel="noopener">terms of use</a>, and I agree to them.</span></label>`:"";
  app.innerHTML=`<div class="welcome-layout"><section class="welcome-explain"><div class="welcome-guide">${icon("elliehero","guide-elephant")}<div class="welcome-guide-bubble">Hi! I'm Ellie. I'll keep your quest on track.</div></div><div class="eyebrow brand-row">${icon("emblem")} DIPLOMA QUEST</div><h1>A little progress.<br><span>A big adventure.</span></h1><p>Your personal companion to finishing your high school diploma. Do your real classes in the school portal, then track your effort, build momentum, and earn optional rewards here.</p><div class="intro-benefits"><div><b>01</b> Pick something to study</div><div><b>02</b> Record your study time or practice</div><div><b>03</b> Watch your progress grow</div></div><p class="muted small">No school password needed. No pressure to learn everything today.</p></section><section class="panel auth auth-friendly"><div class="eyebrow">${!init?"GAME MASTER SETUP":joining?"WELCOME, NEW ADVENTURER":"WELCOME BACK"}</div><h2>${!init?"Set up Game Master":joining?"Join your quest":"Sign in"}</h2><p class="muted">${!init?"Create the account that manages rewards.":joining?"This takes about a minute. We will show you around afterwards.":"Your progress will be right where you left it."}</p>${init?`<div class="auth-switch"><button type="button" class="${!joining?"selected":""}" data-auth-mode="login" aria-pressed="${!joining}">Sign in</button><button type="button" class="${joining?"selected":""}" data-auth-mode="register" aria-pressed="${joining}">I am new</button></div>`:""}<form data-form="${formType}" class="friendly-form">${fields}<label class="field">${joining?"Choose a username":"Username"}<input name="username" required minlength="3" maxlength="30" pattern="[A-Za-z0-9_.\\-]{3,30}" autocomplete="username" placeholder="3–30 letters, numbers, . _ or -"></label><label class="field">${joining||!init?"Create a password":"Password"}<span class="password-control"><input name="password" type="password" required minlength="12" maxlength="256" autocomplete="${joining||!init?"new-password":"current-password"}" placeholder="${joining||!init?"At least 12 characters":"Your password"}"><button type="button" data-show-password class="show-password">Show</button></span>${joining||!init?`<span class="field-help">A phrase with 12 or more characters works well.</span>`:""}</label>${consentField}<p class="form-feedback" role="alert" aria-live="polite" hidden></p><button class="btn primary auth-submit" type="submit">${!init?"Create account":joining?"Create my account":"Sign in"}</button></form><p class="auth-footnote">Independent of USCI. Actual school credits are reviewed separately.</p></section></div>`;
 app.insertAdjacentHTML('beforeend',versionChip());
}
function offlineScreen(){
  return `<section class="panel dq-offline-panel"><h2>You're offline</h2><p>Quest notes are read-only until the connection returns. Your last synced notes are in the bell.</p><button class="btn primary" type="button" data-offline-retry>Try again</button></section>`;
}
async function finishIntro(startStudy){
  if(!introReplay){try{await api("onboarding/complete",{});model.onboardingComplete=true}catch(e){notify("Could not save your introduction: "+e.message);return}}
  introReplay=false;introPage=0;screen=startStudy?"quests":"dashboard";render();window.scrollTo(0,0);
}
function dashboard(){
 const p=model.player;
 if(!p)return rpgPanel({title:'Invite your adventurer',iconName:'scroll',variant:'dq-empty',content:'<p>Create the private invitation before the first chapter can begin.</p>',footer:'<button class="btn primary" data-nav="master">Open Game Master</button>'});
 const xp=p.xp, step=xp%300, recent=(model.activities||[]).slice(0,3);
 const progressContent=`<div class="dq-progress-identity"><span class="dq-rank-medallion">Lv.<strong>${p.level}</strong></span><div><strong>${esc(p.rank)}</strong><p>Keep earning XP through real study.</p><p class="muted small">${p.nextRank?`Next rank: ${esc(p.nextRank)} at level ${p.nextRankLevel}`:'Highest rank reached'}</p></div></div>
 <div class="dq-progress-meter" role="progressbar" aria-label="XP to next level" aria-valuenow="${step}" aria-valuemin="0" aria-valuemax="300"><span style="width:${Math.floor(step/3)}%"></span></div>
 <div class="dq-progress-measure"><strong>${step} / 300 XP</strong><small>Next level</small></div>
 <div class="dq-progress-total">${icon('quests')} <strong>${xp.toLocaleString('en-US')}</strong> total XP</div>`;
 const recentContent=recent.length?recent.map(a=>`<div class="dq-activity-entry"><div class="dq-activity-mark">${icon(a.kind==='focus'?'quests':a.kind==='module'?'scroll':a.kind==='weekly'?'shop':'star')}</div><div><strong>${esc(a.kind==='focus'?'Study session':a.kind==='module'?'Companion module':a.kind==='weekly'?'Mystery vault':'Study progress')}</strong><span>${esc(a.ref||'Recorded activity')}</span></div><span class="dq-activity-check" aria-label="Recorded">✓</span></div>`).join(''):'<p class="dq-empty-history">Your completed study sessions and chapters will appear here.</p>';
 const rewardContent=`<div class="dq-treasure-summary"><div class="dq-coin-total">${icon('coin')}<strong>${p.studyCoins}</strong> <span>study coins</span></div><div class="dq-coin-total">${icon('sparkle')}<strong>${p.arcadeCoins}</strong> <span>arcade coins</span></div><div class="dq-treasure-picture" aria-hidden="true"></div></div>
 <div class="dq-fund-status">Current week: <span class="dq-status ${p.regularFunded?'is-funded':'is-unfunded'}">${p.regularFunded?'Funded':'Not funded'}</span></div>`;
 return `<div class="dq-command-panels">
 ${rpgPanel({title:'Your Progress',iconName:'trophy',variant:'dq-progress-panel',content:progressContent,footer:'<button class="dq-text-action" data-nav="profile">View your profile →</button>'})}
 ${rpgPanel({title:'Recent Progress',iconName:'scroll',variant:'dq-recent-panel',content:recentContent,footer:'<button class="dq-text-action" data-nav="map">Explore your chapters →</button>'})}
 ${rpgPanel({title:'Your Rewards',iconName:'shop',variant:'dq-reward-panel',content:rewardContent,footer:'<button class="dq-text-action" data-nav="shop">Open Reward Vault →</button>'})}
 </div>`;
}
function profileScreen(){
 const p=model.player;
 // The wallpaper generator is a public external page, so it stays reachable before the
 // adventurer registers - the Game Master sets a lock screen up from the web app too.
 if(!p)return `<div class="dq-profile-settings"><section class="panel"><h2>Character not ready</h2><p>The adventurer has not joined yet.</p></section><section class="panel dq-lockscreen-panel"><h2>Lock Screen Wallpaper</h2><p>Take your streak to your phone: the wallpaper keeps today's countdown and Ellie's encouragement in sight.</p>
   <a href="${esc(lockWallpaperUrl())}" target="_blank" rel="noopener" class="dq-lockscreen-link" title="Generate your personalized 1080×1920 mobile countdown lock screen">✦ Lock Screen Wallpaper ↗</a></section>
  ${sessionPanel()}</div>`;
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
   <a href="${esc(lockWallpaperUrl())}" target="_blank" rel="noopener" class="dq-lockscreen-link" title="Generate your personalized 1080×1920 mobile countdown lock screen">✦ Lock Screen Wallpaper ↗</a></section>
   ${consentPanel()}
   ${dataPanel()}
   ${noteSettingsPanel()}
   <section class="panel"><h2>Privacy & Learning</h2><p>Academic records are manually reviewed in this companion app. USCI remains the authority for official course credits.</p><button class="btn" data-nav="import">Review evidence</button></section>
  ${sessionPanel()}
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
 'birthday-wish':'Birthday wish written'};
function noteSettingsPanel(){
 const prefs=model.notifications?.prefs||{};
 return `<section class="panel dq-note-settings"><h2>Quest Notes</h2><p class="muted small">One quiet inbox for every device. Turn off the notes you never want to see; the event itself still happens.</p>
   <div class="dq-note-prefs">${Object.entries(NOTE_KIND_LABELS).map(([kind,label])=>{const on=prefs[kind]!==false;return `<div class="row between"><span>${esc(label)}</span><button type="button" class="btn small ${on?'primary':''}" data-note-pref="${kind}" aria-pressed="${on}">${on?'On':'Off'}</button></div>`}).join('')}</div>
   <p class="muted small">Notes never arrive between 9:30 pm and 7:00 am New York time; they wait for your first morning sync.</p></section>`;
}
// Phones hide the sidebar footer, so the account actions live on the profile screen.
function sessionPanel(){
 return `<section class="panel dq-session-panel"><h2>Session</h2><p class="muted small">Signed in as ${esc(model.user?.username||'this device')}. Progress and rewards stay on this server, not on the device.</p><button type="button" class="btn" data-action="logout">Sign out</button></section>`;
}
function quests(){
  const p=model.player;
  if(!p)return '<div class="notice">A player must register first.</div>';
  const today=model.today;
  const studied=model.activities.filter(a=>a.kind==='focus'&&a.ref.startsWith(today)).length;
  const days=new Set(model.activities.filter(a=>a.kind==='focus'&&a.week===model.week).map(a=>a.ref.split('#')[0]));
  const streak=model.streak||{};
  const preset=FOCUS_PRESETS[focusPreset]||FOCUS_PRESETS.classic;
  return `<div class="quest-quiet">
    <div class="quest-welcome"><div><span class="eyebrow">YOUR NEXT STEP</span><h2>A little progress today is enough.</h2><p>Choose a real lesson from your school portal. When you've finished studying, record your session here.</p></div><div class="quest-sigil">${icon('elliehero')}</div></div>
    ${!p.regularFunded?'<div class="notice warnNotice"><b>This week is not funded yet.</b> XP still counts, but coins will be zero until the Game Master funds the week.</div>':''}
    ${dailyQuestCard()}
    ${model.user.role==='player'?`<section class="panel dq-coursework-entry"><div class="row between"><div><span class="eyebrow">YOUR OWN WORK</span><h3>Coursework drafts</h3><p class="muted small">Write an answer here and finish it on any device. Nothing is submitted for you.</p></div><button class="btn small" data-nav="coursework">Open drafts</button></div></section>`:''}
    <section class="quest-main panel">
      <span class="eyebrow">TODAY'S QUEST</span>
      <h2>One focused study session</h2>
      <p>Recall what you know, learn something new, practice, then correct what you missed.</p>
      <div class="row" style="justify-content:center">${Object.entries(FOCUS_PRESETS).map(([key,p])=>`<button class="btn small ${focusPreset===key?'primary':''}" data-focus-preset="${key}">${p.label}</button>`).join('')}</div>
      <div class="quest-main-foot">${focusSession?`<span class="pill" data-focus-countdown>${focusRemainingLabel()}</span><button class="btn primary" data-focus-finish ${focusRemaining()>0?'disabled':''}>Finish ${esc(FOCUS_PRESETS[focusSession.preset]?.label||'timed')} session</button>`:`<button class="btn primary" data-focus-start ${studied>=2?'disabled':''}>Start ${preset.minutes}-minute timer</button>`}<button class="btn small" data-action="focus" ${studied>=2?'disabled':''}>Record an offline session</button><span class="pill">${studied}/2 rewarded sessions today</span><span class="pill${streak.streakAtRisk?' warn':''}">${streak.current||0}-day streak${streak.best?` · best ${streak.best}`:''}${streak.streakAtRisk?' · at risk':''}</span></div>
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
  return `<section class="panel quest-daily" aria-labelledby="dq-daily-title"><div class="row between"><div><span class="eyebrow">DAILY QUEST</span><h3 id="dq-daily-title">${esc(q.label)}</h3><p class="muted small">A fresh objective every day. 20 XP and no coins, so it never touches the weekly budget.</p></div><span class="pill ${q.claimed?'good':''}">${q.claimed?'✓ Claimed':'+20 XP'}</span></div><div class="progress goal" role="progressbar" aria-label="Daily quest progress" aria-valuemin="0" aria-valuemax="${q.target}" aria-valuenow="${q.progress}"><i style="width:${pct}%"></i></div><div class="row between"><span class="pill">${q.progress}/${q.target}</span>${q.claimed?'<span class="muted small">Come back tomorrow for a new one.</span>':`<button class="btn primary small" data-daily-claim ${q.progress<q.target?'disabled':''}>Claim +20 XP</button>`}</div></section>`;
}
function focusRemaining(){return focusSession?Math.max(0,Math.ceil((Date.parse(focusSession.endsAt)-Date.now())/1000)):0}
function focusRemainingLabel(){const left=focusRemaining();if(!left)return 'Ready to finish';const m=Math.floor(left/60),s=left%60;return `${m}:${String(s).padStart(2,'0')} left`}
function moduleState(courseId,index){return model.modules?.[`${courseId}::${index}`]||null}
function moduleUi(courseId,index){const state=moduleState(courseId,index);if(!state)return {badge:'Available',badgeClass:'',button:'Mark practiced · +40 XP',disabled:false};if(state.state==='mastered')return {badge:'★ Mastered',badgeClass:'good',button:'Mastered',disabled:true};const due=(state.daysSince??0)>=7;return {badge:due?'Review due':state.state==='reviewed'?'✓ Reviewed':'✓ Practiced',badgeClass:due?'warn':'good',button:due?'Review · +15 XP':`Practiced ${state.daysSince??0}d ago`,disabled:!due}}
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
  const external=`<span class="dq-external-link"><a class="btn small" href="${esc(info.portal)}" target="_blank" rel="noopener" data-usci-open>Open USCI portal ↗</a><span class="pill dq-external-note">Opens USCI</span></span>`;
  return `<div class="dq-workspace">
    <div class="row between dq-workspace-bar"><button class="btn small" data-world="${worldIndex}">← Return to World</button><span class="muted small">${checked?`Checked ${esc(checked)}`:''}</span></div>
    <section class="panel hero dq-workspace-hero">
      <div class="eyebrow">${esc(course.code)} / ${course.credits} CREDITS</div>
      <h2>${esc(course.name)}</h2>
      <p class="muted">${model.player.verified.includes(course.id)?'✓ Course completion evidence manually reviewed':'Official completion not yet reviewed'}</p>
      <div class="row"><span class="pill">${course.modules.filter((_,i)=>moduleState(course.id,i)).length} / ${course.modules.length} practice modules</span>${playerView&&verified?'<span class="pill good">✓ School copy verified</span>':playerView&&claimed?'<span class="pill warn">School copy claimed</span>':''}</div>
    </section>
    <section class="panel dq-school-record" aria-labelledby="dq-school-title">
      <div class="row between"><div><span class="eyebrow">FROM USCI · MANUAL COPY</span><h3 id="dq-school-title">School record</h3></div>${playerView?(verified?'<span class="pill good">Verified by your Game Master</span>':claimed?'<span class="pill warn">Claimed copy</span>':'<span class="pill">Not copied yet</span>'):''}</div>
      ${school}
      ${playerView&&data?.sync?`<p class="muted small" data-sync-status>${esc(syncText(data.sync))}</p>`:''}
      <div class="row dq-workspace-actions">
        ${external}
        ${playerView?'<button class="btn small" data-nav="import">Update schedule copy</button><button class="btn small" data-nav="quests">Start a focus session</button>':''}
      </div>
      <p class="muted small">${esc(info.notice)}</p>
    </section>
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
        ${playerView?`<button class="btn small" data-resume="${m.index}">${m.checkpoint?'Resume lesson':'Open lesson'}</button>`:''}
        <a class="btn small" href="${esc(info.portal)}" target="_blank" rel="noopener" data-usci-module="${m.index}">Opens USCI ↗</a>
        ${playerView?`<button class="btn small" data-lesson-draft="${m.index}">${m.draft?`Draft r${m.draft.revision}`:'Lesson draft'}</button>`:''}
      </div>
    </section>`}).join(''):'<div class="notice">Placeholder elective allocation. Actual selected elective course(s) will be mapped from portal records.</div>'}
    <p class="muted small dq-workspace-foot">In-app lessons are Diploma Quest practice. Anything marked "Opens USCI" happens in the official portal; USCI remains the authority for submissions, grades and completion.</p>
  </div>`;
}
function chapterMap(){if(!model.player)return '<div class="notice">A player must register first.</div>';if(selectedCourse)return courseWorkspace();
if(worldIndex>=0&&screen==='map'&&window.location.hash.startsWith('#world')){const g=groups[worldIndex];const courseList=model.curriculum.filter(c=>g.codes.includes(c.id)||g.codes.includes(c.code));return `<button class="btn small" data-world="-1">← All seven worlds</button><section class="panel hero" style="margin:17px 0"><div class="eyebrow">WORLD ${worldIndex+1} OF 7</div><h2 ${worldIndex===6&&model.user.role==='player'?'data-treasure tabindex="0"':''} style="font-size:29px">${icon(WORLDCREST[worldIndex]||'map')} ${esc(g.name)}</h2><p class="muted">${esc(g.subtitle)} · ${courseList.length} course entries</p></section><div class="worlds">${courseList.map((c,i)=>`<section class="world" style="--tint:${g.tint}"><div class="number">${i+1}</div><div class="crest">${icon(model.player.verified.includes(c.id)?'trophy':(CRESTS[c.id]||CRESTS[c.code]||'star'))}</div><h3>${esc(c.name)}</h3><p>${c.credits} credits · ${c.modules.length} companion modules</p><span class="pill ${model.player.verified.includes(c.id)?'good':'warn'}">${model.player.verified.includes(c.id)?'Evidence reviewed':'Not academically verified'}</span><div style="margin-top:12px"><button class="btn primary small" data-course="${c.id}">Enter chapter →</button></div></section>`).join('')}</div>`}
return `<div class="dq-overworld" aria-label="Choose one of seven adventure worlds">
   <div class="dq-overworld-landscape" aria-hidden="true"></div>
   <div class="dq-map-heading"><h2>Your Seven Worlds</h2><p>Explore companion courses by subject. These are game regions, not live school grades.</p></div>
   <div class="dq-locations">
    ${groups.map((g,i)=>{
      const cs=model.curriculum.filter(c=>g.codes.includes(c.id)||g.codes.includes(c.code));
      const done=cs.filter(c=>model.player.verified.includes(c.id)).length;
      return `<button type="button" class="dq-location dq-location-${i}" data-world="${i}" aria-label="Explore ${esc(g.name)}, ${done} of ${cs.length} course records reviewed">
        <span class="dq-location-art world-visual-${i}" aria-hidden="true"></span>
        <span class="dq-location-text"><span class="dq-location-icon">${icon(WORLDCREST[i]||'map')}</span><strong>${esc(g.name)}</strong><small>${esc(g.subtitle)} · ${done} / ${cs.length} reviewed</small>
        <span class="dq-location-progress"><i style="width:${cs.length?Math.min(100,100*done/cs.length):0}%"></i></span></span>
      </button>`}).join('')}
   </div>
 </div>
 <div class="notice dq-world-note">Some elective allocations remain placeholders until actual USCI school records are available. Reviewed entries here are manually inspected evidence, not independently authenticated grades.</div>`}

function shop(){const p=model.player;if(!p)return '<div class="notice">Create a player first.</div>';return `<div class="panel hero dq-vault-hero"><div class="dq-vault-illustration" role="img" aria-label="An ornate purple-and-gold treasure chest"></div><div class="row between"><div><div class="eyebrow">REWARD TREASURY</div><h2>${icon('coin')} ${p.studyCoins} study coins</h2><p>4 study coins = $1. Study coins come from funded weekly allocations and carry forward. <b>${p.arcadeCoins} arcade coins</b> are play money from Ellie's Arcade and never redeem here.</p></div><div><p class="muted small">Milestone reserve</p><h3>${fmt(p.milestoneReserveCents)}</h3></div></div></div>${birthdayWishPanel()}<div class="section">Reward Shop</div><div class="loot">${model.rewards.map(r=>`<section class="panel dq-loot-card"><div class="dq-loot-icon">${icon({treat:'coin',shopping:'shop',food:'shop',special:'star',saving:'coin'}[r.id]||'coin')}</div><h3>${r.name}</h3><p class="muted">Worth ${fmt(r.coins*25)} in treats, shopping or experiences.</p><div class="row between"><span class="coin">${r.coins} coins</span><button class="btn primary small" data-reward="${r.id}" ${p.studyCoins<r.coins?'disabled':''}>Redeem</button></div></section>`).join('')}</div><div class="section">Milestone Celebrations</div><div class="panel">${model.milestones.map(m=>{const eligible=m.credits?p.credits>=m.credits:p.verified.length>=m.courses;return `<div class="record row between"><div><b>${icon('trophy')} ${esc(m.name)}</b><br><span class="muted small">${fmt(m.cents)} · ${eligible?'Unlocked':'Locked'} · pool ${fmt(p.milestoneReserveCents)}</span></div>${model.user.role==='master'?`<button class="btn small" data-milestone="${m.id}" ${!eligible||p.milestoneReserveCents<m.cents?'disabled':''}>Award</button>`:''}</div>`}).join('')}</div><div class="section">Recent Redemptions</div><div class="panel">${model.claims?.length?model.claims.map(c=>`<div class="record row between"><span>${esc(c.reward_id==='birthday-wish-2026'?'Birthday wish voucher':c.reward_id)} · ${c.reward_id==='birthday-wish-2026'?'Your choice':fmt(c.amount_cents)}<br><span class="muted small">${esc(c.created.slice(0,10))}</span></span><span class="pill ${c.fulfilled?'good':'warn'}">${c.fulfilled?'Delivered':'Owed'}</span>${model.user.role==='master'&&!c.fulfilled?`<button class="btn small" data-fulfill="${c.id}">Mark delivered</button>`:''}</div>`).join(''):'<p class="muted">No reward redemptions yet.</p>'}</div>`}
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
function imports(){const p=model.player;if(!p)return '<div class="notice">Create a player first.</div>';return `<div class="notice warnNotice"><b>No live USCI connection yet.</b> Portal exports are staged as claims until school evidence is attached and inspected by the Game Master. Even accepted records mean manual review, not independent school authentication. Do not enter USCI passwords here.</div><div class="grid">${schoolSchedule()}<section class="panel span6"><h2>Import from CSV</h2><p class="muted small">Expected columns: <code>course_code,status,grade</code>. Unknown courses remain unmatched. No CSV record alone unlocks credits.</p><form data-form="csv"><label class="field">Paste a USCI-format CSV<textarea name="csv" placeholder="course_code,status,grade&#10;HS002,completed,91%"></textarea></label><button class="btn primary" type="submit">Preview and stage metadata</button></form><div id="csv-result"></div></section><section class="panel span6"><h2>Attach school evidence</h2><form data-form="evidence"><label class="field">Course<select name="course_id">${model.curriculum.map(c=>`<option value="${c.id}">${esc(c.code)} · ${esc(c.name)}</option>`).join('')}</select></label><div class="formgrid"><label class="field">Status<select name="status"><option value="completed">Completed</option><option value="in_progress">In progress</option></select></label><label class="field">Grade (optional)<input name="grade" maxlength="60"></label></div><label class="field">Original portal screenshot/export (PNG, JPG, PDF, max 5MB)<input type="file" name="file" accept=".png,.jpg,.jpeg,.pdf"></label><button class="btn primary" type="submit">Submit for review</button></form></section><section class="panel span12"><h2>Verification inbox</h2>${model.evidence.length?model.evidence.map(e=>`<div class="record row between"><div><b>${esc(e.course_id)}</b> <span class="pill ${e.state==='accepted'?'good':e.state==='rejected'?'bad':'warn'}">${esc(e.state)}</span><br><span class="muted small">${esc(e.status)} · ${esc(e.grade||'grade not provided')} · ${esc(e.source)} ${e.filename?'· Original file attached':'· Metadata only'}</span></div>${model.user.role==='master'&&e.state==='pending'?`<div class="row">${e.filename?`<a class="btn small" href="/api/evidence/${e.id}/file">Inspect proof</a>`:''}<button class="btn mint small" data-review="${e.id}:accept" ${e.status!=='completed'||!e.filename?'disabled':''}>Accept after inspection</button><button class="btn danger small" data-review="${e.id}:reject">Reject</button></div>`:''}</div>`).join(''):'<p class="muted">No imported progress yet. Her first portal evidence can go here.</p>'}</section></div>`}
function master(){if(model.user.role!=='master')return '<div class="notice">Game Master only.</div>';const p=model.player;return `<div class="grid">${p&&!p.regularFunded?'<div class="notice warnNotice span12"><b>This week is not funded yet.</b> The player earns XP but no coins until you record the weekly funding.</div>':''}<section class="panel span6"><h2>Player account status</h2><button class="btn small" data-event-preview>Preview birthday event</button><p class="muted">Check whether the invitation was used and whether the first-time introduction is complete. Only Game Masters can read this.</p><button class="btn" data-account-status>Check player status</button><div id="account-status" role="status" aria-live="polite"></div></section><section class="panel span6"><h2>Invite the player</h2><p class="muted">Create a 72-hour single-use registration code. Only someone you share it with can register the player account.</p><button class="btn primary" data-action="invite">Generate invitation</button><div id="invite-result"></div></section><section class="panel span6"><h2>Weekly funding</h2><p>$25 / week: $15 regular, $7.50 milestones, $2.50 surprises.</p><p class="muted">Funding is bookkeeping. No payment is processed.</p><button class="btn mint" data-action="fund" ${!p||p.regularFunded?'disabled':''}>${p?.regularFunded?'✓ Current week funded':'Record $25 funding'}</button></section><section class="panel span6"><h2>Character profile</h2>${p?`<form data-form="profile"><label class="field">Display name<input name="name" maxlength="30" value="${esc(p.name)}"></label><label class="field">Avatar<select name="avatar">${['🦊','🐉','🐈','🦄','🦉','🐼','🐺','🦋','🐘'].map(a=>`<option value="${a}" ${p.avatar===a?'selected':''}>${esc(AVATARS[EMOJI_TO_KEY[a]])} ${a}</option>`).join('')}</select></label><button class="btn" type="submit">Save avatar</button></form>`:'<p class="muted">Invite the player first.</p>'}</section><section class="panel span6"><h2>Verification boundaries</h2><p>Only Game Master can accept school evidence, award milestones, and mark rewards delivered.</p><p class="muted small">Academic records are stored locally on this server with password-based login and private file access. For public hosting, add HTTPS, managed backups, rate limits, and database migration before inviting outside users.</p></section><section class="panel span12"><h2>Auditable ledger</h2><div class="tablewrap"><table><thead><tr><th>Date</th><th>Kind</th><th>Coins</th><th>Amount</th><th>Detail</th></tr></thead><tbody>${model.ledger?.length?model.ledger.map(e=>`<tr><td>${esc(e.created.slice(0,10))}</td><td>${esc(e.kind)}</td><td>${e.coins}</td><td>${fmt(e.amount_cents)}</td><td>${esc(e.detail)}</td></tr>`).join(''):'<tr><td colspan="5">No ledger entries yet</td></tr>'}</tbody></table></div></section></div>`}
let usersCache=null;
async function loadUsers(){try{usersCache=await api('admin/users')}catch(e){usersCache={error:e.message}};render()}
function usersScreen(){if(model.user?.role!=='master')return '<div class="notice">Game Master only.</div>';if(!usersCache){loadUsers();return '<div class="boot">Loading users...</div>'}if(usersCache.error)return `<div class="notice">${esc(usersCache.error)}</div><button class="btn" data-refresh-users>Retry</button>`;const u=usersCache.users||[];return `<div class="grid"><section class="panel span12"><div class="row between"><h2>Registered users</h2><span class="pill good">${usersCache.count} account${usersCache.count===1?'':'s'} · ${usersCache.activeSessions} active session${usersCache.activeSessions===1?'':'s'}</span></div><p class="muted small">Master-only view. Password hashes and session tokens are never shown.</p><div class="tablewrap"><table><thead><tr><th>Username</th><th>Role</th><th>Player</th><th>Registered</th></tr></thead><tbody>${u.map(x=>`<tr><td><b>${esc(x.username)}</b></td><td><span class="pill ${x.role==='master'?'good':''}">${x.role==='master'?'Game Master':'Player'}</span></td><td>${x.role==='player'?esc(x.playerName||'—')+' '+avatarSvg(x.avatar):'—'}</td><td>${esc(String(x.registeredAt).slice(0,10))}</td></tr>`).join('')||'<tr><td colspan="4">No registered users yet</td></tr>'}</tbody></table></div><button class="btn small" data-refresh-users>Refresh</button></section></div>`}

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
      <p class="muted small">You can change your character later with the Game Master.</p>
      <div class="onboard-actions"><button type="button" class="btn" data-action="logout">Sign out</button><button class="btn primary" data-avatar-confirm>Continue with ${names[pickedAvatar]} →</button></div>
    </section>
  </main>`;

 app.insertAdjacentHTML('beforeend',versionChip());}

const ARCADE_SYMBOLS={bag:{icon:'shop',label:'Pouch'},stack:{icon:'coin',label:'Coins'},attack:{icon:'hammer',label:'Hammer'},raid:{icon:'scroll2',label:'Raid'},shield:{icon:'shield',label:'Shield'},energy:{icon:'sparkle',label:'Energy'}};
function arcadeSymbol(name){const s=ARCADE_SYMBOLS[name]||{icon:'star',label:name};return `<span class="dq-reel-symbol" data-symbol="${esc(name)}">${icon(s.icon)}<span class="dq-sr">${esc(s.label)}</span></span>`}
function sleep(ms){return new Promise(r=>setTimeout(r,ms))}
function arcadeCue(kind){
  if(navigator.vibrate)navigator.vibrate(kind==='jackpot'?[18,30,18,30,60]:kind==='stop'?10:16);
  if(!arcadeSound)return;
  try{arcadeAudio=arcadeAudio||new (window.AudioContext||window.webkitAudioContext)();const ctx=arcadeAudio,osc=ctx.createOscillator(),gain=ctx.createGain();osc.type='square';osc.frequency.value={lever:180,stop:420,payout:660,jackpot:880,hit:110,blocked:520,raided:90,energy:760,shield:600}[kind]||300;osc.connect(gain).connect(ctx.destination);const t=ctx.currentTime;gain.gain.setValueAtTime(.04,t);gain.gain.exponentialRampToValueAtTime(.0001,t+.13);osc.start(t);osc.stop(t+.14)}catch{}
}
async function animateReels(reels,symbols){
  const names=Object.keys(ARCADE_SYMBOLS),near=symbols[0]===symbols[1],stops=[1600,1900,2200],start=performance.now();
  for(let i=0;i<reels.length;i++){
    const el=reels[i];el.classList.remove('is-stopped');el.classList.add('is-spinning');
    const timer=setInterval(()=>{el.innerHTML=arcadeSymbol(names[Math.floor(Math.random()*names.length)])},70);
    const target=stops[i]+(i===2&&near?450:0);
    await sleep(Math.max(0,target-(performance.now()-start)));
    clearInterval(timer);el.innerHTML=arcadeSymbol(symbols[i]);el.classList.remove('is-spinning');el.classList.add('is-stopped');
    arcadeCue('stop');
  }
  await sleep(300);
}
function coinBurst(amount){
  const stage=document.querySelector('[data-arcade]');if(!stage)return;
  const burst=document.createElement('div');burst.className='dq-coin-burst';burst.setAttribute('aria-hidden','true');
  for(let i=0;i<8;i++){const c=document.createElement('span');c.textContent='✦';c.style.setProperty('--i',i);burst.append(c)}
  const label=document.createElement('strong');label.textContent='+'+amount;burst.append(label);
  stage.append(burst);setTimeout(()=>burst.remove(),1200);
}
function presentSpin(r){
  const stage=document.querySelector('[data-arcade]');if(!stage)return;
  const flags=[];if(r.jackpot)flags.push('is-jackpot');if(r.result.attack)flags.push('is-hit');if(r.result.counter?.blocked)flags.push('is-blocked');else if(r.result.counter)flags.push('is-raided');
  if(r.result.coins>0)coinBurst(r.result.coins);
  arcadeCue(r.jackpot?'jackpot':r.result.kind==='energy'?'energy':r.result.kind==='shield'?'shield':r.result.coins>0?'payout':r.result.kind);
  if(!flags.length)return;stage.classList.add(...flags);setTimeout(()=>stage.classList.remove(...flags),1400);
}
// Casino receipts carry the wallet, so a failed bootstrap can still show the paid-out balance.
function adoptCasino(receipt){
  if(!receipt?.casino)return;
  model.casino=receipt.casino;
  const wallet=receipt.casino.wallet;
  if(wallet&&model.player){model.player.studyCoins=wallet.studyCoins;model.player.arcadeCoins=wallet.arcadeCoins;model.player.coins=wallet.coins}
}
async function arcadeSpin(){
  if(arcadeBusy||hrBusy)return;arcadeBusy=true;
  const reduce=matchMedia('(prefers-reduced-motion: reduce)').matches,stage=document.querySelector('[data-arcade]'),reels=[...document.querySelectorAll('[data-reel]')];
  if(!reduce&&stage){stage.classList.add('is-spinning');reels.forEach(r=>r.classList.add('is-spinning'))}
  arcadeCue('lever');
  let result;
  try{result=await api('casino/spin',{})}catch(e){arcadeBusy=false;if(stage)stage.classList.remove('is-spinning');reels.forEach(r=>r.classList.remove('is-spinning'));notify(e.message);return}
  if(!reduce&&reels.length)await animateReels(reels,result.reels);
  arcadeLastReels=result.reels.slice();adoptCasino(result);arcadeLastLabel=result.result.label;
  reels.forEach(r=>r.classList.toggle('is-win',result.jackpot||(result.result.coins||0)>0));
  // The server already paid for this spin; if bootstrap fails, render the receipt we hold.
  try{await refresh()}catch(e){notify(e.message);if(stage)stage.classList.remove('is-spinning');reels.forEach(r=>r.classList.remove('is-spinning'));render()}
  finally{arcadeBusy=false;render()}
  if(stage)requestAnimationFrame(()=>presentSpin(result));
}
async function arcadeDig(hole){
  if(arcadeBusy||hrBusy)return;arcadeBusy=true;
  try{const r=await api('casino/dig',{hole});adoptCasino(r);arcadeLastLabel=r.trap?'A trap sprung — the raid is over.':r.done?`Final dig +${r.loot}. Bank it or risk it.`:`Dug up ${r.loot} arcade coins.`;try{await refresh()}catch(e){notify(e.message);render()}arcadeCue(r.trap?'hit':r.loot?'payout':'stop')}
  catch(e){notify(e.message)}finally{arcadeBusy=false;render()}
}
async function arcadeGamble(risk){
  if(arcadeBusy||hrBusy)return;arcadeBusy=true;
  try{const r=await api('casino/gamble',{risk});adoptCasino(r);arcadeLastLabel=risk?(r.won?`Doubled it! +${r.payout} arcade coins.`:'The rival took the whole pile.'):`Banked +${r.payout} arcade coins.`;try{await refresh()}catch(e){notify(e.message);render()}arcadeCue(risk?(r.won?'jackpot':'raided'):'payout')}
  catch(e){notify(e.message)}finally{arcadeBusy=false;render()}
}
async function arcadeBuy(item){
  if(arcadeBusy||hrBusy)return;arcadeBusy=true;
  try{const r=await api('casino/buy',{item});adoptCasino(r);arcadeLastLabel=item==='spins'?'Five spins loaded.':'A shield is ready.';try{await refresh();notify(arcadeLastLabel)}catch(e){notify(arcadeLastLabel+' Sync failed: '+e.message);render()}}
  catch(e){notify(e.message)}finally{arcadeBusy=false;render()}
}
async function startFocus(){
  try{const r=await api('focus/start',{preset:focusPreset});saveFocusSession(r);render();notify(`Timer started — ${r.minutes} minutes on the server clock.`)}
  catch(e){notify(e.message)}
}
async function completeFocus(){
  if(!focusSession)return;
  try{const r=await api('focus/complete',{sessionId:focusSession.sessionId});saveFocusSession(null);await refresh();popup('Timed session complete!',`<p>+${r.xp} XP · +${r.coins} study coins</p>`,'quests')}
  catch(e){notify(e.message)}
}
function startFocusTicker(){
  clearInterval(focusTicker);focusTicker=null;
  if(screen!=='quests'||!focusSession)return;
  focusTicker=setInterval(()=>{
    const el=document.querySelector('[data-focus-countdown]');if(!el)return;
    el.textContent=focusRemainingLabel();
    const finish=document.querySelector('[data-focus-finish]');if(finish)finish.disabled=focusRemaining()>0;
  },1000);
}
const HR_ART={
  diamond:'<svg viewBox="0 0 16 16" shape-rendering="crispEdges"><path d="M8 1l6 6-6 8-6-8z" fill="#5dc9fa"/><path d="M8 1l2 6H6z" fill="#c8f4ff"/></svg>',
  seven:'<b class="dq-hr-letter">7</b>',
  bell:'<svg viewBox="0 0 16 16" shape-rendering="crispEdges"><path d="M4 11h8l-1-3V6a3 3 0 0 0-6 0v2z" fill="#ffd75e"/><rect x="7" y="12" width="2" height="2" fill="#b8862e"/></svg>',
  cherry:'<svg viewBox="0 0 16 16" shape-rendering="crispEdges"><circle cx="5" cy="11" r="3" fill="#ff4d6d"/><circle cx="11" cy="11" r="3" fill="#ff77a8"/><path d="M8 8l2-5M8 8L5 3" stroke="#63c74d" stroke-width="1.5"/></svg>',
  lemon:'<svg viewBox="0 0 16 16" shape-rendering="crispEdges"><circle cx="8" cy="9" r="5" fill="#ffd75e"/><path d="M10 3l3-2-1 3z" fill="#63c74d"/></svg>',
  orange:'<svg viewBox="0 0 16 16" shape-rendering="crispEdges"><circle cx="8" cy="9" r="5" fill="#ffa300"/><path d="M8 4l2-3 1 3z" fill="#63c74d"/></svg>',
  wild:'<b class="dq-hr-letter dq-hr-wild">WILD</b>',
  star:'<svg viewBox="0 0 16 16" shape-rendering="crispEdges"><path d="M8 1l2 5 5 2-5 2-2 5-2-5-5-2 5-2z" fill="#ffd75e"/></svg>',
  a:'<b class="dq-hr-letter">A</b>',k:'<b class="dq-hr-letter">K</b>',q:'<b class="dq-hr-letter">Q</b>',j:'<b class="dq-hr-letter">J</b>',ten:'<b class="dq-hr-letter">10</b>'
};
function hrSymbol(name){if(!name)return '<span class="dq-hr-blank" aria-hidden="true"></span>';return `<span class="dq-hr-symbol" data-symbol="${esc(name)}">${HR_ART[name]||'?'}</span>`}
function hrCell(sym,reel,row,win=false,hidden=false){return `<div class="dq-hr-cell ${win?'is-win':''}" role="gridcell" aria-label="${esc(sym||'blank')}" data-hr-cell="${reel}-${row}"${hidden?' aria-hidden="true"':''}>${hrSymbol(sym)}</div>`}
function highRollerMarkup(p){
  const hr=model.highRoller||{freeSpins:0,betPerLine:1,lines:20,betOptions:[1,2,5,10],maxLines:20,lastRound:null,wallet:{arcadeCoins:p.arcadeCoins}};
  const free=hr.freeSpins>0;
  const bet=free?hr.betPerLine??1:hrBet??hr.betPerLine??1,lines=free?hr.lines??20:hrLines??hr.lines??20,last=hr.lastRound;
  const fallback=Array.from({length:5},()=>['diamond','seven','bell']);
  const winCells=hrBusy?new Set():(new Set((last?.wins||[]).flatMap(win=>win.cells.map(([reel,row])=>`${reel}-${row}`))));
  const settledReel=reel=>!hrBusy||(hrPending&&reel<hrReveal);
  const reels=[0,1,2,3,4].map(reel=>{
    const settled=settledReel(reel);
    const col=settled?((hrPending?.reels||last?.reels||fallback)[reel]||fallback[reel]):((hrPreview&&hrPreview[reel])||fallback[reel]);
    const strip=settled?col:[...col,...col];
    return `<div class="dq-hr-reel" data-hr-reel="${reel}" style="--reel:${reel}"><div class="dq-hr-strip ${settled?'is-settled':'is-rolling'}"${settled?'':' aria-hidden="true"'}>${strip.map((sym,row)=>hrCell(sym,reel,row,row<3&&winCells.has(`${reel}-${row}`),row>=3)).join('')}</div></div>`;
  }).join('');
  const overlay=hrBusy?'':(last?.wins||[]).map(win=>`<polyline points="${win.cells.map(([reel,row])=>`${(reel+.5)*20},${(row+.5)*33.333}`).join(' ')}"/>`).join('');
  return `<section class="dq-hr ${hrSpinning?'is-spinning':''}" aria-label="High Roller slot">
    <div class="dq-hr-marquee">HIGH ROLLER · 20 LINES</div>
    <div class="dq-hr-hud">
      <span class="dq-arcade-stat">${icon('sparkle')}<strong>${free?hr.freeSpins:0}</strong><span>free spins${free?' · 2×':''}</span></span>
      <span class="dq-arcade-stat">${icon('coin')}<strong>${p.arcadeCoins}</strong><span>arcade coins</span></span>
      <span class="dq-arcade-stat">${icon('quests')}<strong>${bet*lines}</strong><span>total bet</span></span>
    </div>
    <div class="dq-hr-board" role="grid" aria-label="Five reels, three rows" aria-rowcount="3" aria-colcount="5" aria-busy="${hrBusy}">
      <svg class="dq-hr-lines" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">${overlay}</svg>
      ${reels}
    </div>
    ${free?`<div class="dq-hr-free">${icon('sparkle')} <b>${hr.freeSpins}</b> free spins · every line pays 2×</div>`:''}
    ${last?.freeSpinsAwarded?`<div class="dq-hr-toast">10 FREE SPINS!</div>`:''}
    <div class="dq-hr-controls">
      <div class="dq-hr-row"><span class="eyebrow">BET PER LINE</span><div class="dq-hr-chips">${(hr.betOptions||[1,2,5,10]).map(value=>`<button class="dq-hr-chip ${bet===value?'is-active':''}" data-hr-bet="${value}" ${hrBusy||arcadeBusy||free?'disabled':''}>${value}</button>`).join('')}</div></div>
      <div class="dq-hr-row"><span class="eyebrow">LINES</span><div class="dq-hr-chips">${[1,5,10,20].map(value=>`<button class="dq-hr-chip ${lines===value?'is-active':''}" data-hr-lines="${value}" ${hrBusy||arcadeBusy||free?'disabled':''}>${value}</button>`).join('')}</div></div>
      <button class="btn primary dq-hr-spin" data-hr-spin ${hrBusy||arcadeBusy||(!free&&p.arcadeCoins<bet*lines)?'disabled':''}>${hrBusy?'SPINNING…':free?'FREE SPIN':'SPIN'}</button>
      <p class="dq-arcade-result dq-slot-banner ${last?.payout>0?'is-win':''}" data-hr-result aria-live="polite">${esc(hrLastLabel)}</p>
    </div>
  </section>`;
}
async function hrSpin(){
  if(hrBusy||arcadeBusy)return;
  const free=model.highRoller?.freeSpins>0;
  const bet=free?model.highRoller?.betPerLine??1:hrBet??model.highRoller?.betPerLine??1,lines=free?model.highRoller?.lines??20:hrLines??model.highRoller?.lines??20;
  hrBusy=true;hrSpinning=true;hrReveal=0;hrPending=null;hrLastLabel='Spinning…';
  const symbols=['diamond','seven','bell','cherry','lemon','orange','a','k','q','j','ten','wild','star'];
  hrPreview=Array.from({length:5},()=>Array.from({length:3},()=>symbols[Math.floor(Math.random()*symbols.length)]));
  render();
  await new Promise(resolve=>setTimeout(resolve,900));
  try{
    const result=await api('high-roller/spin',{betPerLine:bet,lines});
    hrPending=result.highRoller?.lastRound||null;
    // Swap one reel at a time so the other strips keep rolling instead of restarting.
    for(let i=0;i<5;i++){
      const col=hrPending?.reels?.[i]||[],reelEl=document.querySelector(`[data-hr-reel="${i}"]`);
      if(reelEl)reelEl.innerHTML=`<div class="dq-hr-strip is-settling">${col.map((sym,row)=>hrCell(sym,i,row)).join('')}</div>`;
      hrReveal=i+1;
      await new Promise(resolve=>setTimeout(resolve,110));
    }
    model.highRoller=result.highRoller;
    const wallet=result.highRoller?.wallet;
    if(wallet&&model.player){model.player.studyCoins=wallet.studyCoins;model.player.arcadeCoins=wallet.arcadeCoins;model.player.coins=wallet.coins}
    hrBet=result.highRoller?.betPerLine??bet;hrLines=result.highRoller?.lines??lines;
    hrLastLabel=result.payout>0?`WIN ${result.payout} arcade coins · ${result.wins.length} line${result.wins.length===1?'':'s'}`:result.freeSpinsAwarded?'10 free spins!':result.free?'Free spin — no win this time.':'No win this time.';
    try{await refresh()}catch{}
  }catch(e){notify(e.message);hrLastLabel='The machine jammed.'}
  finally{hrPreview=null;hrPending=null;hrReveal=5;hrBusy=false;hrSpinning=false;render()}
}
function arcade(){
  const p=model.player;if(!p)return '<div class="notice">Create a player first.</div>';
  const c=model.casino||{spins:0,spinsCap:50,shields:0,room:0,roomCap:60,rivalName:'The valley',rivalHp:0,rivalMaxHp:1,rivalTier:0,rivalVault:0,raid:null,collection:{cycles:0,cleared:0,perTier:[]}};
  const raid=c.raid;
  const badges=(c.collection?.perTier||[]).map(t=>`<span class="dq-camp-badge ${t.cleared>=t.total?'is-cleared':''}" title="Tier ${t.tier}: ${t.cleared} of ${t.total} camps cleared">${icon('trophy')}<small>${t.cleared}/${t.total}</small></span>`).join('');
  const emptySpots='<div class="dq-dig-spots" aria-hidden="true">'+[0,1,2,3].map(()=>'<span class="dq-dig-spot">?</span>').join('')+'</div>';
  const dugSpots=raid?'<div class="dq-dig-spots">'+raid.holes.map((h,i)=>`<button class="dq-dig-spot ${h.dug?'is-dug':''}" data-dig="${i}" ${h.dug||raid.digs>=3?'disabled':''} aria-label="Dig spot ${i+1}${h.dug?' already dug':''}">${h.dug?(h.loot==null?'Dug':'+'+h.loot):i===raid.scoutedHole?'Safe':'?'}</button>`).join('')+'</div>':'';
  const gamblePanel=raid&&raid.gambleAvailable?`<div class="dq-gamble"><span>Final loot: <b>${raid.bank}</b></span><button class="btn small" data-gamble="bank">Bank ${raid.bank}</button><button class="btn gold small" data-gamble="risk">Risk it for double</button></div>`:'';
  const raidMarkup=raid?`<p class="muted small">${Number.isInteger(raid.scoutedHole)?`Ellie checked spot ${raid.scoutedHole+1}: no trap. Treasure is not guaranteed.`:'Three digs. One spot is trapped.'}</p>${dugSpots}${gamblePanel}`:`<p class="muted small">Spin a raid symbol to open the dig map.</p>${emptySpots}`;
  const world=`<div class="dq-arcade-world" aria-hidden="true"><div class="dq-arcade-sky"></div><div class="dq-arcade-far"></div><div class="dq-arcade-near"></div><div class="dq-arcade-fog"></div>${Array.from({length:10},(_,i)=>`<span class="dq-firefly" style="--i:${i}"></span>`).join('')}</div>`;
  const crt='<div class="dq-crt" aria-hidden="true"></div>';
  const tabs=`<div class="dq-arcade-tabs" role="tablist" aria-label="Arcade mode"><button class="${arcadeMode==='slots'?'is-active':''}" data-arcade-mode="slots" role="tab" aria-selected="${arcadeMode==='slots'}" ${arcadeBusy||hrBusy?'disabled':''}>Ellie's Slots</button><button class="${arcadeMode==='high-roller'?'is-active':''}" data-arcade-mode="high-roller" role="tab" aria-selected="${arcadeMode==='high-roller'}" ${arcadeBusy||hrBusy?'disabled':''}>High Roller</button></div>`;
  if(arcadeMode==='high-roller')return `<div class="dq-arcade ${arcadeSound?'sound-on':'sound-off'}" data-arcade>${world}${tabs}${highRollerMarkup(p)}</div>`;
  return `<div class="dq-arcade ${arcadeSound?'sound-on':'sound-off'}" data-arcade>${world}${tabs}
    <div class="dq-arcade-hud" role="group" aria-label="Arcade status">
      <div class="dq-arcade-stat">${icon('quests')}<strong>${c.spins}</strong><span>spins${c.nextSpinInSec?` · next in ${Math.floor(c.nextSpinInSec/60)}:${String(c.nextSpinInSec%60).padStart(2,'0')}`:''}</span></div>
      <div class="dq-arcade-stat">${icon('shield')}<strong>${c.shields}</strong><span>shields</span></div>
      <div class="dq-arcade-stat">${icon('coin')}<strong>${c.room}</strong><span>weekly room of ${c.roomCap}</span></div>
      <div class="dq-arcade-stat dq-arcade-rival">${icon('hammer')}<strong>${esc(c.rivalName)}</strong><span>${c.rivalHp}/${c.rivalMaxHp} HP · tier ${c.rivalTier+1} · vault ${c.rivalVault}</span></div>
      <div class="dq-arcade-tools"><button class="btn small" data-buy="spins" ${p.arcadeCoins<20?'disabled':''}>+5 spins · 20 arcade</button><button class="btn small" data-buy="shield" ${p.arcadeCoins<30?'disabled':''}>+1 shield · 30 arcade</button><button class="btn small" data-arcade-sound aria-pressed="${arcadeSound}">${arcadeSound?'Sound on':'Sound off'}</button></div>
    </div>
    <div class="dq-arcade-floor">
      <section class="dq-machine" aria-label="Ellie's slot machine">
        <div class="dq-machine-marquee">ELLIE'S SLOTS</div>
        <p class="muted small">Tay, your next trophy is at <strong>${esc(c.rivalName)}</strong>. Land hammers to clear its ${c.rivalHp} remaining HP. Finish a new practice module for 5 spins; an eligible review earns 2.</p>
        <div class="dq-machine-body">
          <div class="dq-reels" data-reels role="group" aria-label="Three reels — swipe up to spin">${[0,1,2].map(i=>`<div class="dq-reel" data-reel="${i}">${arcadeSymbol(arcadeLastReels[i]||'bag')}</div>`).join('')}</div>
          <div class="dq-lever" data-lever role="button" tabindex="0" aria-label="Pull the lever to spin"><span></span></div>
        </div>
        <button class="btn primary dq-spin" data-spin ${c.spins<1||raid||arcadeBusy||hrBusy?'disabled':''}>${raid?'Finish raid':'Spin · 1 spin'}</button>
        <p class="dq-arcade-result dq-slot-banner" data-arcade-result aria-live="polite">${esc(arcadeLastLabel)}</p>
      </section>
      <div class="dq-arcade-side">
      <section class="dq-raid" aria-label="Raid dig map">
        <span class="eyebrow">RAID AT ${esc(c.rivalName.toUpperCase())}</span>
        ${raidMarkup}
      </section>
      <section class="dq-camp-collection" aria-label="Camp collection">
        <span class="eyebrow">CAMP COLLECTION</span>
        <div class="dq-camp-badges">${badges}</div>
        <p class="muted small">${c.collection?.cycles||0} full cycle${(c.collection?.cycles||0)===1?'':'s'} cleared · spin cap ${c.spinsCap} (+${Math.min(10,c.collection?.cycles||0)} permanent)</p>
      </section>
      </div>
    </div>
    ${crt}
  </div>`;
}
// ── Coursework drafts (DIP-53) ─────────────────────────────────────────────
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
function courseworkScreen(){
  // An editor opened from a lesson is usable before the list has been fetched.
  if(draftEdit)return draftEditor();
  if(!coursework.loaded)return '<div class="notice">Loading your drafts…</div>';
  const list=coursework.drafts.length
    ?coursework.drafts.map(d=>`<article class="panel dq-draft-row">
        <div class="row between"><strong>${esc(d.title||d.assignment_ref)}</strong><span class="pill">r${d.revision}</span></div>
        <p class="muted small">${esc(d.assignment_ref)} · ${esc(draftAge(d.updated))}</p>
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
    ${coursework.checkpoints.length?`<section class="panel"><h3>Reading positions</h3>${coursework.checkpoints.slice(0,8).map(c=>`<p class="muted small">${esc(c.scope)} · ${esc(c.ref)} · ${esc(c.position)} <span class="tiny">${esc(draftAge(c.updated))}</span></p>`).join('')}</section>`:''}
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
function renderContent(){if(!model){app.innerHTML=`<div class="boot">${icon('elliehero')}<br>Loading...</div>`;return}if(!model.authenticated){authScreen();return}if(model.offline){shell(offlineScreen());return}if(model.user?.role==='player'&&pickAvatar){renderAvatarPicker();return}
if(model.user?.role==='player'&&(!model.onboardingComplete||introReplay)){screen='quests';shell(quests());renderIntro(app,esc,introPage);return}shell(({dashboard,quests,arcade,map:chapterMap,shop,import:imports,profile:profileScreen,master,users:usersScreen,coursework:courseworkScreen})[screen]())}
function render(){renderContent();syncBirthday();startFocusTicker();notifications.renderBadge();dirtyForm=false}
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
app.addEventListener('click',async e=>{const b=e.target.closest('button');if(!b)return;if(b.dataset.eventPreview!==undefined){try{await birthday.preview()}catch(ex){notify(ex.message)}return}if(b.dataset.authMode){authMode=b.dataset.authMode;authScreen();return}if(b.dataset.showPassword!==undefined){const input=b.parentElement.querySelector('input');input.type=input.type==='password'?'text':'password';b.textContent=input.type==='password'?'Show':'Hide';return}if(b.dataset.offlineRetry!==undefined){refresh().catch(e=>notify(e.message));return}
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
  if(guide){guide.dataset.ellieState='encourage';const message=guide.querySelector('.dq-ellie-dialogue p');if(message)message.textContent='You can do this! One lesson at a time. I’ll celebrate every real step with you.';b.textContent='Back to the adventure ✦';b.removeAttribute('aria-label');b.disabled=true;}
  return;
}
if(b.dataset.ellieTip!==undefined){
  const guide=b.closest('.dq-ellie-guide');
  if(guide){const message=guide.querySelector('.dq-ellie-dialogue p');
    const hints=availableEllieHints();
    if(hints.length){ellieHintIndex=(ellieHintIndex+1)%hints.length;if(message)message.textContent=hints[ellieHintIndex];guide.dataset.ellieState='thinking';return;}
    if(message)message.textContent='Pick one lesson. Study for 25 minutes. Then record your session here. Small steps add up!';
    guide.dataset.ellieState='thinking';b.textContent='Encourage me ✦';b.setAttribute('aria-label','Encourage me');b.removeAttribute('data-ellie-tip');b.setAttribute('data-ellie-encourage','');
  }return;
}
if(b.dataset.acceptPolicy!==undefined){return action('policy/accept',{})}
if(b.dataset.exportData!==undefined){try{const r=await fetch('/api/export',{credentials:'same-origin'});if(!r.ok)throw Error('Export failed ('+r.status+')');const blob=await r.blob();const link=document.createElement('a');const href=URL.createObjectURL(blob);link.href=href;link.download='diploma-quest-export.zip';document.body.append(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(href),10000);notify('Your export is downloading.')}catch(ex){notify(ex.message)}return}
if(b.dataset.introReplay!==undefined){introReplay=true;introPage=0;render();return}if(b.dataset.introBack!==undefined){introPage=Math.max(0,introPage-1);render();return}if(b.dataset.introNext!==undefined){if(introPage<introSlides.length-1){introPage++;render()}else await finishIntro(true);return}if(b.dataset.introSkip!==undefined){await finishIntro(false);return}
if(b.dataset.pickAvatar!==undefined){pickedAvatar=b.dataset.pickAvatar;render();return}
if(b.dataset.avatarConfirm!==undefined){try{await api('profile',{name:model.player?.name||'Player',avatar:pickedAvatar});pickAvatar=false;model=await api('bootstrap');introPage=0;render()}catch(ex){notify(ex.message)}return}
if(b.dataset.refreshUsers!==undefined){usersCache=null;loadUsers();return}if(b.dataset.accountStatus!==undefined){try{const result=await api('admin/status');const container=document.querySelector('#account-status');container.textContent=result.playerRegistered?'Registered: '+result.player.name+' ('+result.player.username+'). Intro: '+(result.player.onboardingComplete?'completed':'not completed')+'. Study activities: '+result.player.activityCount+'.':'No player account has been registered yet.'}catch(ex){notify(ex.message)}return}if(b.dataset.nav)return nav(b.dataset.nav);if(b.dataset.arcadeMode){arcadeMode=b.dataset.arcadeMode;render();return}if(b.dataset.hrSpin!==undefined)return hrSpin();if(b.dataset.hrBet!==undefined){hrBet=Number(b.dataset.hrBet);render();return}if(b.dataset.hrLines!==undefined){hrLines=Number(b.dataset.hrLines);render();return}if(b.dataset.spin!==undefined)return arcadeSpin();if(b.dataset.dig!==undefined)return arcadeDig(Number(b.dataset.dig));if(b.dataset.gamble)return arcadeGamble(b.dataset.gamble==='risk');if(b.dataset.buy)return arcadeBuy(b.dataset.buy);if(b.dataset.arcadeSound!==undefined){arcadeSound=!arcadeSound;try{localStorage.setItem('dq_arcade_sound',arcadeSound?'on':'off')}catch{};render();return}if(b.dataset.focusStart!==undefined)return startFocus();if(b.dataset.focusFinish!==undefined)return completeFocus();if(b.dataset.dailyClaim!==undefined)return action('daily/claim',{},r=>popup('Daily quest complete!',`<p>+${r.xp} XP</p>`,'star'));if(b.dataset.focusPreset!==undefined){focusPreset=b.dataset.focusPreset;render();return}if(b.dataset.world!==undefined){worldIndex=Number(b.dataset.world);selectedCourse=null;location.hash=worldIndex===-1?'':'world'+worldIndex;return render()}if(b.dataset.course)return openCourse(b.dataset.course);if(b.dataset.module){const [course_id,index]=b.dataset.module.split(':');if(!confirm('Record independent practice for this module? Reviews unlock seven days after the last practice.'))return;return action('practice',{course_id,index:Number(index)},r=>popup(r.review?'Review complete!':'Module practiced!',`<p>+${r.xp} XP · +${r.coins} coins</p>`,r.review?'star':'scroll'))}
if(b.dataset.reward){if(confirm('Redeem this reward? The Game Master will mark it delivered later.'))return action('redeem',{id:b.dataset.reward})}if(b.dataset.milestone){if(confirm('Award this verified milestone from the funded reserve?'))return action('milestone',{id:b.dataset.milestone})}if(b.dataset.fulfill)return action('fulfill',{id:b.dataset.fulfill});if(b.dataset.review){const [id,decision]=b.dataset.review.split(':');if(!confirm(decision==='accept'?'Confirm you personally inspected the original USCI portal evidence and it shows completed?':'Reject this record?'))return;return action('evidence/review',{id,decision})}if(b.dataset.reviewSchedule){const [id,decision]=b.dataset.reviewSchedule.split(':');if(!confirm(decision==='verify'?'Confirm verifying this USCI course schedule snapshot?':'Flag this USCI schedule snapshot?'))return;return action('import/schedule/review',{id,decision})}
if(b.dataset.action==='focus'){const preset=FOCUS_PRESETS[focusPreset]||FOCUS_PRESETS.classic;if(confirm(`Confirm a completed ${preset.minutes}-minute study session?`))return action('focus',{preset:focusPreset},r=>popup('Quest complete!',`<p>+${r.xp} XP · +${r.coins} coins earned.</p>`,'quests'))}if(b.dataset.action==='weekly')return action('weekly',{},r=>popup('Mystery vault opened!',`<p>${esc(r.prize)} · +${r.xp} XP</p>`,'star'));if(b.dataset.action==='fund'){if(confirm('Record this week’s $25 budget allocation?'))return action('fund',{})}if(b.dataset.action==='invite'){try{const r=await api('invite',{});document.querySelector('#invite-result').innerHTML=`<div class="notice"><div class="tiny">Share this single-use code privately (expires in 72 hours):</div><p class="code">${esc(r.invite)}</p><button class="btn small" data-copy="${esc(r.invite)}">Copy invitation</button></div>`}catch(e){notify(e.message)}}if(b.dataset.copy){navigator.clipboard?.writeText(b.dataset.copy).then(()=>notify('Copied')).catch(()=>notify('Copy manually'))}if(b.dataset.action==='logout'){authMode='login';await action('logout',{});screen='dashboard';model=await api('bootstrap');render()}});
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
app.addEventListener('keydown',e=>{if(e.target.closest('[data-treasure]')&&['Enter',' '].includes(e.key)){e.preventDefault();revealTreasure()}if(e.target.closest('[data-lever]')&&['Enter',' '].includes(e.key)){e.preventDefault();arcadeSpin()}});
app.addEventListener('pointerdown',e=>{const lever=e.target.closest('[data-lever]'),reels=e.target.closest('[data-reels]');if(!lever&&!reels)return;arcadeDrag={startY:e.clientY,type:lever?'lever':'reels',moved:0};if(lever)lever.setPointerCapture?.(e.pointerId)});
app.addEventListener('pointermove',e=>{if(!arcadeDrag)return;arcadeDrag.moved=e.clientY-arcadeDrag.startY;if(arcadeDrag.type==='lever'){const lever=document.querySelector('[data-lever]');if(lever)lever.style.transform=`translateY(${Math.max(0,Math.min(56,arcadeDrag.moved))}px)`}});
for(const name of ['pointerup','pointercancel'])app.addEventListener(name,()=>{if(!arcadeDrag)return;const d=arcadeDrag;arcadeDrag=null;const lever=document.querySelector('[data-lever]');if(lever)lever.style.transform='';const pulled=d.type==='lever'?d.moved>24:d.moved<-28;if(pulled)arcadeSpin()});
document.addEventListener('visibilitychange',()=>{document.querySelectorAll('[data-arcade]').forEach(el=>el.toggleAttribute('data-paused',document.hidden));if(document.hidden&&arcadeAudio?.suspend)arcadeAudio.suspend().catch(()=>{})});
overlay.addEventListener('click',async e=>{
  if(e.target.dataset.close!==undefined)closePopup();
  if(e.target.closest('[data-birthday-present]')){
    const button=e.target.closest('button');button.disabled=true;
    try{await api('birthday/present',{});await refresh();revealTreasure()}catch(error){button.disabled=false;notify(error.message)}
  }
});
// A lesson's "Opens USCI" link records which lesson was opened before the new tab
// leaves; the link is a normal anchor, so the browser still opens it.
app.addEventListener('click',e=>{const link=e.target.closest('a[data-usci-module]');if(!link)return;const course=workspace.data?.courses?.[0];if(course&&model.user?.role==='player')saveCheckpoint(`${course.id}#${Number(link.dataset.usciModule)}`)});
app.addEventListener('submit',async e=>{const f=e.target.closest('form[data-form]');if(!f)return;e.preventDefault();const type=f.dataset.form,v=Object.fromEntries(new FormData(f).entries());if(type==='register')v.acceptPolicy=v.acceptPolicy==='on';if(['setup','login','register'].includes(type)){const button=f.querySelector('[type=submit]'),feedback=f.querySelector('.form-feedback');if(feedback)feedback.hidden=true;button.disabled=true;try{await api(type,v);await refresh();introPage=0;introReplay=false;screen='dashboard';resetPickerFromProfile();render();window.scrollTo(0,0)}catch(ex){if(feedback){feedback.textContent=ex.message;feedback.hidden=false}else notify(ex.message);button.disabled=false}return}if(type==='delete-account'){if(!confirm('Delete your account, progress, drafts and evidence? This cannot be undone.'))return;try{await api('account',{password:v.password,confirm:v.confirm},'DELETE');notify('Your account was deleted. Signing out.');setTimeout(()=>location.reload(),1500)}catch(ex){notify(ex.message)}return}
// Confirm-match is checked before anything is sent; the server's own error text is shown on
// failure (via action's notify), and the success notice names what happened to other devices.
// The passwords go only into the request body - nothing is logged or left in the toast.
if(type==='change-password'){if(v.new!==v.confirm){notify('The new passwords do not match');return}const button=f.querySelector('[type=submit]');if(button)button.disabled=true;try{await action('password',{current:v.current,new:v.new},()=>notify('Password changed. Your other devices were signed out.'))}finally{if(button)button.disabled=false}return}
if(type==='birthday/wish')return action('birthday/wish',v,()=>notify('Your birthday wish is saved. Your Game Master can see your choice.'));if(type==='profile')return action('profile',v);if(type==='schedule')return previewSchedule(f);if(type==='csv'){try{const prev=await api('import/preview',{csv:v.csv});if(!prev.matched.length){notify('No matched course records');return}const result=document.querySelector('#csv-result');result.innerHTML=`<div class="notice">${prev.matched.length} matched courses; ${prev.unknown.length} unmatched. These are unverified claims.</div><button class="btn" id="stage-csv">Stage matched records</button>`;result.querySelector('button').onclick=()=>action('import/stage',{csv:v.csv})}catch(ex){notify(ex.message)}return}if(type==='evidence'){try{const file=f.querySelector('input[type=file]').files[0];if(!file){notify('Please attach an original record');return}if(file.size>5*1024*1024){notify('File too large (5MB maximum)');return}const data=await new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(String(reader.result).split(',')[1]);reader.onerror=()=>reject(Error('File read failed'));reader.readAsDataURL(file)});await action('evidence',{course_id:v.course_id,status:v.status,grade:v.grade,source:'portal_screenshot',file:data})}catch(ex){notify(ex.message)}}});
refresh().catch(e=>{app.textContent='Could not contact local server: '+e.message});


