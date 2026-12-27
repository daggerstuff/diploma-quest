import {spawn} from 'node:child_process';
import fs,{mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {setTimeout as sleep} from 'node:timers/promises';
import {strict as assert} from 'node:assert';
import {chromium} from 'playwright-core';
import {parseSchedule} from '../public/usci-schedule.js';

// DIP-52/DIP-56 acceptance on the surface that carries it: the course workspace shows the
// pasted school record as a manual copy, resumes from a checkpoint, opens a lesson draft,
// hands the draft back to the official portal, and never exposes player data to a master.
// Needs a Chromium binary: CHROME_PATH=/path/to/chrome
const cwd=resolve(import.meta.dirname,'..');
const data=mkdtempSync(join(tmpdir(),'dq-workspace-browser-'));
const port=Number(process.env.DQ_BROWSER_PORT||18779);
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

const scheduleText=`1 of 24 credits 4% complete 91% cumulative grade 3.7 GPA
Course Grade Submitted % Complete Started Canceled Deadline Completed
EL001-1 English 9
Instructor: Jane Doe
91.00% 8 of 8 100% complete 1/2/2025 - 2/15/2025 1/20/2025
SS001-1 Civics
Instructor: Jane Doe
- 0 of 8 0% complete 4/25/2025 - 6/1/2025 -`;
// The same schedule after a late grade change: the completed row now shows 88%
// with 7 of 9 graded submissions. Only EL001 moves, so exactly one attention
// item is expected.
const changedText=`1 of 24 credits 4% complete 91% cumulative grade 3.7 GPA
Course Grade Submitted % Complete Started Canceled Deadline Completed
EL001-1 English 9
Instructor: Jane Doe
88.00% 7 of 9 89% complete 1/2/2025 - 2/15/2025 1/20/2025
SS001-1 Civics
Instructor: Jane Doe
- 0 of 8 0% complete 4/25/2025 - 6/1/2025 -`;

async function openCourse(page){
  await page.locator('[data-nav="map"]:visible').first().click();
  await page.locator('[data-world="0"]').waitFor();
  await page.locator('[data-world="0"]').click();
  await page.locator('[data-course="EL001"]').waitFor();
  await page.locator('[data-course="EL001"]').click();
  await page.locator('.dq-workspace').waitFor();
}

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
  const player=await request('POST','register',{acceptPolicy:true,invite,name:'Tailer',username:'tailer',password:'player-strong-password'});
  await request('POST','onboarding/complete',{},player.cookie);
  await request('POST','consent',{category:'coursework',granted:true},player.cookie);
  const courses=parseSchedule(scheduleText);
  const firstSnapshot=(await request('POST','import/schedule',{courses,summary:courses.summary},player.cookie)).json;
  assert.ok(firstSnapshot.id,'the first paste returns a snapshot id');
  await request('PUT','checkpoints',{scope:'module',ref:'EL001#0',position:'opened'},player.cookie);
  await request('POST','drafts',{assignment_ref:'usci:EL001/module-1',title:'English 9 · Reading',body:'A theme is the idea under the story.'},player.cookie);

  const chrome=process.env.CHROME_PATH;
  assert.ok(chrome,'CHROME_PATH is required for browser verification');
  browser=await chromium.launch({headless:true,executablePath:chrome,args:['--no-sandbox']});

  const playerContext=await browser.newContext({viewport:{width:390,height:900}});
  const [cookieName,cookieValue]=player.cookie.split('=');
  await playerContext.addCookies([{name:cookieName,value:cookieValue,url:base,httpOnly:true}]);
  const page=await playerContext.newPage();
  const errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  page.on('console',message=>{if(message.type()==='error')errors.push(message.text())});
  await page.goto(`${base}/?web=1`,{waitUntil:'domcontentloaded'});
  await page.locator('[data-nav="map"]:visible').first().waitFor();
  // The quest card's course select links a focus session to a world's trail. A fresh learner
  // holds no credits, so worlds 1-5 are sealed: their courses must not be offered, or the
  // session would walk a trail the map still shows as sealed.
  await page.locator('[data-nav="quests"]:visible').first().click();
  await page.locator('[data-focus-course]').waitFor();
  const offered=await page.locator('[data-focus-course] option').evaluateAll(options=>options.map(option=>option.value).filter(Boolean));
  assert.ok(offered.includes('EL001'),'an unsealed world course is offered for a linked session');
  assert.ok(offered.includes('ELEC'),'the wildcard realm stays open at zero credits');
  assert.ok(!offered.includes('HS002'),'the Skill Trials stay out of the list until their credits arrive');
  assert.ok(!offered.includes('MT001'),'the Number Forge stays out of the list at zero credits');
  await openCourse(page);
  await page.locator('.dq-school-record').waitFor();
  const text=await page.locator('#app').innerText();
  assert.match(text,/FROM USCI · MANUAL COPY/,'school record names its source');
  assert.match(text,/91%/,'pasted grade renders');
  assert.match(text,/8 \/ 8/,'submission counts render');
  assert.match(text,/Last opened/,'the checkpoint marks the last lesson');
  assert.match(text,/Lesson 1/,'the resume panel names the lesson');
  assert.match(text,/Opens USCI/,'external links are labelled');
  assert.match(text,/No approved USCI sync yet/,'the school record says plainly that no approved sync exists');
  assert.equal(await page.locator('a[data-usci-open]').getAttribute('href'),'https://my.uscareerinstitute.edu/','portal link is the verified HTTPS origin');
  assert.ok(await page.locator('a[data-usci-module]').count()>0,'per-lesson USCI links render');
  assert.ok(await page.locator('[data-lesson-draft]').count()>0,'lesson drafts are offered');
  const overflow=await page.evaluate(()=>document.documentElement.scrollWidth-document.documentElement.clientWidth);
  assert.ok(overflow<=1,`no horizontal overflow at 390px (${overflow})`);
  const scene=await page.evaluate(()=>{const el=document.querySelector('.dq-scene');const b=el.getBoundingClientRect();return {top:b.top+scrollY,pos:getComputedStyle(el).position}});
  assert.equal(scene.pos,'relative','the map scene stays in flow');
  assert.ok(scene.top>=56,'the map scene starts below the topbar');

  await page.locator('[data-resume="0"]').first().click();
  await page.locator('.dq-module-last').waitFor();
  await page.locator('[data-lesson-draft="0"]').click();
  await page.locator('[data-draft-body]').waitFor();
  assert.match(await page.inputValue('[data-draft-title]'),/English 9 · Reading/,'the lesson draft opens');
  assert.match(await page.locator('[data-draft-back]').innerText(),/Back to lesson/,'the editor returns to the lesson');
  await page.fill('[data-draft-body]','Saved on back.');
  await page.locator('[data-draft-back]').click();
  await page.locator('.dq-workspace').waitFor();
  await page.locator('[data-lesson-draft="0"]').click();
  await page.locator('[data-draft-body]').waitFor();
  assert.match(await page.inputValue('[data-draft-body]'),/Saved on back\./,'leaving the editor saves unsaved text first');

  // DIP-55 on the surface: once the copy is verified, a changed copy must surface as an
  // explicit attention item. The verified copy stays on record; nothing merges silently.
  await request('POST','import/schedule/review',{id:firstSnapshot.id,decision:'verify',review_notes:'Matches the portal'},admin.cookie);
  const changedCourses=parseSchedule(changedText);
  await request('POST','import/schedule',{courses:changedCourses,summary:changedCourses.summary},player.cookie);
  // Navigation state is in-memory, so a reload would drop the course; re-fetch the
  // workspace through the same path the player would take after a reconnect.
  await page.goto(`${base}/?web=1`,{waitUntil:'domcontentloaded'});
  await page.locator('[data-nav="map"]:visible').first().waitFor();
  await openCourse(page);
  const attention=page.locator('.dq-attention');
  await attention.waitFor();
  const attentionText=await attention.innerText();
  assert.match(attentionText,/changed after your Game Master verified it/,'the item names what changed');
  assert.match(attentionText,/88% where the verified copy showed 91%/,'both numbers are shown and neither is declared the winner');
  assert.match(attentionText,/re-review/,'the action points at the Game Master, not at a re-paste');
  assert.equal(await page.locator('.dq-attention-item .btn').count(),0,'a changed copy asks for re-review and renders no copy button');
  assert.match(await page.locator('#app').innerText(),/88%/,'the school record shows the latest copy');
  assert.match(await page.locator('#app').innerText(),/Last opened/,'the local checkpoint survives the re-import');
  assert.deepEqual(errors,[],`player page errors after reconciliation: ${errors.join(' | ')}`);

  // Same tab, player -> master: cached drafts and the player-only entry must not follow.
  await page.locator('[data-nav="profile"]:visible').first().click();
  // Session folds by default; open it before signing out.
  await page.locator('.dq-fold > summary').filter({hasText:'Session'}).click();
  await page.locator('[data-action="logout"]:visible').waitFor();
  await page.locator('[data-action="logout"]:visible').click();
  await page.locator('input[name="username"]').waitFor();
  await page.fill('input[name="username"]','master');
  await page.fill('input[name="password"]','strong-password-1234');
  await page.locator('button[type="submit"]').click();
  await page.locator('[data-nav="quests"]:visible').first().waitFor();
  await page.locator('[data-nav="quests"]:visible').first().click();
  const switched=await page.locator('#app').innerText();
  assert.doesNotMatch(switched,/Coursework drafts/,'a master does not inherit the player coursework card');
  assert.equal(await page.locator('[data-nav="coursework"]').count(),0,'no cached coursework entry point');
  assert.deepEqual(errors,[],`player/master page errors: ${errors.join(' | ')}`);
  await playerContext.close();

  // A fresh master context: the player's school record, checkpoints, drafts and practice
  // controls must not appear, and the player-only requests must not be sent.
  const masterContext=await browser.newContext({viewport:{width:1440,height:900}});
  const masterPage=await masterContext.newPage();
  const masterErrors=[];
  masterPage.on('pageerror',error=>masterErrors.push(error.message));
  masterPage.on('console',message=>{if(message.type()==='error')masterErrors.push(message.text())});
  await masterPage.goto(`${base}/?web=1`,{waitUntil:'domcontentloaded'});
  await masterPage.locator('input[name="username"]').waitFor();
  await masterPage.fill('input[name="username"]','master');
  await masterPage.fill('input[name="password"]','strong-password-1234');
  await masterPage.locator('button[type="submit"]').click();
  await masterPage.locator('[data-nav="map"]:visible').first().waitFor();
  await openCourse(masterPage);
  const masterText=await masterPage.locator('#app').innerText();
  assert.match(masterText,/belong to the player/,'the master sees the player-only note');
  assert.doesNotMatch(masterText,/91%/,'the master does not see the player grade');
  assert.equal(await masterPage.locator('[data-resume]').count(),0,'no resume controls for a master');
  assert.equal(await masterPage.locator('[data-lesson-draft]').count(),0,'no lesson drafts for a master');
  assert.equal(await masterPage.locator('[data-module]').count(),0,'no practice controls for a master');
  assert.equal(await masterPage.locator('.warnNotice').count(),0,'no player-only error notice');
  assert.deepEqual(masterErrors,[],`master page errors: ${masterErrors.join(' | ')}`);
  await masterContext.close();
  console.log('PASS workspace browser acceptance');
}finally{
  if(browser)await browser.close().catch(()=>{});
  server.kill();
  await sleep(200);
  rmSync(data,{recursive:true,force:true});
  // Warnings are not failures here; the API calls above already prove the server answered.
  if(serverErrors)console.error(`server stderr:\n${serverErrors}`);
}
