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
  browser=await chromium.launch({executablePath:process.env.CHROME_PATH,args:['--no-sandbox'],headless:true});
  for(const viewport of [{width:390,height:844},{width:1280,height:900}]) {
    const context=await browser.newContext({viewport,reducedMotion:'reduce',timezoneId:'America/New_York'});
    const page=await context.newPage(); const errors=[];
    page.on('pageerror',e=>errors.push(e.message));
    await authenticate(page,'player');
    await page.goto(base+'/?web=1');
    await page.getByRole('button',{name:'Arcade'}).waitFor();
    await page.getByRole('button',{name:'Arcade'}).click();
    await page.locator('[data-arcade]').waitFor();
    assert.equal(await page.locator('[data-reel]').count(),0,'the old 3-reel cabinet is gone');
    assert.match(await page.locator('.dq-arcade-hud').textContent(),/tickets/);
    assert.match(await page.locator('.dq-arcade-hud').textContent(),/weekly allowance/);
    assert.equal(await page.locator('[data-hr-reel]').count(),5,'five reels render');
    assert.equal(await page.locator('[data-hr-cell]').count(),15,'five by three cells render');
    assert.equal(await page.locator('.dq-firefly').first().evaluate(el=>getComputedStyle(el).animationName),'none','reduced motion stops ambient travel');
    // A free ticket spin consumes a ticket and writes a result.
    const beforeTickets=(await request('state','player')).casino.spins;
    // A random spin can lose (the banner then reads "No win this time.", which never matches
    // WIN/TICKETS) or scatter, so the outcome is forced through the server's test hook and the
    // assertion waits for the forced win rather than for whatever the seed produced. These stops
    // pay 40, which leaves 20 of the 60-coin weekly room for the second viewport's identical spin.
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
