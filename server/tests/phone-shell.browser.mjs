import {spawn} from 'node:child_process';
import fs,{mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {setTimeout as sleep} from 'node:timers/promises';
import {strict as assert} from 'node:assert';
import {chromium} from 'playwright-core';

const cwd=resolve(import.meta.dirname,'..');
const data=mkdtempSync(join(tmpdir(),'dq-shell-'));
const port=Number(process.env.DQ_BROWSER_PORT||18784);
const base=`http://127.0.0.1:${port}`;
// This test drives six viewports and every destination, so it raises the per-user API
// ceiling (throttling itself is covered by rate-limit.test.mjs).
// A crafted release outranks the shipped web version (13), so the corner chip must
// render as an update link instead of a plain marker - independent of checkout state.
const releaseDir=join(data,'apk');fs.mkdirSync(releaseDir,{recursive:true});
const fakeCommit='a'.repeat(40);
fs.writeFileSync(join(releaseDir,'release.json'),JSON.stringify({versionCode:14,versionName:'0.3.11',commit:fakeCommit,sha256:'b'.repeat(64)}));
fs.writeFileSync(join(releaseDir,`diploma-quest-signed-${fakeCommit.slice(0,12)}.apk`),'apk');
const server=spawn(process.execPath,['--import','./tests/ordinary-day-clock.mjs','server.mjs'],{cwd,env:{...process.env,HOST:'127.0.0.1',PORT:String(port),DQ_DATA_DIR:data,DQ_APK_DIR:releaseDir,DQ_API_RATE_PER_MIN:'100000'},stdio:'pipe'});
let serverErrors='';
server.stderr.on('data',chunk=>{serverErrors+=chunk.toString()});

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
  let ready=false;
  for(let i=0;i<100;i++){
    try{const r=await fetch(`${base}/api/bootstrap`);if(r.ok){ready=true;break}}catch{}
    await sleep(80);
  }
  assert.ok(ready,`Server did not start: ${serverErrors}`);
  const admin=await request('POST','setup',{username:'master',password:'strong-password-1234'});
  const invite=(await request('POST','invite',{},admin.cookie)).json.invite;
  const player=await request('POST','register',{invite,name:'Tailer',username:'tailer',password:'player-strong-password'});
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

    const tabs=await visibleTabs(page);
    assert.deepEqual(tabs.map(tab=>tab.id),phoneTabs.map(([id])=>id),`Phone tabs at ${viewport.width}`);
    assert.deepEqual(tabs.map(tab=>tab.short),phoneTabs.map(([,short])=>short),`Short labels at ${viewport.width}`);
    for(const tab of tabs){
      assert.equal(await page.getByRole('button',{name:tab.short,exact:true}).and(page.locator('.nav')).count(),1);
      assert.ok(tab.labelWidth<=tab.width,`Tab label "${tab.short}" is clipped at ${viewport.width} (${tab.labelWidth}>${tab.width})`);
      assert.ok(tab.width>=44,`Tab "${tab.short}" is too narrow to tap at ${viewport.width}`);
    }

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
    const chip=await page.locator('.dq-version-chip').evaluate(el=>({text:el.innerText.trim(),tag:el.tagName,rect:el.getBoundingClientRect(),href:el.getAttribute('href'),new:el.classList.contains('is-new')}));
    assert.match(chip.text,/^v\d+\.\d+\.\d+$/,'The corner version chip reads a version at '+viewport.width);
    assert.equal(chip.tag,'A','a newer release is published, so the chip links to its APK');
    assert.ok(chip.href.endsWith('diploma-quest-signed-aaaaaaaaaaaa.apk'),'the chip links to the published APK at '+viewport.width);
    assert.ok(chip.new,'the chip carries the update marker class');
    assert.ok(chip.rect.right<=viewport.width&&chip.rect.bottom<=viewport.height,'The version chip stays inside the viewport at '+viewport.width);
    assert.ok(chip.rect.bottom<=chip.rect.top+44,'The version chip stays tiny at '+viewport.width);
    assert.equal(wide.overflowX,'hidden');
    assert.ok(!wide.hidden,`Rank and name must fit the player block at ${viewport.width}`);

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
      await page.locator(`[data-nav="${id}"]`).first().click();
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
    assert.equal(boot.published.versionCode,14,'bootstrap reads the crafted release');
    const appRelease=(await request('GET','app-release',undefined,player.cookie)).json;
    assert.equal(appRelease.versionCode,boot.published.versionCode,'app-release reads the same directory as bootstrap');
    const apk=await fetch(base+boot.published.downloadPath);
    assert.equal(apk.status,200,'the advertised APK actually downloads');
    assert.equal(apk.headers.get('content-type'),'application/vnd.android.package-archive');
    assert.equal(await apk.text(),'apk','the override file - not the checkout - is served');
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
    const panel=page.locator('.dq-session-panel');
    assert.equal(await panel.count(),1,'Profile exposes the session panel on phones');
    assert.ok((await panel.innerText()).includes('Sign out'));
    await panel.getByRole('button',{name:'Sign out'}).click();
    await page.locator('input[type="password"]').waitFor();
    await page.close();
  }

  // The Game Master gets two extra destinations; they must still fit the bar.
  const master=await open(browser,admin.cookie,{width:390,height:844});
  await sleep(400);
  const masterBar=await visibleTabs(master);
  assert.deepEqual(masterBar.map(tab=>tab.id),masterTabs.map(([id])=>id),'Game Master tab set');
  for(const tab of masterBar)assert.ok(tab.labelWidth<=tab.width,`Master tab "${tab.short}" is clipped`);
  await master.close();

  // Desktop keeps the sidebar rail and everything that lived in it.
  for(const viewport of [{width:1440,height:900},{width:768,height:900}]){
    const page=await open(browser,admin.cookie,viewport);
    await page.getByRole('heading',{name:'Command Center'}).waitFor();
    const rail=await page.evaluate(()=>({
      position:getComputedStyle(document.querySelector('.sidebar')).position,
      sidefoot:getComputedStyle(document.querySelector('.sidefoot')).display,
      wide:getComputedStyle(document.querySelector('.nav-wide')).display,
      compact:getComputedStyle(document.querySelector('.nav-compact')).display,
      level:getComputedStyle(document.querySelector('.dq-level')).display,
      coinWords:getComputedStyle(document.querySelector('.tag-word')).display,
      profileTab:getComputedStyle(document.querySelector('.nav[data-nav="profile"]')).display,
      sidebarLeft:Math.round(document.querySelector('.sidebar').getBoundingClientRect().left),
      contentLeft:Math.round(document.querySelector('.main').getBoundingClientRect().left)
    }));
    assert.notEqual(rail.position,'fixed',`Desktop keeps the rail in flow at ${viewport.width}`);
    assert.notEqual(rail.sidefoot,'none','Desktop keeps the sidebar footer');
    assert.equal(rail.wide,'inline',`Desktop keeps full destination names at ${viewport.width}`);
    assert.equal(rail.compact,'none',`Desktop does not render phone labels at ${viewport.width}`);
    assert.equal(rail.level,'block','Desktop keeps the level pill');
    assert.equal(rail.coinWords,'inline','Desktop keeps the coin words');
    assert.notEqual(rail.profileTab,'none','Desktop keeps the profile destination in the rail');
    assert.ok(rail.contentLeft>rail.sidebarLeft,`Content sits beside the rail at ${viewport.width}`);
    await page.close();
  }
  console.log('Phone shell browser checks passed: fixed tab bar, compact HUD, reachable profile actions, and an unchanged desktop rail at 414/390/360/320/768/1440.');
} finally {
  await browser?.close();
  server.kill();
  rmSync(data,{recursive:true,force:true});
}
