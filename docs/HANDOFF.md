## LIVE HANDOFF CHECKLIST: updated November 11, 2026

This checklist supersedes historical status statements below. Checked items have evidence; unchecked items remain work to do. The original requirements are preserved below.

### Repository and production
- [x] Harden signed-release workflow: require exact-commit dedicated emulator success, fail incomplete signing configuration, pin production certificate SHA-256, and emit commit/run/hash/certificate manifest. Workflow YAML/Python parsed locally; integrated run pending.
- [x] Replace debug public publisher with signed-artifact publisher using manifest verification, exact-commit emulator recheck, stale-candidate rejection, atomic replacement in the existing writable public APK directory, and downloaded public-byte SHA-256 comparison. No root-helper changes required. Capability run 43147046725 confirmed directory write access.
- [x] Signed build 43147345481 and signed public publisher 43148509311 passed for ad302c543bff63abc7988bbfb75d6b52d64437e6. Production certificate matched the pinned identity and public download SHA-256 matched the signed artifact (3695858954aa57b1a1d696d93e5f6047ead1a405aaa161e192c4d80ba1246581). Landing-page latest link now serves the production-signed APK. Initial public verification failed with urllib HTTP 403 after the copy; curl-based verification and independent download both succeeded.
- [x] Seven local publisher validation cases passed, including stale candidate, bad hash/certificate, failed emulator tests and unexpected archive contents; rejected fixtures preserved the previous installer.
- [x] Local birthday boundaries, event persistence/authorization and synthetic restart/restore tests passed (3 tests). No actual production-archive restore claim.
- [x] Independently verify the public APK production certificate and hash on the Android runner (43148537307); fresh install and first launch succeeded, package remained non-debuggable, and same-version install -r succeeded.
- [ ] Finish final post-reinstall relaunch/cleanup acceptance. Run 43148537307 received a runner shutdown signal after successful replacement, so it is NOT a complete pass. Replacement acceptance run 43149140770 is queued. Recovery workflow 43149353503 is queued on the deployment runner and has not run; it only checks/starts the existing Android Spot VM if stopped/deallocated, never creates resources.
- [x] Final signed build 43148509380 and publisher 43149110176 passed for 15949e0e7e2e8efa2a95e656fb2296f1d6c4f171; public installer hash remains 3695858954aa57b1a1d696d93e5f6047ead1a405aaa161e192c4d80ba1246581. Public landing and bootstrap returned HTTPS 200 after publication.
- [x] Switch Android debug publication gate to android-emulator-selfhosted.yml for the exact build commit and push event (2906aa3f961195e425c5b2790594f39bdf79b81b). Dedicated emulator now triggers on the same Android workflow paths as the APK build. Gate waits up to 60 minutes for the 45-minute suite and runner queue; failure or timeout blocks publication. Existing privileged publisher and signing workflows unchanged.
- [x] Verify migrated gate end to end: dedicated emulator run 43144603522 passed all 9 tests, APK build/unit-test/gate run 43144603517 passed, and publication run 43145726276 succeeded with the exact-commit guard. Verified APK commit 2906aa3f961195e425c5b2790594f39bdf79b81b. Hosted emulator was still running at publication, confirming it no longer blocks delivery.
- [x] Verify production health after the diagnosis work: dq-public-health run 43098464062 passed at 3f97dcd (TLS bootstrap state and served app/artwork assets).
- [x] Check VPS Android prerequisites without changing the host: run 43051636867. At least 20 GiB disk and 6 GiB available memory passed. KVM API access failed; Java and Android SDK are absent. That check did not separate an absent device from permissions, service isolation, missing modules or missing nested virtualization, so it could not name a cause.
- [x] Diagnose the VPS Android emulator prerequisites precisely: run 43098435940 (https://github.com/daggerstuff/diploma-quest/actions/runs/43098435940) on the self-hosted runner, commit 3f97dcd (diagnostic workflow from 863bff0). The VPS is an Azure `Standard_B4as_v2` (Basv2 series, Hyper-V guest, kernel 7.0.0-1020-azure, 4 vCPU, 16 GiB RAM, 97 GiB free on `/`, runner v2.338.2 with `externals/node24`). The guest CPU exposes `hypervisor` but neither `svm` nor `vmx`; `modprobe kvm` loads the base module while `modprobe kvm_amd` fails with `kvm_amd: SVM not supported by CPU 2`, and `/sys/dev/char/10:232` is never registered, so no `/dev/kvm` node can exist. Verified inside the runner service's own environment: the job runs as `dq-runner`, its only group is its primary `986`, there is no device node, and the reported blocker is `cpu_virtualization_extensions_not_exposed`; 20 GiB disk and 6 GiB available memory still pass. The runner unit sets `PrivateDevices=no` and no `DeviceAllow`, so service isolation is not hiding a device. Microsoft lists Nested Virtualization as Not Supported on Basv2 (https://learn.microsoft.com/en-us/azure/virtual-machines/sizes/general-purpose/basv2-series), so this is a provider limit, not a missing package, module or permission. The diagnostic module load was reverted; no host packages, services or runner configuration were changed.
- [x] Run the Android instrumentation suite on KVM-backed hardware instead of a hosted runner: self-hosted run 43137313722 (https://github.com/daggerstuff/diploma-quest/actions/runs/43137313722) passed at 381419a - 9 tests, 0 failures, 0 errors, 0 skipped in the uploaded report, the `android-emulator-selfhosted-reports` artifact uploaded (147,684 bytes), and the emulator stopped with no leftover QEMU process. QEMU held four descriptors open on `/dev/kvm`, so the suite ran with hardware acceleration rather than software emulation.
- [x] Provision the VM that makes it possible with azd: `dq-android-01`, Spot `Standard_D2as_v5` (2 vCPU, 8 GiB, Ubuntu 24.04, Denmark East) in `JERRY_GROUP`, project in `deployment/android-runner/` (commit 381419a). The guest exposes `svm` and KVM API 12 to an unprivileged user. The dedicated runner `dq-android-01` carries only `diploma-quest-android`, so the deploy runner keeps its capacity. Host setup: Temurin/OpenJDK 17, Android SDK at `/opt/android-sdk` (`platforms;android-36`, `build-tools;36.0.0` and `35.0.0`, `system-images;android-35;google_apis;x86_64`), emulator runtime libraries, and 2 GiB swap. Cost is Spot at $0.0192/hour (on-demand $0.104), so roughly $14/month if never deallocated; no free Azure tier supports nested virtualization, and the production Basv2 VM still cannot.
- [x] Provision the runner host from code instead of by hand (commit 77ff8fd): `infra/provision-host.sh` is compiled into the VM as cloud-init `customData` and is idempotent (swap, packages, emulator libraries, runner user, SDK packages including `build-tools;35.0.0`, profile script, pre-created `dq-ci` AVD); `register-runner.sh` installs and registers the runner, rewrites `.path` and the systemd environment, and is idempotent too. Re-ran the script on the live host with no change in state, then verified a clean reboot: SSH back in 10 seconds, runner service `active` and `enabled`, 2 GiB swap restored, KVM API 12, and both runners online again in GitHub.
- [x] Verify the runner host capability in CI: run 43140214780 (https://github.com/daggerstuff/diploma-quest/actions/runs/43140214780) reports `ready: true` - KVM API 12, OpenJDK 17.0.21, `sdkmanager`/`avdmanager`/`emulator`/`adb` resolved from `/opt/android-sdk`, system image and `dq-ci` AVD present, 7.1 GiB available memory, 2.0 GiB swap, 47.8 GiB free disk, runner user `dq-android` in groups 993 (kvm) and 1001. The suite was then re-run on the codified host: run 43140264405 passed 9 tests with 0 failures, 0 errors, 0 skipped.
- [x] Record the subscription limits that shaped the choice: Azure for Students has zero vCPU quota for every v5 family, a six-core regional limit with four already used by production, and refuses West Europe, North Europe, UK South and Germany West Central by region policy; Sweden Central accepts deployments but has no `Dsv3`/`Fsv2` capacity. Spot draws on the separate low-priority core quota, which is the only path that fits without a quota increase.
- [x] Dedicated self-hosted emulator is the publication gate, verified in runs 43144603522 / 43144603517 / 43145726276. Hosted emulator remains an additional diagnostic run.
- [x] Migrate affected GitHub Actions from Node 20 to Node 24 action releases: checkout v5, setup-java v5, setup-node v5, upload-artifact v6, setup-gradle v5. Pin all eight GitHub-hosted workflows to ubuntu-24.04; preserve Node 22 application runtime and self-hosted VPS runner labels. Commit f7c7266147931368357246386c1928c3f84a0b4d.
- [x] Verify migrated signed release succeeds with the original production signing certificate and zero GitHub annotations: run 42970944347. Backend integration 42970944350, web integrity 42970944280 and browser regression 42970944259 also passed.
- [x] Complete migrated Android debug/emulator verification: emulator run 43101624402 (https://github.com/daggerstuff/diploma-quest/actions/runs/43101624402) passed at 56b1aa3 - 9 instrumentation tests, 0 failures, 0 errors, 0 skipped in the uploaded report; `BUILD SUCCESSFUL`, the `android-emulator-reports` artifact uploaded (147,333 bytes) and the emulator terminated; Android debug APK run 43101624471 passed including the exact-commit emulator gate; publication run 43103236275 passed and `/apk/diploma-quest-latest.apk` serves 22,360,978 bytes. Run 43099681349 showed the cause of the earlier red jobs (42970944408, 43091111625 failed at the same step): the `pixel_6` AVD wanted a 7,372.80 MB userdata image with 7,313.88 MB free on the hosted runner, so AVD creation aborted before boot and the job only reported "Timeout waiting for emulator to boot". The workflow now pins `disk-size: 4096M`, so the gate no longer depends on a 60 MB margin.
- [x] User approved workflow activation and private-repository handoff sync. PR #2 merged as 590d58fe4d593a4e151a4794ab7f110bc3699f0e; approved audit completed.
- [x] Inspect actual web, Android, server, persistence and workflows.
- [x] Confirm curriculum: 28 entries, 170 modules, 24 credits.
- [x] Deploy birthday and Ellie implementation: dec28596c5db0a6cf77a3aaab93b387c4d1694b3.
- [x] Verify HTTPS health and byte-identical served app/artwork.
- [x] Publish Android 0.3.0 debug installer; downloaded APK matches CI SHA-256 96f2844fe853d0542a0054550e02df0ae8018a83f8a915f7e6b780ace269924c.

### November 16 birthday
- [x] Server-owned America/New_York eligibility, starting November 16, 2026.
- [x] Annual November 16 handling without repeating original gift copy.
- [x] Hide event and player navigation before/after birthday; no automatic late reveal.
- [x] Persist viewed/dismissed state; resume interrupted reveal; same-day replay.
- [x] Isolate Game Master preview from real event state.
- [x] Deterministic November 15/16/17 and midnight/timezone tests.
- [x] Browser reload, navigation after dismissal, replay and preview-isolation tests.
- [x] Responsive 320/390/1440px presentation and reduced-motion browser verification.
- [x] Native Android birthday rendering and dismissal instrumentation.

### Ellie replacement
- [x] Recover complete approved master; repair truncated WebP that crashed Android.
- [x] Generate five independently illustrated welcome/guide/thinking/celebrate/encourage poses.
- [x] Integrate matching web and Android assets across companion placements.
- [x] Remove obsolete character SVG definitions and unrelated external artwork dependencies.
- [x] Verify alpha, complete file containers, real browser/Android decoding and packaged bytes.
- [x] Preserve reduced motion and hidden “I love you, Tailer” interaction.

### Android and account acceptance
- [x] Verify Android 0.3.1 HTTPS transport corrections: normalize stored/default origin and set headers before POST output. Eight emulator tests passed, including real HTTPS login POST, exact API path, client cookie restoration, expiry, delayed responses, server failure and offline connection. Commit ff055d3875813ac521e549da9fa1fa845ad384ce; emulator run 42859081044; build 42859081419; publication 42860491691 passed. The full authenticated UI journey remains unchecked below.
- [x] Build debug APK and run six API-35 emulator tests: first launch, server settings, secure session storage, two birthday presentation checks, all mascot resources decoding.
- [x] Require exact-commit emulator success before completed-workflow APK publication.
- [x] Verify published APK matches tested CI artifact and contains correct curriculum/artwork.
- [x] Test full backend invitation/registration, onboarding completion, logout and password login using an isolated test player.
- [x] Test real server-process restart preserving authenticated account, ledger, evidence and reviewed credits.
- [x] Native player UI fixture journey: registration, onboarding, world-map practice, timer start/cancel with premature claims disabled, reward redemption, activity recreation, records navigation, logout/login. Nine emulator tests passed in run 42952239884. Onboarding save-race fix: a239b185e3d1ce322e26885a80aeeedeaf903bd2 (Android 0.3.2). This is an isolated HTTPS fixture, not live-player acceptance.
- [ ] Evidence document-picker/import staging UI and complete native acceptance against a real isolated backend.
- [ ] Android airplane mode, interrupted/slow network and expired-token acceptance.
- [ ] Physical Android device and upgrade acceptance.
- [x] Activate conditional production signing workflow after PR #2 approval and merge.
- [x] Create the first production PKCS12 signing identity and configure all four DQ_RELEASE_* repository secrets through GitHub settings. Earlier missing secrets were never configured; no previous key was deleted. Do not regenerate this identity for future updates.
- [x] Build, sign and verify Android 0.3.2 (versionCode 5): https://github.com/daggerstuff/diploma-quest/actions/runs/42969614664 succeeded from c32d44abe6492fdb0df719cc1a33503194eb2d24. Private artifact: diploma-quest-production-signed. Certificate SHA-256: 2954553998aac4ffcb4a97a4836bf3e1f70c2337cbd4a3504e68b3617a6e3685. APK SHA-256: 3695858954aa57b1a1d696d93e5f6047ead1a405aaa161e192c4d80ba1246581 (16,025,738 bytes).
- [x] Preserve encrypted keystore copy and signed installer outside source control. No passwords or private keys committed.
- [ ] Confirm an independently recoverable offline keystore and password backup. An encrypted online keystore copy alone does not complete this item.
- [x] Public latest APK uses production signing with exact-commit emulator evidence, pinned certificate, manifest/hash checks, stale-candidate rejection and atomic publication. Maintenance no longer exposes legacy debug refresh.
- [ ] Physical release-signed installation and cross-version upgrade acceptance. Debug-to-production signer transition cannot be treated as an ordinary in-place update.
- [ ] Live invitation/onboarding acceptance with the intended player.

### Recovery and production hardening
- [x] Existing authorization, economy, duplicate-claim and evidence regression tests pass.
- [x] Isolated online SQLite backup and restore drill passes: separate restored database, exact account snapshot, readable byte-identical evidence, working password login.
- [x] Inspect production backup metadata: backup_check succeeded; last reported successful backup November 10, 2026 at 15:59:42 UTC (10:59:42 a.m. Eastern), 3,721 bytes, no reported error. Off-host target configured; retention reported as seven local and fourteen remote copies. This does not establish remote readability, encryption or restore validity.
- [ ] Restore an actual production backup into an isolated destination and verify its evidence/database consistency. BLOCKED: production archives under /opt/dq/backups are not readable by the runner; helper source is also unreadable. Existing exposed operation only provides metadata. A narrowly scoped administrator-provided restore-check operation is needed. Approved maintenance inventory completed (run 42955064603): dq-runner has only the root dq-ops.py command grant, not direct archive read or install permissions. verify-backup.py in the operator package is prepared for an administrator to run with existing archive access. Never restore over live records for a drill. Boolean-only root-helper capability check returned help_exit_code=2 and restore_help_advertised=false; no raw helper output was disclosed. This does not prove every possible helper operation is unavailable.
- [ ] Confirm encrypted off-host backups and recovery procedure.

### Subsequent game refinement
- [ ] Further Adventure Map immersion and mission/progression feedback.
- [ ] Complete remaining accessibility, performance and loading/error-state acceptance.

Evidence: docs/RELEASE_2026-11-10.md, docs/BIRTHDAY.md, docs/ELLIE_ARTWORK.md, tests/recovery.test.mjs, and GitHub Actions results. Local and CI suites: four tests passed, including restart/restore recovery. CI: https://github.com/daggerstuff/diploma-quest/actions/runs/42853263465. VPS metadata audit: https://github.com/daggerstuff/diploma-quest/actions/runs/42853263520. Recovery implementation commit: b88ae1b5964a6f5072b84dcddaaf9f84fcd31051. Next: actual production-snapshot restore in isolation, authenticated Android acceptance, signed installer acceptance and stable signed public distribution.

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
- [ ] Administrator runs archive verifier or installs a narrowly scoped restore-check operation.
- [x] Create first production release keystore and configure all four signing secrets; verified signed build passed on November 11, 2026.

Operator setup instructions and scripts are delivered in diploma-quest-operator-setup.zip and committed with explicit user approval as c32d44abe6492fdb0df719cc1a33503194eb2d24. The verifier is prepared but has not run against an actual production archive or been installed as a root helper.

- [x] Compile, sign, verify and upload the production release variant: successful run 42969614664. Earlier readiness-only runs skipped signing before configuration.
- [x] Save the operator setup package, with no credentials or learner data, for secure one-time configuration and administrator-run backup verification.
- [x] Publish approved operator scripts to the private repository (c32d44abe6492fdb0df719cc1a33503194eb2d24).
