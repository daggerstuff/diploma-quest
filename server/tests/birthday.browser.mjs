import {mock} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import http from 'node:http';
import {chromium} from 'playwright-core';

const data=mkdtempSync(join(tmpdir(),'dq-birthday-browser-'));
process.env.DQ_DATA_DIR=data; process.env.DQ_TEST='1';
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
async function resync(page){await Promise.all([page.waitForResponse(r=>r.url().endsWith('/api/birthday')),page.evaluate(()=>window.dispatchEvent(new Event('focus')))]);}
// Phones keep four primary destinations in the bar and the rest in the More sheet.
async function goTo(page,id){
  const rail=page.locator(`.dq-adventure .nav[data-nav="${id}"]`);
  if(await rail.isVisible())return rail.click();
  await page.getByRole('button',{name:'More',exact:true}).click();
  return page.locator(`#nav-more [data-nav="${id}"]`).click();
}
try {
  mock.timers.enable({apis:['Date'],now:new Date('2026-11-15T17:00:00Z')});
  await request('setup','master',{username:'master',password:'test-password-1234'});
  const {invite}=await request('invite','master',{});
  await request('register','player',{acceptPolicy:true,username:'tailer',password:'test-password-1234',name:'Tailer',invite});
  await request('onboarding/complete','player',{});
  browser=await chromium.launch({executablePath:process.env.CHROME_PATH,args:['--no-sandbox'],headless:true});
  for(const viewport of [{width:390,height:844},{width:320,height:568},{width:1440,height:900}]) {
    const context=await browser.newContext({viewport,reducedMotion:'reduce',timezoneId:'Asia/Tokyo'});
    const page=await context.newPage(); const errors=[];
    page.on('pageerror',e=>errors.push(e.message));
    await authenticate(page,'player');
    mock.timers.setTime(new Date('2026-11-16T04:59:59Z').getTime());
    await page.goto(base+'/?web=1');await page.getByRole('heading',{name:'Command Center'}).waitFor();
    assert.equal(await page.getByRole('dialog',{name:'Happy Birthday, Tailer'}).count(),0);
    assert.equal(await page.getByRole('button',{name:'Your birthday celebration'}).count(),0);
    db.prepare('DELETE FROM birthday_events').run();
    mock.timers.setTime(new Date('2026-11-16T05:00:00Z').getTime());
    await resync(page);
    const dialog=page.getByRole('dialog',{name:'Happy Birthday, Tailer'});
    await dialog.waitFor();
    assert.ok(await dialog.getByRole('img',{name:'Ellie celebrates with you'}).isVisible());
    assert.equal(await dialog.evaluate(el=>getComputedStyle(el).animationName),'none');
    assert.match(await dialog.locator('.dq-ellie-character').evaluate(el=>getComputedStyle(el).backgroundImage),/ellie-celebrate.webp/);
    const overlaps = await dialog.evaluate(el=> {
      const paragraphs = [...el.querySelectorAll('p')].filter(p=>p.textContent);
      return paragraphs.some(p=>p.getBoundingClientRect().bottom > el.querySelector('button').getBoundingClientRect().top);
    });
    assert.equal(overlaps,false,'Birthday copy does not overlap its action');
    assert.equal(await page.locator('#app').evaluate(el=>el.inert),true);
    assert.ok(await dialog.evaluate(el=>el.getBoundingClientRect().right<=innerWidth));
    await page.screenshot({path:join(tmpdir(),`dq-birthday-${process.pid}-${viewport.width}.png`)});
    await page.reload(); await dialog.waitFor();
    await dialog.getByRole('button',{name:'Continue my adventure'}).click(); await dialog.waitFor({state:'detached'});
    const hints=(await request('birthday','player')).hints;
    await page.getByText(hints[0],{exact:true}).waitFor();
    await page.getByRole('button',{name:'A tip from Ellie'}).click();
    await page.getByText(hints[1],{exact:true}).waitFor();
    const portrait=page.locator('.dq-avatar');
    for(let tap=0;tap<7;tap++)await portrait.click();
    assert.equal(await page.getByRole('dialog',{name:'A treasure just for you'}).count(),0);
    await page.locator('[data-nav=map]').first().click();
    await page.locator('[data-world="6"]').click();
    const secret=page.locator('[data-treasure]');
    await secret.scrollIntoViewIfNeeded();
    const box=await secret.boundingBox();
    await page.mouse.move(box.x+box.width/2,box.y+box.height/2);
    await page.mouse.down();
    const treasure=page.getByRole('dialog',{name:'A treasure just for you'});
    await treasure.waitFor();await page.mouse.up();
    if(await treasure.getByRole('button',{name:'Claim my birthday present'}).count()){
      await treasure.getByRole('button',{name:'Claim my birthday present'}).click();
      await treasure.getByText('Saved in your Reward Vault. This present is already yours.').waitFor();
    }
    assert.equal((await request('bootstrap','player')).claims.filter(c=>c.reward_id==='birthday-wish-2026').length,1);
    await page.getByRole('button',{name:'Continue adventure',exact:true}).click();
    await goTo(page,'shop');
    const chosenWish='A birthday trip <just for me>';
    await page.getByRole('textbox',{name:'What is your birthday wish?'}).fill(chosenWish);
    await page.getByRole('button',{name:'Save my wish',exact:true}).click();
    await page.getByText('Your birthday wish is saved. Your Game Master can see your choice.').waitFor();
    await page.reload();
    await goTo(page,'shop');
    await page.getByRole('textbox',{name:'What is your birthday wish?'}).waitFor();
    assert.equal(await page.getByRole('textbox',{name:'What is your birthday wish?'}).inputValue(),chosenWish);
    await page.locator('[data-nav=quests]').first().click();
    await page.getByRole('heading',{name:'Quest Board'}).waitFor();
    assert.ok(await page.getByText(hints[0],{exact:true}).isVisible(),'Clues remain visible in the Quest Board header after reload');
    await page.getByRole('button',{name:'A tip from Ellie'}).click();
    await page.getByText(hints[1],{exact:true}).waitFor();
    await page.route('**/api/birthday',route=>route.fulfill({status:503,contentType:'application/json',body:'{"error":"Temporary outage"}'}));
    await resync(page);
    await page.locator('[data-nav=map]').first().click();
    assert.ok(await page.getByText(hints[1],{exact:true}).isVisible(),'A failed background refresh keeps previously fetched clues');
    await page.unroute('**/api/birthday');
    assert.equal(await dialog.count(),0,'navigation cannot reopen a dismissed event');
    await page.locator('[data-nav=dashboard]').first().click();
    await page.reload(); await page.getByRole('heading',{name:'Command Center'}).waitFor();
    assert.equal(await dialog.count(),0,'dismissal persists across reload');
    await page.getByRole('button',{name:'Your birthday celebration'}).click();await dialog.waitFor();
    await dialog.getByRole('button',{name:'Continue my adventure'}).click();await dialog.waitFor({state:'detached'});
    mock.timers.setTime(new Date('2026-11-17T05:00:00Z').getTime());await resync(page);
    await page.waitForFunction(()=>!document.querySelector('[data-event-slot] button'));
    assert.equal(await dialog.count(),0);
    assert.ok(await page.locator('.dq-command-ellie .dq-ellie-dialogue p').isVisible(),'Ellie keeps sharing clues after the birthday');
    assert.deepEqual(errors,[]);await context.close();
  }
  mock.timers.setTime(new Date('2026-11-15T17:00:00Z').getTime());
  const page=await browser.newPage();await authenticate(page,'master');
  await page.goto(base+'/?web=1');await page.locator('.navs .nav[data-nav=master]:visible').click();
  const before=db.prepare('SELECT * FROM birthday_events').all();
  await page.getByRole('button',{name:'Preview birthday event'}).click();
  await page.getByRole('dialog',{name:'Happy Birthday, Tailer'}).waitFor();
  assert.ok(await page.getByText('GAME MASTER PREVIEW',{exact:true}).isVisible());
  await page.evaluate(()=>{
    document.querySelector('#overlay').innerHTML='<section data-quest-dialog role="dialog" aria-label="Pending quest update" tabindex="-1"><button data-close="1">Continue adventure</button></section>';
  });
  await page.getByRole('button',{name:'Close preview'}).click();
  assert.equal(await page.locator('#app').evaluate(el=>el.inert),true,'A queued quest dialog keeps the app inert after preview closes');
  assert.equal(await page.locator('#overlay').evaluate(el=>el.inert),false);
  const continuation=page.getByRole('button',{name:'Continue adventure'});
  assert.ok(await continuation.evaluate(el=>el===document.activeElement),'Focus returns to the queued quest dialog');
  await continuation.click();
  assert.equal(await page.locator('#app').evaluate(el=>el.inert),false);
  assert.deepEqual(db.prepare('SELECT * FROM birthday_events').all(),before);
  console.log('Birthday browser checks passed: 320px, 390px, desktop, midnight, reload, replay, reduced motion, timezone and preview isolation.');
} finally {
  mock.timers.reset();await browser?.close();await new Promise(resolve=>server.close(resolve));db.close();rmSync(data,{recursive:true,force:true});
}
