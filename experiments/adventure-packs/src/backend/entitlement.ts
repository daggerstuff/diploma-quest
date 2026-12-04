import { z } from "zod";
import { configuration, openStorage } from "./config.js";
import { grantEntitlement, revokeEntitlement } from "./entitlements.js";
import { slug, userRow, version } from "./schemas.js";

const input = z.object({
  action: z.enum(["grant", "revoke"]),
  email: z.string().trim().toLowerCase().pipe(z.email().max(254)),
  packId: slug,
  packVersion: version,
  source: z.string().trim().min(1).max(120).default("local-operator"),
}).parse({
  action: process.env["AP_ENTITLEMENT_ACTION"],
  email: process.env["AP_LEARNER_EMAIL"],
  packId: process.env["AP_PACK_ID"],
  packVersion: process.env["AP_PACK_VERSION"],
  source: process.env["AP_ENTITLEMENT_SOURCE"],
});

process.umask(0o077);
const store = openStorage(configuration().dataDir);
try {
  const learner = store.row(userRow, "SELECT * FROM users WHERE email=?", [input.email]);
  if (!learner || learner.role !== "learner") throw new Error("Learner account not found");
  if (input.action === "grant") {
    grantEntitlement(store, {
      learnerId: learner.id, packId: input.packId, packVersion: input.packVersion, source: input.source,
    });
    console.log(`Entitlement granted for ${input.packId}@${input.packVersion}.`);
  } else {
    revokeEntitlement(store, {
      learnerId: learner.id, packId: input.packId, packVersion: input.packVersion,
    });
    console.log(`Entitlement revoked for ${input.packId}@${input.packVersion}.`);
  }
} finally { store.close(); }
