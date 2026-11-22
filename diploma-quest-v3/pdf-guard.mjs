// Bounded structural PDF reader for the evidence upload gate.
//
// It never renders, rewrites or trusts a declared length. It validates the header and
// xref, decodes streams under fixed budgets, and rejects active names anywhere it can
// see them - including inside Flate-compressed object streams. Anything it cannot
// inspect is either scanned raw (unknown filter) or treated as damaged/complex.
import zlib from 'node:zlib';

export const PDF_MAX_BYTES=5*1024*1024;
export const PDF_MAX_TOTAL_INFLATE=24*1024*1024;
export const PDF_MAX_STREAM_INFLATE=4*1024*1024;
export const PDF_MAX_OBJECTS=20000;
export const PDF_MAX_REVISIONS=32;
export const PDF_MAX_LENGTH_HOPS=4;
export const PDF_MAX_WALL_MS=1500;

const SPACE=new Set(['\x00','\t','\n','\f','\r',' ']);
const DELIM=new Set([...SPACE,'(',')','<','>','[',']','{','}','/','%']);
const DENY=new Set(['javascript','js','launch','embeddedfile','embeddedfiles','richmedia','aa','xfa','submitform','importdata','gotor','gotoe','uri']);
const isSpace=ch=>SPACE.has(ch);
const isDelim=ch=>DELIM.has(ch);
const tooComplex=detail=>Object.assign(new Error('PDF is too complex to verify'),{code:'PDF_TOO_COMPLEX',detail});

