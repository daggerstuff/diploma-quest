import {test} from "node:test";
import {strict as assert} from "node:assert";
import {availableQuestIds,completionPct,freshProgress,gradeQuest,submitAttempt,validatePack} from "../dist/src/core.js";
import {samplePack} from "../dist/src/sample-pack.js";
const timestamp="2026-11-15T20:00:00Z";
const initial=()=>freshProgress(samplePack);
function answers(id,correct){
  const quest=samplePack.quests.find(q=>q.id===id);assert.ok(quest);
  return Object.fromEntries(quest.questions.map(q=>[q.id,correct?q.correctChoiceId:q.choices.find(c=>c.id!==q.correctChoiceId).id]));
}
test("valid pack has only first quest unlocked",()=>{
  assert.doesNotThrow(()=>validatePack(samplePack));
  assert.deepEqual(availableQuestIds(samplePack,initial()),["device-diagnostics"]);
  assert.equal(completionPct(samplePack,initial()),0);
});
test("failure permits retry; mastery unlocks next quest",()=>{
  const first=submitAttempt(samplePack,initial(),"device-diagnostics",answers("device-diagnostics",false),"a1",timestamp);
  assert.equal(first.grade.scorePct,0);
  const second=submitAttempt(samplePack,first.progress,"device-diagnostics",answers("device-diagnostics",true),"a2",timestamp);
  assert.equal(second.grade.mastered,true);
  assert.deepEqual(availableQuestIds(samplePack,second.progress),["network-basics"]);
  assert.equal(completionPct(samplePack,second.progress),33);
});
test("reject locked, replayed and already mastered",()=>{
  assert.throws(()=>submitAttempt(samplePack,initial(),"network-basics",answers("network-basics",true),"a1",timestamp),/locked/);
  const progress=submitAttempt(samplePack,initial(),"device-diagnostics",answers("device-diagnostics",true),"a1",timestamp).progress;
  assert.throws(()=>submitAttempt(samplePack,progress,"network-basics",answers("network-basics",true),"a1",timestamp),/Duplicate/);
  assert.throws(()=>submitAttempt(samplePack,progress,"device-diagnostics",answers("device-diagnostics",true),"a2",timestamp),/mastered/);
});
test("requires exact set of valid answers",()=>{
  const quest=samplePack.quests[0];
  assert.throws(()=>gradeQuest(quest,{"power-check":"a"}),/exactly one/);
  assert.throws(()=>gradeQuest(quest,{"power-check":"x","record-symptoms":"b"}),/Invalid answer/);
  assert.throws(()=>gradeQuest(quest,{"power-check":"a","record-symptoms":"b",extra:"a"}),/exactly one/);
});
test("rejects incompatible progress",()=>{
  assert.throws(()=>availableQuestIds(samplePack,{...initial(),packVersion:"9.0.0"}),/version mismatch/);
  assert.throws(()=>availableQuestIds(samplePack,{...initial(),packId:"other"}),/different pack/);
});
test("rejects dependency cycles and duplicated world placement",()=>{
  const cyclic={...samplePack,quests:samplePack.quests.map(q=>q.id==="device-diagnostics"?{...q,prerequisiteQuestIds:["support-scenario"]}:q)};
  assert.throws(()=>validatePack(cyclic),/Cyclic/);
  const duplicate={...samplePack,worlds:samplePack.worlds.map(w=>({...w,questIds:[...w.questIds,"device-diagnostics"]}))};
  assert.throws(()=>validatePack(duplicate),/exactly one world/);
});
test("three quest path completes at 100% independently",()=>{
  let progress=initial();
  for(const quest of samplePack.quests)progress=submitAttempt(samplePack,progress,quest.id,answers(quest.id,true),"unique-"+quest.id,timestamp).progress;
  assert.equal(completionPct(samplePack,progress),100);
  assert.deepEqual(availableQuestIds(samplePack,progress),[]);
  assert.equal(progress.attempts.length,3);
});
test("rounded display scores cannot grant mastery below the threshold",()=>{
  const source=samplePack.quests[0];
  const quest={...source,masteryThresholdPct:67,questions:[
    ...source.questions,{...source.questions[0],id:"third-question"}
  ]};
  const grade=gradeQuest(quest,{"power-check":"a","record-symptoms":"b","third-question":"b"});
  assert.equal(grade.scorePct,67);
  assert.equal(grade.mastered,false);
});
test("pack validation rejects missing quest descriptions and invalid choice identifiers",()=>{
  assert.throws(()=>validatePack({...samplePack,quests:samplePack.quests.map((q,i)=>i===0?{...q,description:" "}:q)}),/description/);
  assert.throws(()=>validatePack({...samplePack,quests:samplePack.quests.map((q,i)=>i===0?{...q,questions:q.questions.map(question=>({...question,choices:question.choices.map((c,j)=>j===0?{...c,id:""}:c)}))}:q)}),/choice id/);
});
