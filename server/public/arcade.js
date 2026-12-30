// Ellie's Slots: one 5x3, 20-line machine owns the arcade. Study grants tickets
// (one free spin each, paid from a weekly allowance), arcade coins buy real spins
// (uncapped, at the chosen bet). The server owns every outcome; this module only
// renders and animates. app.js passes its shared context once.
// The casino block is a cached bootstrap answer. When its week is not the server's current week
// (model.today), Monday may already have refilled the vault, so the client guard stands down and
// lets the server decide instead of keeping the ticket button disabled on a stale answer.
function arcadeWeekOf(day){const d=new Date(day+'T12:00:00Z');const off=(d.getUTCDay()+6)%7;d.setUTCDate(d.getUTCDate()-off);return d.toISOString().slice(0,10)}
function vaultEmptyFor(casino,today){return !!casino&&(casino.room??0)<=0&&(!casino.week||!today||casino.week===arcadeWeekOf(today))}
export function createArcade(ctx){
  const {api,action,render,refresh,notify,popup,esc,icon,has,celebrate}=ctx;
  let arcadeBusy=false,hrLastLabel='Match 3+ from the left on any of 20 lines.',arcadeSound=loadArcadeSound(),arcadeTurbo=loadArcadeTurbo();
  // Each spin takes a token; the delayed jackpot beat only fires for the latest spin while the
  // arcade is still on screen and no other dialog is open.
  let spinBeatToken=0;
  let hrPreview=null,hrPending=null,hrReveal=5,hrSpinning=false,hrHistory=[],hrBet=null,hrLines=null;
  // Ambient loops pause via the [data-paused] hook (visibilitychange below).
  function loadArcadeSound(){try{return localStorage.getItem('dq_arcade_sound')!=='off'}catch{return true}}
  function loadArcadeTurbo(){try{return localStorage.getItem('dq_arcade_turbo')==='on'}catch{return false}}
  function sleep(ms){return new Promise(r=>setTimeout(r,ms))}
  function reducedMotion(){return matchMedia('(prefers-reduced-motion: reduce)').matches}
  function arcadeCue(kind){
    if(navigator.vibrate)navigator.vibrate(kind==='jackpot'?[18,30,18,30,60]:kind==='stop'?10:16);
    if(!arcadeSound)return;
    try{
      arcadeAudio=arcadeAudio||new (window.AudioContext||window.webkitAudioContext)();
      const a=arcadeAudio,t=a.currentTime;
      const playTone=(freq,start,dur,type='triangle',vol=.04)=>{const osc=a.createOscillator(),gain=a.createGain();osc.type=type;osc.frequency.value=freq;osc.connect(gain).connect(a.destination);gain.gain.setValueAtTime(vol,start);gain.gain.exponentialRampToValueAtTime(.0001,start+dur);osc.start(start);osc.stop(start+dur+.01)};
      if(kind==='anticipate'){playTone(440,t,.09);playTone(554,t+.09,.09);playTone(659,t+.18,.12);return}
      if(kind==='jackpot'){[523,659,784,1046].forEach((f,i)=>playTone(f,t+i*.07,.16,'triangle',.045));return}
      const base={lever:180,stop:420,payout:660,hit:130,blocked:520,stop_alt:520}[kind]||300;
      playTone(base,t,.13,kind==='hit'?'sawtooth':'square',.035);
    }catch{}
  }
  let arcadeAudio=null;
  function adoptCasino(receipt){
    if(!receipt?.casino)return;
    ctx.model.casino=receipt.casino;
    const wallet=receipt.casino.wallet;
    if(wallet&&ctx.model.player){ctx.model.player.studyCoins=wallet.studyCoins;ctx.model.player.arcadeCoins=wallet.arcadeCoins;ctx.model.player.coins=wallet.coins}
  }
  // The House Gift and Coin Cache settle through POST /api/casino/visit. app.js calls
  // maybeVisit once per arcade-screen entry; the server payload decides whether there is
  // anything to collect, so a same-day revisit costs one cheap read and no reward.
  // Mutations wait for an in-flight visit so a slow visit response can never overwrite a
  // newer spin or claim (and the visit can spend its coins before the next balance check).
  let visitPromise=null;
  function visitArcade(){
    if(visitPromise)return visitPromise;
    if(arcadeBusy)return null;
    visitPromise=(async()=>{
      try{
        const r=await api('casino/visit',{});
        adoptCasino(r);
        if(r.coins>0){
          const parts=[r.gift>0?`House gift +${r.gift}`:null,r.cacheCoins>0?`coin cache +${r.cacheCoins}`:null].filter(Boolean).join(' · ');
          notify(parts+' arcade coins');
        }
        if(document.querySelector('[data-arcade]'))render();
      }catch(e){/* the gift is a bonus — a failed claim must never block the machine */}
    })().finally(()=>{visitPromise=null});
    return visitPromise;
  }
  async function maybeVisit(){
    const c=ctx.model.casino;
    if(!c||visitPromise||arcadeBusy)return;
    if(c.gift?.available||(c.cache?.coins??0)>0)await visitArcade();
  }
  async function claimOffer(kind){
    if(arcadeBusy)return;
    if(visitPromise)await visitPromise;
    if(arcadeBusy)return;
    arcadeBusy=true;
    try{
      const r=await api('casino/offer/claim',{kind});
      adoptCasino(r);
      const coins=r.reward?.coins?`+${r.reward.coins} arcade coins`:'';
      const tickets=r.reward?.tickets?`+${r.reward.tickets} tickets`:'';
      notify(`Study offer complete — ${[coins,tickets].filter(Boolean).join(' · ')||'reward claimed'}${levelNote(r)}`);
      try{await refresh()}catch(e){notify(e.message)}
    }catch(e){notify(e.message)}
    finally{arcadeBusy=false;if(document.querySelector('[data-arcade]'))render()}
  }
  // World machines (M3): the selected machine's glyph map drives symbol art; machines
  // without glyphs keep the classic SVG set. The picker posts to casino/machine.
  function machineOf(c){return (c?.machines||[]).find(m=>m.id===(c?.machine||'ellies-slots'))||(c?.machines||[])[0]||null}
  function machineGlyphs(c){return machineOf(c)?.glyphs||null}
  function machineSymbols(c){const g=machineGlyphs(c);if(g)return Object.keys(g);return ['diamond','seven','bell','cherry','lemon','orange','a','k','q','j','ten','wild','star']}
  function topPays(c,count){
    const pt=c?.paytable||{},g=machineGlyphs(c),classic={diamond:'Diamond',seven:'Seven',bell:'Bell',cherry:'Cherry',lemon:'Lemon',orange:'Orange',a:'Ace',k:'King',q:'Queen',j:'Jack',ten:'Ten'};
    return Object.entries(pt).map(([s,r])=>[s,r?.['5']||0]).filter(([,v])=>v>0).sort((a,b)=>b[1]-a[1]).slice(0,count)
      .map(([s,v])=>({value:v+'×',label:'5 × '+(g?.[s]||classic[s]||s)}));
  }
  function levelNote(r){return r?.levelUp?` · LV ${r.levelUp.level} (+${r.levelUp.gift})`:''}
  // Celebration spec (docs/CELEBRATION.md): T3 jackpot, T2 big win (4-kind or
  // ≥25× the coin bet), T1 any payout/scatter, T0 nothing. Precedence on one
  // receipt: jackpot → level-up → chest/scholar → spin tier.
  // A ticket receipt carries totalBet 0; its effective bet is the 20-line ticket
  // spin (1 × 20), so the 25× threshold stays a real big win rather than 25 coins.
  function effectiveBet(r,totalBet){
    const bet=Number(r?.totalBet)>0?Number(r.totalBet):(Number(r?.betPerLine)||1)*(Number(r?.lines)||20);
    return bet>0?bet:(Number(totalBet)>0?Number(totalBet):1);
  }
  function winTier(r,totalBet){
    if(!r)return 'T0';
    if((r.jackpotPaid??0)>0||(r.wins||[]).some(w=>w.count>=5))return 'T3';
    if((r.wins||[]).some(w=>w.count>=4)||(r.payout??0)>=25*effectiveBet(r,totalBet))return 'T2';
    if((r.payout??0)>0||(r.ticketsWon??0)>0)return 'T1';
    return 'T0';
  }
  // Honest anticipation (docs/CELEBRATION.md): the last reel mattered when reels
  // 0–3 of an active payline already agree on one paying symbol — wilds count as
  // either — so reel 4 decides whether the line completes. The outcome is fixed
  // server-side; this only slows the reveal. Scatter/jackpot receipts always
  // qualify: their drama lives on the last reel too.
  function lastReelMattered(r){
    if(!r)return false;
    if((r.jackpotPaid??0)>0||(r.scatters??0)>=3)return true;
    const m=machineOf(ctx.model.casino),reels=r.reels,paylines=m?.paylines,wild=m?.wild||'wild',scatter=m?.scatter||'star';
    if(!Array.isArray(paylines)||!Array.isArray(reels)||reels.length<4)return false;
    const active=Math.min(r.lines||m?.maxLines||20,paylines.length);
    for(let i=0;i<active;i++){
      const pattern=paylines[i];if(!Array.isArray(pattern))continue;
      let base=null,agree=true,seenWild=false;
      for(let reel=0;reel<4;reel++){
        const sym=reels[reel]?.[pattern[reel]];
        if(sym===wild){seenWild=true;continue}
        if(sym===scatter){agree=false;break}
        if(sym==null){agree=false;break}
        if(base===null)base=sym;
        else if(sym!==base){agree=false;break}
      }
      if(agree&&(base!==null||seenWild))return true;
    }
    return false;
  }
  function countUp(el,to,dur=750,from=0){
    if(!el)return;
    const reduce=reducedMotion();
    if(reduce){el.textContent=String(to);return}
    const start=performance.now();
    const tick=now=>{
      const t=Math.min(1,(now-start)/dur),e=1-Math.pow(1-t,3);
      el.textContent=String(Math.round(from+(to-from)*e));
      if(t<1)requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }
  // Coins arc from the board toward the wallet stat. The arc lives inside the
  // board (board-local origin) so a responsive or conditional layout moves both
  // ends together; T2+ fires a second wave and the particle budget scales per tier.
  function coinArc(amount,tier){
    const stage=document.querySelector('[data-arcade]');if(!stage)return;
    const board=document.querySelector('[data-hr-board]');
    const wallet=stage.querySelector('[data-wallet-coins]');
    if(!board||!wallet)return;
    const b=board.getBoundingClientRect(),w=wallet.getBoundingClientRect();
    const dx=w.left+w.width/2-(b.left+b.width/2),dy=w.top+w.height/2-(b.top+b.height/2);
    const count=tier==='T3'?48:tier==='T2'?24:10;
    const waves=tier==='T3'||tier==='T2'?2:1,perWave=Math.ceil(count/waves);
    const arc=document.createElement('div');arc.className='dq-coin-arc';arc.setAttribute('aria-hidden','true');
    let made=0;
    for(let wave=0;wave<waves;wave++){
      for(let i=0;i<perWave&&made<count;i++,made++){
        const c=document.createElement('span');
        c.style.setProperty('--dx',`${dx+(i%3-1)*14}px`);
        c.style.setProperty('--dy',`${dy-(i%4)*10}px`);
        c.style.setProperty('--i',made);
        c.style.setProperty('--delay',`${wave*220+i*28}ms`);
        arc.append(c);
      }
    }
    const label=document.createElement('strong');label.textContent='+'+amount;arc.append(label);
    board.append(arc);setTimeout(()=>arc.remove(),1900);
  }
  // T3 presentation rides the shared celebration modal (full-stage overlay,
  // scene wash, Ellie celebrate pose); the count-up animates the payout figure
  // inside it. T2/T1 get the coin arc + cabinet glow + tier stinger.
  function presentTier(r,totalBet,tier){
    if(tier==='T0')return;
    if(!reducedMotion()){
      const total=(r.payout||0)+(r.jackpotPaid||0);
      if(total>0)coinArc(total,tier);
      else if((r.ticketsWon||0)>0)cellPop(`+${r.ticketsWon} TICKETS`,'plum');
      // Win meter: the wallet stat counts from the pre-spin balance to the
      // server's new one — the number shown is always the receipt's.
      const walletEl=document.querySelector('[data-wallet-coins]');
      if(walletEl&&total>0)countUp(walletEl,Number(walletEl.textContent.replace(/[^0-9]/g,''))||0,800,hrCoinFrom??0);
    }
    const stage=document.querySelector('[data-arcade]');
    if(stage){stage.classList.add(`is-tier-${tier.toLowerCase()}`);setTimeout(()=>stage.classList.remove(`is-tier-${tier.toLowerCase()}`),1500)}
    arcadeCue(tier==='T3'?'jackpot':tier==='T2'?'hit':r.payout>0?'payout':'stop');
    if(tier==='T3'&&!reducedMotion()&&navigator.vibrate)navigator.vibrate([40,60,40,60,120,60,180]);
  }
  // Animate the first payout pop inside the celebration modal from 0 to the
  // server's exact total — the modal's aria-label already announces it.
  function meterInModal(total){
    if(reducedMotion())return;
    const pop=document.querySelector('#overlay .dq-payout-pop[data-beat="0"]');
    if(!pop)return;
    const m=pop.textContent.match(/\+?(\d+)/);if(!m)return;
    pop.innerHTML=`+<span data-count>0</span> arcade coins`;
    countUp(pop.querySelector('[data-count]'),Number(m[1]),950);
  }
  async function selectMachine(id){
    if(arcadeBusy)return;
    if(visitPromise)await visitPromise;
    if(arcadeBusy)return;
    arcadeBusy=true;
    try{
      const r=await api('casino/machine',{machine:id});
      adoptCasino(r);
      const name=r.casino?.machines?.find(m=>m.id===id)?.name||id;
      notify(`Now playing ${name}`);
    }catch(e){notify(e.message)}
    finally{arcadeBusy=false;render()}
  }
  function prizeLabel(prize){
    if(!prize)return '';
    if(prize.kind==='coins')return `+${prize.coins} arcade coins`;
    if(prize.kind==='tickets')return `+${prize.spins} ticket${prize.spins===1?'':'s'}`;
    if(prize.kind==='respins')return `+${prize.count} free respin${prize.count===1?'':'s'}`;
    if(prize.kind==='scholar')return `Scholar's question · base +${prize.coins} coins`;
    return String(prize.kind);
  }
  async function pickBonus(choice){
    if(arcadeBusy)return;
    if(visitPromise)await visitPromise;
    if(arcadeBusy)return;
    arcadeBusy=true;
    try{
      const r=await api('casino/bonus/pick',{choice});
      adoptCasino(r);
      if(r.scholar)notify(`Scholar's question — ${r.scholar.module||r.scholar.course||'review set'}${levelNote(r)}`);
      else notify(`Chest prize — ${prizeLabel(r.prize)}${levelNote(r)}`);
      try{await refresh()}catch(e){notify(e.message)}
    }catch(e){notify(e.message)}
    finally{arcadeBusy=false;render()}
  }
  async function answerScholar(choice){
    if(arcadeBusy)return;
    if(visitPromise)await visitPromise;
    if(arcadeBusy)return;
    arcadeBusy=true;
    try{
      const r=await api('casino/bonus/answer',{choice});
      adoptCasino(r);
      const msg=r.voided?'That review set changed — the question is void'
        :r.capped?`Daily review limit reached — the chest pays its base +${r.paid} coins`
        :r.correct?`Correct! +${r.paid} arcade coins`:`Not quite — the chest still pays +${r.paid} coins`;
      notify(msg+levelNote(r));
      try{await refresh()}catch(e){notify(e.message)}
    }catch(e){notify(e.message)}
    finally{arcadeBusy=false;render()}
  }
  function cellPop(text,tone='gold'){
    const board=document.querySelector('[data-hr-board]');if(!board)return;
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
  // A 4-of-a-kind or better earns the jackpot beat: the same celebration treatment as the
  // daily session complete, with the spin's own payout and the matched symbol.
  function celebrateSpin(r,totalBet){
    const big=(r.wins||[]).filter(w=>w.count>=4);
    if(big.length){
      const best=big.reduce((a,b)=>(b.count>a.count||(b.count===a.count&&b.payout>a.payout)?b:a));
      const glyphs=machineGlyphs(ctx.model.casino);
      const label=glyphs?.[best.symbol]||{diamond:'diamond',seven:'seven',bell:'bell',cherry:'cherry',lemon:'lemon',orange:'orange',a:'ace',k:'king',q:'queen',j:'jack',ten:'ten'}[best.symbol]||best.symbol;
      celebrate(best.count>=5?'JACKPOT!':'Four of a kind!',[`+${r.payout} arcade coins`,`${best.count}× ${label}`],'star',best.count>=5?'jackpot':'celebrate');
      return;
    }
    // Payout-only T2: a 3-kind or small win that still clears 25× the bet earns
    // the beat modal with the exact payout (docs/CELEBRATION.md).
    if(winTier(r,totalBet)==='T2'){
      const bet=effectiveBet(r,totalBet);
      celebrate('BIG WIN!',[`+${r.payout} arcade coins`,`${Math.floor((r.payout||0)/bet)}× the ${bet}-coin bet`],'star');
    }
  }
  function presentSpin(r,totalBet){
    const stage=document.querySelector('[data-arcade]');if(!stage)return;
    const tier=winTier(r,totalBet);
    if(tier!=='T0'&&!reducedMotion()){
      if((r.payout||0)+(r.jackpotPaid||0)>0)cellPop(r.jackpotPaid?`JACKPOT ${r.jackpotPaid}`:`WIN ${r.payout}`,'gold');
    }
    presentTier(r,totalBet,tier);
  }
  let hrCoinFrom=null;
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
  const COIN_PILE_SVG='<svg class="dq-pigup-coins" viewBox="0 0 220 52" fill="none" aria-hidden="true"><defs><linearGradient id="dqCoinGold" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="#fff099"/><stop offset="45%" stop-color="#ffd23f"/><stop offset="100%" stop-color="#b87309"/></linearGradient></defs><ellipse cx="110" cy="44" rx="104" ry="8" fill="#00000055"/><g stroke="#7a4604" stroke-width="1.5"><ellipse cx="36" cy="39" rx="16" ry="6" fill="url(#dqCoinGold)"/><ellipse cx="56" cy="35" rx="17" ry="6.5" fill="url(#dqCoinGold)"/><ellipse cx="164" cy="35" rx="17" ry="6.5" fill="url(#dqCoinGold)"/><ellipse cx="184" cy="39" rx="16" ry="6" fill="url(#dqCoinGold)"/><ellipse cx="78" cy="30" rx="19" ry="7" fill="url(#dqCoinGold)"/><ellipse cx="142" cy="30" rx="19" ry="7" fill="url(#dqCoinGold)"/></g></svg>';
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
  function hrSymbol(name){
    if(!name)return '<span class="dq-hr-blank" aria-hidden="true"></span>';
    const g=machineGlyphs(ctx.model.casino);
    if(g&&g[name])return `<span class="dq-hr-symbol dq-hr-glyph" data-symbol="${esc(name)}">${esc(g[name])}</span>`;
    return `<span class="dq-hr-symbol" data-symbol="${esc(name)}">${HR_ART[name]||'?'}</span>`;
  }
  function hrCell(sym,reel,row,win=false,hidden=false){return `<div class="dq-hr-cell ${win?'is-win':''}" role="gridcell" aria-label="${esc(sym||'blank')}" data-hr-cell="${reel}-${row}"${hidden?' aria-hidden="true"':''}>${hrSymbol(sym)}</div>`}
function highRollerMarkup(p){
  const c=ctx.model.casino||{spins:0,room:4000,roomCap:4000,weekCoins:0,paytable:{},betOptions:[1,2,5,10],betPerLine:1,lines:20,maxLines:20,lastRound:null,boss:null,wallet:{arcadeCoins:p.arcadeCoins||0}};
  const bet=hrBet??c.betPerLine??1, lines=hrLines??c.lines??20;
  const totalBet=bet*lines, tickets=c.spins??0, respins=c.freeRespins??0;
  const machine=machineOf(c),glyphs=machine?.glyphs||null;
  // A persisted round from another machine (or an untagged legacy round on a
  // non-classic machine) keeps its own symbols; don't render it under this one.
  const activeId=c.machine||'ellies-slots';
  const lastMachine=c.lastRound?.machine||'ellies-slots';
  const last=c.lastRound&&lastMachine===activeId?c.lastRound:null;
  // The idle board is an attract layout, never a winning one: each reel shows three different
  // paying symbols and no reel repeats the first reel's symbols, so no payline reads as a near-miss.
  const paying=machineSymbols(c).filter(s=>s!=='wild'&&s!=='star');
  const fallback=[0,1,2,3,4].map(r=>[paying[(r*3)%paying.length],paying[(r*3+5)%paying.length],paying[(r*3+9)%paying.length]]);
  const vaultEmpty=vaultEmptyFor(c,ctx.model.today);
  const winCells=hrSpinning?new Set():(new Set((last?.wins||[]).flatMap(win=>win.cells.map(([reel,row])=>`${reel}-${row}`))));
  const settledReel=reel=>!hrSpinning||(hrPending&&reel<hrReveal);
  const reels=[0,1,2,3,4].map(reel=>{
    const settled=settledReel(reel);
    const col=settled?((hrPending?.reels||last?.reels||fallback)[reel]||fallback[reel]):((hrPreview&&hrPreview[reel])||fallback[reel]);
    const strip=settled?col:[...col,...col];
    return `<div class="dq-hr-reel" data-hr-reel="${reel}" style="--reel:${reel}"><div class="dq-hr-strip ${settled?'is-settled':'is-rolling'}"${settled?'':' aria-hidden="true"'}>${strip.map((sym,row)=>hrCell(sym,reel,row,row<3&&winCells.has(`${reel}-${row}`),row>=3)).join('')}</div></div>`;
  }).join('');
  const overlay=hrSpinning?'':(last?.wins||[]).map(win=>`<polyline points="${win.cells.map(([reel,row])=>`${(reel+.5)*20},${(row+.5)*33.333}`).join(' ')}"/>`).join('');
  const recent=hrHistory.slice(0,4).map(h=>`<span class="dq-hr-history-chip ${(h.payout>0||h.tickets>0)?'is-win':''}"><b>${h.payout>0?'WIN '+h.payout:h.tickets>0?'+'+h.tickets+' TKT':'NO WIN'}</b><small>${esc(h.detail)}</small></span>`).join('');
  const pays=topPays(c,3);
  const stage=pigupStageMarkup({
    title:(machine?.name||"ELLIE'S SLOTS").toUpperCase(),
    badge:tickets>0?`${tickets} TICKET${tickets===1?'':'S'} READY`:respins>0?`${respins} FREE RESPIN${respins===1?'':'S'} READY`:'EARN TICKETS BY STUDYING',
    grand:pays[0]||{value:'1000×',label:'5 × Top symbol'},
    major:pays[1]||{value:'500×',label:'5 × Second'},
    minor:pays[2]||{value:'250×',label:'5 × Third'},
    mini:{value:'10',label:`3+ ${glyphs?.star||'★'} · Tickets`},
    elliePose:last?.payout>0?'celebrate':'welcome'
  });
  const coinUnpayable=(p.arcadeCoins??0)<totalBet&&respins<1;
  const coinSpinDisabled=arcadeBusy||coinUnpayable;
  return `<div class="dq-hr ${hrSpinning?'is-spinning':''}" aria-label="${esc(machine?.name||"Ellie's Slots")}">
    ${stage}
    <div class="dq-arcade-hud" role="group" aria-label="Arcade status">
      <div class="dq-arcade-stat">${icon('star')}<strong>${tickets}</strong><span>ticket${tickets===1?'':'s'} · earn more by studying</span></div>
      <div class="dq-arcade-stat">${icon('sparkle')}<strong data-wallet-coins>${p.arcadeCoins}</strong><span>arcade coins</span></div>
      <div class="dq-arcade-stat">${icon('quests')}<strong>${c.room}/${c.roomCap}</strong><span title="Resets Monday 00:00 New York time">weekly allowance</span></div>
      <div class="dq-arcade-stat dq-jackpot-stat">${icon('trophy')}<strong>${c.jackpot?.pool??0}</strong><span title="Unspent allowance rolls in each week — any 5-of-a-kind wins it all">vault jackpot</span></div>
      <div class="dq-arcade-stat dq-level-stat">${icon('star')}<strong>LV ${c.level?.level??1}</strong><span title="Arcade XP from spins, chests, jackpots and study offers">${c.level?.intoLevel??0}/${c.level?.xpForLevel??200} XP</span></div>
    </div>
    <div class="dq-cabinet-bezel">
      <div class="dq-hr-board" role="grid" aria-label="Five reels, three rows" aria-rowcount="3" aria-colcount="5" aria-busy="${arcadeBusy}" data-hr-board>
        <svg class="dq-hr-lines" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">${overlay}</svg>
        ${reels}
      </div>
    </div>
    ${last?.ticketsWon?`<div class="dq-hr-toast">+${last.ticketsWon} TICKETS!</div>`:''}
    <div class="dq-hr-controls">
      <div class="dq-hr-deck">
        <div class="dq-hr-pickers">
          <div class="dq-hr-row"><span class="eyebrow">BET PER LINE</span><div class="dq-hr-chips">${(c.betOptions||[1,2,5,10]).map(value=>`<button class="dq-hr-chip ${bet===value?'is-active':''}" data-hr-bet="${value}" ${arcadeBusy?'disabled':''}>${value}</button>`).join('')}</div></div>
          <div class="dq-hr-row"><span class="eyebrow">LINES</span><div class="dq-hr-chips">${[1,5,10,20].map(value=>`<button class="dq-hr-chip ${lines===value?'is-active':''}" data-hr-lines="${value}" ${arcadeBusy?'disabled':''}>${value}</button>`).join('')}</div></div>
          <p class="muted small dq-hr-picker-note">Coin spins only — ticket spins always play 1 × 20 lines.</p>
        </div>
        <div class="dq-hr-actions">
          ${tickets>0||respins>0?`<button class="btn dq-hr-ticket" data-ticket-spin ${arcadeBusy||vaultEmpty?'disabled':''}><span>${arcadeBusy?'SPINNING…':vaultEmpty?'VAULT EMPTY':tickets>0?`FREE SPIN · ${tickets}`:`FREE RESPIN ×${respins}`}</span></button>`:''}
          <button class="btn primary dq-hr-spin dq-orb-spin" data-hr-spin ${arcadeBusy||coinSpinDisabled?'disabled':''}>${COIN_SVG}<span>${arcadeBusy?'SPINNING…':`SPIN · ${totalBet}`}</span></button>
        </div>
        ${coinUnpayable?`<p class="muted small" data-hr-coin-note role="status">Coin spins need arcade coins - win them on the reels</p>`:''}
      </div>
      ${vaultEmpty?`<p class="dq-vault-empty" role="status">Weekly vault empty — it refills Monday. ${tickets>0?`Your ${tickets} ticket${tickets===1?'':'s'} stay saved for it.`:'Finish study blocks to earn tickets for next week.'}</p>`:''}
      <p class="dq-arcade-result dq-slot-banner ${last?.payout>0?'is-win':''}" data-hr-result aria-live="polite">${esc(hrLastLabel)}</p>
      ${recent?`<div class="dq-hr-history" aria-label="Recent spins">${recent}</div>`:''}
      <details class="dq-hr-paytable"><summary>Paytable &amp; rules</summary><p>Match 3+ from the left on any of the ${c.maxLines||20} lines. WILD pays as the best symbol on the line. Three or more ${glyphs?.star?esc(glyphs.star):'stars'} anywhere award 10 tickets. Ticket spins pay from the weekly allowance; coin spins pay the full paytable and cost ${totalBet} arcade coins per spin.</p></details>
    </div>
  </div>`;
}
async function spin(mode){
  if(arcadeBusy)return;
  if(visitPromise)await visitPromise;
  if(arcadeBusy)return;
  const bet=hrBet??ctx.model.casino?.betPerLine??1, lines=hrLines??ctx.model.casino?.lines??20;
  const respins=ctx.model.casino?.freeRespins??0;
  if(mode==='coins'&&(ctx.model.player?.arcadeCoins??0)<bet*lines&&respins<1){notify('Not enough arcade coins for that bet.');return}
  if(mode==='ticket'&&(ctx.model.casino?.spins??0)<1&&respins<1){notify('No tickets — finish study blocks to earn them.');return}
  if(mode==='ticket'&&vaultEmptyFor(ctx.model.casino,ctx.model.today)){notify('The weekly vault is empty — it refills Monday. Your tickets are saved for it.');return}
  arcadeBusy=true;hrSpinning=true;hrReveal=0;hrPending=null;hrLastLabel=mode==='ticket'?'FREE SPIN…':'Spinning…';
  const beatToken=++spinBeatToken;
  const totalBetNow=(hrBet??ctx.model.casino?.betPerLine??1)*(hrLines??ctx.model.casino?.lines??20);
  hrCoinFrom=ctx.model.player?.arcadeCoins??ctx.model.casino?.wallet?.arcadeCoins??null;
  const previewPool=machineSymbols(ctx.model.casino);
  hrPreview=Array.from({length:5},()=>Array.from({length:3},()=>previewPool[Math.floor(Math.random()*previewPool.length)]));
  render();
  if(!reducedMotion())await new Promise(resolve=>setTimeout(resolve,arcadeTurbo?240:800));
  let result=null;
  try{
    result=await api('casino/spin',mode==='ticket'?{mode:'ticket'}:{mode:'coins',betPerLine:bet,lines});
    hrPending=result;
    for(let i=0;i<5;i++){
      const col=result.reels?.[i]||[],reelEl=document.querySelector(`[data-hr-reel="${i}"]`);
      if(reelEl)reelEl.innerHTML=`<div class="dq-hr-strip is-settling">${col.map((sym,row)=>hrCell(sym,i,row)).join('')}</div>`;
      // Honest anticipation: when the last reel decides the outcome the reveal
      // decelerates and the anticipate cue plays — the board is already final.
      const anticipate=i===4&&!arcadeTurbo&&!reducedMotion()&&lastReelMattered(result);
      if(anticipate)arcadeCue('anticipate');
      hrReveal=i+1;
      arcadeCue('stop');
      if(!reducedMotion())await new Promise(resolve=>setTimeout(resolve,arcadeTurbo?55:anticipate?230:110));
    }
    hrBet=result.betPerLine;hrLines=result.lines;
    if(result.casino){
      ctx.model.casino=result.casino;
      const wallet=result.casino.wallet;
      if(wallet&&ctx.model.player){ctx.model.player.studyCoins=wallet.studyCoins;ctx.model.player.arcadeCoins=wallet.arcadeCoins;ctx.model.player.coins=wallet.coins}
    }
    const wins=result.wins?.length||0;
    hrLastLabel=result.jackpotPaid?`VAULT JACKPOT +${result.jackpotPaid}! ${result.payout>0?`+${result.payout} coins · `:''}${wins} line${wins===1?'':'s'}`
      :result.payout>0
      ?`WIN ${result.payout} arcade coins · ${wins} line${wins===1?'':'s'}`
      :result.ticketsWon>0?`+${result.ticketsWon} TICKETS!`:'No win this time.';
    hrHistory=[{payout:result.payout||0,tickets:result.ticketsWon||0,detail:result.ticketsWon?`+${result.ticketsWon} tickets`:wins?`${wins} line${wins===1?'':'s'}`:'no win'},...hrHistory].slice(0,4);
    try{await refresh()}catch(e){notify(e.message)}
  }catch(e){notify(e.message);hrLastLabel='The machine jammed.'}
  finally{hrPreview=null;hrPending=null;hrReveal=5;arcadeBusy=false;hrSpinning=false;render()}
  if(result)requestAnimationFrame(()=>{presentSpin(result,totalBetNow);setTimeout(()=>{
    if(beatToken!==spinBeatToken||!document.querySelector('[data-arcade]')||document.querySelector('#overlay [data-quest-dialog]'))return;
    if(result.jackpotPaid){
      celebrate('VAULT JACKPOT!',[
        `+${result.jackpotPaid+(result.payout||0)} arcade coins`,
        result.levelUp?`ARCADE LEVEL ${result.levelUp.level} · +${result.levelUp.gift} coins`:'The pot refills from unspent allowance'
      ],'trophy','jackpot');
      meterInModal(result.jackpotPaid+(result.payout||0));
    }
    else if(result.levelUp)celebrate(`ARCADE LEVEL ${result.levelUp.level}`,[`+${result.levelUp.gift} arcade coins`,'The machine levels with you'],'star');
    else celebrateSpin(result,totalBetNow);
  },reducedMotion()?0:650)});
}
async function arcadeBossStrike(){
  if(arcadeBusy)return;
  if(visitPromise)await visitPromise;
  if(arcadeBusy)return;
  const reduce=reducedMotion();
  arcadeBusy=true;
  try{
    const r=await api('boss/strike',{});
    const wallet=r.casino?.wallet;
    if(wallet&&ctx.model.player){ctx.model.player.studyCoins=wallet.studyCoins;ctx.model.player.arcadeCoins=wallet.arcadeCoins;ctx.model.player.coins=wallet.coins}
    if(r.casino)ctx.model.casino=r.casino;
    hrLastLabel=r.slain?`${r.boss.name} is slain! +${r.coins} arcade coins.`:`Hit for ${r.damage} — ${r.boss.name} has ${r.hp} HP left. +${r.coins} coins.`;
    render();
    if(!reduce){if(r.coins>0)coinBurst(r.coins);arcadeCue(r.slain?'jackpot':'hit');await sleep(r.slain?1100:600)}
    try{await refresh()}catch(e){notify(e.message);render()}
  }catch(e){render();notify(e.message)}
  finally{arcadeBusy=false;render()}
}
async function arcadeBuy(item){
  if(arcadeBusy)return;
  if(visitPromise)await visitPromise;
  if(arcadeBusy)return;
  arcadeBusy=true;
  try{const r=await api('casino/buy',{item});adoptCasino(r);hrLastLabel='Five tickets loaded.';try{await refresh();notify(hrLastLabel)}catch(e){notify(hrLastLabel+' Sync failed: '+e.message);render()}}
  catch(e){notify(e.message)}finally{arcadeBusy=false;render()}
}
function arcade(){
  const p=ctx.model.player;if(!p)return '<div class="notice">Create a player first.</div>';
  const c=ctx.model.casino||{spins:0,room:4000,roomCap:4000,weekCoins:0,betOptions:[1,2,5,10],betPerLine:1,lines:20,maxLines:20,lastRound:null,boss:null};
  const boss=c.boss;
  const bossMarkup=boss?`<section class="dq-boss ${boss.slain?'is-slain':''}" aria-label="World Boss"><span class="eyebrow">WORLD BOSS${boss.slain?' · SLAIN':''}</span><p class="dq-boss-name"><strong>${esc(boss.name)}</strong><span>${boss.hp}/${boss.maxHp} HP · ${boss.bounty}-coin bounty</span></p>${boss.slain?'<p class="muted small">Defeated this week — the Game Master can fund a new one.</p>':`<button class="btn small gold" data-boss-strike ${(c.spins??0)<1||(c.room??0)<=0||arcadeBusy?'disabled':''}>Strike · 1 ticket</button>`}</section>`:'';
  const world=`<div class="dq-arcade-world" aria-hidden="true"><div class="dq-arcade-sky"></div><div class="dq-arcade-far"></div><div class="dq-arcade-near"></div><div class="dq-arcade-fog"></div>${Array.from({length:10},(_,i)=>`<span class="dq-firefly" style="--i:${i}"></span>`).join('')}</div>`;
  const meterPct=Math.max(0,Math.min(100,c.roomCap?c.room/c.roomCap*100:0));
  const gift=c.gift,cache=c.cache,offers=c.offers||[],bonus=c.bonus;
  const giftChip=gift?.available?`<button class="btn small gold" data-arcade-visit ${arcadeBusy?'disabled':''}>${gift.first?'Welcome gift':'House gift'} +${gift.amount}</button>`:'';
  const cacheChip=(cache?.coins??0)>0?`<span class="dq-cache-chip" title="Arcade coins trickle in hourly — collect them here">${icon('sparkle')}+${cache.coins} cache</span>`:'';
  const respinChip=(c.freeRespins??0)>0?`<span class="dq-cache-chip dq-respin-chip" title="A bonus chest granted a free spin — the next spin costs nothing">${icon('coin')}free respin ×${c.freeRespins}</span>`:'';
  const bonusMarkup=(()=>{
    if(!bonus)return '';
    if(bonus.pending)return `<div class="dq-chest" role="group" aria-label="Bonus chest — pick one"><span class="eyebrow">BONUS · PICK A CHEST</span><div class="dq-chest-row">${[0,1,2].map(i=>`<button class="btn dq-chest-btn" data-bonus-pick="${i}" ${arcadeBusy?'disabled':''}>${icon('gift')}<span>Chest ${i+1}</span></button>`).join('')}</div><p class="muted small">The prizes were decided the moment the reels stopped.</p></div>`;
    if(bonus.scholar)return `<div class="dq-scholar" role="group" aria-label="Scholar's question"><span class="eyebrow">SCHOLAR'S BONUS · ${esc(bonus.scholar.module||bonus.scholar.course||'REVIEW')}</span><p class="dq-scholar-q">${esc(bonus.scholar.question)}</p><div class="dq-scholar-opts">${(bonus.scholar.options||[]).map((opt,i)=>`<button class="btn small" data-scholar-choice="${i}" ${arcadeBusy?'disabled':''}>${esc(opt)}</button>`).join('')}</div><p class="muted small">Correct doubles the chest prize — a miss still pays the base.</p></div>`;
    if(bonus.picked&&bonus.prize)return `<p class="dq-chest-result muted small">Chest prize: <strong>${esc(prizeLabel(bonus.prize))}</strong></p>`;
    return '';
  })();
  const offersMarkup=offers.length?`<div class="dq-offers" aria-label="Study offers">${offers.map(o=>{
    const reward=[o.reward?.coins?`+${o.reward.coins} coins`:null,o.reward?.tickets?`+${o.reward.tickets} tickets`:null].filter(Boolean).join(' · ');
    const state=o.claimed?'Claimed':o.progress?'Ready to claim':'In progress';
    return `<div class="dq-offer ${o.claimed?'is-claimed':o.progress?'is-ready':''}"><div class="dq-offer-text"><strong>${esc(o.label)}</strong><span class="muted small">${esc(o.detail)}</span></div><div class="dq-offer-side"><span class="dq-offer-reward">${esc(reward)}</span><button class="btn small ${o.progress&&!o.claimed?'primary':''}" data-offer-claim="${esc(o.kind)}" ${!o.progress||o.claimed||arcadeBusy?'disabled':''}>${o.claimed?'Done':o.progress?'Claim':'Study'}</button><span class="dq-offer-state muted small">${state}</span></div></div>`;
  }).join('')}</div>`:'';
  // A reload has no local history, so the fever skin falls back to the persisted round; a ticket
  // win lights it too, matching the Android client's win condition.
  const machines=c.machines||[];
  const pickerMarkup=machines.length>1?`<div class="dq-machine-picker" role="group" aria-label="Choose a machine">${machines.map(m=>`<button class="dq-machine ${m.id===(c.machine)?'is-active':''} ${m.locked?'is-locked':''}" data-machine="${esc(m.id)}" ${m.locked||arcadeBusy?'disabled':''} title="${esc(m.locked?m.unlockHint:m.subtitle||'')}"><strong>${m.featured?'★ ':''}${esc(m.name)}</strong><span>${m.locked?'Locked — '+esc(m.unlockHint):esc(m.subtitle||'')}</span></button>`).join('')}</div>`:'';
  const lastWin=hrHistory.length?hrHistory[0]:{payout:c.lastRound?.payout??0,tickets:c.lastRound?.ticketsWon??0};
  const fever=(lastWin?.payout??0)>0||(lastWin?.tickets??0)>0;
  return `<div class="dq-arcade ${arcadeSound?'sound-on':'sound-off'} ${arcadeTurbo?'is-turbo':''} ${hrSpinning?'is-spinning':''} ${fever?'is-fever':''}" data-arcade>${world}
    ${pickerMarkup}
    <div class="dq-arcade-tools"><button class="btn small" data-arcade-turbo aria-pressed="${arcadeTurbo}">${arcadeTurbo?'Turbo on':'Turbo off'}</button><button class="btn small" data-arcade-sound aria-pressed="${arcadeSound}">${arcadeSound?'Sound on':'Sound off'}</button>${giftChip}${cacheChip}${respinChip}${(p.arcadeCoins??0)>=100?`<button class="btn small" data-buy="spins" ${arcadeBusy?'disabled':''}>+5 tickets · 100 arcade</button>`:''}</div>
    ${offersMarkup}
    ${bonusMarkup}
    ${highRollerMarkup(p)}
    <div class="dq-arcade-meter" role="progressbar" aria-label="Weekly allowance remaining" aria-valuemin="0" aria-valuemax="${c.roomCap}" aria-valuenow="${c.room}"><span>WEEKLY ALLOWANCE</span><strong>${c.room}/${c.roomCap}</strong><i style="--meter:${meterPct}%"></i></div>
    ${bossMarkup}
    <div class="dq-crt" aria-hidden="true"></div>
  </div>`;
}
  function handleClick(b){
    if(b.dataset.hrSpin!==undefined){spin('coins');return true}
    if(b.dataset.ticketSpin!==undefined){spin('ticket');return true}
    if(b.dataset.hrBet!==undefined){hrBet=Number(b.dataset.hrBet);render();return true}
    if(b.dataset.hrLines!==undefined){hrLines=Number(b.dataset.hrLines);render();return true}
    if(b.dataset.bossStrike!==undefined){arcadeBossStrike();return true}
    if(b.dataset.buy){arcadeBuy(b.dataset.buy);return true}
    if(b.dataset.arcadeVisit!==undefined){visitArcade();return true}
    if(b.dataset.offerClaim!==undefined){claimOffer(b.dataset.offerClaim);return true}
    if(b.dataset.machine!==undefined){selectMachine(b.dataset.machine);return true}
    if(b.dataset.bonusPick!==undefined){pickBonus(Number(b.dataset.bonusPick));return true}
    if(b.dataset.scholarChoice!==undefined){answerScholar(Number(b.dataset.scholarChoice));return true}
    if(b.dataset.arcadeTurbo!==undefined){arcadeTurbo=!arcadeTurbo;try{localStorage.setItem('dq_arcade_turbo',arcadeTurbo?'on':'off')}catch{};render();return true}
    if(b.dataset.arcadeSound!==undefined){arcadeSound=!arcadeSound;try{localStorage.setItem('dq_arcade_sound',arcadeSound?'on':'off')}catch{};render();return true}
    return false;
  }
  function bind(root){
    document.addEventListener('visibilitychange',()=>{document.querySelectorAll('[data-arcade]').forEach(el=>el.toggleAttribute('data-paused',document.hidden));if(document.hidden&&arcadeAudio?.suspend)arcadeAudio.suspend().catch(()=>{});else if(!document.hidden&&arcadeAudio?.resume)arcadeAudio.resume().catch(()=>{})});
  }
  return {render:arcade,handleClick,bind,maybeVisit};
}
