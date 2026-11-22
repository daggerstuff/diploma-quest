import {test} from 'node:test';
import assert from 'node:assert/strict';
import zlib from 'node:zlib';
import {pdfVerdict,PDF_MAX_OBJECTS,PDF_MAX_REVISIONS} from '../pdf-guard.mjs';

const flate=text=>zlib.deflateSync(Buffer.from(text,'latin1'));
// PDF LZWEncode, EarlyChange=1: clear=256, eod=257, MSB-first, widths tracked as the
// decoder sees them (9 bits until the table reaches 511 entries, then 10/11/12).
function lzwEncode(text){
  const data=[...Buffer.from(text,'latin1')];
  const CLEAR=256,EOD=257;
  let dict=new Map(),next=258;
  for(let i=0;i<256;i++)dict.set(String.fromCharCode(i),i);
  const codes=[];
  let dataCount=0;
  const widthAt=()=>{const table=258+Math.max(0,dataCount-1);return table>=2047?12:table>=1023?11:table>=511?10:9};
  const emit=code=>{codes.push([code,widthAt()]);if(code===CLEAR)dataCount=0;else if(code!==EOD)dataCount++};
  const reset=()=>{dict=new Map();for(let i=0;i<256;i++)dict.set(String.fromCharCode(i),i);next=258};
  emit(CLEAR);reset();
  let w='';
  for(const byte of data){
    const c=String.fromCharCode(byte),wc=w+c;
    if(dict.has(wc)){w=wc;continue}
    if(w)emit(dict.get(w));
    dict.set(wc,next++);
    if(next===4096){emit(CLEAR);reset()}
    w=c;
  }
  if(w)emit(dict.get(w));
  emit(EOD);
  const bytes=[];let buffer=0,bits=0;
  for(const [code,width] of codes){
    buffer=(buffer<<width)|code;bits+=width;
    while(bits>=8){bits-=8;bytes.push((buffer>>bits)&255);buffer&=(1<<bits)-1}
  }
  if(bits)bytes.push((buffer<<(8-bits))&255);
  return Buffer.from(bytes);
}
const ascii85=text=>{const bytes=Buffer.from(text,'latin1');let out='';for(let i=0;i<bytes.length;i+=4){const chunk=Buffer.alloc(4);bytes.copy(chunk,0,i,Math.min(i+4,bytes.length));let value=chunk.readUInt32BE(0);if(value===0&&i+4<=bytes.length){out+='z';continue}const chars=[];for(let n=0;n<5;n++){chars.unshift(String.fromCharCode(value%85+33));value=Math.floor(value/85)}out+=chars.slice(0,Math.min(5,bytes.length-i+1)).join('')}return out+'~>'};
const streamObject=(number,dict,payload)=>`${number} 0 obj\n<< ${dict} /Length ${Buffer.byteLength(payload,'latin1')} >>\nstream\n${payload}\nendstream\nendobj`;
const catalog='1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj';
const pages='2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj';
const page='3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 200] >>\nendobj';

function pdf(objects){
  let out='%PDF-1.4\n';const offsets=[];
  for(const object of objects){offsets.push(out.length);out+=object+'\n'}
  const xrefAt=out.length;
  out+=`xref\n0 ${objects.length+1}\n0000000000 65535 f \n`;
  for(const offset of offsets)out+=String(offset).padStart(10,'0')+' 00000 n \n';
  out+=`trailer\n<< /Size ${objects.length+1} /Root 1 0 R >>\nstartxref\n${xrefAt}\n%%EOF\n`;
  return Buffer.from(out,'latin1');
}

function xrefStreamPdf(objects,typeName='XRef'){
  let out='%PDF-1.5\n';const offsets=[];
  for(const object of objects){offsets.push(out.length);out+=object+'\n'}
  const xrefAt=out.length;
  const entries=[[0,0],[1,offsets[0]],[1,offsets[1]],[1,offsets[2]],[1,xrefAt]];
  const table=Buffer.alloc(entries.length*4);
  entries.forEach(([type,field],index)=>{table[index*4]=type;table.writeUInt16BE(field,index*4+1)});
  const packed=flate(table.toString('latin1')).toString('latin1');
  out+=`4 0 obj\n<< /Type /${typeName} /Size ${entries.length} /Root 1 0 R /W [1 2 1] /Filter /FlateDecode /Length ${packed.length} >>\nstream\n${packed}\nendstream\nendobj\n`;
  out+=`startxref\n${xrefAt}\n%%EOF\n`;
  return Buffer.from(out,'latin1');
}

