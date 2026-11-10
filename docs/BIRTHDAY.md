# Tailer's birthday event

The server authorizes the event only on November 16 in `America/New_York`, starting in 2026. Neither onboarding nor device locale grants access. The 2026 greeting is the original gift reveal; subsequent years use annual copy. There is no automatic late reveal after November 16.

The player sees the celebration after completing onboarding. An eligible active client checks every 30 seconds and on resume/focus. `birthday_events` persists the first view and dismissal per user and event year. A view without dismissal resumes on relaunch. Dismissal suppresses automatic reopening but preserves a replay button for the rest of that birthday. The next day hides both the event and its entry point. Coins, claims and academic records are untouched.

The Game Master can preview from the control screen. Preview uses a separate read-only endpoint, labels itself explicitly, and never writes player event state. A player cannot call that endpoint or submit a view for an unavailable year.

## Verification

- `npm test` in `diploma-quest-v3`: fixed-clock policy and API authorization/persistence tests plus existing economy/evidence integration tests.
- `CHROME_PATH=/path/to/chrome node tests/birthday.browser.mjs`: deterministic midnight transitions, reload, replay, preview isolation, Tokyo device timezone, reduced motion, and 320/390/1440 pixel layouts.
- Android instrumentation: first launch, endpoint settings, secure session storage, every packaged Ellie resource decoding, and birthday rendering/dismissal.
- `python3 diploma-quest-android/qa/check_android_sources.py`: source contracts, complete WebP container lengths and matching web/Android bytes.

Browser screenshots produced by CI are diagnostics, not proof of real-device readiness. The Android debug publisher now requires a passing emulator run for the exact commit before refreshing the public installer.
