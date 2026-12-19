/* Staged Ellie walkthrough; the Quest Board stays visible behind it. */
export const introSlides = [
  ["WELCOME, TAY", "Hey, Tay. I'm Ellie!", "This is your own little adventure. I'll show you the basics, one thing at a time.", "Your schoolwork still happens in the USCI portal."],
  ["ONE STEP AT A TIME", "Start with a real lesson.", "Study normally, then come back here to record a completed 25-minute session. You don't need to figure out every feature today.", "This app never submits schoolwork or changes your official grades."],
  ["YOUR PROGRESS", "Small wins add up.", "Study earns XP. Funded activities can also earn coins for rewards. School credits are tracked separately after evidence is reviewed.", "Your rewards are optional, and your progress is yours."],
  ["READY WHEN YOU ARE", "Your next chapter starts here.", "Pick one lesson, give it your attention, and come back to mark your session complete. I'll be here when you need a reminder.", "You can replay this walkthrough from the menu whenever you want."]
];

export function renderIntro(app, esc, introPage) {
  const slide = introSlides[introPage];
  const last = introPage === introSlides.length - 1;
  const guide = document.createElement('div');
  guide.className = 'ellie-tour-backdrop';
  guide.innerHTML = `<section class="ellie-tour" role="dialog" aria-modal="true" aria-labelledby="ellie-tour-title" aria-describedby="ellie-tour-desc">
    <div class="tour-scene" data-ellie-state="${['welcome','guide','thinking','encourage'][introPage]||'guide'}" aria-hidden="true"><div class="tour-ellie-portrait"><div class="dq-ellie-character"></div><div class="dq-ellie-effects"><span class="dq-ellie-star"></span><span class="dq-ellie-star"></span><span class="dq-ellie-star"></span></div></div></div>
    <div class="tour-content">
      <div class="eyebrow">ELLIE'S FIELD GUIDE · ${introPage+1} / ${introSlides.length}</div>
      <h2 id="ellie-tour-title">${esc(slide[0])}</h2>
      <p class="tour-voice">${esc(slide[1])}</p>
      <p id="ellie-tour-desc">${esc(slide[2])}</p>
      <p class="tour-fine">${esc(slide[3])}</p>
      <div class="onboard-dots" aria-label="Walkthrough progress">${introSlides.map((_,i)=>`<span class="${i===introPage?'active':''}"></span>`).join('')}</div>
      <div class="onboard-actions">
        ${introPage?'<button class="btn" data-intro-back>Back</button>':'<span></span>'}
        <button class="btn primary" data-intro-next>${last?'Finish walkthrough':'Next step'}</button>
      </div>
      <div class="intro-meta-actions">
        <button class="intro-link" data-intro-skip>${last?'Explore the Quest Board':'Skip walkthrough'}</button>
        <button type="button" class="intro-link" data-action="logout">Sign out</button>
      </div>
    </div>
  </section>`;
  app.append(guide);
  const primary = guide.querySelector('[data-intro-next]');
  primary?.focus();
}
