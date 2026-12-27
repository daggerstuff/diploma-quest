import {icon} from './icons.js';

// The web and PWA notification surface. Everything here is presentation: the
// server owns the copy, the read/dismiss state and the clear watermark, so a note
// cleared on one device is gone from the others on their next sync.
const SEEN_KEY='dq_notes_seen';
const CACHE_PREFIX='dq_notes_cache:';
const LAST_USER_KEY='dq_notes_user';
const MAX_BANNERS=2;
const BANNER_MS=6500;
const POLL_MS=30000;

const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
// With reduced motion a banner that slides in and vanishes is the exact thing the
// preference asks us not to do, so it waits for the reader instead of a timer.
const reducedMotion=()=>window.matchMedia?.('(prefers-reduced-motion: reduce)').matches===true;

const MARKS={'week-funded':'coin','evidence-accepted':'scroll','evidence-rejected':'scroll','schedule-verified':'shield','schedule-flagged':'scroll','reward-redeemed':'shop','reward-fulfilled':'trophy','milestone-reached':'trophy','birthday-claimed':'heart','birthday-wish':'heart','streak-at-risk':'shield','weekly-goal':'coin','weekly-goal-partial':'coin','power-granted':'star','boss-spawned':'star','boss-slain':'trophy'};

const ACTIONS={quests:'Open Quest Board',import:'Review evidence',claims:'Open reward claims',shop:'Open Reward Vault',master:'Open Game Master',dashboard:'Go to dashboard',map:'Open Chapter Map',profile:'Open profile',arcade:'Open the arcade'};

function timeAgo(iso){
  const then=Date.parse(iso);
  if(!Number.isFinite(then))return '';
  const minutes=Math.floor((Date.now()-then)/60000);
  if(minutes<1)return 'just now';
  if(minutes<60)return minutes+'m ago';
  const hours=Math.floor(minutes/60);
  if(hours<24)return hours+'h ago';
  const days=Math.floor(hours/24);
  if(days<7)return days===1?'yesterday':days+'d ago';
  return new Intl.DateTimeFormat('en-US',{month:'short',day:'numeric'}).format(new Date(then));
}

function loadSeen(){
  try{const raw=sessionStorage.getItem(SEEN_KEY);const list=raw?JSON.parse(raw):[];return new Set(Array.isArray(list)?list:[])}catch{return new Set()}
}
function saveSeen(seen){
  try{sessionStorage.setItem(SEEN_KEY,JSON.stringify([...seen].slice(-60)))}catch{}
}

const cacheKey=id=>CACHE_PREFIX+id;
function readCache(id){
  try{
    const raw=localStorage.getItem(cacheKey(id));
    if(!raw)return null;
    const data=JSON.parse(raw);
    if(!data||!Array.isArray(data.items))return null;
    return {items:data.items,unread:Number(data.unread)||0,clearedAt:data.clearedAt||'',savedAt:Number(data.savedAt)||0};
  }catch{return null}
}
function writeCache(id,payload){
  if(!id)return;
  try{localStorage.setItem(cacheKey(id),JSON.stringify({savedAt:Date.now(),items:payload.items,unread:payload.unread,clearedAt:payload.clearedAt}))}catch{}
}
function readLastUser(){
  try{return localStorage.getItem(LAST_USER_KEY)||''}catch{return ''}
}

