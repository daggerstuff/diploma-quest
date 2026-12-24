# Ellie's birthday arcade

> Retired 2026-12-24: the rival camp, raid digs and bank-or-risk mechanics described here
> were replaced by the unified 5x3 machine (see ../docs/ARCADE.md). Kept for the art
> direction history; the layout and flows below no longer match the app.

## 1. Purpose and direction

Tay opens Quests for a short, playful break. The arcade should feel like stepping
into a moonlit pixel valley with Ellie: a scene, a physical fortune machine and
a satisfying consequence for every turn. Spin is the primary action. The camp,
the current result and the server-owned wallet are the information priorities.

Chosen direction: an illustrated diorama with a compact mechanical cabinet.
The original camp has four visible states: intact, damaged, critical and rubble.
The signature moment is the hammer strike, collapse and arrival of the next camp.
Original generated artwork supplies texture and depth; Compose supplies motion,
particles, reels, accessible controls and authoritative result captions.

## 2. Colour and material

The arcade sits inside the app's Lockscreen room (`#080612` / `#17122C` ink,
glass surfaces `QuestColors.Glass` / `QuestColors.GlassDeep`, gold `#FFD46C`,
mint `#65D7AF`, sky `#5FE0DB`, warning `#FFB199`, plum `#8363AB`). The outer
cabinet and HUD follow the shared Lockscreen tokens (`QuestColors` in
`ui/theme/Theme.kt`, `1dp` `GlassLine` / `GlassLineGold` hairlines, rounded
containers), while the moonlit valley diorama (`arcade_valley.png`,
`arcade_camp_atlas.png`, `arcade_chest_atlas.png`) and slot reels preserve their
tactile pixel-art sprites. Decorative artwork never carries essential text.
Shared colors, including the arcade variants, are declared in `QuestColors` in
`ui/theme/Theme.kt`; the scene palette references those tokens.

## 3. Type and space

Display 24 sp bold (`DisplayFontFamily` / Outfit); title 20 sp bold; body 16 sp
(`BodyFontFamily` / Plus Jakarta Sans); micro-labels 8–10 sp (`PixelFontFamily` /
Press Start 2P). Data uses tabular numerals. Base spacing 4 dp, ordinary groups
8/12/16 dp. Controls have at least 48 dp touch targets; the spin dock at least
56 dp. Font scaling is respected, with one scrollable body when content cannot fit.

## 4. Layout

Layout: arcade — keep game controls reachable while scenery and results fit
different windows -> scroll-body-shell
(https://raw.githubusercontent.com/changeroa/StyleGallery/main/patterns/viewport-shell/scroll-body-shell.md);
scroll owner: the game body's vertical ScrollState; anti-patterns: competing
scroll regions, fixed-height text, overlays covering back/spin, decorative
controls embedded in art, and a tall title pushing the game below the fold.

Fixed top navigation and compact wallet HUD; illustrated camp/raid stage first;
reel cabinet below; one Ellie result ribbon; fixed spin dock. Settings and help
are explicit overlays. At large fonts and small heights the body scrolls; every
input and caption remains reachable. The surrounding chrome stays still.
Large text and short windows move the allowance explanation into the scrolling
body. Phones keep a full-width spin control; wide short windows put the refill
counter beside it. A turn brings the reels into view, then focuses the camp for
impact. Repeated digs preserve the player's scroll position.

## 5. Primitives and required states

- Valley stage: idle, wind-up, strike, damaged, critical, collapse, next camp,
  excavation and completed raid. Four sprite cells share one baseline.
- Reel cabinet: idle, rolling, staggered stops, jackpot and awaiting response.
- Ellie ribbon: encouragement, coins/energy/shield, counter-raid, victory and
  actual dig payout; polite accessibility announcements at settled events.
- Dig targets: ready, pending, revealing, dug and completed. At least 64 dp.
- Spin dock: ready, requesting/revealing, active raid, no spins and sync needed.
- Settings: independent sound, haptics and calm-motion switches, persisted locally;
  explicit previews; a safe close action; system settings remain authoritative.

Required existing content includes spins/refill, coins, shields, trophies, camp
name/world/strength/bonus, result label, actual awards, counter message, raid
progress, weekly allowance, sync errors, help and return navigation. Tests keep
the existing reel/dig descriptions and birthday flows.

## 6. Motion and feedback

Keep the existing minimum 1600 ms roll and 260 ms reel stagger. Use bounded
impact, debris, shock ring and firework effects. Ambient fireflies drift subtly
only while the stage is visible and the activity is resumed. Calm mode and the
system disabled-animator setting show the same final states without travel,
shake or particle loops. Ellie also honours the arcade motion preference.

Mechanism references: https://beui.dev/r/number-ticker/raw for rolling/staggered
settling, and https://www.reactbits.dev/animations/click-spark for bounded radial
particles. Mechanisms are implemented natively; no React code or engine is copied.

Sound cues are short, local and event-driven. Separate sound/haptic controls
respect silent/system feedback settings. No autoplay music, repeating reward
notifications or background playback. Release resources on disposal; stop on
background. Never replay a previous receipt on reopening.
Platform guidance: https://developer.android.com/develop/ui/views/haptics/haptic-feedback
and https://developer.android.com/reference/android/media/SoundPool.

## 7. State and trust

All spins, prizes, camp health, trophies and wallet values come from the server.
Capture the old camp before requesting a spin; animate its destruction before
showing the server's replacement. Attack and raid effects can coexist. Hold the
final raid board through its reveal even when the response has already cleared
the raid. Show awarded `loot`, never raw buried treasure, as earned coins.
Successful receipts survive bootstrap failure; require sync for an uncertain
wallet, without automatically retrying a mutation.

## 8. Assets and verification

`arcade_valley.png`, `arcade_camp_atlas.png` and `arcade_chest_atlas.png` are original generated assets.
The atlas uses a 2x2 layout: intact, damaged, critical, rubble. Existing canonical
Ellie assets remain unchanged. Before evidence is the existing 0.3.8 QA captures
of the unchanged fortune-machine/camp regions in `/tmp/dq-arcade-*final.png`.
After evidence: actual emulator stills and motion capture at normal/200% text,
narrow phone and landscape/tablet sizes, with sound/haptic lifecycle checks.
Native compilation, lint, JVM tests, HTTPS journeys and the full exact-commit
VPS emulator suite gate the signed APK. Native Compose uses native surface QA;
browser Lighthouse and DOM lint do not measure this screen.

## 9. Gap ledger

| Gap | Fix | Proof |
|---|---|---|
| Flat block camp and repetitive cards | Illustrated valley, four-state camp, integrated cabinet/ribbon | Before/after captures |
| Destruction strikes the next camp | Stage captured old identity through rubble | Scripted destruction journey |
| Final dig vanishes | Hold and reveal final board from receipt | Third-dig journey and capture |
| Weak impact and no feedback | Wind-up, hit/collapse, debris, sound and haptics | Motion capture, cue tests |
| Calm mode misses mascot movement | Propagate motion preference to Ellie | Reduced-motion journey |
| Bootstrap failure can leave stale casino | Apply receipt snapshot, sync error without retry | HTTPS failure journey |
| Idle loops continue while hidden | Lifecycle and visibility gates | Background/exit/re-entry checks |

The existing app intentionally uses one dark game palette; adding a separate
light game theme is outside this upgrade. Actual vibration feel still requires
physical hardware; automated checks verify dispatch and suppression contracts.
