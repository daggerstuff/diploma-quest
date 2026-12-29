// Ellie's Slots: the 5x3, 20-payline engine.
//
// The engine is pure: seeds in, reels and payouts out. The server owns the wallet
// and the ticket counter; clients only render the result.
import crypto from 'node:crypto';

export const HR_REELS=5;
export const HR_ROWS=3;
export const HR_STRIP_LENGTH=65;
export const HR_LINES=20;
export const HR_BET_OPTIONS=[1,2,5,10];

export const HR_SYMBOLS=['diamond','seven','bell','cherry','lemon','orange','a','k','q','j','ten','wild','star'];
export const HR_PAYTABLE={
  diamond:{3:50,4:200,5:1000},
  seven:{3:25,4:100,5:500},
  bell:{3:15,4:50,5:250},
  cherry:{3:10,4:30,5:150},
  lemon:{3:8,4:25,5:100},
  orange:{3:6,4:20,5:80},
  a:{3:4,4:10,5:50},
  k:{3:3,4:8,5:40},
  q:{3:2,4:6,5:30},
  j:{3:2,4:5,5:25},
  ten:{3:1,4:4,5:20}
};
export const HR_PAYLINES=[
  [0,0,0,0,0],[1,1,1,1,1],[2,2,2,2,2],
  [0,1,0,1,0],[1,0,1,0,1],[2,1,2,1,2],
  [0,0,1,1,2],[2,2,1,1,0],[1,2,1,2,1],
  [0,1,1,1,0],[2,1,1,1,2],[1,0,0,0,1],
  [1,2,2,2,1],[0,1,2,1,0],[2,1,0,1,2],
  [0,2,0,2,0],[2,0,2,0,2],[1,0,2,0,1],
  [1,2,0,2,1],[0,0,2,2,0]
];

function buildReel(symbols){
  const reel=new Array(HR_STRIP_LENGTH).fill(null);
  const step=HR_STRIP_LENGTH/symbols.length;
  symbols.forEach((symbol,index)=>{reel[Math.floor(index*step)]=symbol});
  return reel;
}
export {buildReel};
const CORE=['ten','ten','ten','j','j','j','q','q','q','k','k','k','a','a','a','orange','orange','orange','lemon','lemon','lemon','cherry','cherry','cherry','bell','bell','bell','seven','seven','seven','diamond','diamond','diamond'];
export const HR_BASE_REELS=[
  buildReel(['wild',...CORE]),
  buildReel(['wild',...CORE]),
  buildReel(['wild','wild',...CORE]),
  buildReel(['wild','wild',...CORE]),
  buildReel(['wild','wild','wild',...CORE])
];

// Star scatter overlay: hash % HR_STAR_MODULUS === 0 replaces the strip symbol.
export const HR_STAR_MODULUS=64;
function hash(serverSeed,clientSeed,nonce,reel,row=0){
  return crypto.createHash('sha256').update(`${serverSeed}|${clientSeed}|${nonce}|${reel}|${row}`).digest().readUInt32BE(0);
}
// The default machine's engine config. World machines (server/machines.mjs) carry
// the same fields with themed symbols; spinRound stays pure either way.
export const CLASSIC_MACHINE={
  id:'ellies-slots',reels:HR_BASE_REELS,paylines:HR_PAYLINES,paytable:HR_PAYTABLE,
  stripLength:HR_STRIP_LENGTH,lines:HR_LINES,scatter:'star',scatterModulus:HR_STAR_MODULUS,
  wild:'wild',wildOnlyPays:'diamond',betOptions:HR_BET_OPTIONS
};

export function evaluateLine(symbols,machine=CLASSIC_MACHINE){
  const wild=machine.wild,scatter=machine.scatter;
  // A payline starts at reel 1. A leading scatter or blank breaks it; a leading wild
  // takes its identity from the first real symbol, and a wild-only run pays as the
  // machine's top symbol.
  const first=symbols[0];
  if(first===scatter||first===null)return null;
  let wilds=0;
  while(wilds<symbols.length&&symbols[wilds]===wild)wilds++;
  let effective;
  if(wilds>=symbols.length)effective=machine.wildOnlyPays;
  else if(first===wild){
    const next=symbols[wilds];
    if(next===scatter||next===null)effective=machine.wildOnlyPays;
    else effective=next;
  }else effective=first;
  let count=0;
  for(const symbol of symbols){
    if(symbol===effective||symbol===wild)count++;
    else break;
  }
  if(count<3)return null;
  const multiplier=machine.paytable[effective]?.[count];
  return multiplier?{symbol:effective,count,multiplier}:null;
}

// stops is test-only: DQ_CASINO_TEST passes explicit stop positions so integration tests can
// choose the exact reels instead of hunting for a lucky seed.
export function spinRound({serverSeed,clientSeed,nonce,betPerLine,lines,stops,machine}){
  const m=machine||CLASSIC_MACHINE;
  const strip=m.stripLength||HR_STRIP_LENGTH;
  const forced=Array.isArray(stops)&&stops.length===HR_REELS;
  const resolved=forced?stops:Array.from({length:HR_REELS},(_,reel)=>hash(serverSeed,clientSeed,nonce,reel)%strip);
  const reels=resolved.map((position,reel)=>Array.from({length:HR_ROWS},(_,row)=>{
    if(!forced&&hash(serverSeed,clientSeed,nonce,reel,row+1)%(m.scatterModulus||HR_STAR_MODULUS)===0)return m.scatter;
    return m.reels[reel][(position+row)%strip];
  }));
  const active=lines??m.lines??HR_LINES;
  const totalBet=betPerLine*active;
  const wins=[];
  let payout=0;
  for(let index=0;index<active;index++){
    const pattern=m.paylines[index];
    const symbols=pattern.map((row,reel)=>reels[reel][row]);
    const win=evaluateLine(symbols,m);
    if(!win)continue;
    const multiplier=win.multiplier;
    const coins=multiplier*totalBet;
    wins.push({line:index,symbol:win.symbol,count:win.count,multiplier,payout:coins,cells:pattern.slice(0,win.count).map((row,reel)=>[reel,row])});
    payout+=coins;
  }
  let scatters=0;
  for(const reel of reels)for(const symbol of reel)if(symbol===m.scatter)scatters++;
  return {reels,stops:resolved,wins,payout,scatters};
}