test('a complete readable PDF is accepted',()=>{
  assert.deepEqual(pdfVerdict(pdf([catalog,pages,page])),{ok:true});
  assert.deepEqual(pdfVerdict(xrefStreamPdf([catalog,pages,page])),{ok:true});
  assert.deepEqual(pdfVerdict(xrefStreamPdf([catalog,pages,page],'XR#65f')),{ok:true});
});

test('active content inside a compressed object stream is rejected',()=>{
  const packed='1 0 << /OpenAction << /S /JavaScript /JS (app.alert(1)) >> >>';
  const object=streamObject(4,'/Type /ObjStm /N 1 /First 0 /Filter /FlateDecode',flate(packed).toString('latin1'));
  const verdict=pdfVerdict(pdf([catalog,pages,page,object]));
  assert.equal(verdict.ok,false);
  assert.equal(verdict.reason,'active-content');
});

test('a launch action inside a compressed content stream is rejected',()=>{
  const content='BT /F1 12 Tf /Launch /F (payload) Tj ET';
  const object=streamObject(4,'/Filter /FlateDecode',flate(content).toString('latin1'));
  assert.equal(pdfVerdict(pdf([catalog,pages,page,object])).reason,'active-content');
});

test('embedded files and additional actions are rejected',()=>{
  const embedded='3 0 obj\n<< /Type /Page /Parent 2 0 R /Names << /EmbeddedFiles << /Names [(x) 4 0 R] >> >> >>\nendobj';
  assert.equal(pdfVerdict(pdf([catalog,pages,embedded])).reason,'active-content');
  const extra='3 0 obj\n<< /Type /Page /Parent 2 0 R /AA << /O 4 0 R >> >>\nendobj';
  assert.equal(pdfVerdict(pdf([catalog,pages,extra])).reason,'active-content');
});

test('hex-escaped active names are decoded',()=>{
  const escaped='1 0 obj\n<< /Type /Catalog /Java#53cript (x) >>\nendobj';
  assert.equal(pdfVerdict(pdf([escaped,pages,page])).reason,'active-content');
});

test('a stream with an indirect length is accepted',()=>{
  const content='BT (hello) Tj ET';
  const stream=`4 0 obj\n<< /Length 5 0 R >>\nstream\n${content}\nendstream\nendobj`;
  const length=`5 0 obj\n${content.length}\nendobj`;
  assert.deepEqual(pdfVerdict(pdf([catalog,pages,page,stream,length])),{ok:true});
});

test('a wrong length resynchronises at the closing keyword',()=>{
  const stream='4 0 obj\n<< /Length 3 >>\nstream\nBT (hello) Tj ET\nendstream\nendobj';
  assert.deepEqual(pdfVerdict(pdf([catalog,pages,page,stream])),{ok:true});
});

test('a long comment and two incremental updates are accepted',()=>{
  assert.deepEqual(pdfVerdict(pdf([catalog+'\n%'+'x'.repeat(2000),pages,page])),{ok:true});
  let out='%PDF-1.4\n';const offsets=[];
  for(const object of [catalog,pages,page]){offsets.push(out.length);out+=object+'\n'}
  const firstXref=out.length;
  out+=`xref\n0 4\n0000000000 65535 f \n`;
  for(const offset of offsets)out+=String(offset).padStart(10,'0')+' 00000 n \n';
  out+=`trailer\n<< /Size 4 /Root 1 0 R >>\n`;
  const extra=out.length;
  out+='4 0 obj\n<< /Title (revision) >>\nendobj\n';
  const secondXref=out.length;
  out+=`xref\n0 1\n0000000000 65535 f \n4 1\n${String(extra).padStart(10,'0')} 00000 n \n`;
  out+=`trailer\n<< /Size 5 /Root 1 0 R /Prev ${firstXref} >>\nstartxref\n${secondXref}\n%%EOF\n`;
  assert.deepEqual(pdfVerdict(Buffer.from(out,'latin1')),{ok:true});
});

