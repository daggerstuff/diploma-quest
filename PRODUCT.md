# Diploma Quest — Product Context

## What it is
A private, single-family web app that gamifies finishing a high school diploma.
A study companion for one adult learner (nickname "Tay"). One Game Master
manages rewards, evidence review, and funding; the player logs focus sessions,
practices curriculum modules, and earns XP/coins redeemable for real treats.

## Users
- **Player (primary)**: an adult studying for her USCI high-school diploma.
  Opens the app after real study sessions; wants motivation, not complexity.
- **Game Master (admin)**: the player's partner. Reviews evidence, funds the weekly $25
  budget, awards milestones, generates invite codes. Uses desktop browser.

## Core flows
- Auth: Game Master setup → player invite (single-use code) → player registers.
- Player: dashboard (XP/level/progress), focus sprints (15/25/45-minute
  presets with daily streaks), chapter map of 7 "worlds" built from a USCI
  companion curriculum, weekly mystery vault, reward shop, CSV/portal evidence submission.
- Game Master: player status, invite generation, weekly funding, avatar/profile,
  evidence accept/reject, milestone awards, fulfill claims, auditable ledger,
  registered-users list.

## Hard product truths (must survive any redesign)
- Real school work happens in the USCI portal; this app NEVER replaces it.
  Academic credit requires manual evidence review by the Game Master.
- Rewards are bookkeeping: 4 coins = $1, funded weekly ($15 regular / $7.50
  milestones / $2.50 mystery). No payments processed.
- Single-player release: one player account max (server-enforced).
- Copy is warm, personal, honest — written for one specific teenager. Keep
  the personal voice ("Tay") — never genericize. The birthday screen and the
  concealed easter egg carry names that must not move into onboarding or
  user-facing labels.
- Affiliation disclaimer required on app screens ("Not affiliated with USCI").

## Platform & stack
- Web (vanilla JS ES modules + hand-rolled CSS, no framework, no build step).
- Served by Node http server (server.mjs) with strict CSP: script-src 'self',
  style-src 'self', img-src 'self' data:. All assets inline/file-based; no CDN.
- Also consumed by an Android app (separate native client, HTTPS origin only).
- Screens: welcome/auth, 4-step intro, dashboard, quests, chapter map (+world
  detail), reward shop, USCI evidence lab, Game Master, Registered Users,
  modals/toasts. Public via Cloudflare Tunnel at quest.pixelthis.app.

## Visual direction
**Lockscreen motif + pixel-RPG craft**: rooted in `lock.pixelthis.app`, pairing an
OLED night ground (`#080612`) with radial violet/teal/gold ambient lighting,
frosted-glass cards with `1px` hairlines, pill chrome, mint-to-gold progress
bars, `Outfit` display/countdown type, and `Plus Jakarta Sans` UI copy. The
pixel-RPG heritage stays visible inside that room through Ellie, hand-drawn
inline SVG crests (`icons.js`), and `Press Start 2P` micro-eyebrows (never raw
emoji in web chrome). Full specification: `design/DESIGN.md`.

## Mascot (user-mandated 2026-11-08)
**Ellie** — a pixel elephant with a gold bow on her head — is the leading
character: the logo (sidebar brand + every brand mark), the welcome-screen
greeter, the narrator of the intro guide (speech bubbles), boot screen, and
empty states. She is also the 9th selectable player avatar (value '🐘').

## First-login flow (player)
register (nickname + invite) → **avatar choice step** (pick your face from
9 pixel options, saved via /api/profile) → 4-step intro guide (Ellie
narrates) → dashboard.
