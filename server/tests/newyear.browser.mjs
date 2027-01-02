import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {setTimeout as sleep} from 'node:timers/promises';
import {strict as assert} from 'node:assert';
import {chromium} from 'playwright-core';
import {startServer} from './testkit.mjs';

const data=mkdtempSync(join(tmpdir(),'dq-newyear-browser-'));
let serverErrors='';
const srv=await startServer(null,{port:Number(process.env.DQ_BROWSER_PORT||18785),tmp:data,args:['--import','./tests/newyear-clock.mjs'],env:{HOST:'127.0.0.1',DQ_TEST_INSTANT:'2026-12-29T17:00:00Z',DQ_QUIET_START:'0',DQ_QUIET_END:'0'},onOutput:(s,which)=>{if(which==='stderr')serverErrors+=s}});
const base=srv.base;

async function request(method,path,payload,cookie){
  const response=await fetch(`${base}/api/${path}`,{
    method,
    headers:{...(payload?{'Content-Type':'application/json'}:{}),...(cookie?{Cookie:cookie}:{})},
    body:payload?JSON.stringify(payload):undefined
  });
  const json=await response.json();
  if(!response.ok)throw Error(`${method} ${path} ${response.status} ${JSON.stringify(json)}`);
  return {json,cookie:response.headers.get('set-cookie')?.split(';')[0]};
}

