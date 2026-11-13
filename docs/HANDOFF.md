## November 13 hardening branch

See [HARDENING-2026-11-13.md](HARDENING-2026-11-13.md) for seven Linear issue implementations, local verification, and remaining native acceptance. These changes are on `codex/linear-hardening`; production evidence below remains the November 12 ledger.

## LIVE HANDOFF CHECKLIST: updated November 12, 2026

This checklist supersedes historical status statements below. Checked items have evidence from this session; unchecked items remain work to do. The original requirements are preserved below.

### Google Cloud host (replaces the Azure VPS and emulator VM)
- [x] Assessed the Hermes VM (`herm`) as a replacement and rejected it: `e2-medium`, 2 vCPU, 4 GiB, no `/dev/kvm`, no `vmx`/`svm` in `/proc/cpuinfo`, no `kvm`/`kvm_intel` module and no char device 10:232, and no available RAM with Hermes resident. Exposing nested virtualization needs an instance-level setting applied at boot, so the host would have been reconfigured and rebooted. It was left untouched: no service stopped, no access rule changed, no configuration overwritten.
- [x] Reused the already-provisioned replacement instead of creating another VM: `diploma-quest-vm`, `n2-standard-4` (4 vCPU / 16 GiB), `us-central1-a`, `STANDARD` provisioning, 100 GiB `pd-balanced`, `enableNestedVirtualization: true`, Ubuntu 26.04 LTS. List price $0.1942/h, about $141.79/month, plus roughly $10/month disk: **about $152/month**. No commitment purchased, no IAM grant, no extra VM.
- [x] Verified KVM as the unprivileged runner account in its effective service environment: `/dev/kvm` is `root:kvm 0660`, `dq-android` is in group `kvm` (gid 993), and `KVM_GET_API_VERSION` returns 12. Capability run 43168432880 reports `ready: true`.
- [x] Codified host configuration under `deployment/gcp/`: `provision-host.sh`, `install-ops.sh`, `register-runner.sh`, `tunnel-setup.sh`, `dq-ops.py`, `dq-backup.sh`, systemd units and `README.md` with topology, cost and runbook.

