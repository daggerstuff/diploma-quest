/* Pixel icon set — hand-drawn SVG, crispEdges, replaces every emoji. */
const P = {
  // [fill-color] shorthand palette
  gold:'#ffd75e', grass:'#63c74d', sky:'#5dc9fa', rose:'#ff77a8',
  cream:'#f2ead8', slate:'#8f9bb3', ink:'#1a1c2c', ink2:'#24283e',
  ink4:'#12142a', plum:'#b55088', peach:'#ffccaa', plum2:'#7a2e3d',
  gold2:'#b8862e', grass2:'#3e8948', sky2:'#124e88', violet:'#8b7ec8',
  sun:'#ffa300', brown:'#ab5236', lav:'#83769c', teal:'#38b7c6'
};
function svg(vb, body, cls=''){
  return `<svg class="pixel-icon ${cls}" viewBox="0 0 ${vb} ${vb}" fill="none" shape-rendering="crispEdges" aria-hidden="true">${body}</svg>`;
}
const ICONS = {
  emblem: svg(24, `<rect x="2" y="2" width="20" height="20" fill="${P.ink4}"/><path d="M6 18L12 5l6 13h-3l-3-6-3 6z" fill="${P.gold}"/><rect x="10" y="15" width="4" height="3" fill="${P.gold}"/>`),
  dashboard: svg(16, `<rect x="1" y="1" width="14" height="14" fill="${P.ink4}"/><rect x="3" y="3" width="5" height="5" fill="${P.gold}"/><rect x="9" y="3" width="4" height="5" fill="${P.sky}"/><rect x="3" y="9" width="10" height="4" fill="${P.grass}"/>`),
  quests: svg(16, `<path d="M9 1L3 9h4l-1 6 7-9H8l1-5z" fill="${P.gold}"/>`),
  map: svg(16, `<rect x="1" y="2" width="14" height="12" fill="${P.ink4}"/><path d="M1 2h4v12H1z" fill="${P.grass2}"/><path d="M11 2h4v12h-4z" fill="${P.sky2}"/><path d="M5 2h6v12H5z" fill="${P.ink2}"/><rect x="7" y="6" width="2" height="2" fill="${P.rose}"/>`),
  shop: svg(16, `<path d="M2 5h12v2H2z" fill="${P.gold2}"/><path d="M3 7h10v7H3z" fill="${P.brown}"/><path d="M6 2c0-1 1-2 2-2s2 1 2 2v1h-2V2c0 0-1 0-1 1v0H6z" fill="${P.gold}"/><rect x="7" y="9" width="2" height="2" fill="${P.gold}"/>`),
  import: svg(16, `<rect x="1" y="1" width="14" height="14" fill="${P.ink4}"/><rect x="3" y="3" width="10" height="2" fill="${P.teal}"/><rect x="3" y="7" width="10" height="2" fill="${P.cream}"/><rect x="3" y="11" width="6" height="2" fill="${P.teal}"/>`),
  master: svg(16, `<path d="M2 14V5l4 3 2-5 2 5 4-3v9z" fill="${P.gold}"/><rect x="7" y="11" width="2" height="2" fill="${P.ink4}"/>`),
  users: svg(16, `<rect x="2" y="5" width="5" height="5" fill="${P.sky}"/><rect x="9" y="5" width="5" height="5" fill="${P.grass}"/><rect x="1" y="11" width="7" height="3" fill="${P.ink2}"/><rect x="8" y="11" width="7" height="3" fill="${P.ink2}"/>`),
  coin: svg(16, `<rect x="2" y="2" width="12" height="12" fill="${P.gold}"/><rect x="2" y="2" width="12" height="3" fill="#ffe793"/><rect x="2" y="11" width="12" height="3" fill="${P.gold2}"/><path d="M7 4h2v8H7z" fill="${P.gold2}"/>`),
  heart: svg(16, `<path d="M5 3h2v2h2V3h2v2h2v4h-2v2h-2v2H9v-2H7v-2H5V5z" fill="${P.rose}" transform="translate(0,1)"/>`),
  sparkle: svg(16, `<path d="M8 1l2 5 5 2-5 2-2 5-2-5-5-2 5-2z" fill="${P.gold}"/>`),
  scroll: svg(24, `<rect x="4" y="2" width="16" height="20" fill="#e8dcb8"/><rect x="4" y="2" width="16" height="3" fill="#c9b98a"/><rect x="4" y="19" width="16" height="3" fill="#c9b98a"/><rect x="7" y="7" width="10" height="2" fill="${P.brown}"/><rect x="7" y="11" width="10" height="2" fill="${P.brown}"/><rect x="7" y="15" width="6" height="2" fill="${P.brown}"/>`),
  hammer: svg(24, `<rect x="3" y="14" width="6" height="7" fill="${P.brown}"/><rect x="10" y="4" width="11" height="6" fill="${P.slate}"/><rect x="12" y="10" width="4" height="6" fill="${P.brown}"/><rect x="10" y="4" width="11" height="2" fill="#c8c4ae"/>`),
  flask: svg(24, `<path d="M9 2h6v3h-1v5l5 9a2 2 0 0 1-2 3H7a2 2 0 0 1-2-3l5-9V5H9z" fill="${P.teal}"/><rect x="9" y="2" width="6" height="2" fill="#c8f4ff"/><rect x="9" y="14" width="7" height="4" fill="${P.grass}"/>`),
  scroll2: svg(24, `<rect x="5" y="2" width="14" height="20" fill="#e8dcb8"/><rect x="3" y="2" width="3" height="20" fill="${P.brown}"/><rect x="18" y="2" width="3" height="20" fill="${P.brown}"/><rect x="9" y="7" width="7" height="2" fill="${P.brown}"/><rect x="9" y="11" width="7" height="2" fill="${P.brown}"/><rect x="9" y="15" width="4" height="2" fill="${P.brown}"/>`),
  shield: svg(24, `<path d="M4 3h16v10c0 5-4 8-8 8-4 0-8-3-8-8z" fill="${P.sky2}"/><path d="M4 3h16v3H4z" fill="${P.sky}"/><path d="M11 7h2v6h-2z" fill="${P.gold}"/><path d="M9 9h6v2H9z" fill="${P.gold}"/>`),
  planet: svg(24, `<circle cx="12" cy="12" r="6" fill="${P.grass}"/><path d="M12 6a6 6 0 0 1 0 12 8 8 0 0 0 0-12z" fill="${P.grass2}"/><rect x="2" y="10" width="20" height="2" fill="#c8a06a" transform="rotate(-15 12 12)"/><rect x="2" y="12" width="20" height="2" fill="#a67c4d" transform="rotate(-15 12 12)"/>`),
  star: svg(24, `<path d="M12 2l3 8h7l-6 4 2 8-6-5-6 5 2-8-6-4h7z" fill="${P.gold}"/><path d="M12 2l3 8h-6z" fill="#ffe793"/>`),
  fox: svg(24, `<path d="M3 4l5 3h8l5-3v8c0 6-4 9-9 9S3 18 3 12z" fill="#e8843c"/><path d="M3 4l5 3-2 3z" fill="#fff1e8"/><path d="M21 4l-5 3 2 3z" fill="#fff1e8"/><rect x="8" y="11" width="2" height="2" fill="${P.ink4}"/><rect x="14" y="11" width="2" height="2" fill="${P.ink4}"/><rect x="11" y="14" width="2" height="2" fill="${P.ink4}"/><path d="M6 8h12v2H6z" fill="#fff1e8" opacity=".5"/>`),
  dragon: svg(24, `<path d="M3 6c4-3 9-3 12 0l6-3-2 6 2 6-6-1c-3 3-8 3-12 0 2-1 3-2 3-4S5 7 3 6z" fill="${P.grass2}"/><rect x="8" y="8" width="2" height="2" fill="${P.gold}"/><rect x="13" y="8" width="2" height="2" fill="${P.gold}"/>`),
  cat: svg(24, `<path d="M4 4l4 3h8l4-3v8c0 6-3 9-8 9s-8-3-8-9z" fill="#4a4e69"/><path d="M4 4l4 3-1 2z" fill="#d9cfc3"/><path d="M20 4l-4 3 1 2z" fill="#d9cfc3"/><rect x="8" y="11" width="2" height="2" fill="${P.grass}"/><rect x="14" y="11" width="2" height="2" fill="${P.grass}"/><rect x="11" y="14" width="2" height="1" fill="${P.rose}"/>`),
  unicorn: svg(24, `<path d="M14 3l3 3h4l-3 4 1 4-4-1-4 3c-5 0-8-3-8-7 0-3 3-6 7-6z" fill="#f2e3ff"/><path d="M17 2l2 4-4-1z" fill="${P.gold}"/><rect x="9" y="9" width="2" height="2" fill="${P.violet}"/><rect x="14" y="9" width="2" height="2" fill="${P.violet}"/>`),
  owl: svg(24, `<path d="M4 4h16v10c0 6-4 8-8 8s-8-2-8-8z" fill="${P.brown}"/><circle cx="8" cy="10" r="3" fill="#e8dcb8"/><circle cx="16" cy="10" r="3" fill="#e8dcb8"/><rect x="7" y="9" width="2" height="2" fill="${P.ink4}"/><rect x="15" y="9" width="2" height="2" fill="${P.ink4}"/><path d="M10 14l2 2 2-2z" fill="${P.gold}"/><path d="M6 4l2 3M18 4l-2 3" stroke="${P.slate}" stroke-width="1"/>`),
  panda: svg(24, `<circle cx="12" cy="12" r="9" fill="#f2f2ea"/><path d="M3 8a4 4 0 0 1 6-4z" fill="${P.ink4}"/><path d="M21 8a4 4 0 0 0-6-4z" fill="${P.ink4}"/><rect x="8" y="10" width="3" height="3" fill="${P.ink4}"/><rect x="13" y="10" width="3" height="3" fill="${P.ink4}"/><rect x="11" y="14" width="2" height="2" fill="${P.ink4}"/>`),
  wolf: svg(24, `<path d="M3 5l5 2 4-3 4 3 5-2-2 7 1 4-5 3-3 3-3-3-5-3 1-4z" fill="#6b7280"/><rect x="8" y="10" width="2" height="2" fill="${P.gold}"/><rect x="14" y="10" width="2" height="2" fill="${P.gold}"/><path d="M9 15h6v2H9z" fill="#d9dce3"/>`),
  butterfly: svg(24, `<path d="M11 11L4 5v8c3 0 5-1 7-2z" fill="${P.violet}"/><path d="M13 11l7-6v8c-3 0-5-1-7-2z" fill="${P.violet}"/><path d="M11 13l-7 6v-8c3 0 5 1 7 2z" fill="${P.rose}"/><path d="M13 13l7 6v-8c-3 0-5 1-7 2z" fill="${P.rose}"/><rect x="11" y="6" width="2" height="14" fill="${P.ink4}"/>`),
  world01: svg(24, `<rect x="2" y="4" width="20" height="16" fill="#e8dcb8"/><rect x="2" y="4" width="20" height="3" fill="${P.brown}"/><rect x="5" y="9" width="14" height="2" fill="${P.plum}"/><rect x="5" y="13" width="14" height="2" fill="${P.plum}"/><rect x="5" y="17" width="9" height="2" fill="${P.plum}"/>`),
  world02: svg(24, `<rect x="3" y="14" width="7" height="7" fill="${P.brown}"/><rect x="14" y="10" width="7" height="11" fill="${P.brown}"/><path d="M2 14h20v-3H2z" fill="${P.gold}"/><rect x="4" y="16" width="2" height="2" fill="${P.sun}"/><rect x="16" y="13" width="2" height="2" fill="${P.sun}"/>`),
  world03: svg(24, `<path d="M2 20h20l-3-8h-4l-2-5-2 5H5z" fill="${P.grass}"/><path d="M8 12l2-5 2 5z" fill="${P.grass2}"/><circle cx="17" cy="7" r="3" fill="${P.sun}"/><path d="M2 20h20v2H2z" fill="${P.grass2}"/>`),
  world04: svg(24, `<rect x="2" y="6" width="20" height="14" fill="#d9cfc3"/><rect x="2" y="6" width="20" height="3" fill="${P.violet}"/><rect x="5" y="11" width="5" height="6" fill="${P.ink4}"/><rect x="12" y="11" width="7" height="2" fill="#8a86a8"/><rect x="12" y="15" width="7" height="2" fill="#8a86a8"/>`),
  world05: svg(24, `<path d="M4 4h16v9c0 5-4 8-8 8-4 0-8-3-8-8z" fill="${P.sky2}"/><path d="M4 4h16v3H4z" fill="${P.sky}"/><path d="M11 8h2v5h-2z" fill="${P.gold}"/><path d="M9 10h6v2H9z" fill="${P.gold}"/>`),
  world06: svg(24, `<circle cx="12" cy="12" r="7" fill="${P.violet}"/><path d="M12 5a7 7 0 0 1 0 14 9 9 0 0 0 0-14z" fill="#6a4a8a"/><circle cx="9" cy="10" r="2" fill="#d9c2ff"/><rect x="2" y="11" width="20" height="2" fill="${P.lav}" transform="rotate(-12 12 12)"/>`),
  world07: svg(24, `<path d="M12 2l2 6h6l-5 4 2 7-5-4-5 4 2-7-5-4h6z" fill="${P.gold}"/><path d="M12 2l2 6h-4z" fill="#ffe793"/>`),
  elephant: svg(24, `<path d="M4 8c0-4 4-6 8-6s8 2 8 6v6c0 4-3 6-6 6H10c-3 0-6-2-6-6z" fill="#b8bfd1"/><path d="M4 8c0-4 4-6 8-6v20H10c-3 0-6-2-6-6z" fill="#9aa3bd"/><circle cx="9" cy="10" r="2" fill="${P.ink4}"/><circle cx="15" cy="10" r="2" fill="${P.ink4}"/><path d="M10 14h4v2h-4z" fill="${P.ink4}"/><path d="M18 10c2 0 3 2 3 4s-1 3-2 3-2-1-2-2" fill="#9aa3bd"/><rect x="17" y="16" width="3" height="4" fill="#9aa3bd"/><path d="M10 2h4v2h-4z" fill="${P.rose}"/><path d="M9 3h6v2H9z" fill="${P.rose}"/><rect x="11" y="0" width="2" height="4" fill="${P.rose}"/>`),
  elephantbow: svg(24, `<path d="M4 9c0-4 4-7 8-7s8 3 8 7v5c0 4-3 7-6 7h-4c-3 0-6-3-6-7z" fill="#b8bfd1"/><path d="M4 9c0-4 4-7 8-7v19h-2c-3 0-6-3-6-7z" fill="#9aa3bd"/><circle cx="9" cy="11" r="2" fill="${P.ink4}"/><circle cx="15" cy="11" r="2" fill="${P.ink4}"/><path d="M9 6l3 2-3 2z" fill="${P.gold}"/><path d="M15 6l-3 2 3 2z" fill="${P.gold}"/><circle cx="12" cy="8" r="1" fill="#ffe793"/><path d="M18 12c2 0 3 2 3 4s-1 3-2 3-2-1-2-2" fill="#9aa3bd"/><rect x="17" y="17" width="3" height="4" fill="#9aa3bd"/>`),
  elephantwave: svg(24, `<path d="M3 9c0-4 4-7 8-7s9 3 9 7v5c0 4-3 7-6 7h-4c-3 0-6-3-6-7z" fill="#b8bfd1"/><path d="M3 9c0-4 4-7 8-7v19h-2c-3 0-6-3-6-7z" fill="#9aa3bd"/><circle cx="8" cy="11" r="2" fill="${P.ink4}"/><circle cx="14" cy="11" r="2" fill="${P.ink4}"/><path d="M8 6l3 2-3 2z" fill="${P.gold}"/><path d="M14 6l-3 2 3 2z" fill="${P.gold}"/><circle cx="11" cy="8" r="1" fill="#ffe793"/><path d="M20 3l1 4 4 1-4 1" fill="#b8bfd1"/><rect x="19" y="2" width="3" height="6" fill="#b8bfd1" transform="rotate(20 20 5)"/><path d="M17 18c2 0 3 2 3 3s-1 2-2 2" fill="#9aa3bd"/>`),
  elliehero: svg(96, `
    <path d="M16 83h66v5H16z" fill="#101329" opacity=".65"/>
    <path d="M17 52h16v26H14V58h3z" fill="#38283b" stroke="#12142a" stroke-width="3"/>
    <path d="M18 55h13v22H17z" fill="#a97044"/><path d="M20 60h10v4H20z" fill="#d6a063"/>
    <path d="M31 57h45l9 30H23l3-20z" fill="#113d52" stroke="#12142a" stroke-width="4"/>
    <path d="M36 58h38l6 24H26z" fill="#158a8b"/>
    <path d="M30 73h48v7H28z" fill="#f7c455"/>
    <path d="M35 63h31v21H34z" fill="#f3e3c6" stroke="#12142a" stroke-width="3"/>
    <path d="M38 80h13v8H35v-6zM56 80h14v8H53v-6z" fill="#9990ab" stroke="#12142a" stroke-width="3"/>
    <path d="M36 86h15v3H35zM55 86h15v3H54z" fill="#ffe6c5"/>
    <path d="M10 35h22v29H15l-7-8V42z" fill="#a59cb6" stroke="#12142a" stroke-width="4"/>
    <path d="M15 40h17v18H16l-4-6v-9z" fill="#f48fb1"/>
    <path d="M67 30h16v25H65z" fill="#b3a8c5" stroke="#12142a" stroke-width="4"/>
    <path d="M69 36h12v15H69z" fill="#ee8daf"/>
    <path d="M26 18h42l9 12v22L66 64H34L23 52V29z" fill="#bfb4d0" stroke="#12142a" stroke-width="4"/>
    <path d="M26 28h39v7H26z" fill="#d5cadb" opacity=".85"/>
    <path d="M28 54h32v6H33z" fill="#9f94b6"/>
    <path d="M67 43l8 2 6-3 6-7h6v9l-5 11-9 5-10-2-3-8z" fill="#bfb4d0" stroke="#12142a" stroke-width="4"/>
    <path d="M80 46h8v4l-6 5h-6v-4z" fill="#9f94b6"/>
    <path d="M33 29h10v17H33zM52 29h10v17H52z" fill="#fff5ee"/>
    <path d="M36 32h7v13h-7zM54 32h7v13h-7z" fill="#2b1939"/>
    <path d="M39 34h3v4h-3zM57 34h3v4h-3z" fill="#fff"/>
    <path d="M30 27h11v3H30zM52 26h11v3H52z" fill="#3c2d50"/>
    <path d="M27 46h10v6H27zM57 46h9v6h-9z" fill="#f79db5"/>
    <path d="M43 50h9v5h-9z" fill="#4d2b46"/><path d="M45 50h5v3h-5z" fill="#f6a5b7"/>
    <path d="M28 16l-12-3 1-9 15 4 10 8zM54 16l10-9 14-3 2 10-15 4z" fill="#ffcd58" stroke="#312342" stroke-width="3"/>
    <path d="M30 11l-12-4v4l10 4zM65 11l11-4v4l-11 4z" fill="#fff3a4"/>
    <path d="M40 13h16v11H40z" fill="#f6b635" stroke="#312342" stroke-width="3"/>
    <path d="M43 16h10v3H43z" fill="#ffe48a"/>
    <path d="M27 63h24l5 23H26z" fill="#34244f" stroke="#12142a" stroke-width="3"/>
    <path d="M32 66h16l4 16H30z" fill="#5a3477"/>
    <path d="M37 70l3 4 5 1-5 2-2 4-2-4-4-2 4-1z" fill="#ffe083"/>
    <path d="M60 62l6-5 7 3 4 8-5 3-8-1z" fill="#bfb4d0" stroke="#12142a" stroke-width="3"/>
    <path d="M77 55l4-2 8-26 3 1-7 28-5 4z" fill="#d5a34d" stroke="#12142a" stroke-width="2"/>
    <path d="M85 17l5 4 5 1-5 4-1 6-5-5-5-2 5-4z" fill="#45ddd0" stroke="#ffd46c" stroke-width="3"/>
    <path d="M89 19v8M85 23h8" stroke="#fff9b8" stroke-width="2"/>
    <path d="M78 13h3v5h-3zM91 9h3v5h-3z" fill="#ffd46c"/>
  `),
  apple: svg(24, `<path d="M15 3c-1 0-2 1-2 2 1 0 2-1 2-2z" fill="${P.cream}"/><path d="M18 12c0-3 2-4 3-4-1-2-3-3-5-3-1 0-2 1-3 1s-2-1-3-1c-3 0-5 3-5 6 0 4 3 9 5 9 1 0 1-1 3-1s2 1 3 1c2 0 4-4 5-6-2-1-3-2-3-2z" fill="${P.cream}"/>`),
  playstore: svg(24, `<path d="M4 2l12 10L4 22z" fill="${P.grass}"/><path d="M4 2l8 7-4 3z" fill="${P.sky}"/><path d="M4 22l8-7-4-3z" fill="${P.rose}"/><path d="M16 12l4-3c1 1 1 5 0 6z" fill="${P.sun}"/>`),
  trophy: svg(24, `<path d="M4 4h16v4c0 4-3 6-7 6v3h4v3H7v-3h4v-3C7 14 4 12 4 8z" fill="${P.gold}"/><rect x="4" y="4" width="3" height="4" fill="#ffe793"/><rect x="10" y="6" width="4" height="3" fill="#ffe793"/>`),
  egg: svg(24, `<path d="M12 2c5 0 8 6 8 11 0 5-3 9-8 9s-8-4-8-9c0-5 3-11 8-11z" fill="#e8dcb8"/><path d="M8 8h3v3H8z" fill="${P.plum}"/><path d="M13 12h3v3h-3z" fill="${P.grass}"/><path d="M8 15h2v2H8z" fill="${P.sky}"/>`),
};
export function icon(name, cls=''){ return (ICONS[name]||ICONS.sparkle).replace('class="pixel-icon ', `class="pixel-icon ${cls} `); }
export const CRESTS = {EL001:'scroll',EL002:'scroll',EL003:'scroll',EL004:'scroll',MT001:'hammer',MT002:'hammer',MT003:'hammer',MT004:'hammer',SN001:'flask',SN002:'flask',SN003:'flask',SN006:'flask',SS005:'scroll2',SS004:'scroll2',SS006:'scroll2',SS001:'scroll2',SS003:'scroll2',HS002:'shield',CT001:'shield',FTXXX:'shield',EL008:'planet',HU001:'planet',AH001:'planet',PS001:'planet',SP001:'planet',CO001:'planet',ELEC:'star'};
export const WORLDCREST = {0:'world01',1:'world02',2:'world03',3:'world04',4:'world05',5:'world06',6:'world07'};
export const AVATARS = {fox:'fox',dragon:'dragon',cat:'cat',unicorn:'unicorn',owl:'owl',panda:'panda',wolf:'wolf',butterfly:'butterfly',elephant:'elephantbow'};
export const GUIDE='elephantwave';
