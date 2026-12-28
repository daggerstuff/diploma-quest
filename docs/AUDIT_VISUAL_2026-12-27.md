# Visual Aesthetic & Appeal Audit — 2026-12-27

Scope: the shipped web surface (landing, Command Center, Quest Board, Chapter Map,
Reward Vault, Arcade, Profile, master views) rendered at 1440×900 and 390×844 against a
fresh seeded server (Chromium 1255, 2026-12-27 — i.e., live Christmas state), checked
against `design/DESIGN.md` + `design/tokens.css`, the shipped `server/public/style.css`
(2,934 lines), and modern UI-appeal research (game-feel "juice", cozy aesthetics,
accessibility). The native clients share the same art and most of the same layout; where a
finding is surface-specific it says so. Gameplay is audited separately in
`AUDIT_GAMEPLAY_2026-12-27.md`.

## What is working (do not break)

1. **A real identity, not a template.** Nocturnal glass + pixel-RPG craft, Ellie as the
   narrator, the room scene, gold/violet/teal ambient lighting — the app is instantly
   recognizable and distinct from both study apps and actual casino UIs. The landing page
   converts that identity in one screen.
2. **The Lockscreen motif is executed well**: the countdown card is the strongest single
   component in the product (big tabular days, live clock, credit bar, next gate) and it
   travels across web/lock/natives as one surface.
3. **Seasonal systems already work end-to-end**: Christmas scene, Ellie costume, cracker
   card, nook, countdown into the season — the architecture for "a game that changes with
   the year" is proven.
4. **Responsive shell is sound**: sidebar on desktop, 5-item bottom bar on mobile, no
   broken layouts seen at either width; `prefers-reduced-motion` blocks are present
   throughout the skin.
5. **The arcade cabinet** (marquee, reels, jackpot plaques, bet/line controls) is a strong,
   readable build even before the improvements below.

## A. Fixable issues (concrete, with evidence)

- **V1 — The active skin contradicts the brand contract on typography.**
  `design/DESIGN.md` line 266: never "reintroduce flat opaque parchment cards, `Georgia`
  serif headings, `0px` boxy borders on new surfaces"; display headings are Outfit
  (lines 35-37, 105). But the *active* shell class is `dq-adventure`
  (`server/public/app.js:375`), and that skin uses `Georgia,'Times New Roman',serif` in 28
  places in `style.css` — `.dq-brand-title`, `.dq-scene h1` (the "Quest Board" / "Chapter
  Map" hero headers visible in every screenshot), `.dq-player`, `.dq-level`, and
  `.dq-page-content .panel h2/h3` (parchment card titles). The result on one screen:
  Georgia serif hero + Outfit panel headings + pixel eyebrows — three display voices.
  *Fix: swap the Georgia rules to the Outfit display stack and re-check the parchment
  `.dq-page-content .panel` cards against the "no boxy opaque parchment slabs" rule
  (line 29). Mechanical, low-risk, high-visibility.*
- **V2 — Notifications/toasts cover primary UI.** Two "Quest Notes" toasts
  ("This week's vault is funded", "World Boss: The Citation Kraken…") persist at the right
  edge and overlap the lock card and scene CTA on desktop (both desktop screenshots).
  *Fix: cap the stack, auto-dismiss with a visible timer (they are `role=status` so they
  still announce), or dock them into the Quest Notes drawer with a count badge.*
- **V3 — Seasonal over-branding.** Seven simultaneous Christmas labels on the desktop
  dashboard: sidebar "MERRY CHRISTMAS", brand eyebrow, topbar "Christmas Mode" chip,
  scene eyebrow "DIPLOMA QUEST · CHRISTMAS MODE", "Christmas Command Center" title,
  "Ellie's Christmas nook", and the cracker card. Each is true; together they tax the
  player's attention for a season that should *feel* ambient. *Fix: cap at two seasonal
  accents per screen (the scene + the cracker card); drop the topbar chip and the
  "CHRISTMAS MODE" eyebrow duplication.*
- **V4 — The grain reads as noise, not texture.** The generated snow/noise overlay is
  heavy enough to look like dirt or JPEG damage on the "Merry Christmas, Tay!" card, the
  scene, and the landing art (all screenshots). The contract calls for *subtle* generated
  snow-pattern. The earlier atmosphere-pass lesson in this repo (measuring pixel diff,
  aiming 2–3/255 at 4× zoom) is exactly the check to re-run here. *Fix: lower the overlay
  opacity on text-bearing cards (keep it on the scene background where it belongs), verify
  at 4× zoom before calling it done.*
- **V5 — Scene CTA collision.** On desktop the "Start Christmas Study Session" bar overlaps
  the scene's lower border and its right-edge arrow clips at the panel edge; the Ellie
  speech bubble crowds the "A tip from Ellie" button. Mobile stacks it correctly, so this
  is a desktop-only layout bug in the `.dq-scene-content`/CTA overlap rules.
  *Fix: give the CTA its own band (or move it below the bubble) at >700px.*
- **V6 — Arcade desktop layout wastes the page.** The cabinet is ~740px, centered, with a
  large empty field to its right at 1440px; the paytable is a collapsed `<details>` at the
  bottom; the "WEEKLY ALLOWANCE 4000/4000" bar is a full-width gold slab with 7px text.
  *Fix: two-column arcade at >1100px — cabinet left; right column holds paytable, rules,
  allowance meter, and the World Boss (see V7). The mobile single-column flow already
  works; don't touch it.*
- **V7 — The World Boss card looks like an error.** Its bright red/orange border is
  off-palette (the only red-orange chrome in the app) and it reads as a validation error
  sitting under the allowance bar. *Fix: use the existing ember accent treatment (the
  "Ember border" frame already in the loadout), or the scene-frame gold; it is a raid, not
  a warning.*
- **V8 — Disabled coin spin reads broken.** "SPIN · 20" is greyed with no reason visible
  at the button; the 0-arcade-coins wallet is three cards up. *Fix: one line under the
  button ("Coin spins need arcade coins — win them on the reels"), kept in the disabled
  state. (Gameplay-side twin: AUDIT G2.)*
- **V9 — The "Daily Battle" empty state.** "The pool is still growing" renders as a full
  panel among working ones, so the board looks broken to a fresh eye (gameplay-side twin:
  G2). *Fix: hide until available, or a compact "unlocks after your first reviews" line
  with the actual condition.*
- **V10 — Master dashboard shows the player's CTA.** The scene's "Start Christmas Study
    Session" button renders for the master too (`app.js:336`, no role check; visible in
    the master screenshot) — a control that does nothing for its audience. *Fix: role-aware
    scene CTA (twin: G3).*
