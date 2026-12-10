import {spawn} from 'node:child_process';
import fs,{mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {setTimeout as sleep} from 'node:timers/promises';
import {strict as assert} from 'node:assert';
import {chromium} from 'playwright-core';

// DIP-53 acceptance on the surface that actually carries it: a draft survives a page close,
// a second device sees the same work, and a stale device is shown the conflict instead of
// silently overwriting it. Needs a Chromium binary: CHROME_PATH=/path/to/chrome
const cwd=resolve(import.meta.dirname,'..');
const data=mkdtempSync(join(tmpdir(),'dq-coursework-'));
const port=Number(process.env.DQ_BROWSER_PORT||18777);
const base=`http://127.0.0.1:${port}`;
const server=spawn(process.execPath,['server.mjs'],{cwd,env:{...process.env,HOST:'127.0.0.1',PORT:String(port),DQ_DATA_DIR:data,DQ_TEST:'0'},stdio:'pipe'});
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

  const chrome=process.env.CHROME_PATH;
  assert.ok(chrome,'CHROME_PATH is required for browser verification');
  browser=await chromium.launch({headless:true,executablePath:chrome,args:['--no-sandbox']});

  async function openDevice(){
    const context=await browser.newContext({viewport:{width:1280,height:900}});
    const [name,value]=player.cookie.split('=');
    await context.addCookies([{name,value,url:base,httpOnly:true}]);
    const page=await context.newPage();
    const errors=[];
    page.on('pageerror',error=>errors.push(error.message));
    return {page,errors,context};
  }
  async function openCoursework(page){
    await page.goto(`${base}/?web=1`,{waitUntil:'networkidle'});
    await page.getByRole('heading',{name:'Command Center'}).waitFor();
    await page.locator('[data-nav="quests"]').first().click();
    await page.getByRole('button',{name:'Open drafts'}).click();
    await page.locator('.dq-coursework').waitFor();
  }

  // Device A: grant coursework consent through the written consent surface (DIP-57) before
  // any draft can be stored, then start a draft and write into it.
  const a=await openDevice();
  await a.page.goto(`${base}/?web=1`,{waitUntil:'networkidle'});
  await a.page.getByRole('heading',{name:'Command Center'}).waitFor();
  await a.page.locator('[data-nav="profile"]').first().click();
  // Privacy & data folds by default so the phone profile stays short.
  await a.page.locator('.dq-fold > summary').filter({hasText:'Privacy'}).click();
  const consentPanel=a.page.locator('.dq-consent');
  await consentPanel.waitFor();
  assert.equal(await consentPanel.locator('[data-consent]').count(),5,'every data category is offered');
  assert.match(await consentPanel.innerText(),/There is no USCI connection in this app/);
  const courseworkConsent=consentPanel.locator('[data-consent="coursework"]');
  assert.equal(await courseworkConsent.getAttribute('aria-pressed'),'false','consent starts off');
  await courseworkConsent.click();
  await a.page.locator('[data-consent="coursework"][aria-pressed="true"]').waitFor();

  await openCoursework(a.page);
  await a.page.getByRole('button',{name:'Start a new draft'}).click();
  await a.page.locator('[data-new-ref]').fill('usci:EL001/w3/a2');
  await a.page.locator('[data-new-title]').fill('Week 3 reflection');
  await a.page.getByRole('button',{name:'Start draft'}).click();
  await a.page.locator('[data-draft-body]').waitFor();
  assert.match(await a.page.locator('.pill').first().innerText(),/Revision 1/,'a new draft starts at revision 1');

  await a.page.locator('[data-draft-body]').fill('First paragraph written on the laptop.');
  await a.page.getByRole('button',{name:'Save now'}).click();
  await a.page.locator('[data-draft-status]').filter({hasText:/Saved · revision 2/}).waitFor({timeout:10000});

  // Autosave: typing alone must persist without pressing anything.
  await a.page.locator('[data-draft-body]').fill('First paragraph written on the laptop. Second paragraph typed with no button.');
  await a.page.locator('[data-draft-status]').filter({hasText:/Saved · revision 3/}).waitFor({timeout:10000});

  // Closing the page is the app-close case: the draft is on the server, not in the tab.
  await a.page.close();
  const reopened=await openDevice();
  await openCoursework(reopened.page);
  await reopened.page.getByRole('button',{name:'Open',exact:true}).first().click();
  await reopened.page.locator('[data-draft-body]').waitFor();
  assert.match(await reopened.page.locator('[data-draft-body]').inputValue(),/Second paragraph typed with no button/,'the draft survived the app closing');

  // Device B opens the same draft and moves it on.
  const b=await openDevice();
  await openCoursework(b.page);
  await b.page.getByRole('button',{name:'Open',exact:true}).first().click();
  await b.page.locator('[data-draft-body]').waitFor();
  await b.page.locator('[data-draft-body]').fill('Rewritten on the phone.');
  await b.page.getByRole('button',{name:'Save now'}).click();
  await b.page.locator('[data-draft-status]').filter({hasText:/Saved · revision 4/}).waitFor({timeout:10000});

  // Device A still holds revision 3 and must be told, not silently allowed to win.
  await reopened.page.locator('[data-draft-body]').fill('A stale edit from the laptop.');
  await reopened.page.getByRole('button',{name:'Save now'}).click();
  const conflict=reopened.page.locator('[data-draft-conflict]');
  await conflict.waitFor({state:'visible',timeout:10000});
  assert.match(await conflict.innerText(),/changed on another device/i);
  assert.match(await conflict.innerText(),/revision 4/,'the newer revision is named');
  assert.match(await reopened.page.locator('[data-draft-body]').inputValue(),/A stale edit from the laptop/,'the stale text is not lost while the conflict is open');

  await reopened.page.getByRole('button',{name:'Load revision 4'}).click();
  await reopened.page.waitForFunction(()=>document.querySelector('[data-draft-body]')?.value==='Rewritten on the phone.',null,{timeout:10000});
  assert.equal(await reopened.page.locator('[data-draft-body]').inputValue(),'Rewritten on the phone.','loading the newer revision replaces the stale text');
  assert.ok((await reopened.page.locator('[data-draft-conflict]').isHidden()),'the conflict banner clears');

  // Discard removes it everywhere, and the export is a real file.
  const exportHref=await b.page.locator('a[download]').first().getAttribute('href');
  const exported=await fetch(base+exportHref,{headers:{Cookie:player.cookie}});
  assert.equal(exported.status,200);
  const payload=await exported.json();
  assert.equal(payload.format,'diploma-quest-draft/v1');
  assert.match(payload.notice,/Not submitted to USCI/);

  b.page.on('dialog',dialog=>dialog.accept());
  await b.page.locator('[data-draft-body]').waitFor();
  await b.page.getByRole('button',{name:'Discard draft'}).click();
  await b.page.locator('.dq-draft-new').waitFor({timeout:10000});
  assert.match(await b.page.locator('.dq-coursework').innerText(),/No drafts yet/,'a discarded draft leaves the list');

  assert.equal(a.errors.length+b.errors.length+reopened.errors.length,0,`no page errors: ${[...a.errors,...b.errors,...reopened.errors].join('; ')}`);
  console.log('PASS coursework drafts: create, autosave, survive close, cross-device, conflict, export, discard');
}finally{
  await browser?.close();
  server.kill();
  rmSync(data,{recursive:true,force:true});
}