function skipSpace(text,i,end=text.length){while(i<end&&isSpace(text[i]))i++;return i}
function skipComment(text,i,end=text.length){while(i<end&&text[i]!=='\n'&&text[i]!=='\r')i++;return i}
function skipGap(text,i,end=text.length){for(;;){i=skipSpace(text,i,end);if(text[i]!=='%')return i;i=skipComment(text,i+1,end)}}
function decodeName(raw){return raw.replace(/#([0-9A-Fa-f]{2})/g,(_,hex)=>String.fromCharCode(parseInt(hex,16))).toLowerCase()}
function readName(text,i,end=text.length){let j=i+1,raw='';while(j<end&&!isDelim(text[j])){raw+=text[j];j++}return {name:decodeName(raw),next:j}}
function findName(dict,key){
  let i=0,depth=0,inArray=0;
  while(i<dict.length){
    const ch=dict[i];
    if(ch==='%'){i=skipComment(dict,i+1);continue}
    if(ch==='['){inArray++;i++;continue}
    if(ch===']'){inArray=Math.max(0,inArray-1);i++;continue}
    if(ch==='('){let nested=1;i++;while(i<dict.length&&nested>0){if(dict[i]==='\\'){i+=2;continue}if(dict[i]==='(')nested++;else if(dict[i]===')')nested--;i++}continue}
    if(ch==='<'&&dict[i+1]==='<'){depth++;i+=2;continue}
    if(ch==='>'&&dict[i+1]==='>'){depth=Math.max(0,depth-1);i+=2;continue}
    if(ch==='<'){i++;while(i<dict.length&&dict[i]!=='>')i++;i++;continue}
    if(ch==='/'&&depth<=1&&inArray===0){
      const {name,next}=readName(dict,i);
      if(name===key)return next;
      i=next;continue;
    }
    i++;
  }
  return -1;
}
function findNameAny(dict,key){
  let i=0,inDict=0,inArray=0;
  while(i<dict.length){
    const ch=dict[i];
    if(ch==='%'){i=skipComment(dict,i+1);continue}
    if(ch==='['){inArray++;i++;continue}
    if(ch===']'){inArray=Math.max(0,inArray-1);i++;continue}
    if(ch==='('){let nested=1;i++;while(i<dict.length&&nested>0){if(dict[i]==='\\'){i+=2;continue}if(dict[i]==='(')nested++;else if(dict[i]===')')nested--;i++}continue}
    if(ch==='<'&&dict[i+1]==='<'){inDict++;i+=2;continue}
    if(ch==='>'&&dict[i+1]==='>'){inDict=Math.max(0,inDict-1);i+=2;continue}
    if(ch==='<'){i++;while(i<dict.length&&dict[i]!=='>')i++;i++;continue}
    // A name is a key only inside a dictionary, not as a bare array member;
    // a dictionary nested in an array (DecodeParms) still counts.
    if(ch==='/'&&inDict>inArray){
      const {name,next}=readName(dict,i);
      if(name===key)return next;
      i=next;continue;
    }
    i++;
  }
  return -1;
}
function dictNumber(dict,key){const at=findName(dict,key);if(at<0)return null;const match=/^\+?(\d+)/.exec(dict.slice(skipGap(dict,at)));return match?Number(match[1]):null}
function dictName(dict,key){const at=findName(dict,key);if(at<0)return null;const i=skipGap(dict,at);return dict[i]==='/'?readName(dict,i).name:null}
function filterNames(dict){
  const at=findName(dict,'filter');if(at<0)return [];
  let i=skipGap(dict,at);
  if(dict[i]==='['){
    const names=[];const start=i;i++;
    while(i<dict.length&&dict[i]!==']'){const j=skipGap(dict,i);if(dict[j]==='/'){const next=readName(dict,j);names.push(next.name);i=next.next}else i=j+1}
    if(!names.length&&/\d+\s+\d+\s+R/.test(dict.slice(start,i)))return ['indirect'];
    return names;
  }
  if(dict[i]==='/')return [readName(dict,i).name];
  return /^\d+\s+\d+\s+R\b/.test(dict.slice(i))?['indirect']:[];
}

// An action dictionary is fatal; a plain page destination is not.
function activeName(name,text,after,end,image=false){
  if(image&&name==='aa'){const i=skipGap(text,after,end);return text.startsWith('<<',i)}
  if(name==='openaction'){
    let i=skipGap(text,after,end);
    if(text.startsWith('<<',i))return true;
    if(text[i]==='[')return false;
    if(/^\d+\s+\d+\s+R/.test(text.slice(i,i+24)))return false;
    if(text[i]==='/'){const next=readName(text,i,end);if(next.name==='d'){const at=skipGap(text,next.next,end);if(text[at]==='[')return false}}
    return true;
  }
  return DENY.has(name);
}

// Walk document syntax outside strings, comments and hex strings.
function scanNames(text,started,image=false){
  let i=0,depth=0,inHex=false;
  while(i<text.length){
    if((i&0x3fff)===0&&Date.now()-started>PDF_MAX_WALL_MS)throw tooComplex('wall');
    const ch=text[i];
    if(inHex){if(ch==='>')inHex=false;i++;continue}
    if(depth>0){if(ch==='\\'){i+=2;continue}if(ch==='(')depth++;else if(ch===')')depth--;i++;continue}
    if(ch==='%'){i=skipComment(text,i+1);continue}
    if(ch==='('){depth=1;i++;continue}
    if(ch==='<'&&text[i+1]==='<'){i+=2;continue}
    if(ch==='<'){inHex=true;i++;continue}
    if(ch==='>'){i++;continue}
    if(ch==='/'){
      const {name,next}=readName(text,i);
      if(activeName(name,text,next,text.length,image))return name;
      i=next;continue;
    }
    i++;
  }
  return null;
}

// A raster image can legitimately expand past the per-stream cap (a 300 dpi grayscale
// page is ~8.4 MB). Its declared dimensions bound the expected output; the total
// inflate budget still caps memory across the document.
function imageInflateLimit(dict){
  if(dictName(dict,'subtype')!=='image')return null;
  const width=dictNumber(dict,'width');
  const height=dictNumber(dict,'height');
  const bits=dictNumber(dict,'bitspercomponent')||8;
  const color=/\/ColorSpace\s*(\[[^\]]*\]|\/[A-Za-z0-9]+)/.exec(dict)?.[1]||'';
  // ICCBased is usually RGB; Indexed/Separation are one sample per pixel. Unknown spaces
  // get the RGB width so a legitimate image is not rejected for under-declaring color.
  const components=/DeviceRGB/.test(color)?3:/DeviceCMYK/.test(color)?4:/DeviceGray/.test(color)?1:4;
  if(!width||!height)return null;
  const rowBytes=Math.ceil(width*components*bits/8);
  const predictorAt=findNameAny(dict,'predictor');
  const predictor=predictorAt<0?0:Number((/^\+?(\d+)/.exec(dict.slice(skipGap(dict,predictorAt)))||[])[1])||0;
  const expected=predictor>=10?height*(rowBytes+1):height*rowBytes;
  return expected+65536;
}

// PDF LZWDecode: MSB-first codes, 9-12 bit widths, clear=256, eod=257. EarlyChange=1 grows the
// width one code sooner than the table needs; /EarlyChange 0 postpones it. `complete` reports
// whether the end-of-data code was reached, so a truncated stream is not mistaken for a full one.
function decodeLZW(input,limit,early=1,started){
  const values=new Uint8Array(4096),prevCodes=new Uint16Array(4096),lengths=new Uint16Array(4096).fill(1,0,256);
  for(let i=0;i<256;i++)values[i]=i;
  const sequence=new Uint8Array(4096);
  const out=[];
  let codeLength=9,nextCode=258,prevCode=-1,seqLength=0,cached=0,cachedBits=0,at=0,complete=false;
  const readBits=n=>{
    while(cachedBits<n){
      if(at>=input.length)return null;
      cached=(cached<<8)|input[at++];cachedBits+=8;
    }
    cachedBits-=n;
    return (cached>>>cachedBits)&((1<<n)-1);
  };
  let ticks=0;
  for(;;){
    if((++ticks&0x3ff)===0&&Date.now()-started>PDF_MAX_WALL_MS)throw tooComplex('wall');
    const code=readBits(codeLength);
    if(code===null)break;
    if(code===256){codeLength=9;nextCode=258;prevCode=-1;seqLength=0;continue}
    if(code===257){complete=true;break}
    const hasPrev=seqLength>0;
    if(code<256){sequence[0]=code;seqLength=1}
    else if(code<nextCode){
      seqLength=lengths[code];
      for(let j=seqLength-1,q=code;j>=0;j--){sequence[j]=values[q];q=prevCodes[q]}
    }else if(code===nextCode&&hasPrev&&seqLength<4096){sequence[seqLength++]=sequence[0]}
    else return {out:null,complete:false};
    if(hasPrev&&nextCode<4096){
      prevCodes[nextCode]=prevCode;
      lengths[nextCode]=lengths[prevCode]+1;
      values[nextCode]=sequence[0];
      nextCode++;
      if(nextCode+early===(1<<codeLength)&&codeLength<12)codeLength++;
    }
    prevCode=code;
    if(out.length+seqLength>limit)throw tooComplex('inflate');
    for(let j=0;j<seqLength;j++)out.push(sequence[j]);
  }
  return {out:Buffer.from(out),complete};
}

// End of a '<<' or '[' span starting at `start`, honoring strings, comments and hex strings.
function spanEnd(text,start){
  const stack=[text[start]==='['?'[':'<<'];
  let i=start+(stack[0]==='['?1:2);
  while(i<text.length&&stack.length){
    const ch=text[i];
    if(ch==='%'){i=skipComment(text,i+1);continue}
    if(ch==='('){let depth=1;i++;while(i<text.length&&depth>0){if(text[i]==='\\'){i+=2;continue}if(text[i]==='(')depth++;else if(text[i]===')')depth--;i++}continue}
    if(ch==='<'){if(text[i+1]==='<'){stack.push('<<');i+=2;continue}i++;while(i<text.length&&text[i]!=='>')i++;i++;continue}
    if(ch==='['){stack.push('[');i++;continue}
    if(ch===']'){if(stack.at(-1)==='[')stack.pop();i++;continue}
    if(ch==='>'&&text[i+1]==='>'){if(stack.at(-1)==='<<')stack.pop();i+=2;continue}
    i++;
  }
  return stack.length?-1:i;
}

// First real '<<' in a span, skipping strings, comments and hex strings so a commented-out
// dictionary cannot be mistaken for the parameter dict a viewer would read.
function firstDictOpen(text){
  let i=0;
  while(i<text.length){
    const ch=text[i];
    if(ch==='%'){i=skipComment(text,i+1);continue}
    if(ch==='('){let depth=1;i++;while(i<text.length&&depth>0){if(text[i]==='\\'){i+=2;continue}if(text[i]==='(')depth++;else if(text[i]===')')depth--;i++}continue}
    if(ch==='<'){if(text[i+1]==='<')return i;i++;while(i<text.length&&text[i]!=='>')i++;i++;continue}
    i++;
  }
  return -1;
}

// The /DecodeParms value as inline text, the first dict inside an array form, null when the
// entry is absent or explicitly null, or 'indirect' when it is a reference the scanner cannot
// resolve. Parameter names are only read inside this span, so a decoy dictionary elsewhere in
// the stream dict cannot shadow them.
function decodeParmsText(dict){
  const at=findName(dict,'decodeparms');
  if(at<0)return null;
  const i=skipGap(dict,at);
  if(/^null\b/.test(dict.slice(i)))return null;
  const open=dict[i]==='<'&&dict[i+1]==='<'?'<<':dict[i]==='['?'[':null;
  if(!open)return 'indirect';
  const end=spanEnd(dict,i);
  if(end<0)return 'indirect';
  const span=dict.slice(i,end);
  if(open==='['){
    const inner=firstDictOpen(span);
    if(inner>=0){
      const innerEnd=spanEnd(span,inner);
      return innerEnd<0?'indirect':span.slice(inner,innerEnd);
    }
    const rest=span.slice(1,-1).replace(/%[^\n\r]*/g,'').split('').filter(ch=>!isSpace(ch)).join('');
    return rest===''||rest==='null'?null:'indirect';
  }
  return span;
}

// /DecodeParms changes what the decoded bytes mean: /Predictor filters them and /EarlyChange
// shifts LZW code widths.
function streamParms(dict){
  const parmsText=decodeParmsText(dict);
  if(parmsText==='indirect')throw tooComplex('decodeparms');
  const number=key=>{
    if(parmsText==null)return null;
    const at=findNameAny(parmsText,key);
    if(at<0)return null;
    const match=/^\+?(\d+)/.exec(parmsText.slice(skipGap(parmsText,at)));
    return match?Number(match[1]):null;
  };
  return {
    predictor:number('predictor')||0,
    colors:number('colors')||1,
    bits:number('bitspercomponent')||8,
    columns:number('columns')||1,
    early:number('earlychange')===0?0:1
  };
}

function paethPredictor(left,up,upLeft){
  const p=left+up-upLeft,pa=Math.abs(p-left),pb=Math.abs(p-up),pc=Math.abs(p-upLeft);
  return pa<=pb&&pa<=pc?left:pb<=pc?up:upLeft;
}

// Reverse the PNG (10-15) and TIFF (2) predictors so the scanner sees the bytes a viewer
// resolves, not the differenced encoding. An unreadable predictor is refused, never guessed.
function reversePredictor(buffer,parms){
  const {predictor,colors,bits,columns}=parms;
  const bpp=Math.max(1,Math.ceil(colors*bits/8));
  const rowBytes=Math.ceil(colors*bits*columns/8);
  if(rowBytes<=0)throw tooComplex('predictor');
  if(predictor===2){
    // TIFF predictor 2 adds whole samples; only 8-bit samples are byte-wise reversible here.
    if(bits!==8||buffer.length%rowBytes!==0)throw tooComplex('predictor');
    const out=Buffer.from(buffer);
    for(let row=0;row<out.length;row+=rowBytes){
      for(let i=bpp;i<rowBytes;i++)out[row+i]=(out[row+i]+out[row+i-bpp])&255;
    }
    return out;
  }
  const stride=rowBytes+1;
  if(predictor<10||predictor>15||buffer.length%stride!==0)throw tooComplex('predictor');
  const rows=buffer.length/stride,out=Buffer.alloc(rows*rowBytes),prior=Buffer.alloc(rowBytes);
  for(let r=0;r<rows;r++){
    const type=buffer[r*stride],src=r*stride+1,dst=r*rowBytes;
    for(let i=0;i<rowBytes;i++){
      const raw=buffer[src+i],left=i>=bpp?out[dst+i-bpp]:0,up=prior[i],upLeft=i>=bpp?prior[i-bpp]:0;
      let value;
      if(type===0)value=raw;
      else if(type===1)value=raw+left;
      else if(type===2)value=raw+up;
      else if(type===3)value=raw+((left+up)>>1);
      else if(type===4)value=raw+paethPredictor(left,up,upLeft);
      else throw tooComplex('predictor');
      out[dst+i]=value&255;
    }
    out.copy(prior,0,dst,dst+rowBytes);
  }
  return out;
}

function decodeStream(raw,dict,budget,started){
  const names=filterNames(dict);
  if(!names.length)return {decoded:raw,undecodable:false};
  if(names.length!==1)return {decoded:null,undecodable:true};
  const filter=names[0];
  const input=Buffer.from(raw,'latin1');
  if(filter==='asciihexdecode'){
    const hex=raw.replace(/[^0-9A-Fa-f]/g,'');const padded=hex.length%2?hex+'0':hex;
    const out=Buffer.from(padded,'hex');budget.left-=out.length;if(budget.left<0)throw tooComplex('inflate');
    return {decoded:out.toString('latin1'),undecodable:false};
  }
  if(filter==='ascii85decode'){
    const body=raw.replace(/\s+/g,'').replace(/^<~|~>$/g,'');
    if(body.length>PDF_MAX_BYTES)throw tooComplex('inflate');
    if(!/^[!-uz]*$/.test(body))return {decoded:null,undecodable:true};
    const allowance=Math.min(PDF_MAX_STREAM_INFLATE,budget.left);
    const out=[];let tuple=[];
    for(const ch of body){
      if(out.length>allowance)throw tooComplex('inflate');
      if(ch==='z'&&!tuple.length){out.push(0,0,0,0);continue}
      tuple.push(ch.charCodeAt(0)-33);
      if(tuple.length===5){let value=0;for(const part of tuple)value=value*85+part;out.push((value>>>24)&255,(value>>>16)&255,(value>>>8)&255,value&255);tuple=[]}
    }
    if(tuple.length){for(let i=tuple.length;i<5;i++)tuple.push(84);let value=0;for(const part of tuple)value=value*85+part;const bytes=[(value>>>24)&255,(value>>>16)&255,(value>>>8)&255,value&255];out.push(...bytes.slice(0,tuple.length-1))}
    const buffer=Buffer.from(out);budget.left-=buffer.length;if(budget.left<0)throw tooComplex('inflate');
    return {decoded:buffer.toString('latin1'),undecodable:false};
  }
  // The image estimate can only raise the generic cap: predictor rows may be shorter than
  // image rows, so a small estimate must never reject a stream that fits the standard limit.
  const streamAllowance=()=>Math.min(Math.max(PDF_MAX_STREAM_INFLATE,imageInflateLimit(dict)??0),budget.left);
  if(filter==='lzwdecode'){
    const parms=streamParms(dict);
    const allowance=streamAllowance();
    if(allowance<=0)throw tooComplex('inflate');
    const decoded=decodeLZW(input,allowance,parms.early,started);
    if(decoded.out==null)return {decoded:null,undecodable:true};
    // A stream that ends before its eod code is truncated. Its decoded prefix is still scanned
    // for content streams, but an object stream must never be trusted half-read.
    if(!decoded.complete&&dictName(dict,'type')==='objstm')return {decoded:null,undecodable:true};
    budget.left-=decoded.out.length;if(budget.left<0)throw tooComplex('inflate');
    const buffer=parms.predictor>1?reversePredictor(decoded.out,parms):decoded.out;
    return {decoded:buffer.toString('latin1'),undecodable:false};
  }
  if(filter!=='flatedecode')return {decoded:null,undecodable:true};
  const allowance=streamAllowance();
  if(allowance<=0)throw tooComplex('inflate');
  let out;
  try{out=zlib.inflateSync(input,{maxOutputLength:allowance})}
  catch(error){if(error&&(error.code==='ERR_BUFFER_TOO_LARGE'||/larger than/.test(error.message||'')))throw tooComplex('inflate');throw Object.assign(new Error('truncated stream'),{code:'PDF_DAMAGED'})}
  budget.left-=out.length;if(budget.left<0)throw tooComplex('inflate');
  const parms=streamParms(dict);
  const buffer=parms.predictor>1?reversePredictor(out,parms):out;
  return {decoded:buffer.toString('latin1'),undecodable:false};
}

function resolveObjectNumber(text,number,offsets,hops){
  if(hops>PDF_MAX_LENGTH_HOPS)throw tooComplex('length-hops');
  const offset=offsets.get(number);
  if(offset==null||offset<0)return null;
  const objText=text.slice(offset,Math.min(text.length,offset+512));
  const header=new RegExp(`^${number}\\s+\\d+\\s+obj\\b`).exec(objText);
  if(!header)return null;
  const value=skipSpace(objText,header[0].length);
  const next=/^(\d+)\s+\d+\s+R\b/.exec(objText.slice(value));
  if(next)return resolveObjectNumber(text,Number(next[1]),offsets,hops+1);
  const direct=/^\+?(\d+)/.exec(objText.slice(value));
  return direct?Number(direct[1]):null;
}

function resolveLength(text,dictStart,streamAt,offsets){
  const dict=text.slice(dictStart,streamAt);
  const at=dict.lastIndexOf('/Length');
  if(at<0)return null;
  let i=skipSpace(dict,at+7);
  const ref=/^(\d+)\s+\d+\s+R\b/.exec(dict.slice(i));
  if(!ref){const direct=/^\+?(\d+)/.exec(dict.slice(i));return direct?Number(direct[1]):null}
  return resolveObjectNumber(text,Number(ref[1]),offsets,1);
}

function hasCatalog(text){
  let i=0;
  while(i<text.length){
    const ch=text[i];
    if(ch==='%'){i=skipComment(text,i+1);continue}
    if(text.startsWith('stream',i)&&!/[A-Za-z0-9]/.test(text[i-1]||'')){const end=findEndstream(text,i);i=end<0?text.length:end+9;continue}
    if(ch==='('){let nested=1;i++;while(i<text.length&&nested>0){if(text[i]==='\\'){i+=2;continue}if(text[i]==='(')nested++;else if(text[i]===')')nested--;i++}continue}
    if(ch==='<'&&text[i+1]==='<'){i+=2;continue}
    if(ch==='<'){i++;while(i<text.length&&text[i]!=='>')i++;i++;continue}
    if(ch==='/'){
      const {name,next}=readName(text,i);
      if(name==='type'){const at=skipGap(text,next);if(text[at]==='/'){const value=readName(text,at);if(value.name==='catalog')return true}}
      i=next;continue;
    }
    i++;
  }
  return false;
}

function parseXrefTable(text,offset,offsets,started){
  let i=skipSpace(text,offset);
  if(!text.startsWith('xref',i))return false;
  i+=4;
  while(i<text.length){
    if(Date.now()-started>PDF_MAX_WALL_MS)throw tooComplex('wall');
    i=skipSpace(text,i);
    if(text.startsWith('trailer',i))return true;
    const header=/^(\d+)\s+(\d+)/.exec(text.slice(i,i+32));
    if(!header)return false;
    const start=Number(header[1]),count=Math.min(Number(header[2]),PDF_MAX_OBJECTS);
    i=skipSpace(text,i+header[0].length);
    for(let entry=0;entry<count;entry++){
      const line=/^(\d{1,10})\s+(\d{1,5})\s+([nf])/.exec(text.slice(i,i+24));
      if(!line)return false;
      if(line[3]==='n'&&!offsets.has(start+entry))offsets.set(start+entry,Number(line[1]));
      i=skipSpace(text,i+line[0].length);
    }
    if(offsets.size>PDF_MAX_OBJECTS)throw tooComplex('objects');
  }
  return false;
}

function parseXrefStream(text,offset,offsets,started,budget){
  const header=/(?<!\d)(\d+)\s+(\d+)\s+obj\b/.exec(text.slice(offset,offset+64));
  if(!header)return false;
  const dictStart=offset+header.index+header[0].length;
  const streamAt=findKeyword(text,'stream',dictStart,dictStart+4096);
  if(streamAt<0)return false;
  const dict=text.slice(dictStart,streamAt);
  if(dictName(dict,'type')!=='xref')return false;
  const widths=/\/W\s*\[\s*(\d+)\s+(\d+)\s+(\d+)\s*\]/.exec(dict);
  if(!widths)return false;
  const widthValues=widths.slice(1).map(Number);
  if(!widthValues.every(width=>Number.isInteger(width)&&width>=0&&width<=8))return false;
  const size=dictNumber(dict,'size')||0;
  const indexMatch=/\/Index\s*\[([^\]]*)\]/.exec(dict);
  const index=indexMatch?indexMatch[1].trim().split(/\s+/).map(Number):[0,size];
  const length=resolveLength(text,dictStart,streamAt,offsets);
  if(length==null)return false;
  let start=streamAt+6;if(text[start]==='\r')start++;if(text[start]==='\n')start++;
  const raw=text.slice(start,start+length);
  if(raw.length<length)return false;
  const decoded=decodeStream(raw,dict,budget,started).decoded;
  if(decoded==null)return false;
  const bytes=Buffer.from(decoded,'latin1');
  const [w1,w2,w3]=widthValues;
  let cursor=0,total=0;
  for(let pair=0;pair<index.length;pair+=2){
    const first=index[pair],count=Math.min(index[pair+1]||0,PDF_MAX_OBJECTS);
    for(let entry=0;entry<count;entry++){
      if(++total>PDF_MAX_OBJECTS)throw tooComplex('objects');
      if((total&0x3ff)===0&&Date.now()-started>PDF_MAX_WALL_MS)throw tooComplex('wall');
      const read=width=>{if(cursor+width>bytes.length)throw new Error('truncated xref');let value=0;for(let byte=0;byte<width;byte++){value=value*256+bytes[cursor++]}return value};
      const type=w1===0?1:read(w1);
      const field2=read(w2);
      const field3=read(w3);
      const number=first+entry;
      if(type===1&&!offsets.has(number))offsets.set(number,field2);
      if(type===2&&!offsets.has(number))offsets.set(number,-1);
    }
  }
  return true;
}