export function createNotificationCenter({api,onNavigate}={}){
  let summary={items:[],unread:0,clearedAt:''};
  let seen=loadSeen(),mounted=false,panelOpen=false,stream=null,poll=null,retry=null,userId='',offline=false;
  // Every request leaves with the session it was issued in and a ticket number of its own. A
  // reply is applied only while its session is still the current one and only when nothing
  // newer has already been applied, so a refresh that started before a clear cannot put the
  // cleared notes back on screen when it lands. A reply that lands after a sign-out belongs to
  // nobody here and is dropped for the same reason.
  let generation=0,issued=0,applied=0,offlineEpoch=0;
  const root=document.createElement('div');
  root.className='dq-notes';
  root.innerHTML=`<div class="dq-note-stack" data-note-stack role="status" aria-live="polite" aria-atomic="false"></div>
    <section class="dq-note-panel" data-note-panel hidden aria-label="Quest notes">
      <header class="dq-note-panel-head"><h2>Quest notes</h2><span class="dq-note-offline" data-note-offline hidden>Not synced</span><button type="button" class="dq-note-panel-close" data-notes-close aria-label="Close quest notes">✕</button></header>
      <div class="dq-note-list" data-note-list></div>
      <footer class="dq-note-panel-foot"><span data-note-count>All quiet</span><button type="button" class="dq-text-action" data-notes-clear>Clear all</button></footer>
    </section>`;

  const token=()=>({user:userId,gen:generation,seq:++issued,off:offlineEpoch});
  // Same session, same person: the stream still speaks for this account.
  const current=t=>!!t&&t.gen===generation&&t.user===userId;
  // Also newer than what is on screen, which a stream event is not required to be.
  const stale=t=>!current(t)||t.seq<=applied;

  function mount(){
    if(mounted)return;
    mounted=true;
    document.body.append(root);
    resume();
  }

  // Signing out keeps the element mounted, so the next sign-in restarts the stream.
  function resume(){
    if(!userId||offline)return;
    if(stream||poll)return;
    connect();
  }

  function badge(){
    const el=document.querySelector('[data-note-badge]');
    if(!el)return;
    const unread=Number(summary.unread)||0;
    el.hidden=unread===0;
    el.textContent=unread>9?'9+':String(unread);
    const bell=el.closest('[data-notifications-toggle]');
    if(bell)bell.setAttribute('aria-label',unread?`Quest notes, ${unread} unread`:'Quest notes');
  }

  function rows(){
    return summary.items.length
      ?summary.items.map(item=>`<article class="dq-note-row" data-tone="${esc(item.tone)}" data-note-id="${esc(item.id)}">
          <span class="dq-note-row-mark" aria-hidden="true">${icon(MARKS[item.kind]||'star')}</span>
          <button type="button" class="dq-note-row-main" ${offline?'disabled':item.action?`data-note-open="${esc(item.id)}"`:'disabled'}>
            <strong>${esc(item.title)}</strong><span class="dq-note-row-text">${esc(item.body)}</span>
            <small>${esc(timeAgo(item.created))}${item.read?'':' · new'}${offline?' · cached':''}</small>
          </button>
          <button type="button" class="dq-note-row-x" data-note-dismiss="${esc(item.id)}" aria-label="Dismiss ${esc(item.title)}" ${offline?'disabled':''}>✕</button>
        </article>`).join('')
      :'<p class="dq-note-empty">All quiet. Ellie is keeping watch.</p>';
  }

  function paintPanel(){
    const list=root.querySelector('[data-note-list]');
    const count=root.querySelector('[data-note-count]');
    if(list)list.innerHTML=rows();
    if(count)count.textContent=summary.items.length?`${summary.items.length} note${summary.items.length===1?'':'s'}`:'All quiet';
    const clear=root.querySelector('[data-notes-clear]');
    if(clear)clear.disabled=!summary.items.length||offline;
    paintOffline();
  }

  function banner(item){
    const stack=root.querySelector('[data-note-stack]');
    if(!stack)return;
    const node=document.createElement('article');
    node.className='dq-note';
    node.dataset.tone=item.tone;
    node.dataset.noteId=item.id;
    node.innerHTML=`<span class="dq-note-mark" aria-hidden="true">${icon(MARKS[item.kind]||'star')}</span>
      <div class="dq-note-copy"><strong>${esc(item.title)}</strong><p>${esc(item.body)}</p>
      ${item.action?`<button type="button" class="dq-note-go" data-note-open="${esc(item.id)}">${esc(ACTIONS[item.action]||'Open')}</button>`:''}</div>
      <button type="button" class="dq-note-close" data-note-dismiss="${esc(item.id)}" aria-label="Dismiss ${esc(item.title)}">✕</button>`;
    stack.append(node);
    while(stack.children.length>MAX_BANNERS)stack.firstElementChild.remove();
    let timer=reducedMotion()?null:setTimeout(dismiss,item.read?4200:BANNER_MS);
    function dismiss(){clearTimeout(timer);node.classList.add('is-leaving');setTimeout(()=>node.remove(),180)}
    node.addEventListener('pointerenter',()=>clearTimeout(timer));
    node.addEventListener('pointerleave',()=>{if(reducedMotion())return;clearTimeout(timer);timer=setTimeout(dismiss,2600)});
    node.addEventListener('focusin',()=>clearTimeout(timer));
  }

  function markRead(ids){
    const list=(ids||[]).filter(Boolean);
    if(offline||!list.length)return;
    const asked=token();
    api('notifications/read',{ids:list}).then(payload=>setSummary(payload,asked)).catch(()=>{});
  }

  function paintOffline(){
    const chip=root.querySelector('[data-note-offline]');
    if(chip)chip.hidden=!offline;
  }

  function applySummary(next,{offline:cached=false,silent=false}={}){
    if(!next||!Array.isArray(next.items))return;
    summary={items:next.items,unread:Number(next.unread)||0,clearedAt:next.clearedAt||''};
    offline=cached;
    badge();
    if(panelOpen)paintPanel();else paintOffline();
    if(silent)return;
    const fresh=summary.items.filter(item=>!item.read&&!seen.has(item.id));
    if(!fresh.length)return;
    for(const item of fresh)seen.add(item.id);
    saveSeen(seen);
    // Oldest first so the newest note ends up at the top of the stack.
    for(const item of fresh.slice(0,MAX_BANNERS).reverse())banner(item);
    markRead(fresh.slice(0,MAX_BANNERS).map(item=>item.id));
  }

  function setSummary(next,asked=token()){
    if(!next||!Array.isArray(next.items))return;
    if(stale(asked))return;
    applied=asked.seq;
    // A request issued before a connectivity transition cannot speak for the connection it
    // never saw: while the offline event is newer than the request, the panel stays offline.
    applySummary(next,{offline:offline&&asked.off!==offlineEpoch});
    writeCache(userId,summary);
  }

  function setUser(id){
    const next=id?String(id):'';
    if(next===userId){resume();return}
    // The previous account's stream has to stop before the session moves on: `resume` below
    // would otherwise find it still live and never open one for the account that signed in.
    disconnect();
    generation++;
    userId=next;
    if(userId){try{localStorage.setItem(LAST_USER_KEY,userId)}catch{}}
    resume();
  }

  function restore(){
    const id=userId||readLastUser();
    if(!id)return false;
    const cached=readCache(id);
    if(!cached)return false;
    if(id!==userId){generation++;userId=id}
    applySummary(cached,{offline:true,silent:true});
    for(const item of cached.items)seen.add(item.id);
    saveSeen(seen);
    return true;
  }

  function setOffline(value){
    const next=!!value;
    if(next===offline)return;
    offline=next;
    offlineEpoch++;
    paintOffline();
    if(panelOpen)paintPanel();
    if(!offline){refresh();resume()}
  }

  async function refresh(){
    if(offline||!userId)return;
    const asked=token();
    try{setSummary(await api('notifications'),asked)}catch{}
  }

  function startPolling(){
    if(poll)return;
    poll=setInterval(refresh,POLL_MS);
  }
  function stopPolling(){
    if(!poll)return;
    clearInterval(poll);poll=null;
  }

  function connect(){
    if(!userId||stream)return;
    const asked=token();
    if(typeof EventSource!=='function'){startPolling();return}
    let next;
    try{next=new EventSource('/api/notifications/stream')}catch{startPolling();return}
    stream=next;
    next.addEventListener('notifications',event=>{
      stopPolling();
      if(!current(asked))return;
      // A stream event is the newest thing the server has, so it gets a ticket of its own.
      try{setSummary(JSON.parse(event.data),token())}catch{}
    });
    next.addEventListener('error',()=>{
      next.close();
      if(stream===next)stream=null;
      startPolling();
      clearTimeout(retry);retry=setTimeout(connect,60000);
    });
  }

  function openPanel(){
    const panel=root.querySelector('[data-note-panel]');
    if(!panel)return;
    panelOpen=true;panel.hidden=false;
    document.querySelector('[data-notifications-toggle]')?.setAttribute('aria-expanded','true');
    paintPanel();
    if(!offline)markRead(summary.items.filter(item=>!item.read).map(item=>item.id));
  }
  function closePanel(){
    const panel=root.querySelector('[data-note-panel]');
    if(!panel)return;
    // Closing with the keyboard must not strand focus inside a panel that is about to be
    // hidden, so the check happens while the panel is still the active element's ancestor.
    const hadFocus=panel.contains(document.activeElement);
    panelOpen=false;panel.hidden=true;
    const bell=document.querySelector('[data-notifications-toggle]');
    bell?.setAttribute('aria-expanded','false');
    if(hadFocus)bell?.focus();
  }
  function togglePanel(){panelOpen?closePanel():openPanel()}

  function disconnect(){
    stream?.close();stream=null;
    stopPolling();
    clearTimeout(retry);
    retry=null;
  }

  // Signing out must not leave the previous account's notes on screen for the next
  // person at this device, and its stream must not keep running on a dead cookie.
  function reset(){
    generation++;
    userId='';
    disconnect();
    summary={items:[],unread:0,clearedAt:''};
    offline=false;paintOffline();
    seen=new Set();saveSeen(seen);
    root.querySelector('[data-note-stack]')?.replaceChildren();
    panelOpen=false;
    const panel=root.querySelector('[data-note-panel]');
    if(panel)panel.hidden=true;
    badge();
  }

  function dismissOne(id){
    if(offline||!id)return;
    const asked=token();
    // The note leaves the screen only once the server has taken the dismissal: an optimistic
    // removal would hide a note the panel still lists, and it would come back on the next sync.
    api('notifications/dismiss',{id}).then(payload=>{
      // The stream can confirm the dismissal first and apply a newer ticket, so removal cannot
      // ride on `stale`: a focused banner has no timer left to take it away, and the server has
      // taken the note either way. The reply only decides whether its snapshot still applies.
      root.querySelectorAll(`[data-note-id="${CSS.escape(id)}"]`).forEach(node=>node.remove());
      if(stale(asked))return;
      setSummary(payload,asked);
    }).catch(()=>{});
  }

  function clearAll(){
    if(offline)return;
    const asked=token();
    api('notifications/clear',{}).then(payload=>{
      if(stale(asked))return;
      applied=asked.seq;
      root.querySelector('[data-note-stack]')?.replaceChildren();
      setSummary(payload,token());
      paintPanel();
    }).catch(()=>{});
  }

  document.addEventListener('click',event=>{
    if(event.target.closest('[data-notifications-toggle]')){togglePanel();return}
    if(event.target.closest('[data-notes-close]')){closePanel();return}
    if(event.target.closest('[data-notes-clear]')){clearAll();return}
    const dismiss=event.target.closest('[data-note-dismiss]');
    if(dismiss){dismissOne(dismiss.dataset.noteDismiss);return}
    const open=event.target.closest('[data-note-open]');
    if(open){
      const item=summary.items.find(entry=>entry.id===open.dataset.noteOpen);
      if(item){if(!item.read)markRead([item.id]);if(item.action)onNavigate?.(item.action);closePanel()}
      return;
    }
    if(panelOpen&&!event.target.closest('[data-note-panel]'))closePanel();
  });
  document.addEventListener('keydown',event=>{if(event.key==='Escape'&&panelOpen)closePanel()});
  document.addEventListener('visibilitychange',()=>{if(!document.hidden)refresh()});
  window.addEventListener('focus',refresh);
  window.addEventListener('online',()=>setOffline(false));
  window.addEventListener('offline',()=>setOffline(true));

  return {
    mount,
    connect,
    setSummary,
    setUser,
    restore,
    setOffline,
    refresh,
    renderBadge:badge,
    reset,
    close:closePanel
  };
}
