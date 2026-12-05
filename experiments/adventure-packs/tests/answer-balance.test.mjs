import {test} from "node:test";
import assert from "node:assert/strict";
import {demoPack} from "../dist/src/demo-pack.js";
import {expeditionPack} from "../dist/src/expedition-pack.js";

// A learner who always picks the first option must not clear a pack, and no
// option may be a dead position. This caught the demo shipping six questions
// whose answer was always "a".
for (const pack of [demoPack, expeditionPack]) {
  test(`${pack.id}: no answer position dominates`, () => {
    const questions = pack.quests.flatMap(quest => quest.questions);
    const counts = new Map();
    for (const question of questions) counts.set(question.correctChoiceId, (counts.get(question.correctChoiceId) || 0) + 1);
    const limit = Math.ceil(questions.length / 2);
    for (const [id, count] of counts)
      assert.ok(count < limit, `${pack.id}: ${count} of ${questions.length} correct answers are "${id}" (max ${limit - 1})`);
    const choiceIds = new Set(questions.flatMap(question => question.choices.map(choice => choice.id)));
    for (const id of choiceIds)
      assert.ok(counts.has(id), `${pack.id}: option "${id}" is never the correct answer`);
  });
}
