import { serve } from "@hono/node-server";
import { Server } from "node:http";
import { createApp } from "./app.js";
import { configuration, openStorage } from "./config.js";

const config = configuration();
process.umask(0o077);
const store = openStorage(config.dataDir);
const app = createApp({ ...config, store });
const server = serve({ fetch: app.fetch, hostname: "127.0.0.1", port: config.port }, info => {
  console.log(`Adventure Packs listening on 127.0.0.1:${info.port}`);
});
if (!(server instanceof Server)) throw new Error("HTTP server required");
server.requestTimeout = 15000;
server.headersTimeout = 10000;
server.keepAliveTimeout = 5000;
for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.once(signal, () => { server.close(() => { store.close(); }); server.closeIdleConnections(); });
}
