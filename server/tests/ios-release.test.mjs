import {test} from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {createHash} from 'node:crypto';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import {publishedIosRelease,ipaFilename,altStoreSource,publicOrigin} from '../ios-release.mjs';

const ROOT=path.resolve(import.meta.dirname,'..');
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const COMMIT='0123456789abcdef0123456789abcdef01234567';
const release={version:'0.2.0',build:2,commit:COMMIT,sha256:'c'.repeat(64),size:2048,publishedAt:'2026-11-25T02:00:00.000Z'};

function fixture(t){
  const directory=fs.mkdtempSync(path.join(os.tmpdir(),'dq-ios-'));
  t.after(()=>fs.rmSync(directory,{recursive:true,force:true}));
  return directory;
}

function publish(directory,overrides={}){
  const bytes=Buffer.alloc(2048,0x5a);
  const metadata={...release,...overrides,sha256:overrides.sha256??createHash('sha256').update(bytes).digest('hex')};
  fs.writeFileSync(path.join(directory,ipaFilename(metadata.version,metadata.commit)),bytes);
  fs.writeFileSync(path.join(directory,'release.json'),JSON.stringify(metadata));
  return metadata;
}

test('only an unsigned build whose file matches its own metadata is announced',t=>{
  const directory=fixture(t);
  assert.deepEqual(publishedIosRelease(directory),{available:false},'an empty publish directory announces nothing');
  assert.equal(ipaFilename('0.2.0',COMMIT),'diploma-quest-0.2.0-0123456789ab.ipa');

  const metadata=publish(directory);
  const published=publishedIosRelease(directory);
  assert.equal(published.available,true);
  assert.equal(published.version,'0.2.0');
  assert.equal(published.build,2);
  assert.equal(published.size,2048);
  assert.equal(published.downloadPath,'/ipa/diploma-quest-0.2.0-0123456789ab.ipa');
  assert.equal(published.sha256,metadata.sha256);
  assert.equal(published.bundleIdentifier,'com.diplomaquest.app');
  const custom=publish(directory,{bundleIdentifier:'com.example.team'});
  assert.equal(publishedIosRelease(directory).bundleIdentifier,'com.example.team');
  // Apple allows runs of hyphens inside a segment, so a team identifier that uses them publishes
  // like any other; only a segment that starts or ends with one is refused.
  publish(directory,{bundleIdentifier:'com.example.my--team.app'});
  assert.equal(publishedIosRelease(directory).bundleIdentifier,'com.example.my--team.app');
  for(const rejected of ['com.-example.app','com.example-.app','com..example.app','-com.example.app']){
    publish(directory,{bundleIdentifier:rejected});
    assert.deepEqual(publishedIosRelease(directory),{available:false},`${rejected} is refused`);
  }
  publish(directory,{bundleIdentifier:'not a bundle id'});
  assert.deepEqual(publishedIosRelease(directory),{available:false},'an invalid bundle identifier is refused');
  publish(directory);

  // A build that no longer matches its metadata is withdrawn rather than advertised broken.
  for(const broken of [{size:4096},{sha256:'bad'},{version:'0.2'},{build:0},{build:1.5},{build:'2'},{commit:'HEAD'},{publishedAt:'yesterday'}]){
    publish(directory,broken);
    assert.deepEqual(publishedIosRelease(directory),{available:false},`${JSON.stringify(broken)} is refused`);
  }
  // Same bytes on disk but with one byte flipped: the manifest still matches the shape checks,
  // so the digest is what refuses it. The intact archive is read first, which leaves any
  // size-and-mtime cache warm, so the flip has to be caught by the digest rather than a miss.
  const sameSize=publish(directory);
  assert.equal(publishedIosRelease(directory).available,true,'the intact archive is available first');
  const target=path.join(directory,ipaFilename(sameSize.version,sameSize.commit));
  // Pin the timestamp to a whole second before reading it: restoring a Date that came from the
  // filesystem drops the sub-millisecond part, which would let a size-and-mtime cache miss and
  // make this assertion pass for the wrong reason.
  const pinned=1700000000;
  fs.utimesSync(target,pinned,pinned);
  const before=fs.statSync(target);
  const flipped=Buffer.alloc(2048,0x5a);flipped[7]=0x5b;
  fs.writeFileSync(target,flipped);
  fs.utimesSync(target,before.atime,before.mtime);
  const after=fs.statSync(target);
  assert.equal(after.size,before.size,'the flip kept the size');
  assert.equal(after.mtimeMs,before.mtimeMs,'the flip kept the mtime');
  assert.deepEqual(publishedIosRelease(directory),{available:false},'corruption at the same size and mtime is refused');
  // Restoring the bytes restores availability.
  fs.writeFileSync(target,Buffer.alloc(2048,0x5a));
  assert.equal(publishedIosRelease(directory).available,true);
  // A version that tries to climb out of the publish directory never becomes a path.
  fs.writeFileSync(path.join(directory,'release.json'),JSON.stringify({...release,version:'../../etc/passwd'}));
  assert.deepEqual(publishedIosRelease(directory),{available:false});
  fs.writeFileSync(path.join(directory,'release.json'),JSON.stringify({...release,commit:'../../../../etc/passwd'}));
  assert.deepEqual(publishedIosRelease(directory),{available:false});
  fs.writeFileSync(path.join(directory,'release.json'),'not json');
  assert.deepEqual(publishedIosRelease(directory),{available:false});
});

