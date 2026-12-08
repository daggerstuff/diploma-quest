import { randomUUID } from "node:crypto";
import { Hono } from "hono";
import type { Context } from "hono";
import type { HttpBindings } from "@hono/node-server";
import { bodyLimit } from "hono/body-limit";
import { getCookie, setCookie, deleteCookie } from "hono/cookie";
import { secureHeaders } from "hono/secure-headers";
import { z } from "zod";
import { accountExport, deleteLearnerAccount } from "./account.js";
import { authenticate, AuthLimiter, changePassword, createUser, digest, issueSession, login, resetPassword } from "./auth.js";
import { applyTestBillingEvent, parseTestBillingEvent, verifyTestBillingSignature } from "./billing.js";
import { createOrder, listOffers, listOrders, order, orderInput } from "./commerce.js";
import type { Store } from "./database.js";
import { hasPackAccess } from "./entitlements.js";
import { ApiError } from "./errors.js";
import { enroll, listEnrollments, readProgress, recordAttempt, requireEnrollmentAccess } from "./enrollments.js";
import { catalog, checkedPack, learnerPack, loadPack, packPreview, packSummary, publishPack } from "./packs.js";
import { accountDeletionInput, attemptKey, credentials, enrollmentInput, passwordChangeInput, passwordRecoveryInput, slug, submissionInput, version } from "./schemas.js";
import { registerPlayer } from "./ui/routes.js";

