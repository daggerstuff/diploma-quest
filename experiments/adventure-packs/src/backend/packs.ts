import { z } from "zod";
import { validatePack } from "../core.js";
import type { AdventurePack } from "../core.js";
import type { Store } from "./database.js";
import { ApiError } from "./errors.js";
import { packSchema } from "./schemas.js";
import type { User } from "./schemas.js";

const storedPack = z.object({ content: z.string() });
const ownerRow = z.object({ publisher_id: z.string() });
export function checkedPack(value: unknown): AdventurePack {
  const pack = packSchema.parse(value);
  try { validatePack(pack); }
  catch (error) {
    if (error instanceof Error) throw new ApiError(400, "invalid_pack_structure");
    throw error;
  }
  return pack;
}
export function publishPack(store: Store, user: User, pack: AdventurePack): void {
  if (user.role !== "publisher") throw new ApiError(403, "publisher_required");
  store.transaction(() => {
    const owner = store.row(ownerRow, "SELECT publisher_id FROM packs WHERE id=? LIMIT 1", [pack.id]);
    if (owner && owner.publisher_id !== user.id) throw new ApiError(403, "pack_publisher_mismatch");
    if (store.row(storedPack, "SELECT content FROM packs WHERE id=? AND version=?", [pack.id, pack.version])) {
      throw new ApiError(409, "pack_version_exists");
    }
    store.run("INSERT INTO packs VALUES (?,?,?,?,?)", [pack.id, pack.version, user.id, JSON.stringify(pack), Date.now()]);
  });
}
export function loadPack(store: Store, id: string, version: string): AdventurePack {
  const record = store.row(storedPack, "SELECT content FROM packs WHERE id=? AND version=?", [id, version]);
  if (!record) throw new ApiError(404, "pack_not_found");
  return packSchema.parse(JSON.parse(record.content));
}
// Versions are "major.minor.patch" digits, so numeric comparison is exact and
// "1.10.0" sorts above "1.9.0" (a string sort would not).
export function compareVersions(a: string, b: string): number {
  const left = a.split(".").map(Number);
  const right = b.split(".").map(Number);
  for (let index = 0; index < 3; index += 1) {
    const difference = (left[index] ?? 0) - (right[index] ?? 0);
    if (difference !== 0) return difference;
  }
  return 0;
}
export function packSummary(pack: AdventurePack) {
  return {
    id: pack.id, version: pack.version, title: pack.title, audience: pack.audience,
    publisher: pack.publisher, license: pack.license, access: pack.access, estimatedMinutes: pack.estimatedMinutes,
    disclaimer: pack.disclaimer,
  };
}
export function packPreview(pack: AdventurePack) {
  return {
    ...packSummary(pack), schemaVersion: pack.schemaVersion, worlds: pack.worlds,
    quests: pack.quests.map(quest => ({
      id: quest.id, title: quest.title, description: quest.description,
      objectives: quest.objectives, prerequisiteQuestIds: quest.prerequisiteQuestIds,
      masteryThresholdPct: quest.masteryThresholdPct,
    })),
  };
}
export function learnerPack(pack: AdventurePack) {
  return {
    ...packSummary(pack), schemaVersion: pack.schemaVersion, worlds: pack.worlds,
    quests: pack.quests.map(quest => ({
      id: quest.id, title: quest.title, description: quest.description,
      lessons: quest.lessons, objectives: quest.objectives,
      prerequisiteQuestIds: quest.prerequisiteQuestIds, masteryThresholdPct: quest.masteryThresholdPct,
      questions: quest.questions.map(question => ({
        id: question.id, prompt: question.prompt, choices: question.choices,
      })),
    })),
  };
}
export function catalog(store: Store) {
  return store.rows(storedPack, "SELECT content FROM packs ORDER BY id,version")
    .map(row => packSummary(packSchema.parse(JSON.parse(row.content))));
}
