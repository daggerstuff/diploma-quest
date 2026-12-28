import fs,{mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {setTimeout as sleep} from 'node:timers/promises';
import {strict as assert} from 'node:assert';
import {chromium} from 'playwright-core';
import {startServer} from './testkit.mjs';

// Accessibility pass for the Quest Notes surface (DQ-9). It needs a Chromium binary and an
// axe-core build, both passed by path so the repo stays dependency-free:
//   CHROME_PATH=/path/to/chrome AXE_PATH=/path/to/axe.min.js node tests/notifications-a11y.browser.mjs
const data=mkdtempSync(join(tmpdir(),'dq-a11y-'));
let serverErrors='';
const srv=await startServer(null,{port:Number(process.env.DQ_BROWSER_PORT||18791),tmp:data,env:{HOST:'127.0.0.1',DQ_TEST:'0',DQ_QUIET_START:'0',DQ_QUIET_END:'0'},onOutput:(s,which)=>{if(which==='stderr')serverErrors+=s}});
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

const results=[];
const record=(name,pass,detail)=>results.push({name,pass,detail});

let browser;
try{
  const admin=await request('POST','setup',{username:'master',password:'strong-password-1234'});
  const invite=(await request('POST','invite',{},admin.cookie)).json.invite;
  const player=await request('POST','register',{acceptPolicy:true,invite,name:'Tailer',username:'tailer',password:'player-strong-password'});
  await request('POST','onboarding/complete',{},player.cookie);
  const birthday=(await request('GET','birthday',undefined,player.cookie)).json;
  if(birthday.eligible)await request('POST','birthday/dismiss',{eventId:birthday.eventId},player.cookie);
  // Three unread notes of three kinds: the panel shows two banners and marks those read,
  // which leaves exactly one unread for the badge and its label to prove.
  await request('POST','fund',{},admin.cookie);
  const png='iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
  const rejected=await request('POST','evidence',{course_id:'HS002',status:'completed',source:'portal_export',grade:'90',file:png},player.cookie);
  await request('POST','evidence/review',{id:rejected.json.id,decision:'reject'},admin.cookie);
  const accepted=await request('POST','evidence',{course_id:'EL001',status:'completed',source:'portal_export',grade:'95',file:png},player.cookie);
  await request('POST','evidence/review',{id:accepted.json.id,decision:'accept'},admin.cookie);

  const chrome=process.env.CHROME_PATH,axePath=process.env.AXE_PATH;
  assert.ok(chrome,'CHROME_PATH is required for browser verification');
  assert.ok(axePath,'AXE_PATH is required (axe.min.js)');
  browser=await chromium.launch({headless:true,executablePath:chrome,args:['--no-sandbox']});

  async function open(view,reducedMotion='no-preference'){
    const page=await browser.newPage({viewport:view,deviceScaleFactor:1});
    await page.emulateMedia({reducedMotion});
    const [name,value]=player.cookie.split('=');
    await page.context().addCookies([{name,value,url:base,httpOnly:true}]);
    // The app's CSP forbids inline script, so axe goes in through an init script rather
    // than a <script> tag; the policy itself stays exactly as shipped.
    await page.context().addInitScript({path:axePath});
    const errors=[];
    page.on('pageerror',error=>errors.push(error.message));
    await page.goto(`${base}/?web=1`,{waitUntil:'networkidle'});
    await page.getByRole('heading',{name:'Command Center'}).waitFor();
    return {page,errors};
  }

  async function axe(page,label){
    // The banner and panel fade in over ~0.2s and axe samples computed colors, so a run that
    // lands mid-fade measures a contrast ratio the settled UI never has. Wait for the pixel-pop
    // to finish before measuring; reduced-motion pages have no animations and pass straight through.
    await page.waitForFunction(()=>
      [...document.querySelectorAll('.dq-note,.dq-note-panel')]
        .every(el=>el.getAnimations().every(a=>a.playState!=='running')),
      null,{timeout:5000});
    const run=await page.evaluate(async()=>await axe.run(document,{runOnly:{type:'tag',values:['wcag2a','wcag2aa','wcag21a','wcag21aa']}}));
    const serious=run.violations.filter(v=>v.impact==='serious'||v.impact==='critical');
    const summary=run.violations.map(v=>`${v.id}(${v.impact}): ${v.nodes.map(n=>n.target.join(' ')).join(' | ')}`).join(' ; ')||'none';
    record(`axe ${label}`,serious.length===0,`violations: ${summary}`);
    return run.violations;
  }

  const views=[{width:1440,height:900},{width:390,height:844}];
  for(const [index,view] of views.entries()){
    const size=`${view.width}x${view.height}`;
    const {page,errors}=await open(view);

    const bell=page.locator('[data-notifications-toggle]');
    await bell.waitFor();
    // The unread count is only deterministic on the first load: opening the panel (or
    // showing a banner) marks notes read, which is the behaviour being verified.
    if(index===0){
      const label=await bell.getAttribute('aria-label');
      record(`bell label (${size})`,/^Quest notes, 1 unread$/.test(label||''),`aria-label=${label}`);
      record(`badge shows one (${size})`,(await page.locator('[data-note-badge]').innerText()).trim()==='1',`badge=${await page.locator('[data-note-badge]').innerText()}`);
    }else{
      // A live note so the banner stack is on screen for this viewport's axe run.
      const evidence=await request('POST','evidence',{course_id:'EL002',status:'completed',source:'portal_export',grade:'88',file:png},player.cookie);
      await request('POST','evidence/review',{id:evidence.json.id,decision:'reject'},admin.cookie);
      await page.locator('.dq-note').first().waitFor({state:'visible',timeout:15000});
    }
    record(`bell collapsed (${size})`,(await bell.getAttribute('aria-expanded'))==='false',`aria-expanded=${await bell.getAttribute('aria-expanded')}`);

    const stack=page.locator('.dq-note-stack');
    record(`live region (${size})`,(await stack.getAttribute('role'))==='status'&&(await stack.getAttribute('aria-live'))==='polite',
      `role=${await stack.getAttribute('role')} aria-live=${await stack.getAttribute('aria-live')}`);

    await axe(page,`banner stack visible ${size}`);

    await bell.click();
    const panel=page.locator('[data-note-panel]');
    await panel.waitFor({state:'visible'});
    record(`bell expanded (${size})`,(await bell.getAttribute('aria-expanded'))==='true',`aria-expanded=${await bell.getAttribute('aria-expanded')}`);
    await axe(page,`panel open ${size}`);

    // Keyboard close returns focus to the bell instead of stranding it in a hidden panel.
    await page.locator('[data-note-list] button,[data-notes-clear]').first().focus();
    await page.keyboard.press('Escape');
    await panel.waitFor({state:'hidden'});
    const focused=await page.evaluate(()=>document.activeElement?.closest('[data-notifications-toggle]')!==null);
    record(`focus returns to bell (${size})`,focused,'document.activeElement is the notes bell');
    record(`no page errors (${size})`,errors.length===0,errors.join('; ')||'none');
    await page.close();
  }

  // Reduced motion: a banner must wait for the reader instead of vanishing on a timer.
  {
    const {page,errors}=await open({width:390,height:844},'reduce');
    const evidence=await request('POST','evidence',{course_id:'EL003',status:'completed',source:'portal_export',grade:'90',file:png},player.cookie);
    await request('POST','evidence/review',{id:evidence.json.id,decision:'reject'},admin.cookie);
    const banner=page.locator('.dq-note').first();
    await banner.waitFor({state:'visible',timeout:15000});
    await sleep(9000);
    record('reduced motion keeps the banner',await banner.isVisible(),'still visible 9s after arrival (auto-dismiss would be 6.5s)');
    const animated=await page.evaluate(()=>getComputedStyle(document.querySelector('.dq-note')).animationName);
    record('reduced motion disables the entry animation',animated==='none',`animation-name=${animated}`);
    record('no page errors (reduced banner)',errors.length===0,errors.join('; ')||'none');
    await page.close();
  }

  // Reduced motion, two banners at once: the stack is a viewport-fixed overlay, so
  // the one place it can sit indefinitely must stay off the Command Center's scene
  // (header, Ellie, dialogue, CTA) and lock card at desktop, and above the phone
  // bar at mobile. The 1024 and 768 views cover the 701-1199px band, where the
  // scene cannot give up the side rail and moves down under the stack instead.
  // Two notes of distinct kinds are needed because notes of one kind coalesce
  // into a single row.
  const noteCourses=[['EL004','MT001'],['MT002','MT003'],['MT004','SN001']];
  let noteIndex=0;
  async function freshTwoNotes(){
    const [acceptCourse,rejectCourse]=noteCourses[noteIndex++%noteCourses.length];
    const accepted=await request('POST','evidence',{course_id:acceptCourse,status:'completed',source:'portal_export',grade:'90',file:png},player.cookie);
    await request('POST','evidence/review',{id:accepted.json.id,decision:'accept'},admin.cookie);
    const rejected=await request('POST','evidence',{course_id:rejectCourse,status:'completed',source:'portal_export',grade:'90',file:png},player.cookie);
    await request('POST','evidence/review',{id:rejected.json.id,decision:'reject'},admin.cookie);
  }
  const overlaps=(a,b)=>!(a.right<=b.x||b.right<=a.x||a.bottom<=b.y||b.bottom<=a.y);
  for(const view of [{width:1440,height:900,mobile:false},{width:1024,height:800,mobile:false},{width:768,height:800,mobile:false},{width:390,height:844,mobile:true}]){
    const size=`${view.width}x${view.height}`;
    await freshTwoNotes();
    const {page,errors}=await open(view,'reduce');
    await page.waitForFunction(()=>document.querySelectorAll('.dq-note').length>=2,null,{timeout:15000});
    await sleep(400);
    const geo=await page.evaluate(()=>{
      const r=el=>{const b=el.getBoundingClientRect();return {x:b.x,y:b.y,right:b.right,bottom:b.bottom,width:b.width,height:b.height}};
      const hit=el=>{el.scrollIntoView({block:'end'});const b=el.getBoundingClientRect();const t=document.elementFromPoint(b.x+b.width/2,b.y+b.height/2);const clear=[...document.querySelectorAll('.dq-note')].map(x=>x.getBoundingClientRect()).every(n=>!(n.right>b.x&&b.right>n.x&&n.bottom>b.y&&b.bottom>n.y));return {ok:(el===t||el.contains(t))&&clear,clear}};
      const lock=document.querySelector('.dq-lock-card'),cta=document.querySelector('.dq-command-primary'),bar=document.querySelector('.dq-adventure .sidebar');
      const heading=document.querySelector('.dq-command-heading'),ellie=document.querySelector('.dq-command-ellie'),dialogue=document.querySelector('.dq-ellie-dialogue');
      return {banners:[...document.querySelectorAll('.dq-note')].map(r),lock:r(lock),cta:r(cta),bar:bar?r(bar):null,heading:heading?r(heading):null,ellie:ellie?r(ellie):null,dialogue:dialogue?r(dialogue):null,lockHit:hit(lock),ctaHit:hit(cta)};
    });
    record(`two banners visible (${size} reduce)`,geo.banners.length>=2,`${geo.banners.length} banner(s)`);
    record(`banners clear the scene heading (${size} reduce)`,!geo.heading||geo.banners.every(b=>!overlaps(b,geo.heading)),`banner bottoms ${geo.banners.map(b=>Math.round(b.bottom))} heading ${geo.heading&&Math.round(geo.heading.y)}-${geo.heading&&Math.round(geo.heading.bottom)}`);
    record(`banners clear Ellie (${size} reduce)`,!geo.ellie||geo.banners.every(b=>!overlaps(b,geo.ellie)),`banner bottoms ${geo.banners.map(b=>Math.round(b.bottom))} ellie ${geo.ellie&&Math.round(geo.ellie.y)}-${geo.ellie&&Math.round(geo.ellie.bottom)}`);
    record(`banners clear the Ellie dialogue (${size} reduce)`,!geo.dialogue||geo.banners.every(b=>!overlaps(b,geo.dialogue)),`banner bottoms ${geo.banners.map(b=>Math.round(b.bottom))} dialogue ${geo.dialogue&&Math.round(geo.dialogue.y)}-${geo.dialogue&&Math.round(geo.dialogue.bottom)}`);
    if(view.mobile){
      record(`banners clear the phone bar (${size} reduce)`,geo.banners.every(b=>!geo.bar||b.bottom<=geo.bar.y),`banner bottoms ${geo.banners.map(b=>Math.round(b.bottom))} bar top ${geo.bar&&Math.round(geo.bar.y)}`);
    }else{
      record(`banners clear the lock card (${size} reduce)`,geo.banners.every(b=>!overlaps(b,geo.lock)),`banner bottoms ${geo.banners.map(b=>Math.round(b.bottom))} lock ${Math.round(geo.lock.y)}-${Math.round(geo.lock.bottom)}`);
      record(`banners clear the scene CTA (${size} reduce)`,geo.banners.every(b=>!overlaps(b,geo.cta)),`banner bottoms ${geo.banners.map(b=>Math.round(b.bottom))} cta ${Math.round(geo.cta.y)}-${Math.round(geo.cta.bottom)}`);
      record(`lock card stays clickable (${size} reduce)`,geo.lockHit.ok,`elementFromPoint(lock center) is inside the lock card and no banner overlaps it at that scroll (clear=${geo.lockHit.clear})`);
      record(`scene CTA stays clickable (${size} reduce)`,geo.ctaHit.ok,`elementFromPoint(cta center) is inside the CTA and no banner overlaps it at that scroll (clear=${geo.ctaHit.clear})`);
    }
    // The drawer badge still counts: it must agree with the server's unread total
    // once the two visible banners have been marked read.
    const expected=(await request('GET','notifications',undefined,player.cookie)).json.unread;
    const shown=await page.waitForFunction(want=>{const b=document.querySelector('[data-note-badge]');const v=b&&!b.hidden?b.textContent.trim():'0';return v===(want>9?'9+':String(want))},expected,{timeout:5000}).then(()=>true).catch(()=>false);
    const badgeText=await page.locator('[data-note-badge]').evaluate(b=>b.hidden?'0':b.textContent.trim()).catch(()=>'?');
    record(`drawer badge counts (${size} reduce)`,shown,`badge=${badgeText} server unread=${expected}`);
    record(`no page errors (${size} two banners)`,errors.length===0,errors.join('; ')||'none');
    await page.close();
  }

  // Normal motion still auto-dismisses: reduced-motion persistence must not leak into
  // the default timer path. BANNER_MS is 6.5s for an unread note (plus a 180ms exit).
  {
    await freshTwoNotes();
    const {page,errors}=await open({width:1440,height:900},'no-preference');
    await page.locator('.dq-note').first().waitFor({state:'visible',timeout:15000});
    await sleep(7200);
    record('normal motion auto-dismisses the banner',(await page.locator('.dq-note').count())===0,'no banner left ~7.2s after arrival (6.5s timer)');
    record('no page errors (auto-dismiss)',errors.length===0,errors.join('; ')||'none');
    await page.close();
  }

  for(const r of results)console.log(`${r.pass?'PASS':'FAIL'} ${r.name} — ${r.detail}`);
  const failed=results.filter(r=>!r.pass);
  assert.equal(failed.length,0,`${failed.length} accessibility check(s) failed`);
}finally{
  await browser?.close();
  srv.kill();
  rmSync(data,{recursive:true,force:true});
}
