import {mock} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import http from 'node:http';
import {chromium} from 'playwright-core';

const data=mkdtempSync(join(tmpdir(),'dq-arcade-browser-'));
process.env.DQ_DATA_DIR=data; process.env.DQ_TEST='1'; process.env.DQ_CASINO_TEST='1';
const {route,db}=await import('../server.mjs');
const server=http.createServer(route);
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const base=`http://127.0.0.1:${server.address().port}`;
const cookies={}; let browser;
async function request(path,who,payload) {
  const r=await fetch(base+'/api/'+path,{method:payload===undefined?'GET':'POST',headers:{cookie:cookies[who]||'','content-type':'application/json'},body:payload===undefined?undefined:JSON.stringify(payload)});
  if(r.headers.get('set-cookie'))cookies[who]=r.headers.get('set-cookie').split(';')[0];
  assert.ok(r.ok,`${path} ${r.status}`); return r.json();
}
async function authenticate(page,who){const [name,value]=cookies[who].split('=');await page.context().addCookies([{name,value,url:base}]);}
const symbols=['diamond','seven','bell','cherry','lemon','orange','a','k','q','j','ten','wild','star'];
try {
  mock.timers.enable({apis:['Date'],now:new Date('2026-11-19T17:00:00Z')});
  await request('setup','master',{username:'master',password:'test-password-1234'});
  const {invite}=await request('invite','master',{});
  await request('register','player',{acceptPolicy:true,username:'tailer',password:'test-password-1234',name:'Tailer',invite});
  await request('onboarding/complete','player',{});
  await request('profile','player',{name:'Tailer',avatar:'🐘'});
  await request('fund','master',{});
  await request('focus','player',{});
  await request('practice','player',{course_id:'HS002',index:0});
  const before=(await request('state','player')).casino;
  assert.ok(before.spins>=10,'the fixture starts with tickets to spend');
  // A funded World Boss so the raid frame and the desktop rail have real content.
  // The master endpoint is the supported setup, and the server owns the weekly
  // HP/bounty tuning - a direct 1200-HP row would exercise a state the API cannot make.
  await request('boss/fund','master',{name:'Registrar Rex'});
  browser=await chromium.launch({executablePath:process.env.CHROME_PATH,args:['--no-sandbox'],headless:true});
  for(const viewport of [{width:390,height:844},{width:1280,height:900}]) {
    const context=await browser.newContext({viewport,reducedMotion:'reduce',timezoneId:'America/New_York',serviceWorkers:'block'});
    const page=await context.newPage(); const errors=[];
    page.on('pageerror',e=>errors.push(e.message));
    await authenticate(page,'player');
    await page.goto(base+'/?web=1');
    // The funded boss renders a note whose action button reads "Open the arcade",
    // so the tab is scoped to the nav instead of matched by accessible-name substring.
    await page.locator('[data-nav="arcade"]').waitFor();
    await page.locator('[data-nav="arcade"]').click();
    await page.locator('[data-arcade]').waitFor();
    // V6: above 1100px the cabinet owns the left column and a rail (paytable, weekly
    // allowance, World Boss) fills the right; below it the single-column DOM is the
    // one arcade.js renders, with the paytable still inside the cabinet.
    const layout=await page.evaluate(()=>{
      const q=s=>document.querySelector(s), rect=el=>{if(!el)return null;const r=el.getBoundingClientRect();return {x:Math.round(r.x),w:Math.round(r.width),right:Math.round(r.right)}};
      const arcade=q('[data-arcade]'),cab=q('.dq-hr'),side=q('.dq-arcade-side'),boss=q('.dq-boss');
      return {
        display:getComputedStyle(arcade).display,
        cabinet:rect(cab),side:rect(side),arcade:rect(arcade),boss:rect(boss),
        cabinetMax:getComputedStyle(cab).maxWidth,
        sideHasPaytable:!!q('.dq-arcade-side .dq-hr-paytable'),
        sideHasMeter:!!q('.dq-arcade-side .dq-arcade-meter'),
        sideHasBoss:!!q('.dq-arcade-side .dq-boss'),
        paytableInCabinet:!!q('.dq-hr-controls .dq-hr-paytable'),
        paytableOpen:q('.dq-hr-paytable')?.open===true,
        bossBorder:boss?`${getComputedStyle(boss).borderTopWidth} ${getComputedStyle(boss).borderTopColor}`:'',
        bossShadow:boss?getComputedStyle(boss).boxShadow:'',
        bossRadius:boss?getComputedStyle(boss).borderRadius:''
      };
    });
    // V7: the raid frame borrows the loadout's ember treatment, never the 4px red-orange error border.
    assert.equal(layout.bossBorder,'1px rgb(255, 138, 60)','the World Boss wears the ember hairline');
    assert.ok(!layout.bossBorder.includes('rgb(255, 107, 53)'),'the red-orange error border is gone');
    assert.match(layout.bossShadow,/rgba\(255, 138, 60/,'the ember ring and glow frame the raid');
    assert.equal(layout.bossRadius,'18px','the raid card keeps the glass radius');
    if(viewport.width>1100){
      assert.equal(layout.display,'grid','the desktop arcade splits into two columns');
      assert.ok(layout.side&&layout.sideHasPaytable&&layout.sideHasMeter&&layout.sideHasBoss,'the rail holds the paytable, the allowance and the boss');
      assert.equal(layout.paytableOpen,true,'the rail opens the paytable so the rules are readable');
      assert.ok(layout.cabinet.right<=layout.side.x+1,'the cabinet owns the left column');
      assert.ok(layout.side.right>=layout.arcade.right-20,'the rail reaches the content edge - no dead right field');
    }else{
      assert.equal(layout.display,'flex','the phone flow stays the single-column stack');
      assert.equal(layout.side,null,'no desktop rail below 1100px');
      assert.equal(layout.paytableInCabinet,true,'the paytable stays inside the cabinet');
      assert.equal(layout.paytableOpen,false,'the cabinet paytable stays collapsed');
      assert.equal(layout.cabinetMax,'700px','the single column keeps its cabinet width');
    }
    assert.equal(await page.locator('[data-reel]').count(),0,'the old 3-reel cabinet is gone');
    assert.match(await page.locator('.dq-arcade-hud').textContent(),/tickets/);
    assert.match(await page.locator('.dq-arcade-hud').textContent(),/weekly allowance/);
    assert.equal(await page.locator('[data-hr-reel]').count(),5,'five reels render');
    assert.equal(await page.locator('[data-hr-cell]').count(),15,'five by three cells render');
    assert.equal(await page.locator('.dq-firefly').first().evaluate(el=>getComputedStyle(el).animationName),'none','reduced motion stops ambient travel');
    // A wallet that cannot cover the default 1 x 20 bet explains the disabled coin spin,
    // and the free ticket spin stays available; a wallet that can pay shows no reason line.
    const totalBet=Number((await page.locator('[data-hr-spin] span').innerText()).replace(/[^0-9]/g,''));
    assert.ok(totalBet>0,'the coin spin names its bet');
    const walletBefore=(await request('state','player')).player.arcadeCoins;
    if(walletBefore<totalBet){
      assert.equal(await page.locator('[data-hr-coin-note]').innerText(),'Coin spins need arcade coins - win them on the reels','an unpayable wallet states why the coin spin is disabled');
      assert.ok(await page.locator('[data-hr-spin]').isDisabled(),'the coin spin is disabled while the wallet cannot pay');
      assert.ok(await page.locator('[data-ticket-spin]').isEnabled(),'the free spin still works without arcade coins');
    }else{
      assert.equal(await page.locator('[data-hr-coin-note]').count(),0,'no reason line when the wallet can pay');
      assert.ok(await page.locator('[data-hr-spin]').isEnabled(),'the coin spin is enabled when the wallet can pay');
    }
    // The forced-stops route must be deterministic: a controlling service worker would bypass
  // page.route, so the contexts block service workers for this run.
    // A free ticket spin consumes a ticket and writes a result.
    const beforeTickets=(await request('state','player')).casino.spins;
    // A random spin can lose (the banner then reads "No win this time.", which never matches
    // WIN/TICKETS) or scatter, so the outcome is forced through the server's test hook and the
    // assertion waits for the forced win rather than for whatever the seed produced. These stops
    // pay 40, well inside the 4,000-coin weekly room, for both viewports' identical spins.
    await page.route('**/api/casino/spin',async route=>{
      const body=JSON.parse(route.request().postData()||'{}');
      await route.continue({postData:JSON.stringify({...body,testStops:[7,5,7,5,7]})});
    });
    const spinResponse=page.waitForResponse(resp=>resp.url().includes('/api/casino/spin')&&resp.request().method()==='POST');
    await page.locator('[data-ticket-spin]').click();
    const answered=await spinResponse;
    assert.ok(answered.ok(),'the ticket spin endpoint answered');
    const receipt=await answered.json();
    assert.ok(receipt.payout>0,'the forced stops pay');
    assert.equal(receipt.ticketsWon,0,'the forced stops never scatter');
    await page.waitForFunction(()=>/WIN/.test(document.querySelector('[data-hr-result]')?.textContent||''),null,{timeout:15000});
    // The forced payout (40) clears the 20-coin bet, so the reason line goes away and
    // the coin spin unlocks as soon as the wallet can pay.
    const walletAfterWin=(await request('state','player')).player.arcadeCoins;
    if(walletAfterWin>=totalBet){
      assert.equal(await page.locator('[data-hr-coin-note]').count(),0,'the reason line clears once the wallet can pay');
      assert.ok(await page.locator('[data-hr-spin]').isEnabled(),'the coin spin unlocks once the wallet can pay');
    }
    const after=(await request('state','player')).casino.spins;
    assert.equal(after,beforeTickets-1,'the free spin consumed a ticket');
    const cellLabels=await page.locator('.dq-hr-cell').evaluateAll(nodes=>nodes.map(n=>n.getAttribute('aria-label')));
    const known=new Set([...symbols,'blank']);
    assert.ok(cellLabels.every(label=>known.has(label)),'cells settle on server symbols');
    assert.ok(cellLabels.some(label=>label!=='blank'),'the settled board shows at least one symbol');
    await page.screenshot({path:join(tmpdir(),`dq-arcade-${process.pid}-${viewport.width}.png`)});
    await context.close();
    assert.deepEqual(errors,[]);
  }
  // Acceptance: 1440x900 is the two-column reference layout.
  {
    const context=await browser.newContext({viewport:{width:1440,height:900},reducedMotion:'reduce',timezoneId:'America/New_York',serviceWorkers:'block'});
    const page=await context.newPage(); const errors=[];
    page.on('pageerror',e=>errors.push(e.message));
    await authenticate(page,'player');
    await page.goto(base+'/?web=1');
    await page.locator('[data-nav="arcade"]').waitFor();
    await page.locator('[data-nav="arcade"]').click();
    await page.locator('[data-arcade]').waitFor();
    const wide=await page.evaluate(()=>{
      const q=s=>document.querySelector(s), rect=el=>{const r=el.getBoundingClientRect();return {x:Math.round(r.x),w:Math.round(r.width),right:Math.round(r.right)}};
      return {display:getComputedStyle(q('[data-arcade]')).display,cabinet:rect(q('.dq-hr')),side:rect(q('.dq-arcade-side')),arcade:rect(q('[data-arcade]')),overflow:document.documentElement.scrollWidth-innerWidth};
    });
    assert.equal(wide.display,'grid','1440x900 renders the arcade as two columns');
    assert.ok(wide.side.w>=300,'the right rail is a real column');
    assert.ok(wide.cabinet.right<=wide.side.x+1,'the cabinet sits left of the rail');
    assert.ok(wide.side.right>=wide.arcade.right-20,'the right field is filled to the content edge');
    assert.ok(wide.overflow<=0,'the split never scrolls sideways');
    await page.screenshot({path:join(tmpdir(),`dq-arcade-${process.pid}-1440.png`)});
    await context.close();
    assert.deepEqual(errors,[]);
  }
  // Victory beats: a 5-of-a-kind spin fires JACKPOT! and a 4-of-a-kind fires Four of a kind!,
  // both with the celebration modal (Ellie celebrate pose, payout pop, scene wash). The
  // stops are forced through the test hook so the outcome is deterministic.
  {
    const context=await browser.newContext({viewport:{width:1440,height:900},reducedMotion:'reduce',timezoneId:'America/New_York',serviceWorkers:'block'});
    const page=await context.newPage(); const errors=[];
    page.on('pageerror',e=>errors.push(e.message));
    await authenticate(page,'player');
    await page.goto(base+'/?web=1');
    await page.locator('[data-nav="arcade"]').waitFor();
    await page.locator('[data-nav="arcade"]').click();
    await page.locator('[data-arcade]').waitFor();
    let stops=[64,9,13,64,13];
    await page.route('**/api/casino/spin',async route=>{
      const body=JSON.parse(route.request().postData()||'{}');
      await route.continue({postData:JSON.stringify({...body,testStops:stops})});
    });
    for(const [forced,title,parts,pose] of [
      // A 5-kind also pays the Vault Jackpot pool (50-coin seed on a fresh player),
      // so the beat is the jackpot celebration, not the plain spin one.
      [[64,9,13,64,13],'VAULT JACKPOT!',['+590 arcade coins','The pot refills from unspent allowance'],'jackpot'],
      [[9,6,13,8,23],'Four of a kind!',['+200 arcade coins','4× jack'],'celebrate']
    ]){
      stops=forced;
      await page.locator('[data-ticket-spin]').click();
      const modal=page.locator('.dq-celebration-modal');
      await modal.waitFor({state:'visible',timeout:15000});
      assert.equal((await page.locator('#dq-celebration-title').innerText()).trim(),title,`${title} beat title`);
      assert.deepEqual(await modal.locator('.dq-payout-pop').allInnerTexts(),parts,`${title} shows the payout numbers`);
      assert.equal(await modal.locator(`.dq-celebration-ellie[data-ellie-state="${pose}"]`).count(),1,`${title} uses the ${pose} Ellie pose`);
      const ellieArt=await modal.locator('.dq-celebration-ellie .dq-ellie-character').evaluate(el=>getComputedStyle(el).backgroundImage);
      assert.match(ellieArt,new RegExp(`ellie-${pose}\\.webp`),`${title} renders the ${pose} artwork`);
      assert.equal(await page.locator('.dq-scene-wash').count(),1,'the beat washes the scene');
      await page.locator('[data-quest-dialog] [data-close="1"]').click();
      await modal.waitFor({state:'detached'});
    }
    await context.close();
    assert.deepEqual(errors,[]);
  }
  // Celebration layer (docs/CELEBRATION.md): with motion allowed, a small win is T1 —
  // the cabinet carries the tier glow, coins arc toward the wallet stat, and the wallet
  // number counts up to the server's balance. The forced stops pay 40 on a 20-coin bet.
  {
    const context=await browser.newContext({viewport:{width:1440,height:900},timezoneId:'America/New_York',serviceWorkers:'block'});
    const page=await context.newPage(); const errors=[];
    page.on('pageerror',e=>errors.push(e.message));
    await authenticate(page,'player');
    await page.goto(base+'/?web=1');
    await page.locator('[data-nav="arcade"]').waitFor();
    await page.locator('[data-nav="arcade"]').click();
    await page.locator('[data-arcade]').waitFor();
    await page.route('**/api/casino/spin',async route=>{
      const body=JSON.parse(route.request().postData()||'{}');
      await route.continue({postData:JSON.stringify({...body,testStops:[7,5,7,5,7]})});
    });
    await page.locator('[data-ticket-spin]').click();
    await page.locator('.dq-coin-arc').waitFor({state:'attached',timeout:15000});
    assert.equal(await page.locator('[data-arcade].is-tier-t1').count(),1,'the cabinet carries the T1 glow');
    assert.equal(await page.locator('.dq-coin-arc').count(),1,'the coin arc flies board to wallet');
    assert.equal(await page.locator('[data-hr-board] .dq-coin-arc').count(),1,'the coin arc starts at the board-local origin');
    assert.equal(await page.locator('.dq-coin-arc span').count(),10,'T1 flies the spec particle budget');
    assert.ok(await page.locator('[data-wallet-coins]').count(),1,'the wallet stat is the arc target');
    const wallet=(await request('state','player')).player.arcadeCoins;
    await page.waitForFunction(expected=>document.querySelector('[data-wallet-coins]')?.textContent===String(expected),wallet,{timeout:5000});
    assert.equal(await page.locator('.dq-celebration-modal').count(),0,'a T1 win stays on the machine — no takeover modal');
    await context.close();
    assert.deepEqual(errors,[]);
  }
  const player=(await request('state','player')).player;
  assert.ok(player.studyCoins>0,'study coins ride bootstrap');
  assert.equal(Number.isInteger(player.arcadeCoins),true,'arcade coins ride bootstrap');
  db.prepare('DELETE FROM ledger WHERE kind=?').run('casino');
  const redeem=await fetch(base+'/api/redeem',{method:'POST',headers:{cookie:cookies.player,'content-type':'application/json'},body:'{"id":"treat"}'});
  assert.equal(redeem.status,201,'study coins still redeem');
  console.log('arcade browser checks passed');
} finally {
  if(browser) await browser.close();
  await new Promise(resolve=>server.close(resolve));
  rmSync(data,{recursive:true,force:true});
}