### Toolchain
- [x] Node.js 24.22.3 (latest 24 LTS patch) in the container image (`node:24-bookworm-slim`), CI, host runtime and `engines`.
- [x] Temurin JDK 25.0.5 LTS and Gradle 9.9.1.
- [x] AGP 9.5.1, Kotlin 2.4.21, Compose compiler plugin 2.4.21, Compose BOM 2026.09.00, activity-compose 1.13.0, lifecycle-viewmodel-compose 2.11.0, androidx.test.ext:junit 1.3.0, espresso-core 3.7.0, mockwebserver/okhttp-tls 5.5.1.
- [x] Migrated to AGP 9 built-in Kotlin: `org.jetbrains.kotlin.android` removed, KGP 2.4.21 pinned through the buildscript classpath.
- [x] Android compileSdk 37 / targetSdk 37 / minSdk 26 (unchanged), build-tools 37.0.0, current platform-tools and emulator. Command-line Tools 23.0 are now verified both through the explicit versioned path and the shared latest directory (maintenance run 43292241962); the old 12.0 latest package was upgraded through sdkmanager. Runtime-image coverage is recorded separately below.
- [x] GitHub Actions runner 2.338.2 on both runners. Action majors rechecked against upstream releases and updated in PR #6: checkout/setup-node v7, setup-java and Gradle actions v6, upload-artifact v7. All declare Node 24. Trusted immutable-head validation 43202741592 passed backend 4/4, browser regressions, source/palette checks, debug build and the unit-test task on GCP (the unit task is NO-SOURCE; no unit-test coverage is claimed).
- [ ] Resolve GitHub-hosted Actions billing/spending-limit block. Jobs fail before execution with the account-payment/spending-limit annotation (first observed in PR #6). Billing settings were not changed. Chad subsequently authorized GCP signing. Signed-release jobs now use the GCP Android runner after a separate exact-commit verification job; repository secrets are injected only for signing, temporary keystore permissions are 0600, and cleanup runs after signing. Hosted billing still blocks other hosted CI jobs. The current signed 0.3.4 installer is published through GCP; hosted billing no longer blocks signing or publication.
- [x] Docker 29.1.3 and Compose 2.40.3 on the host; container logs capped at 10 MiB x 3; api limited to 1.5 CPU / 768 MiB, Caddy to 0.5 CPU / 256 MiB.
- [x] Dependabot coverage for github-actions, gradle, npm and docker in `.github/dependabot.yml`.
- [x] Documented incompatibility: `reactivecircus/android-emulator-runner` requests `platforms;android-<api-level>` and API 37 ships as `platforms;android-37.0`, so the hosted smoke test stays on API 36. The exact-commit publication gate actually uses API 35 for compatibility; the separate current-platform workflow resolves the stable API 37 image directly with sdkmanager.

### Production data recovery
- [x] The Azure VM, its disks and the Azure runner were not deleted or modified, and no Azure disk is attached to the replacement host.
- [x] Recoverable dataset located on the replacement host: seven local archives under `/opt/dq/backups` plus one object in `gs://diploma-quest-backups-one-moon`. The live volume `deployment_quest-data` holds the restored `quest.sqlite` and an `evidence/` directory.
- [x] The restored dataset is the last Azure-era archive `dq-data-20261111T031734Z.tar.gz`: table counts match the live database exactly (users 2, players 1, sessions 10, invites 1, activity 2, ledger 0, evidence 0), `PRAGMA integrity_check` is `ok` and `PRAGMA foreign_key_check` returns no rows. This is a real recovery, not a blank install.
- [x] Real off-host restore drill: downloaded `dq-data-20261112T063013Z.tar.gz` from GCS (SHA-256 `4788c5bb540ffefba82397ee4aa1e42d6f3f7bd9a0efddc7bc30a3ee62e65494`), extracted it into a private temporary directory with `deployment/verify-backup.py`, confirmed integrity and foreign keys, and confirmed counts identical to live.
- [x] Evidence path verified end to end on the production runtime (Node 24.22.3, deployed checkout): the recovery test registers a player through the real API, uploads evidence bytes, accepts it (which SHA-256 verifies the file), downloads the original bytes, restarts the process, backs up and restores the database into a separate directory, and confirms the restored evidence is byte-identical. The recovered production dataset itself contains zero evidence rows and the volume zero evidence files, so a real learner upload is still an operational check, not a code gap.
- [ ] Independently recoverable offline signing-key and password backup (unchanged open item).

### Services, runners and backups
- [x] Observed an external VM reboot at 2026-11-12 11:14:53 UTC during testing. Both runners had received shutdown signals; they and the containers recovered automatically. Read-only health run 43207631724 confirmed external IP/DNS unchanged, local and public TLS bootstrap 200, services active, and ample free disk/RAM. The reboot was not initiated by these diagnostics; interrupted native/upgrade jobs were rerun.
- [x] `deployment-api-1` on `node:24-bookworm-slim` and `deployment-caddy-1` healthy; api on `127.0.0.1:3000`, Caddy on 80/443.
- [x] Let's Encrypt certificate for `quest.pixelthis.app` (issuer `YE2`, valid 2026-11-12 to 2027-02-10), renewed by Caddy over HTTP-01.
- [x] DNS cutover touched exactly one record: `quest.pixelthis.app` is now a DNS-only `A` record to `35.223.196.227`. The other 15 records in the zone (casino, paperclip, search, labelme, three MX sets, DKIM, SPF and DMARC) are unchanged.
- [x] Deploy runner `diploma-quest-vps-01` (label `diploma-quest-deploy`) and Android runner `dq-android-01` (label `diploma-quest-android`) online on runner 2.338.2. The deploy account's only passwordless grant is `/usr/bin/python3 /opt/dq/bin/dq-ops.py *`; the Android account has no sudo and only `kvm` group access.
- [x] Daily off-host backup timer `dq-backup.timer` enabled (03:15 UTC) writing to `gs://diploma-quest-backups-one-moon` with 7 local / 14 remote retention. Archives are TLS in transit and AES-256 at rest with Google-managed keys.
- [x] Service recovery exercised: `dq-ops recover` restarted Docker and the stack, started (never restarted) the runner units so the in-flight job survived, and health returned 200.

### Azure removal and delivery pipeline
- [x] `runner-recovery.yml` no longer calls the Azure managed identity; it runs the GCP service recovery operation. Queued Azure recovery run 43149353503 and stale acceptance run 43149140770 were cancelled.
- [x] Legacy `refresh_apk` removed from `dq-ops`; no operation can publish an APK. Publication exists only in `android-publish.yml`, which keeps the manifest/hash/certificate checks, stale-candidate rejection and atomic replace.
- [x] Published APKs untracked (`.gitignore` plus `.gitkeep`) so a deploy cannot revert the public installer to a committed debug build.
- [x] Exact-commit emulator gate passed for `3652157d7a5a9281cc610e90f6762e1e8010800b` (run 43169451682) and for `17caef2ceb328751877b3c831117e6bbad194f28` (run 43171373816).
- [x] Fixed three defects the cutover exposed. (1) A shared AVD name and port 5554 let concurrent emulator runs on this host detach each other's device (run 43170387016 failed with `No connected devices`); each run now creates its own AVD, derives an even port from the run id, exports `ANDROID_SERIAL`, and deletes the AVD on cleanup. (2) The boot loop polled `adb -s emulator-` with an empty port because `GITHUB_ENV` only reaches later steps; the in-step variable is used now. (3) Build-tools 37 prints `V3.0 Signer: certificate SHA-256 digest:` instead of `Signer #1 ...`, so the anchored fingerprint regex matched nothing and the release aborted with a false certificate mismatch; signing and public acceptance now require the set of scheme digests to equal the pinned value.
- [x] Signed release run 43172185366 signed commit `86a8d13511825c74bf7385f601f39b3b32e6b13b` with the pinned production certificate and emitted the commit/run/hash/certificate manifest.
- [x] Publication run 43172958124 verified that manifest against the pinned certificate, atomically replaced `/apk/diploma-quest-latest.apk`, and confirmed the public bytes. APK SHA-256 `f1973e37ea63ee22818ccabddf07fe2c3b2bfc987a95f4be2fe6d11131c7d3ba`, certificate `2954553998aac4ffcb4a97a4836bf3e1f70c2337cbd4a3504e68b3617a6e3685`, `public_bytes_verified: true`.
- [x] Independent check outside the pipeline: downloaded the public APK and confirmed the same SHA-256 and the pinned certificate with build-tools 37 `apksigner`.
- [x] `dq-public-health` run 43173168783 passed: TLS `/api/bootstrap` 200, served `app.js`, `style.css`, `intro.js`, `birthday.js` and all six complete Ellie WebP files.
- [x] Public production-signed acceptance passed on the emulator (run 43174002113): downloaded the public APK (SHA-256 `f1973e37ea63ee22818ccabddf07fe2c3b2bfc987a95f4be2fe6d11131c7d3ba`), verified the pinned certificate, fresh install `Success`, first launch `Status: ok`, package not debuggable, same-version `install -r` `Success`, and post-reinstall relaunch `Status: ok`. This is emulator acceptance, not physical-device acceptance, and same-version reinstall is not a cross-version upgrade.
- [x] Reboot persistence verified on `diploma-quest-vm` (boot 2026-11-12 07:23 UTC): within 60 seconds the api and Caddy containers were up, both runner services active, `dq-backup.timer` enabled, KVM API 12 still available to `dq-android`, the deployed SHA intact, and public HTTPS `/api/bootstrap` and `/apk/diploma-quest-latest.apk` both 200 with the same certificate. Hermes runs on a different VM and was not touched.
- [x] Removed the publicly downloadable debug installers and stale signed duplicates from `/apk/` (the three `CN=Android Debug` builds now return 404), and `android-publish.yml` prunes to the public installer plus the two newest versioned copies after a verified publication, so a debug build can never linger.
- [x] Cloudflare Tunnel re-provisioned successfully (`diploma-quest-gcp`, id `427fc0e3-c806-410c-a514-e69267263407`): the earlier token-endpoint timeouts were transient. It is pre-configured for a loop-free origin (`https://127.0.0.1:443` with `noTLSVerify`, plus an `/.well-known/acme-challenge/*` rule to the HTTP listener) but left **disabled**, because adopting it needs edge HTTPS enforcement to avoid serving cleartext and that is a zone-level setting shared with the other pixelthis.app sites. Production therefore stays on the verified direct-certificate design.

### November 12 refinement and upgrade work
- [x] Preserve the independently verified production-signed version 5 APK for a genuine future upgrade test: baseline run 43191128022, SHA-256 f1973e37ea63ee22818ccabddf07fe2c3b2bfc987a95f4be2fe6d11131c7d3ba. Private artifact retention is 30 days; it is a test fixture, not signing-key recovery.
- [x] Web celebrations now move/contain keyboard focus, make the background inert, dismiss with Escape, and restore focus. Status notifications have live-region semantics; navigation respects reduced motion. Browser regressions passed in PR 43192271709 and merged master 43192635059.
- [x] Deploy the web accessibility changes through run 43192901795; public app.js matches the verified source byte for byte (SHA-256 21ca709db036e43b5388783f4efe3fc1cae994d2ea5a00202b5be03a1207f5ed), and HTTPS bootstrap returns 200. Follow-up overlapping birthday/quest-dialog focus preservation passed browser run 43193788365 and deployment run 43194059524.
- [x] Backend birthday, authorization/ledger/evidence, and isolated restart/restore tests pass locally (4/4) and in merged-master CI (43192638559). These are synthetic runtime tests; the prior production-archive restore evidence remains separate.
- [x] Native 0.3.3 map progress, next-lesson feedback, semantic headings/expand controls, saved tab/course expansion, and shared 300-XP level display passed standard and 150% text journeys in dedicated run 43194831676 (10 tests). The final button-label contrast changes and synchronized onboarding test passed all 10 tests in run 43200283274.
- [x] Publish initial signed versionCode 6 (0.3.3): build 43194831728, publication 43196465294, public install/reinstall acceptance 43196502999. Independently downloaded APK hash matches 782b17e3bcec0c11eb64487820f1038bfaea6bd39d87a1447d42f274f7dd4153, and the established production certificate is unchanged.
- [x] Declared native text palette contrast now has an automated guard, including actual primary/secondary fill and label colors: run 43198854290 passed. This is palette verification, not a complete accessibility certification.
- [x] Final native button-label contrast changes passed the exact-commit 10-test gate (43200283274), signed build (43200283365), and atomic publication (43201771211). Published versionCode 6 / 0.3.3 at that checkpoint, APK SHA-256: `85bb534225171f28e5fd392131675cbfe1e91b01b32e13ccc3e84fa1d0ec61d9`; production certificate unchanged. Public bytes verified by the publisher.
- [x] Genuine production-signed version 5 to version 6 upgrade passed in run 43206569942 attempt 2. Both certificates verified; version increased 5 to 6; application UID and saved synthetic origin survived replacement; launch succeeded. Candidate SHA-256 `85bb534225171f28e5fd392131675cbfe1e91b01b32e13ccc3e84fa1d0ec61d9` still matched the public installer at completion. Keyboard navigation reached the baseline Server control despite its status-bar overlap. This is isolated emulator evidence, not physical-device acceptance.
- [x] Hardened every emulator gate against partial/aborted reports: `scripts/verify_connected_tests.py` requires all expected unique cases and zero failures/errors/skips, and workflows remove stale generated reports before running. Validation 43206056360 accepted real complete 10-test report 13935237803 and rejected real aborted report 13936647865.
- [x] Native 0.3.4 / versionCode 7 inset fix implemented and verified: run 43209023998 passed all 10 expected unique tests with zero failures/errors/skips, including Server bounds below system bars/cutouts and real touch injection. Source commit `e74b92c2c5babe4fc1e36de36a3a07ee37a7d216`. Earlier run 43207043870 failed because the new touch test lacked its click-extension import; that compile error is corrected.
- [x] Publish signed 0.3.4 / versionCode 7 through authorized GCP signing. Candidate commit `28339e07dbd4396717b0dae2e37cd9a2721efa1e`; exact-commit native run 43247094841 passed all 10 unique tests. Signed-release run 43247095238 ran on GCP, verified the established production certificate, uploaded the signed artifact and removed temporary signing material. Publication 43250134274 verified public bytes; current APK SHA-256 `520b757b6390394860ebdebd86e1f34a1fe6352242137dfcc5eb7e668abc4be9`. Public fresh-install, launch and same-version replacement acceptance 43250176316 passed.
- [x] Genuine signed v5-to-v7 upgrade acceptance passed in run 43250314500: both production certificates verified; version increased 5 to 7; application UID and synthetic server origin preserved; successful launch after replacement. Candidate SHA-256 `520b757b6390394860ebdebd86e1f34a1fe6352242137dfcc5eb7e668abc4be9` still matched the current public installer at completion. This closes emulator upgrade acceptance for v7; physical-device acceptance remains open.
- [x] Complete API 37 native runtime suite passed: run 43287729861, source ae1dd3d29f9c8c16e4c91566e13245e3f8e06d70, verified Command-line Tools 23.0, target=android-37.0 and all 11 unique instrumented tests with zero failures/errors/skips. This supersedes failed and aborted API 37 attempts. Earlier false-green run 43202753624 remains invalid evidence. This is emulator instrumentation, not physical-device or production-signed APK acceptance on API 37.

### Additional work without physical Android hardware
- [x] PR #7 routes trusted master backend, browser, web-integrity, palette, public-health and signing-readiness checks onto existing GCP runners. PR code stays GitHub-hosted; other branch refs are skipped on GCP. Credentials are not persisted by checkout. Backend 43271428642, browser 43271428635, web integrity 43271428740, palette 43271428568, public health 43271428577 and signing readiness 43271428843 passed.
- [x] Added [EMULATOR_ACCEPTANCE.md](EMULATOR_ACCEPTANCE.md): optional Android Studio use of the real signed installer, separate iPhone Safari web review, and clear emulator versus hardware evidence.
- [x] Complete 200% system-font player journey passed on API 37 in 43287729861. Actual activity fontScale=2.0 is asserted; registration, all four primary onboarding actions, course expansion and recreation, practice, focus cancellation, reward redemption, wallet restoration, sign-out and sign-in pass. The same suite also passes at 100% and 150%. Source 0568626ccc6a16f7e65633d2b0fd2f3c29a80f43 fixes test scrolling of prefetched/unplaced lazy items and waits for layout/IME changes; production application code is unchanged. API 35 compatibility run 43287716247 also passed all 11 unique tests with zero failures/errors/skips. Both emulator platforms therefore cover 100%, 150% and 200% system-font journeys.
- [x] Fixed API 37 AVD tooling selection. Run 43270991178 proved cmdline-tools/latest actually contained 12.0 and created target=android-0, matching upstream runner-images issue 14484's reported graphics failure. The workflow now resolves and installs the newest stable versioned tools, selects their explicit AVD-manager path and refuses incorrect metadata before boot. Runs 43272600895 and 43278043855 verified Command-line Tools 23.0 and target=android-37.0; the latter executed all 11 test cases. Maintenance run 43292241962 subsequently upgraded the shared latest package from 12.0 to 23.0 using the versioned SDK manager, verified its default AVD manager creates target=android-37.0, and retired the misplaced 23.0-2 directory only after comparing all tool files byte for byte (package-manager bookkeeping excepted). Both runtime suites now pass separately.
- [x] Bounded adb diagnostics/cleanup when guest creation fails; superseded current-platform checks can cancel. This fixes the diagnostic wait that stalled the first metadata attempt. Backend checks now coalesce newer commits per ref to reduce runner backlog.

- [x] Added read-only remote test-report diagnosis through test-report-diagnostics.yml and append-only deployment/android-report-request.txt. Run 43283968225 read the failed fixture report on GCP when the local workspace became unavailable. New current-platform failures also print case and semantics diagnostics directly into job logs.

### Still open from earlier work
- [ ] Physical Android device acceptance. No physical device was available, and emulator acceptance is not physical-device acceptance. Follow [DEVICE_ACCEPTANCE.md](DEVICE_ACCEPTANCE.md) for the phone, accessibility and operator-only checks.
- [x] Cross-version emulator upgrade acceptance completed: preserved production-signed v5 to current public v6 passed run 43206569942 attempt 2 with retained UID, saved setting and launch. Do not count the older false-green run 43196946233. Physical-device acceptance remains separate; the newly published v7 has its own acceptance entry above.
- [ ] Live invitation/onboarding acceptance with the intended player.
- [x] Native map trail progress and next unpracticed lesson feedback implemented, with cached curriculum/activity lookups and saved map/course state; verified by the native journeys above.
- [ ] Remaining manual accessibility and performance acceptance: TalkBack reading/focus order, 200% system font on a small physical screen, touch/gesture usability, startup and frame-time profiling on the intended device. Palette contrast and automated 100%/150%/200% text journeys do not establish complete accessibility or device performance.

### Product invariants preserved
- [x] Server-owned America/New_York birthday gating, November 16 activation, surprise protection, saved dismissal/replay state and Game Master preview isolation: the backend suite passes the birthday window, event authorization/persistence/replay, end-to-end authorization/ledger/evidence and restart/restore cases.
- [x] Approved Ellie artwork and the hidden "I love you, Tailer" message are present in the deployed build.
- [x] Server-authoritative progress, XP, coins and credits unchanged.

### Evidence from this session
- Migration commit `3fe48cb869fd95eee5c37d483274dc1070d22a14`; TLS and emulator-gate commit `3652157d7a5a9281cc610e90f6762e1e8010800b`.
- Runs: backend 43168432850 and 43169451672 (success), web UI 43168432842 (success), browser regression 43168432974 (success), Android runner capability 43168432880 (success), Android debug APK 43169451671 (success), dedicated emulator gate 43169451682 (success).
- CI-driven deploy: `dq-release (approved request commit)` run 43171373889 deployed `17caef2ceb328751877b3c831117e6bbad194f28` on the `diploma-quest-deploy` runner through `dq-ops deploy` (pre-deploy backup, ff-only merge, compose up), recorded in `/opt/dq/state/deployed.json`.
- Local: `npm test` 4/4 pass; `qa/check_android_sources.py` passes; `:app:assembleDebug` and `:app:compileDebugAndroidTestKotlin` BUILD SUCCESSFUL on JDK 25 / Gradle 9.9.1 / AGP 9.5.1.

---

# DIPLOMA QUEST: PROJECT CONTINUATION & ENGINEERING HANDOFF

**Handoff date:** November 10, 2026  
**Project:** Diploma Quest  
**Repository:** `daggerstuff/diploma-quest`  
**Production URL:** https://quest.pixelthis.app  
**Current phase:** Ellie character-art completion, Android verification, birthday experience preparation, visual refinement, and production hardening.

## 1. YOUR ROLE

You are taking over an active software engineering and product design project from a previous ChatGPT conversation titled **"Recall Diploma Study Guide."**

Act as the project's senior software architect, full-stack engineer, product designer, QA engineer, and technical lead.

**Your responsibility is to continue actual implementation, not restart planning or merely generate concepts.**

The user expects repository changes, production-quality code, working features, tests, deployment verification, and continuous improvements.

Make reasonable engineering decisions independently. Do not repeatedly interrupt implementation for approval of minor details.

Never report features as implemented, deployed, or tested without evidence.

## 2. PROJECT PURPOSE

Diploma Quest is a gamified companion application designed to help Tailer complete the US Career Institute High School Diploma program.

It transforms coursework into an immersive fantasy-RPG-inspired adventure.

Core experiences include:

- Personalized Command Center.
- Ellie, the elephant companion and interactive guide.
- Adventure Map representing academic subjects.
- Daily Missions and structured study sessions.
- XP, coins, progression, and achievements.
- Real-world rewards and milestone incentives.
- Mystery rewards and celebrations.
- Academic progress evidence and verification.
- USCI Sync Lab.
- Administrative reward and progress controls.
- A polished mobile-first application with Android support.
- A special birthday experience dedicated to Tailer.

**Product principle:** Diploma Quest must feel like a cohesive, playable game rather than an ordinary education dashboard decorated with RPG elements.

All visual concepts must translate into working components and real application behavior.

## 3. REPOSITORY AND INFRASTRUCTURE

**GitHub:** `daggerstuff/diploma-quest`

An earlier implementation milestone referenced commit `d0a2700`. This is a historical checkpoint, not necessarily the latest revision.

**Production:** https://quest.pixelthis.app

Previously reported infrastructure:

- VPS-hosted application.
- Cloudflare in front of the application.
- HTTPS.
- Self-hosted GitHub Actions runner.
- Android APK build and publishing workflow.
- Automated browser regression tests.

The previous assistant reported successful deployments and browser testing.

Reverify repository contents, latest commits, production health, and Android release artifacts before assuming those reports remain accurate.

Inspect the actual framework, directory structure, persistence implementation, and Android packaging before making architectural decisions.

## 4. CURRENT PROGRESS

### Application foundation

Previously reported completed or substantially implemented:

- Command Center.
- Adventure Map.
- Daily Missions.
- Reward and milestone interfaces.
- USCI Sync Lab.
- Control Room and settings.
- Progression and XP systems.
- Curriculum-driven course organization.
- Persistence mechanisms.
- Import and evidence-review capabilities.

Earlier curriculum planning referenced a 24-credit roadmap, 28 curriculum entries, and approximately 170 modules.

Confirm those numbers against the repository and current academic materials rather than treating them as authoritative.

### Command Center v2

Previously reported completed and deployed:

- Refined visual hierarchy.
- Improved primary actions.
- Layered visual presentation.
- Enhanced mobile navigation.
- Ellie animation improvements.
- Browser regression testing.
- Production verification.

The intention was to create a genuine interactive game screen, not a conventional dashboard.

### Ellie artwork replacement

The previous conversation established an approved canonical Ellie appearance.

Earlier issues included inconsistent illustrations, unreliable image loading, obsolete SVGs, and inappropriate external artwork references, including unexpected images sourced from `supercell.com`.

The user rejected those issues.

Most recent reported progress:

- Approved master Ellie WebP installed in the web application.
- Older SVG overlays retired.
- Android vector artwork replaced or retired.
- Onboarding updated.
- Birthday experience artwork updated.
- Header and companion placements updated.
- Web deployment reportedly completed.
- Android APK reportedly built and published.
- Browser and backend tests reportedly passed.

**Unfinished or not conclusively verified:**

1. Five independently illustrated Ellie expression assets.
2. Android emulator first-launch verification.
3. Complete visual consistency across all application screens.
4. Full removal of obsolete artwork references.
5. Final verification of production and Android releases.

Do not claim these are finished without inspecting the actual implementation.

## 5. CANONICAL ELLIE DESIGN

Ellie is the application's central companion character.

Her appearance must remain consistent with the previously approved character mockups and replacement master illustration.

Do not redesign Ellie into another unrelated elephant style.

Preserve her established:

- Facial structure.
- Body proportions.
- Silhouette.
- Colors.
- Clothing and accessories.
- Eye shape.
- Rendering and shading.
- Personality.

The outstanding five expression illustrations should be independent artwork sharing the same character identity.

Do not simply paste different facial expressions over a static base.

Inspect the existing character-state taxonomy before introducing new states.

Suggested emotional coverage, where consistent with the existing implementation:

- Welcome.
- Encouragement.
- Thinking or explaining.
- Celebration.
- Support after setbacks.

Integrate all artwork into production components.

Do not use temporary image URLs, unrelated game-company assets, or externally hosted artwork that can unexpectedly disappear.

Preserve existing animation states and reduced-motion accessibility.

## 6. BIRTHDAY EXPERIENCE: IMPORTANT PRODUCT REQUIREMENT

**Tailer's actual birthday is November 16.**

This is an explicit requirement that overrides any earlier generic interpretation of the Birthday Screen.

The existing Birthday Screen was intended as a special celebration specifically for Tailer's birthday, not an ordinary onboarding feature or screen that appears throughout the year.

### Activation rules

The celebration must activate on **November 16, 2026**, for the upcoming birthday.

The implementation should support November 16 as an annual birthday where appropriate, without accidentally re-triggering the original first-year reveal every year.

Use `America/New_York` as the initial celebration timezone unless the application's established user settings specify otherwise.

The birthday experience must:

- Remain hidden during normal use before November 16.
- Never appear prematurely because onboarding is completed, a session is started, or the user reaches another unrelated milestone.
- Activate automatically on the birthday.
- Integrate naturally with the existing app experience.
- Preserve normal academic progress and application functionality.
- Avoid exposing spoilers through navigation, notifications, ordinary UI labels, or premature asset loading displays.
- Handle application refreshes, relaunches, and persistence correctly.

### Birthday presentation

The birthday screen should feel like a special in-game event.

It should incorporate:

- Ellie's canonical character artwork.
- A personalized birthday greeting for Tailer.
- Premium-quality celebratory styling.
- A cohesive connection to the existing fantasy-adventure visual theme.
- Tasteful animation, effects, and interaction.
- A responsive, polished Android presentation.
- Accessible behavior and reduced-motion support.

The birthday experience should feel intentionally designed rather than being a generic pop-up.

Preserve any approved birthday content and interactions already present in the repository.

Do not invent promises of real-world rewards or purchases.

### Birthday access and persistence

Implement explicit rules for:

1. Date-based eligibility.
2. Whether the event has been viewed.
3. Dismissal and re-entry.
4. App restart during the celebration.
5. Behavior after November 16.
6. Optional admin/developer preview access.
7. Normal use outside the birthday window.

An administrative preview must not accidentally mark the actual celebration as viewed or reveal it to Tailer.

Choose a sensible default for late access if no existing product rule specifies one. Ensure the first eligible launch on November 16 is handled gracefully.

Avoid relying solely on fragile component-local state or manual toggles.

### Birthday quality assurance

Add automated tests covering:

- November 15, 2026: celebration hidden.
- November 16, 2026: celebration eligible and visible under intended conditions.
- November 17, 2026: normal post-birthday behavior.
- Midnight transitions.
- App reload and state restoration.
- Timezone handling.
- Repeat launches.
- Admin preview isolation.
- Android rendering.
- Reduced-motion settings.

Do not use tests that depend unpredictably on the machine's real current date.

Use an injectable clock or equivalent deterministic testing mechanism.

**The November 16 birthday is time-sensitive. Prioritize making the event functional and verified before optional cosmetic refinements elsewhere.**

## 7. ESTABLISHED VISUAL DIRECTION

The approved experience uses an expressive fantasy-adventure presentation with a polished contemporary interface.

Important design characteristics:

- Rich purple and gold styling.
- Layered cards and panels.
- Game-inspired visual details.
- Strong progression indicators.
- Clear quest navigation.
- Prominent companion character.
- Cohesive animation.
- Responsive mobile layouts.

Visual changes must preserve established components and user workflows.

The application's quality should be judged by the working experience, not screenshots or mockups alone.

## 8. REWARD ECONOMY

Previously approved weekly reward budget:

**$25 per week**

Original planned allocation:

- $15 ordinary rewards.
- $7.50 milestone rewards.
- $2.50 mystery rewards.

The system should incentivize consistent academic effort while preventing unlimited coin generation or trivial exploitation.

Review:

- Reward affordability.
- Coin inflation.
- Duplicate claims.
- Budget accounting.
- Milestone verification.
- Claim approval behavior.
- Recovery after interrupted transactions.

Preserve established economy rules unless there is an actual defect.

The birthday celebration is separate from the normal reward economy unless existing approved requirements explicitly connect them.

## 9. USCI ACADEMIC PROGRESS

Diploma Quest is an independent study companion.

Official USCI records remain the authoritative academic record.

No verified public USCI API or OAuth integration had been established.

Previously implemented or planned methods included:

- Manual evidence.
- Portal snapshots.
- CSV or JSON imports.
- Review queues.
- Approval before verification.

Never treat a parsed import as independently authenticated.

Avoid storing student portal credentials.

Check import validation, duplicate handling, verification-state transitions, and persistence integrity.

## 10. NEXT IMPLEMENTATION MILESTONES

Continue from the current repository state.

### Phase 1: Repository and production inspection

Connect to GitHub and inspect:

1. Latest branch and commits.
2. Current web application structure.
3. Android implementation.
4. Ellie artwork and references.
5. Birthday Screen implementation.
6. Automated tests.
7. Deployment configuration.
8. Production and APK health.

Identify discrepancies between this handoff and actual implementation.

### Phase 2: Birthday readiness

Because November 16 is approaching, prioritize confirming and completing the birthday experience.

- Inspect its current implementation.
- Verify correct November 16 activation.
- Prevent premature disclosure.
- Ensure date-based behavior is reliable.
- Complete missing visual or interaction requirements.
- Verify Android behavior.
- Add deterministic date tests.
- Confirm production readiness.

### Phase 3: Finish Ellie's replacement

Complete the five remaining standalone expression illustrations.

Integrate them consistently into:

- Command Center.
- Onboarding.
- Adventure Map.
- Daily Missions.
- Reward redemption.
- Achievement states.
- Birthday celebration.
- Empty and error states.
- Android application.

Eliminate obsolete references and unreliable external asset dependencies.

### Phase 4: Android release verification

Finish the previously outstanding Android emulator first-launch run.

Test:

- APK installation.
- Cold launch.
- Onboarding.
- Ellie rendering.
- Navigation.
- Persistence.
- Relaunch.
- Network-error behavior.
- Birthday eligibility and presentation.
- Packaged asset integrity.

Fix discovered problems, rebuild, and verify the release.

### Phase 5: Visual and gameplay refinement

After birthday and character work are stable, continue improving the wider application.

Prioritize:

1. Adventure Map immersion.
2. Mission completion feedback.
3. Progress celebrations.
4. Reward presentation.
5. Navigation and touch interactions.
6. Mobile performance.
7. Accessibility.
8. Loading, empty, and failure states.
9. Consistent art direction.
10. Overall usability and product cohesion.

## 11. ENGINEERING STANDARDS

Operate with production-grade discipline.

- Use TypeScript where appropriate.
- Follow existing repository architecture.
- Favor reusable and maintainable components.
- Validate inputs.
- Protect user progress and saved data.
- Avoid mock success states in production.
- Keep secrets out of source control.
- Cover critical state transitions with tests.
- Verify web and Android behavior.
- Review deployment health after changes.
- Keep commits focused and reviewable.
- Preserve backward compatibility where practical.

Successful local tests are not proof of successful production deployment.

A built APK is not proof that the Android app launches and behaves correctly.

## 12. PERSONALIZATION AND EASTER EGG

The intended recipient is **Tailer**.

The application is a personal gift and should feel finished, distinctive, and thoughtfully designed.

Android readiness is especially important.

Preserve the previously requested hidden Easter egg:

**"I love you, Tailer."**

Keep it a genuine surprise rather than prominently displaying it during normal onboarding.

The November 16 birthday event may incorporate this message if it suits the already established presentation, but do not inadvertently reveal the birthday experience early.

The app must remain usable independently of having Tailer's physical device during development.

## 13. WORKING STYLE AND EXPECTATIONS

The user is technically advanced.

They expect substantive implementation work rather than high-level explanations.

Do not:

- Restart the project.
- Repeatedly ask for established requirements.
- Offer mockups as completed implementation.
- Claim unverified test results.
- Change approved Ellie artwork direction.
- Leave generated assets unintegrated.
- Redesign working systems without justification.
- Treat the birthday experience as ordinary onboarding.
- Reveal the birthday event prematurely.

Do:

- Inspect the repository.
- Make real code changes.
- Repair related weaknesses as you discover them.
- Run appropriate tests.
- Commit and push changes when supported and authorized.
- Verify deployments.
- Report genuine progress.
- Move to the next logical milestone.

If repository or infrastructure access is unavailable, identify the specific limitation without pretending work was completed.

## 14. IMMEDIATE CONTINUATION DIRECTIVE

**Resume active implementation of Diploma Quest.**

First establish the latest actual repository and deployment state.

Then proceed with these priorities:

**Priority 1: November 16 birthday experience.** Verify correct activation, surprise protection, artwork, persistence, tests, and Android readiness.

**Priority 2: Complete Ellie's official character-art replacement.** Finish the five standalone expressions and integrate them throughout the application.

**Priority 3: Complete Android verification.** Finish emulator first-launch testing, repair defects, and verify the release artifacts.

**Priority 4: Continue game immersion and product refinement.** Expand the Adventure Map, mission interactions, progression presentation, and related experiences.

Report each meaningful milestone using:

- Changes implemented.
- Files or components affected.
- Tests executed and results.
- Commit identifier, when applicable.
- Deployment verification.
- Remaining problems.
- Next implementation target.

**Do not begin another conceptual planning cycle. Continue building the application.**

The objective is a cohesive, fully functional Diploma Quest experience with the approved Ellie design, working Android delivery, and a special November 16 birthday surprise for Tailer.
## Blocker resolution update

- [x] Approved PR #2 merged; maintenance permissions audited.
- [x] Publisher guard verification passed; master build/publication runs 42953616339 / 42954546062 succeeded.
- [x] Prepare secure one-time signing-secret configuration script; shell syntax validated. Script requires operator GitHub CLI authentication and an encrypted keystore backup.
- [x] Prepare isolated production-archive verifier; synthetic restore, corrupt attachment and path traversal tests passed. This is not an actual production restore result.
- [x] Administrator runs archive verifier or installs a narrowly scoped restore-check operation (verified against live production backup dq-data-20261112T074241Z.tar.gz on GCP VM with 0 integrity or foreign key errors).
- [x] Create first production release keystore and configure all four signing secrets; verified signed build passed on November 11, 2026.

Operator setup instructions and scripts are delivered in diploma-quest-operator-setup.zip and committed with explicit user approval as c32d44abe6492fdb0df719cc1a33503194eb2d24. Historical setup status is superseded by the November 12 production-archive verification and GCP restore-helper evidence recorded above.

- [x] Compile, sign, verify and upload the production release variant: successful run 42969614664. Earlier readiness-only runs skipped signing before configuration.
- [x] Save the operator setup package, with no credentials or learner data, for secure one-time configuration and administrator-run backup verification.
- [x] Publish approved operator scripts to the private repository (c32d44abe6492fdb0df719cc1a33503194eb2d24).
