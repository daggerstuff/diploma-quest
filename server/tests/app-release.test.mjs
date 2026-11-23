import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {publishedRelease} from '../app-release.mjs';

test('only a published APK with valid release metadata is announced',t=>{
  const directory=mkdtempSync(join(tmpdir(),'dq-release-'));
  t.after(()=>rmSync(directory,{recursive:true,force:true}));
  const metadata=join(directory,'release.json');
  assert.deepEqual(publishedRelease(directory),{available:false});
  writeFileSync(metadata,'invalid');
  assert.deepEqual(publishedRelease(directory),{available:false});
  const release={versionCode:9,versionName:'0.3.6',commit:'a'.repeat(40),sha256:'b'.repeat(64)};
  writeFileSync(metadata,JSON.stringify(release));
  assert.deepEqual(publishedRelease(directory),{available:false});
  writeFileSync(join(directory,'diploma-quest-signed-aaaaaaaaaaaa.apk'),'test fixture');
  assert.deepEqual(publishedRelease(directory),{available:true,versionCode:9,versionName:'0.3.6',sha256:release.sha256,downloadPath:'/apk/diploma-quest-signed-aaaaaaaaaaaa.apk'});
  for(const invalid of [{versionCode:-1},{versionCode:1.5},{commit:'../outside'},{versionName:'<script>'},{sha256:'bad'}]){
    writeFileSync(metadata,JSON.stringify({...release,...invalid}));
    assert.deepEqual(publishedRelease(directory),{available:false});
  }
});
