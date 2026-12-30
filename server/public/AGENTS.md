# server/public

## OVERVIEW
The dependency-free web client: 56 files, vanilla ES modules, hand-rolled CSS, self-hosted fonts and art, no build step. Earned a file: distinct front-end domain with its own module graph, service workers, and layout hotspots.

## WHERE TO LOOK
| Task | Location | Notes |
|------|----------|-------|
| All screens | `app.js` (~1270 lines) | `render()` dispatch on the `screen` string; one delegated `click`/`submit`/`input` listener per concern on `#app`; highest churn in the client |
| Shared modules | `icons.js`, `birthday.js`, `newyear.js`, `intro.js`, `notifications.js`, `arcade.js` | `icon(name)` + `CRESTS`/`WORLDCREST`/`AVATARS`; `createBirthdayController`; `applyNewYearMode`/`sceneFor`/`renderNewYearCard`/`startNewYearCountdown`; `createNotificationCenter` (SSE + polling + offline cache + sign-out races, guarded by `generation`/`issued`/`applied` tickets); `createArcade` owns the unified machine presentation and input, with server-owned outcomes |
| USCI parsing shared with the server | `usci-schedule.js`, `usci-verify.js` | imported verbatim by both `app.js` and `server.mjs`; the only server-to-browser module boundary, no duplication |
| Landing + iOS pages | `landing.html`, `ios.html`, `landing.js` | pre-login surfaces |
| PWA shell | `sw.js` + `manifest.webmanifest` | cache-first-with-refresh under versioned `dq-shell-v11` |
| Lock-screen PWA | `lock/` | independent surface: own `app.js`, `style.css`, `sw.js` (scoped `/lock/`, caches `dq-lock-*`), own manifest, per-second clock from the cached target instant |
| Styles | `style.css` (~1956 lines) | 4px unit (`--u:4px`), custom-property palette, layered skins (`dq-adventure`, `dq-birthday`, `dq-hr`, arcade); the header comment describes only the original layer |
| Art | `art/` | seven Ellie WebP poses plus six New Year headband poses and `newyear-pattern.webp` (byte-identical to Android's `drawable-nodpi/`), world tiles, scene SVGs |
| Publish targets | `apk/`, `ipa/` | `.gitkeep` only; runtime dirs served under `/apk/` and `/ipa/` |

## CONVENTIONS
- One global `model` from `/api/bootstrap`; all HTML is `innerHTML` string templates passed through `esc()`. Presentation only: copy, read state, quiet hours and rewards are server-owned.
- The client keeps the last countdown and notes in `localStorage`/`sessionStorage` for offline replay, and never computes balances.
- `style.css` uses `image-rendering: pixelated` on art backgrounds and maps Ellie's mood to a CSS variable per `[data-ellie-state]`; `prefers-reduced-motion` overrides exist for every animated surface.
- New browser code goes in a module file and its path is added to the static allowlist in `server/server.mjs`; the landing and lock pages load their scripts externally.
- Service worker rules: shell files cache-first-with-refresh; `REFRESH` covers fonts, art and `landing.js`; the lock worker deletes only `dq-lock-*` caches so it never takes the main app's `dq-shell-*` release with it.

## ANTI-PATTERNS
- Never cache `/api/`, `/apk/`, `/ipa/` or `/altstore.json`; installer and sideload metadata always come from the network.
- Never let a cache or storage failure take the page down; `read`/`keep` in the workers swallow storage errors and fall back to network or `Response.error()`.
- No new CDN, remote font, or inline script; the CSP blocks inline scripts and all assets are self-hosted.
- Do not add rounded/gradient chrome to the original pixel-RPG layer without checking the skin layers; the header contract ("nothing rounded, nothing gradient") describes the base layer, later cartridge skins deliberately use radii and gradients.
