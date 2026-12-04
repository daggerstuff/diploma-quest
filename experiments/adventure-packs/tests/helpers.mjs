import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { once } from "node:events";
import { spawn } from "node:child_process";
import { serve } from "@hono/node-server";
import { Store } from "../dist/src/backend/database.js";
import { createApp } from "../dist/src/backend/app.js";
import { createUser } from "../dist/src/backend/auth.js";

export const origin = "http://127.0.0.1:4317";
export const password = "local-integration-password";
export async function fixture(t, options = {}) {
  const dir = await mkdtemp(join(tmpdir(), "adventure-packs-test-"));
  const store = new Store(join(dir, "adventure-packs.sqlite"));
  const app = createApp({ store, origin, allowRegistration: true, ...options });
  const server = serve({ fetch: app.fetch, hostname: "127.0.0.1", port: 0 });
  await once(server, "listening");
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("Missing test listener");
  const url = `http://127.0.0.1:${address.port}`;
  const cleanups = [];
  t.after(async () => {
    for (const cleanup of cleanups) await cleanup();
    await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
    store.close();
    await rm(dir, { recursive: true });
  });
  return { store, dir, url, cleanup: action => cleanups.push(action), request: (path, input) => request(url, path, input) };
}
export async function request(base, path, input = {}) {
  const headers = { Origin: origin, "Content-Type": "application/json", ...input.headers };
  if (input.cookie) headers.Cookie = input.cookie;
  const response = await fetch(base + path, {
    method: input.method ?? (input.body === undefined ? "GET" : "POST"), headers,
    ...(input.body === undefined ? {} : { body: input.raw ? input.body : JSON.stringify(input.body) }),
    signal: AbortSignal.timeout(10000),
  });
  return { status: response.status, body: await response.json(), headers: response.headers,
    cookie: response.headers.get("set-cookie")?.split(";")[0] };
}
export async function account(f, name, role = "learner") {
  const email = `${name}@example.test`;
  await createUser(f.store, { email, password, role });
  const result = await f.request("/api/auth/login", { body: { email, password } });
  if (result.status !== 200 || !result.cookie) throw new Error("Test login failed");
  return { cookie: result.cookie, user: result.body.user };
}
export async function childServer(f) {
  const child = spawn(process.execPath, ["dist/src/backend/main.js"], {
    env: { ...process.env, AP_DATA_DIR: f.dir, AP_PORT: "0", AP_ORIGIN: origin, AP_ALLOW_REGISTRATION: "0" },
    stdio: ["ignore", "pipe", "pipe"],
  });
  const stop = async () => {
    if (child.exitCode === null && child.signalCode === null) {
      const exited = once(child, "exit");
      child.kill("SIGTERM");
      await exited;
    }
  };
  f.cleanup(stop);
  return await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("Child server readiness timeout")), 10000);
    child.once("error", error => { clearTimeout(timer); reject(error); });
    child.once("exit", code => { clearTimeout(timer); reject(new Error(`Child exited: ${code}`)); });
    child.stdout.on("data", data => {
      const match = data.toString().match(/listening on 127\.0\.0\.1:(\d+)/);
      if (match) { clearTimeout(timer); resolve({ url: `http://127.0.0.1:${match[1]}`, stop }); }
    });
    child.stderr.resume();
  });
}
