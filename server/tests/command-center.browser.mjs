import fs,{mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {setTimeout as sleep} from 'node:timers/promises';
import {strict as assert} from 'node:assert';
import {chromium} from 'playwright-core';
import {startServer} from './testkit.mjs';

const data=mkdtempSync(join(tmpdir(),'dq-browser-'));
const apkDir=join(data,'empty-apk');fs.mkdirSync(apkDir,{recursive:true});
let serverErrors='';
const srv=await startServer(null,{port:Number(process.env.DQ_BROWSER_PORT||18783),tmp:data,args:['--import','./tests/ordinary-day-clock.mjs'],env:{HOST:'127.0.0.1',DQ_APK_DIR:apkDir,DQ_LOCK_DOMAIN:'locks.example.test'},onOutput:(s,which)=>{if(which==='stderr')serverErrors+=s}});
const base=srv.base;

async function request(method,path,payload,cookie){
  const response=await fetch(`${base}/api/${path}`,{
    method,headers:{...(payload?{'Content-Type':'application/json'}:{}),...(cookie?{Cookie:cookie}:{})},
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
  const birthday=(await request('GET','birthday',undefined,player.cookie)).json;
  if(birthday.eligible)await request('POST','birthday/dismiss',{eventId:birthday.eventId},player.cookie);

  const chrome=process.env.CHROME_PATH;
  assert.ok(chrome,'CHROME_PATH is required for browser verification');
  browser=await chromium.launch({headless:true,executablePath:chrome,args:['--no-sandbox']});
  const masterArt=await fetch(`${base}/art/ellie-master.webp`);
  assert.equal(masterArt.status,200,'Canonical Ellie master art is served');
  assert.ok((masterArt.headers.get('content-type')||'').includes('image/webp'));
  assert.ok((await masterArt.arrayBuffer()).byteLength>5000,'Canonical Ellie artwork is a real image, not an empty placeholder');
  const styleText=await (await fetch(`${base}/style.css`)).text();
  assert.ok(styleText.includes('ellie-welcome.webp'));
  assert.ok(!['welcome','guide','thinking','celebrate','encourage'].some(mood=>styleText.includes(`/art/ellie-${mood}.svg`)),'Patched expression composites are retired');
  // The Ellie name plate straddles the bubble's top border; its bottom edge must
  // never reach the message text (it covered the first line at phone widths).
  async function assertNamePlateClearsMessage(page,label){
    const guides=await page.evaluate(()=>[...document.querySelectorAll('.dq-command-ellie,.dq-scene-ellie')].map(guide=>{
      const name=guide.querySelector('.dq-ellie-name');
      const text=guide.querySelector('.dq-ellie-dialogue p');
      const plate=name.getBoundingClientRect(),message=text.getBoundingClientRect();
      return {gap:+(message.top-plate.bottom).toFixed(1),name:name.textContent.trim()};
    }));
    assert.ok(guides.length>0,`${label}: Ellie guide is rendered`);
    for(const guide of guides)assert.ok(guide.gap>=-0.5,`${label}: Ellie name plate covers the message (${JSON.stringify(guide)})`);
  }
  for(const viewport of [{width:1440,height:900},{width:390,height:844},{width:320,height:740}]){
    const page=await browser.newPage({viewport,deviceScaleFactor:1});
    const [cookieName,cookieValue]=player.cookie.split('=');
    await page.context().addCookies([{name:cookieName,value:cookieValue,url:base,httpOnly:true}]);
    const errors=[];
    page.on('pageerror',error=>errors.push(error.message));
    await page.goto(`${base}/?web=1`,{waitUntil:'networkidle'});
    await page.getByRole('heading',{name:'Command Center'}).waitFor();
    await assertNamePlateClearsMessage(page,`Command Center at ${viewport.width}`);
    const decoded = await page.evaluate(async () => {
      const states = ['master','welcome','guide','thinking','celebrate','encourage'];
      return Promise.all(states.map(async state => {
        const image = new Image(); image.src = `/art/ellie-${state}.webp`;
        await image.decode(); return image.naturalWidth > 100;
      }));
    });
    assert.ok(decoded.every(Boolean),'All shipped Ellie images decode in Chromium');

    assert.equal(await page.locator('.dq-rpg-panel').count(),3);
    assert.equal(await page.locator('.dq-ellie-character').count(),1);
    assert.ok(await page.getByRole('button',{name:/start study session/i}).isVisible());
    assert.ok(await page.locator('.dq-rank-medallion').isVisible());
    assert.ok(await page.locator('.dq-treasure-picture').isVisible());
    const sizes=await page.evaluate(()=>({
      document:document.documentElement.scrollWidth,
      viewport:window.innerWidth,
      art:getComputedStyle(document.querySelector('.dq-ellie-character')).backgroundImage,
      frame:getComputedStyle(document.querySelector('.dq-rpg-panel')).borderImageSource,
    }));
    assert.ok(sizes.document<=sizes.viewport+2,`Horizontal overflow at ${viewport.width}: ${JSON.stringify(sizes)}`);
    if(viewport.width<700){
      const visibleTabs=await page.locator('.dq-adventure .nav').evaluateAll(items=>items.filter(el=>{
        const rect=el.getBoundingClientRect(),parent=el.parentElement.getBoundingClientRect();
        return rect.left>=parent.left-2&&rect.right<=parent.right+2;
      }).length);
      const minimumTabs=viewport.width<360?1:2;
      assert.ok(visibleTabs>=minimumTabs,`Mobile navigation must expose ${minimumTabs} complete destinations before scrolling; only ${visibleTabs} visible`);
    }
    assert.ok(sizes.art.includes('ellie-welcome.webp'),'Ellie uses canonical master artwork');
    assert.match(sizes.frame,/rpg-frame\.svg/,'Themed nine-slice frame should render');
    assert.equal(await page.locator('.dq-depth-far').count(),1,'Far room art layer is present');
    assert.equal(await page.locator('.dq-depth-near').count(),1,'Foreground props art layer is present');
    const visual = await page.evaluate(() => ({
      far: getComputedStyle(document.querySelector('.dq-depth-far')).backgroundImage,
      near: getComputedStyle(document.querySelector('.dq-depth-near')).backgroundImage,
      contrast: getComputedStyle(document.querySelector('.dq-ellie-dialogue')).color,
    }));
    assert.ok(visual.far.includes('command-center-far.svg'),'The far-layer image is in computed CSS');
    assert.ok(visual.near.includes('command-center-near.svg'),'The foreground image is in computed CSS');
    await page.emulateMedia({reducedMotion:'reduce'});
    const reducedMotion=await page.locator('.dq-ellie-character').evaluate(el=>getComputedStyle(el).animationName);
    assert.equal(reducedMotion,'none','Respect reduced-motion on Ellie');
    await page.emulateMedia({reducedMotion:'no-preference'});
    const welcome=page.locator('.dq-command-ellie');
    assert.equal(await welcome.getAttribute('data-ellie-state'),'welcome');
    assert.equal(await welcome.locator('.dq-ellie-character').count(),1);
    await page.getByRole('button',{name:'A tip from Ellie'}).click();
    assert.equal(await welcome.getAttribute('data-ellie-state'),'thinking');
    assert.ok((await welcome.locator('.dq-ellie-character').evaluate(el=>getComputedStyle(el).backgroundImage)).includes('ellie-thinking.webp'));
    assert.match(await welcome.locator('.dq-ellie-dialogue p').innerText(),/25 minutes/);
    const portraitAnimation=await welcome.locator('.dq-ellie-portrait').evaluate(el=>getComputedStyle(el).animationName);
    assert.match(portraitAnimation,/dq-ellie-guide/);
    await page.getByRole('button',{name:'Encourage me'}).click();
    assert.equal(await welcome.getAttribute('data-ellie-state'),'encourage');
    assert.ok((await welcome.locator('.dq-ellie-character').evaluate(el=>getComputedStyle(el).backgroundImage)).includes('ellie-encourage.webp'));
    await page.getByRole('button',{name:'Profile and settings'}).click();
    await page.getByRole('heading',{name:'Profile & Settings'}).waitFor();
    // The wallpaper link follows the deployment's lock host, not a baked-in domain.
    assert.equal(await page.locator('a.dq-lockscreen-link').getAttribute('href'),'https://locks.example.test/');
    const gallery=page.locator('.dq-ellie-gallery');
    assert.equal(await gallery.getAttribute('data-ellie-state'),'welcome');
    for(const state of ['guide','thinking','celebrate','encourage','welcome']){
      await page.locator(`[data-ellie-preview="${state}"]`).click();
      assert.equal(await gallery.getAttribute('data-ellie-state'),state);
      assert.ok((await gallery.locator('.dq-ellie-character').evaluate(el=>getComputedStyle(el).backgroundImage)).includes(`ellie-${state}.webp`));
      assert.equal(await page.locator(`[data-ellie-preview="${state}"]`).getAttribute('aria-pressed'),'true');
    }
    await page.locator('[data-nav="dashboard"]').first().click();
    await page.getByRole('heading',{name:'Command Center'}).waitFor();
    await page.screenshot({path:join(tmpdir(),`dq-command-center-${process.pid}-${viewport.width}.png`),fullPage:true});
    await page.getByRole('button',{name:/start study session/i}).click();
    await page.getByRole('heading',{name:'Quest Board'}).waitFor();
    await assertNamePlateClearsMessage(page,`Quest Board at ${viewport.width}`);
    assert.equal(await page.locator('.dq-scene-ellie').getAttribute('data-ellie-state'),'guide');
    assert.ok((await page.locator('.dq-scene-ellie .dq-ellie-character').evaluate(el=>getComputedStyle(el).backgroundImage)).includes('ellie-guide.webp'));
    if(viewport.width===1440){
      const funding=await request('POST','fund',{},admin.cookie);
      assert.equal(funding.json.ok,true);
      page.once('dialog',dialog=>dialog.accept());
      await page.getByRole('button',{name:'Record an offline session',exact:true}).click();
      await page.getByRole('dialog',{name:'Quest complete!'}).waitFor();
      assert.equal(await page.locator('.dq-celebration-ellie').getAttribute('data-ellie-state'),'celebrate');
      assert.ok((await page.locator('.dq-celebration-ellie .dq-ellie-character').evaluate(el=>getComputedStyle(el).backgroundImage)).includes('ellie-celebrate.webp'));
      assert.ok(await page.getByRole('img',{name:'Ellie celebrates your achievement'}).isVisible());
      const continueButton=page.getByRole('button',{name:'Continue adventure'});
      await continueButton.waitFor();
      assert.ok(await continueButton.evaluate(el=>el===document.activeElement),'Celebration receives keyboard focus');
      assert.equal(await page.locator('#app').evaluate(el=>el.inert),true,'Background is inert while celebrating');
      await page.keyboard.press('Tab');
      assert.ok(await continueButton.evaluate(el=>el===document.activeElement),'Tab stays in the dialog');
      await page.keyboard.press('Shift+Tab');
      assert.ok(await continueButton.evaluate(el=>el===document.activeElement),'Reverse Tab stays in the dialog');
      await page.keyboard.press('Escape');
      assert.equal(await page.getByRole('dialog',{name:'Quest complete!'}).count(),0,'Escape dismisses the celebration');
      assert.equal(await page.locator('#app').evaluate(el=>el.inert),false,'Background is interactive again');
      assert.ok(await page.locator('#app').evaluate(el=>el.contains(document.activeElement)),'Focus returns to the app');
    }
    const plain=await page.locator('.dq-version-chip').evaluate(el=>({text:el.innerText.trim(),icons:el.querySelectorAll('svg').length,link:el.tagName==='A',label:el.getAttribute('aria-label')}));
    assert.match(plain.text,/^v\d+\.\d+\.\d+$/,'the version chip renders without a published release');
    assert.equal(plain.icons,0,'an unread manifest must not claim up-to-date with a check icon');
    assert.equal(plain.link,false,'no download link without a published release');
    assert.ok(plain.label.includes('release info unavailable'),'the chip claims nothing it has not verified');
    assert.deepEqual(errors,[],`Runtime errors at ${viewport.width}`);
    await page.close();
  }
  console.log('Command Center desktop/mobile browser checks passed; Ellie, game controls, and navigation are functional.');
} finally {
  await browser?.close();
  srv.kill();
  rmSync(data,{recursive:true,force:true});
}


