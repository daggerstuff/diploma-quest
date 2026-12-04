import { z } from "zod";
import { issueRecoveryToken } from "./auth.js";
import { configuration, openStorage } from "./config.js";
import { userRow } from "./schemas.js";

const email = z.string().trim().toLowerCase().pipe(z.email().max(254)).parse(process.env["AP_RECOVERY_EMAIL"]);

process.umask(0o077);
const store = openStorage(configuration().dataDir);
try {
  const learner = store.row(userRow, "SELECT * FROM users WHERE email=?", [email]);
  if (!learner || learner.role !== "learner") throw new Error("Learner account not found");
  const token = issueRecoveryToken(store, learner.id);
  console.log(token);
} finally { store.close(); }
