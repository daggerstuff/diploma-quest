# Improvement Plan — 2026-12-27 (for adversarial review)

Distilled from `AUDIT_GAMEPLAY_2026-12-27.md` and `AUDIT_VISUAL_2026-12-27.md`.
Product context: single-player study companion for one 1:1 household (one learner + one
Game Master). Real coursework is the currency; the server is authoritative for all
economy; web + Android + iOS share art and layout. Not affiliated with USCI; evidence is
manually reviewed, never school-authenticated.

## Tier 0 — Fixes (low risk, high clarity)

1. **Battle/quiz results review.** Server `battleAnswer` already returns per-question
   `results` (correct + explanation) and quiz payloads carry the right answer, but the web
   client only pops a score toast. Add a results view (question, chosen vs correct,
   explanation) after review battles and quizzes. Client-only change.
2. **Unavailable ≠ broken.** Hide the Daily Battle card until `available`; add a one-line
   reason to the disabled coin-spin button ("Coin spins need arcade coins — win them on
   the reels").
3. **Role-aware scene CTA.** The Command Center scene shows "Start Christmas Study
   Session" to the master too (`app.js:336`, no role check). Master should get a
   master-action CTA (open review queue / fund week).
4. **Typography contract fix.** The active `dq-adventure` skin uses Georgia serif in 28
   `style.css` rules (brand title, scene h1, player/level chips, parchment panel
   headings) while `design/DESIGN.md` mandates Outfit display headings and forbids Georgia
   and opaque parchment slabs. Swap to the display stack; re-audit the `.dq-page-content`
   parchment panels.
5. **Toast/queue overflow.** Quest Notes toasts persist and cover the lock card + scene
   CTA on desktop. Cap the stack, auto-dismiss with visible timer, or dock into the
   drawer with a badge.
6. **Scene CTA overlap (desktop).** The session CTA bar overlaps the scene's lower border
   and its arrow clips at the panel edge; fix at >700px.
7. **Seasonal over-branding.** Seven simultaneous Christmas labels on one screen; cap at
   two accents per screen (scene + cracker card), drop the duplicate topbar chip and
   "CHRISTMAS MODE" eyebrow.
8. **Grain too heavy.** The snow/noise overlay reads as dirt on text cards. Lower opacity
   on text-bearing surfaces, keep it on scene backgrounds; verify with the 4× zoom /
   2–3 per 255 diff recipe from the atmosphere pass.
9. **Arcade desktop layout.** Two columns at >1100px: cabinet left; right column =
   paytable, rules, allowance meter, World Boss. Boss card loses its red-error border for
   the ember accent. Mobile flow untouched.
10. **Contrast/focus pass.** 4.5:1 for body-sized text on all glass states; visible focus
    rings; mobile pixel-eyebrows up to 8px.

## Tier 1 — Gameplay depth (medium effort)

11. **First quest (time-to-first-win).** One-time 10-minute first sprint paying the
    classic-session rate plus a guaranteed small arcade boost (server flag set at
    onboarding, bonus in `payFocus`).
12. **Interactive first run.** Replace the 4 static intro slides with a guided first
    session: pick avatar → run first quest → record it → first free spin → see where
    coins land. Do, don't read.
13. **Next best action.** One computed "Next step" line atop the Quest Board (due reviews
    > unmet daily quest > unfunded session > explore a chapter) and one hero per screen.
14. **Victory beats (juice).** One reusable celebration (Ellie celebrate + particle
    wash + number pop) for session complete, 4-of-a-kind+, jackpot, world unseal, crest
    claim. `prefers-reduced-motion` off-switch. Web first, then the same three moments in
    the native clients.
15. **Boss as a raid scene.** Give the World Boss its own scene: named strikes, HP bar,
    strike animation, victory beat with the bounty. Economy already models HP/strikes/
    bounty server-side; mostly presentation in `arcade.js` + scene art.
16. **Streak safety net visibility.** Permanent "shields: N · repairs cost 30 coins"
    under the streak pill so the mitigation is known before it's needed.
17. **Focus preset economics.** Show what each preset pays (XP/coins/tickets) on the
    preset chips (data: `economy.mjs:14-16`).
18. **Named rewards.** Master-editable reward names (price points stay server-fixed at
    10/20/40/60/200). Persisted like other master config.
19. **Master cheer.** When the player finishes a session, the master gets a notification
    with one-tap prewritten Ellie-delivered cheer lines (no free text). Uses existing
    `notifyPlayer` plumbing.
20. **Focus sparkline.** Surface the existing `focusPlots` bootstrap data as a 14-day
    sparkline on the Quest Board.
21. **Always-on cozy room.** Four seasonal skins for the `.dq-scene` room (winter/spring/
    summer/fall) and run the focus session *in* the room with an ambient scene; optional
    25/5 pomodoro split. Content, not architecture.
22. **Arcade cosmetic sink.** A small cosmetic-only use of arcade coins (Ellie outfits /
    cabinet skins) extending the existing `gear` catalog — no effect on the study
    economy, no new spendable balance.

## Guardrails (all tiers)

- No near-miss exploitation, no autoplay, no variable-ratio lures (house position per
  `docs/ARCADE-REFERENCES.md` and the near-miss literature).
- Study coins never buy arcade value; arcade coins never buy study value.
- Server stays authoritative; no client may mint or move money; any new balance is
  weekly-capped (the `CASINO_WEEKLY_BONUS` pattern).
- Design contract holds: no Georgia, no opaque parchment slabs, no 0px boxy borders on
  new surfaces, Press Start 2P never in body copy, tabular numerals on counters.
- Ellie WebP bytes stay identical between web and Android (QA-enforced); every new
  animation dies under `prefers-reduced-motion`.
- The concealed easter egg trigger stays out of onboarding and user-facing labels.
- Personal voice (Tay, Ellie's lines) is intentional — rework layout and legibility, not
  voice.
- No new external dependencies; no new PII; minor-appropriate data handling.
