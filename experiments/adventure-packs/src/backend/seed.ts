import { randomBytes, randomUUID } from "node:crypto";
import { createUser } from "./auth.js";
import { configuration, openStorage } from "./config.js";
import { checkedPack, publishPack } from "./packs.js";
import { expeditionPack } from "../expedition-pack.js";
import { demoPack } from "../demo-pack.js";

process.umask(0o077);
const store = openStorage(configuration().dataDir);
try {
  const packs = [demoPack, expeditionPack];
  const missing = packs.filter(pack => !store.db.prepare("SELECT 1 FROM packs WHERE id=? AND version=?").get(pack.id, pack.version));
  if (!missing.length) console.log("Both packs are already published; existing content preserved.");
  else {
    const user = await createUser(store, {
      email: `preview-${randomUUID()}@example.invalid`, password: randomBytes(48).toString("base64url"), role: "publisher",
    });
    for (const pack of missing) {
      publishPack(store, user, checkedPack(pack));
      console.log(`Published ${pack.id} ${pack.version} in the commercial database.`);
    }
  }
} finally { store.close(); }
