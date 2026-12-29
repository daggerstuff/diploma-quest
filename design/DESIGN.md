# Diploma Quest — Design System

> Lockscreen-first nocturnal glass RPG. One player ("Tay"), one Game Master, no
> third-party design language. Inspired by `lock.pixelthis.app`, pairing OLED
> twilight depth, frosted glass, and modern sans typography with Ellie and
> 16-bit pixel crests.

This file is the brand contract for any design or prototype work on this
repository. It is derived from `lock.pixelthis.app` and the shipped clients:
the web client ([style.css](../server/public/style.css)),
the `/lock/` countdown PWA ([lock/style.css](../server/public/lock/style.css)),
the primary Android client ([Theme.kt](../android/app/src/main/java/com/diplomaquest/nativeapp/ui/theme/Theme.kt)),
the iOS client ([Theme.swift](../ios/DiplomaQuest/Views/Theme.swift)),
and the product truths in [PRODUCT.md](../PRODUCT.md).
When a token here disagrees with the shipped code, reconcile both toward the
Lockscreen motif.

## 1. Visual theme and atmosphere

**The Lockscreen motif is the primary visual language across the entire platform.**
Every surface lives inside one quiet OLED night (`#080612`): a violet crown glow
above, cool teal and warm violet room lights at the edges, a softly masked
silhouette horizon, and subtle film grain. Over that dark room float translucent
frosted-glass cards (`20–24px` corners, `1px` light or gold hairlines, soft
inset top sheen, deep ambient drop shadows), pill-shaped badges and actions,
glowing mint-to-gold progress tracks, and luminous tabular countdowns.

The pixel-RPG heritage stays visible **inside** that nocturnal glass room as
character and craft — never as boxy opaque parchment slabs:

- **Ellie** (pixel elephant with gold bow) is the mascot, greeter, and narrator,
  paired with frosted-glass speech bubbles.
- **Hand-drawn inline SVG pixel crests** (`icons.js`) and bundled pixel art
  mark worlds, coins, streaks, and rewards (never raw Unicode emoji in UI chrome).
- **Press Start 2P** is reserved exclusively for crisp micro-eyebrows, status
  tags (`LIVE`, `T-MINUS`, `DIPLOMA QUEST`), and compact pixel badges.
- **Outfit** and **Plus Jakarta Sans** carry all display headings, countdown
  numbers, buttons, and body copy.

The mood is a calm, focused phone lock screen at midnight: low cognitive load,
one obvious primary action per screen, generous breathing room around the hero
countdown, and a reward loop (XP, coins, streak, credits) that reads at a glance
without shouting.

## 2. Color palette and roles

### Room, OLED canvas, and glass surfaces

| Token | Hex / Value | Role |
|---|---|---|
| `--lock-bg` / `--bg` | `#080612` | Deepest OLED room ground |
| `--lock-bg-2` / `--ink-0` | `#0b0918` / `#080614` | Secondary night ground |
| `--lock-room-crown` | `rgba(59, 35, 99, 0.85)` | Top-center violet crown glow |
| `--lock-room-violet` | `rgba(42, 26, 77, 0.65)` | Left ambient room light |
| `--lock-room-blue` | `rgba(24, 48, 80, 0.55)` | Lower-right cool horizon light |
| `--lock-surface` / `--surface` | `rgba(35, 30, 62, 0.55)` | Primary frosted-glass card fill |
| `--lock-surface-gradient` | `linear-gradient(180deg, rgba(42,35,74,.62), rgba(16,13,34,.84))` | Card gradient glass fill |
| `--lock-surface-2` | `rgba(16, 13, 34, 0.82)` | Deeper glass / modal / sheet base |
| `--lock-inner` | `rgba(255, 255, 255, 0.045)` | Nested rows, stats, modules inside cards |
| `--lock-well` | `rgba(0, 0, 0, 0.42)` | Inputs, progress tracks, countdown wells |
| `--lock-line` | `rgba(255, 255, 255, 0.14)` | Standard 1px glass hairline |
| `--lock-line-gold` | `rgba(255, 212, 108, 0.30)` | Featured / active card gold hairline |
| `--lock-sheen` | `inset 0 1px 0 rgba(255, 255, 255, 0.12)` | Top glass specular rim |

