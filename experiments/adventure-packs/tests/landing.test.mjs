import { test } from "node:test";
import assert from "node:assert/strict";
import { account, fixture } from "./helpers.mjs";
import { demoPack } from "../dist/src/demo-pack.js";

test("the primary CTA links to the newest published demo version", async t => {
  const f = await fixture(t);
  const publisher = await account(f, "publisher", "publisher");
  // Published versions are immutable and retained, so both demo versions coexist.
  assert.equal((await f.request("/api/packs", { cookie: publisher.cookie, body: { ...demoPack, version: "1.0.0" } })).status, 201);
  assert.equal((await f.request("/api/packs", { cookie: publisher.cookie, body: demoPack })).status, 201);

  const response = await fetch(`${f.url}/`);
  assert.equal(response.status, 200);
  const page = await response.text();
  const hero = page.match(/<section class="hero">[\s\S]*?<\/section>/)?.[0] ?? "";
  assert.match(hero, /Try the free first shift/);
  assert.match(hero, new RegExp(`href="/packs/${demoPack.id}/${demoPack.version}"`));
  assert.doesNotMatch(hero, new RegExp(`/packs/${demoPack.id}/1\\.0\\.0"`));
});
