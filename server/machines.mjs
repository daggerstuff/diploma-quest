// The arcade machine registry (Arcade Evolution M3 / DIP-360).
//
// Every machine is a reskin over the proven 5x3 engine: themed symbol ids, glyphs
// and stage dressing, but the same payline math, the same reel distribution shape
// and the same EV band. World machines unlock through study (trail progress) —
// the unlock rule is evaluated in economy.mjs, which owns trailSteps.
//
// Engine fields consumed by spinRound (high-roller.mjs):
//   id, reels, paylines, paytable, stripLength, lines, scatter, scatterModulus,
//   wild, wildOnlyPays, betOptions
// Presentation fields consumed by casinoView: name, subtitle, worldIndex,
// artKey, glyphs (symbol id -> short glyph), unlock ({type:'world-steps',world,steps}).
import {
  HR_STRIP_LENGTH, HR_LINES, HR_BET_OPTIONS, HR_PAYLINES, HR_STAR_MODULUS,
  CLASSIC_MACHINE, buildReel,
} from './high-roller.mjs';

const CLASSIC={
  ...CLASSIC_MACHINE,
  name:"Ellie's Slots",subtitle:'The house original',worldIndex:-1,artKey:'classic',
  glyphs:null,unlock:null,
};

// The Number Forge (world 1, Mathematics): digits 0-9 plus π. The reel strips carry
// each symbol three times in the same low-to-high payout order as the classic CORE,
// so the win-count distribution — and therefore the EV — is identical; only the
// labels and art differ.
const FORGE_CORE=[
  'zero','zero','zero','one','one','one','two','two','two','three','three','three',
  'four','four','four','five','five','five','six','six','six','seven','seven','seven',
  'eight','eight','eight','nine','nine','nine','pi','pi','pi'
];
const FORGE_RANKS={
  zero:{3:1,4:4,5:20},one:{3:2,4:5,5:25},two:{3:2,4:6,5:30},three:{3:3,4:8,5:40},
  four:{3:4,4:10,5:50},five:{3:6,4:20,5:80},six:{3:8,4:25,5:100},
  seven:{3:10,4:30,5:150},eight:{3:15,4:50,5:250},nine:{3:25,4:100,5:500},
  pi:{3:50,4:200,5:1000}
};
const FORGE={
  id:'number-forge',
  reels:[
    buildReel(['wild',...FORGE_CORE]),
    buildReel(['wild',...FORGE_CORE]),
    buildReel(['wild','wild',...FORGE_CORE]),
    buildReel(['wild','wild',...FORGE_CORE]),
    buildReel(['wild','wild','wild',...FORGE_CORE])
  ],
  paylines:HR_PAYLINES,paytable:FORGE_RANKS,
  stripLength:HR_STRIP_LENGTH,lines:HR_LINES,scatter:'star',scatterModulus:HR_STAR_MODULUS,
  wild:'wild',wildOnlyPays:'pi',betOptions:HR_BET_OPTIONS,
  name:'The Number Forge',subtitle:'Mathematics world machine',worldIndex:1,artKey:'number-forge',
  glyphs:{zero:'0',one:'1',two:'2',three:'3',four:'4',five:'5',six:'6',seven:'7',eight:'8',nine:'9',pi:'π',wild:'W',star:'★'},
  unlock:{type:'world-steps',world:1,steps:1}
};

export const MACHINES=[CLASSIC,FORGE];
const BY_ID=new Map(MACHINES.map(m=>[m.id,m]));
export const DEFAULT_MACHINE_ID=CLASSIC.id;
export function machineById(id){return BY_ID.get(id)||null}

// Boot-time registry validation: a bad machine must fail at import, not at spin
// time. Checks ids, payline bounds, paytable coverage and reel-strip shape.
function validateMachines(){
  const ids=new Set();
  for(const m of MACHINES){
    if(!m.id||typeof m.id!=='string')throw new Error('machine: missing id');
    if(ids.has(m.id))throw new Error('machine: duplicate id '+m.id);
    ids.add(m.id);
    if(!Array.isArray(m.reels)||m.reels.length!==5)throw new Error(`machine ${m.id}: needs 5 reels`);
    for(const reel of m.reels){
      if(!Array.isArray(reel)||reel.length!==m.stripLength)throw new Error(`machine ${m.id}: reel strip length mismatch`);
      for(const symbol of reel){
        if(symbol!==null&&symbol!==m.wild&&symbol!==m.scatter&&!m.paytable[symbol])
          throw new Error(`machine ${m.id}: strip symbol "${symbol}" has no paytable entry`);
      }
    }
    if(!Array.isArray(m.paylines)||m.paylines.length<m.lines)throw new Error(`machine ${m.id}: payline count below line count`);
    for(const pattern of m.paylines){
      if(!Array.isArray(pattern)||pattern.length!==5)throw new Error(`machine ${m.id}: payline must span 5 reels`);
      for(const row of pattern)if(!Number.isInteger(row)||row<0||row>2)throw new Error(`machine ${m.id}: payline row out of bounds`);
    }
    for(const [symbol,ranks] of Object.entries(m.paytable)){
      if(symbol===m.wild||symbol===m.scatter)throw new Error(`machine ${m.id}: wild/scatter must not be in the paytable`);
      for(const count of [3,4,5])if(!Number.isInteger(ranks[count])||ranks[count]<1)throw new Error(`machine ${m.id}: ${symbol} missing ${count}-of-a-kind payout`);
      if(!(ranks[5]>ranks[4]&&ranks[4]>ranks[3]))throw new Error(`machine ${m.id}: ${symbol} payouts must increase with count`);
    }
    if(!m.paytable[m.wildOnlyPays])throw new Error(`machine ${m.id}: wildOnlyPays must name a paytable symbol`);
    if(!m.glyphs)continue;
    const paying=new Set(m.reels.flat().filter(s=>s&&s!==m.wild&&s!==m.scatter));
    for(const symbol of paying)if(!(symbol in m.glyphs))throw new Error(`machine ${m.id}: glyph missing for "${symbol}"`);
    if(!(m.wild in m.glyphs)||!(m.scatter in m.glyphs))throw new Error(`machine ${m.id}: glyph missing for wild/scatter`);
  }
}
validateMachines();

// The picker payload: engine fields stay server-side; clients get identity,
// lock state (filled in by economy.mjs), the glyph map for rendering and the
// payline/wild/scatter contract the celebration layer needs for honest
// anticipation (docs/CELEBRATION.md). Paylines are static published math.
export function machinePublic(m,locked,unlockHint){
  return {id:m.id,name:m.name,subtitle:m.subtitle,worldIndex:m.worldIndex,artKey:m.artKey,
    locked:!!locked,unlockHint:unlockHint||'',glyphs:m.glyphs||null,
    betOptions:m.betOptions||HR_BET_OPTIONS,maxLines:m.lines||HR_LINES,
    paylines:m.paylines,wild:m.wild,scatter:m.scatter};
}
