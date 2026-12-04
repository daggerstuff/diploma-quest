import { randomUUID } from "node:crypto";
import { z } from "zod";
import { availableQuestIds, completionPct, freshProgress, submitAttempt } from "../core.js";
import type { AdventurePack, Attempt, GradeResult, LearnerProgress } from "../core.js";
import type { Store } from "./database.js";
import { digest } from "./auth.js";
import { requirePackAccess } from "./entitlements.js";
import { ApiError } from "./errors.js";
import { loadPack } from "./packs.js";
import type { User } from "./schemas.js";

const enrollmentRow = z.object({ id: z.string(), pack_id: z.string(), pack_version: z.string(), created_at: z.number() });
const feedbackSchema = z.array(z.object({ questionId: z.string(), correct: z.boolean(), explanation: z.string() }));
const receiptSchema = z.object({
  attempt: z.object({ id: z.string(), questId: z.string(), answered: z.record(z.string(), z.string()),
    scorePct: z.number(), mastered: z.boolean(), recordedAt: z.string() }),
  grade: z.object({ scorePct: z.number(), mastered: z.boolean(), feedback: feedbackSchema }),
  completionPct: z.number(), availableQuestIds: z.array(z.string()),
});
const attemptRow = z.object({ request_hash: z.string(), result: z.string() });
type Enrollment = z.infer<typeof enrollmentRow>;
export type Receipt = Readonly<{ attempt: Attempt; grade: GradeResult; completionPct: number; availableQuestIds: readonly string[] }>;
export function enrollment(store: Store, learnerId: string, id: string): Enrollment {
  const row = store.row(enrollmentRow, "SELECT * FROM enrollments WHERE id=? AND learner_id=?", [id, learnerId]);
  if (!row) throw new ApiError(404, "enrollment_not_found");
  return row;
}
export function enroll(store: Store, learner: User, input: Readonly<{ packId: string; packVersion: string }>): Enrollment {
  return store.transaction(() => {
    const pack = loadPack(store, input.packId, input.packVersion);
    requirePackAccess(store, learner, pack);
    const existing = store.row(enrollmentRow, "SELECT * FROM enrollments WHERE learner_id=? AND pack_id=? AND pack_version=?",
      [learner.id, input.packId, input.packVersion]);
    if (existing) return existing;
    const result = { id: randomUUID(), pack_id: input.packId, pack_version: input.packVersion, created_at: Date.now() };
    store.run("INSERT INTO enrollments VALUES (?,?,?,?,?)", [result.id, learner.id, result.pack_id, result.pack_version, result.created_at]);
    return result;
  });
}
export function listEnrollments(store: Store, learnerId: string): Enrollment[] {
  return store.rows(enrollmentRow, "SELECT * FROM enrollments WHERE learner_id=? ORDER BY created_at,id", [learnerId]);
}
export function readReceipt(store: Store, learnerId: string, id: string, attemptId: string): Receipt {
  enrollment(store, learnerId, id);
  const row = store.row(attemptRow, "SELECT * FROM attempts WHERE enrollment_id=? AND id=?", [id, attemptId]);
  if (!row) throw new ApiError(404, "attempt_not_found");
  return receiptSchema.parse(JSON.parse(row.result));
}
function progress(store: Store, entry: Enrollment, pack: AdventurePack): LearnerProgress {
  const attempts = store.rows(attemptRow, "SELECT * FROM attempts WHERE enrollment_id=? ORDER BY recorded_at,id", [entry.id]);
  return { ...freshProgress(pack), attempts: attempts.map(a => receiptSchema.parse(JSON.parse(a.result)).attempt) };
}
export function readProgress(store: Store, learnerId: string, id: string) {
  return store.transaction(() => {
    const entry = enrollment(store, learnerId, id);
    const pack = loadPack(store, entry.pack_id, entry.pack_version);
    const state = progress(store, entry, pack);
    return { ...state, completionPct: completionPct(pack, state), availableQuestIds: availableQuestIds(pack, state) };
  });
}
export function requireEnrollmentAccess(store: Store, learner: User, id: string): Enrollment {
  const entry = enrollment(store, learner.id, id);
  requirePackAccess(store, learner, loadPack(store, entry.pack_id, entry.pack_version));
  return entry;
}
export function recordAttempt(store: Store, actor: User,
  submission: Readonly<{ enrollmentId: string; key: string; questId: string; answers: Readonly<Record<string, string>> }>): Receipt {
  return store.transaction(() => {
    const entry = enrollment(store, actor.id, submission.enrollmentId);
    const pack = loadPack(store, entry.pack_id, entry.pack_version);
    requirePackAccess(store, actor, pack);
    const fingerprint = digest(JSON.stringify({ questId: submission.questId,
      answers: Object.entries(submission.answers).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0) }));
    const previous = store.row(attemptRow, "SELECT * FROM attempts WHERE enrollment_id=? AND attempt_key=?", [entry.id, submission.key]);
    if (previous) {
      if (previous.request_hash !== fingerprint) throw new ApiError(409, "idempotency_conflict");
      return receiptSchema.parse(JSON.parse(previous.result));
    }
    const state = progress(store, entry, pack);
    const quest = pack.quests.find(q => q.id === submission.questId);
    if (!quest) throw new ApiError(404, "quest_not_found");
    if (!availableQuestIds(pack, state).includes(quest.id)) throw new ApiError(409, "quest_locked_or_mastered");
    if (Object.keys(submission.answers).length !== quest.questions.length ||
      !quest.questions.every(q => q.choices.some(choice => choice.id === submission.answers[q.id]))) {
      throw new ApiError(400, "invalid_answers");
    }
    const gradeResult = submitAttempt(pack, state, quest.id, submission.answers, randomUUID(), new Date().toISOString());
    const attempt = gradeResult.progress.attempts.at(-1);
    if (!attempt) throw new Error("Attempt invariant violated");
    const receipt = { attempt, grade: gradeResult.grade,
      completionPct: completionPct(pack, gradeResult.progress), availableQuestIds: availableQuestIds(pack, gradeResult.progress) };
    store.run("INSERT INTO attempts VALUES (?,?,?,?,?,?,?)", [attempt.id, entry.id, submission.key, fingerprint, quest.id,
      JSON.stringify(receipt), Date.now()]);
    return receipt;
  });
}
