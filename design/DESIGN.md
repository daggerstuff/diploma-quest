# Diploma Quest — Design System

> Retro pixel RPG study companion. One player ("Tay"), one Game Master, no
> third-party design language. The app is a cartridge, not a dashboard.

This file is the brand contract for any design or prototype work on this
repository. It is derived from the shipped clients, not invented: the web
client (`server/public/style.css`), the primary Android client
(`.../ui/theme/Theme.kt`), the iOS test client (`DiplomaQuest/Views/Theme.swift`)
and the product truths in `PRODUCT.md`. When a token here disagrees with the
code, the code wins and this file is corrected.

## 1. Visual theme and atmosphere

A 16-bit RPG brought to a browser and a phone: twilight-navy ground, cream
dialog-box chrome, chunky beveled controls, hand-drawn pixel SVG crests. One
pixel grid: 4px. Nothing rounded. Nothing gradient. Nothing glass. No emoji
anywhere — every icon, crest, avatar and world tile is a hand-drawn inline SVG
(web) or bundled asset (native).

The mood is a late-night study desk that happens to be a game cartridge. The
screen should feel physical: hard edges, visible borders, pressed-in panels,
a wallet HUD that reads like a status bar, and Ellie the pixel elephant looking
back at the player. Density is low; one primary action per screen; the reward
loop (XP, coins, streak, world progress) is always visible but never shouty.

Screens map to places, not pages: the dashboard is the player's room, quests are
the notice board, the world map is the chapter atlas, rewards are the shop,
the arcade is the birthday tent, evidence is the lab, the Game Master screen is
the control room.

## 2. Color palette and roles

### Canvas and ink

| Token | Hex | Role |
|---|---|---|
| `--ink-0` | `#080614` | Deepest OLED ground, lockscreen alignment |
| `--ink` | `#11162c` | App background, page canvas |
| `--ink-2` | `#242044` | Panel base |
| `--ink-3` | `#35275b` | Hover / raised nav surface |
| `--ink-4` | `#0b1025` | Deepest well: dividers, shadows, boot screen |
| `--ink-5` | `#19172f` | Inset strip behind reels and HUD wells |
| `--panel` (native) | `#272043` | Card surface on Android/iOS |
| `--hero-panel` (native) | `#33224d` | Hero card / featured panel |

### Parchment and text

| Token | Hex | Role |
|---|---|---|
| `--cream` | `#fff3d8` | Primary text, dialog-box face |
| `--cream-dim` | `#e4d6bc` | Body text on panels, secondary copy |
| `--slate` | `#baafd0` | Muted metadata, captions, footer |
| `--cream-title` | `#fff0ce` | Titles on hero panels (native) |

### Signals

| Token | Hex | Role |
|---|---|---|
| `--gold` | `#ffd46c` | Primary accent: coins, XP, primary buttons, active nav bar |
| `--gold-deep` | `#a66b28` | Gold border, bevel shadow, coin outline |
| `--gold-border` (native) | `#d9a256` | Outlined gold control border |
| `--grass` / `--mint` | `#65d9b1` / `#65d7af` | Success, streaks, completed modules |
| `--grass-deep` | `#267a66` | Mint bevel / pressed state |
| `--sky` | `#5fe0db` | Links, informational eyebrow labels |
| `--sky-deep` | `#167f90` | Sky bevel |
| `--rose` / `--error-rose` | `#ff9cc2` / `#ff9999` | Error, rejected evidence, expired invite |
| `--plum` | `#cf6aa6` | Mystery vault, rare reward |
| `--peach` | `#ffd9aa` | Warm highlight on illustrated panels |
| `--bright-purple` (native) | `#a984d8` | Compose `primary`, focus ring on Android |

### Arcade and illustrated panels

| Token | Hex | Role |
|---|---|---|
| `--arcade-plum` | `#8363ab` | Arcade cabinet body, moonlit valley shadow |
| `--arcade-soil` | `#59404b` | Dug earth, trap mouths |
| `--arcade-ink` | `#17122c` | Arcade stage ink |
| `--arcade-warning` | `#ffb199` | Raid / trap warning ribbon |
| `--dq-night` | `#16152f` | Illustrated night sky |
| `--dq-violet` | `#45245e` | Dusk gradient stop (art only, never UI chrome) |
| `--dq-gold` | `#ffd577` | Illustrated lantern / treasure |
| `--dq-parchment` | `#fff0d0` | Map paper |
| `--dq-border` | `#ad783f` | Map frame, wooden trim |

