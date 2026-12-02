import {spawn} from 'node:child_process';
import fs,{mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {setTimeout as sleep} from 'node:timers/promises';
import {strict as assert} from 'node:assert';
import {chromium} from 'playwright-core';

// Accessibility pass for the Quest Notes surface (DQ-9). It needs a Chromium binary and an
// axe-core build, both passed by path so the repo stays dependency-free:
//   CHROME_PATH=/path/to/chrome AXE_PATH=/path/to/axe.min.js node tests/notifications-a11y.browser.mjs
const cwd=resolve(import.meta.dirname,'..');
const data=mkdtempSync(join(tmpdir(),'dq-a11y-'));
const port=Number(process.env.DQ_BROWSER_PORT||18791);
const base=`http://127.0.0.1:${port}`;
const server=spawn(process.execPath,['server.mjs'],{cwd,env:{...process.env,HOST:'127.0.0.1',PORT:String(port),DQ_DATA_DIR:data,DQ_TEST:'0',DQ_QUIET_START:'0',DQ_QUIET_END:'0'},stdio:'pipe'});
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

const results=[];
const record=(name,pass,detail)=>results.push({name,pass,detail});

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
    const {page}=await open({width:390,height:844},'reduce');
    const evidence=await request('POST','evidence',{course_id:'EL003',status:'completed',source:'portal_export',grade:'90',file:png},player.cookie);
    await request('POST','evidence/review',{id:evidence.json.id,decision:'reject'},admin.cookie);
    const banner=page.locator('.dq-note').first();
    await banner.waitFor({state:'visible',timeout:15000});
    await sleep(9000);
    record('reduced motion keeps the banner',await banner.isVisible(),'still visible 9s after arrival (auto-dismiss would be 6.5s)');
    const animated=await page.evaluate(()=>getComputedStyle(document.querySelector('.dq-note')).animationName);
    record('reduced motion disables the entry animation',animated==='none',`animation-name=${animated}`);
    await page.close();
  }

  for(const r of results)console.log(`${r.pass?'PASS':'FAIL'} ${r.name} — ${r.detail}`);
  const failed=results.filter(r=>!r.pass);
  assert.equal(failed.length,0,`${failed.length} accessibility check(s) failed`);
}finally{
  await browser?.close();
  server.kill();
  rmSync(data,{recursive:true,force:true});
}
