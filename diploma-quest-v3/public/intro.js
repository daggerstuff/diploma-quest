/* First-run guide for players. Completion is saved server-side. */
import {icon} from './icons.js';
export const introSlides = [
  ["WELCOME TO YOUR QUEST","Hey, Tay. This is for you.","Diploma Quest helps make finishing your diploma feel manageable. It's your own place to track effort and celebrate progress, one small step at a time.","Your real classes still happen in the USCI school portal."],
  ["HOW IT WORKS","Do your schoolwork like normal.","Open your school lessons as you normally would. When you study or practice, come back here and record it. You'll see the effort add up without trying to remember everything.","This doesn't replace school lessons, submit homework, or automatically update your official grades."],
  ["THE REWARDS","Little wins count.","You earn XP for practice and study sessions. If a week has been funded, some activities earn coins for treats. Real school credits are tracked separately after evidence review.","Don't worry about the reward shop yet. It's optional."],
  ["YOUR FIRST STEP","Just do one thing today.","Choose a real lesson, then start a 25-minute focus session here. That's enough to get started. You can explore the rest when you're ready.","You can replay this guide anytime from the menu."]
];
export function renderIntro(app, esc, introPage) {
  const slide = introSlides[introPage], finalPage = introPage === introSlides.length - 1;
  app.innerHTML = '<main class="onboard"><div class="onboard-brand">' + icon('elephantbow') + ' DIPLOMA QUEST</div><section class="onboard-card"><div class="onboard-guide">' + icon('elephantwave','guide-elephant') + '<div class="guide-say">' + esc(slide[1]) + '</div></div>' +
    '<div class="onboard-top"><span class="eyebrow">YOUR QUEST</span><span class="muted small">' + (introPage + 1) + ' / 4</span></div>' +
    '<h1>' + esc(slide[0]) + '</h1><p class="onboard-body">' + esc(slide[2]) + '</p>' +
    '<p class="onboard-note">' + esc(slide[3]) + '</p>' +
    '<div class="onboard-dots">' + introSlides.map((_,i) => '<span class="' + (i===introPage?'active':'') + '"></span>').join('') + '</div>' +
    '<div class="onboard-actions">' + (introPage ? '<button class="btn" data-intro-back>Back</button>' : '<span></span>') +
    '<button class="btn primary" data-intro-next>' + (finalPage ? 'Start a study session' : 'Continue') + '</button></div>' +
    (finalPage ? '<button class="intro-link" data-intro-skip>Go to my dashboard instead</button>' : '') + '</section></main>';
}
