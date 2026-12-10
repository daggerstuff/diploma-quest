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
const symbols=['bag','stack','attack','raid','shield','energy'];
async function settleRaid(){
  let active=(await request('state','player')).casino.raid;
  while(active&&!active.gambleAvailable){
    const open=active.holes.map((hole,index)=>({hole,index})).filter(item=>!item.hole.dug).map(item=>item.index);
    if(!open.length)break;
    const dig=await request('casino/dig','player',{hole:open[0]});
    active=dig.casino.raid;
  }
  if(active)await request('casino/gamble','player',{risk:false});
}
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
  await request('casino/spin','player',{force:'bag'});
  browser=await chromium.launch({executablePath:process.env.CHROME_PATH,args:['--no-sandbox'],headless:true});
  for(const viewport of [{width:390,height:844},{width:1280,height:900}]) {
    const context=await browser.newContext({viewport,reducedMotion:'reduce',timezoneId:'America/New_York'});
    const page=await context.newPage(); const errors=[];
    page.on('pageerror',e=>errors.push(e.message));
    await authenticate(page,'player');
    await settleRaid();
    await page.goto(base+'/?web=1');
    await page.getByRole('button',{name:'Arcade'}).waitFor();
    await page.getByRole('button',{name:'Arcade'}).click();
    await page.locator('[data-arcade]').waitFor();
    assert.equal(await page.locator('[data-arcade] .dq-firefly').first().evaluate(el=>getComputedStyle(el).animationName),'none','reduced motion stops ambient travel');
    assert.match(await page.locator('.dq-arcade-stat').first().textContent(),/spins/);
    assert.match(await page.locator('.dq-arcade-stat').nth(2).textContent(),/weekly allowance/);
    assert.equal(await page.locator('.nav:not(.nav-more-toggle)').count(),7,'the player sees the dedicated Arcade destination');
    await page.locator('[data-spin]').click();
    await page.locator('[data-arcade-result]').filter({hasNotText:'Pull the lever when you are ready.'}).waitFor();
    const reels=await page.locator('[data-reel]').evaluateAll(nodes=>nodes.map(n=>n.querySelector('[data-symbol]')?.getAttribute('data-symbol')));
    assert.equal(reels.length,3);
    assert.ok(reels.every(symbol=>symbols.includes(symbol)),'reels settle on server symbols');
    assert.equal(await page.locator('.dq-reel.is-spinning').count(),0,'reduced motion shows the settled result');
    await page.screenshot({path:join(tmpdir(),`dq-arcade-${process.pid}-${viewport.width}.png`)});
    await context.close();
    assert.deepEqual(errors,[]);
  }
  await settleRaid();
  const raid=await request('casino/spin','player',{forceReels:['raid','shield','shield'],forceTrap:0});
  assert.ok(raid.casino.raid,'the test can open a raid');
  const trap=await request('casino/dig','player',{hole:0});
  assert.equal(trap.trap,true,'the forced trap is hidden until the dig');
  assert.ok(['coins','spin'].includes(trap.paid),'the trap is paid from the arcade wallet');
  assert.equal(trap.casino.raid,null,'a trap ends the raid');
  const gambleRaid=await request('casino/spin','player',{forceReels:['raid','shield','shield'],forceTrap:-1});
  assert.ok(gambleRaid.casino.raid);
  for(const hole of [0,1,2]) await request('casino/dig','player',{hole});
  const won=await request('casino/gamble','player',{risk:true,forceRiskWin:true});
  assert.equal(won.won,true);
  assert.equal(won.casino.raid,null);
  const replay=await fetch(base+'/api/casino/gamble',{method:'POST',headers:{cookie:cookies.player,'content-type':'application/json'},body:'{"risk":false}'});
  assert.equal(replay.status,409,'a settled raid cannot pay twice');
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
