import fs from 'node:fs';
import path from 'node:path';
import {inflateSync} from 'node:zlib';
import {pdfVerdict} from './pdf-guard.mjs';
import {clamScan,scanFoundSomething} from './clamav.mjs';
import {gradeToGpa} from './public/usci-verify.js';

// Evidence intake and review: magic-byte checks, bounded PDF structure, ClamAV, the per-
// learner quota, the pre-screen audit and the SHA-256 verification used before download and
// acceptance. The route chain passes the database, clock, hashing and curriculum map in once.
export function createEvidence({one,all,run,tx,uid,now,hash,courseMap,DIR}){
  const fail=(status,message)=>Object.assign(new Error(message),{status});
function checkEvidence(input){const course=courseMap.get(input.course_id);if(!course)throw fail(400,'Unknown course');if(!['completed','in_progress'].includes(input.status))throw fail(400,'Invalid status');const grade=typeof input.grade==='string'?input.grade.slice(0,60):'';const source=['portal_export','portal_screenshot','manual'].includes(input.source)?input.source:'manual';return {course,grade,source}}
const EVIDENCE_QUOTA_BYTES=(()=>{const n=Number(process.env.DQ_EVIDENCE_QUOTA_BYTES);return Number.isInteger(n)&&n>0?n:100*1024*1024})();
const evidenceSize=n=>n>=1048576?(n/1048576).toFixed(0)+' MB':Math.ceil(n/1024)+' KB';
function totalEvidenceBytes(pid){
  const eb=one('SELECT COALESCE(SUM(bytes),0) b FROM evidence_bytes WHERE player_id=?',pid).b;
  const sb=one('SELECT COALESCE(SUM(bytes),0) b FROM school_snapshot_bytes WHERE player_id=?',pid).b;
  return eb+sb;
}
// A grade is learner free text. Only a plain numeric percentage is recognized, and that is
// the only form ever quoted back into a prompt or converted to a GPA.
function evidenceGradeNumber(value){
  const match=String(value??'').trim().match(/^(\d{1,3}(?:\.\d+)?)\s*%?$/);
  if(!match)return null;
  const num=parseFloat(match[1]);
  return num<=100?num:null;
}
function briefGrade(value){
  const text=String(value??'').trim();
  if(!text)return 'none';
  const num=evidenceGradeNumber(text);
  return num===null?'unrecognized':`${num}%`;
}
// A signature and a closing marker prove nothing about the pixels: a zero-filled buffer can
// carry both. Walk the chunk list instead, requiring IHDR first, image data, then IEND. The
// signature stays function-local because the boot backfill audits rows before the helpers
// below are initialized.
function pngStructureOk(bytes){
  if(bytes.length<8||!bytes.subarray(0,8).equals(Buffer.from('89504e470d0a1a0a','hex')))return false;
  let offset=8,header=false,imageData=false,palette=false;
  let width=0,height=0,depth=0,color=0,interlace=0;
  const parts=[];
  while(offset+12<=bytes.length){
    const length=bytes.readUInt32BE(offset);
    const type=bytes.subarray(offset+4,offset+8).toString('latin1');
    const dataStart=offset+8,next=dataStart+length+4;
    if(next>bytes.length)return false;
    if(!header){
      if(type!=='IHDR'||length!==13)return false;
      width=bytes.readUInt32BE(dataStart);height=bytes.readUInt32BE(dataStart+4);
      depth=bytes[dataStart+8];color=bytes[dataStart+9];
      const compression=bytes[dataStart+10],filter=bytes[dataStart+11];
      interlace=bytes[dataStart+12];
      if(width===0||height===0)return false;
      if(![1,2,4,8,16].includes(depth)||![0,2,3,4,6].includes(color))return false;
      if(compression!==0||filter!==0||interlace>1)return false;
      header=true;
    }else if(type==='PLTE'){
      palette=true;
    }else if(type==='IDAT'){
      imageData=true;
      parts.push(bytes.subarray(dataStart,dataStart+length));
      if(parts.length>4096)return false;
    }else if(type==='IEND'){
      if(length!==0||!imageData||(color===3&&!palette))return false;
      return pngDecodes(width,height,depth,color,interlace,parts);
    }
    offset=next;
  }
  return false;
}
function pngRawSize(width,height,depth,color,interlace){
  const bits={0:1,2:3,3:1,4:2,6:4}[color]*depth;
  if(!interlace)return height*(Math.ceil(width*bits/8)+1);
  const passes=[[0,0,8,8],[4,0,8,8],[0,4,4,8],[2,0,4,4],[0,2,2,4],[1,0,2,2],[0,1,1,2]];
  let total=0;
  for(const [x0,y0,dx,dy] of passes){
    if(width<=x0||height<=y0)continue;
    const passWidth=Math.ceil((width-x0)/dx),passHeight=Math.ceil((height-y0)/dy);
    total+=passHeight*(Math.ceil(passWidth*bits/8)+1);
  }
  return total;
}
// Chunk layout alone cannot tell a readable screenshot from one whose image data is
// corrupt, so inflate the image data and require exactly the scanline size the header
// promises, Adam7 passes included. A bitmap larger than the decode budget is inflated only
// up to the bound; that outcome is reported as unverified rather than as a corrupt file.
function pngDecodes(width,height,depth,color,interlace,parts){
  const limit=32*1024*1024;
  const expected=pngRawSize(width,height,depth,color,interlace);
  if(expected<=0)return false;
  const oversized=expected>limit;
  try{
    const raw=inflateSync(Buffer.concat(parts),{maxOutputLength:oversized?limit:expected});
    return raw.length===expected;
  }catch(error){
    return oversized&&error?.code==='ERR_BUFFER_TOO_LARGE'?'oversized':false;
  }
}
// A Motion Photo is a complete JPEG followed by video data, so its end-of-image marker
// terminates the primary stream, not the file. Walk the marker segments rather than looking
// for FFD9 in the last two bytes, which rejects a truncated still and misses nothing else.
function jpegStructureOk(bytes){
  if(bytes.length<4||bytes[0]!==0xff||bytes[1]!==0xd8)return false;
  let offset=2,frame=false,scan=false;
  while(offset+1<bytes.length){
    if(bytes[offset]!==0xff)return false;
    while(offset+1<bytes.length&&bytes[offset+1]===0xff)offset++;
    if(offset+1>=bytes.length)return false;
    const marker=bytes[offset+1];
    offset+=2;
    if(marker===0xd9)return frame&&scan;
    if(marker===0x01||(marker>=0xd0&&marker<=0xd7))continue;
    if(marker===0x00||marker===0xd8)return false;
    if(offset+2>bytes.length)return false;
    const length=bytes.readUInt16BE(offset);
    if(length<2||offset+length>bytes.length)return false;
    if(marker>=0xc0&&marker<=0xcf&&marker!==0xc4&&marker!==0xc8&&marker!==0xcc)frame=true;
    offset+=length;
    if(marker!==0xda)continue;
    scan=true;
    // Entropy-coded data runs to the next marker; FF00 is byte stuffing and FFD0-FFD7 restarts.
    while(offset+1<bytes.length){
      if(bytes[offset]!==0xff){offset++;continue}
      const next=bytes[offset+1];
      if(next===0x00||(next>=0xd0&&next<=0xd7)){offset+=2;continue}
      if(next===0xff){offset++;continue}
      break;
    }
  }
  return false;
}
function evidenceFileFlag(bytes,filename){
  if(filename.endsWith('.pdf'))return pdfVerdict(bytes).ok?'pdf_structure_valid':'pdf_integrity_failed';
  const image=filename.endsWith('.png')?pngStructureOk(bytes):jpegStructureOk(bytes);
  if(image===true)return 'image_structure_valid';
  return image==='oversized'?'image_decode_unverified':'image_truncated_or_invalid';
}
function auditEvidenceRow(evidenceId,playerId,shared=null){
  const e=one('SELECT * FROM evidence WHERE id=? AND player_id=?',evidenceId,playerId);
  if(!e)return null;
  const flags=[];
  let confidence=100;
  let verdict='manual_review_required';
  let gpa=null;
  const course=courseMap.get(e.course_id);
  const courseCode=course?course.code:e.course_id;
  // A mapped elective is shown by the real course the Game Master named, not the placeholder.
  const mappedTitle=(e.course_id==='ELEC'||e.course_id.startsWith('FTXXX-'))?one('SELECT title FROM elective_maps WHERE placeholder_id=?',e.course_id)?.title:null;
  const courseLabel=mappedTitle||course?.name||e.course_id;

  if(!course){
    flags.push('unknown_course');
    confidence-=40;
  }else if(e.course_id==='ELEC'||e.course_id.startsWith('FTXXX-')){
    // A mapped elective is a real course now (the Game Master named it); an unmapped one is
    // still an allocation bucket and needs review before any credit.
    if(mappedTitle){
      flags.push('mapped_elective');
      confidence-=5;
    }else{
      flags.push('generic_elective');
      confidence-=25;
    }
  }else{
    flags.push('curriculum_course_matched');
  }

  const alreadyOfficial=one('SELECT 1 FROM official WHERE player_id=? AND course_id=?',playerId,e.course_id);
  if(alreadyOfficial){
    flags.push('already_official_credit');
    confidence-=20;
  }

  let bytes=null;
  if(e.filename&&e.sha256){
    const filePath=path.join(DIR,'evidence',path.basename(e.filename));
    try{
      bytes=fs.readFileSync(filePath);
      const intact=hash(bytes)===e.sha256;
      if(!intact){
        flags.push('hash_mismatch');
        confidence-=50;
      }
      // The cached verdict describes the uploaded bytes; a copy whose own file is missing
      // or changed is judged on what is on disk now, not on the fresh upload.
      const reusable=intact&&shared&&shared.sha256===e.sha256;
      const fileFlag=reusable?shared.fileFlag:evidenceFileFlag(bytes,e.filename);
      flags.push(fileFlag);
      if(fileFlag==='pdf_integrity_failed'){
        confidence-=60;
      }else if(fileFlag==='image_truncated_or_invalid'){
        confidence-=50;
      }else if(fileFlag==='image_decode_unverified'){
        confidence-=10;
      }
    }catch(err){
      flags.push('file_missing_on_disk');
      confidence-=50;
    }

    const dupe=one('SELECT id, course_id, state FROM evidence WHERE sha256=? AND id!=? LIMIT 1',e.sha256,e.id);
    if(dupe){
      flags.push('duplicate_evidence_hash');
      confidence-=40;
    }
  }else{
    if(e.status==='completed'){
      flags.push('completed_missing_file');
      confidence-=40;
    }else{
      flags.push('metadata_only');
      confidence-=15;
    }
  }

  // Grades are free text, so only a plain numeric percentage counts. "45/50", letter
  // grades and blanks are flagged for the reviewer instead of being coerced into a GPA.
  const gradeText=String(e.grade??'').trim();
  const gradeNum=gradeText?evidenceGradeNumber(gradeText):null;
  if(gradeText&&gradeNum===null){
    flags.push('unrecognized_grade');
    confidence-=20;
  }else if(gradeNum!==null){
    gpa=gradeToGpa(gradeNum);
    if(gradeNum<60){
      flags.push('failing_grade');
      confidence-=50;
    }else{
      flags.push('passing_grade');
    }
  }else if(e.status==='completed'&&e.filename){
    flags.push('grade_missing');
    confidence-=15;
  }

  confidence=Math.max(0,Math.min(100,confidence));
  const criticalReject=flags.some(f=>['pdf_integrity_failed','hash_mismatch','file_missing_on_disk','failing_grade','unknown_course','image_truncated_or_invalid'].includes(f));
  const reviewRequired=flags.some(f=>['duplicate_evidence_hash','generic_elective','already_official_credit','completed_missing_file','metadata_only','unrecognized_grade','grade_missing','image_decode_unverified'].includes(f));

  if(criticalReject){
    verdict='reject_recommended';
  }else if(!reviewRequired&&flags.includes('passing_grade')&&confidence>=85&&e.status==='completed'&&e.filename){
    verdict='accept_recommended';
  }else{
    verdict='manual_review_required';
  }

  let notes='';
  if(verdict==='accept_recommended'){
    notes=`Verified ${courseLabel} (${courseCode}). Valid original evidence attached with passing grade${gpa!==null?` (GPA: ${gpa.toFixed(1)})`:''}. No anomalies detected. Accept is recommended.`;
  }else if(verdict==='reject_recommended'){
    const reason=flags.find(f=>['pdf_integrity_failed','hash_mismatch','file_missing_on_disk','failing_grade','unknown_course','image_truncated_or_invalid'].includes(f))||'critical issues';
    notes=`Pre-screening flagged: ${reason.replaceAll('_',' ')}. Rejection is recommended.`;
  }else{
    const reasons=flags.filter(f=>['duplicate_evidence_hash','generic_elective','already_official_credit','completed_missing_file','metadata_only','unrecognized_grade','grade_missing','image_decode_unverified'].includes(f));
    notes=`Manual review required: ${reasons.map(r=>r.replaceAll('_',' ')).join(', ')||'inconclusive metadata'}.`;
  }

  const flagsJson=JSON.stringify(flags);
  const created=now();

  run(`INSERT INTO evidence_audits(evidence_id, player_id, confidence, verdict, course_code, grade, gpa, notes, flags, created)
       VALUES(?,?,?,?,?,?,?,?,?,?)
       ON CONFLICT(evidence_id) DO UPDATE SET
         confidence=excluded.confidence,
         verdict=excluded.verdict,
         course_code=excluded.course_code,
         grade=excluded.grade,
         gpa=excluded.gpa,
         notes=excluded.notes,
         flags=excluded.flags,
         created=excluded.created`,
       e.id,playerId,confidence,verdict,courseCode,e.grade||null,gpa,notes,flagsJson,created);

  return {
    evidence_id:e.id,
    confidence,
    verdict,
    course_code:courseCode,
    grade:e.grade,
    gpa,
    notes,
    flags
  };
}
// Scanning is configured by DQ_CLAMD_HOST (compose sets it to the sidecar). A flagged file is
// refused before anything is written, and a scanner that cannot answer refuses the upload too:
// the notice tells the learner uploads are scanned, so failing open would make that a lie.
const CLAMD_HOST=process.env.DQ_CLAMD_HOST||'';
async function scanUpload(file){
  if(!CLAMD_HOST||typeof file!=='string'||!file)return;
  const bytes=Buffer.from(file,'base64');
  if(!bytes.length)return;
  let reply;
  try{
    reply=await clamScan(bytes);
  }catch(cause){
    console.error('evidence_scan_unavailable',cause?.message||cause);
    throw fail(503,'Evidence scanning is unavailable right now; try again in a moment');
  }
  if(scanFoundSomething(reply)){
    console.error('evidence_scan_refused',reply.slice(0,120));
    throw fail(422,'The antivirus scan flagged this file');
  }
}
function saveEvidence(pid,input){const {course,grade,source}=checkEvidence(input);let filename=null,sha=null,bytes=null,ext=null,pdfFlag=null;
if(input.file){if(typeof input.file!=='string'||input.file.length>7000000)throw fail(413,'Evidence too large');bytes=Buffer.from(input.file,'base64');if(bytes.length>5*1024*1024||bytes.length<8)throw fail(400,'Evidence must be 8 bytes to 5MB');const pdf=bytes.subarray(0,5).toString()==='%PDF-',png=bytes.subarray(0,8).equals(Buffer.from('89504e470d0a1a0a','hex')),jpg=bytes[0]===255&&bytes[1]===216&&bytes[2]===255;if(!pdf&&!png&&!jpg)throw fail(400,'Only PDF, PNG, or JPEG evidence accepted');if(pdf){const verdict=pdfVerdict(bytes);pdfFlag=verdict.ok?'pdf_structure_valid':'pdf_integrity_failed';if(!verdict.ok){console.log(JSON.stringify({event:'evidence_pdf_rejected',reason:verdict.reason,detail:verdict.detail,bytes:bytes.length}));if(verdict.reason==='damaged')throw fail(400,'PDF is damaged');if(verdict.reason==='too-complex')throw fail(400,'PDF is too complex to verify');throw fail(400,'PDF contains active content; export it without JavaScript, launch actions, embedded files or additional actions')}}ext=pdf?'.pdf':png?'.png':'.jpg';sha=hash(bytes);filename=uid()+ext}
const id=uid(),target=bytes?path.join(DIR,'evidence',filename):null;
if(target)fs.writeFileSync(target,bytes,{flag:'wx',mode:0o600});
try{
  // One transaction: a failed size row must not leave a committed record with no
  // attachment, and the quota is measured inside it so two uploads that interleave
  // around the await above cannot both pass a stale total. Callers must not already
  // be inside tx(). Explicit columns keep this insert working against a table an
  // older release still owns.
  tx(()=>{
    if(bytes){
      const used=totalEvidenceBytes(pid);
      if(used+bytes.length>EVIDENCE_QUOTA_BYTES)throw fail(409,`Evidence storage is full (${evidenceSize(used)} of ${evidenceSize(EVIDENCE_QUOTA_BYTES)} used)`);
    }
    run('INSERT INTO evidence(id,player_id,course_id,status,grade,source,filename,sha256,state,reviewer,reviewed_at,created) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)',id,pid,course.id,input.status,grade,source,filename,sha,'pending',null,null,now());
    if(bytes)run('INSERT INTO evidence_bytes VALUES(?,?,?)',id,pid,bytes.length);
  });
}catch(e){if(target)try{fs.unlinkSync(target)}catch{};throw e}
let audit=null;
try{
  // The bytes and their structure check are identical for every copy of this hash, so parse
  // once per upload instead of once per stored row.
  const shared=bytes?{sha256:sha,bytes,fileFlag:pdfFlag||evidenceFileFlag(bytes,filename)}:null;
  audit=auditEvidenceRow(id,pid,shared);
  // A re-upload makes every earlier row with the same bytes a duplicate; refresh their
  // audits too so the queue does not keep advertising a stale clean verdict.
  if(sha)for(const row of all('SELECT id,player_id FROM evidence WHERE sha256=? AND id!=?',sha,id)){
    try{auditEvidenceRow(row.id,row.player_id,shared)}catch{}
  }
}catch(err){
  console.log(JSON.stringify({event:'evidence_audit_failed',id,error:err.message}));
}
return {id,course:course.name,state:'pending',attached:!!bytes,audit}}
function verifyEvidence(e){if(!e?.filename||!e.sha256)throw fail(409,'Evidence file missing');let bytes;try{bytes=fs.readFileSync(path.join(DIR,'evidence',path.basename(e.filename)))}catch{throw fail(409,'Evidence file missing')}if(hash(bytes)!==e.sha256)throw fail(409,'Evidence file failed integrity check');return bytes}
  return {EVIDENCE_QUOTA_BYTES,evidenceSize,totalEvidenceBytes,evidenceGradeNumber,briefGrade,evidenceFileFlag,auditEvidenceRow,scanUpload,saveEvidence,verifyEvidence};
}
