import { readFileSync } from "node:fs";
import type { Hono, Context } from "hono";
import type { HttpBindings } from "@hono/node-server";
import { html } from "hono/html";
import { z } from "zod";
import { ApiError } from "../errors.js";
import type { Store } from "../database.js";
import { enrollment, listEnrollments, readProgress, readReceipt } from "../enrollments.js";
import { hasPackAccess } from "../entitlements.js";
import { catalog, compareVersions, loadPack, packPreview } from "../packs.js";
import { slug, version } from "../schemas.js";
import type { User } from "../schemas.js";
import { apiForm, page } from "./layout.js";
import { questPage, resultPage, trail } from "./trail.js";

type Env = { Bindings: HttpBindings };
type PlayerOptions = Readonly<{ store: Store; currentUser: (c: Context<Env>) => User; allowRegistration: boolean }>;
const assets = new Map([
  ["player.css", { type: "text/css; charset=utf-8", body: readFileSync(new URL("../../../../public/player.css", import.meta.url), "utf8") }],
  ["forms.js", { type: "text/javascript; charset=utf-8", body: readFileSync(new URL("../../../../public/forms.js", import.meta.url), "utf8") }],
]);

export function registerPlayer(app: Hono<Env>, options: PlayerOptions): void {
  const { store, currentUser } = options;
  const optionalUser = (c: Context<Env>): User | undefined => {
    try { return currentUser(c); }
    catch (error) { if (error instanceof ApiError && error.status === 401) return undefined; throw error; }
  };
  app.get("/assets/:name", c => {
    const asset = assets.get(c.req.param("name"));
    if (!asset) throw new ApiError(404, "not_found");
    c.header("Content-Type", asset.type);
    return c.body(asset.body);
  });
  app.get("/", c => {
    const packs = catalog(store);
    // Published versions are immutable and kept, so pick the newest free one:
    // a plain find() would send the CTA to the superseded demo questions.
    const free = packs
      .filter(pack => pack.access === "free")
      .sort((a, b) => compareVersions(b.version, a.version) || a.id.localeCompare(b.id))
      .at(0);
    return c.html(page("Your next expedition", html`
    ${c.req.query("account") === "deleted" ? html`<p class="notice" role="status">Your learner account and progress were deleted.</p>` : ""}
    <section class="hero"><h1>Small quests.<br>Real capability.</h1>
    <p>Learn how to troubleshoot a workstation, investigate a connection and help someone get back to work.</p>
    ${free ? html`<a class="button" href="/packs/${free.id}/${free.version}">Try the free first shift</a>
      <p class="hero-note">${free.estimatedMinutes} minutes · one free adventure · no card</p>`
      : html`<a class="button" href="#catalog">Find your first expedition</a>`}</section>
    <section id="catalog"><h2>Choose an adventure</h2><div class="catalog">
    ${packs.map(pack => html`<article><h3>${pack.title}</h3><p>${pack.audience}</p>
      <p>${pack.estimatedMinutes} minutes suggested · Version ${pack.version} · ${pack.access === "free" ? "Free" : "Paid preview"}</p>
      <a href="/packs/${pack.id}/${pack.version}">Preview adventure</a></article>`)}
    ${packs.length === 0 ? html`<p>No adventures are published here yet. Return after the preview catalog is prepared.</p>` : ""}
    </div></section>`, optionalUser(c)));
  });
  app.get("/packs/:id/:version", c => {
    const pack = loadPack(store, slug.parse(c.req.param("id")), version.parse(c.req.param("version")));
    const user = optionalUser(c);
    const preview = packPreview(pack);
    const accessible = hasPackAccess(store, user, pack);
    return c.html(page(preview.title, html`<div class="reading"><a href="/">All adventures</a>
      <h1>${preview.title}</h1><p>${preview.audience} · About ${preview.estimatedMinutes} minutes · ${preview.access === "free" ? "Free" : "Paid adventure"}</p>
      <p>${preview.disclaimer}</p><h2>Your route</h2><ol>${preview.quests.map(q => html`<li><h3>${q.title}</h3><p>${q.description}</p>
      ${q.objectives ? html`<ul>${q.objectives.map(o => html`<li>${o}</li>`)}</ul>` : ""}</li>`)}</ol>
      <h2>Before you begin</h2><p>Learn at your own pace. Each quest unlocks through assessment mastery, with explanations and retries.
      Completion demonstrates these practice tasks, not professional certification or exam readiness.</p>
      ${accessible ? user ? apiForm("/api/enrollments", "/learn/{id}", "Begin or resume adventure", html`
        <input type="hidden" name="packId" value="${preview.id}"><input type="hidden" name="packVersion" value="${preview.version}">`)
        : html`<a class="button" href="/signin">Sign in to begin</a>`
      : html`<p class="notice" role="status">This paid adventure needs an active entitlement.
        Purchasing is not enabled in this local preview.</p>${user ? "" : html`<a href="/signin">Sign in to check access</a>`}`}
      <p>Publisher: ${preview.publisher}. ${preview.license}.</p></div>`, user));
  });
  app.get("/signin", c => {
    if (optionalUser(c)) return c.redirect("/journal");
    const fields = (action: "login" | "register") => html`
      <label for="${action}-email">Email</label><input id="${action}-email" name="email" type="email" autocomplete="email" required maxlength="254">
      <label for="${action}-password">Password (12–128 characters)</label>
      <input id="${action}-password" name="password" type="password" autocomplete="${action === "login" ? "current-password" : "new-password"}" minlength="12" maxlength="128" required>`;
    return c.html(page("Begin your journey", html`<div class="reading"><h1>Your adventure journal</h1>
      <p>For adults 18+. This private local preview stores your account and progress on this installation. Use synthetic details while testing.</p>
      ${c.req.query("recovered") === "1" ? html`<p class="notice" role="status">Password updated. Sign in with the new password.</p>` : ""}
      <h2>Welcome back</h2>${apiForm("/api/auth/login", "/journal", "Sign in", fields("login"))}
      <p><a href="/recover">Use a local recovery token</a></p>
      ${options.allowRegistration ? html`<h2>Start a journal</h2>
      <p>Creating an account confirms you are 18 or older.</p>${apiForm("/api/auth/register", "/journal", "Create adult account", fields("register"))}`
      : html`<p>Registration is closed on this installation.</p>`}</div>`));
  });
  app.get("/recover", c => {
    if (optionalUser(c)) return c.redirect("/journal");
    return c.html(page("Recover access", html`<div class="reading"><h1>Recover access</h1>
      <p>This local preview has no email provider. The operator can issue a single-use
      recovery token that expires after 30 minutes. Recovery signs out every existing session.</p>
      ${apiForm("/api/auth/recover", "/signin?recovered=1", "Set new password", html`
        <label for="recovery-token">Recovery token</label>
        <input id="recovery-token" name="token" type="password" autocomplete="one-time-code" minlength="64" maxlength="64" required>
        <label for="recovery-password">New password (12–128 characters)</label>
        <input id="recovery-password" name="newPassword" type="password" autocomplete="new-password" minlength="12" maxlength="128" required>
        <label for="recovery-confirm">Confirm new password</label>
        <input id="recovery-confirm" name="confirmPassword" type="password" autocomplete="new-password" minlength="12" maxlength="128" required>`)}
      <p><a href="/signin">Return to sign in</a></p></div>`));
  });
  app.get("/journal", c => {
    const user = optionalUser(c);
    if (!user) return c.redirect("/signin");
    const entries = listEnrollments(store, user.id);
    return c.html(page("My journal", html`<h1>Your expedition journal</h1>
      ${entries.length ? entries.map(e => {
        const pack = loadPack(store, e.pack_id, e.pack_version);
        const accessible = hasPackAccess(store, user, pack);
        return html`<article><h2>${pack.title}</h2>
        <p>Version ${e.pack_version} · ${accessible ? `${readProgress(store, user.id, e.id).completionPct}% of quests mastered` : "Access paused"}</p>
        ${accessible ? html`<a class="button" href="/learn/${e.id}">Open adventure</a>`
          : html`<p>Your progress is preserved. Ask the local operator to restore this entitlement.</p>`}</article>`;
      })
      : html`<p>Your journal is ready. Choose an adventure to start learning.</p><a class="button" href="/">Explore adventures</a>`}`, user));
  });
  app.get("/account", c => {
    const user = optionalUser(c);
    if (!user) return c.redirect("/signin");
    const updated = c.req.query("updated") === "password";
    return c.html(page("Account", html`<div class="reading"><h1>Account and data</h1>
      ${updated ? html`<p class="notice" role="status">Password updated. Other sessions were signed out.</p>` : ""}
      <h2>Your account</h2><p>${user.email}</p>
      <p>Download a JSON copy of your account, entitlements, enrollments, progress and assessment attempts.
      The file can contain sensitive learning records, so store it privately.</p>
      <a class="button" href="/api/account/export" download>Download my data</a>
      <h2>Change password</h2><p>Changing your password signs out every other session.</p>
      ${apiForm("/api/account/password", "/account?updated=password", "Update password", html`
        <label for="current-password">Current password</label>
        <input id="current-password" name="currentPassword" type="password" autocomplete="current-password" minlength="12" maxlength="128" required>
        <label for="new-password">New password (12–128 characters)</label>
        <input id="new-password" name="newPassword" type="password" autocomplete="new-password" minlength="12" maxlength="128" required>
        <label for="confirm-password">Confirm new password</label>
        <input id="confirm-password" name="confirmPassword" type="password" autocomplete="new-password" minlength="12" maxlength="128" required>`)}
      <h2>Delete learner account</h2>
      ${user.role === "learner" ? html`<p>This permanently deletes your account, entitlements, sessions, enrollments and assessment history.
        It cannot be undone. Published adventures are unaffected.</p>
        ${apiForm("/api/account/delete", "/?account=deleted", "Delete my account", html`
          <label for="delete-password">Password</label>
          <input id="delete-password" name="password" type="password" autocomplete="current-password" minlength="12" maxlength="128" required>
          <label for="delete-confirmation">Type DELETE to confirm</label>
          <input id="delete-confirmation" name="confirmation" type="text" autocomplete="off" spellcheck="false" maxlength="6" pattern="DELETE" required>`)}`
        : html`<p>Publisher accounts are protected from self-deletion. Contact the local operator
          for account changes.</p>`}
      </div>`, user));
  });
  app.get("/learn/:id", c => {
    const user = optionalUser(c);
    if (!user) return c.redirect("/signin");
    const id = z.uuid().parse(c.req.param("id"));
    const entry = enrollment(store, user.id, id);
    const pack = loadPack(store, entry.pack_id, entry.pack_version);
    if (!hasPackAccess(store, user, pack)) return c.redirect("/journal");
    return c.html(page("Adventure map", trail(pack, readProgress(store, user.id, id), id), user));
  });
  app.get("/learn/:id/quests/:quest", c => {
    const user = optionalUser(c);
    if (!user) return c.redirect("/signin");
    const id = z.uuid().parse(c.req.param("id"));
    const entry = enrollment(store, user.id, id);
    const pack = loadPack(store, entry.pack_id, entry.pack_version);
    if (!hasPackAccess(store, user, pack)) return c.redirect("/journal");
    const quest = pack.quests.find(q => q.id === slug.parse(c.req.param("quest")));
    if (!quest) throw new ApiError(404, "quest_not_found");
    const progress = readProgress(store, user.id, id);
    const mastered = progress.attempts.some(a => a.questId === quest.id && a.mastered);
    if (!mastered && !progress.availableQuestIds.includes(quest.id)) return c.redirect(`/learn/${id}`);
    return c.html(page(quest.title, questPage(quest, id, user.id, mastered), user));
  });
  app.get("/learn/:id/results/:attempt", c => {
    const user = optionalUser(c);
    if (!user) return c.redirect("/signin");
    const id = z.uuid().parse(c.req.param("id"));
    const entry = enrollment(store, user.id, id);
    const pack = loadPack(store, entry.pack_id, entry.pack_version);
    if (!hasPackAccess(store, user, pack)) return c.redirect("/journal");
    const receipt = readReceipt(store, user.id, id, z.uuid().parse(c.req.param("attempt")));
    const quest = pack.quests.find(q => q.id === receipt.attempt.questId);
    if (!quest) throw new Error("Stored attempt has no quest");
    return c.html(page("Your field report", resultPage(quest, receipt, id), user));
  });
  app.get("/about", c => c.html(page("About this preview", html`<div class="reading"><h1>A learning expedition, in development</h1>
    <p>Adventure Packs is a working name. This original IT-support introduction is a short practice experience, not a complete certification course.</p>
    <h2>Your data here</h2><p>This local installation stores an email, password hash, session and assessment attempts.
    There is no advertising, billing, AI service or third-party analytics. The operator can read aggregate counts
    (how many learners started or finished an adventure), never a separate tracking profile. A study session may
    attach an experiment code to the account; it contains no name or school record. Signed-in learners can
    change their password, download their records and delete their account. Email verification and account recovery
    are not available yet; this preview remains for synthetic testing until those controls and operator policies are ready.</p>
    <h2>Learning honestly</h2><p>Reading a page does not grant mastery. Passing these short questions records practice mastery only.
    Try explaining the reasoning without your notes, then revisit the lessons later.</p></div>`, optionalUser(c))));
}
