import {availableQuestIds,completionPct,freshProgress,submitAttempt,validatePack} from "./core.js";
import {samplePack} from "./sample-pack.js";
validatePack(samplePack);
let progress=freshProgress(samplePack);
for(const quest of samplePack.quests){
  const answers=Object.fromEntries(quest.questions.map(q=>[q.id,q.correctChoiceId]));
  const next=submitAttempt(samplePack,progress,quest.id,answers,"demo-"+quest.id,new Date().toISOString());
  progress=next.progress;
  console.log(quest.title+": "+next.grade.scorePct+"% "+(next.grade.mastered?"mastered":"retry"));
}
console.log("Completion: "+completionPct(samplePack,progress)+"%; available quests: "+availableQuestIds(samplePack,progress).length);