Colour rules: gold is the only accent used for primary actions and earned
value; mint means done; rose means a problem; plum means mystery. Never
introduce a new hue for a new feature — reuse the eight signals above. Decorative
art may carry related lavender, timber and moss shades, but art never carries
essential text or the only copy of a value.

## 3. Typography

| Role | Family | Size | Notes |
|---|---|---|---|
| Display / titles | Press Start 2P | 7–22px | Pixel font, uppercase-feeling, wide tracking (1–2px). Never below 7px, never for paragraphs. |
| Body / UI | Pixelify Sans | 13–18px | Weights 400–700. Line-height 1.5–1.7. |
| Labels / eyebrow | Press Start 2P | 7–9px | Letter-spacing 1–2px, often `--sky` or `--grass`. |
| Numbers (XP, coins, timers) | Pixelify Sans tabular | 13–22px bold | Tabular or monospaced digits; a ticking number must not reflow its box. |

Both fonts are self-hosted WOFF2 (`press-start-2p-latin`, `pixelify-sans-latin`)
and bundled as resources on Android. No web fonts from a CDN, no Inter, no
system-ui as a display face. Font scaling is respected: text grows, boxes
reflow, nothing clips.

## 4. Spacing, borders and elevation

- Base unit `--u: 4px`. Ordinary gaps 4 / 8 / 12 / 16 / 24 / 32px.
- Borders are 2px (controls), 3px (cards and panels), 4px (hero panels and
  modals). Corners are 0–4px; anything rounder reads as a different product.
- Depth is a hard offset, never a blur: `box-shadow: inset 2px 2px 0 #0000004d`
  for pressed/active, `4px 4px 0 var(--ink-4)` for raised, with subtle 1px inner rim
  lighting (`inset 1px 1px 0 rgba(255, 255, 255, 0.08)`) on cartridge panels. No drop
  shadows with blur, no glows except the single gold focus ring.
- Focus is a visible 2px gold or bright-purple outline with a 2px offset. It is
  never removed, never replaced by colour alone.
- Touch targets are at least 48dp on native, 44px on web; the arcade spin dock
  is at least 56dp.

## 5. Layout and surfaces

Web: fixed 264px sidebar (brand crest, nav, footer status) plus a main column
`min(1240px, 100%)` with 30/38px padding. Nav items are full-width pixel-font
rows; the active item carries a 4px gold bar on the left edge and an inset
shadow. Page header: eyebrow, title, one primary action on the right.

Android: one activity, bottom bar under 720dp and a `NavigationRail` at or above
it; safe-area insets consumed; a single scrollable body when content cannot fit;
overlays (settings, help, birthday, easter egg) are explicit and dismissible.

Core surfaces: dashboard (level ring, streak, wallet, next quest), quests
(focus sprints 15/25/45, daily quest, weekly vault), world map (7 worlds built
from the USCI companion curriculum), reward shop (4 coins = $1, weekly
allowance), evidence lab (CSV/portal upload with pending review), arcade
(cabinet, valley stage, reels, digs, bank-or-risk), Game Master control room
(funding, invites, evidence queue, milestones, claims, ledger).

Cards are dialog boxes: parchment face on ink, 3px border, a small pixel-font
label in the top-left, and one obvious action. Lists are rows separated by a
1px ink-4 rule, not floating cards. Empty states are Ellie plus one sentence
and one button.

## 6. Components and required states

- **Nav item**: idle, hover (`--ink-3`), active (gold bar + inset), disabled.
- **Primary button**: gold face, ink text, 2px gold-deep border, hard offset
  shadow; hover lightens to `--peach`, pressed removes the offset and gains the
  inset shadow, disabled drops to 42% opacity with a not-allowed cursor.
- **Secondary button**: transparent face, 2px cream-dim border, cream text.
- **QuestCard / StatCard**: label, value, one supporting line, optional crest.
- **Progress bar**: segmented 16-bit HP track (grass); `.progress.goal` uses the
  dual-tone mint-to-gold milestone gradient matching lock screen progression.
- **Wallet HUD**: coins, XP/level, streak, shields — server-owned values only,
  tabular digits, never optimistic.
- **Dialog box / modal**: 4px border, title bar, body, one primary and one
  quiet action; closes on Escape and on an explicit close control.
- **Focus timer**: preset chips, large tabular countdown, server-confirmed
  start/complete, no client-side award.
