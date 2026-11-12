# Android device acceptance

These checks require an actual Android phone. Emulator results do not complete this checklist.

Use the public production-signed installer at https://quest.pixelthis.app/apk/diploma-quest-latest.apk. The expected signing certificate SHA-256 is `2954553998aac4ffcb4a97a4836bf3e1f70c2337cbd4a3504e68b3617a6e3685`. Obtain the current APK hash from the latest successful publisher run and compare the downloaded bytes; do not reuse an older release hash.

Record the date, device model, Android version, installed app version/code, APK hash, tester and outcomes in a private acceptance record. Do not attach learner records, credentials, invitation tokens or identifying screenshots to a public report.

## Before handing the phone to Tailer

- [ ] Install the current APK without uninstalling an existing production installation. If there is an existing install, record its version first.
- [ ] Confirm versionCode 6 / 0.3.3 or the newer version documented by the current publisher. Cold launch twice and confirm no crash or stuck loading screen.
- [ ] Verify the server setting is https://quest.pixelthis.app and HTTPS connections succeed.
- [ ] Use a designated test account and approved test invitation. Verify onboarding, approved Ellie artwork, all navigation tabs, map world/course expansion, next-lesson feedback, session flow, rewards and sign-out. Do not spend the intended player's rewards or alter her progress for testing.
- [ ] Rotate the phone and background/reopen the app. Confirm the selected tab, map/course state and saved server origin survive.
- [ ] Disable connectivity, attempt a read, and restore connectivity. Verify an understandable error and recovery without fabricated progress, duplicate awards or a stuck control.
- [ ] Before November 16 in America/New_York, verify ordinary player use does not show or disclose the birthday event. Do not change the production server clock to force it. Keep any Game Master preview private.
- [ ] Enable TalkBack. Verify headings, button names, course expand/collapse state, progress and errors are announced in a useful order; all actions remain reachable.
- [ ] Set system font to 200% and use a small-screen layout. Verify readable content and reachable primary actions, reward controls and sign-out, with scrolling where necessary. Restore the user's preferred setting afterward.
- [ ] Check touch targets, keyboard dismissal, Back behavior, light/dark system changes, and reduced-motion behavior where applicable.
- [ ] Observe cold startup and repeated map/tab scrolling. Record reproducible delays, jank, overheating or memory-related restarts. Emulator timing is not phone performance evidence.

## Upgrade evidence

A same-version reinstall is not a version upgrade. The automated drill independently tests the preserved production-signed version 5 against the newer public build, with retained app UID, saved synthetic origin and successful launch.

On a phone that already has version 5, install the current public APK over it and verify existing login/settings and player data remain available. Do not downgrade or clear an actual learner's application data to manufacture a baseline. Keep this physical check distinct from the isolated emulator drill.

## Operator-only remaining items

- [ ] Put the existing signing keystore and its passwords into a separately recoverable encrypted offline backup. Verify the recovered certificate matches the pinned production certificate. Never generate a replacement key for this task, and keep the offline recovery copy separate from CI. Chad explicitly authorized GCP signing: repository secrets may be injected into trusted master release jobs; temporary keystores must be mode 0600 and removed after signing.
- [ ] Complete the intended player's live invitation/onboarding together when the reveal is appropriate. Mark this complete only after she has actually used it.
- [ ] Add the device evidence to docs/HANDOFF.md. Leave unsuccessful or unperformed checks open.