type Env = { Bindings: HttpBindings };
export type AppOptions = Readonly<{
  store: Store; origin: string; allowRegistration?: boolean; cohort?: string; testBillingSecret?: string;
}>;
async function json(c: Context<Env>): Promise<unknown> {
  try { return await c.req.json<unknown>(); }
  catch (error) {
    if (error instanceof SyntaxError) throw new ApiError(400, "invalid_json");
    throw error;
  }
}
export function createApp(options: AppOptions) {
  const { store } = options;
  const origin = new URL(options.origin);
  if (origin.origin !== options.origin || (origin.protocol !== "https:" &&
    !(origin.protocol === "http:" && ["127.0.0.1", "localhost", "[::1]"].includes(origin.hostname)))) {
    throw new Error("AP_ORIGIN must be an exact HTTPS origin, or HTTP loopback for local development");
  }
  if (options.testBillingSecret !== undefined && options.testBillingSecret.length < 32) {
    throw new Error("Test billing secret must contain at least 32 characters");
  }
  const secure = origin.protocol === "https:";
  const cookieName = secure ? "__Host-ap_session" : "ap_session";
  const cookieOptions = { path: "/", httpOnly: true, sameSite: "Strict", secure } satisfies Parameters<typeof setCookie>[3];
  const app = new Hono<Env>();
  const limiter = new AuthLimiter();
  let activeAuth = 0;
  const currentUser = (c: Context<Env>) => authenticate(store, getCookie(c, cookieName));
  const optionalUser = (c: Context<Env>) => {
    try { return currentUser(c); }
    catch (error) { if (error instanceof ApiError && error.status === 401) return undefined; throw error; }
  };
  const runAuth = async <T>(c: Context<Env>, work: () => Promise<T>): Promise<T> => {
    limiter.check(c.env.incoming.socket.remoteAddress ?? "unknown");
    if (activeAuth >= 4) throw new ApiError(429, "authentication_busy");
    activeAuth += 1;
    try { return await work(); }
    finally { activeAuth -= 1; }
  };
  app.use("*", secureHeaders({ contentSecurityPolicy: {
    defaultSrc: ["'none'"], scriptSrc: ["'self'"], styleSrc: ["'self'"], connectSrc: ["'self'"],
    formAction: ["'none'"], baseUri: ["'none'"], frameAncestors: ["'none'"],
  } }));
  app.use("*", async (c, next) => { c.header("Cache-Control", "no-store"); await next(); });
  app.use("*", bodyLimit({ maxSize: 1024 * 1024, onError: c => {
    c.header("Connection", "close");
    return c.json({ error: "body_too_large" }, 413);
  } }));
  app.use("*", async (c, next) => {
    if (!["GET", "HEAD", "OPTIONS"].includes(c.req.method)) {
      const testBillingWebhook = c.req.path === "/api/billing/test/webhook";
      if (!testBillingWebhook && c.req.header("Origin") !== origin.origin) {
        throw new ApiError(403, "origin_required");
      }
      if (!/^application\/json(?:\s*;.*)?$/i.test(c.req.header("Content-Type") ?? "")) {
        throw new ApiError(415, "json_required");
      }
    }
    await next();
  });
  app.onError((error, c) => {
    if (error instanceof ApiError) return c.json({ error: error.code }, error.status);
    if (error instanceof z.ZodError) return c.json({ error: "invalid_input" }, 400);
    const requestId = randomUUID();
    console.error("Adventure Packs request failed", { requestId, name: error.name });
    return c.json({ error: "internal_error", requestId }, 500);
  });
  app.notFound(c => c.json({ error: "not_found" }, 404));
  registerPlayer(app, { store, currentUser, allowRegistration: options.allowRegistration ?? false });
  app.get("/health", c => c.json({ service: "adventure-packs", status: "ok" }));
  app.post("/api/billing/test/webhook", async c => {
    if (!options.testBillingSecret) throw new ApiError(404, "test_billing_disabled");
    const raw = await c.req.text();
    const timestampHeader = c.req.header("X-Test-Billing-Timestamp");
    const timestamp = timestampHeader === undefined ? Number.NaN : Number(timestampHeader);
    verifyTestBillingSignature({
      secret: options.testBillingSecret, timestamp,
      signature: c.req.header("X-Test-Billing-Signature"), raw,
    });
    const event = parseTestBillingEvent(raw);
    const result = applyTestBillingEvent(store, event, raw);
    return c.json({
      received: true, duplicate: result.duplicate,
      order: { id: result.order.id, state: result.order.state, providerSequence: result.order.provider_sequence },
    });
  });
  for (const action of ["register", "login"] as const) {
    app.post(`/api/auth/${action}`, c => runAuth(c, async () => {
      if (action === "register" && !options.allowRegistration) throw new ApiError(403, "registration_closed");
      const input = credentials.parse(await json(c));
      const user = action === "register"
        ? await createUser(store, {
            ...input, role: "learner",
            ...(options.cohort === undefined ? {} : { cohort: options.cohort }),
          })
        : await login(store, input);
      const priorToken = getCookie(c, cookieName);
      if (priorToken) store.run("DELETE FROM sessions WHERE token_hash=?", [digest(priorToken)]);
      setCookie(c, cookieName, issueSession(store, user), { ...cookieOptions, maxAge: 7 * 24 * 60 * 60 });
      return c.json({ user }, action === "register" ? 201 : 200);
    }));
  }
  app.post("/api/auth/recover", c => runAuth(c, async () => {
    const input = passwordRecoveryInput.parse(await json(c));
    if (input.newPassword !== input.confirmPassword) throw new ApiError(400, "password_confirmation_mismatch");
    const user = await resetPassword(store, input.token, input.newPassword);
    setCookie(c, cookieName, issueSession(store, user), { ...cookieOptions, maxAge: 7 * 24 * 60 * 60 });
    return c.json({ recovered: true, user });
  }));
  app.post("/api/auth/logout", c => {
    const token = getCookie(c, cookieName);
    if (token) store.run("DELETE FROM sessions WHERE token_hash=?", [digest(token)]);
    deleteCookie(c, cookieName, cookieOptions);
    return c.json({ signedOut: true });
  });
  app.get("/api/me", c => c.json({ user: currentUser(c) }));
  app.get("/api/account/export", c => {
    const user = currentUser(c);
    c.header("Content-Disposition", `attachment; filename="adventure-packs-${user.id}.json"`);
    return c.body(JSON.stringify(accountExport(store, user), null, 2), 200, {
      "Content-Type": "application/json; charset=utf-8",
    });
  });
  app.post("/api/account/password", c => runAuth(c, async () => {
    const user = currentUser(c);
    const input = passwordChangeInput.parse(await json(c));
    if (input.newPassword !== input.confirmPassword) throw new ApiError(400, "password_confirmation_mismatch");
    await changePassword(store, user, input);
    setCookie(c, cookieName, issueSession(store, user), { ...cookieOptions, maxAge: 7 * 24 * 60 * 60 });
    return c.json({ passwordChanged: true });
  }));
  app.post("/api/account/delete", c => runAuth(c, async () => {
    const user = currentUser(c);
    const input = accountDeletionInput.parse(await json(c));
    await deleteLearnerAccount(store, user, input);
    deleteCookie(c, cookieName, cookieOptions);
    return c.json({ deleted: true });
  }));
  app.get("/api/packs", c => c.json({ packs: catalog(store) }));
  app.get("/api/offers", c => c.json({ offers: listOffers(store) }));
  app.get("/api/packs/:id/:version/preview", c => c.json({ pack: packPreview(loadPack(store,
    slug.parse(c.req.param("id")), version.parse(c.req.param("version")))) }));
  app.get("/api/packs/:id/:version", c => {
    const pack = loadPack(store, slug.parse(c.req.param("id")), version.parse(c.req.param("version")));
    const user = optionalUser(c);
    if (!hasPackAccess(store, user, pack)) throw new ApiError(403, "pack_entitlement_required");
    return c.json({ pack: learnerPack(pack) });
  });
  app.post("/api/packs", async c => {
    const user = currentUser(c);
    if (user.role !== "publisher") throw new ApiError(403, "publisher_required");
    const pack = checkedPack(await json(c));
    publishPack(store, user, pack);
    return c.json({ pack: packSummary(pack) }, 201);
  });
  app.get("/api/enrollments", c => c.json({ enrollments: listEnrollments(store, currentUser(c).id) }));
  app.get("/api/orders", c => c.json({ orders: listOrders(store, currentUser(c).id) }));
  app.get("/api/orders/:id", c => c.json({ order: order(store, currentUser(c).id, z.uuid().parse(c.req.param("id"))) }));
  app.post("/api/orders", async c => {
    const user = currentUser(c);
    const input = orderInput.parse(await json(c));
    return c.json({ order: createOrder(store, user, input.offerId) }, 201);
  });
  app.post("/api/enrollments", async c => {
    const user = currentUser(c);
    return c.json({ enrollment: enroll(store, user, enrollmentInput.parse(await json(c))) }, 201);
  });
  app.get("/api/enrollments/:id/progress", c => {
    const user = currentUser(c);
    const id = z.uuid().parse(c.req.param("id"));
    requireEnrollmentAccess(store, user, id);
    return c.json({ progress: readProgress(store, user.id, id) });
  });
  app.post("/api/enrollments/:id/attempts", async c => {
    const user = currentUser(c);
    const id = z.uuid().parse(c.req.param("id"));
    const key = attemptKey.parse(c.req.header("Idempotency-Key"));
    const input = submissionInput.parse(await json(c));
    return c.json(recordAttempt(store, user, { ...input, enrollmentId: id, key }), 201);
  });
  return app;
}
