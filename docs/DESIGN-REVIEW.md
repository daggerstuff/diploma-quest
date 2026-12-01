# Design system review: primitives, layout and accessibility

Linear: DIP-21. Reviewed 2026-12-01 against `master`.

This is the review half of the ticket. The contract itself is `design/DESIGN.md` with the
token bindings in `design/tokens.css`; this document records what was checked against it,
with the command that checks it, and what remains open.

No user study was run. "Usability review" here means the automated surface checks below
plus the accessibility audit, not interviews.

## Shared primitives

| Surface | Primitives | Where |
| --- | --- | --- |
| Web | `.dq-rpg-panel` (frame + heading), scene header, `btn` variants, `pill`, `field`, progress bars, inline SVG icon set | `server/public/style.css`, `server/public/app.js`, `server/public/icons.js` |
| Android | `QuestCard`, `StatCard`, `Header`, `EllieMascot`, `EllieClues`, `QuestColors`, pixel font family | `android/.../ui/theme/Theme.kt` |
| iOS | `QuestPanel`, `MetricView`, `ActionButton`, `PageHeader`, `.questCanvas()`, `QuestTheme` | `ios/DiplomaQuest/Views/Theme.swift` |

Every new screen in this batch uses those primitives rather than new literals: the Quest
Notes panel, the coursework editor and the consent list are built from the same panel,
button, pill and field tokens.

## Layout and reachability

`server/tests/phone-shell.browser.mjs` passes at 414, 390, 360, 320 wide, in portrait and
landscape (740×360, 844×390), in the tablet band (701, 768, 900, 1024) and at desktop 1440.
It asserts, per width:

- the tab bar is fixed to the bottom edge and spans the width, with page padding that
  clears it and a footer that is not covered;
- every destination is present with its short label, at least 44 px wide, and not clipped;
- the compact HUD and the profile actions stay reachable;
- the desktop rail is unchanged at 1440.

`server/tests/command-center.browser.mjs` passes on desktop and mobile: Ellie renders,
the game controls work and navigation lands on the right screens.

The coursework screen added in this batch deliberately does **not** add a seventh phone tab:
it is reached from the Quest Board and keeps the Quests tab marked active, so the bar stays
within the widths the phone-shell check proves.

## Accessibility

`server/tests/notifications-a11y.browser.mjs` runs axe-core 4.14.0 (WCAG 2.1 A/AA rulesets)
at 1440×900 and 390×844 and reports zero violations, including `color-contrast` on the tone
rails and gold titles over the panel background. Full results and the three defects it found
(and this work fixed): `docs/NOTIFICATIONS-A11Y.md`.

Two of those fixes were on the dashboard rather than the notification surface, which is
where the contrast/label checks live for the whole app:

- the Ellie tip button and the primary command no longer carry an `aria-label` that omits
  their visible text (WCAG 2.5.3);
- `prefers-reduced-motion: reduce` removes every transition and animation globally, and
  notification banners additionally stop auto-dismissing.

## Still open

- **Icon artwork sign-off.** The launcher icon is generated from the approved master
  (`android/qa/build_icons.py`); owner approval of the composition before a store
  submission remains a human decision, not a design-system gap.
- **No user study.** Nothing here measures whether a first-time learner understands the
  Command Center without help.
- **No light theme.** The product is dark-only by design; that is a decision in
  `design/DESIGN.md`, not an oversight.
