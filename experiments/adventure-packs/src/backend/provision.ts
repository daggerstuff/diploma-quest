import { createUser } from "./auth.js";
import { configuration, openStorage } from "./config.js";
import { credentials } from "./schemas.js";

const input = credentials.parse({ email: process.env["AP_PUBLISHER_EMAIL"], password: process.env["AP_PUBLISHER_PASSWORD"] });
process.umask(0o077);
const store = openStorage(configuration().dataDir);
try {
  const user = await createUser(store, { ...input, role: "publisher" });
  console.log(`Publisher provisioned: ${user.id}`);
} finally { store.close(); }
