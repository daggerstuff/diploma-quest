import {icon} from '/icons.js';
const mark=document.getElementById('landing-emblem');
if(mark)mark.innerHTML=icon('elephantbow');
function paintLandingNewYear(){
  if(document.getElementById('install-page'))return;
  document.documentElement.dataset.season='newyear';
  if(mark)mark.innerHTML=icon('elephantbow');
  const layer=document.createElement('div');layer.className='dq-newyear-layer';layer.setAttribute('aria-hidden','true');document.body.prepend(layer);
  const eyebrow=document.querySelector('.landing-art .eyebrow');if(eyebrow)eyebrow.textContent='A FRESH YEAR, ONE SMALL STEP';
  const caption=document.querySelector('.landing-art-caption');if(caption)caption.textContent='A LITTLE PROGRESS. A BRIGHTER NEW YEAR.';
  const title=document.getElementById('entry-title');if(title)title.innerHTML='A NEW YEAR.<br>ONE BETTER STEP.';
  const sub=document.querySelector('.landing-sub');if(sub)sub.textContent='Meet Ellie, your study-adventure guide — ready for the new year with a star headband and confetti. Explore your chapters, celebrate genuine progress, and earn rewards as you work toward graduation.';
  const ellie=document.getElementById('landing-ellie');if(ellie)ellie.setAttribute('aria-label','Ellie the elephant with a New Year star headband, your friendly quest guide');
}
fetch('/api/bootstrap',{headers:{Accept:'application/json'}}).then(r=>r.json()).then(b=>{if(b.newyear?.active===true&&!document.getElementById('install-page'))paintLandingNewYear()}).catch(()=>{});
const ios=document.getElementById('badge-art-ios'),android=document.getElementById('badge-art-play');
if(ios)ios.innerHTML=icon('apple');
if(android)android.innerHTML=icon('playstore');
const ua=navigator.userAgent||'';
const isIOS=/iPhone|iPad|iPod/i.test(ua);
const isAndroid=/Android/i.test(ua);
if(isAndroid)document.getElementById('badge-play')?.classList.add('mine');
if(isIOS)document.getElementById('badge-ios')?.classList.add('mine');

// /ios is the sideload guide, and the source address has to match the origin that served it.
const install=document.getElementById('install-page');
if(install){
  const source=new URL('/altstore.json',location.origin).href;
  for(const node of install.querySelectorAll('[data-source-url]'))node.textContent=source;
  for(const link of install.querySelectorAll('[data-source-scheme]')){
    link.href=`${link.dataset.sourceScheme}://source?url=${encodeURIComponent(source)}`;
    link.hidden=false;
  }
  const status=install.querySelector('[data-copy-status]');
  install.querySelector('[data-copy-source]')?.addEventListener('click',async()=>{
    try{
      await navigator.clipboard.writeText(source);
      if(status)status.textContent='Copied. Paste it into Sources, then +.';
    }catch{if(status)status.textContent='Copy is blocked here — select the address above instead.'}
  });
  const card=install.querySelector('[data-release-card]');
  const state=install.querySelector('[data-release-state]');
  const download=install.querySelector('[data-release-download]');
  fetch('/api/ios-release',{headers:{Accept:'application/json'}}).then(r=>{if(!r.ok)throw new Error(String(r.status));return r.json()}).then(release=>{
    if(card)card.dataset.published=String(!!release.available);
    if(!release.available){
      if(state)state.textContent='No iOS build is published yet. The source address already works and lists the build as soon as one lands.';
      if(download)download.hidden=true;
      return;
    }
    if(state)state.textContent='Unsigned on purpose: the market re-signs it with your own Apple ID.';
    const field=(name,value)=>{const node=install.querySelector(`[data-release-${name}]`);if(node)node.textContent=value};
    field('version',release.version);
    field('build',String(release.build));
    field('size',`${(release.size/1048576).toFixed(1)} MB`);
    field('date',new Date(release.publishedAt).toLocaleDateString(undefined,{year:'numeric',month:'short',day:'numeric'}));
    if(download){download.href=release.downloadPath;download.hidden=false}
  }).catch(()=>{if(state)state.textContent='Could not read the published build. The source address still works inside the market.'});
}
