// Arcade and High Roller: the server owns every outcome; this module owns only the
// presentation state, the reel/trap animation and the arcade-specific input handling.
// app.js passes its shared context once, so the arcade can render and refresh without
// reaching into the rest of the client.
export function createArcade(ctx){
  const {api,action,render,refresh,notify,popup,esc,icon,has}=ctx;
  let arcadeBusy=false,arcadeLastLabel='Pull the lever when you are ready.',arcadeSound=loadArcadeSound(),arcadeDrag=null,arcadeAudio=null;
  let arcadeLastReels=['bag','bag','bag'];
  let arcadeMode='slots',hrBet=null,hrLines=null,hrBusy=false,hrSpinning=false,hrPreview=null,hrPending=null,hrReveal=5,hrLastLabel='Match 3+ from the left on any of 20 lines.';
  function loadArcadeSound(){try{return localStorage.getItem('dq_arcade_sound')!=='off'}catch{return true}}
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
  ctx.model.casino=receipt.casino;
  const wallet=receipt.casino.wallet;
  if(wallet&&ctx.model.player){ctx.model.player.studyCoins=wallet.studyCoins;ctx.model.player.arcadeCoins=wallet.arcadeCoins;ctx.model.player.coins=wallet.coins}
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
  const hr=ctx.model.highRoller||{freeSpins:0,betPerLine:1,lines:20,betOptions:[1,2,5,10],maxLines:20,lastRound:null,wallet:{arcadeCoins:p.arcadeCoins}};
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
  const free=ctx.model.highRoller?.freeSpins>0;
  const bet=free?ctx.model.highRoller?.betPerLine??1:hrBet??ctx.model.highRoller?.betPerLine??1,lines=free?ctx.model.highRoller?.lines??20:hrLines??ctx.model.highRoller?.lines??20;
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
    ctx.model.highRoller=result.highRoller;
    const wallet=result.highRoller?.wallet;
    if(wallet&&ctx.model.player){ctx.model.player.studyCoins=wallet.studyCoins;ctx.model.player.arcadeCoins=wallet.arcadeCoins;ctx.model.player.coins=wallet.coins}
    hrBet=result.highRoller?.betPerLine??bet;hrLines=result.highRoller?.lines??lines;
    hrLastLabel=result.payout>0?`WIN ${result.payout} arcade coins · ${result.wins.length} line${result.wins.length===1?'':'s'}`:result.freeSpinsAwarded?'10 free spins!':result.free?'Free spin — no win this time.':'No win this time.';
    try{await refresh()}catch{}
  }catch(e){notify(e.message);hrLastLabel='The machine jammed.'}
  finally{hrPreview=null;hrPending=null;hrReveal=5;hrBusy=false;hrSpinning=false;render()}
}
function arcade(){
  const p=ctx.model.player;if(!p)return '<div class="notice">Create a player first.</div>';
  const c=ctx.model.casino||{spins:0,spinsCap:50,shields:0,room:0,roomCap:60,rivalName:'The valley',rivalHp:0,rivalMaxHp:1,rivalTier:0,rivalVault:0,raid:null,collection:{cycles:0,cleared:0,perTier:[]}};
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
      <div class="dq-arcade-stat">${icon('coin')}<strong>${c.room}</strong><span title="Resets Monday at midnight New York time">of ${c.roomCap} weekly allowance</span></div>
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
  function handleClick(b){
    if(b.dataset.arcadeMode){arcadeMode=b.dataset.arcadeMode;render();return true}
    if(b.dataset.hrSpin!==undefined){hrSpin();return true}
    if(b.dataset.hrBet!==undefined){hrBet=Number(b.dataset.hrBet);render();return true}
    if(b.dataset.hrLines!==undefined){hrLines=Number(b.dataset.hrLines);render();return true}
    if(b.dataset.spin!==undefined){arcadeSpin();return true}
    if(b.dataset.dig!==undefined){arcadeDig(Number(b.dataset.dig));return true}
    if(b.dataset.gamble){arcadeGamble(b.dataset.gamble==='risk');return true}
    if(b.dataset.buy){arcadeBuy(b.dataset.buy);return true}
    if(b.dataset.arcadeSound!==undefined){arcadeSound=!arcadeSound;try{localStorage.setItem('dq_arcade_sound',arcadeSound?'on':'off')}catch{};render();return true}
    return false;
  }
  function bind(root){
    root.addEventListener('keydown',e=>{if(e.target.closest('[data-lever]')&&['Enter',' '].includes(e.key)){e.preventDefault();arcadeSpin()}});
    root.addEventListener('pointerdown',e=>{const lever=e.target.closest('[data-lever]'),reels=e.target.closest('[data-reels]');if(!lever&&!reels)return;arcadeDrag={startY:e.clientY,type:lever?'lever':'reels',moved:0};if(lever)lever.setPointerCapture?.(e.pointerId)});
    root.addEventListener('pointermove',e=>{if(!arcadeDrag)return;arcadeDrag.moved=e.clientY-arcadeDrag.startY;if(arcadeDrag.type==='lever'){const lever=document.querySelector('[data-lever]');if(lever)lever.style.transform=`translateY(${Math.max(0,Math.min(56,arcadeDrag.moved))}px)`}});
    for(const name of ['pointerup','pointercancel'])root.addEventListener(name,()=>{if(!arcadeDrag)return;const d=arcadeDrag;arcadeDrag=null;const lever=document.querySelector('[data-lever]');if(lever)lever.style.transform='';const pulled=d.type==='lever'?d.moved>24:d.moved<-28;if(pulled)arcadeSpin()});
    document.addEventListener('visibilitychange',()=>{document.querySelectorAll('[data-arcade]').forEach(el=>el.toggleAttribute('data-paused',document.hidden));if(document.hidden&&arcadeAudio?.suspend)arcadeAudio.suspend().catch(()=>{})});
  }
  return {render:arcade,handleClick,bind};
}