### Text on glass

| Token | Hex | Role |
|---|---|---|
| `--lock-fg` / `--fg` | `#ffffff` | Primary headings, numbers, active labels |
| `--lock-fg-dim` / `--fg-2` | `#f3efff` | Body copy on glass surfaces |
| `--lock-muted` / `--muted` | `#a69ebd` | Secondary captions, timestamps, footer |
| `--cream` / `--cream-title` | `#fff3d8` / `#fff0ce` | Warm parchment accent on hero titles and pixel art labels |

### Signals and accents

| Token | Hex | Role |
|---|---|---|
| `--gold` | `#ffd46c` | Primary CTAs, earned coins/XP, milestone peak, active focus ring |
| `--gold-deep` / `--gold-gradient-end` | `#a66b28` / `#f59e0b` | Pixel frame trim (`--gold-deep`: `#a66b28`) and primary gradient tail (`--gold-gradient-end`: `#f59e0b`) |
| `--mint` / `--grass` | `#65d7af` / `#65d9b1` | Live status dot, completion, streaks, progress start |
| `--sky` | `#5fe0db` | Informational eyebrows, links, active-gate pill (`rgba(95,224,219,.08)`) |
| `--rose` / `--error-rose` | `#ff9cc2` / `#ff9999` | Errors, rejected evidence, danger actions |
| `--plum` | `#cf6aa6` | Mystery vault, celebration highlights |
| `--bright-purple` | `#a984d8` | Ambient violet accent, Compose `primary` highlight |

### Arcade and illustrated scene accents

| Token | Hex | Role |
|---|---|---|
| `--arcade-ink` | `#17122c` | Arcade stage & cabinet ground |
| `--arcade-plum` | `#8363ab` | Moonlit valley shadow |
| `--arcade-soil` | `#59404b` | Dig spots / trap mouths |
| `--arcade-warning` | `#ffb199` | Raid / trap warning ribbon |

Colour rules: gold is the signal for primary actions and earned value; mint
means live, done, or in streak; sky means informational eyebrows, links, and
active gates; rose means an error or warning; plum means mystery or celebration.
Never introduce an unmapped hue for a new feature — reuse these signals.
Decorative art never carries essential text or the sole copy of a value.

## 3. Typography

| Role | Family | Size | Notes |
|---|---|---|---|
| Display / card titles | Outfit | 18–34px (600–800) | Tight negative tracking (`-0.3px` to `-1.6px`), crisp `#ffffff` on glass |
| Lockscreen clock & days | Outfit | 34–96px (300–800) | `font-variant-numeric: tabular-nums`; clock uses lighter weight, day count bold gold |
| Body / UI / buttons | Plus Jakarta Sans | 13–17px (400–700) | Line-height 1.5–1.65; used for all readable copy and controls |
| Eyebrows / micro-labels | Press Start 2P | 7–9px | Uppercase, `1–2px` letter-spacing, `--sky` or `--gold`. Never for paragraphs or long buttons |
| Tabular numbers | Outfit / Plus Jakarta Sans | 13–78px | Always tabular/monospaced digits so ticking counters never jitter |

All fonts are self-hosted WOFF2 (`outfit-latin`, `plus-jakarta-sans-latin`,
`press-start-2p-latin`) on web and bundled in Android `res/font/` and iOS
`Resources/`; `pixelify-sans-latin` is bundled on web and Android only. Never load fonts from a third-party CDN in
`diploma-quest`, and never place characters outside the font's `unicode-range`
into `Press Start 2P` strings where they could render as missing-glyph boxes.

## 4. Spacing, radii, glass, and elevation

