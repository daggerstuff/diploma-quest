import {test} from "node:test";
import assert from "node:assert/strict";
import {validatePack,availableQuestIds,submitAttempt,completionPct,freshProgress,gradeQuest} from "../dist/src/core.js";
import {demoPack} from "../dist/src/demo-pack.js";
import {expeditionPack} from "../dist/src/expedition-pack.js";

const answers=(questId,correct=true)=>{
  const quest=demoPack.quests.find(q=>q.id===questId);
  return Object.fromEntries(quest.questions.map(q=>[q.id,correct?q.correctChoiceId:q.choices.find(c=>c.id!==q.correctChoiceId).id]));
};

test("the demo pack is a valid, free, self-contained first shift",()=>{
  assert.doesNotThrow(()=>validatePack(demoPack));
  assert.equal(demoPack.access,"free");
  assert.notEqual(demoPack.id,expeditionPack.id);
  assert.equal(demoPack.quests.length,2);
  assert.equal(demoPack.worlds.length,1);
  assert.deepEqual(demoPack.worlds[0].questIds,demoPack.quests.map(q=>q.id));
  assert.ok(demoPack.estimatedMinutes>0&&demoPack.estimatedMinutes<=15,"the demo stays short");
  for(const quest of demoPack.quests){
    assert.ok(quest.lessons?.length>=2,`${quest.id} teaches before it asks`);
    assert.ok(quest.objectives?.length>=2,`${quest.id} states its objectives`);
    for(const question of quest.questions){
      assert.ok(question.explanation.trim(),`${question.id} explains every answer`);
      assert.ok(question.choices.length>=2);
    }
  }
});

test("the demo's own text never duplicates the expedition",()=>{
  const expeditionText=new Set(expeditionPack.quests.flatMap(q=>q.questions.map(x=>x.prompt)));
  for(const quest of demoPack.quests)for(const question of quest.questions)
    assert.ok(!expeditionText.has(question.prompt),`${question.id} reuses an expedition prompt`);
  const expeditionLessons=new Set(expeditionPack.quests.flatMap(q=>(q.lessons||[]).map(l=>l.title)));
  for(const quest of demoPack.quests)for(const lesson of quest.lessons||[])
    assert.ok(!expeditionLessons.has(lesson.title),`${lesson.title} reuses an expedition lesson title`);
});

test("the second quest unlocks only after the first is mastered",()=>{
  const initial=freshProgress(demoPack);
  assert.deepEqual(availableQuestIds(demoPack,initial),["take-the-report"]);
  assert.throws(()=>submitAttempt(demoPack,initial,"close-the-loop",answers("close-the-loop"),"a1",new Date().toISOString()),/locked|mastered/i);

  const failed=gradeQuest(demoPack.quests[0],answers("take-the-report",false));
  assert.equal(failed.mastered,false);
  assert.equal(failed.feedback.every(f=>f.explanation.length>0),true,"a failed attempt still teaches");

  const first=submitAttempt(demoPack,initial,"take-the-report",answers("take-the-report"),"a2",new Date().toISOString());
  assert.equal(first.grade.mastered,true);
  assert.deepEqual(availableQuestIds(demoPack,first.progress),["close-the-loop"]);
  assert.equal(completionPct(demoPack,first.progress),50);

  const second=submitAttempt(demoPack,first.progress,"close-the-loop",answers("close-the-loop"),"a3",new Date().toISOString());
  assert.equal(completionPct(demoPack,second.progress),100);
});
