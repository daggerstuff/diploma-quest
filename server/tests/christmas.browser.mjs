import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {setTimeout as sleep} from 'node:timers/promises';
import {strict as assert} from 'node:assert';
import {chromium} from 'playwright-core';
import {startServer} from './testkit.mjs';

const data=mkdtempSync(join(tmpdir(),'dq-christmas-browser-'));
let serverErrors='';
const srv=await startServer(null,{port:Number(process.env.DQ_BROWSER_PORT||18785),tmp:data,args:['--import','./tests/christmas-clock.mjs'],env:{HOST:'127.0.0.1',DQ_TEST_INSTANT:'2026-12-22T17:00:00Z',DQ_QUIET_START:'0',DQ_QUIET_END:'0'},onOutput:(s,which)=>{if(which==='stderr')serverErrors+=s}});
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
  assert.equal(boot.christmas?.active,true,'Christmas Mode rides bootstrap on Dec 22');
  assert.equal(boot.christmas.cracker.available,true,'the player has a cracker to open');
  const countdown=(await request('GET','countdown',undefined,player.cookie)).json;
  assert.equal(countdown.christmas?.active,true,'the public countdown also carries the season');

  const chrome=process.env.CHROME_PATH;
  assert.ok(chrome,'CHROME_PATH is required for browser verification');
  browser=await chromium.launch({headless:true,executablePath:chrome,args:['--no-sandbox']});
  const context=await browser.newContext({viewport:{width:1280,height:900},deviceScaleFactor:1});
  const [cookieName,cookieValue]=player.cookie.split('=');
  await context.addCookies([{name:cookieName,value:cookieValue,url:base,httpOnly:true}]);
  const page=await context.newPage();
  const errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  await page.goto(`${base}/?web=1`,{waitUntil:'networkidle'});
  await page.getByRole('heading',{name:'Command Center'}).waitFor();
  const state=await page.evaluate(()=>({
    season:document.documentElement.dataset.season,
    snow:!!document.querySelector('.dq-snow-layer'),
    card:!!document.querySelector('.dq-christmas-card'),
    zSnow:Number(getComputedStyle(document.querySelector('.dq-snow-layer')).zIndex),
    zApp:Number(getComputedStyle(document.querySelector('#app')).zIndex),
    zOverlay:Number(getComputedStyle(document.querySelector('#overlay')).zIndex),
    cardBg:getComputedStyle(document.querySelector('.dq-christmas-card')).backgroundImage,
    ellie:getComputedStyle(document.querySelector('.dq-command-ellie .dq-ellie-character')).backgroundImage,
    side:document.querySelector('.dq-side-banner img')?.getAttribute('src'),
    brand:document.querySelector('.dq-brand-crest small')?.textContent||'',
    heading:document.querySelector('#dq-command-title')?.textContent||'',
    eyebrow:document.querySelector('.dq-command-heading>span')?.textContent||'',
    chip:document.querySelector('.dq-christmas-chip')?.textContent||''
  }));
  assert.equal(state.season,'christmas','the root carries the seasonal skin');
  assert.equal(state.snow,true,'the snow overlay is mounted');
  assert.equal(state.card,true,'the Christmas cracker card is present');
  assert.ok(state.zSnow>state.zApp&&state.zSnow<state.zOverlay,'snow paints above the app and below overlays');
  assert.match(state.cardBg,/snow-pattern\.webp/,'the cracker card keeps its seasonal background inside .dq-page-content');
  assert.ok(state.ellie.includes('ellie-christmas-welcome.webp'),'the hero Ellie uses the Santa-hat art');
  assert.equal(state.side,'/art/ellie-christmas-welcome.webp','the side banner uses the Santa-hat art');
  // V3: two seasonal accents only - the hero scene (with Ellie's nook) and the
  // cracker card. The chip, the duplicated scene eyebrow, the sidebar greeting and
  // the title prefix are gone.
  assert.equal(state.chip,'','the top bar carries no Christmas Mode chip');
  assert.equal(state.brand,'THE NEXT CHAPTER','the sidebar keeps its evergreen label');
  assert.equal(state.heading,'Command Center','the title keeps no Christmas prefix');
  assert.equal(state.eyebrow,'DIPLOMA QUEST','the scene eyebrow no longer repeats the season');
  assert.ok(await page.getByRole('button',{name:/pull today's cracker/i}).isVisible());
  const decoded=await page.evaluate(async()=>{
    const images=['/art/ellie-christmas-welcome.webp','/art/ellie-christmas-guide.webp','/art/ellie-christmas-thinking.webp','/art/ellie-christmas-celebrate.webp','/art/ellie-christmas-encourage.webp','/art/ellie-christmas-master.webp','/art/snow-pattern.webp'];
    return Promise.all(images.map(async src=>{const image=new Image();image.src=src;await image.decode();return image.naturalWidth>0;}));
  });
  assert.ok(decoded.every(Boolean),'all Christmas art decodes in Chromium');
  await page.screenshot({path:join(tmpdir(),`dq-christmas-${process.pid}-desktop.png`),fullPage:true});

  await page.getByRole('button',{name:/pull today's cracker/i}).click();
  const dialog=page.getByRole('dialog',{name:'Christmas cracker!'});
  await dialog.waitFor();
  assert.match(await dialog.innerText(),/Christmas cracker/i);
  await page.getByRole('button',{name:'Continue adventure'}).click();
  await page.getByText(/Today's cracker is open:/i).waitFor();
  await page.locator('[data-nav="quests"]').first().click();
  await page.getByRole('heading',{name:'Quest Board'}).waitFor();
  assert.ok(await page.locator('.dq-christmas-notice').isVisible());
  assert.match(await page.locator('.dq-scene-eyebrow').innerText(),/CHRISTMAS/,'the Quest Board keeps its seasonal eyebrow (the dashboard duplicate is gone)');
  await page.locator('[data-nav="import"]').first().click();
  await page.getByRole('heading',{name:'Records & Evidence'}).waitFor();
  const csv=page.locator('textarea[name="csv"]');
  const draft='course_code,status,grade\nTEST,completed,A';
  await csv.fill(draft);
  await page.route('**/api/christmas',route=>route.fulfill({
    status:200,
    contentType:'application/json',
    body:JSON.stringify({...boot.christmas,day:'2026-12-23',cracker:{...boot.christmas.cracker,claimed:false,opened:1,available:true}})
  }));
  const [poll]=await Promise.all([
    page.waitForResponse(response=>response.url().endsWith('/api/christmas')),
    page.evaluate(()=>document.dispatchEvent(new Event('visibilitychange')))
  ]);
  assert.equal(poll.status(),200);
  await page.evaluate(()=>new Promise(resolve=>setTimeout(resolve,100)));
  assert.equal(await csv.inputValue(),draft,'Christmas polling keeps an unsaved form and its inputs');
  await page.unroute('**/api/christmas');
  assert.deepEqual(errors,[],'no runtime errors on the Christmas dashboard');

  const mobile=await context.newPage();
  await mobile.setViewportSize({width:390,height:844});
  await mobile.goto(`${base}/?web=1`,{waitUntil:'networkidle'});
  await mobile.getByRole('heading',{name:'Command Center'}).waitFor();
  const mobileState=await mobile.evaluate(()=>({
    overflow:document.documentElement.scrollWidth-window.innerWidth,
    card:!!document.querySelector('.dq-christmas-card'),
    snow:!!document.querySelector('.dq-snow-layer'),
    chipCount:document.querySelectorAll('.dq-christmas-chip').length
  }));
  assert.equal(mobileState.overflow,0,'the Christmas dashboard never scrolls sideways at 390px');
  assert.equal(mobileState.card,true);
  assert.equal(mobileState.snow,true);
  assert.equal(mobileState.chipCount,0,'the chip is removed at every width, not just hidden');
  // V11: at phone distance no visible pixel label drops below the 8px floor.
  const tinyPixel=await mobile.evaluate(()=>[...document.querySelectorAll('*')].filter(el=>{
    const s=getComputedStyle(el);
    if(!el.getClientRects().length||s.display==='none'||s.visibility==='hidden')return false;
    return /Press Start/i.test(s.fontFamily)&&parseFloat(s.fontSize)<8;
  }).map(el=>(el.className||el.tagName).toString()));
  assert.deepEqual(tinyPixel,[],'no visible pixel label sits below the 8px phone floor');
  await mobile.screenshot({path:join(tmpdir(),`dq-christmas-${process.pid}-mobile.png`),fullPage:true});
  const lock=await context.newPage();
  await lock.goto(`${base}/lock/`,{waitUntil:'networkidle'});
  await lock.waitForFunction(()=>document.querySelector('[data-days]').textContent!=='---');
  assert.equal(await lock.evaluate(()=>document.documentElement.dataset.season),'christmas','the lock surface carries the seasonal skin');
  assert.equal(await lock.locator('.lock-mark').getAttribute('src'),'/art/ellie-christmas-welcome.webp','the lock mark wears the Santa hat');
  await lock.close();

  const landingContext=await browser.newContext({viewport:{width:1280,height:900},deviceScaleFactor:1});
  const landing=await landingContext.newPage();
  await landing.goto(`${base}/`,{waitUntil:'networkidle'});
  await landing.waitForFunction(()=>document.documentElement.dataset.season==='christmas');
  assert.match(await landing.locator('#entry-title').innerText(),/COZY CHRISTMAS/i);
  assert.ok(await landing.locator('.dq-snow-layer').count()===1,'the landing page gets the snow layer');
  await landingContext.close();

  assert.equal(serverErrors,'','the server wrote no unexpected stderr');
  console.log('Christmas browser checks passed: seasonal skin, snow, Santa Ellie, daily cracker claim, quest copy and 390px layout.');
} finally {
  await browser?.close();
  srv.kill();
  await sleep(100);
  rmSync(data,{recursive:true,force:true});
}