- **V11 — Low-contrast fine print in the scene.** "One cozy lesson at a time" under the
    scene CTA is dark-on-dark-teal glass; several 7px pixel eyebrows (e.g. "MERRY
    CHRISTMAS" on mobile) sit at the floor of the contract's 7–9px band. The native
    accessibility sweep (`docs/NATIVE_ACCESSIBILITY_SWEEP.md`) already found one real
    case (iOS white-on-violet 2.96:1). *Fix: run a contrast pass over the glass layer at
    4.5:1 minimum for body-sized text; nudge the mobile eyebrow to 8px.*
- **V12 — Empty album/trail legibility.** The album's 28 stamps are bare code pills
  (HS002, EL001…) at 11px — they communicate "nothing" to a player who hasn't met the
  world names yet. *Fix: stamp pills get the world's short name under the code once the
  world is unlocked; locked ones show the course code dimmed (keeps the collection
  mysterious but not cryptic). (Twin: G8.)*

## B. Improvement plan (appeal, research-grounded)

- **P1 — Win-celebration language (juice).** CHI 2024 juicy-feedback work shows
  embellished feedback lifts effectance/competence — the exact feelings a study game
  needs to keep. Build one reusable "victory beat" (Ellie celebrate + scene particle
  wash + number pop) used for: session complete, 4-of-a-kind+, jackpot, world unseal,
  crest claim. Respect `prefers-reduced-motion` (infrastructure exists). This is the
  single highest-appeal-per-effort item on either audit. (Twin: gameplay P2.)
- **P2 — The room as an always-on place.** Cozy-game research (2024–2025) puts
  "safety/softness/being somewhere" at the core of the appeal; the app's base (non-season)
  state is comparatively bare, and the room only gets its full treatment in December.
  Give the `.dq-scene` room four seasonal skin swaps (content, not architecture) and let
  the focus session happen *in* the room (gameplay G4/P7).
- **P3 — One hero per screen.** Appeal audits and the onboarding literature converge on
  "the player should be able to say the current objective before acting". The dashboard's
  three equal-weight panels + scene + toasts compete. Pick one hero rule per screen:
  dashboard = scene CTA; Quest Board = the computed "next step" (gameplay G5); Arcade =
  the cabinet. Demote the rest to compact stat rows.
- **P4 — Typography discipline.** Enforce the contract mechanically: Outfit for display,
  Plus Jakarta Sans for body, Press Start 2P for eyebrows only, tabular numerals for every
  counter. A 20-line CSS lint (grep for `Georgia` / `serif` in the skin sections) keeps V1
  from regressing.
- **P5 — Texture pass with measurement.** Re-run the grain at the atmosphere-pass recipe
  (4× zoom crop, 2–3/255 mean diff vs. effect-off baseline) for: scene background, card
  surfaces (should be near-zero), landing art. "Visible at 4×, not at 1×" is the target
  the repo has already established.
- **P6 — Contrast + focus pass.** 4.5:1 for body text on every glass state (light/dark/
  seasonal), visible focus rings on all interactive elements, and the two known native
  cases from the sweep closed when the tokens change.

## C. Guardrails

1. `design/DESIGN.md` is the contract: no Georgia, no opaque parchment slabs, no 0px
   boxy borders on new surfaces, no Press Start 2P in body copy.
2. Ellie WebP bytes stay identical between `server/public/art/` and the Android drawable
   dir (the QA script enforces it) — any new art goes through both.
3. `prefers-reduced-motion` must keep killing every new animation.
4. The concealed easter egg trigger stays out of onboarding and user-facing labels
   (project anti-pattern).
5. Personal-voice copy ("Tay", Ellie's lines) is intentional — improvements rework
   layout and legibility, not voice.

## Research sources

Same set as the gameplay audit (see `AUDIT_GAMEPLAY_2026-12-27.md`), plus:
- *Validation and Prioritization of Design Options for Accessible Player Experiences*
  (Interacting with Computers 2021, doi 10.1093/iwc/iwac017); *Why Should Red and Green
  Never Be Seen?* (ACM 10.1145/3611026); *The evolution of video game accessibility on
  Xbox* (Universal Access in the IS 2025, doi 10.1007/s10209-025-01208-4).
- *Juicy Text: Onomatopoeia and Semantic Text Effects* (arXiv 2512.13695) for the
  celebration-language design of win beats.
- *Quantifying Hit Feedback Preferences in 2D Action Games* (ACM
  10.1145/3772363.3798911) for temporal parameters (feedback should land within a few
  frames of the event, not after).