- **Grid**: Base unit `--u: 4px`. Ordinary gaps `4 / 8 / 12 / 16 / 20 / 24 / 32px`.
- **Radii (Lockscreen scale)**:
  - Hero / Lockscreen Live Activity cards: `24px` (`--lock-radius-hero`)
  - Standard glass cards, modals, dialogs: `20px` (`--lock-radius-card`)
  - Nested glass rows, stat wells, speech bubbles: `14–18px`
  - Inputs, nav items, secondary controls: `12px` (`--lock-radius-control`)
  - Primary CTAs, status badges, gate chips, progress tracks, auth toggles: `999px` (`--lock-radius-pill`)
- **Surfaces & Borders**:
  - Frosted glass (`backdrop-filter: blur(20px) saturate(1.3)`) over the dark room,
    bordered by `1px solid var(--lock-line)` (`rgba(255,255,255,.14)`) or
    `1px solid var(--lock-line-gold)` (`rgba(255,212,108,.30)`) for featured cards.
  - Top inner sheen `inset 0 1px 0 rgba(255,255,255,.12)` plus soft ambient
    drop shadow (`0 24px 60px -30px #000000e6`).
  - Exception: the three dashboard RPG summary panels (`.dq-rpg-panel`) keep an
    8px slim nine-slice `/art/rpg-frame.svg` rim (without `fill`) around a
    frosted-glass interior as the signature pixel-RPG bridge; the phone bottom
    navigation bar keeps a `4px` gold/bronze top border (`#c18a50`) for thumb
    anchoring.
- **Glows**: Reserved for primary gold CTAs (`0 4px 16px rgba(255,212,108,.35)`),
  mint progress/live indicators (`0 0 10px var(--mint)`), and gold countdown
  numerals (`0 10px 30px rgba(255,212,108,.22)`). Never glow passive cards.
- **Focus**: Visible `2px` gold or sky outline (`outline-offset: 2–3px`) or `4px`
  soft gold focus ring on inputs. Never removed, never replaced by color alone.
- **Touch targets**: Minimum `48dp` on native, `44px` on web; arcade spin dock
  at least `56dp`.

## 5. Layout and surfaces

- **Lockscreen Hero Card** (`lock.pixelthis.app`, `/lock/`, Dashboard `.dq-lock-card`,
  Android `LockCountdownCard`, iOS `LockCountdownCard`, native widgets):
  1. Top row: translucent goal pill (`GRADUATION DAY`) on left, live indicator dot
     (`LIVE` mint / `CACHED` gold) on right.
  2. Center: bold tabular Outfit days count (`147` gold) paired with `HH:MM:SS`
     clock and target date caption.
  3. Progress track: pill track with `#65d7af -> #ffd46c` gradient fill and
     single-line credit readout (`18 / 24 Credits Earned · 75%`).
  4. Bottom chip: translucent sky gate pill (`Next rank` / `Next Gate`).
- **Web shell**: Fixed `264px` frosted-glass sidebar rail on desktop (`>=701px`),
  switching to a translucent glass bottom tab bar (`4` primary destinations +
  `More` sheet) on phones and short landscape screens; floating glass top HUD bar
  with avatar, level pill, coin pills, notification bell, and settings gear.
- **Native shells**:
  - Android: single activity with `Modifier.lockAmbientRoom()` canvas, `QuestCard`
    glass panels, `DisplayFontFamily` (Outfit) headers, bottom bar `<720dp` and
    `NavigationRail` `>=720dp`.
  - iOS: `.questCanvas()` (`AmbientRoom()` with radial glows, skyline, grain),
    `QuestPanel` glass containers, `QuestProgress` mint-to-gold bar, `ActionButton`
    gold-gradient capsules.
- **Core surfaces**: Landing & Install (`/`, `/ios`), Auth & Onboarding (avatar
  picker + Ellie walkthrough), Command Center (Lock countdown card + 3 glass/rim
  panels), Quest Board (focus sprints, daily quest, weekly vault, coursework),
  Chapter Map (7 worlds), Ellie's Arcade (moonlit valley diorama + glass HUD),
  Reward Vault, Records & Evidence Lab, Game Master control room, Legal docs
  (`/privacy`, `/terms`).

