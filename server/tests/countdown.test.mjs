import {test} from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import {mkdtempSync,readFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {inflateSync} from 'node:zlib';
import {countdownConfig,countdownPayload,countdownStatus,targetInstant,COUNTDOWN_DEFAULTS} from '../countdown.mjs';
import {renderCountdownWallpaper} from '../countdown-art.mjs';

const NY = 'America/New_York';

test('a zone-less target is wall-clock time in New York, not UTC', () => {
  assert.equal(new Date(targetInstant('2027-05-15T09:00:00', NY)).toISOString(),'2027-05-15T13:00:00.000Z');
  assert.equal(new Date(targetInstant('2027-01-01T00:00:00', NY)).toISOString(),'2027-01-01T05:00:00.000Z');
  assert.equal(new Date(targetInstant('2027-05-15T13:00:00Z', NY)).toISOString(),'2027-05-15T13:00:00.000Z');
  assert.throws(()=>targetInstant('graduation', NY),/not a date/);
});

test('configuration falls back instead of breaking the surface', () => {
  const custom=countdownConfig({DQ_COUNTDOWN_TARGET:'2027-01-01T00:00:00',DQ_COUNTDOWN_TITLE:'LAUNCH',DQ_COUNTDOWN_TIME_ZONE:NY});
  assert.equal(custom.title,'LAUNCH');
  assert.equal(new Date(custom.target).toISOString(),'2027-01-01T05:00:00.000Z');
  const broken=countdownConfig({DQ_COUNTDOWN_TARGET:'not-a-date'});
  assert.equal(broken.title,COUNTDOWN_DEFAULTS.title);
  assert.equal(new Date(broken.target).toISOString(),'2027-05-15T13:00:00.000Z');
});

test('an impossible date or clock value is rejected instead of normalized', () => {
  for (const bad of ['2027-02-30T09:00:00','2027-13-01T09:00:00','2027-05-15T25:00:00','2027-05-15T09:61:00']) {
    assert.throws(() => targetInstant(bad, NY), /not a date/, bad);
  }
  // An offset must not buy a free pass through the calendar check: Date.parse turns February
  // 30th into March 2nd, which would silently move a graduation the operator mistyped.
  for (const bad of ['2027-02-30T09:00:00Z','2027-02-30T09:00:00-05:00','2027-13-01T09:00:00+01:00']) {
    assert.throws(() => targetInstant(bad, NY), /not a date/, bad);
  }
  assert.equal(new Date(targetInstant('2028-02-29T09:00:00', NY)).toISOString(),'2028-02-29T14:00:00.000Z');
});

test('an RFC 2822 target with a numeric offset is an instant, not a typo', () => {
  // A calendar invite and a mail client both write the date this way, and the offset already
  // names the instant, so the zone-less wall-clock reading would be wrong by that offset.
  assert.equal(new Date(targetInstant('Sat, 15 May 2027 09:00:00 -0400', NY)).toISOString(),'2027-05-15T13:00:00.000Z');
  assert.equal(targetInstant('Sat, 15 May 2027 09:00:00 -0400', NY), targetInstant('2027-05-15T13:00:00Z', NY));
  assert.equal(new Date(targetInstant('15 May 2027 09:00 +0100', NY)).toISOString(),'2027-05-15T08:00:00.000Z');
});

test('the looser form still has to name a real date with an offset', () => {
  // Date.parse normalizes `30 Feb 2027` into March 2nd, so the form is read strictly: an
  // impossible day is a typo the operator has to fix, not a countdown moved two days out.
  for (const bad of ['Sat, 30 Feb 2027 09:00:00 -0400','Sat, 15 May 2027 25:00:00 -0400']) {
    assert.throws(() => targetInstant(bad, NY), /not a date/, bad);
  }
  // Without an offset there is no instant to read, and guessing one is what the ISO path refuses.
  assert.throws(() => targetInstant('Sat, 15 May 2027 09:00:00', NY), /not a date/);
});

test('an offset whose minutes are not a minute count is refused, not folded into the hour', () => {
  // `-0460` is two digits of hours and two of minutes on the form, but 60 is not a minute count:
  // normalizing it into `-05:00` would move the operator's target an hour without saying so.
  for (const bad of ['Sat, 15 May 2027 09:00:00 -0460','Sat, 15 May 2027 09:00:00 +0099']) {
    assert.throws(() => targetInstant(bad, NY), /not a date/, bad);
  }
  // 59 is the last minute of an offset that is a zone.
  assert.equal(new Date(targetInstant('Sat, 15 May 2027 09:00:00 -0459', NY)).toISOString(),
    '2027-05-15T13:59:00.000Z');
});

test('a spelled weekday that disagrees with the date is refused', () => {
  // The day name is decorative in RFC 2822, so it is read by nothing that would complain: a
  // target written `Fri` for a Saturday would be accepted as Saturday and never corrected.
  assert.throws(() => targetInstant('Fri, 15 May 2027 09:00:00 -0400', NY), /not a date/);
  assert.throws(() => targetInstant('Xyz, 15 May 2027 09:00:00 -0400', NY), /not a date/);
  // The name is matched case-insensitively, and the date it precedes decides the instant.
  assert.equal(targetInstant('sAt, 15 May 2027 09:00:00 -0400', NY),
    targetInstant('2027-05-15T13:00:00Z', NY));
});

test('a trailing 24:00 names the end of its day and any other hour of 24 is refused', () => {
  // ISO 8601 allows 24:00 as the end of the named day, so a target written that way is the
  // following midnight rather than a typo: both spellings must land on the same instant.
  assert.equal(new Date(targetInstant('2027-05-15T24:00:00', NY)).toISOString(),'2027-05-16T04:00:00.000Z');
  assert.equal(targetInstant('2027-05-15T24:00:00', NY), targetInstant('2027-05-16T00:00:00', NY));
  // The rollover cannot carry a first of the month backwards, and only an exact midnight rolls.
  assert.equal(new Date(targetInstant('2027-05-31T24:00:00', NY)).toISOString(),'2027-06-01T04:00:00.000Z');
  for (const bad of ['2027-05-15T24:30:00','2027-05-15T24:00:59','2027-02-30T24:00:00']) {
    assert.throws(() => targetInstant(bad, NY), /not a date/, bad);
  }
  // The fallback keeps a surface alive: a 24:00 target is valid and configures a real instant.
  const custom=countdownConfig({DQ_COUNTDOWN_TARGET:'2027-05-15T24:00:00',DQ_COUNTDOWN_TIME_ZONE:NY});
  assert.equal(new Date(custom.target).toISOString(),'2027-05-16T04:00:00.000Z');
});

test('an unusable zone falls back with the target instead of keeping the bad name', () => {
  const broken=countdownConfig({DQ_COUNTDOWN_TIME_ZONE:'Invalid/Zone',DQ_COUNTDOWN_TARGET:'2027-01-01T00:00:00'});
  assert.equal(broken.timeZone,NY);
  assert.equal(new Date(broken.target).toISOString(),'2027-01-01T05:00:00.000Z');
  // The point of the fallback: the status is still formattable, so neither endpoint can 500.
  const status=countdownStatus({now:new Date('2026-11-25T09:46:00-05:00'),...broken});
  assert.equal(status.timeZone,NY);
  assert.match(status.dateLabel,/^JAN 1, 2027 · 12:00 AM EST$/);
  assert.match(status.label,/^T-\d+D$/);
});

test('days are calendar days in the project zone and roll over at New York midnight', () => {
  const target=targetInstant('2027-05-15T09:00:00', NY);
  const before=countdownStatus({now:new Date('2026-11-25T09:46:00-05:00'),target,title:'GRADUATION DAY',timeZone:NY});
  assert.equal(before.days,171);
  assert.equal(before.label,'T-171D');
  assert.equal(before.clock,'22:14:00');
  assert.equal(before.dateLabel,'MAY 15, 2027 · 9:00 AM EDT');

  const lateNight=countdownStatus({now:new Date('2026-11-25T23:59:59-05:00'),target,timeZone:NY});
  const justAfter=countdownStatus({now:new Date('2026-11-26T00:00:01-05:00'),target,timeZone:NY});
  assert.equal(lateNight.days,171);
  assert.equal(justAfter.days,170);
});

test('the target instant itself is reported as reached, never as a negative countdown', () => {
  const target=targetInstant('2027-05-15T09:00:00', NY);
  const reached=countdownStatus({now:new Date('2027-05-15T09:00:00-04:00'),target,timeZone:NY});
  assert.equal(reached.reached,true);
  assert.equal(reached.days,0);
  assert.equal(reached.label,'REACHED');
  assert.equal(reached.clock,'00:00:00');
});

test('the wallpaper is a real PNG whose size follows the request', () => {
  const status=countdownStatus({now:new Date('2026-11-25T09:46:00-05:00'),target:targetInstant('2027-05-15T09:00:00',NY),timeZone:NY});
  const png=renderCountdownWallpaper(status);
  assert.equal(png.subarray(0,8).toString('hex'),'89504e470d0a1a0a');
  assert.equal(png.readUInt32BE(16),1080);
  assert.equal(png.readUInt32BE(20),1920);
  const small=renderCountdownWallpaper(status,{width:360,height:640});
  assert.equal(small.readUInt32BE(16),360);
  assert.equal(small.readUInt32BE(20),640);
  assert.ok(new Set(png).size>16,'the card must paint text and chrome, not a flat fill');
});

// A wallpaper that collides with the OS clock, or spills outside its frame, is as broken as one
// showing yesterday's number. The renderer writes unfiltered rows, so the layout can be checked.
test('the wallpaper keeps the clock well clear and the card inside its frame', () => {
  const status=countdownStatus({now:new Date('2026-11-25T09:46:00-05:00'),target:targetInstant('2027-05-15T09:00:00',NY),timeZone:NY});
  const pixels=decode(renderCountdownWallpaper(status));
  const at=(x,y)=>{const offset=(y*1080+x)*3;return [pixels[offset],pixels[offset+1],pixels[offset+2]]};
  const inkDeep=[0x0b,0x10,0x25];
  const ink=[0x11,0x16,0x2c];

  // The top third is the OS clock's well: one flat colour, no art behind the time.
  for (let y=60;y<480;y+=20) assert.deepEqual(at(540,y),inkDeep,`row ${y} stays clear for the system clock`);

  // The day count is gold and centred, so the middle of the digit band is painted.
  const band=[];
  for (let y=800;y<960;y+=8) for (let x=300;x<780;x+=8) band.push(at(x,y));
  assert.ok(band.some(([red,green,blue])=>red>0xf0&&green>0xb0&&blue<0x90),'the day count is drawn in gold');

  // Nothing overflows the 40px frame or the bottom edge.
  for (let y=1900;y<1920;y+=4) for (let x=0;x<1080;x+=16) assert.deepEqual(at(x,y),ink,`the bottom edge stays empty at y=${y}`);
  for (let y=0;y<1920;y+=16) {
    const expected=y<520?inkDeep:ink;
    assert.deepEqual(at(10,y),expected,`the left margin stays inside the frame at y=${y}`);
    assert.deepEqual(at(1070,y),expected,`the right margin stays inside the frame at y=${y}`);
  }
});

function decode(png) {
  const width=png.readUInt32BE(16);
  const height=png.readUInt32BE(20);
  const parts=[];
  let offset=8;
  while (offset<png.length) {
    const length=png.readUInt32BE(offset);
    const type=png.subarray(offset+4,offset+8).toString('ascii');
    if (type==='IDAT') parts.push(png.subarray(offset+8,offset+8+length));
    offset+=12+length;
  }
  const raw=inflateSync(Buffer.concat(parts));
  const stride=width*3;
  const data=Buffer.alloc(stride*height);
  for (let row=0;row<height;row++) raw.copy(data,row*stride,row*(stride+1)+1,row*(stride+1)+1+stride);
  return data;
}

test('the countdown endpoints and the lock surface are served by one target', async t => {
  const data=mkdtempSync(join(tmpdir(),'dq-countdown-'));
  process.env.DQ_TEST='1'; process.env.DQ_DATA_DIR=data;
  const {route,db,countdownImageKey}=await import('../server.mjs');
  const server=http.createServer(route);
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  t.after(async()=>{await new Promise(resolve=>server.close(resolve));db.close();rmSync(data,{recursive:true,force:true})});
  const base=`http://127.0.0.1:${server.address().port}`;

  const json=await fetch(`${base}/api/countdown`);
  assert.equal(json.status,200);
  assert.equal(json.headers.get('content-type'),'application/json; charset=utf-8');
  const payload=await json.json();
  assert.equal(payload.target,'2027-05-15T13:00:00.000Z');
  assert.equal(payload.timeZone,NY);
  assert.equal(Number.isInteger(payload.days),true);
  // The endpoint runs on the real clock, so the expectation follows the payload's own state
  // rather than assuming the target is still in the future.
  assert.equal(typeof payload.reached,'boolean');
  assert.equal(payload.label,payload.reached?'REACHED':`T-${payload.days}D`);

  // The last minute before the target and the instant itself agree on days/hours/minutes, so
  // `reached` is the only thing that can invalidate the cached image.
  const target=Date.parse(payload.target);
  const finalMinute=countdownStatus({now:new Date(target-30000),target,timeZone:NY});
  const arrived=countdownStatus({now:new Date(target+1000),target,timeZone:NY});
  assert.deepEqual(
    [finalMinute.reached,finalMinute.days,finalMinute.hours,finalMinute.minutes],
    [false,0,0,0],
  );
  assert.deepEqual(
    [arrived.reached,arrived.days,arrived.hours,arrived.minutes],
    [true,0,0,0],
  );
  assert.notEqual(countdownImageKey(finalMinute,1080,1920),countdownImageKey(arrived,1080,1920));
  assert.equal(countdownImageKey(arrived,1080,1920),countdownImageKey(arrived,1080,1920));

  const image=await fetch(`${base}/api/countdown.png`);
  assert.equal(image.status,200);
  assert.equal(image.headers.get('content-type'),'image/png');
  assert.match(image.headers.get('cache-control'),/max-age=60/);
  const bytes=Buffer.from(await image.arrayBuffer());
  assert.equal(bytes.readUInt32BE(16),1080);
  assert.equal(bytes.readUInt32BE(20),1920);

  const sized=Buffer.from(await (await fetch(`${base}/api/countdown.png?w=1170&h=2532`)).arrayBuffer());
  assert.equal(sized.readUInt32BE(16),1170);
  assert.equal(sized.readUInt32BE(20),2532);

  // The lock page must be a live surface, not the old "Save Wallpaper" download button.
  const redirect=await fetch(`${base}/lock`,{redirect:'manual'});
  assert.equal(redirect.status,308);
  assert.equal(redirect.headers.get('location'),'/lock/');

  const page=await fetch(`${base}/lock/`);
  assert.equal(page.status,200);
  assert.match(page.headers.get('content-type'),/text\/html/);
  assert.match(page.headers.get('content-security-policy'),/script-src 'self'/);
  const html=await page.text();
  assert.match(html,/manifest\.webmanifest/);
  assert.match(html,/data-days/);
  assert.doesNotMatch(html,/<a[^>]*\sdownload[=\s>]/);

  for (const [path,type] of [['/lock/app.js','text/javascript'],['/lock/style.css','text/css'],['/lock/manifest.webmanifest','application/manifest\\+json'],['/lock/icon-192.png','image/png'],['/lock/sw.js','text/javascript']]) {
    const asset=await fetch(`${base}${path}`);
    assert.equal(asset.status,200,path);
    assert.match(asset.headers.get('content-type'),new RegExp(type),path);
  }

  const manifest=await (await fetch(`${base}/lock/manifest.webmanifest`)).json();
  assert.equal(manifest.start_url,'/lock/');
  assert.equal(manifest.scope,'/lock/');
});

// The Android widget and the iOS app decode this payload themselves, and neither can be compiled
// on Linux, so a renamed field would only show up as a blank widget on a device. Reading the keys
// out of both clients keeps the contract honest from the one place that can run here.
test('every native client decodes keys the endpoint actually sends', () => {
  const payload=countdownPayload({target:'2027-05-15T09:00:00'},new Date('2026-11-25T12:00:00Z'));
  const sent=new Set(Object.keys(payload));
  const swift=readFileSync(new URL('../../ios/DiplomaQuest/Models/Countdown.swift',import.meta.url),'utf8');
  // Only the stored fields are decoded; the computed properties (`targetInstant`, `zone`) are
  // derived locally and would otherwise be reported as keys the server never sends.
  const decoded=/struct CountdownPayload[^{]*\{([\s\S]*?)\n\}/.exec(swift)?.[1];
  assert.ok(decoded,'Models/Countdown.swift no longer declares CountdownPayload as a struct');
  const clients={
    'the Android widget':keysOf(readFileSync(new URL('../../android/app/src/main/java/com/diplomaquest/nativeapp/QuestCountdownWidget.kt',import.meta.url),'utf8'),/payload\.(?:optString|getString|optInt|optLong|optBoolean)\("(\w+)"(?:,[^)]*)?\)/g),
    'the iOS app':keysOf(decoded,/^\s+var (\w+)\s*:[^\n{]*$/gm)
  };
  for (const [client,keys] of Object.entries(clients)) {
    assert.ok(keys.length>=3,`${client} reads ${keys.length} fields, so the parse found no contract`);
    for (const key of keys) assert.ok(sent.has(key),`${client} decodes ${key}, which /api/countdown does not send`);
  }
  // A client that skips these two cannot count days in the project zone at all.
  for (const key of ['target','timeZone']) {
    assert.ok(clients['the Android widget'].includes(key),`the Android widget never reads ${key}`);
    assert.ok(clients['the iOS app'].includes(key),`the iOS app never reads ${key}`);
  }
});

function keysOf(source,pattern) {
  return [...new Set([...source.matchAll(pattern)].map(match => match[1]))];
}