// A real endstream is a token: whitespace before it and whitespace or EOF after it. Payload
// text such as `endstream(` must not terminate a resynchronised stream.
function findEndstream(text,from){
  let at=text.indexOf('endstream',from);
  while(at>=0){
    const before=at===0?32:text.charCodeAt(at-1);
    const after=at+9>=text.length?32:text.charCodeAt(at+9);
    if((before===32||before===10||before===13||before===9||before===0||before===12)&&(after===32||after===10||after===13||after===9||after===0||after===12))return at;
    at=text.indexOf('endstream',at+9);
  }
  return -1;
}

function findKeyword(text,keyword,from,limit){
  const end=Math.min(text.length,limit);
  let i=from;
  while(i<end){
    const ch=text[i];
    if(ch==='%'){i=skipComment(text,i+1,end);continue}
    if(ch==='('){let depth=1;i++;while(i<end&&depth>0){if(text[i]==='\\'){i+=2;continue}if(text[i]==='(')depth++;else if(text[i]===')')depth--;i++}continue}
    if(ch==='<'&&text[i+1]==='<'){i+=2;continue}
    if(ch==='<'){i++;while(i<end&&text[i]!=='>')i++;i++;continue}
    if(text.startsWith(keyword,i)&&!/[A-Za-z0-9]/.test(text[i-1]||''))return i;
    i++;
  }
  return -1;
}

