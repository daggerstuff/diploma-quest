import { html } from "hono/html";
import type { AdventurePack, Quest } from "../../core.js";
import type { Receipt } from "../enrollments.js";
import { apiForm } from "./layout.js";

type Progress = Readonly<{ completionPct: number; availableQuestIds: readonly string[]; attempts: readonly Readonly<{ questId: string; mastered: boolean }>[] }>;
export function trail(pack: AdventurePack, progress: Progress, id: string) {
  const mastered = new Set(progress.attempts.filter(a => a.mastered).map(a => a.questId));
  return html`<a href="/journal">My journal</a><h1>${pack.title}</h1>
    <p>${mastered.size} of ${pack.quests.length} quests mastered · Version ${pack.version}</p>
    <label for="completion">Adventure progress</label><progress id="completion" max="100" value="${progress.completionPct}">${progress.completionPct}%</progress>
    ${mastered.size === pack.quests.length ? html`<section class="lesson"><h2>Expedition complete</h2>
    <p>You demonstrated the practice objectives below. This is a beginning, not a professional qualification.</p>
    <p>Next: explain a troubleshooting sequence from memory tomorrow. Practice with a safe spare device or ask an experienced technician to review your reasoning.</p></section>` : ""}
    <div class="trail">${pack.worlds.map((world, index) => html`<section class="region"><p class="region-number">Region ${index + 1}</p><h2>${world.title}</h2>
    <ol>${world.questIds.map(questId => {
      const quest = pack.quests.find(q => q.id === questId);
      if (!quest) throw new Error("World references missing quest");
      const done = mastered.has(quest.id);
      const open = progress.availableQuestIds.includes(quest.id);
      return html`<li class="quest-row"><div><h3>${quest.title}</h3><p>${done ? "Mastered" : open ? "Ready to explore" : "Locked"}</p>
      ${!done && !open ? html`<p>First master: ${quest.prerequisiteQuestIds.map(dep => pack.quests.find(q => q.id === dep)?.title).join(", ")}</p>` : ""}</div>
      ${done || open ? html`<a class="${open ? "button" : ""}" href="/learn/${id}/quests/${quest.id}">${done ? "Review lesson" : "Begin quest"}</a>` : ""}</li>`;
    })}</ol></section>`)}</div>`;
}

export function questPage(quest: Quest, id: string, userId: string, mastered: boolean) {
  return html`<div class="reading"><a href="/learn/${id}">Adventure map</a><h1>${quest.title}</h1><p>${quest.description}</p>
    ${quest.objectives ? html`<h2>Your objectives</h2><ul>${quest.objectives.map(o => html`<li>${o}</li>`)}</ul>` : ""}
    ${quest.lessons?.map(lesson => html`<section class="lesson"><h2>${lesson.title}</h2><p>${lesson.body}</p></section>`)}
    ${mastered ? html`<h2>Already mastered</h2><p>Explain the steps from memory, then compare with the lesson. Reviewing does not change your recorded mastery.</p>`
    : html`<h2>Put it into practice</h2><p>Answer every question. ${quest.masteryThresholdPct}% is needed for this quest. A missed answer gives you an explanation and another try.</p>
    ${apiForm(`/api/enrollments/${id}/attempts`, `/learn/${id}/results/{attempt}`, "Submit assessment", html`
      <input type="hidden" name="questId" value="${quest.id}"><input type="hidden" name="actor" value="${userId}">
      ${quest.questions.map(q => html`<fieldset><legend>${q.prompt}</legend>${q.choices.map(choice => html`
      <label class="choice"><input type="radio" name="answer:${q.id}" value="${choice.id}" required><span>${choice.text}</span></label>`)}</fieldset>`)}`)}`}
    </div>`;
}

export function resultPage(quest: Quest, receipt: Receipt, id: string) {
  return html`<div class="reading"><a href="/learn/${id}">Adventure map</a><h1>${receipt.grade.mastered ? "Quest mastered" : "A useful next step"}</h1>
    <p>${quest.title} · ${receipt.grade.scorePct}% on this attempt</p>
    ${receipt.grade.feedback.map(feedback => html`<section class="lesson"><h2>${feedback.correct ? "Correct" : "Review this idea"}</h2>
    <p>${quest.questions.find(q => q.id === feedback.questionId)?.prompt}</p><p>${feedback.explanation}</p></section>`)}
    ${receipt.grade.mastered ? html`<a class="button" href="/learn/${id}">Continue expedition</a>`
    : html`<a class="button" href="/learn/${id}/quests/${quest.id}">Review and try again</a>`}</div>`;
}
