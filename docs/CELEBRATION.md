# Arcade celebration layer (DIP-363)

Shared win-presentation spec for the three arcade clients. The server
receipt stays authoritative: every number on screen comes from
`/api/casino/spin` (or its bonus/visit siblings); clients only decide how
to *show* it. Reference issues: DIP-364 (web), DIP-365 (Android),
DIP-366 (iOS). Brand contract: `design/DESIGN.md`, `design/tokens.css`.

## Win tiers

Classified client-side from the receipt — `payout`, `jackpotPaid`,
`wins[].count`, `ticketsWon`, `levelUp`, and the coin-mode `totalBet`:

| Tier | Trigger | Budget |
|---|---|---|
| T0 | loss (no payout and no tickets) | banner + sound cue only |
| T1 | `payout>0` below T2, or `ticketsWon>0` (including scatter-only ticket awards) | cell pop, coin burst, win banner, tier stinger |
| T2 | any `wins[].count>=4`, or `payout >= 25 × totalBet` (a ticket receipt uses its effective 20-line bet) | T1 + cabinet glow pulse, beat modal with payout pops |
| T3 | `jackpotPaid>0`, or any `wins[].count>=5` | T3 takeover (below); level-ups and chest/scholar beats keep their own modal and never downgrade a T3 |

Precedence when several apply on one receipt: **jackpot → level-up →
chest/scholar → spin tier**. A level-up on a winning spin still shows the
win tier's board treatment but the modal announces the level.

## Effects (all tiers)

- **Win meter count-up.** The payout counts 0 → exact server `payout`
  (+`jackpotPaid`) into the result banner / wallet-adjacent counter over
  ~600–900 ms. The displayed number is always the server's; the animation
  is presentation only.
- **Coin trajectory.** Coins arc from the machine/board toward the wallet
  stat, replacing the radial `coinBurst` for T1+; T2+ adds a second wave.
  Count scales with tier (T1 ~10, T2 ~24, T3 ~48 particles).
- **Cabinet light show.** Bezel/board glow pulses with tier colour
  (T1 gold, T2 cyan-gold, T3 full-spectrum). Marquee/stage reacts for
  ~1.3 s. CSS/Compose animations only — no canvas libraries.
- **Ambient life.** Idle reel shimmer, neon bezel pulse and sparse
  floating particles run only while the arcade surface is visible and the
  document/app is foregrounded; `document.hidden` / lifecycle STOP ends
  them, resume restarts. Fully disabled under reduced motion.
- **Audio map.** Synthesized WebAudio/`SoundPool` cues only, self-hosted,
  no assets: `anticipate`, `lever`, `stop`, `stop_alt`, `payout` (T1),
  `hit` (T2), `jackpot` (T3 swell). Implemented on web (`arcadeCue`),
  Android (`ArcadeSynth`) and iOS (`ArcadeSynth` + `ArcadeAudio`, an
  `AVAudioEngine` player whose `.ambient` session respects the silent
  switch), each toggleable via its sound setting; iOS also skips cues under
  Reduce Motion. Haptics ride the existing feedback paths.

## Honest anticipation

The last reel decelerates when the settled board *could still complete a
payline*: computed from the already-received server `reels` — if reels
0–3 of any payline agree on one symbol (wilds count; a scatter symbol
never counts as the agreeing base) the reveal of reel 4 slows ~40% and
plays `anticipate`. Two explicit exceptions always slow the last reel
even when no payline agrees: jackpot receipts (`jackpotPaid>0`) and
receipts with three or more scatters — their drama lives on the last reel
too. The outcome is fixed server-side; this dramatizes a real reveal. No
synthetic near-miss teases, no fake "so close" boards — project invariant.

## T3 takeover

Full-stage overlay: dimmed cabinet, Ellie close-up, count-up of
`jackpotPaid + payout`, haptic pattern, `jackpot` swell. One dismiss
returns to the cabinet with the result banner intact. Web uses the
celebration modal + scene wash; Android a Compose `Dialog`/overlay;
iOS a `.fullScreenCover`-style overlay.

## Reduced motion

Every effect has a static fallback that keeps the result legible:
`prefers-reduced-motion` / Reduce Motion / animator-scale=0 → instant
settled board, static result banner with the final numbers, no travel,
flash, shake, count-up, particles or ambient loops. The beat modal
settles to its end state (numbers visible, no animation), matching the
existing `celebrateBeat` contract.

## Accessibility

- No flashing above 3 Hz anywhere (glow pulses ≤ 1.2 Hz).
- `aria-live` result text and the beat modal's `aria-label` remain the
  authoritative announcement; decorative layers are `aria-hidden`.
- Haptics and sound stay independently toggleable; nothing requires
  either to understand the result.
- All interactive elements keep ≥44 pt/dp targets; the takeover is
  dismissible by tap and keyboard.

## Performance budgets

- **Web**: hand-rolled CSS/JS, no dependencies, no canvas lib; ambient
  loops are CSS animations on ≤3 elements; particle counts capped per
  tier. Must hold 60 fps on a mid-range phone.
- **Android**: Compose `animate*AsState`/`Animatable`/`Canvas`; 60 fps on
  mid-range; respects `ANIMATOR_DURATION_SCALE=0` and the calm setting.
- **iOS**: `TimelineView`/`withAnimation`/`Canvas`; calm fallback for
  Reduce Motion; `@MainActor` discipline preserved.

## Art

- **Ellie jackpot pose** (`ellie-jackpot.webp`): the T3 takeover close-up.
  Ships **byte-identical** between `server/public/art/` and
  `android/.../drawable-nodpi/` (the QA script enforces it); iOS carries the
  `EllieJackpot` asset catalog entry (1x/2x/3x from the same master). The
  web T3 modal maps `data-ellie-state="jackpot"` to it, Android's
  `T3TakeoverDialog` renders the `jackpot` pose, and iOS `ArcadeT3View`
  reads `EllieJackpot`; the generic `celebrate` pose stays for T2 and level
  beats. New Year mode maps the `jackpot` state to the seasonal
  `ellie-newyear-celebrate.webp` pose on web and Android so the seasonal
  Ellie treatment stays intact.

## Files

- Spec: this document.
- Web: `server/public/arcade.js`, `server/public/style.css`,
  `server/tests/arcade.browser.mjs`.
- Android: `ArcadeScreen.kt`, `QuestViewModel.kt`,
  `CharacterProgression.kt` (+ assets).
- iOS: `ArcadeCelebration.swift` (`CelebrationArc`, `ArcadeT3View`),
  `SlotsView.swift` (`ArcadeView`), `Models/ArcadeModels.swift`,
  `Models/ArcadeSynth.swift`, `Services/ArcadeAudio.swift`, `Views/Theme.swift`,
  `DiplomaQuestUITests/ArcadeJourneyUITests.swift`.
