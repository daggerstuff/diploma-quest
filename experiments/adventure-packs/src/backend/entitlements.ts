import { randomUUID } from "node:crypto";
import { z } from "zod";
import type { AdventurePack } from "../core.js";
import type { Store } from "./database.js";
import { ApiError } from "./errors.js";
import { loadPack } from "./packs.js";
import { userRow } from "./schemas.js";
import type { User } from "./schemas.js";

const entitlementRow = z.object({
  id: z.string(), learner_id: z.string(), pack_id: z.string(), pack_version: z.string(),
  source: z.string(), granted_at: z.number(), revoked_at: z.number().nullable(),
});
export type Entitlement = z.infer<typeof entitlementRow>;

export function hasPackAccess(store: Store, user: User | undefined, pack: AdventurePack): boolean {
  if (pack.access === "free") return true;
  if (!user || user.role !== "learner") return false;
  return Boolean(store.row(entitlementRow, `SELECT * FROM entitlements
    WHERE learner_id=? AND pack_id=? AND pack_version=? AND revoked_at IS NULL`,
  [user.id, pack.id, pack.version]));
}

export function requirePackAccess(store: Store, user: User | undefined, pack: AdventurePack): void {
  if (!hasPackAccess(store, user, pack)) throw new ApiError(403, "pack_entitlement_required");
}

export function listEntitlements(store: Store, learnerId: string): Entitlement[] {
  return store.rows(entitlementRow, "SELECT * FROM entitlements WHERE learner_id=? ORDER BY granted_at,id", [learnerId]);
}

type GrantInput = Readonly<{ learnerId: string; packId: string; packVersion: string; source: string }>;
function upsertEntitlement(store: Store, input: GrantInput): Entitlement {
  const pack = loadPack(store, input.packId, input.packVersion);
  if (pack.access !== "paid") throw new ApiError(400, "pack_is_free");
  const learner = store.row(userRow, "SELECT * FROM users WHERE id=?", [input.learnerId]);
  if (!learner || learner.role !== "learner") throw new ApiError(404, "learner_not_found");
  const existing = store.row(entitlementRow, `SELECT * FROM entitlements
    WHERE learner_id=? AND pack_id=? AND pack_version=?`, [input.learnerId, input.packId, input.packVersion]);
  const now = Date.now();
  if (existing) {
    store.run("UPDATE entitlements SET source=?, granted_at=?, revoked_at=NULL WHERE id=?",
      [input.source, now, existing.id]);
    return { ...existing, source: input.source, granted_at: now, revoked_at: null };
  }
  const result = {
    id: randomUUID(), learner_id: input.learnerId, pack_id: input.packId, pack_version: input.packVersion,
    source: input.source, granted_at: now, revoked_at: null,
  };
  store.run("INSERT INTO entitlements VALUES (?,?,?,?,?,?,?)", [
    result.id, result.learner_id, result.pack_id, result.pack_version,
    result.source, result.granted_at, result.revoked_at,
  ]);
  return result;
}
export function grantEntitlement(store: Store, input: GrantInput): Entitlement {
  return store.transaction(() => upsertEntitlement(store, input));
}
export function grantEntitlementInTransaction(store: Store, input: GrantInput): Entitlement {
  return upsertEntitlement(store, input);
}

type RevokeInput = Readonly<{ learnerId: string; packId: string; packVersion: string }>;
function revokeEntitlementRecord(store: Store, input: RevokeInput): Entitlement | undefined {
  const existing = store.row(entitlementRow, `SELECT * FROM entitlements
    WHERE learner_id=? AND pack_id=? AND pack_version=?`, [input.learnerId, input.packId, input.packVersion]);
  if (!existing || existing.revoked_at !== null) return existing;
  const revokedAt = Date.now();
  store.run("UPDATE entitlements SET revoked_at=? WHERE id=?", [revokedAt, existing.id]);
  return { ...existing, revoked_at: revokedAt };
}
export function revokeEntitlement(store: Store, input: RevokeInput): Entitlement {
  return store.transaction(() => {
    const result = revokeEntitlementRecord(store, input);
    if (!result) throw new ApiError(404, "entitlement_not_found");
    return result;
  });
}
export function revokeEntitlementInTransaction(store: Store, input: RevokeInput): Entitlement | undefined {
  return revokeEntitlementRecord(store, input);
}
