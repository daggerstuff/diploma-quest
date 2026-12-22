// Arcade and High Roller: the server owns every outcome; this module owns only the
// presentation state, the reel/trap animation and the arcade-specific input handling.
// app.js passes its shared context once, so the arcade can render and refresh without
// reaching into the rest of the client.
export function createArcade(ctx){
  const {api,action,render,refresh,notify,popup,esc,icon,has}=ctx;
  let arcadeBusy=false,arcadeLastLabel='Pull the lever when you are ready.',arcadeSound=loadArcadeSound(),arcadeTurbo=loadArcadeTurbo(),arcadeDrag=null,arcadeAudio=null;
  let arcadeLastReels=['bag','bag','bag'],arcadeLastWin=false,arcadeLastPop='',arcadeSpinning=false,arcadeDigging=-1;
  let arcadeDigReveal=null,arcadeGambleReveal=null,arcadeHistory=[];
  let arcadeMode='slots',hrBet=null,hrLines=null,hrBusy=false,hrSpinning=false,hrPreview=null,hrPending=null,hrReveal=5,hrLastLabel='Match 3+ from the left on any of 20 lines.',hrHistory=[];
  let spinWaitSec=0,spinWaitAt=0,spinWaitNotified=false,spinWaitNotBefore=0,spinWaitCasino=null;
  function loadArcadeSound(){try{return localStorage.getItem('dq_arcade_sound')!=='off'}catch{return true}}
  function loadArcadeTurbo(){try{return localStorage.getItem('dq_arcade_turbo')==='on'}catch{return false}}
const ARCADE_SYMBOLS={bag:{icon:'shop',label:'Pouch'},stack:{icon:'coin',label:'Coins'},attack:{icon:'hammer',label:'Hammer'},raid:{icon:'scroll2',label:'Raid'},shield:{icon:'shield',label:'Shield'},energy:{icon:'sparkle',label:'Energy'}};
const ARCADE_NAMES=Object.keys(ARCADE_SYMBOLS);
function arcadeSymbol(name,{marked=true,hidden=false}={}){
  const s=ARCADE_SYMBOLS[name]||{icon:'star',label:name};
  return `<span class="dq-reel-symbol"${marked?` data-symbol="${esc(name)}"`:''}${hidden?' aria-hidden="true"':''}>${icon(s.icon)}<span class="dq-sr">${esc(s.label)}</span></span>`;
}
function sleep(ms){return new Promise(r=>setTimeout(r,ms))}
function reducedMotion(){return matchMedia('(prefers-reduced-motion: reduce)').matches}
function arcadeCue(kind){
  if(navigator.vibrate)navigator.vibrate(kind==='jackpot'?[18,30,18,30,60]:kind==='stop'?10:16);
  if(!arcadeSound)return;
  try{
    arcadeAudio=arcadeAudio||new (window.AudioContext||window.webkitAudioContext)();
    const ctx=arcadeAudio,t=ctx.currentTime;
    const playTone=(freq,start,dur,type='triangle',vol=.04)=>{
      const osc=ctx.createOscillator(),gain=ctx.createGain();
      osc.type=type;osc.frequency.value=freq;osc.connect(gain).connect(ctx.destination);
      gain.gain.setValueAtTime(vol,start);gain.gain.exponentialRampToValueAtTime(.0001,start+dur);
      osc.start(start);osc.stop(start+dur+.01);
    };
    if(kind==='anticipate'){playTone(440,t,.09);playTone(554,t+.09,.09);playTone(659,t+.18,.12);return}
    if(kind==='jackpot'){[523,659,784,1046].forEach((f,i)=>playTone(f,t+i*.07,.16,'triangle',.045));return}
    const base={lever:180,stop:420,payout:660,hit:130,blocked:520,raided:95,energy:760,shield:600}[kind]||300;
    playTone(base,t,.13,kind==='hit'||kind==='raided'?'sawtooth':'square',.035);
  }catch{}
}
function spinStrip(index){
  const cells=ARCADE_NAMES.concat(ARCADE_NAMES);
  const speed=arcadeTurbo?(.38+index*.06):(.72+index*.13);
  return `<div class="dq-reel-strip is-spinning" style="--spin-duration:${speed.toFixed(2)}s;--spin-delay:${(index*(arcadeTurbo?.03:.07)).toFixed(2)}s">${cells.map(name=>arcadeSymbol(name,{marked:false,hidden:true})).join('')}</div>`;
}
function settledStrip(symbol,index){
  const pos=Math.max(0,ARCADE_NAMES.indexOf(symbol)),above=ARCADE_NAMES[(pos+ARCADE_NAMES.length-1)%ARCADE_NAMES.length],below=ARCADE_NAMES[(pos+1)%ARCADE_NAMES.length];
  return `<div class="dq-reel-strip is-settled">${arcadeSymbol(above,{marked:false,hidden:true})}${arcadeSymbol(symbol)}${arcadeSymbol(below,{marked:false,hidden:true})}</div>`;
}
function reelMarkup(index){
  const symbol=arcadeLastReels[index]||'bag',win=arcadeLastWin?' is-win':'';
  return `<div class="dq-reel${arcadeSpinning?' is-spinning':''}${win}" data-reel="${index}" role="img" aria-label="Reel ${index+1}${arcadeSpinning?' spinning':' settled on '+(ARCADE_SYMBOLS[symbol]?.label||symbol)}">${arcadeSpinning?spinStrip(index):settledStrip(symbol,index)}</div>`;
}
async function settleReels(reels,symbols,started){
  const near=symbols[0]===symbols[1]||(symbols[0]==='raid'&&symbols[1]==='attack')||(symbols[0]==='attack'&&symbols[1]==='raid');
  const stops=arcadeTurbo?[360,500,640]:[980,1330,1680];
  for(let i=0;i<reels.length;i++){
    const el=reels[i];
    if(i===2&&near&&!arcadeTurbo&&el?.isConnected){
      el.classList.add('is-anticipating');
      arcadeCue('anticipate');
    }
    const target=stops[i]+(i===2&&near&&!arcadeTurbo?520:0);
    await sleep(Math.max(0,target-(performance.now()-started)));
    if(!el?.isConnected)continue;
    el.innerHTML=settledStrip(symbols[i],i);el.classList.remove('is-spinning','is-anticipating');el.classList.add('is-stopped');
    arcadeCue('stop');
  }
  await sleep(arcadeTurbo?180:400);
}
function cellPop(text,tone='gold'){
  const board=document.querySelector('[data-reels],.dq-hr-board');if(!board)return;
  const pop=document.createElement('div');pop.className=`dq-cell-pop is-${tone}`;pop.setAttribute('aria-hidden','true');
  pop.textContent=text;board.append(pop);setTimeout(()=>pop.remove(),1150);
}
function coinBurst(amount){
  const stage=document.querySelector('[data-arcade]');if(!stage)return;
  const burst=document.createElement('div');burst.className='dq-coin-burst';burst.setAttribute('aria-hidden','true');
  for(let i=0;i<10;i++){const c=document.createElement('span');c.style.setProperty('--i',i);burst.append(c)}
  const label=document.createElement('strong');label.textContent='+'+amount;burst.append(label);
  stage.append(burst);setTimeout(()=>burst.remove(),1200);
}
function presentSpin(r){
  const stage=document.querySelector('[data-arcade]');if(!stage)return;
  const reduce=reducedMotion();
  const flags=[];if(r.jackpot)flags.push('is-jackpot');if(r.result.attack)flags.push('is-hit');if(r.result.counter?.blocked)flags.push('is-blocked');else if(r.result.counter)flags.push('is-raided');
  if(!reduce){
    if(r.result.coins>0){coinBurst(r.result.coins);cellPop(`+${r.result.coins} COINS`,'gold')}
    else if(r.result.attack){cellPop(r.result.attack.destroyed?'CAMP LEVELED!':'CAMP HIT!','plum')}
    else if(r.result.spinsDelta>0){cellPop(`+${r.result.spinsDelta} SPINS`,'mint')}
    else if(r.result.shieldDelta>0){cellPop('SHIELD UP!','sky')}
  }
  arcadeCue(r.jackpot?'jackpot':r.result.kind==='energy'?'energy':r.result.kind==='shield'?'shield':r.result.coins>0?'payout':r.result.kind);
  if(!flags.length)return;stage.classList.add(...flags);setTimeout(()=>stage.classList.remove(...flags),1400);
}
function presentHighRoller(r){
  const stage=document.querySelector('[data-arcade]');if(!stage)return;
  if(!reducedMotion()){
    if(r.payout>0){coinBurst(r.payout);cellPop(`WIN +${r.payout}`,'gold')}
    else if(r.freeSpinsAwarded>0){cellPop(`+${r.freeSpinsAwarded} FREE!`,'plum')}
  }
  arcadeCue(r.freeSpinsAwarded>0?'jackpot':r.payout>0?'payout':'stop');
  if(r.payout<=0&&r.freeSpinsAwarded<=0)return;
  stage.classList.add('is-hr-win');setTimeout(()=>stage.classList.remove('is-hr-win'),1300);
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
  const reduce=reducedMotion(),started=performance.now(),prevLabel=arcadeLastLabel;
  arcadeLastLabel='The reels are turning…';arcadeLastWin=false;
  if(!reduce){arcadeSpinning=true;render()}
  const reels=[...document.querySelectorAll('[data-reel]')];
  arcadeCue('lever');
  let result;
  try{result=await api('casino/spin',{})}catch(e){arcadeSpinning=false;arcadeBusy=false;arcadeLastLabel=prevLabel;render();notify(e.message);return}
  if(!reduce&&reels.length)await settleReels(reels,result.reels,started);
  arcadeSpinning=false;arcadeLastReels=result.reels.slice();arcadeLastWin=result.jackpot||(result.result.coins||0)>0;adoptCasino(result);arcadeLastLabel=result.result.label;
  arcadeHistory=[{reels:result.reels.slice(),coins:result.result.coins||0,label:result.result.label,jackpot:result.jackpot===true},...arcadeHistory].slice(0,5);
  // The server already paid for this spin; if bootstrap fails, render the receipt we hold.
  try{await refresh()}catch(e){notify(e.message);render()}
  finally{arcadeBusy=false;render()}
  requestAnimationFrame(()=>presentSpin(result));
}
async function arcadeDig(hole){
  if(arcadeBusy||hrBusy)return;arcadeBusy=true;
  const reduce=reducedMotion();arcadeDigging=hole;arcadeDigReveal=null;arcadeLastLabel='Ellie is digging…';
  if(!reduce){render();await sleep(420)}
  try{
    const r=await api('casino/dig',{hole});adoptCasino(r);arcadeDigging=-1;
    arcadeDigReveal=reduce?null:{hole,loot:r.loot,trap:r.trap===true,done:r.done===true};
    arcadeLastLabel=r.trap?'A trap sprung — the raid is over.':r.done?`Final dig +${r.loot}. Bank it or risk it.`:`Dug up ${r.loot} arcade coins.`;
    render();
    if(!reduce){if(r.loot>0)coinBurst(r.loot);arcadeCue(r.trap?'hit':r.loot?'payout':'stop');await sleep(850)}
    arcadeDigReveal=null;
    try{await refresh()}catch(e){notify(e.message);render()}
  }catch(e){arcadeDigging=-1;arcadeDigReveal=null;render();notify(e.message)}
  finally{arcadeBusy=false;render()}
}
async function arcadeGamble(risk){
  if(arcadeBusy||hrBusy)return;arcadeBusy=true;
  const reduce=reducedMotion();arcadeGambleReveal=null;
  try{
    const r=await api('casino/gamble',{risk});adoptCasino(r);
    arcadeGambleReveal=reduce?null:{risk,won:r.won===true,payout:r.payout||0};
    arcadeLastLabel=risk?(r.won?`Doubled it! +${r.payout} arcade coins.`:'The rival took the whole pile.'):`Banked +${r.payout} arcade coins.`;
    render();
    if(!reduce){if(r.payout>0)coinBurst(r.payout);arcadeCue(risk?(r.won?'jackpot':'raided'):'payout');await sleep(800)}
    arcadeGambleReveal=null;
    try{await refresh()}catch(e){notify(e.message);render()}
  }catch(e){arcadeGambleReveal=null;render();notify(e.message)}
  finally{arcadeBusy=false;render()}
}
async function arcadeBossStrike(){
  if(arcadeBusy||hrBusy)return;arcadeBusy=true;
  const reduce=reducedMotion();
  try{
    const r=await api('boss/strike',{});adoptCasino(r);
    arcadeLastLabel=r.slain?`${r.boss.name} is slain! +${r.coins} arcade coins.`:`Hit for ${r.damage} — ${r.boss.name} has ${r.hp} HP left. +${r.coins} coins.`;
    render();
    if(!reduce){if(r.coins>0)coinBurst(r.coins);arcadeCue(r.slain?'jackpot':'hit');await sleep(r.slain?1100:600)}
    try{await refresh()}catch(e){notify(e.message);render()}
  }catch(e){render();notify(e.message)}
  finally{arcadeBusy=false;render()}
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
const COIN_SVG='<svg class="dq-spin-arrows" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 12a9 9 0 0 0-9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/><path d="M3 12a9 9 0 0 0 9 9 9.75 9.75 0 0 0 6.74-2.74L21 16"/><path d="M16 16h5v5"/></svg>';
const COIN_PILE_SVG='<svg class="dq-pigup-coins" viewBox="0 0 220 52" fill="none" aria-hidden="true"><defs><linearGradient id="dqCoinGold" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="#fff099"/><stop offset="45%" stop-color="#ffd23f"/><stop offset="100%" stop-color="#b87309"/></linearGradient></defs><ellipse cx="110" cy="44" rx="104" ry="8" fill="#00000055"/><g stroke="#7a4604" stroke-width="1.5"><ellipse cx="36" cy="39" rx="16" ry="6" fill="url(#dqCoinGold)"/><ellipse cx="56" cy="35" rx="17" ry="6.5" fill="url(#dqCoinGold)"/><ellipse cx="164" cy="35" rx="17" ry="6.5" fill="url(#dqCoinGold)"/><ellipse cx="184" cy="39" rx="16" ry="6" fill="url(#dqCoinGold)"/><ellipse cx="78" cy="30" rx="19" ry="7" fill="url(#dqCoinGold)"/><ellipse cx="142" cy="30" rx="19" ry="7" fill="url(#dqCoinGold)"/><ellipse cx="110" cy="26" rx="22" ry="8" fill="url(#dqCoinGold)"/><ellipse cx="94" cy="38" rx="18" ry="6.5" fill="url(#dqCoinGold)"/><ellipse cx="126" cy="38" rx="18" ry="6.5" fill="url(#dqCoinGold)"/></g></svg>';
function pigupStageMarkup({title,badge,grand,major,minor,mini,elliePose='celebrate'}){
  const plaque=(tier,cls,item)=>`<div class="dq-tier-plaque ${cls}"><span class="dq-tier-name">${esc(tier)}</span><strong class="dq-tier-val">${esc(String(item.value))}</strong><small class="dq-tier-sub">${esc(item.label)}</small></div>`;
  return `<div class="dq-pigup-crown">
    <div class="dq-pigup-tiers dq-pigup-tiers-left">
      ${plaque('GRAND','is-grand',grand)}
      ${plaque('MINOR','is-minor',minor)}
    </div>
    <div class="dq-pigup-mascot">
      <div class="dq-pigup-halo" aria-hidden="true"></div>
      <img class="dq-pigup-ellie" src="/art/ellie-${esc(elliePose)}.webp" alt="Ellie mascot">
      ${COIN_PILE_SVG}
      <div class="dq-pigup-crest">
        <span class="dq-pigup-logo">${esc(title)}</span>
        <span class="dq-pigup-ribbon">${esc(badge)}</span>
      </div>
    </div>
    <div class="dq-pigup-tiers dq-pigup-tiers-right">
      ${plaque('MAJOR','is-major',major)}
      ${plaque('MINI','is-mini',mini)}
    </div>
  </div>`;
}
function hrSymbol(name){if(!name)return '<span class="dq-hr-blank" aria-hidden="true"></span>';return `<span class="dq-hr-symbol" data-symbol="${esc(name)}">${HR_ART[name]||'?'}</span>`}
function hrCell(sym,reel,row,win=false,hidden=false){return `<div class="dq-hr-cell ${win?'is-win':''}" role="gridcell" aria-label="${esc(sym||'blank')}" data-hr-cell="${reel}-${row}"${hidden?' aria-hidden="true"':''}>${hrSymbol(sym)}</div>`}
function highRollerMarkup(p){
  const hr=ctx.model.highRoller||{freeSpins:0,betPerLine:1,lines:20,betOptions:[1,2,5,10],maxLines:20,lastRound:null,wallet:{arcadeCoins:p.arcadeCoins}};
  const free=hr.freeSpins>0;
  const bet=free?hr.betPerLine??1:hrBet??hr.betPerLine??1,lines=free?hr.lines??20:hrLines??hr.lines??20,last=hr.lastRound;
  const totalBet=bet*lines;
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
  const recent=hrHistory.slice(0,4).map(h=>`<span class="dq-hr-history-chip ${h.payout>0?'is-win':''}"><b>${h.payout>0?'WIN '+h.payout:'NO WIN'}</b><small>${esc(h.detail)}</small></span>`).join('');
  const topFive=sym=>Number.isInteger(hr.paytable?.[sym]?.[5])?totalBet*hr.paytable[sym][5]:'5×';
  const stage=pigupStageMarkup({
    title:'HIGH ROLLER',
    badge:free?`MULTI UP · ${hr.freeSpins} FREE (2×)`:'HIT THE BONUS 5×3',
    grand:{value:topFive('diamond'),label:'5× Diamond'},
    major:{value:topFive('seven'),label:'5× Seven'},
    minor:{value:topFive('bell'),label:'5× Bell'},
    mini:{value:free?`${hr.freeSpins}×2`:'10',label:free?'Free 2×':'3+ ★ Bonus'},
    elliePose:free||last?.payout>0?'celebrate':'master'
  });
  return `<section class="dq-hr ${hrSpinning?'is-spinning':''} ${free||last?.payout>0?'is-fever':''}" aria-label="High Roller slot">
    ${stage}
    <div class="dq-hr-marquee">${icon('star')} HIGH ROLLER · 20 LINES ${icon('star')}</div>
    <div class="dq-hr-hud">
      <span class="dq-arcade-stat">${icon('star')}<strong>${free?hr.freeSpins:0}</strong><span>free spins${free?' · 2×':''}</span></span>
      <span class="dq-arcade-stat">${icon('sparkle')}<strong>${p.arcadeCoins}</strong><span>arcade coins</span></span>
      <span class="dq-arcade-stat">${icon('quests')}<strong>${totalBet}</strong><span>total bet</span></span>
    </div>
    <div class="dq-cabinet-bezel">
      <div class="dq-extra-reel" aria-hidden="true">
        <span class="dq-extra-chip ${free?'is-lit':''}">COIN UP · 20 LINES</span>
        <span class="dq-extra-chip ${last?.payout>0?'is-lit':''}">${last?.payout>0?`LAST WIN +${last.payout}`:'BET '+totalBet}</span>
        <span class="dq-extra-chip ${free?'is-lit':''}">${free?`${hr.freeSpins} FREE · 2×`:'3★ = 10 FREE'}</span>
      </div>
      <div class="dq-hr-board" role="grid" aria-label="Five reels, three rows" aria-rowcount="3" aria-colcount="5" aria-busy="${hrBusy}">
        <svg class="dq-hr-lines" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">${overlay}</svg>
        ${reels}
      </div>
    </div>
    ${free?`<div class="dq-hr-free">${icon('sparkle')} <b>${hr.freeSpins}</b> free spins · every line pays 2×</div>`:''}
    ${last?.freeSpinsAwarded?`<div class="dq-hr-toast">10 FREE SPINS!</div>`:''}
    <div class="dq-hr-controls">
      <div class="dq-hr-deck">
        <div class="dq-hr-pickers">
          <div class="dq-hr-row"><span class="eyebrow">BET PER LINE</span><div class="dq-hr-chips">${(hr.betOptions||[1,2,5,10]).map(value=>`<button class="dq-hr-chip ${bet===value?'is-active':''}" data-hr-bet="${value}" ${hrBusy||arcadeBusy||free?'disabled':''}>${value}</button>`).join('')}</div></div>
          <div class="dq-hr-row"><span class="eyebrow">LINES</span><div class="dq-hr-chips">${[1,5,10,20].map(value=>`<button class="dq-hr-chip ${lines===value?'is-active':''}" data-hr-lines="${value}" ${hrBusy||arcadeBusy||free?'disabled':''}>${value}</button>`).join('')}</div></div>
        </div>
        <button class="btn primary dq-hr-spin dq-orb-spin" data-hr-spin ${hrBusy||arcadeBusy||(!free&&p.arcadeCoins<totalBet)?'disabled':''}>${COIN_SVG}<span>${hrBusy?'SPINNING…':free?'FREE SPIN':'SPIN'}</span></button>
      </div>
      <p class="dq-arcade-result dq-slot-banner ${last?.payout>0?'is-win':''}" data-hr-result aria-live="polite">${esc(hrLastLabel)}</p>
      ${recent?`<div class="dq-hr-history" aria-label="Recent High Roller results">${recent}</div>`:''}
      <details class="dq-hr-paytable"><summary>Paytable &amp; rules</summary><p>Match 3+ from the left on any active line. WILD substitutes for every paying symbol. Three or more stars anywhere award 10 free spins, and free spins never charge the arcade wallet.</p></details>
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
  await new Promise(resolve=>setTimeout(resolve,arcadeTurbo?340:900));
  let result=null;
  try{
    result=await api('high-roller/spin',{betPerLine:bet,lines});
    hrPending=result.highRoller?.lastRound||null;
    // Swap one reel at a time so the other strips keep rolling instead of restarting.
    for(let i=0;i<5;i++){
      const col=hrPending?.reels?.[i]||[],reelEl=document.querySelector(`[data-hr-reel="${i}"]`);
      if(reelEl)reelEl.innerHTML=`<div class="dq-hr-strip is-settling">${col.map((sym,row)=>hrCell(sym,i,row)).join('')}</div>`;
      hrReveal=i+1;
      arcadeCue('stop');
      await new Promise(resolve=>setTimeout(resolve,arcadeTurbo?55:110));
    }
    ctx.model.highRoller=result.highRoller;
    const wallet=result.highRoller?.wallet;
    if(wallet&&ctx.model.player){ctx.model.player.studyCoins=wallet.studyCoins;ctx.model.player.arcadeCoins=wallet.arcadeCoins;ctx.model.player.coins=wallet.coins}
    hrBet=result.highRoller?.betPerLine??bet;hrLines=result.highRoller?.lines??lines;
    hrLastLabel=result.payout>0?`WIN ${result.payout} arcade coins · ${result.wins.length} line${result.wins.length===1?'':'s'}`:result.freeSpinsAwarded?'10 free spins!':result.free?'Free spin — no win this time.':'No win this time.';
    hrHistory=[{payout:result.payout||0,detail:result.freeSpinsAwarded?`+${result.freeSpinsAwarded} free spins`:`${result.wins.length} winning line${result.wins.length===1?'':'s'}`},...hrHistory].slice(0,4);
    try{await refresh()}catch{}
  }catch(e){notify(e.message);hrLastLabel='The machine jammed.'}
  finally{hrPreview=null;hrPending=null;hrReveal=5;hrBusy=false;hrSpinning=false;render()}
  if(result)requestAnimationFrame(()=>presentHighRoller(result));
}
function gambleState(){
  const reveal=arcadeGambleReveal;
  if(!reveal)return '';
  if(reveal.risk)return reveal.won?'is-gamble-win':'is-gamble-lose';
  return reveal.payout>0?'is-gamble-win':'is-gamble-lose';
}
function arcade(){
  const p=ctx.model.player;if(!p)return '<div class="notice">Create a player first.</div>';
  // Re-anchor the countdown only when a fresh bootstrap swaps the casino object; the parsed
  // snapshot is a new reference each fetch, while presentation re-renders reuse it. This keeps
  // sound/turbo toggles from resetting the clock and still catches a new interval that happens
  // to report the same nextSpinInSec as the expired one.
  if(ctx.model.casino!==spinWaitCasino){spinWaitCasino=ctx.model.casino;spinWaitSec=(ctx.model.casino?.nextSpinInSec)||0;spinWaitAt=Date.now();spinWaitNotified=false}
  const c=ctx.model.casino||{spins:0,spinsCap:50,shields:0,room:0,roomCap:60,riverName:'The valley',rivalName:'The valley',rivalHp:0,rivalMaxHp:1,rivalTier:0,rivalVault:0,raid:null,collection:{cycles:0,cleared:0,perTier:[]}};
  const raid=c.raid;
  const badges=(c.collection?.perTier||[]).map(t=>`<span class="dq-camp-badge ${t.cleared>=t.total?'is-cleared':''}" title="Tier ${t.tier}: ${t.cleared} of ${t.total} camps cleared">${icon('trophy')}<small>${t.cleared}/${t.total}</small></span>`).join('');
  const emptySpots='<div class="dq-dig-spots" aria-hidden="true">'+[0,1,2,3].map(()=>'<span class="dq-dig-spot is-empty">?</span>').join('')+'</div>';
  const digsDone=raid?(raid.holes||[]).filter(h=>h.dug).length:0;
  const dugSpots=raid?'<div class="dq-dig-spots">'+(raid.holes||[]).map((h,i)=>{
    const revealing=arcadeDigReveal?.hole===i,scouted=!h.dug&&i===raid.scoutedHole;
    const cls=[h.dug?'is-dug':'',revealing?'is-reveal':'',arcadeDigging===i?'is-digging':'',scouted?'is-safe':''].filter(Boolean).join(' ');
    const label=h.dug?(revealing&&!arcadeDigReveal.trap?'+'+arcadeDigReveal.loot:(h.loot==null?'Dug':'+'+h.loot)):scouted?'Safe':'?';
    return `<button class="dq-dig-spot ${cls}" data-dig="${i}" ${h.dug||raid.digs>=3||arcadeBusy||hrBusy?'disabled':''} aria-label="Dig spot ${i+1}${h.dug?' already dug':scouted?', Ellie says it is safe':''}">${label}</button>`;
  }).join('')+'</div>':'';
  const raidPips=raid?`<div class="dq-raid-pips" aria-hidden="true">${[0,1,2].map(n=>`<span class="${n<(raid.digs||0)?'is-used':'is-ready'}"></span>`).join('')}</div>`:'';
  const raidMeter=raid?`<div class="dq-raid-meter" role="progressbar" aria-label="Raid digs used" aria-valuemin="0" aria-valuemax="3" aria-valuenow="${Math.min(3,raid.digs||0)}"><span>${Math.min(3,raid.digs||0)} of 3 digs</span>${raidPips}<i style="--meter:${Math.min(100,(raid.digs||0)/3*100)}%"></i></div>`:'';
  const gamblePanel=raid&&raid.gambleAvailable?`<div class="dq-gamble ${gambleState()}"><span>Final loot: <b>${raid.bank}</b></span><button class="btn small" data-gamble="bank" ${arcadeBusy||hrBusy?'disabled':''}>Bank ${raid.bank}</button><button class="btn gold small" data-gamble="risk" ${arcadeBusy||hrBusy?'disabled':''}>Risk it for double</button></div>`:'';
  const raidHint=raid?(Number.isInteger(raid.scoutedHole)?`Ellie checked spot ${raid.scoutedHole+1}: no trap. Treasure is not guaranteed.`:'Three digs. One spot is trapped.'):'Spin a raid symbol to open the dig map.';
  const raidMarkup=raid?`<p class="muted small">${raidHint}</p>${raidMeter}${dugSpots}${gamblePanel}`:`<p class="muted small">${raidHint}</p>${emptySpots}`;
  const bossMarkup=(boss,c)=>boss?`<section class="dq-boss ${boss.slain?'is-slain':''}" aria-label="World Boss"><span class="eyebrow">WORLD BOSS${boss.slain?' · SLAIN':''}</span><p class="dq-boss-name"><strong>${esc(boss.name)}</strong><span>${boss.hp}/${boss.maxHp} HP · ${boss.bounty}-coin bounty</span></p>${boss.slain?'<p class="muted small">Defeated this week — the Game Master can fund a new one.</p>':`<button class="btn small gold" data-boss-strike ${c.spins<1||c.raid||arcadeBusy||hrBusy?'disabled':''}>Strike · 1 spin</button>`}</section>`:'';
  const world=`<div class="dq-arcade-world" aria-hidden="true"><div class="dq-arcade-sky"></div><div class="dq-arcade-far"></div><div class="dq-arcade-near"></div><div class="dq-arcade-fog"></div>${Array.from({length:10},(_,i)=>`<span class="dq-firefly" style="--i:${i}"></span>`).join('')}</div>`;
  const crt='<div class="dq-crt" aria-hidden="true"></div>';
  const tabs=`<div class="dq-arcade-tabs" role="tablist" aria-label="Arcade mode"><button class="${arcadeMode==='slots'?'is-active':''}" data-arcade-mode="slots" role="tab" aria-selected="${arcadeMode==='slots'}" ${arcadeBusy||hrBusy?'disabled':''}>${icon('sparkle')} Ellie's Slots</button><button class="${arcadeMode==='high-roller'?'is-active':''}" data-arcade-mode="high-roller" role="tab" aria-selected="${arcadeMode==='high-roller'}" ${arcadeBusy||hrBusy?'disabled':''}>${icon('star')} High Roller</button></div>`;
  const feverMode=arcadeMode==='high-roller'?(ctx.model.highRoller?.freeSpins>0||ctx.model.highRoller?.lastRound?.payout>0):(arcadeLastWin||Boolean(raid));
  const rootState=[arcadeSound?'sound-on':'sound-off',arcadeTurbo?'is-turbo':'',arcadeSpinning?'is-spinning':'',arcadeDigging>=0?'is-digging':'',arcadeDigReveal?.trap?'is-hit':'',feverMode?'is-fever':'',gambleState()].filter(Boolean).join(' ');
  if(arcadeMode==='high-roller')return `<div class="dq-arcade ${rootState}" data-arcade>${world}${tabs}<div class="dq-arcade-tools dq-hr-tools"><button class="btn small" data-arcade-turbo aria-pressed="${arcadeTurbo}">${arcadeTurbo?'Turbo on':'Turbo off'}</button><button class="btn small" data-arcade-sound aria-pressed="${arcadeSound}">${arcadeSound?'Sound on':'Sound off'}</button></div>${highRollerMarkup(p)}</div>`;
  const history=arcadeHistory.length?`<div class="dq-history" aria-label="Recent slot turns"><span class="dq-history-title">RECENT TURNS</span>${arcadeHistory.map(h=>`<span class="dq-history-chip ${h.jackpot||h.coins>0?'is-win':''}" title="${esc(h.label)}">${h.reels.map(r=>{const s=ARCADE_SYMBOLS[r];return s?icon(s.icon):icon('star')}).join('')}<small>${h.coins?`+${h.coins}`:h.jackpot?'JACKPOT':'MISS'}</small></span>`).join('')}</div>`:'';
  const meterPct=Math.max(0,Math.min(100,(c.roomCap?c.room/c.roomCap*100:0)));
  const slotsStage=pigupStageMarkup({
    title:"ELLIE'S SLOTS",
    badge:raid?`BONUS RAID · ${digsDone}/3 DIGS`:'HIT THE BONUS 3×3',
    grand:{value:`${c.room}/${c.roomCap}`,label:'Weekly Vault'},
    major:{value:`${c.rivalHp}/${c.rivalMaxHp}`,label:`Tier ${c.rivalTier+1} Camp`},
    minor:{value:p.arcadeCoins,label:'Arcade Coins'},
    mini:{value:c.spins,label:`${c.shields} Shield${c.shields===1?'':'s'}`},
    elliePose:arcadeLastWin||raid?'celebrate':'welcome'
  });
  return `<div class="dq-arcade ${rootState}" data-arcade>${world}${tabs}
    <div class="dq-arcade-hud" role="group" aria-label="Arcade status">
      <div class="dq-arcade-stat">${icon('quests')}<strong>${c.spins}</strong><span data-spin-wait>spins${c.nextSpinInSec?` · next in ${Math.floor(c.nextSpinInSec/60)}:${String(c.nextSpinInSec%60).padStart(2,'0')}`:''}</span></div>
      <div class="dq-arcade-stat">${icon('shield')}<strong>${c.shields}</strong><span>shields</span></div>
      <div class="dq-arcade-stat">${icon('coin')}<strong>${c.room}</strong><span title="Resets Monday at midnight New York time">of ${c.roomCap} weekly allowance</span></div>
      <div class="dq-arcade-stat dq-arcade-rival">${icon('hammer')}<strong>${esc(c.rivalName)}</strong><span>${c.rivalHp}/${c.rivalMaxHp} HP · tier ${c.rivalTier+1} · vault ${c.rivalVault}</span></div>
      <div class="dq-arcade-tools"><button class="btn small" data-buy="spins" ${p.arcadeCoins<20||arcadeBusy||hrBusy?'disabled':''}>+5 spins · 20 arcade</button><button class="btn small" data-buy="shield" ${p.arcadeCoins<30||arcadeBusy||hrBusy?'disabled':''}>+1 shield · 30 arcade</button><button class="btn small" data-arcade-turbo aria-pressed="${arcadeTurbo}">${arcadeTurbo?'Turbo on':'Turbo off'}</button><button class="btn small" data-arcade-sound aria-pressed="${arcadeSound}">${arcadeSound?'Sound on':'Sound off'}</button></div>
    </div>
    <div class="dq-arcade-floor">
      <section class="dq-machine ${arcadeLastWin?'is-win':''}" aria-label="Ellie's slot machine">
        ${slotsStage}
        <div class="dq-machine-marquee">${icon('sparkle')} ELLIE'S SLOTS ${icon('sparkle')}</div>
        <div class="dq-machine-meter" role="progressbar" aria-label="Weekly jackpot allowance remaining" aria-valuemin="0" aria-valuemax="${c.roomCap}" aria-valuenow="${c.room}"><span>JACKPOT METER</span><strong>${c.room}/${c.roomCap}</strong><i style="--meter:${meterPct}%"></i></div>
        <p class="muted small">Tay, your next trophy is at <strong>${esc(c.rivalName)}</strong>. Land hammers to clear its ${c.rivalHp} remaining HP. Finish a new practice module for 5 spins; an eligible review earns 2.</p>
        <div class="dq-cabinet-bezel">
          <div class="dq-extra-reel" aria-hidden="true">
            <span class="dq-extra-chip ${arcadeLastWin?'is-lit':''}">COIN UP · ${c.room}/${c.roomCap}</span>
            <span class="dq-extra-chip ${raid?'is-lit':''}">${raid?`RAID · ${digsDone}/3 DIGS`:`VAULT +${c.rivalVault}`}</span>
            <span class="dq-extra-chip ${c.shields>0?'is-lit':''}">${c.shields} SHIELD${c.shields===1?'':'S'}</span>
          </div>
          <div class="dq-machine-body">
            <div class="dq-reels" data-reels role="group" aria-label="Three reels — swipe up to spin">${[0,1,2].map(reelMarkup).join('')}</div>
            <div class="dq-lever" data-lever role="button" tabindex="0" aria-label="Pull the lever to spin"><span></span></div>
          </div>
        </div>
        <div class="dq-machine-controls">
          <button class="btn primary dq-spin dq-orb-spin" data-spin ${c.spins<1||raid||arcadeBusy||hrBusy?'disabled':''}>${COIN_SVG}<span>${raid?'Finish raid':arcadeBusy?'GOOD LUCK…':'Spin · 1 spin'}</span></button>
          <p class="dq-arcade-result dq-slot-banner ${arcadeLastWin?'is-win':''}" data-arcade-result aria-live="polite">${esc(arcadeLastLabel)}</p>
        </div>
        ${history}
        <details class="dq-paytable"><summary>How the machine pays</summary><ul><li><b>3 alike</b> — jackpot payout and bonus effects.</li><li><b>Pouches &amp; coin stacks</b> — arcade coins from the weekly allowance.</li><li><b>Hammers</b> — damage the rival camp; three hits level it.</li><li><b>Raid flags</b> — open a four-spot treasure dig.</li><li><b>Shields</b> — block a rival counter-raid.</li><li><b>Energy</b> — extra spins.</li></ul></details>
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
      ${bossMarkup(c.boss,c)}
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
    if(b.dataset.bossStrike!==undefined){arcadeBossStrike();return true}
    if(b.dataset.buy){arcadeBuy(b.dataset.buy);return true}
    if(b.dataset.arcadeTurbo!==undefined){arcadeTurbo=!arcadeTurbo;try{localStorage.setItem('dq_arcade_turbo',arcadeTurbo?'on':'off')}catch{};render();return true}
    if(b.dataset.arcadeSound!==undefined){arcadeSound=!arcadeSound;try{localStorage.setItem('dq_arcade_sound',arcadeSound?'on':'off')}catch{};render();return true}
    return false;
  }
  function bind(root){
    root.addEventListener('keydown',e=>{if(e.target.closest('[data-lever]')&&['Enter',' '].includes(e.key)){e.preventDefault();arcadeSpin()}});
    root.addEventListener('pointerdown',e=>{const lever=e.target.closest('[data-lever]'),reels=e.target.closest('[data-reels]');if(!lever&&!reels)return;arcadeDrag={startY:e.clientY,type:lever?'lever':'reels',moved:0};if(lever){lever.classList.add('is-pulled');lever.setPointerCapture?.(e.pointerId)}});
    root.addEventListener('pointermove',e=>{if(!arcadeDrag)return;arcadeDrag.moved=e.clientY-arcadeDrag.startY;if(arcadeDrag.type==='lever'){const lever=document.querySelector('[data-lever]');if(lever)lever.style.setProperty('--pull',`${Math.max(0,Math.min(56,arcadeDrag.moved))}px`)}});
    for(const name of ['pointerup','pointercancel'])root.addEventListener(name,()=>{if(!arcadeDrag)return;const d=arcadeDrag;arcadeDrag=null;const lever=document.querySelector('[data-lever]');if(lever){lever.classList.remove('is-pulled');lever.style.removeProperty('--pull')}const pulled=d.type==='lever'?d.moved>24:d.moved<-28;if(pulled)arcadeSpin()});
    document.addEventListener('visibilitychange',()=>{document.querySelectorAll('[data-arcade]').forEach(el=>el.toggleAttribute('data-paused',document.hidden));if(document.hidden&&arcadeAudio?.suspend)arcadeAudio.suspend().catch(()=>{});else if(!document.hidden&&arcadeAudio?.resume)arcadeAudio.resume().catch(()=>{})});
    // The refill countdown is server-owned but ticks locally between renders, like the native
    // clients; when it reaches zero we re-sync once so a due spin unlocks without a reload.
    setInterval(()=>{
      const el=document.querySelector('[data-arcade] [data-spin-wait]');if(!el)return;
      const left=Math.max(0,spinWaitSec-Math.floor((Date.now()-spinWaitAt)/1000));
      el.textContent=left?`spins · next in ${Math.floor(left/60)}:${String(left%60).padStart(2,'0')}`:'spins';
      if(left===0&&spinWaitSec>0&&!spinWaitNotified&&!arcadeBusy&&!hrBusy&&Date.now()>=spinWaitNotBefore){spinWaitNotified=true;Promise.resolve(refresh()).catch(()=>{spinWaitNotified=false;spinWaitNotBefore=Date.now()+30000})}
    },1000);
  }
  return {render:arcade,handleClick,bind};
}
