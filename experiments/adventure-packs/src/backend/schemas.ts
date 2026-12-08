import { z } from "zod";

const text = z.string().trim().min(1).max(4000);
export const slug = z.string().regex(/^[a-z][a-z0-9-]{1,63}$/);
export const version = z.string().regex(/^\d{1,6}\.\d{1,6}\.\d{1,6}$/);
export const cohortPattern = /^[a-z0-9][a-z0-9-]{1,63}$/;
export const cohortName = z.string().regex(cohortPattern);
const choiceId = z.string().regex(/^[a-z][a-z0-9-]{0,63}$/);
export const packSchema = z.strictObject({
  schemaVersion: z.literal(1), id: slug, version, title: text, audience: text,
  publisher: text, license: text, access: z.enum(["free", "paid"]).default("free"),
  estimatedMinutes: z.number().int().min(1).max(100000), disclaimer: text,
  worlds: z.array(z.strictObject({ id: slug, title: text, questIds: z.array(slug).min(1).max(100) })).min(1).max(100),
  quests: z.array(z.strictObject({
    id: slug, title: text, description: text,
    lessons: z.array(z.strictObject({ title: text, body: text })).min(1).max(20).optional(),
    objectives: z.array(text).min(1).max(20).optional(),
    prerequisiteQuestIds: z.array(slug).max(100),
    masteryThresholdPct: z.number().int().min(1).max(100),
    questions: z.array(z.strictObject({
      id: slug, prompt: text, choices: z.array(z.strictObject({ id: choiceId, text })).min(2).max(6),
      correctChoiceId: choiceId, explanation: text,
    })).min(1).max(50),
  }).transform(({ lessons, objectives, ...quest }) => ({
    ...quest, ...(lessons === undefined ? {} : { lessons }), ...(objectives === undefined ? {} : { objectives }),
  }))).min(1).max(100),
});
export const credentials = z.strictObject({
  email: z.string().trim().toLowerCase().pipe(z.email().max(254)),
  password: z.string().min(12).max(128),
});
export const passwordChangeInput = z.strictObject({
  currentPassword: z.string().min(12).max(128),
  newPassword: z.string().min(12).max(128),
  confirmPassword: z.string().min(12).max(128),
});
export const passwordRecoveryInput = z.strictObject({
  token: z.string().regex(/^[a-f0-9]{64}$/),
  newPassword: z.string().min(12).max(128),
  confirmPassword: z.string().min(12).max(128),
});
export const accountDeletionInput = z.strictObject({
  password: z.string().min(12).max(128),
  confirmation: z.literal("DELETE"),
});
export const enrollmentInput = z.strictObject({ packId: slug, packVersion: version });
export const submissionInput = z.strictObject({
  questId: slug, answers: z.record(slug, choiceId).refine(a => Object.keys(a).length <= 50),
});
export const attemptKey = z.string().regex(/^[A-Za-z0-9_-]{8,128}$/);
export const userRow = z.object({ id: z.string(), email: z.string(), role: z.enum(["learner", "publisher"]) });
export type User = z.infer<typeof userRow>;