- **Arcade cabinet**: idle, rolling, staggered stops, jackpot, awaiting server,
  trap sprung, bank-or-risk, sync needed.
- **Toasts**: one line, pixel-font label, auto-dismiss, never the only record
  of an award.
- **Loading / error / empty**: each is a designed state with the same chrome,
  not a spinner on a blank page.

## 7. Ellie

Ellie is a pixel elephant with a gold bow: the logo, the welcome greeter, the
intro narrator, the boot screen and the voice of empty states. She has moods
(idle, encouraging, celebrating, worried, sleepy) and appears in illustrated
panels as well as small crests. Her WebP bytes are identical between
`server/public/art/` and the Android `drawable-nodpi/` folder; the QA
script enforces that, so art changes ship to both sides together. Never
redraw Ellie as vector, never crop her bow out of the launcher icon, never put
her behind essential text.

## 8. Motion and feedback

Motion is short, mechanical and interruptible. Reels use a 1600ms minimum roll
with a 260ms stagger between stops; the camp hit, collapse and next-camp
arrival are bounded impact effects. Ambient fireflies drift only on a visible,
resumed arcade stage. Calm mode and the system reduced-motion setting show the
same final states without travel, shake or particle loops. No autoplay music,
no looping reward notifications, no motion that hides a value.

## 9. Voice and copy

Warm, personal, honest, written for one specific learner. Say "you" and "Tay",
name the reward, and never inflate it. Rewards are bookkeeping: 4 coins = $1,
funded weekly; no payments are processed. Academic credit requires the Game
Master's manual evidence review; the app never claims USCI affiliation and every
surface that could imply it carries "Not affiliated with USCI". Keep the
personal voice in empty states and errors; do not genericize into "User" or
"learner". The birthday event and the concealed easter egg carry names that
never move into onboarding or user-facing labels.

## 10. Hard rules

Do: reuse the eight signal colours; keep the 4px grid; use Press Start 2P for
labels and titles only; give every control a visible focus state; show
server-owned numbers after the server answers; design the empty, loading and
error states.

Do not: gradients, glassmorphism, blur shadows, rounded-everything, Inter or
system display faces, emoji in place of SVG, CDN assets, optimistic balances,
new hues for new features, decoration that carries essential text, or any
change to the required USCI disclaimer.

The one sanctioned exception is the lock skin in §12. It is a later layer over
the base, never a replacement for it: the pixel cartridge (Ellie, the crests,
Press Start 2P labels) stays visible underneath.

## 11. Reference map

| Concern | Source of truth |
|---|---|
| Web tokens, components, chrome | `server/public/style.css` |
| Web icons and crests | `server/public/icons.js` |
| Native tokens, typography, shared UI | `android/app/src/main/java/com/diplomaquest/nativeapp/ui/theme/Theme.kt` |
| Arcade visual spec | `android/DESIGN.md` |
| iOS test-client theme | `ios/DiplomaQuest/Views/Theme.swift` |
| Product truths and copy rules | `PRODUCT.md` |
| Compiled token bindings | `design/tokens.css` |

## 12. The lock skin

`lock.pixelthis.app` is the second layer: one OLED night with a violet crown, a
masked skyline and grain; frosted-glass surfaces with 1px light borders and soft
shadows; pill chrome; Outfit for titles and Plus Jakarta Sans for copy, with
Press Start 2P kept for labels; gold-gradient primary buttons; mint-to-gold
progress. It ships on the web client, the `/lock/` countdown PWA, the Android
client and the iOS client, and it is the only place radii, gradients, blur and
glow are allowed.

| Token | Value | Role |
|---|---|---|
| `--lock-bg` | `#080612` | OLED ground |
| `--lock-surface` | `rgba(35,30,62,.55)` | glass fill |
| `--lock-line` | `rgba(255,255,255,.14)` | 1px light border |
| `--lock-line-gold` | `rgba(255,212,108,.30)` | gold hairline |
| `--lock-fg` / `--lock-muted` | `#ffffff` / `#a69ebd` | text |
| `--lock-glow-gold` | `rgba(255,212,108,.35)` | primary glow |
| `--lock-blur` | `blur(20px) saturate(1.3)` | frosted glass |
| `--radius-card` | `20px` | card |
| `--radius-control` | `12px` | control |
| `--radius-pill` | `999px` | pill chrome |

Dashboard cards are plain glass with a 1px border: the nine-slice is kept for
the illustrated command frames, not for cards, where its 20px border steals
width and clips copy.
