import { randomBytes, randomUUID } from "node:crypto";
import { createUser } from "./auth.js";
import { configuration, openStorage } from "./config.js";
import { checkedPack, publishPack } from "./packs.js";
import { expeditionPack } from "../expedition-pack.js";

process.umask(0o077);
const store = openStorage(configuration().dataDir);
try {
  const exists = store.db.prepare("SELECT 1 FROM packs WHERE id=? AND version=?").get(expeditionPack.id, expeditionPack.version);
  if (exists) console.log("Introductory adventure already published; existing content preserved.");
  else {
    const user = await createUser(store, {
      email: `preview-${randomUUID()}@example.invalid`, password: randomBytes(48).toString("base64url"), role: "publisher",
    });
    publishPack(store, user, checkedPack(expeditionPack));
    console.log("Published the original IT-support introduction in the commercial database.");
  }
} finally { store.close(); }
