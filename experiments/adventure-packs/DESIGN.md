# Adventure Packs design system

## 0. Research log and brief

Working identity, not a cleared commercial trademark. Adult beginner: discover an
original IT-support adventure, learn, attempt, get feedback, and resume. Primary
action: continue the next available quest. Required: preview, account entry,
enrollment, region/quest states, lessons, assessment, feedback, completion.
Reference: minimalist editorial typography and native form anatomy; no borrowed
logos, personal art, testimonials, or fabricated statistics. Professor Messer's
public course navigation informed the separation of lessons from practice.
StyleGallery step-nav was retrieved on 2026-11-17. This is a new surface.

## 1. Direction

An expedition field journal: parchment, deep evergreen ink, square geometry,
large serif headings, generous reading space. The map is a sequential region
trail with explicit text states rather than a spatial puzzle.

## 2. Color roles

Light: canvas #f5f1e7, surface #fffcf5, ink #173c34, secondary #435b53,
border #698076, accent #225c49, on-accent #ffffff, error #982f2f.
Dark: canvas #11251f, surface #18352c, ink #f5f1e7, secondary #c0cfc4,
border #91a598, accent #b9dec5, on-accent #11251f, error #ffb5aa.
System preference selects theme. Selection uses accent/on-accent.

## 3. Typography

Georgia headings, system sans body. Body 1rem/1.6, secondary 0.875rem,
h3 1.25rem, h2 1.75rem, h1 clamp(2.5rem, 6vw, 4rem). Reading measure 68ch.
No remote fonts. Tabular progress numerals.

## 4. Spacing and layout

Spacing scale: .5rem, .75rem, 1rem, 1.5rem, 2rem, 3rem, 4rem.
Canvas maximum 70rem; reading maximum 46rem. Controls minimum 44px.
Layout: catalog, map and player - sequential learning with readable content ->
step-nav (https://github.com/changeroa/StyleGallery/blob/main/patterns/stacking/step-nav.md);
scroll owner: document; anti-patterns: visual reordering, fixed-height reading
panes, nested scrolling, decorative map states without textual equivalents.

## 5. Components

Project native HTML kit: links for navigation, buttons for mutation, fieldset and
legend for questions, labelled inputs for identity. Repeated primitives: page
header, reading column, account/data forms, region trail, quest row, tonal lesson
panel, form status and success notice.
Buttons: solid accent, pointer wash, active opacity, visible focus, disabled opacity;
loading changes aria-busy and status text without changing button dimensions.
Errors appear beside forms with role=alert. Pending requests keep inputs intact.
Empty catalog explains how to return; loading announces saving; offline retry
retains the identical attempt key and answers in the current form.
Paid catalog cards say "Paid preview"; locked previews state that access is required
without implying checkout exists. Revoked journal entries say "Access paused" and
explain that progress is preserved.

## 6. Motion and interaction

No task-gating motion. Focus ring 3px offset 3px. Native keyboard and password
manager behavior. No drag interactions, cognitive authentication puzzles, or
interruption overlays. Browser history restores normal navigation.

## 7. Surfaces

Tonal panels and neutral one-pixel rules; no shadows, gradients, or glass.
Square corners. Region trail numbers and text communicate progression.

## 8. Accessibility

Target WCAG 2.2 AA; verification results are in docs/STATUS.md. No claim of a
complete independent accessibility audit. Test dark/light, keyboard, 320px reflow,
text spacing, labelled errors, target sizes, and state-stable controls.
Left out on purpose: mascots, cosmetic economy, artificial streaks, pricing claims,
and a checkout before willingness to pay has been established.
