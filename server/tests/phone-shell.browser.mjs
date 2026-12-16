import fs,{mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {setTimeout as sleep} from 'node:timers/promises';
import {strict as assert} from 'node:assert';
import {chromium} from 'playwright-core';
import {startServer} from './testkit.mjs';

const data=mkdtempSync(join(tmpdir(),'dq-shell-'));
// This test drives six viewports and every destination, so it raises the per-user API
// ceiling (throttling itself is covered by rate-limit.test.mjs).
// A crafted release outranks any shipped web version, so the corner chip must render as an
// update link instead of a plain marker - independent of checkout state, and without a fixture
// bump every time the web version moves.
const releaseDir=join(data,'apk');fs.mkdirSync(releaseDir,{recursive:true});
const fakeCommit='a'.repeat(40);
fs.writeFileSync(join(releaseDir,'release.json'),JSON.stringify({versionCode:999,versionName:'9.9.9',commit:fakeCommit,sha256:'b'.repeat(64)}));
fs.writeFileSync(join(releaseDir,`diploma-quest-signed-${fakeCommit.slice(0,12)}.apk`),'apk');
let serverErrors='';
const srv=await startServer(null,{port:Number(process.env.DQ_BROWSER_PORT||18784),tmp:data,args:['--import','./tests/ordinary-day-clock.mjs'],env:{HOST:'127.0.0.1',DQ_APK_DIR:releaseDir,DQ_API_RATE_PER_MIN:'100000'},onOutput:(s,which)=>{if(which==='stderr')serverErrors+=s}});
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
// Every destination in the phone tab bar, with the short label it renders there.
const phoneTabs=[['dashboard','Home'],['quests','Quests'],['arcade','Arcade'],['map','Worlds'],['shop','Vault'],['import','Records']];
const masterTabs=[...phoneTabs.filter(([id])=>id!=='arcade'),['master','Master'],['users','Users']];
async function open(browser,cookie,viewport,readySelector='.dq-adventure .sidebar'){
  const page=await browser.newPage({viewport,deviceScaleFactor:1});
  const [cookieName,cookieValue]=cookie.split('=');
  await page.context().addCookies([{name:cookieName,value:cookieValue,url:base,httpOnly:true}]);
  await page.goto(`${base}/?web=1`,{waitUntil:'domcontentloaded'});
  await page.locator(readySelector).waitFor();
  await page.evaluate(()=>document.fonts.ready.then(()=>true));
  return page;
}
const visibleTabs=page=>page.locator('.dq-adventure .nav').evaluateAll(items=>items
  .filter(el=>getComputedStyle(el).display!=='none')
  .map(el=>{
    const rect=el.getBoundingClientRect(),label=el.querySelector('.nav-label').getBoundingClientRect();
    return {id:el.dataset.nav,short:el.querySelector('.nav-compact').textContent,
      width:Math.round(rect.width),labelWidth:Math.round(label.width)};
  }));

let browser;
try{
  const admin=await request('POST','setup',{username:'master',password:'strong-password-1234'});
  const invite=(await request('POST','invite',{},admin.cookie)).json.invite;
  const player=await request('POST','register',{acceptPolicy:true,invite,name:'Tailer',username:'tailer',password:'player-strong-password'});
  const birthday=(await request('GET','birthday',undefined,player.cookie)).json;
  if(birthday.eligible)await request('POST','birthday/dismiss',{eventId:birthday.eventId},player.cookie);

  const chrome=process.env.CHROME_PATH;
  assert.ok(chrome,'CHROME_PATH is required for browser verification');
  browser=await chromium.launch({headless:true,executablePath:chrome,args:['--no-sandbox']});
  const intro=await open(browser,player.cookie,{width:320,height:740},'.avatar-stage');
  const originalAvatar=(await request('GET','bootstrap',undefined,player.cookie)).json.player.avatar;
  await intro.getByRole('button',{name:'Dragon avatar'}).click();
  await intro.getByRole('button',{name:'Sign out'}).click();
  const login=intro.locator('form[data-form="login"]');
  await login.locator('[name="username"]').fill('tailer');
  await login.locator('[name="password"]').fill('player-strong-password');
  await login.locator('[type="submit"]').click();
  await intro.locator('.avatar-stage').waitFor();
  const afterPicker=await intro.evaluate(async()=>await (await fetch('/api/bootstrap')).json());
  assert.equal(afterPicker.onboardingComplete,false);
  assert.equal(afterPicker.player.avatar,originalAvatar,'leaving the picker must not save a selection');
  assert.equal(await intro.locator('.avatar-choice[aria-pressed="true"]').getAttribute('data-pick-avatar'),originalAvatar);
  await intro.getByRole('button',{name:'Dragon avatar'}).click();
  await intro.getByRole('button',{name:/Continue with/}).click();
  const walkthrough=intro.getByRole('dialog');
  for(const name of ['Skip walkthrough','Sign out']){
    const button=walkthrough.getByRole('button',{name,exact:true});
    await button.waitFor({state:'visible'});
    const rect=await button.boundingBox();
    assert.ok(rect && rect.width>=44 && rect.height>=44,`${name} needs a 44px touch target`);
  }
  await intro.getByRole('dialog').getByRole('button',{name:'Sign out'}).click();
  await intro.locator('input[type="password"]').waitFor();
  await login.locator('[name="username"]').fill('tailer');
  await login.locator('[name="password"]').fill('player-strong-password');
  await login.locator('[type="submit"]').click();
  await intro.getByRole('button',{name:'Dragon avatar',pressed:true}).waitFor();
  await intro.reload();
  await intro.getByRole('button',{name:'Dragon avatar',pressed:true}).waitFor();
  await intro.close();
  player.cookie=(await request('POST','login',{username:'tailer',password:'player-strong-password'})).cookie;
  assert.equal((await request('GET','bootstrap',undefined,player.cookie)).json.onboardingComplete,false);
  await request('POST','onboarding/complete',{},player.cookie);

  for(const viewport of [{width:414,height:896},{width:390,height:844},{width:360,height:800},{width:320,height:740}]){
    const page=await open(browser,player.cookie,viewport);
    await page.getByRole('heading',{name:'Command Center'}).waitFor();
    const errors=[];
    page.on('pageerror',error=>errors.push(error.message));
    const bar=await page.locator('.dq-adventure .sidebar').evaluate(el=>{
      const rect=el.getBoundingClientRect(),style=getComputedStyle(el);
      return {position:style.position,zIndex:Number(style.zIndex),topBorder:style.borderTopWidth,
        left:Math.round(rect.left),right:Math.round(rect.right),top:Math.round(rect.top),bottom:Math.round(rect.bottom),
        height:Math.round(rect.height),overflowX:document.documentElement.scrollWidth-window.innerWidth};
    });
    assert.equal(bar.position,'fixed',`Phone navigation is a thumb-reach bar at ${viewport.width}`);
    assert.equal(bar.bottom,viewport.height,`Tab bar sits on the bottom edge at ${viewport.width}`);
    assert.equal(bar.left,0,`Tab bar spans the full width at ${viewport.width}`);
    assert.equal(bar.right,viewport.width,`Tab bar spans the full width at ${viewport.width}`);
    assert.ok(bar.top>viewport.height/2,`Tab bar is anchored at the bottom, not stacked above the page at ${viewport.width}`);
    assert.equal(bar.topBorder,'4px','Tab bar keeps the 4px frame border');
    assert.ok(bar.zIndex>=40,'Tab bar paints above page content');
    assert.equal(bar.overflowX,0,`No horizontal overflow at ${viewport.width}`);

    const tabs=(await visibleTabs(page)).filter(tab=>tab.id);
    assert.deepEqual(tabs.map(tab=>tab.id),['dashboard','quests','arcade','map'],`Primary phone tabs at ${viewport.width}`);
    assert.deepEqual(tabs.map(tab=>tab.short),['Home','Quests','Arcade','Worlds'],`Short labels at ${viewport.width}`);
    for(const tab of tabs){
      assert.equal(await page.getByRole('button',{name:tab.short,exact:true}).and(page.locator('.nav')).count(),1);
      assert.ok(tab.labelWidth<=tab.width,`Tab label "${tab.short}" is clipped at ${viewport.width} (${tab.labelWidth}>${tab.width})`);
      assert.ok(tab.width>=44,`Tab "${tab.short}" is too narrow to tap at ${viewport.width}`);
    }
    const more=page.getByRole('button',{name:'More',exact:true});
    assert.ok(await more.isVisible(),`The More sheet is reachable at ${viewport.width}`);
    await more.click();
    const extra=await page.locator('.nav-more .nav-more-item').evaluateAll(items=>items.filter(el=>el.offsetParent!==null).map(el=>({id:el.dataset.nav,text:el.innerText.trim()})));
    assert.deepEqual(extra.map(e=>e.id),['shop','import'],`Overflow destinations at ${viewport.width}`);
    assert.deepEqual(extra.map(e=>e.text),['Reward Vault','Records & Evidence'],`Overflow labels at ${viewport.width}`);
    await page.keyboard.press('Escape');

    // The HUD collapses to a single row: hero + level on the left, counters and controls on the right.
    const hud=await page.locator('.dq-topbar').evaluate(el=>{
      const rect=el.getBoundingClientRect();
      return {height:Math.round(rect.height),name:getComputedStyle(el.querySelector('.dq-player-sub')).display,
        level:getComputedStyle(el.querySelector('.dq-level')).display,
        coinWords:getComputedStyle(el.querySelector('.tag-word')).display,
        coinText:el.querySelector('.tag').innerText.replace(/\s+/g,' ').trim(),
        coinLabel:el.querySelector('.tag').getAttribute('aria-label')};
    });
    assert.ok(hud.height<=60,`Phone HUD stays a single compact row at ${viewport.width} (${hud.height}px)`);
    assert.equal(hud.name,'block','The level sits under the hero name on phones');
    assert.equal(hud.level,'none','The desktop level pill does not duplicate on phones');
    assert.equal(hud.coinWords,'none','Coin counters drop their words on phones');
    assert.match(hud.coinText,/^\d+$/,'Coin counters stay numeric');
    assert.equal(await page.getByRole('img',{name:/^\d+ study coins$/}).count(),1);
    assert.equal(await page.getByRole('img',{name:/^\d+ arcade coins$/}).count(),1);
    assert.ok(await page.locator('.dq-player-sub').evaluate(el=>el.scrollWidth<=el.clientWidth),'Rank fits the HUD');
    const wide=await page.locator('.dq-player').evaluate(player=>({overflowX:getComputedStyle(player).overflowX,hidden:player.scrollWidth>player.clientWidth,nameClipped:player.querySelector('.dq-player-name').scrollWidth>player.querySelector('.dq-player-name').clientWidth}));
    assert.ok(!wide.nameClipped,`Hero name must not be truncated at ${viewport.width}`);
    await page.locator('.dq-version-chip').scrollIntoViewIfNeeded();
    const chip=await page.locator('.dq-version-chip').evaluate(el=>{const r=el.getBoundingClientRect();return {text:el.innerText.trim(),tag:el.tagName,left:r.left,right:r.right,footer:!!el.closest('.footer'),href:el.getAttribute('href'),new:el.classList.contains('is-new')}});
    assert.match(chip.text,/^v\d+\.\d+\.\d+$/,'The footer version chip reads a version at '+viewport.width);
    assert.equal(chip.tag,'A','a newer release is published, so the chip links to its APK');
    assert.ok(chip.href.endsWith('diploma-quest-signed-aaaaaaaaaaaa.apk'),'the chip links to the published APK at '+viewport.width);
    assert.ok(chip.new,'the chip carries the update marker class');
    assert.ok(chip.footer,'The version chip lives in the page footer at '+viewport.width);
    assert.ok(chip.left>=0&&chip.right<=viewport.width+1,'The version chip stays inside the page at '+viewport.width);
    assert.equal(wide.overflowX,'hidden');
    assert.ok(!wide.hidden,`Rank and name must fit the player block at ${viewport.width}`);

    // The 36px HUD buttons keep a 44px thumb target through their invisible skirt.
    const targets=await page.evaluate(()=>[...document.querySelectorAll('.dq-hud-bell,.dq-hud-settings')].map(el=>{
      const rect=el.getBoundingClientRect(),skirt=getComputedStyle(el,'::after'),style=getComputedStyle(el);
      const inset=Math.abs(parseFloat(skirt.inset)||0);
      const bw=(parseFloat(style.borderLeftWidth)||0)+(parseFloat(style.borderRightWidth)||0);
      const bh=(parseFloat(style.borderTopWidth)||0)+(parseFloat(style.borderBottomWidth)||0);
      const left=Math.round(rect.left)-inset,right=Math.round(rect.right)+inset;
      return {label:el.getAttribute('aria-label'),width:Math.round(rect.width)-bw+inset*2,height:Math.round(rect.height)-bh+inset*2,left,right};
    }));
    for(const target of targets){
      assert.ok(target.width>=44&&target.height>=44,
        `${target.label} keeps a 44px thumb target (${target.width}x${target.height}) at ${viewport.width}`);
    }
    const [notes,settings]=targets;
    const overlap=Math.min(notes.right,settings.right)-Math.max(notes.left,settings.left);
    assert.ok(overlap<=0,`The quest notes and settings targets overlap by ${-overlap}px at ${viewport.width}`);

    // Content must not hide behind the fixed bar.
    const clearance=await page.evaluate(()=>{
      window.scrollTo(0,document.documentElement.scrollHeight);
      const main=getComputedStyle(document.querySelector('.main')).paddingBottom;
      const bar=document.querySelector('.dq-adventure .sidebar').getBoundingClientRect();
      const last=document.querySelector('.footer').getBoundingClientRect();
      return {pad:parseFloat(main),barHeight:Math.round(bar.height),gap:Math.round(bar.top-last.bottom)};
    });
    assert.ok(clearance.pad>=clearance.barHeight,`Page padding clears the tab bar at ${viewport.width}`);
    assert.ok(clearance.gap>=0,`Footer is not covered by the tab bar at ${viewport.width}`);
    await page.evaluate(()=>window.scrollTo(0,0));

    for(const [id,short] of phoneTabs){
      const rail=page.locator(`.dq-adventure .nav[data-nav="${id}"]`);
      if(await rail.isVisible())await rail.click();
      else{
        await page.getByRole('button',{name:'More',exact:true}).click();
        await page.locator(`#nav-more [data-nav="${id}"]`).click();
      }
      await page.waitForTimeout(120);
      const active=await page.locator('.dq-adventure .nav.active .nav-compact').textContent();
      assert.equal(active,short,`Tab "${short}" marks itself active`);
    }
    assert.deepEqual(errors,[],`Runtime errors at ${viewport.width}`);
    await page.close();
  }

  // The chip advertises an APK from the override directory: the download route must
  // serve those exact bytes, and /api/app-release must agree with bootstrap.
  {
    const boot=(await request('GET','bootstrap',undefined,player.cookie)).json.release;
    assert.equal(boot.published.versionCode,999,'bootstrap reads the crafted release');
    const appRelease=(await request('GET','app-release',undefined,player.cookie)).json;
    assert.equal(appRelease.versionCode,boot.published.versionCode,'app-release reads the same directory as bootstrap');
    const apk=await fetch(base+boot.published.downloadPath);
    assert.equal(apk.status,200,'the advertised APK actually downloads');
    assert.equal(apk.headers.get('content-type'),'application/vnd.android.package-archive');
    assert.equal(await apk.text(),'apk','the override file - not the checkout - is served');
  }

  // A phone held sideways is wider than the phone breakpoint yet only ~390px tall, and the
  // rail cannot reach its own destinations there: the shell follows the short screen instead.
  for(const viewport of [{width:740,height:360},{width:844,height:390}]){
    const page=await open(browser,player.cookie,viewport);
    await page.getByRole('heading',{name:'Command Center'}).waitFor();
    const landscape=await page.evaluate(()=>{
      const sidebar=document.querySelector('.dq-adventure .sidebar'),bar=sidebar.getBoundingClientRect();
      const hud=document.querySelector('.dq-topbar').getBoundingClientRect();
      const scene=document.querySelector('.dq-command-scene').getBoundingClientRect();
      const firstPanel=document.querySelector('.dq-page-content .panel, .dq-page-content .dq-rpg-panel');
      return {position:getComputedStyle(sidebar).position,
        left:Math.round(bar.left),right:Math.round(bar.right),top:Math.round(bar.top),bottom:Math.round(bar.bottom),
        hud:Math.round(hud.height),sceneBottom:Math.round(scene.bottom),
        firstPanelTop:firstPanel?Math.round(firstPanel.getBoundingClientRect().top):null,
        overflowX:document.documentElement.scrollWidth-window.innerWidth};
    });
    const where=`${viewport.width}x${viewport.height}`;
    assert.equal(landscape.position,'fixed',`Landscape navigation is a thumb-reach bar at ${where}`);
    assert.equal(landscape.bottom,viewport.height,`Landscape tab bar sits on the bottom edge at ${where}`);
    assert.equal(landscape.left,0,`Landscape tab bar spans the full width at ${where}`);
    assert.equal(landscape.right,viewport.width,`Landscape tab bar spans the full width at ${where}`);
    assert.ok(landscape.top>viewport.height/2,`Landscape tab bar is anchored at the bottom at ${where}`);
    assert.ok(landscape.hud<=60,`Landscape HUD stays one compact row at ${where} (${landscape.hud}px)`);
    assert.ok(landscape.sceneBottom<=landscape.top,`The hero scene stays clear of the fixed tab bar at ${where} (${landscape.sceneBottom}px vs bar at ${landscape.top}px)`);
    assert.ok(landscape.firstPanelTop!=null,`A first panel exists at ${where}`);
    assert.ok(landscape.firstPanelTop<landscape.top,`The first panel clears the fixed tab bar at ${where} (${landscape.firstPanelTop}px vs bar at ${landscape.top}px)`);
    assert.equal(landscape.overflowX,0,`No horizontal overflow at ${where}`);
    for(const tab of await visibleTabs(page)){
      assert.ok(tab.labelWidth<=tab.width,`Landscape tab "${tab.short}" is clipped at ${where}`);
      assert.ok(tab.width>=44,`Landscape tab "${tab.short}" is too narrow to tap at ${where}`);
    }
    await page.close();
  }

  // Profile is the HUD gear on phones (as on Android), and it carries the account actions the
  // sidebar footer used to hold - otherwise a phone cannot sign out at all. Each pass signs in
  // again, because signing out revokes the session the next pass would need.
  for(const viewport of [{width:390,height:844},{width:320,height:740}]){
    const session=await request('POST','login',{username:'tailer',password:'player-strong-password'});
    const page=await open(browser,session.cookie,viewport);
    await page.getByRole('heading',{name:'Command Center'}).waitFor();
    const gear=page.getByRole('button',{name:'Profile and settings'});
    await gear.click();
    await page.getByRole('heading',{name:'Profile & Settings'}).waitFor();
    assert.equal(await gear.getAttribute('aria-current'),'page','The gear reflects the profile screen');
    // Privacy, notes and session fold by default so the phone profile is not a 4,700px scroll.
    await page.locator('.dq-fold > summary').filter({hasText:'Session'}).click();
    const panel=page.locator('.dq-session-panel');
    assert.equal(await panel.count(),1,'Profile exposes the session panel on phones');
    assert.ok((await panel.innerText()).includes('Sign out'));
    await panel.getByRole('button',{name:'Sign out'}).click();
    // Scope to the sign-in form: the profile screen's own password fields are still in
    // the DOM for a tick, so a bare input[type=password] locator is ambiguous.
    await page.locator('form[data-form="login"] input[type="password"]').waitFor();
    await page.close();
  }

  // The Game Master gets two extra destinations; they must still fit the bar, portrait or sideways.
  for(const viewport of [{width:390,height:844},{width:740,height:360}]){
    const master=await open(browser,admin.cookie,viewport);
    await sleep(400);
    const masterBar=await visibleTabs(master);
    const where=`${viewport.width}x${viewport.height}`;
    assert.deepEqual(masterBar.map(tab=>tab.id).filter(Boolean),['dashboard','quests','map'],`Game Master primary tab set at ${where}`);
    for(const tab of masterBar.filter(t=>t.id)){
      assert.ok(tab.labelWidth<=tab.width,`Master tab "${tab.short}" is clipped at ${where}`);
      assert.ok(tab.width>=44,`Master tab "${tab.short}" is too narrow to tap at ${where}`);
    }
    const more=master.getByRole('button',{name:'More',exact:true});
    assert.ok(await more.isVisible(),`The Game Master bar keeps the More sheet at ${where}`);
    await more.click();
    const extra=await master.locator('.nav-more .nav-more-item').evaluateAll(items=>items.filter(el=>el.offsetParent!==null).map(el=>el.dataset.nav));
    assert.deepEqual(extra.sort(),['import','master','shop','users'],`Every Game Master destination is in the More sheet at ${where}`);
    await master.close();
  }

  // Between the phone breakpoint and a wide desktop the rail leaves too little room for the
  // desktop HUD: the row used to run past the clipped edge of .main, which hid the notes and
  // settings buttons. Those widths share the phone HUD, and every control stays on screen.
  for(const viewport of [{width:701,height:900},{width:768,height:1024},{width:900,height:800},{width:1024,height:768}]){
    const page=await open(browser,admin.cookie,viewport);
    await page.getByRole('heading',{name:'Command Center'}).waitFor();
    const where=`${viewport.width}x${viewport.height}`;
    const band=await page.evaluate(()=>{
      const box=el=>{const rect=el.getBoundingClientRect();return {left:Math.round(rect.left),right:Math.round(rect.right),bottom:Math.round(rect.bottom),height:Math.round(rect.height)}};
      return {
        position:getComputedStyle(document.querySelector('.sidebar')).position,
        hud:box(document.querySelector('.dq-topbar')),
        bell:box(document.querySelector('.dq-hud-bell')),
        gear:box(document.querySelector('.dq-hud-settings')),
        level:getComputedStyle(document.querySelector('.dq-level')).display,
        coinWords:getComputedStyle(document.querySelector('.tag-word')).display,
        profileTab:getComputedStyle(document.querySelector('.nav[data-nav="profile"]')).display,
        wide:getComputedStyle(document.querySelector('.nav-wide')).display
      };
    });
    assert.notEqual(band.position,'fixed',`The rail stays in flow at ${where}`);
    assert.notEqual(band.profileTab,'none',`The rail keeps the profile destination at ${where}`);
    assert.notEqual(band.wide,'none',`The rail keeps full destination names at ${where}`);
    assert.equal(band.level,'none',`The level pill folds under the hero name at ${where}`);
    assert.equal(band.coinWords,'none',`Coin counters drop their words at ${where}`);
    assert.ok(band.hud.height<=80,`The HUD stays one row at ${where} (${band.hud.height}px)`);
    for(const [name,control] of [['notes',band.bell],['settings',band.gear]]){
      assert.ok(control.left>=0,`The ${name} button starts inside the viewport at ${where} (${control.left})`);
      assert.ok(control.right<=viewport.width,`The ${name} button ends inside the viewport at ${where} (${control.right})`);
      assert.ok(control.bottom<=viewport.height,`The ${name} button stays on screen at ${where}`);
    }
    // Geometry alone is not proof: the settings button has to actually open the profile.
    await page.getByRole('button',{name:'Profile and settings'}).click();
    await page.getByRole('heading',{name:'Profile & Settings'}).waitFor();
    await page.close();
  }

  // The landing page is the first screen a phone sees; its primary action must be tappable.
  for(const viewport of [{width:320,height:740},{width:390,height:844}]){
    const page=await browser.newPage({viewport,deviceScaleFactor:1});
    await page.goto(`${base}/`,{waitUntil:'networkidle'});
    const landing=await page.evaluate(()=>{
      const cta=document.querySelector('#web-link').getBoundingClientRect();
      return {height:Math.round(cta.height),width:Math.round(cta.width),
        overflowX:document.documentElement.scrollWidth-window.innerWidth};
    });
    assert.equal(landing.overflowX,0,`Landing page has no horizontal overflow at ${viewport.width}`);
    assert.ok(landing.height>=44,`Landing "Enter Diploma Quest" is tappable at ${viewport.width} (${landing.height}px)`);
    await page.close();
  }

  // The install guide is what the landing badge opens on an iPhone, so it has to survive a
  // phone: no sideways page scroll, a contained comparison table, tappable actions, the source
  // address of whichever origin served it, and an honest state when nothing is published.
  for(const viewport of [{width:320,height:740},{width:390,height:844},{width:1440,height:900}]){
    const page=await browser.newPage({viewport,deviceScaleFactor:1});
    await page.goto(`${base}/ios`,{waitUntil:'networkidle'});
    const install=await page.evaluate(()=>{
      const wrap=document.querySelector('.install-table-wrap');
      const actions=[...document.querySelectorAll('.install-actions .btn, .install-market')]
        .map(el=>Math.round(el.getBoundingClientRect().height)).filter(height=>height>0);
      return {
        heading:document.querySelector('#install-title')?.textContent.trim(),
        overflowX:document.documentElement.scrollWidth-window.innerWidth,
        source:document.querySelector('[data-source-url]')?.textContent.trim(),
        schemes:[...document.querySelectorAll('[data-source-scheme]')].map(link=>link.getAttribute('href')),
        wrapOverflow:getComputedStyle(wrap).overflowX,
        wrapRight:Math.round(wrap.getBoundingClientRect().right),
        wrapScroll:wrap.scrollWidth-wrap.clientWidth,
        rowDisplay:getComputedStyle(document.querySelector('.install-table tr')).display,
        smallest:Math.min(...actions),
        downloadShown:getComputedStyle(document.querySelector('[data-release-download]')).display!=='none',
        state:document.querySelector('[data-release-state]')?.textContent.trim()
      };
    });
    const where=`${viewport.width}x${viewport.height}`;
    assert.match(install.heading,/DIPLOMA QUEST/);
    assert.equal(install.overflowX,0,`/ios has no horizontal overflow at ${where}`);
    assert.equal(install.source,`${base}/altstore.json`,`/ios shows the origin that served it at ${where}`);
    assert.ok(install.schemes.length>=2&&install.schemes.every(href=>/^(?:sidestore|altstore):\/\/source\?url=http/.test(href)),`the market deep links carry the source url at ${where}`);
    assert.equal(install.wrapOverflow,'auto',`the comparison table scrolls inside its own box at ${where}`);
    assert.ok(install.wrapRight<=viewport.width,`the comparison table stays on screen at ${where} (${install.wrapRight})`);
    assert.equal(install.wrapScroll,0,`the comparison table needs no sideways swipe at ${where}`);
    assert.equal(install.rowDisplay,viewport.width<=560?'block':'table-row',`the comparison stacks on a phone and stays tabular on a desktop at ${where}`);
    assert.ok(install.smallest>=44,`/ios actions are tappable at ${where} (${install.smallest}px)`);
    assert.match(install.state,/No iOS build is published/i,`an unpublished build is stated plainly at ${where}`);
    assert.equal(install.downloadShown,false,`no download link is offered before a build is published at ${where}`);
    await page.close();
  }

  // A wide desktop keeps the full HUD and everything that lived in the rail.
  const desktop=await open(browser,admin.cookie,{width:1440,height:900});
  await desktop.getByRole('heading',{name:'Command Center'}).waitFor();
  const rail=await desktop.evaluate(()=>({
    position:getComputedStyle(document.querySelector('.sidebar')).position,
    sidefoot:getComputedStyle(document.querySelector('.sidefoot')).display,
    wide:getComputedStyle(document.querySelector('.nav-wide')).display,
    compact:getComputedStyle(document.querySelector('.nav-compact')).display,
    level:getComputedStyle(document.querySelector('.dq-level')).display,
    coinWords:getComputedStyle(document.querySelector('.tag-word')).display,
    profileTab:getComputedStyle(document.querySelector('.nav[data-nav="profile"]')).display,
    hudHeight:Math.round(document.querySelector('.dq-topbar').getBoundingClientRect().height),
    sidebarLeft:Math.round(document.querySelector('.sidebar').getBoundingClientRect().left),
    contentLeft:Math.round(document.querySelector('.main').getBoundingClientRect().left)
  }));
  assert.notEqual(rail.position,'fixed','Desktop keeps the rail in flow');
  assert.notEqual(rail.sidefoot,'none','Desktop keeps the sidebar footer');
  assert.equal(rail.wide,'inline','Desktop keeps full destination names');
  assert.equal(rail.compact,'none','Desktop does not render phone labels');
  assert.equal(rail.level,'block','Desktop keeps the level pill');
  assert.equal(rail.coinWords,'inline','Desktop keeps the coin words');
  assert.notEqual(rail.profileTab,'none','Desktop keeps the profile destination in the rail');
  assert.ok(rail.hudHeight<=70,`Desktop HUD stays a single 66px row (${rail.hudHeight}px)`);
  assert.ok(rail.contentLeft>rail.sidebarLeft,'Content sits beside the rail');
  await desktop.close();
  console.log('Phone shell browser checks passed: fixed tab bar, compact HUD, reachable profile actions in portrait, landscape and the tablet band, a sideload install page that fits a phone, and an unchanged desktop rail at 414/390/360/320/740x360/844x390/701/768/900/1024/1440.');
} finally {
  await browser?.close();
  srv.kill();
  rmSync(data,{recursive:true,force:true});
}