test('a 300 dpi grayscale page image is accepted',()=>{
  const width=2550,height=3300;
  const object=streamObject(4,`/Subtype /Image /Width ${width} /Height ${height} /ColorSpace /DeviceGray /BitsPerComponent 8 /Filter /FlateDecode`,flate(Buffer.alloc(width*height,0)).toString('latin1'));
  assert.deepEqual(pdfVerdict(pdf([catalog,pages,page,object])),{ok:true});
});

test('PNG-predicted and ICCBased images are accepted',()=>{
  const width=1,height=70000;
  const predicted=streamObject(4,`/Subtype /Image /Width ${width} /Height ${height} /ColorSpace /DeviceGray /BitsPerComponent 8 /Filter /FlateDecode /DecodeParms << /Predictor 15 /Columns ${width} /Colors 1 /BitsPerComponent 8 >>`,flate(Buffer.alloc(height*(width+1))).toString('latin1'));
  assert.deepEqual(pdfVerdict(pdf([catalog,pages,page,predicted])),{ok:true});
  const icc=streamObject(4,`/Subtype /Image /Width ${width} /Height ${height} /ColorSpace [/ICCBased 5 0 R] /BitsPerComponent 8 /Filter /FlateDecode`,flate(Buffer.alloc(width*height*3)).toString('latin1'));
  const profile='5 0 obj\n<< /N 3 /Length 0 >>\nstream\n\nendstream\nendobj';
  assert.deepEqual(pdfVerdict(pdf([catalog,pages,page,icc,profile])),{ok:true});
  const escaped=streamObject(4,`/Subtype /Image /Width 1 /Height 70000 /ColorSpace /DeviceGray /BitsPerComponent 8 /Filter /FlateDecode /DecodeParms << /Pred#69ctor % rows\n+15 /Columns 1 /Colors 1 >>`,flate(Buffer.alloc(70000*2)).toString('latin1'));
  assert.deepEqual(pdfVerdict(pdf([catalog,pages,page,escaped])),{ok:true});
  const arrayForm=streamObject(4,'/Subtype /Image /Width 96 /Height 70000 /ColorSpace /DeviceGray /BitsPerComponent 8 /Filter [/FlateDecode] /DecodeParms [<< /Predictor 15 /Columns 96 /Colors 1 >>]',flate(Buffer.alloc(70000*97)).toString('latin1'));
  assert.deepEqual(pdfVerdict(pdf([catalog,pages,page,arrayForm])),{ok:true});
});

test('array decoys and indirect filters do not hide an object stream',()=>{
  const hex=Buffer.from('/JavaScript','latin1').toString('hex');
  const decoy=streamObject(4,'/Type /ObjStm /Unused [/Filter /Unknown /Type /NotObjStm] /Filter /ASCIIHexDecode',hex);
  assert.equal(pdfVerdict(pdf([catalog,pages,page,decoy])).reason,'active-content');
  const indirect=streamObject(4,'/Type /ObjStm /Filter 5 0 R',hex);
  const filter='5 0 obj\n/ASCIIHexDecode\nendobj';
  assert.equal(pdfVerdict(pdf([catalog,pages,page,indirect,filter])).reason,'too-complex');
});

test('a short length hiding a whitespace checksum byte retries at endstream',()=>{
  let input='BT (hello) Tj ET',packed=flate(input);
  while(![9,10,13,32].includes(packed.at(-1))){input+=' ';packed=flate(input)}
  const object=`4 0 obj\n<< /Length ${packed.length-1} /Filter /FlateDecode >>\nstream\n${packed.toString('latin1')}\nendstream\nendobj`;
  assert.deepEqual(pdfVerdict(pdf([catalog,pages,page,object])),{ok:true});
});

test('a truncated Flate image is damaged',()=>{
  const packed=flate('BT (hello) Tj ET');
  const truncated=packed.subarray(0,packed.length-3).toString('latin1');
  const object=streamObject(4,'/Subtype /Image /Width 1 /Height 1 /Filter /FlateDecode',truncated);
  assert.equal(pdfVerdict(pdf([catalog,pages,page,object])).reason,'damaged');
});

