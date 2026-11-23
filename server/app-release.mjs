import fs from 'node:fs';
import path from 'node:path';

export function publishedRelease(directory) {
  let release;
  try { release=JSON.parse(fs.readFileSync(path.join(directory,'release.json'),'utf8')); }
  catch (error) {
    if(error instanceof SyntaxError || error?.code==='ENOENT')return {available:false};
    throw error;
  }
  if(!release || !Number.isSafeInteger(release.versionCode) || release.versionCode<1 ||
    typeof release.versionName!=='string' || !/^[\w.+-]{1,40}$/.test(release.versionName) ||
    typeof release.commit!=='string' || !/^[a-f0-9]{40}$/.test(release.commit) ||
    typeof release.sha256!=='string' || !/^[a-f0-9]{64}$/.test(release.sha256))return {available:false};
  const filename=`diploma-quest-signed-${release.commit.slice(0,12)}.apk`;
  if(!fs.existsSync(path.join(directory,filename)))return {available:false};
  return {available:true,versionCode:release.versionCode,versionName:release.versionName,
    sha256:release.sha256,downloadPath:`/apk/${filename}`};
}
