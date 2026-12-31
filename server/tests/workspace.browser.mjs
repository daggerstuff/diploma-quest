import {spawn} from 'node:child_process';
import fs,{mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {setTimeout as sleep} from 'node:timers/promises';
import {strict as assert} from 'node:assert';
import {chromium} from 'playwright-core';
import {parseSchedule} from '../public/usci-schedule.js';
import {WORLDS} from '../worlds.mjs';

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

// The server owns the focus clock, so a browser test cannot wait out a preset. Backdate the
// running session in the ledger (the focus-session suite's helper) and in the receipt the
// client holds, then finish through the real button and return the server's payout.
async function finishTimedSession(page){
  await page.locator('[data-nav="quests"]:visible').first().click();
  await page.locator('[data-focus-preset="sprint"]').click();
  await page.locator('[data-focus-start]').click();
  await page.locator('[data-focus-finish]').waitFor();
  const focusKey=await page.evaluate(()=>Object.keys(localStorage).find(key=>key.startsWith('dq_focus')));
  assert.ok(focusKey,'the running session persists under a focus key');
  const receipt=JSON.parse(await page.evaluate(key=>localStorage.getItem(key),focusKey));
  const startedAt=new Date(Date.now()-16*60000).toISOString();
  await page.evaluate(([key,value])=>localStorage.setItem(key,value),[focusKey,JSON.stringify({...receipt,startedAt,endsAt:new Date(Date.now()-60000).toISOString(),serverEndsAt:new Date(Date.now()-60000).toISOString()})]);
  const ledger=new DatabaseSync(join(data,'quest.sqlite'));
  ledger.exec('PRAGMA busy_timeout=5000');
  ledger.prepare('UPDATE focus_sessions SET started=?, ends_at=?').run(startedAt,new Date(Date.now()-1000).toISOString());
  ledger.close();
  await page.reload({waitUntil:'domcontentloaded'});
  await page.locator('[data-nav="quests"]:visible').first().click();
  await page.locator('[data-focus-finish]').waitFor();
  await page.evaluate(()=>{
    window.__dqWashes=0;
    new MutationObserver(records=>{for(const record of records)for(const node of record.addedNodes)if(node.nodeType===1&&(node.matches?.('.dq-scene-wash')||node.querySelector?.('.dq-scene-wash')))window.__dqWashes++}).observe(document.getElementById('overlay'),{childList:true,subtree:true});
  });
  const completion=page.waitForResponse(response=>response.url().endsWith('/api/focus/complete'));
  await page.locator('[data-focus-finish]').click();
  const response=await completion;
  assert.ok(response.ok(),`the server accepts the backdated finish (${response.status()})`);
  await page.locator('.dq-celebration-modal').waitFor();
  return response.json();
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
  const presetPay=Object.fromEntries(await page.locator('[data-focus-preset]').evaluateAll(nodes=>nodes.map(node=>[node.dataset.focusPreset,node.innerText])));
  assert.match(presetPay.sprint,/20 XP.*6 coins.*6 tickets/,`the sprint chip shows its server payout (${presetPay.sprint})`);
  assert.match(presetPay.classic,/30 XP.*10 coins.*10 tickets/,`the classic chip shows its server payout (${presetPay.classic})`);
  assert.match(presetPay.deep,/55 XP.*14 coins.*15 tickets/,`the deep chip shows its server payout (${presetPay.deep})`);
  // The board's next-step line is the server's ranked target, rendered once and naming the
  // payload's course and module; a session not started yet reads as funding-gated.
  const nextTarget=(await request('GET','bootstrap',undefined,player.cookie)).json.next_study_target;
  assert.ok(nextTarget,'bootstrap carries the server-ranked next study target');
  // A fresh learner holds no credits, so the ranked target must name a course from an open
  // world, never one of the sealed regions the map keeps locked.
  assert.ok(['EL001','EL002','EL003','EL004','ELEC'].includes(nextTarget.course_id),`the ranked target stays on an open world (${nextTarget.course_id})`);
  const nextLines=await page.locator('[data-next-step]').allInnerTexts();
  assert.equal(nextLines.length,1,'the Quest Board shows exactly one next-step line');
  assert.ok(nextLines[0].includes(nextTarget.course_id)&&nextLines[0].includes(nextTarget.name),`the line names the server target (${nextLines[0]})`);
  assert.match(nextLines[0],/funded-session not started/,'a session not started yet is worded as funding-gated');
  const offered=await page.locator('[data-focus-course] option').evaluateAll(options=>options.map(option=>option.value).filter(Boolean));
  assert.ok(offered.includes('EL001'),'an unsealed world course is offered for a linked session');
  assert.ok(offered.includes('ELEC'),'the wildcard realm stays open at zero credits');
  assert.ok(!offered.includes('HS002'),'the Skill Trials stay out of the list until their credits arrive');
  assert.ok(!offered.includes('MT001'),'the Number Forge stays out of the list at zero credits');
  // A sealed world card still names what waits inside: its first course and that course's first
  // lesson, read from the world table and the curriculum already on the client, so a lock reads
  // as a destination instead of a blank card. Unsealed worlds keep their current card.
  await page.locator('[data-nav="map"]:visible').first().click();
  await page.locator('[data-world="0"]').waitFor();
  const mapCards=await page.locator('.dq-location').evaluateAll(nodes=>nodes.map(node=>({world:Number(node.dataset.world),sealed:node.classList.contains('sealed'),teaser:node.querySelector('.dq-location-teaser')?.textContent?.trim()||''})));
  const curriculum=JSON.parse(fs.readFileSync(join(cwd,'curriculum.json'),'utf8'));
  const firstCourseOf=world=>curriculum.find(c=>WORLDS[world].codes.includes(c.id)||WORLDS[world].codes.includes(c.code));
  const sealedCards=mapCards.filter(card=>card.sealed);
  assert.equal(sealedCards.length,5,'a fresh learner sees worlds 1-5 sealed');
  for(const card of sealedCards){
    const first=firstCourseOf(card.world);
    assert.ok(card.teaser,`sealed world ${card.world} renders a course line, not an empty label`);
    assert.ok(card.teaser.includes(first.name),`sealed world ${card.world} names its first course (${card.teaser})`);
    assert.ok(card.teaser.includes(first.modules[0].name),`sealed world ${card.world} names that course's first lesson (${card.teaser})`);
  }
  assert.ok(mapCards.filter(card=>!card.sealed).every(card=>!card.teaser),'unsealed worlds keep their current card');
  // Album stamps: an unsealed world's stamp names its world under the code, while a sealed world's
  // stamp keeps only the dimmed course code - the album maps places without spoiling the regions
  // still sealed.
  const stamps=await page.locator('.dq-album-stamp').evaluateAll(nodes=>nodes.map(node=>({code:node.querySelector('.dq-album-mark')?.textContent?.trim()||'',small:node.querySelector('small')?.textContent?.trim()||'',opacity:Number(getComputedStyle(node).opacity)})));
  assert.equal(stamps.length,28,'the album carries one stamp per course');
  const stampWorld=code=>WORLDS.findIndex(world=>world.codes.includes(code));
  const shortName=world=>WORLDS[world].name.replace(/^The /,'');
  const openStamp=stamps.find(stamp=>stamp.code==='EL001');
  assert.ok(openStamp.small.includes(shortName(0)),`an unsealed world's stamp names it (${openStamp.small})`);
  for(const stamp of stamps.filter(s=>stampWorld(s.code)>=1&&stampWorld(s.code)<=5)){
    const world=WORLDS[stampWorld(stamp.code)];
    assert.ok(!stamp.small.includes(shortName(stampWorld(stamp.code)))&&!stamp.small.includes(world.name),`a sealed world's stamp never names it (${stamp.code}: ${stamp.small})`);
    assert.ok(stamp.opacity<1,`a sealed world's stamp reads dimmed (${stamp.code}: ${stamp.opacity})`);
  }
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

  // Session-complete celebration: finishing the timed session plays one beat - the shipped
  // Ellie celebrate pose, the payout numbers from the server's response and a single scene
  // wash - and the completed state re-renders without replaying it.
  await request('POST','fund',{},admin.cookie);
  const payout=await finishTimedSession(page);
  assert.deepEqual(await page.locator('.dq-payout-pop').allInnerTexts(),[`+${payout.xp} XP`,`+${payout.coins} study coins`,`+${payout.spins} tickets`],'the beat shows the server payout numbers');
  assert.equal(await page.locator('.dq-celebration-ellie[data-ellie-state="celebrate"]').count(),1,'the beat uses the shipped Ellie celebrate pose');
  const beat=await page.evaluate(()=>({washes:window.__dqWashes,wash:getComputedStyle(document.querySelector('.dq-scene-wash')).animationName,pop:getComputedStyle(document.querySelector('.dq-payout-pop')).animationName,ellie:getComputedStyle(document.querySelector('.dq-celebration-ellie')).animationName}));
  assert.equal(beat.washes,1,'the beat fires exactly once per completion');
  assert.equal(beat.wash,'dq-scene-wash','the scene wash animates');
  assert.equal(beat.pop,'dq-payout-pop','the payout numbers pop');
  assert.equal(beat.ellie,'dq-ellie-celebrate','Ellie celebrates');
  // Let the finite beat animations settle before the evidence shot; the star sparkles repeat
  // forever, so only the payout spans and the wash are awaited.
  await page.evaluate(()=>Promise.all([...document.querySelectorAll('.dq-celebration-modal .dq-payout-pop,.dq-scene-wash')].flatMap(element=>element.getAnimations()).map(animation=>animation.finished)));
  assert.deepEqual(await page.evaluate(()=>[...document.querySelectorAll('.dq-payout-pop')].map(element=>getComputedStyle(element).opacity)),['1','1','1'],'every payout number settles visible');
  const beatShot=join(tmpdir(),`dq-focus-beat-${process.pid}.png`);
  await page.screenshot({path:beatShot});
  console.log(`focus beat screenshot: ${beatShot}`);
  await page.locator('[data-quest-dialog] [data-close="1"]').click();
  await page.locator('.dq-celebration-modal').waitFor({state:'detached'});
  await page.locator('[data-nav="profile"]:visible').first().click();
  await page.locator('[data-nav="quests"]:visible').first().click();
  await page.locator('[data-focus-start]').waitFor();
  assert.equal(await page.locator('.dq-celebration-modal').count(),0,'re-rendering the completed board does not replay the beat');
  assert.equal(await page.locator('.dq-scene-wash').count(),0,'no wash survives the completed state');
  await page.reload({waitUntil:'domcontentloaded'});
  await page.locator('[data-nav="quests"]:visible').first().click();
  await page.locator('[data-focus-start]').waitFor();
  assert.equal(await page.locator('.dq-celebration-modal').count(),0,'a fresh render of the completed state does not replay the beat');
  assert.equal(await page.evaluate(()=>Object.keys(localStorage).some(key=>key.startsWith('dq_focus'))),false,'the completed session leaves no receipt to replay');

  // prefers-reduced-motion: the same beat, static - the payout numbers are visible and
  // nothing animates (no wash, no pop, no Ellie bounce).
  const reducedContext=await browser.newContext({viewport:{width:390,height:900},reducedMotion:'reduce'});
  const [reducedCookieName,reducedCookieValue]=player.cookie.split('=');
  await reducedContext.addCookies([{name:reducedCookieName,value:reducedCookieValue,url:base,httpOnly:true}]);
  const reducedPage=await reducedContext.newPage();
  const reducedErrors=[];
  reducedPage.on('pageerror',error=>reducedErrors.push(error.message));
  reducedPage.on('console',message=>{if(message.type()==='error')reducedErrors.push(message.text())});
  await reducedPage.goto(`${base}/?web=1`,{waitUntil:'domcontentloaded'});
  await reducedPage.locator('[data-nav="quests"]:visible').first().waitFor();
  const reducedPayout=await finishTimedSession(reducedPage);
  assert.deepEqual(await reducedPage.locator('.dq-payout-pop').allInnerTexts(),[`+${reducedPayout.xp} XP`,`+${reducedPayout.coins} study coins`,`+${reducedPayout.spins} tickets`],'the reduced-motion beat still shows the payout');
  const still=await reducedPage.evaluate(()=>{
    const style=selector=>getComputedStyle(document.querySelector(selector));
    return {wash:style('.dq-scene-wash').animationName,washOpacity:style('.dq-scene-wash').opacity,pop:style('.dq-payout-pop').animationName,popOpacity:style('.dq-payout-pop').opacity,ellie:style('.dq-celebration-ellie').animationName};
  });
  assert.equal(still.wash,'none','the scene wash does not animate under reduced motion');
  assert.equal(still.washOpacity,'0','the reduced-motion beat shows no wash');
  assert.equal(still.pop,'none','the payout numbers do not pop under reduced motion');
  assert.equal(still.popOpacity,'1','the payout numbers are visible as the static end state');
  assert.equal(still.ellie,'none','Ellie holds a still pose under reduced motion');
  const reducedShot=join(tmpdir(),`dq-focus-beat-reduced-${process.pid}.png`);
  await reducedPage.screenshot({path:reducedShot});
  console.log(`focus beat reduced-motion screenshot: ${reducedShot}`);
  assert.deepEqual(reducedErrors,[],`reduced-motion page errors: ${reducedErrors.join(' | ')}`);
  await reducedContext.close();

  // Victory beats on the study side: the world crest claim and the world unseal share the
  // session-complete treatment (Ellie celebrate pose, payout pop, scene wash).
  {
    // Nine trail steps in the Wordsmith Citadel make tile 9 (the world crest) claimable.
    const ledger=new DatabaseSync(join(data,'quest.sqlite'));
    ledger.exec('PRAGMA busy_timeout=5000');
    const pid=(await request('GET','state',undefined,player.cookie)).json.player.id;
    const insert=ledger.prepare('INSERT OR IGNORE INTO activity(id,player_id,kind,ref,xp,coins,week,created) VALUES(?,?,?,?,0,0,?,?)');
    for(let i=1;i<=9;i++)insert.run(`seed-trail-${i}`,pid,'focus',`2026-01-01#${i}:Classic:EL001`,'',new Date().toISOString());
    ledger.close();
    // A fresh load (not a reload) so a leftover #world hash cannot open the world view.
    await page.goto(`${base}/?web=1`,{waitUntil:'domcontentloaded'});
    await page.locator('[data-nav="map"]:visible').first().click();
    await page.locator('[data-world="0"]').waitFor();
    await page.locator('[data-world="0"]').click();
    const crestButton=page.locator('[data-trail-claim="0:9"]');
    await crestButton.waitFor();
    await crestButton.click();
    const crestModal=page.locator('.dq-celebration-modal');
    await crestModal.waitFor({state:'visible',timeout:15000});
    assert.equal((await page.locator('#dq-celebration-title').innerText()).trim(),'World crest earned!','the crest claim plays its beat');
    assert.deepEqual(await crestModal.locator('.dq-payout-pop').allInnerTexts(),['The Wordsmith Citadel crest','+20 tickets'],'the crest beat names the world and the ticket payout');
    assert.equal(await page.locator('.dq-scene-wash').count(),1,'the crest beat washes the scene');
    await page.locator('[data-quest-dialog] [data-close="1"]').click();
    await crestModal.waitFor({state:'detached'});

    // Three accepted courses (EL001, EL002, EL003 = 3 credits) unseal the Number Forge (gate 3).
    const png='iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
    for(const course of ['EL001','EL002','EL003']){
      const ev=await request('POST','evidence',{course_id:course,status:'completed',source:'portal_export',grade:'90',file:png},player.cookie);
      await request('POST','evidence/review',{id:ev.json.id,decision:'accept'},admin.cookie);
    }
    // The accepted courses land as a Quest Note; opening it refreshes the snapshot and the
    // newly crossed credit gate plays the unseal beat (the note action calls nav(target,true)).
    const noteAction=page.locator('.dq-note [data-note-open]').first();
    await noteAction.waitFor({state:'visible',timeout:20000});
    await noteAction.click();
    const unsealModal=page.locator('.dq-celebration-modal');
    await unsealModal.waitFor({state:'visible',timeout:15000});
    assert.equal((await page.locator('#dq-celebration-title').innerText()).trim(),'A new region unsealed!','the credit gate crossing plays its beat');
    assert.deepEqual(await unsealModal.locator('.dq-payout-pop').allInnerTexts(),['The Number Forge','3 verified credits'],'the unseal beat names the world and the credit total');
    await page.locator('[data-quest-dialog] [data-close="1"]').click();
    await unsealModal.waitFor({state:'detached'});
  }
  // Same tab, player -> master: cached drafts and the player-only entry must not follow.
  await page.locator('[data-nav="profile"]:visible').first().click();
  // The arcade cosmetic sink: a priced gear item shows its arcade price, stays disabled
  // with an empty wallet, and buys with arcade coins only (never study coins).
  const beforeBuy=(await request('GET','state',undefined,player.cookie)).json;
  const buyButton=page.locator('[data-gear-buy="title-highroller"]');
  await buyButton.waitFor();
  assert.equal((await buyButton.innerText()).trim(),'Buy · 600','the priced cosmetic shows its arcade price');
  assert.equal(await buyButton.isDisabled(),true,'an empty arcade wallet disables the buy button');
  {
    const db=new DatabaseSync(join(data,'quest.sqlite'));
    db.exec('PRAGMA busy_timeout=5000');
    db.prepare("INSERT INTO ledger(id,player_id,kind,coins,amount_cents,detail,created) VALUES(?,?,'casino',?,0,'browser seed',?)").run(crypto.randomUUID(),beforeBuy.player.id,1000,new Date().toISOString());
    db.close();
  }
  await page.reload({waitUntil:'domcontentloaded'});
  await page.locator('[data-nav="profile"]:visible').first().click();
  const enabledBuy=page.locator('[data-gear-buy="title-highroller"]');
  await enabledBuy.waitFor();
  assert.equal(await enabledBuy.isDisabled(),false,'arcade coins enable the buy button');
  await enabledBuy.click();
  await page.locator('[data-gear="title:title-highroller"]').waitFor();
  const afterBuy=(await request('GET','state',undefined,player.cookie)).json;
  assert.equal(afterBuy.player.arcadeCoins,400,'the cosmetic price is deducted from arcade coins');
  assert.equal(afterBuy.player.studyCoins,beforeBuy.player.studyCoins,'the arcade cosmetic never touches study coins');
  assert.equal(afterBuy.gear.items.find(item=>item.id==='title-highroller').unlocked,true,'the bought cosmetic is unlocked');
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