test('the sideload source points at the build over the origin that served it',()=>{
  const published={available:true,bundleIdentifier:'com.diplomaquest.app',version:'0.2.0',build:2,commit:COMMIT,sha256:'c'.repeat(64),size:2048,publishedAt:release.publishedAt,filename:ipaFilename('0.2.0',COMMIT),downloadPath:'/ipa/'+ipaFilename('0.2.0',COMMIT)};
  const source=altStoreSource({origin:'https://quest.pixelthis.app',release:published});
  assert.equal(source.name,'Diploma Quest');
  assert.equal(source.identifier,'com.diplomaquest.source');
  assert.deepEqual(source.featuredApps,['com.diplomaquest.app']);
  const app=source.apps[0];
  assert.equal(app.bundleIdentifier,'com.diplomaquest.app');
  assert.deepEqual(app.appPermissions,{entitlements:[],privacy:{}},'no permissions means empty dictionaries, not privacy-manifest fields');
  const version=app.versions[0];
  assert.equal(version.version,'0.2.0');
  assert.equal(version.size,2048);
  assert.equal(version.minOSVersion,'17.0');
  assert.equal(version.downloadURL,'https://quest.pixelthis.app/ipa/diploma-quest-0.2.0-0123456789ab.ipa');
  assert.equal(source.iconURL,'https://quest.pixelthis.app/icon-512.png');
  assert.equal(source.website,'https://quest.pixelthis.app/ios');
  const team=altStoreSource({origin:'https://quest.pixelthis.app',release:{...published,bundleIdentifier:'com.example.teamapp'}});
  assert.equal(team.apps[0].bundleIdentifier,'com.example.teamapp');
  assert.deepEqual(team.featuredApps,['com.example.teamapp']);
  assert.equal(altStoreSource({origin:'https://quest.pixelthis.app',release:{available:false}}),null,'no build means no source');
  assert.equal(altStoreSource({origin:null,release:published}),null,'no origin means no absolute download url');
});

test('the download origin is configured, proxied, or loopback - never guessed from junk',()=>{
  assert.equal(publicOrigin({headers:{host:'quest.pixelthis.app'}},{DQ_PUBLIC_ORIGIN:'https://quest.pixelthis.app/'}),'https://quest.pixelthis.app');
  assert.equal(publicOrigin({headers:{host:'quest.pixelthis.app'}},{}),'https://quest.pixelthis.app','a public host is https');
  assert.equal(publicOrigin({headers:{host:'127.0.0.1:3000'}},{}),'http://127.0.0.1:3000','loopback stays http');
  assert.equal(publicOrigin({headers:{host:'localhost:8080'}},{}),'http://localhost:8080');
  assert.equal(publicOrigin({headers:{host:'internal:3000','x-forwarded-proto':'https'}},{}),'https://internal:3000');
  assert.equal(publicOrigin({headers:{host:'internal:3000','x-forwarded-proto':'http'}},{}),'http://internal:3000');
  assert.equal(publicOrigin({headers:{}},{}),null,'no host, no source');
  assert.equal(publicOrigin({headers:{host:'evil host/<script>'}},{}),null);
  assert.equal(publicOrigin({headers:{host:'quest.pixelthis.app'}},{DQ_PUBLIC_ORIGIN:'http://quest.pixelthis.app'}),'https://quest.pixelthis.app','a non-https override is ignored');
});