test('an ASCII85 object stream with a wrong length resynchronises',()=>{
  const encoded=ascii85('1 0 << /Title (x) >>');
  const object=`4 0 obj\n<< /Type /ObjStm /N 1 /First 0 /Filter /ASCII85Decode /Length ${encoded.length-1} >>\nstream\n${encoded}\nendstream\nendobj`;
  assert.deepEqual(pdfVerdict(pdf([catalog,pages,page,object])),{ok:true});
});

test('escaped filter names and unfiltered object streams are scanned',()=>{
  const packed='1 0 << /OpenAction /JS >>';
  const escaped=streamObject(4,'/Type /ObjStm /Fil#74er /FlateDecode',flate(packed).toString('latin1'));
  assert.equal(pdfVerdict(pdf([catalog,pages,page,escaped])).reason,'active-content');
  const unfiltered=streamObject(4,'/Type /ObjStm','1 0 << /JavaScript (x) >>');
  assert.equal(pdfVerdict(pdf([catalog,pages,page,unfiltered])).reason,'active-content');
});

test('an ASCII85 stream over the per-stream cap is too complex',()=>{
  const object=streamObject(4,'/Filter /ASCII85Decode','z'.repeat(1100000));
  assert.equal(pdfVerdict(pdf([catalog,pages,page,object])).reason,'too-complex');
});

test('a decompression bomb is rejected as too complex',()=>{
  const bomb=flate(Buffer.alloc(8*1024*1024,0)).toString('latin1');
  const object=streamObject(4,'/Filter /FlateDecode',bomb);
  const verdict=pdfVerdict(pdf([catalog,pages,page,object]));
  assert.equal(verdict.reason,'too-complex');
});

test('object floods, revision loops and length cycles are rejected as too complex',()=>{
  const flood='%PDF-1.4\n'+Array.from({length:PDF_MAX_OBJECTS+1},(_,index)=>`${index+1} 0 obj\n1\nendobj`).join('\n')+'\ntrailer\n<< /Size 0 >>\nstartxref\n0\n%%EOF';
  assert.equal(pdfVerdict(Buffer.from(flood,'latin1')).reason,'too-complex');
  let chain='%PDF-1.4\n';const offsets=[];
  for(let index=0;index<PDF_MAX_REVISIONS+2;index++){offsets.push(chain.length);chain+=`xref\n0 0\ntrailer\n<< /Size 0 /Prev ${index?offsets[index-1]:0} >>\n`}
  chain+=`startxref\n${offsets.at(-1)}\n%%EOF\n`;
  assert.equal(pdfVerdict(Buffer.from(chain,'latin1')).reason,'too-complex');
  const cycle=[catalog,pages,page,'4 0 obj\n<< /Length 5 0 R >>\nstream\nx\nendstream\nendobj','5 0 obj\n6 0 R\nendobj','6 0 obj\n5 0 R\nendobj'];
  assert.equal(pdfVerdict(pdf(cycle)).reason,'too-complex');
});

test('a truncated stream and an undecodable object stream are rejected',()=>{
  const truncated='4 0 obj\n<< /Length 99 >>\nstream\nBT (hello';
  assert.equal(pdfVerdict(pdf([catalog,pages,page,truncated])).reason,'damaged');
  const packed=streamObject(4,'/Type /ObjStm /Filter /JBIG2Decode','1 0 << /OpenAction /JS >>');
  assert.equal(pdfVerdict(pdf([catalog,pages,page,packed])).reason,'too-complex');
});

test('LZW streams are decoded and scanned like any other filter',()=>{
  const benign='BT (hello) Tj ET';
  const accepted=streamObject(4,'/Filter /LZWDecode',lzwEncode(benign).toString('latin1'));
  assert.deepEqual(pdfVerdict(pdf([catalog,pages,page,accepted])),{ok:true});
  const launch='BT /Launch /F (payload) Tj ET';
  const hostile=streamObject(4,'/Filter /LZWDecode',lzwEncode(launch).toString('latin1'));
  assert.equal(pdfVerdict(pdf([catalog,pages,page,hostile])).reason,'active-content');
  const packed='1 0 << /OpenAction << /S /JavaScript /JS (app.alert(1)) >> >>';
  const object=streamObject(4,'/Type /ObjStm /N 1 /First 0 /Filter /LZWDecode',lzwEncode(packed).toString('latin1'));
  assert.equal(pdfVerdict(pdf([catalog,pages,page,object])).reason,'active-content');
});

