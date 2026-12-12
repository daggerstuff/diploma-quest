import fs,{mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {setTimeout as sleep} from 'node:timers/promises';
import {strict as assert} from 'node:assert';
import {DatabaseSync} from 'node:sqlite';
import {chromium} from 'playwright-core';
import {startServer,waitFor} from './testkit.mjs';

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
  // One real activity row so Recent Progress has something to humanize.
  await request('POST','focus',{preset:'classic'},player.cookie);
  // Three module days plus today's focus: four study days, but only one focus day. The
  // weekly vault must count the mixed days exactly as the server does.
  const boot=(await request('GET','bootstrap',undefined,player.cookie)).json;
  const db=new DatabaseSync(join(data,'quest.sqlite'));
  const playerId=(await waitFor(()=>db.prepare('SELECT id FROM players LIMIT 1').get(),'player row')).id;
  const otherDays=[0,1,2,3,4,5,6].map(offset=>{const day=new Date(boot.week+'T12:00:00Z');day.setUTCDate(day.getUTCDate()+offset);return day.toISOString().slice(0,10)}).filter(day=>day!==boot.today).slice(0,3);
  const insertActivity=db.prepare('INSERT INTO activity(id,player_id,kind,ref,xp,coins,week,created) VALUES(?,?,?,?,?,?,?,?)');
  otherDays.forEach((day,index)=>insertActivity.run(`mixed-day-${index}`,playerId,'module',`HS002::${index}`,40,0,boot.week,`${day}T12:00:00Z`));
  db.close();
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
      // The bar keeps four primary destinations plus a More sheet: every destination is
      // reachable without scrolling the bar sideways, and each control keeps a thumb target.
      const bar=await page.locator('.dq-adventure .nav:not(.nav-more-toggle)').evaluateAll(items=>items.filter(el=>getComputedStyle(el).display!=='none').map(el=>{
        const rect=el.getBoundingClientRect(),parent=el.parentElement.getBoundingClientRect();
        return {id:el.dataset.nav,inside:rect.left>=parent.left-2&&rect.right<=parent.right+2,width:Math.round(rect.width)};
      }));
      assert.ok(bar.length>=4,`The phone bar keeps four primary destinations (${bar.length})`);
      for(const tab of bar)assert.ok(tab.inside&&tab.width>=44,`${tab.id} stays whole and tappable (${JSON.stringify(tab)})`);
      const more=page.getByRole('button',{name:'More',exact:true});
      assert.ok(await more.isVisible(),'The phone bar exposes the More sheet');
      await more.click();
      assert.equal(await more.getAttribute('aria-expanded'),'true','More reports its open state');
      const overflow=await page.locator('.nav-more .nav-more-item').evaluateAll(items=>items.filter(el=>el.offsetParent!==null).map(el=>el.dataset.nav));
      assert.deepEqual(overflow.sort(),['import','shop'],`The More sheet carries the remaining destinations (${overflow.join(',')})`);
      const reached=[...new Set([...bar.map(t=>t.id),...overflow,'profile'])].sort();
      assert.deepEqual(reached,['arcade','dashboard','import','map','profile','quests','shop'],'Every player destination is reachable without horizontal scrolling');
      await page.keyboard.press('Escape');
      assert.equal(await more.getAttribute('aria-expanded'),'false','Escape closes the More sheet');
    }
    const clipped=await page.evaluate(()=>['.dq-progress-measure','.dq-progress-measure small','.dq-progress-identity p'].map(sel=>{const el=document.querySelector(sel);return el?{sel,scroll:el.scrollWidth,client:el.clientWidth}:null}).filter(Boolean));
    for(const el of clipped)assert.ok(el.scroll<=el.client+1,`${el.sel} is not clipped at ${viewport.width} (${JSON.stringify(el)})`);
    const recent=await page.locator('.dq-activity-entry > div:nth-child(2) > span').allInnerTexts();
    assert.ok(recent.length>=1,'the seeded focus session appears in Recent Progress');
    for(const text of recent)assert.doesNotMatch(text,/[#]|::/,`Recent Progress shows a human label, not a raw ref (${text})`);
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
    assert.match(await page.locator('.quest-progress strong').innerText(),/^4 of 4 study days$/,'mixed study days count toward the vault');
    assert.ok(await page.getByRole('button',{name:'Open weekly vault'}).isEnabled(),'four mixed study days unlock the vault button');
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
    await page.locator('.dq-version-chip').scrollIntoViewIfNeeded();
    const chipBox=await page.locator('.dq-version-chip').evaluate(el=>{const r=el.getBoundingClientRect();const overlaps=[...document.querySelectorAll('.dq-rpg-panel,.dq-scene,.dq-topbar')].some(p=>{const q=p.getBoundingClientRect();return r.left<q.right&&r.right>q.left&&r.top<q.bottom&&r.bottom>q.top});return {left:r.left,right:r.right,footer:!!el.closest('.footer'),overlaps}});
    assert.ok(chipBox.footer,'the version chip sits in the page footer, not over the content');
    assert.ok(chipBox.left>=0&&chipBox.right<=viewport.width+1,`the version chip stays inside the page at ${viewport.width}`);
    assert.equal(chipBox.overlaps,false,`the version chip never covers content at ${viewport.width}`);
    assert.deepEqual(errors,[],`Runtime errors at ${viewport.width}`);
    await page.close();
  }
  console.log('Command Center desktop/mobile browser checks passed; Ellie, game controls, and navigation are functional.');
} finally {
  await browser?.close();
  srv.kill();
  rmSync(data,{recursive:true,force:true});
}