test('the server publishes the source, the installer and the archive',async t=>{
  const data=fs.mkdtempSync(path.join(os.tmpdir(),'dq-ios-data-'));
  const ipa=fixture(t);
  const port=await new Promise(resolve=>{const probe=net.createServer();probe.listen(0,'127.0.0.1',()=>{const value=probe.address().port;probe.close(()=>resolve(value))})});
  const child=spawn(process.execPath,['server.mjs'],{cwd:ROOT,env:{...process.env,PORT:String(port),HOST:'127.0.0.1',DQ_DATA_DIR:data,DQ_IPA_DIR:ipa},stdio:'pipe'});
  t.after(()=>{child.kill();fs.rmSync(data,{recursive:true,force:true})});
  const base=`http://127.0.0.1:${port}`;
  for(let i=0;i<120;i++){try{if((await fetch(base+'/api/bootstrap')).ok)break}catch{}await sleep(40)}

  // Before the first release the surface still works: the page explains the steps, the source
  // lists no app, and no download exists to 404 on a phone halfway through installing.
  const page=await fetch(base+'/ios');
  assert.equal(page.status,200);
  assert.match(page.headers.get('content-type'),/text\/html/);
  assert.match(page.headers.get('content-security-policy')||'',/script-src 'self'/);
  const html=await page.text();
  assert.match(html,/sidestore/i,'the guide names the recommended market');
  assert.match(html,/https:\/\/quest\.pixelthis\.app\/altstore\.json/,'the source address is in the page itself');
  assert.match(html,/<script type="module" src="\/landing\.js"><\/script>/);
  assert.doesNotMatch(html,/<script(?![^>]*\bsrc=)/i,'the install page has no inline script');
  assert.match(html,/data-release-download/);
  assert.match(html,/not affiliated with USCI/i);

  const empty=await (await fetch(base+'/altstore.json')).json();
  assert.deepEqual(empty.apps,[],'no published build, no advertised app');
  assert.deepEqual(await (await fetch(base+'/api/ios-release')).json(),{available:false});
  assert.equal((await fetch(base+'/ipa/diploma-quest-latest.ipa')).status,404);
  assert.equal((await fetch(base+'/ipa/diploma-quest-0.2.0-0123456789ab.ipa')).status,404);

  // Publishing is just dropping the two files into the directory: no restart, no rebuild.
  const metadata=publish(ipa);
  const state=await (await fetch(base+'/api/ios-release')).json();
  assert.equal(state.available,true);
  assert.equal(state.downloadPath,'/ipa/diploma-quest-0.2.0-0123456789ab.ipa');
  assert.equal(state.sha256,metadata.sha256);

  const source=await (await fetch(base+'/altstore.json')).json();
  assert.equal(source.apps.length,1);
  assert.equal(source.apps[0].versions[0].downloadURL,`${base}/ipa/diploma-quest-0.2.0-0123456789ab.ipa`,'the source hands the phone an absolute url');
  assert.equal(source.apps[0].versions[0].size,2048);

  const archive=await fetch(base+state.downloadPath);
  assert.equal(archive.status,200);
  assert.equal(archive.headers.get('content-type'),'application/octet-stream');
  assert.equal(archive.headers.get('x-content-type-options'),'nosniff');
  assert.match(archive.headers.get('content-disposition')||'',/attachment; filename="diploma-quest-0\.2\.0-0123456789ab\.ipa"/);
  assert.equal(archive.headers.get('content-length'),'2048');
  const bytes=Buffer.from(await archive.arrayBuffer());
  assert.equal(bytes.length,2048);
  assert.equal(createHash('sha256').update(bytes).digest('hex'),metadata.sha256,'the served bytes are the announced bytes');

  const latest=await fetch(base+'/ipa/diploma-quest-latest.ipa',{redirect:'manual'});
  assert.equal(latest.status,302);
  assert.equal(latest.headers.get('location'),state.downloadPath);

  // Nothing outside the publish directory is reachable through the archive route.
  for(const attempt of ['/ipa/..%2f..%2fserver.mjs','/ipa/%2e%2e%2fserver.mjs','/ipa/release.json','/ipa/diploma-quest-latest.zip','/ipa/.hidden.ipa']){
    const refused=await fetch(base+attempt);
    assert.equal(refused.status,404,`${attempt} is refused`);
  }
});

test('the metadata routes keep a small budget because every check hashes the archive',async t=>{
  const data=fs.mkdtempSync(path.join(os.tmpdir(),'dq-ios-data-'));
  const ipa=fixture(t);
  const port=await new Promise(resolve=>{const probe=net.createServer();probe.listen(0,'127.0.0.1',()=>{const value=probe.address().port;probe.close(()=>resolve(value))})});
  const child=spawn(process.execPath,['server.mjs'],{cwd:ROOT,env:{...process.env,PORT:String(port),HOST:'127.0.0.1',DQ_DATA_DIR:data,DQ_IPA_DIR:ipa,DQ_RELEASE_RATE_PER_MIN:'2'},stdio:'pipe'});
  t.after(()=>{child.kill();fs.rmSync(data,{recursive:true,force:true})});
  const base=`http://127.0.0.1:${port}`;
  for(let i=0;i<120;i++){try{if((await fetch(base+'/api/bootstrap')).ok)break}catch{}await sleep(40)}
  publish(ipa);
  // A phone reads the source once per refresh; a loop can read it thousands of times, and each
  // read hashes the whole archive on the event loop. The source and the latest link therefore
  // share a budget of their own, while the archive download itself is not throttled by it.
  assert.equal((await fetch(base+'/altstore.json')).status,200);
  assert.equal((await fetch(base+'/ipa/diploma-quest-latest.ipa',{redirect:'manual'})).status,302);
  const refused=await fetch(base+'/altstore.json');
  assert.equal(refused.status,429,'the third check inside a minute is refused');
  assert.match(refused.headers.get('retry-after')||'',/^\d+$/,'the refusal says when to retry');
  assert.equal((await fetch(base+'/ipa/diploma-quest-0.2.0-0123456789ab.ipa')).status,200,'the archive is still downloadable');
});