let browser;
try{
  const admin=await request('POST','setup',{username:'master',password:'strong-password-1234'});
  const invite=(await request('POST','invite',{},admin.cookie)).json.invite;
  const player=await request('POST','register',{acceptPolicy:true,invite,name:'Tailer',username:'tailer',password:'player-strong-password'});
  await request('POST','onboarding/complete',{},player.cookie);
  const boot=(await request('GET','bootstrap',undefined,player.cookie)).json;
  assert.equal(boot.newyear?.active,true,'New Year Mode rides bootstrap on Dec 29');
  assert.equal(boot.newyear.phase,'eve','Dec 29 is the New Year\'s Eve countdown phase');
  assert.equal(boot.newyear.promise.available,true,'the player has a promise to make');
  const countdown=(await request('GET','countdown',undefined,player.cookie)).json;
  assert.equal(countdown.newyear?.active,true,'the public countdown also carries the season');

  const chrome=process.env.CHROME_PATH;
  assert.ok(chrome,'CHROME_PATH is required for browser verification');
  browser=await chromium.launch({headless:true,executablePath:chrome,args:['--no-sandbox']});
  const context=await browser.newContext({viewport:{width:1280,height:900},deviceScaleFactor:1});
  const [cookieName,cookieValue]=player.cookie.split('=');
  await context.addCookies([{name:cookieName,value:cookieValue,url:base,httpOnly:true}]);
  // The server child runs on the pinned DQ_TEST_INSTANT but the page's countdown reads
  // the host clock, so between New Year's Day and the season's end the target is already
  // past and the tick assertion fails. Freeze Date.now to the same instant, the way
  // lock.browser.mjs does for its own countdown.
  await context.addInitScript(now=>{Date.now=()=>now},Date.parse('2026-12-29T17:00:00Z'));
  const page=await context.newPage();
  const errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  await page.goto(`${base}/?web=1`,{waitUntil:'networkidle'});
  await page.getByRole('heading',{name:'Command Center'}).waitFor();
  const state=await page.evaluate(()=>({
    season:document.documentElement.dataset.season,
    layer:!!document.querySelector('.dq-newyear-layer'),
    card:!!document.querySelector('.dq-newyear-card'),
    zLayer:Number(getComputedStyle(document.querySelector('.dq-newyear-layer')).zIndex),
    zApp:Number(getComputedStyle(document.querySelector('#app')).zIndex),
    zOverlay:Number(getComputedStyle(document.querySelector('#overlay')).zIndex),
    cardBg:getComputedStyle(document.querySelector('.dq-newyear-card')).backgroundImage,
    ellie:getComputedStyle(document.querySelector('.dq-command-ellie .dq-ellie-character')).backgroundImage,
    side:document.querySelector('.dq-side-banner img')?.getAttribute('src'),
    brand:document.querySelector('.dq-brand-crest small')?.textContent||'',
    heading:document.querySelector('#dq-command-title')?.textContent||'',
    eyebrow:document.querySelector('.dq-command-heading>span')?.textContent||'',
    countdown:document.querySelector('[data-newyear-countdown]')?.textContent||'',
    target:document.querySelector('[data-newyear-countdown]')?.getAttribute('data-newyear-target')||''
  }));
  assert.equal(state.season,'newyear','the root carries the seasonal skin');
  assert.equal(state.layer,true,'the New Year pattern layer is mounted');
  assert.equal(state.card,true,'the New Year promise card is present');
  assert.ok(state.zLayer<state.zApp&&state.zApp<state.zOverlay,'the pattern paints behind the app content and below overlays');
  assert.match(state.cardBg,/newyear-pattern\.webp/,'the promise card keeps its seasonal background inside .dq-page-content');
  assert.ok(state.ellie.includes('ellie-newyear-welcome.webp'),'the hero Ellie uses the New Year art');
  assert.equal(state.side,'/art/ellie-newyear-welcome.webp','the side banner uses the New Year art');
  assert.equal(state.brand,'THE NEXT CHAPTER','the sidebar keeps its evergreen label');
  assert.equal(state.heading,'Command Center','the title keeps no New Year prefix');
  assert.equal(state.eyebrow,'DIPLOMA QUEST','the scene eyebrow no longer repeats the season');
  assert.equal(state.target,'2027-01-01T05:00:00.000Z','the countdown targets New York midnight');
  assert.match(state.countdown,/\d+d \d{2}:\d{2}:\d{2}/,'the New Year countdown ticks from the server target');
  const ctaContrast=await page.evaluate(()=>{
    const rgb=str=>(str.match(/[\d.]+/g)||[]).slice(0,3).map(Number);
    const lum=([r,g,b])=>{const f=v=>{v/=255;return v<=.03928?v/12.92:Math.pow((v+.055)/1.055,2.4)};return .2126*f(r)+.7152*f(g)+.0722*f(b)};
    const ratio=(a,b)=>{const l1=lum(a),l2=lum(b);return (Math.max(l1,l2)+.05)/(Math.min(l1,l2)+.05)};
    const el=document.querySelector('.dq-command-primary');
    const s=getComputedStyle(el);
    const stops=[...s.backgroundImage.matchAll(/rgb\((\d+),\s*(\d+),\s*(\d+)\)/g)].map(m=>[Number(m[1]),Number(m[2]),Number(m[3])]);
    const min=color=>Math.min(...stops.map(stop=>ratio(rgb(color),stop)));
    return {stops:stops.length,label:min(s.color),sub:min(getComputedStyle(el.querySelector('small')).color)};
  });
  assert.ok(ctaContrast.stops>=2,'the New Year CTA paints its gradient');
  assert.ok(ctaContrast.label>=4.5,`the New Year CTA label clears 4.5:1 (min ${ctaContrast.label.toFixed(2)}:1)`);
  assert.ok(ctaContrast.sub>=4.5,`the New Year CTA subtitle clears 4.5:1 (min ${ctaContrast.sub.toFixed(2)}:1)`);
  assert.ok(await page.getByRole('button',{name:/make today's promise/i}).isVisible());
  const decoded=await page.evaluate(async()=>{
    const images=['/art/ellie-newyear-welcome.webp','/art/ellie-newyear-guide.webp','/art/ellie-newyear-thinking.webp','/art/ellie-newyear-celebrate.webp','/art/ellie-newyear-encourage.webp','/art/ellie-newyear-master.webp','/art/newyear-pattern.webp'];
    return Promise.all(images.map(async src=>{const image=new Image();image.src=src;await image.decode();return image.naturalWidth>0;}));
  });
  assert.ok(decoded.every(Boolean),'all New Year art decodes in Chromium');
  await page.screenshot({path:join(tmpdir(),`dq-newyear-${process.pid}-desktop.png`),fullPage:true});

  await page.getByRole('button',{name:/make today's promise/i}).click();
  const dialog=page.getByRole('dialog',{name:"New Year's promise!"});
  await dialog.waitFor();
  assert.match(await dialog.innerText(),/New Year|promise/i);
  await page.getByRole('button',{name:'Continue adventure'}).click();
  await page.getByText(/Today's promise is open:/i).waitFor();
  await page.locator('[data-nav="quests"]').first().click();
  await page.getByRole('heading',{name:'Quest Board'}).waitFor();
  assert.ok(await page.locator('.dq-newyear-notice').isVisible());
  assert.match(await page.locator('.dq-scene-eyebrow').innerText(),/FRESH START|NEW YEAR/,'the Quest Board keeps its seasonal eyebrow (the dashboard duplicate is gone)');
  await page.locator('[data-nav="import"]').first().click();
  await page.getByRole('heading',{name:'Records & Evidence'}).waitFor();
  const csv=page.locator('textarea[name="csv"]');
  const draft='course_code,status,grade\nTEST,completed,A';
  await csv.fill(draft);
  await page.route('**/api/newyear',route=>route.fulfill({
    status:200,
    contentType:'application/json',
    body:JSON.stringify({...boot.newyear,day:'2026-12-30',promise:{...boot.newyear.promise,claimed:false,opened:1,available:true}})
  }));
  const [poll]=await Promise.all([
    page.waitForResponse(response=>response.url().endsWith('/api/newyear')),
    page.evaluate(()=>document.dispatchEvent(new Event('visibilitychange')))
  ]);
  assert.equal(poll.status(),200);
  await page.evaluate(()=>new Promise(resolve=>setTimeout(resolve,100)));
  assert.equal(await csv.inputValue(),draft,'New Year polling keeps an unsaved form and its inputs');
  await page.unroute('**/api/newyear');
  assert.deepEqual(errors,[],'no runtime errors on the New Year dashboard');

  const mobile=await context.newPage();
  await mobile.setViewportSize({width:390,height:844});
  await mobile.goto(`${base}/?web=1`,{waitUntil:'networkidle'});
  await mobile.getByRole('heading',{name:'Command Center'}).waitFor();
  const mobileState=await mobile.evaluate(()=>({
    overflow:document.documentElement.scrollWidth-window.innerWidth,
    card:!!document.querySelector('.dq-newyear-card'),
    layer:!!document.querySelector('.dq-newyear-layer')
  }));
  assert.equal(mobileState.overflow,0,'the New Year dashboard never scrolls sideways at 390px');
  assert.equal(mobileState.card,true);
  assert.equal(mobileState.layer,true);
  // V11: at phone distance no visible pixel label drops below the 8px floor.
  const tinyPixel=await mobile.evaluate(()=>[...document.querySelectorAll('*')].filter(el=>{
    const s=getComputedStyle(el);
    if(!el.getClientRects().length||s.display==='none'||s.visibility==='hidden')return false;
    return /Press Start/i.test(s.fontFamily)&&parseFloat(s.fontSize)<8;
  }).map(el=>(el.className||el.tagName).toString()));
  assert.deepEqual(tinyPixel,[],'no visible pixel label sits below the 8px phone floor');
  await mobile.screenshot({path:join(tmpdir(),`dq-newyear-${process.pid}-mobile.png`),fullPage:true});
  const lock=await context.newPage();
  await lock.goto(`${base}/lock/`,{waitUntil:'networkidle'});
  await lock.waitForFunction(()=>document.querySelector('[data-days]').textContent!=='---');
  assert.equal(await lock.evaluate(()=>document.documentElement.dataset.season),'newyear','the lock surface carries the seasonal skin');
  assert.equal(await lock.locator('.lock-mark').getAttribute('src'),'/art/ellie-newyear-welcome.webp','the lock mark wears the New Year headband');
  await lock.close();

  const landingContext=await browser.newContext({viewport:{width:1280,height:900},deviceScaleFactor:1});
  const landing=await landingContext.newPage();
  await landing.goto(`${base}/`,{waitUntil:'networkidle'});
  await landing.waitForFunction(()=>document.documentElement.dataset.season==='newyear');
  assert.match(await landing.locator('#entry-title').innerText(),/A NEW YEAR/i);
  assert.ok(await landing.locator('.dq-newyear-layer').count()===1,'the landing page gets the New Year layer');
  await landingContext.close();

  // The Game Master gets the seasonal card without a promise to make.
  const gmContext=await browser.newContext({viewport:{width:1280,height:900},deviceScaleFactor:1});
  const [gmName,gmValue]=admin.cookie.split('=');
  await gmContext.addCookies([{name:gmName,value:gmValue,url:base,httpOnly:true}]);
  const gmPage=await gmContext.newPage();
  await gmPage.goto(`${base}/?web=1`,{waitUntil:'networkidle'});
  await gmPage.locator('.dq-newyear-card').waitFor();
  assert.match(await gmPage.locator('.dq-newyear-card').innerText(),/NEW YEAR MODE/,'the Game Master sees the New Year card');
  assert.equal(await gmPage.getByRole('button',{name:/make today's promise/i}).count(),0,'the Game Master gets the theme, not a player promise');
  await gmContext.close();

  assert.equal(serverErrors,'','the server wrote no unexpected stderr');
  console.log('New Year browser checks passed: seasonal skin, pattern, New Year Ellie, daily promise claim, quest copy and 390px layout.');
} finally {
  await browser?.close();
  srv.kill();
  await sleep(100);
  rmSync(data,{recursive:true,force:true});
}