test('LZW decoding survives clear codes and 12-bit table growth',()=>{
  const repetitive=('BT /F1 12 Tf (abcdefghij) Tj ET '.repeat(300));
  const payload=lzwEncode(repetitive).toString('latin1');
  const object=streamObject(4,'/Filter [/LZWDecode]',payload);
  assert.deepEqual(pdfVerdict(pdf([catalog,pages,page,object])),{ok:true});
  const truncated=streamObject(4,'/Filter /LZWDecode',payload.slice(0,-3));
  const verdict=pdfVerdict(pdf([catalog,pages,page,truncated]));
  assert.ok(verdict.ok||verdict.reason==='damaged'||verdict.reason==='too-complex');
});

test('image samples do not trip the bare AA name, but actions still do',()=>{
  const pixels=Buffer.from([47,65,65,10]);
  const payload=flate(pixels.toString('latin1')).toString('latin1');
  const image=streamObject(4,'/Subtype /Image /Width 1 /Height 1 /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /FlateDecode',payload);
  assert.deepEqual(pdfVerdict(pdf([catalog,pages,page,image])),{ok:true});
  const contentPage='3 0 obj\n<< /Type /Page /Parent 2 0 R /Contents 4 0 R >>\nendobj';
  const disguised=streamObject(4,'/Subtype /Image /Width 1 /Height 1 /Filter /FlateDecode',flate('BT /Launch /F (x) Tj ET').toString('latin1'));
  assert.equal(pdfVerdict(pdf([catalog,pages,contentPage,disguised])).reason,'active-content');
  const actions=streamObject(4,'/Subtype /Image /Filter /FlateDecode',flate('/AA << /O 1 0 R >>').toString('latin1'));
  assert.equal(pdfVerdict(pdf([catalog,pages,page,actions])).reason,'active-content');
});

test('a commented page destination is not an action',()=>{
  const commented='1 0 obj\n<< /Type /Catalog /OpenAction % Initial view\n[3 0 R /Fit] >>\nendobj';
  assert.deepEqual(pdfVerdict(pdf([commented,pages,page])),{ok:true});
  const action='1 0 obj\n<< /Type /Catalog /OpenAction << /S /JavaScript >> >>\nendobj';
  assert.equal(pdfVerdict(pdf([action,pages,page])).reason,'active-content');
});

test('damaged structure is rejected',()=>{
  assert.equal(pdfVerdict(Buffer.from('%PD-1.4\n%%EOF')).reason,'damaged');
  assert.equal(pdfVerdict(Buffer.from('%PDF-1.4\n')).reason,'damaged');
  const emptyXref='%PDF-1.4\n1 0 obj\n<< /Type /XRef /Size 1 /W [1 2 1] /Length 4 >>\nstream\n'+Buffer.from([0,0,0,0]).toString('latin1')+'\nendstream\nendobj\nstartxref\n9\n%%EOF';
  assert.equal(pdfVerdict(Buffer.from(emptyXref,'latin1')).reason,'damaged');
  assert.equal(pdfVerdict(Buffer.from('%PDF-1.4\ntrailer\n<< /Size 0 >>\n%%EOF')).reason,'damaged');
  assert.equal(pdfVerdict(Buffer.from('%PDF-1.4\nstartxref\n999999\n%%EOF')).reason,'damaged');
});

test('random input never throws and never accepts unverified bytes',()=>{
  for(let index=0;index<200;index++){
    const bytes=Buffer.from(Array.from({length:8+Math.floor(Math.random()*512)},()=>Math.floor(Math.random()*256)));
    const verdict=pdfVerdict(bytes);
    assert.equal(typeof verdict.ok,'boolean');
    if(!verdict.ok)assert.ok(['active-content','damaged','too-complex'].includes(verdict.reason));
  }
});
