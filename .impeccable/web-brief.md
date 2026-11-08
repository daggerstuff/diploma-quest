# Surface brief — Diploma Quest web app

## Scope & visitor mode
Single-page vanilla-JS app, all screens one system (welcome/auth, intro,
dashboard, quests, chapter map, shop, evidence lab, Game Master, Registered
Users, modals). Mode: **Operate** (player completes tasks; GM administers).
One surface brief covers every screen; tone shifts warm on player screens.

## Audience & job
Player: teenager, post-study-session check-in, phone or laptop, evening.
Job: record effort, watch progress, spend coins. GM: parent, desktop,
administer rewards/evidence/users. Job: review, fund, invite, keep honest books.

## Constraints
- Strict CSP: self-hosted fonts only, no inline handlers, no external images.
- No emoji anywhere in chrome (user: broken glyphs + AI cliché).
- Personal gift copy for one real teenager; keep names and warmth.
- USCI disclaimers on money/credit screens are load-bearing copy.

## Chosen direction (user-locked 2026-11-08)
REPLACEMENT WORLD: retro pixel RPG — 16-bit cartridge UI.
## Direction contract
THESIS: a real RPG cartridge menu system in a browser — every panel is a
classic dialog box with cream frame + dark keyline; it refuses the dark-SaaS
gradient-card look (and every rounded-card AI app look) by being square,
flat, and mechanical.
OWN-WORLD: twilight-navy ground (#1a1c2c) with faint pixel dither grid; panels
fill #24283e with 3px cream (#f2ead8) frames + 3px dark outline offset; gold
(#ffd75e) for coins/labels, grass (#63c74d) XP, sky (#5dc9fa) actions, plum
danger; Press Start 2P for headings/labels/buttons, Pixelify Sans for body;
segmented HP-style progress bars; beveled buttons that press down 2px on
click; hand-drawn crispEdges SVG pixel icons everywhere (no emoji).
STORY: "this is a game made for me" — the player recognizes an honest
handheld-RPG frame around her real homework progress; the GM reads a
trustworthy admin ledger.
FIRST VIEWPORT (dashboard, post-login): sidebar left with brand emblem +
pixel nav; main column opens with hero dialog box — avatar face SVG 76px,
"LEVEL n / HERO IN TRAINING" eyebrow, segmented XP bar, two chunky buttons
(Start a Quest / Explore Worlds); right column = Official progress panel
with segmented credit bar; bottom stat row = three recessed pixel stat
blocks. Primary action: Start a Quest, top-left of hero.
FORM: code-led rebuild (no image tools in session); seed key n/a.
FINISH: unreviewed and undocumented is unfinished; this build ends with the
finish review, the verdict, DESIGN.md, and every shipping raster carrying
its provenance.