## 6. Components and required states

- **Primary button**: Gold linear gradient (`135deg, #ffd46c -> #f59e0b`), `#120e28`
  dark ink text, `1px solid #ffd46c`, pill or `12px` control radius, soft gold
  glow; hover brightens + `-1px` lift, active `+1px` press, disabled drops to
  translucent muted glass (`rgba(255,255,255,.06)`).
- **Secondary / quiet button**: `rgba(255,255,255,.07)` frosted glass, `1px`
  `--lock-line`, `#ffffff` text, top sheen; hover raises to `.13` opacity.
- **Pill / Status chip**: `999px` radius, `1px` hairline, semantic tint
  (`.good` mint, `.warn` gold, `.bad` rose).
- **Frosted Card (`panel` / `QuestCard` / `QuestPanel`)**: `20px` radius,
  vertical glass gradient, `1px` light hairline (gold hairline for hero/featured),
  inset sheen, ambient shadow.
- **Dialog / Modal / Onboarding**: `22px` radius, deeper frosted glass (`0.90–0.96`
  alpha), `1px` gold hairline, `blur(8px)` backdrop scrim, Escape + explicit close.
- **Progress bar**: Pill track (`rgba(0,0,0,.45)`), `1px` light border,
  `mint -> gold` gradient fill with subtle mint glow for milestone/goal tracks.
- **Wallet & Stats**: Server-owned values only, tabular numerals, never optimistic.
- **Toasts & Quest Notes**: Glass toast/drawer with semantic tone stripe (`sky`,
  `mint`, `gold`, `plum`), never the sole record of an award.
- **Loading / error / empty**: Glass-styled state with Ellie + one honest
  sentence + one primary action.

## 7. Ellie

Ellie is a pixel elephant with a gold bow: the logo, welcome greeter, walkthrough
narrator, lockscreen companion, and empty-state voice. She has six canonical
poses (`welcome`, `guide`, `thinking`, `celebrate`, `encourage`, `master`) stored
byte-for-byte identically in `server/public/art/` and Android `drawable-nodpi/`.
Never redraw Ellie as vector, never crop her bow out of the launcher icon, and
never place her behind essential text. On lockscreen and hero surfaces she sits
beside a translucent frosted-glass speech bubble (`rgba(35,30,62,.68)`, `16–18px`
radius, `1px` white hairline).

## 8. Motion and feedback

Motion is calm, crisp, and interruptible. Hover lifts are subtle (`1–2px`),
focus rings snap cleanly, and reels keep their `1600ms` minimum roll with
`260ms` stagger. `prefers-reduced-motion: reduce` and Android calm mode show
the same final states without travel, shake, or particle loops. No autoplay
audio or looping reward alerts.

## 9. Voice and copy

Warm, personal, honest, written for one specific learner. Say "you" and "Tay",
name the reward, and never inflate it. Rewards are bookkeeping: 4 coins = $1,
funded weekly; no payments are processed. Academic credit requires the Game
Master's manual evidence review; the app never claims USCI affiliation and every
surface that could imply it carries "Not affiliated with USCI". Keep the personal
voice in empty states and errors; never genericize into "User" or "learner".
The birthday event and concealed easter egg carry names that never move into
onboarding or user-facing labels.

## 10. Seasonal modes — New Year Mode

New Year Mode is a server-owned seasonal skin, not a client-side theme toggle.
`server/newyear.mjs` evaluates the season in `America/New_York` from December 26
through January 7; January dates belong to the December season year. The season is
an `eve` countdown before January 1 and a `celebration` after it, targeting New York
midnight on January 1. Bootstrap, `/api/newyear` and `/api/countdown` carry the
active status, phase, countdown target, greeting, tagline, hints and days left. The
device clock never decides whether the season is on.