function buildOffsets(text,started){
  const offsets=new Map();
  const budget={left:PDF_MAX_TOTAL_INFLATE};
  let parsed=false;
  const startxref=text.lastIndexOf('startxref');
  if(startxref>=0){
    const match=/startxref\s+(\d+)/.exec(text.slice(startxref,startxref+40));
    if(match){
      let offset=Number(match[1]),revisions=0;
      const seen=new Set();
      while(offset>=0&&offset<text.length&&!seen.has(offset)){
        if(revisions++>=PDF_MAX_REVISIONS)throw tooComplex('revisions');
        seen.add(offset);
        if(parseXrefTable(text,offset,offsets,started)||parseXrefStream(text,offset,offsets,started,budget))parsed=true;
        else break;
        const dict=text.slice(offset,Math.min(text.length,offset+4096));
        const prev=/\/Prev\s+(\d+)/.exec(dict);
        if(!prev)break;
        offset=Number(prev[1]);
      }
    }
  }
  if(!offsets.size){
    let count=0;
    for(const match of text.matchAll(/(?<!\d)(\d+)\s+(\d+)\s+obj\b/g)){
      if(++count>PDF_MAX_OBJECTS)throw tooComplex('objects');
      if(!offsets.has(Number(match[1])))offsets.set(Number(match[1]),match.index);
    }
  }
  return {offsets,parsed};
}

