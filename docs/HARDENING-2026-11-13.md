# November 13 hardening work

Source branch: `codex/linear-hardening`, based on `a8f0e0f`.

The Linear project is **Diploma Quest: Remaining Hardening**. Its earlier comments reference local Android/iOS implementation commits that are absent from this clone, its unreachable objects, and the fetched remote. Those implementations were rebuilt here. PIX-4966 had been closed by an unrelated dependency PR in `daggerstuff/pixelated`; it was reopened for the actual fix.

| Issue | Implementation | Verification and remaining acceptance |
|---|---|---|
| [PIX-4961](https://linear.app/pixelated/issue/PIX-4961) | Shared `Worlds.indexOf` and names used by the gift preview and player map. Unknown IDs remain visible in Wildcard. | Five real JUnit tests pass using the local Kotlin compiler/JDK 25; Android source and palette checks pass. Full Gradle build/unit-test task remains pending: no Gradle installation and no API 37 platform in this workspace. This standalone JVM run does not establish an Android build pass. |
| [PIX-4962](https://linear.app/pixelated/issue/PIX-4962) | Integration coverage for a fresh second invite, second-player rejection, master resolution of the original player, and rollback without a second login. Invariant documented beside `getPlayer`. | Backend suite passes, 4/4. |
| [PIX-4963](https://linear.app/pixelated/issue/PIX-4963) | Opaque 1024px RGB PNG packaged from the approved Ellie master; asset catalog and resources phase retained by the generator. Required bundle identity fields added to Info.plist. | PNG dimensions/color mode, catalog JSON, generated resource references and regeneration verified locally. macOS build/icon display and owner approval of the icon composition remain pending. |
| [PIX-4964](https://linear.app/pixelated/issue/PIX-4964) | UserDefaults CA92.1 privacy manifest included in the app resources phase. | Plist parses and generated membership verified. Built bundle inclusion and distribution validation require macOS/Xcode. |
| [PIX-4965](https://linear.app/pixelated/issue/PIX-4965) | Hosted XCTest target, dependency/proxy, test host, shared scheme, model/origin tests, and macos-15 simulator CI. HTTP permission is determined by the compiled simulator target; only exact loopback hosts qualify. | Project/scheme regeneration byte-identical, all 45 object IDs resolve, XML/plist/JSON/Python syntax verified. XCTest execution requires macOS CI. |
| [PIX-4966](https://linear.app/pixelated/issue/PIX-4966) | SQLite duplicate detection uses `ERR_SQLITE_ERROR` plus numeric extended codes 2067/1555. Other SQLite failures remain 500. Regression provokes a real UNIQUE insert failure through registration, then reuses the rolled-back invite successfully. | Backend suite passes, 4/4, Node 24.21.0. Independent review reproduced UNIQUE/PRIMARY KEY -> 409 and NOT NULL/CHECK -> 500. |
| [PIX-4967](https://linear.app/pixelated/issue/PIX-4967) | Seven root blocks consolidated into one; 59 overridden declarations removed without moving conditional rules; embedded world WebP extracted byte-for-byte to `art/world-tiles.webp`. Browser regression now includes 320px. | Command Center and birthday regressions pass at 320/390/1440. Eighteen synthetic before/after captures (dashboard, map, quests, shop, records, profile at each width) have zero changed pixels. Computed styles match except the expected image URI. Visual captures inspected; no visual change. |

The 320px navigation test requires one complete tab before horizontal scrolling, matching the existing layout. At 390px it still requires two. The initial attempt to apply the two-tab assertion at 320px failed on the unchanged baseline; the assertion now encodes the actual responsive behavior.

Browser checks used the bundled `playwright-core` runtime from temporary copies of the repository tests with absolute imports. No dependencies were installed in `diploma-quest-v3`. Synthetic screenshots and comparison scripts stayed in `/tmp/dq-hardening-tools`; no player data was used.

Independent review found no actionable defects on the standards or backend/CSS intent axes; the Python/project integration review also found no concrete defects. Native execution limits above remain acceptance limits. This branch has not been deployed, signed, or published; no deployment request ledger or production signing identity was changed.

## PR and hosted-CI status

[Draft PR #8](https://github.com/daggerstuff/diploma-quest/pull/8) preserves source commit `203578a`. All seven Linear issues are **In Review**, awaiting merge and their remaining acceptance checks.

On November 13, GitHub refused to start all six hosted checks for this PR because recent account payments failed or the spending limit needed to be increased. This is verified directly from each check's annotation, not inferred from a failing build:

- [Backend integration](https://github.com/daggerstuff/diploma-quest/actions/runs/43372509675)
- [iOS simulator](https://github.com/daggerstuff/diploma-quest/actions/runs/43372509723)
- [Android debug APK](https://github.com/daggerstuff/diploma-quest/actions/runs/43372509592)
- [Web integrity](https://github.com/daggerstuff/diploma-quest/actions/runs/43372509688)
- [Browser regression](https://github.com/daggerstuff/diploma-quest/actions/runs/43372509699)
- [Native palette](https://github.com/daggerstuff/diploma-quest/actions/runs/43372509595)

No hosted test result is claimed. Local results above remain valid. GitGuardian scanned the source commit successfully and reported no secrets. Billing settings and trusted-runner restrictions were left unchanged.

## GCP validation follow-up

The owner authorized GCP validation of this branch. Maintainer `workflow_dispatch` runs now use the existing `diploma-quest-android` runner for backend, browser, web integrity, palette, and Android debug/unit-test checks. Pull-request events retain their existing hosted-runner boundary. No signing or publication workflow is dispatched.

Integrated upstream `44a9a7e`, which added the previously missing native work to master after this branch was created. Android sources and its six mapping tests now match that upstream commit exactly; its dedicated emulator run [43373162381](https://github.com/daggerstuff/diploma-quest/actions/runs/43373162381) passed. The upstream iOS generator, icon and privacy manifest are retained, alongside this branch's additional bootstrap tests, compile-target simulator HTTP policy, explicit bundle metadata and simulator/resource-check workflow. Regeneration is stable with 46 project objects and valid shared-scheme references. The generator rewrites the project; the shared scheme is maintained alongside it.

The original five standalone mapping tests and 45-object project count above describe source commit `203578a`; the merged version has six Gradle mapping tests and 46 project objects. The completed GCP validation results are recorded below.

### Completed GCP checks

All five manual runs passed on `dq-android-01` for source commit `3452be60646e55239f71da34b4ad58143a4106c6`:

| Check | Run | Result |
|---|---|---|
| Backend | [43384949074](https://github.com/daggerstuff/diploma-quest/actions/runs/43384949074) | 4/4 tests pass |
| Web integrity | [43384952166](https://github.com/daggerstuff/diploma-quest/actions/runs/43384952166) | Source and UI structure checks pass |
| Browser | [43384955527](https://github.com/daggerstuff/diploma-quest/actions/runs/43384955527) | Command Center and birthday regressions pass |
| Native palette | [43384959516](https://github.com/daggerstuff/diploma-quest/actions/runs/43384959516) | All declared text contrast checks pass |
| Android build and JVM tests | [43384962401](https://github.com/daggerstuff/diploma-quest/actions/runs/43384962401) | Full debug build succeeds; all six expected mapping tests pass |

Downloaded the Android unit-report artifact and independently verified six unique cases, zero failures, zero errors and zero skips. PIX-4961's remaining Gradle acceptance is satisfied; its implementation is already on master via `44a9a7e`. The earlier local-only limitation is superseded. iOS execution still requires macOS/Xcode; the Linux runner cannot satisfy that acceptance.

Review then identified a master-push scheduling problem in the old debug workflow: its final polling step waited for the emulator while occupying the same sole Android runner. Removed that redundant wait. Signed-release verification remains on the separate deploy runner, and signed publication still requires exact-commit emulator success. Follow-up review confirms the scheduling issue is resolved. No signing or publication was dispatched.