**Ellie's New Year's Promise** is the seasonal feature. The player makes one promise
per New York day: a deterministic self-improvement prompt plus XP and arcade-coin
reward (New Year's Day is the larger fixed gift). The reward is stored before it is
shown, the weekly arcade allowance is respected, and study coins are never minted.
Opening 12 promises in a season unlocks the permanent **New Year's Resolve** title
and **Midnight Fireworks** frame. The Game Master sees the active season but never
gets a player promise.

**Visual contract.** The New Year layer keeps the same OLED room, glass cards, gold
signal and pixel craft, adding a subtle generated confetti/starlight pattern tile on
the room, scene art and cards; midnight-indigo, gold, sky and plum accents on the
hero scene and seasonal card; and six New Year Ellie poses derived from the canonical
art that preserve each pose and her gold bow while adding a star headband and
confetti. Web and Android share the six New Year WebPs and `newyear-pattern.webp`
byte-for-byte; iOS carries the welcome pose and pattern in its asset catalog. Copy
stays warm and personal ("New Year's Eve, Tay!", "One small promise for the year
ahead.") without changing the USCI disclaimer or any reward truth. Pattern drift is
disabled under `prefers-reduced-motion: reduce`.

## 11. Hard rules

**Do:**
- Anchor every screen in the `#080612` OLED room with violet/teal/gold ambient light.
- Use frosted-glass surfaces (`20px` cards, `12px` controls, `999px` pills) with
  `1px` light or gold hairlines and top sheen.
- Use **Outfit** for titles and countdown numbers, **Plus Jakarta Sans** for UI
  copy and buttons, and **Press Start 2P** only for tiny uppercase labels/eyebrows.
- Pair Ellie, inline pixel SVG crests (`icons.js`), and the mint-to-gold progress
  bar across every platform.
- Keep server-owned values, visible focus outlines, and designed empty/loading/error states.

**Do not:**
- Reintroduce flat opaque parchment cards, `Georgia` serif headings, `0px` boxy
  borders on new surfaces, or `Pixelify Sans` / `Press Start 2P` on body paragraphs.
- Put raw Unicode emoji in web chrome (use `icons.js` inline SVGs so Linux/headless
  clients never render missing-glyph boxes).
- Load Google Fonts or third-party assets from a CDN inside `diploma-quest`.
- Compute optimistic balances, introduce unmapped hues, or alter the USCI disclaimer.

## 12. Reference map

| Concern | Source of truth |
|---|---|
| Reference motif (`lock.pixelthis.app`) | [quest-to-the-cap/index.html](../quest-to-the-cap/index.html) |
| Web tokens, Lockscreen theme, components | [server/public/style.css](../server/public/style.css) |
| Standalone `/lock/` PWA | [server/public/lock/style.css](../server/public/lock/style.css) |
| Web pixel SVG icons & crests | [server/public/icons.js](../server/public/icons.js) |
| Android tokens, `lockAmbientRoom()`, shared UI | [Theme.kt](../android/app/src/main/java/com/diplomaquest/nativeapp/ui/theme/Theme.kt) |
| Arcade diorama spec | [android/DESIGN.md](../android/DESIGN.md) |
| iOS `AmbientRoom`, `QuestTheme`, `LockCountdownCard` | [Theme.swift](../ios/DiplomaQuest/Views/Theme.swift) |
| Product truths & copy rules | [PRODUCT.md](../PRODUCT.md) |
| Compiled token bindings | [design/tokens.css](tokens.css) |
| New Year policy & promise reward | [server/newyear.mjs](../server/newyear.mjs) |
| New Year web skin & card | [server/public/newyear.js](../server/public/newyear.js), [server/public/style.css](../server/public/style.css) |
| New Year Android theme | [Theme.kt](../android/app/src/main/java/com/diplomaquest/nativeapp/ui/theme/Theme.kt), [PlayerScreens.kt](../android/app/src/main/java/com/diplomaquest/nativeapp/PlayerScreens.kt) |
| New Year iOS card & pattern room | [NewYearView.swift](../ios/DiplomaQuest/Views/NewYearView.swift), [Theme.swift](../ios/DiplomaQuest/Views/Theme.swift) |