function scanDocument(text,offsets,started,budget){
  let i=0,depth=0,inHex=false,streams=0;
  while(i<text.length){
    if((i&0x3fff)===0&&Date.now()-started>PDF_MAX_WALL_MS)throw tooComplex('wall');
    const ch=text[i];
    if(inHex){if(ch==='>')inHex=false;i++;continue}
    if(depth>0){if(ch==='\\'){i+=2;continue}if(ch==='(')depth++;else if(ch===')')depth--;i++;continue}
    if(ch==='%'){i=skipComment(text,i+1);continue}
    if(ch==='('){depth=1;i++;continue}
    if(ch==='<'&&text[i+1]==='<'){i+=2;continue}
    if(ch==='<'){inHex=true;i++;continue}
    if(ch==='>'){i++;continue}
    if(text.startsWith('stream',i)&&!/[A-Za-z0-9]/.test(text[i-1]||'')){
      if(++streams>PDF_MAX_OBJECTS)throw tooComplex('objects');
      const objAt=text.lastIndexOf(' obj',i);
      const dictStart=objAt<0?Math.max(0,i-8192):objAt+4;
      const dict=text.slice(dictStart,i);
      const length=resolveLength(text,dictStart,i,offsets);
      let start=i+6;if(text[start]==='\r')start++;if(text[start]==='\n')start++;
      let end=-1;
      if(length!=null&&length>=0&&start+length<=text.length){
        const at=skipSpace(text,start+length);
        if(text.startsWith('endstream',at))end=start+length;
      }
      const resync=findEndstream(text,start);
      if(end<0)end=resync;
      if(end<0)throw new Error('missing endstream');
      const image=dictName(dict,'subtype')==='image'&&dictName(dict,'type')!=='objstm';
      let raw=text.slice(start,end);
      let decoded,undecodable;
      try{({decoded,undecodable}=decodeStream(raw,dict,budget,started))}
      catch(error){
        // A short /Length can hide a final whitespace-valued compressed byte. Retry once
        // with the bytes up to the verified endstream; a genuinely truncated stream has
        // no extra bytes and still fails.
        if(error.code!=='PDF_DAMAGED'||resync<=end)throw error;
        raw=text.slice(start,resync);end=resync;
        ({decoded,undecodable}=decodeStream(raw,dict,budget,started));
      }
      if(undecodable&&dictName(dict,'type')==='objstm')throw tooComplex('undecodable-object-stream');
      const payload=decoded??(undecodable?raw:null);
      if(payload!=null){
        const found=scanNames(payload,started,image);
        if(found)return found;
      }
      i=Math.min(text.length,end+9);
      continue;
    }
    if(ch==='/'){
      const {name,next}=readName(text,i);
      if(activeName(name,text,next))return name;
      i=next;continue;
    }
    i++;
  }
  return null;
}

