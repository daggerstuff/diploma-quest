import {mock} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import http from 'node:http';
import {chromium} from 'playwright-core';

// The old lock page exported a PNG, so its number was frozen at the click. This test holds the
// page to the opposite contract: it ticks on its own, it rolls over at New York midnight without
// a reload, it keeps counting offline, and it never offers a one-shot download.
const data=mkdtempSync(join(tmpdir(),'dq-lock-browser-'));
process.env.DQ_DATA_DIR=data; process.env.DQ_TEST='1';
const {route,db}=await import('../server.mjs');
const server=http.createServer(route);
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const base=`http://127.0.0.1:${server.address().port}`;
const nineFortySix=Date.parse('2026-11-25T09:46:00-05:00');
const justAfterMidnight=Date.parse('2026-11-26T00:00:05-05:00');
let browser;
try {
  mock.timers.enable({apis:['Date'],now:new Date(nineFortySix)});
  browser=await chromium.launch({executablePath:process.env.CHROME_PATH,args:['--no-sandbox'],headless:true});

  // A frozen page clock makes the countdown deterministic; the stub stays writable so the test
  // can walk it across midnight the same way a real night would.
  const context=await browser.newContext({viewport:{width:390,height:844},timezoneId:'America/New_York'});
  await context.addInitScript(now=>{
    let stored=0;
    try { stored=Number(localStorage.getItem('__dqTestNow'))||0 } catch {}
    window.__dqNow=stored>0?stored:now;
    Date.now=()=>window.__dqNow;
  },nineFortySix);
  const page=await context.newPage();
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));

  await page.goto(base+'/lock/',{waitUntil:'networkidle'});
  await page.waitForFunction(()=>document.querySelector('[data-days]').textContent!=='---');
  assert.equal(await page.locator('[data-title]').textContent(),'GRADUATION DAY');
  assert.equal(await page.locator('[data-days]').textContent(),'171');
  assert.equal(await page.locator('[data-clock]').textContent(),'22:14:00');
  assert.match(await page.locator('[data-date]').textContent(),/^MAY 15, 2027 · 9:00 AM EDT$/);
  assert.equal(await page.locator('[data-state-text]').textContent(),'LIVE');
  assert.equal(await page.title(),'T-171D · Quest Lock');

  // No download affordance anywhere: the surface is a live page, not a file export.
  assert.equal(await page.locator('[download]').count(),0);
  assert.equal(await page.locator('canvas').count(),0);
  assert.doesNotMatch(await page.content(),/Save (?:&amp; )?Download|link\.download/);

  // Layout holds on the smallest phone the app supports.
  for(const viewport of [{width:320,height:568},{width:390,height:844}]){
    await page.setViewportSize(viewport);
    const layout=await page.evaluate(()=>({
      overflow:document.documentElement.scrollWidth-window.innerWidth,
      days:parseFloat(getComputedStyle(document.querySelector('[data-days]')).fontSize),
      buttons:[...document.querySelectorAll('.btn')].map(el=>Math.round(el.getBoundingClientRect().height))
    }));
    const where=`${viewport.width}x${viewport.height}`;
    assert.equal(layout.overflow,0,`the lock page never scrolls sideways at ${where}`);
    assert.ok(layout.days>=40,`the day count stays readable at ${where} (${layout.days}px)`);
    assert.ok(layout.buttons.every(height=>height>=44),`every action is tappable at ${where}`);
  }
  await page.screenshot({path:join(tmpdir(),`dq-lock-${process.pid}-390.png`),fullPage:true});

  // New York midnight rolls the number over in place — no reload, no network.
  await page.evaluate(now=>{
    window.__dqNow=now;
    localStorage.setItem('__dqTestNow',String(now));
  },justAfterMidnight);
  await page.waitForFunction(()=>document.querySelector('[data-days]').textContent==='170',null,{timeout:5000});
  assert.equal(await page.locator('[data-clock]').textContent(),'07:59:55');

  // The service worker owns the shell and the last payload, so a locked, offline phone still counts.
  await page.waitForFunction(()=>navigator.serviceWorker.controller!==null,null,{timeout:15000});
  await page.reload({waitUntil:'networkidle'});
  await page.waitForFunction(()=>document.querySelector('[data-days]').textContent!=='---');
  await context.setOffline(true);
  await page.reload({waitUntil:'domcontentloaded'});
  await page.waitForFunction(()=>document.querySelector('[data-days]').textContent!=='---',null,{timeout:10000});
  assert.equal(await page.locator('[data-days]').textContent(),'170');
  assert.equal(await page.evaluate(()=>navigator.onLine),false);
  assert.equal(await page.evaluate(()=>navigator.serviceWorker.controller!==null),true);
  assert.equal(await page.locator('[data-title]').textContent(),'GRADUATION DAY');
  await context.setOffline(false);
  await context.close();

  // A saved payload stores newyear as a boolean; a failed live refresh must restore the skin.
  const savedContext=await browser.newContext({viewport:{width:390,height:844},timezoneId:'America/New_York'});
  await savedContext.addInitScript(()=>{
    localStorage.setItem('dq_lock_countdown',JSON.stringify({
      title:'GRADUATION DAY',
      target:'2027-05-15T13:00:00.000Z',
      dateLabel:'MAY 15, 2027 · 9:00 AM EDT',
      timeZone:'America/New_York',
      newyear:true,
      savedAt:Date.now()
    }));
  });
  const savedPage=await savedContext.newPage();
  await savedPage.route('**/api/countdown',route=>route.abort());
  await savedPage.goto(base+'/lock/',{waitUntil:'domcontentloaded'});
  await savedPage.waitForFunction(()=>document.querySelector('[data-days]').textContent!=='---');
  assert.equal(await savedPage.evaluate(()=>document.documentElement.dataset.season),'newyear','offline replay keeps a saved boolean New Year status');
  assert.equal(await savedPage.locator('.lock-mark').getAttribute('src'),'/art/ellie-newyear-welcome.webp','offline replay keeps the New Year lock mark');
  await savedContext.close();

  // A payload cached by dq-lock-v4 stores the season under `christmas`; the first offline
  // boot after the cache bump must still read it as the New Year skin.
  const legacyContext=await browser.newContext({viewport:{width:390,height:844},timezoneId:'America/New_York'});
  await legacyContext.addInitScript(()=>{
    localStorage.setItem('dq_lock_countdown',JSON.stringify({
      title:'GRADUATION DAY',
      target:'2027-05-15T13:00:00.000Z',
      dateLabel:'MAY 15, 2027 · 9:00 AM EDT',
      timeZone:'America/New_York',
      christmas:true,
      savedAt:Date.now()
    }));
  });
  const legacyPage=await legacyContext.newPage();
  await legacyPage.route('**/api/countdown',route=>route.abort());
  await legacyPage.goto(base+'/lock/',{waitUntil:'domcontentloaded'});
  await legacyPage.waitForFunction(()=>document.querySelector('[data-days]').textContent!=='---');
  assert.equal(await legacyPage.evaluate(()=>document.documentElement.dataset.season),'newyear','a payload cached before the rename still restores the seasonal skin');
  assert.equal(await legacyPage.locator('.lock-mark').getAttribute('src'),'/art/ellie-newyear-welcome.webp','the legacy cached payload keeps the New Year lock mark');
  await legacyContext.close();

  // With a real clock the seconds move on their own, which is the whole point of the surface.
  const live=await browser.newContext({viewport:{width:390,height:844},timezoneId:'America/New_York'});
  const ticking=await live.newPage();
  await ticking.goto(base+'/lock/',{waitUntil:'networkidle'});
  await ticking.waitForFunction(()=>document.querySelector('[data-clock]').textContent!=='--:--:--');
  const first=await ticking.locator('[data-clock]').textContent();
  await ticking.waitForFunction(previous=>document.querySelector('[data-clock]').textContent!==previous,first,{timeout:4000});
  const second=await ticking.locator('[data-clock]').textContent();
  assert.notEqual(second,first,'the countdown advances without a reload');
  assert.match(second,/^\d{2}:\d{2}:\d{2}$/);
  await live.close();

  assert.deepEqual(errors,[]);
  console.log('Lock browser checks passed: live tick, New York midnight rollover in place, offline replay from cache, no download affordance, 320/390px layout.');
} finally {
  mock.timers.reset();await browser?.close();await new Promise(resolve=>server.close(resolve));db.close();rmSync(data,{recursive:true,force:true});
}
