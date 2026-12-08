import { z } from "zod";
import { verifyUserPassword } from "./auth.js";
import { listOrderEvents, listOrders } from "./commerce.js";
import type { Store } from "./database.js";
import { listEnrollments, readProgress } from "./enrollments.js";
import { listEntitlements } from "./entitlements.js";
import { ApiError } from "./errors.js";
import { loadPack } from "./packs.js";
import { userRow } from "./schemas.js";
import type { User } from "./schemas.js";

const accountRow = userRow.extend({ created_at: z.number() });
const cohortRow = z.object({ cohort: z.string() });

export function accountExport(store: Store, user: User) {
  const account = store.row(accountRow, "SELECT * FROM users WHERE id=?", [user.id]);
  if (!account) throw new ApiError(401, "authentication_required");
  const cohort = store.row(cohortRow, "SELECT cohort FROM user_cohorts WHERE user_id=?", [user.id])?.cohort ?? null;
  return {
    format: "adventure-packs-account",
    version: 1,
    exportedAt: new Date().toISOString(),
    account: {
      id: account.id,
      email: account.email,
      role: account.role,
      createdAt: new Date(account.created_at).toISOString(),
      cohort,
    },
    entitlements: listEntitlements(store, user.id).map(entitlement => ({
      packId: entitlement.pack_id,
      packVersion: entitlement.pack_version,
      source: entitlement.source,
      grantedAt: new Date(entitlement.granted_at).toISOString(),
      revokedAt: entitlement.revoked_at === null ? null : new Date(entitlement.revoked_at).toISOString(),
    })),
    orders: listOrders(store, user.id).map(order => ({
      id: order.id, offerId: order.offer_id, productId: order.product_id,
      packId: order.pack_id, packVersion: order.pack_version,
      amountMinor: order.amount_minor, currency: order.currency,
      provider: order.provider, state: order.state, providerSequence: order.provider_sequence,
      createdAt: new Date(order.created_at).toISOString(), updatedAt: new Date(order.updated_at).toISOString(),
    })),
    billingEvents: listOrderEvents(store, user.id).map(event => ({
      provider: event.provider, id: event.event_id, orderId: event.order_id, type: event.type,
      sequence: event.provider_sequence, processedAt: new Date(event.processed_at).toISOString(),
    })),
    enrollments: listEnrollments(store, user.id).map(entry => ({
      id: entry.id,
      packId: entry.pack_id,
      packVersion: entry.pack_version,
      packTitle: loadPack(store, entry.pack_id, entry.pack_version).title,
      createdAt: new Date(entry.created_at).toISOString(),
      progress: readProgress(store, user.id, entry.id),
    })),
  };
}

export async function deleteLearnerAccount(store: Store, user: User, input: Readonly<{
  password: string;
}>): Promise<void> {
  if (user.role !== "learner") throw new ApiError(403, "publisher_account_requires_operator");
  if (!await verifyUserPassword(store, user.id, input.password)) {
    throw new ApiError(403, "current_password_invalid");
  }
  store.transaction(() => {
    const current = store.row(userRow, "SELECT * FROM users WHERE id=?", [user.id]);
    if (!current) throw new ApiError(401, "authentication_required");
    if (current.role !== "learner") throw new ApiError(403, "publisher_account_requires_operator");
    store.run("DELETE FROM password_recovery_tokens WHERE user_id=?", [user.id]);
    store.run("DELETE FROM entitlements WHERE learner_id=?", [user.id]);
    store.run("DELETE FROM orders WHERE learner_id=?", [user.id]);
    store.run("DELETE FROM attempts WHERE enrollment_id IN (SELECT id FROM enrollments WHERE learner_id=?)", [user.id]);
    store.run("DELETE FROM enrollments WHERE learner_id=?", [user.id]);
    store.run("DELETE FROM sessions WHERE user_id=?", [user.id]);
    store.run("DELETE FROM users WHERE id=? AND role='learner'", [user.id]);
  });
}