export function pdfVerdict(bytes){
  const started=Date.now();
  try{
    if(!Buffer.isBuffer(bytes))return {ok:false,reason:'damaged',detail:'not a buffer'};
    if(bytes.length<8||bytes.length>PDF_MAX_BYTES)return {ok:false,reason:'damaged',detail:'size'};
    const text=bytes.toString('latin1');
    if(!text.startsWith('%PDF-'))return {ok:false,reason:'damaged',detail:'header'};
    const hasTrailer=text.includes('trailer')||/\/Type\s*\/XRef\b/.test(text);
    const startxref=text.lastIndexOf('startxref');
    if(startxref<0)return {ok:false,reason:'damaged',detail:'missing startxref'};
    const match=/startxref\s+(\d+)/.exec(text.slice(startxref,startxref+40));
    if(!match)return {ok:false,reason:'damaged',detail:'startxref'};
    const offset=Number(match[1]);
    if(!(offset>=0&&offset<text.length))return {ok:false,reason:'damaged',detail:'startxref range'};
    const {offsets,parsed}=buildOffsets(text,started);
    if(!parsed&&!hasTrailer)return {ok:false,reason:'damaged',detail:'unreadable xref'};
    if(offsets.size===0||!hasCatalog(text))return {ok:false,reason:'damaged',detail:'empty document'};
    const budget={left:PDF_MAX_TOTAL_INFLATE};
    const found=scanDocument(text,offsets,started,budget);
    if(found)return {ok:false,reason:'active-content',detail:found};
    return {ok:true};
  }catch(error){
    if(error&&error.code==='PDF_TOO_COMPLEX')return {ok:false,reason:'too-complex',detail:error.detail||'budget'};
    return {ok:false,reason:'damaged',detail:String(error&&error.message||error)};
  }
}
