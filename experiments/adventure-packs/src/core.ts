/** Isolated, pure adventure-pack engine. Do not connect to the live Diploma Quest game. */
export type Choice = Readonly<{id:string;text:string}>;
export type Question = Readonly<{id:string;prompt:string;choices:readonly Choice[];correctChoiceId:string;explanation:string}>;
export type Lesson = Readonly<{ title: string; body: string }>;
export type Quest = Readonly<{id:string;title:string;description:string;lessons?:readonly Lesson[];objectives?:readonly string[];prerequisiteQuestIds:readonly string[];masteryThresholdPct:number;questions:readonly Question[]}>;
export type PackAccess = "free" | "paid";
export type AdventurePack = Readonly<{schemaVersion:1;id:string;version:string;title:string;audience:string;publisher:string;license:string;access:PackAccess;estimatedMinutes:number;disclaimer:string;worlds:readonly Readonly<{id:string;title:string;questIds:readonly string[]}>[];quests:readonly Quest[]}>;
export type Attempt = Readonly<{id:string;questId:string;answered:Readonly<Record<string,string>>;scorePct:number;mastered:boolean;recordedAt:string}>;
export type LearnerProgress = Readonly<{packId:string;packVersion:string;attempts:readonly Attempt[]}>;
export type GradeResult = Readonly<{scorePct:number;mastered:boolean;feedback:readonly Readonly<{questionId:string;correct:boolean;explanation:string}>[]}>;
const validId=/^[a-z][a-z0-9-]{1,63}$/;
function assert(condition:unknown,message:string):asserts condition { if(!condition) throw new Error(message); }
export function validatePack(pack:AdventurePack):void {
  assert(pack.schemaVersion===1,"Unsupported schema version");
  assert(validId.test(pack.id),"Invalid pack id");
  assert(/^\d+\.\d+\.\d+$/.test(pack.version),"Invalid semantic version");
  assert(pack.access==="free"||pack.access==="paid","Invalid access model");
  assert(Boolean(pack.title.trim()&&pack.publisher.trim()&&pack.license.trim()&&pack.disclaimer.trim()),"Missing publisher, license, disclaimer, or title");
  assert(Number.isSafeInteger(pack.estimatedMinutes)&&pack.estimatedMinutes>0,"Invalid duration");
  assert(pack.worlds.length>0&&pack.quests.length>0,"Pack must have worlds and quests");
  const quests=new Map<string,Quest>();
  for(const quest of pack.quests){
    assert(validId.test(quest.id)&&!quests.has(quest.id),"Invalid or duplicate quest id");
    quests.set(quest.id,quest);
    assert(Boolean(quest.title.trim()&&quest.description.trim()),"Missing quest title or description");
    if (quest.lessons) assert(quest.lessons.length > 0 && quest.lessons.every(lesson => Boolean(lesson.title.trim() && lesson.body.trim())), "Invalid lessons");
    if (quest.objectives) assert(quest.objectives.length > 0 && quest.objectives.every(objective => Boolean(objective.trim())), "Invalid objectives");
    assert(quest.questions.length>0,"Every quest needs questions");
    assert(Number.isInteger(quest.masteryThresholdPct)&&quest.masteryThresholdPct>=1&&quest.masteryThresholdPct<=100,"Invalid mastery threshold");
    const questions=new Set<string>();
    for(const question of quest.questions){
      assert(validId.test(question.id)&&!questions.has(question.id),"Invalid or duplicate question");
      questions.add(question.id);
      assert(Boolean(question.prompt.trim()&&question.explanation.trim()),"Missing question or explanation");
      assert(question.choices.length>=2&&question.choices.length<=6,"Question must have 2-6 choices");
      const choices=question.choices.map(c=>c.id);
      assert(choices.every(id=>/^[a-z][a-z0-9-]{0,63}$/.test(id)),"Invalid choice id");
      assert(new Set(choices).size===choices.length&&choices.includes(question.correctChoiceId),"Invalid or duplicate choices");
      assert(question.choices.every(c=>Boolean(c.text.trim())),"Blank answer choice");
    }
  }
  for(const quest of pack.quests){
    assert(new Set(quest.prerequisiteQuestIds).size===quest.prerequisiteQuestIds.length,"Duplicate dependency");
    for(const id of quest.prerequisiteQuestIds) assert(quests.has(id)&&id!==quest.id,"Invalid prerequisite");
  }
  const visiting=new Set<string>(),visited=new Set<string>();
  const visit=(id:string):void=>{
    assert(!visiting.has(id),"Cyclic prerequisites");
    if(visited.has(id))return;
    visiting.add(id);
    for(const dep of quests.get(id)?.prerequisiteQuestIds??[])visit(dep);
    visiting.delete(id);visited.add(id);
  };
  for(const quest of pack.quests)visit(quest.id);
  const worldIds=new Set<string>(),assigned:string[]=[];
  for(const world of pack.worlds){
    assert(validId.test(world.id)&&!worldIds.has(world.id)&&Boolean(world.title.trim()),"Invalid world");
    worldIds.add(world.id);
    assert(world.questIds.length>0,"Empty world");
    for(const id of world.questIds){assert(quests.has(id),"Unknown world quest");assigned.push(id);}
  }
  assert(assigned.length===quests.size&&new Set(assigned).size===quests.size,"Every quest must belong to exactly one world");
}
function assertCompatible(pack:AdventurePack, progress:LearnerProgress):void {
  assert(pack.id===progress.packId,"Progress belongs to a different pack");
  assert(pack.version===progress.packVersion,"Pack version mismatch; explicit migration required");
}
export function freshProgress(pack:AdventurePack):LearnerProgress {
  validatePack(pack);
  return {packId:pack.id,packVersion:pack.version,attempts:[]};
}
export function masteredQuestIds(progress:LearnerProgress):ReadonlySet<string>{
  return new Set(progress.attempts.filter(a=>a.mastered).map(a=>a.questId));
}
export function availableQuestIds(pack:AdventurePack,progress:LearnerProgress):readonly string[]{
  assertCompatible(pack,progress);
  const mastered=masteredQuestIds(progress);
  return pack.quests.filter(q=>!mastered.has(q.id)&&q.prerequisiteQuestIds.every(id=>mastered.has(id))).map(q=>q.id);
}
export function gradeQuest(quest:Quest,answers:Readonly<Record<string,string>>):GradeResult {
  const required=new Set(quest.questions.map(q=>q.id));
  assert(Object.keys(answers).length===required.size&&Object.keys(answers).every(id=>required.has(id)),"Provide exactly one answer per question");
  for(const question of quest.questions){
    assert(question.choices.some(c=>c.id===answers[question.id]),"Invalid answer for "+question.id);
  }
  const feedback=quest.questions.map(q=>({questionId:q.id,correct:answers[q.id]===q.correctChoiceId,explanation:q.explanation}));
  const correctCount=feedback.filter(x=>x.correct).length;
  const scorePct=Math.round(correctCount*100/quest.questions.length);
  return {scorePct,mastered:correctCount*100>=quest.masteryThresholdPct*quest.questions.length,feedback};
}
export function submitAttempt(pack:AdventurePack,progress:LearnerProgress,questId:string,answers:Readonly<Record<string,string>>,attemptId:string,recordedAt:string):{progress:LearnerProgress;grade:GradeResult}{
  assertCompatible(pack,progress);
  assert(Boolean(attemptId.trim()),"Attempt identifier required");
  assert(!progress.attempts.some(a=>a.id===attemptId),"Duplicate attempt identifier");
  assert(!Number.isNaN(Date.parse(recordedAt)),"Invalid timestamp");
  assert(availableQuestIds(pack,progress).includes(questId),"Quest locked or already mastered");
  const quest=pack.quests.find(q=>q.id===questId);
  assert(quest,"Unknown quest");
  const grade=gradeQuest(quest,answers);
  return {progress:{...progress,attempts:[...progress.attempts,{id:attemptId,questId,answered:{...answers},scorePct:grade.scorePct,mastered:grade.mastered,recordedAt}]},grade};
}
export function completionPct(pack:AdventurePack,progress:LearnerProgress):number{
  assertCompatible(pack,progress);
  return Math.round(masteredQuestIds(progress).size*100/pack.quests.length);
}
