#!/usr/bin/env python3
"""Docs truth checker (stdlib only).

Derives counts from the repo and fails loudly if the truth documents
(root AGENTS.md, server/AGENTS.md, server/tests/AGENTS.md, docs/AGENTS.md,
docs/PILOT_READINESS.md) drift from the code: workflow, table, module, public
file, test file, suite, harness and Android test counts, plus the specific
stale sentences removed in the 2026-12-08 truth pass (DIP-194/245/246).

Run from the repo root: python3 scripts/check_docs_truth.py
"""

import re
import sys
from pathlib import Path
from typing import NoReturn

ROOT = Path(__file__).resolve().parent.parent

# Claims the truth pass removed. If any of these reappear, the docs lie again.
FORBIDDEN = [
    "22 tables",
    "28 workflows",
    "18/18",
    "no antivirus",
    "no full PDF structure parsing",
    "no PDF parser hardening",
    "no scan log",
    "no uptime alert",
    "None of those",
    "no paging\nor alert",
    "no endpoint and no audit trail",
    "account export/deletion, antivirus scanning, alerting and multi-tenant isolation do not",
]

# Claims the truth pass added; each needs a code anchor to stay true.
REQUIRED_ANCHORS = [
    ("(docs claim account export exists)", "/api/export", "server/server.mjs"),
    ("(docs claim account deletion exists)", "/api/account", "server/server.mjs"),
    ("(docs claim antivirus scanning exists)", "clamav.mjs", "server/evidence.mjs"),
    ("(docs claim antivirus tests exist)", "", "server/tests/antivirus.test.mjs"),
    ("(docs claim evidence hardening tests exist)", "", "server/tests/evidence-hardening.test.mjs"),
    ("(docs claim account-data tests exist)", "", "server/tests/account-data.test.mjs"),
    ("(docs claim watchdog workflow exists)", "", ".github/workflows/dq-watchdog.yml"),
    ("(docs claim uptime workflow exists)", "", ".github/workflows/dq-uptime.yml"),
    ("(docs claim runner watchdog workflow exists)", "", ".github/workflows/dq-runner-watchdog.yml"),
]


def read(path):
    return (ROOT / path).read_text(encoding="utf-8")


def count_tables():
    total = 0
    for mjs in sorted((ROOT / "server").glob("*.mjs")):
        total += mjs.read_text(encoding="utf-8").count("CREATE TABLE IF NOT EXISTS")
    return total


def count_workflows():
    return len(list((ROOT / ".github" / "workflows").glob("*.yml")))


def count_files(directory, pattern="*"):
    return len([p for p in directory.glob(pattern) if p.is_file()])


def fail(msg) -> NoReturn:
    print(f"docs-truth: {msg}", file=sys.stderr)
    sys.exit(1)


def expect(match, actual, source, label):
    if not match:
        fail(f"{source} no longer states the {label}")
    if int(match.group(1)) != actual:
        fail(f"{source} says {match.group(1)} {label}, repo has {actual}")


def plist_version(path):
    text = read(path)
    short = re.search(r"<key>CFBundleShortVersionString</key>\s*<string>([^<]+)</string>", text)
    build = re.search(r"<key>CFBundleVersion</key>\s*<string>([^<]+)</string>", text)
    if not short or not build:
        fail(f"{path} no longer states CFBundleShortVersionString and CFBundleVersion")
    return short.group(1), build.group(1)


def version_parity(root_doc):
    web = re.search(r"WEB_VERSION_NAME='([^']+)',WEB_VERSION_CODE=(\d+)", read("server/server.mjs"))
    if not web:
        fail("server/server.mjs no longer states WEB_VERSION_NAME and WEB_VERSION_CODE")
    android = read("android/app/build.gradle.kts")
    android_code = re.search(r"versionCode\s*=\s*(\d+)", android)
    android_name = re.search(r'versionName\s*=\s*"([^"]+)"', android)
    if not android_code or not android_name:
        fail("android/app/build.gradle.kts no longer states versionCode and versionName")
    ios_name, ios_build = plist_version("ios/DiplomaQuest/Resources/Info.plist")
    widget_name, widget_build = plist_version("ios/DiplomaQuestWidget/Info.plist")
    names = {web.group(1), android_name.group(1), ios_name, widget_name}
    if len(names) != 1:
        fail(f"version names disagree across surfaces: {sorted(names)}")
    name = web.group(1)
    if int(web.group(2)) != int(android_code.group(1)):
        fail(f"version codes disagree: web/API {web.group(2)}, Android {android_code.group(1)}")
    code = int(web.group(2))
    if ios_build != widget_build:
        fail(f"iOS builds disagree: app {ios_build}, widget {widget_build}")
    build = int(ios_build)
    shell = re.search(r"const CACHE='(dq-shell-v\d+)'", read("server/public/sw.js"))
    lock = re.search(r"const CACHE = '(dq-lock-v\d+)'", read("server/public/lock/sw.js"))
    if not shell or not lock:
        fail("service worker cache names are missing from sw.js files")
    claims = [
        (root_doc, f"versionCode {code}, versionName {name}", "AGENTS.md Android version"),
        (root_doc, f"sideload build {name} (build {build})", "AGENTS.md iOS version"),
        (read("android/AGENTS.md"), f"versionCode {code}, versionName {name}", "android/AGENTS.md version"),
        (read("ios/AGENTS.md"), f"The current sideload build is `{name}` (build {build})", "ios/AGENTS.md version"),
        (read("README.md"), f"(currently {name} / code {code})", "README.md Android version"),
        (read("README.md"), f"(currently {name} / build {build})", "README.md iOS version"),
        (read("server/public/AGENTS.md"), shell.group(1), "server/public/AGENTS.md shell cache"),
        (read("docs/RELEASE-NOTES.md"), f"Release notes for the {name} release", "docs/RELEASE-NOTES.md intro"),
        (read("docs/RELEASE-NOTES.md"), f"`{name}`, version code {code}", "docs/RELEASE-NOTES.md Android version"),
        (read("docs/RELEASE-NOTES.md"), f"`{name}` (build {build})", "docs/RELEASE-NOTES.md iOS version"),
    ]
    for text, needle, label in claims:
        if needle not in text:
            fail(f"{label} no longer states {needle!r}")
    for label, text in (("AGENTS.md", root_doc), ("README.md", read("README.md")),
                        ("android/AGENTS.md", read("android/AGENTS.md")),
                        ("ios/AGENTS.md", read("ios/AGENTS.md"))):
        for found in re.findall(r"versionCode\s+(\d+)", text):
            if int(found) != code:
                fail(f"{label} states a stale versionCode {found}")
        for found in re.findall(r"versionName\s+(\d+\.\d+\.\d+)", text):
            if found != name:
                fail(f"{label} states a stale versionName {found}")
    notes = read("docs/RELEASE-NOTES.md")
    top = re.search(r"^## (\d+\.\d+\.\d+) —", notes, re.M)
    if not top or top.group(1) != name:
        fail(f"docs/RELEASE-NOTES.md top section is {top.group(1) if top else 'missing'}, expected {name}")
    top_notes = notes[:notes.find("\n## ", notes.find("\n## ") + 1)]
    for cache in (shell.group(1), lock.group(1)):
        if cache not in top_notes:
            fail(f"docs/RELEASE-NOTES.md top section no longer names {cache}")


def deployment_parity():
    compose = read("deployment/compose.yaml")
    env_example = read("deployment/.env.example")
    compose_vars = sorted(set(re.findall(r"\$\{([A-Z][A-Z0-9_]*)", compose)))
    missing = [v for v in compose_vars if not re.search(rf"(?m)^#?\s*{v}=", env_example)]
    if missing:
        fail(f"deployment/.env.example omits compose variables: {missing}")
    caddy = read("deployment/Caddyfile")
    caddy_code = "\n".join(line.split("#", 1)[0] for line in caddy.splitlines())
    if "{$DQ_LOCK_DOMAIN" in caddy_code or "lock.pixelthis.app" in caddy_code:
        fail("deployment/Caddyfile must not serve a lock site block (lock.pixelthis.app is a Cloudflare Worker)")
    readme = read("deployment/README.md")
    lowered = readme.lower()
    for stale in ("served by the same api container", "adds a second site block", "first deploy of this block"):
        if stale in lowered:
            fail(f"deployment/README.md still carries the stale lock claim {stale!r}")
    for needed in ("Cloudflare Workers custom domain", "quest-to-the-cap", "deployment_quest-data", "clamav"):
        if needed not in readme:
            fail(f"deployment/README.md no longer states {needed!r}")
    staging = read("deployment/STAGING.md")
    if "deployment_quest-data" not in staging:
        fail("deployment/STAGING.md no longer names the deployment_quest-data volume")
    if re.search(r"(?<!deployment_)quest-data", staging):
        fail("deployment/STAGING.md names the volume without the deployment_ prefix")
    gcp = read("deployment/gcp/README.md")
    provision = read("deployment/gcp/provision-host.sh")
    families = set(re.findall(r"ubuntu-(\d{4})-lts-amd64", gcp + "\n" + staging))
    if families != {"2604"}:
        fail(f"deployment docs disagree on the Ubuntu image family: {sorted(families)}")
    if "Ubuntu 26.04 LTS" not in gcp:
        fail("deployment/gcp/README.md no longer states Ubuntu 26.04 LTS")
    if "Ubuntu 26.04+" not in provision:
        fail("deployment/gcp/provision-host.sh no longer states Ubuntu 26.04+")


def main():
    root_doc = read("AGENTS.md")
    server_doc = read("server/AGENTS.md")
    tests_doc = read("server/tests/AGENTS.md")
    docs_doc = read("docs/AGENTS.md")
    pilot_doc = read("docs/PILOT_READINESS.md")

    docs = {"AGENTS.md": root_doc, "server/AGENTS.md": server_doc,
            "server/tests/AGENTS.md": tests_doc, "docs/AGENTS.md": docs_doc,
            "docs/PILOT_READINESS.md": pilot_doc}

    for name, text in docs.items():
        for claim in FORBIDDEN:
            if claim in text:
                fail(f"{name} still contains the removed stale claim {claim!r}")

    workflows = count_workflows()
    m = re.search(r"# (\d+) workflows", root_doc)
    if not m:
        fail("AGENTS.md structure block no longer states a workflow count")
    if int(m.group(1)) != workflows:
        fail(f"AGENTS.md says {m.group(1)} workflows, repo has {workflows} "
             f"(.github/workflows/*.yml)")

    tables = count_tables()
    expect(re.search(r"SQLite schema \((\d+) tables\)", server_doc), tables,
           "server/AGENTS.md", "tables")

    modules = count_files(ROOT / "server", "*.mjs")
    public_files = count_files(ROOT / "server" / "public", "**/*")
    m = re.search(r"(\d+) server modules plus a (\d+)-file public/ client", server_doc)
    if not m:
        fail("server/AGENTS.md no longer states the module and public-file counts")
    if int(m.group(1)) != modules or int(m.group(2)) != public_files:
        fail(f"server/AGENTS.md says {m.group(1)} modules and {m.group(2)} public files, "
             f"repo has {modules} and {public_files}")

    test_dir = ROOT / "server" / "tests"
    test_files = count_files(test_dir)
    suites = len(list(test_dir.glob("*.test.mjs")))
    browsers = len(list(test_dir.glob("*.browser.mjs")))
    harness_users = sum(
        1 for p in test_dir.glob("*.mjs")
        if "from './testkit.mjs'" in p.read_text(encoding="utf-8")
    )

    m = re.search(r"(\d+) test suites plus (\d+) browser scripts", server_doc)
    if not m:
        fail("server/AGENTS.md no longer states the suite and browser-script counts")
    if int(m.group(1)) != suites or int(m.group(2)) != browsers:
        fail(f"server/AGENTS.md says {m.group(1)} suites and {m.group(2)} browser scripts, "
             f"repo has {suites} and {browsers}")
    expect(re.search(r"\| Tests \| `tests/\*\.test\.mjs` \((\d+) suites\)", server_doc),
           suites, "server/AGENTS.md", "test suites in the Tests row")

    m = re.search(r"\((\d+) files; naming encodes the runner; (\d+) browser scripts\)", root_doc)
    if not m:
        fail("AGENTS.md no longer states the server test-file and browser-script counts")
    if int(m.group(1)) != test_files or int(m.group(2)) != browsers:
        fail(f"AGENTS.md says {m.group(1)} test files and {m.group(2)} browser scripts, "
             f"repo has {test_files} and {browsers}")

    m = re.search(
        r"(\d+) files, ~9k LOC.*?(\d+) `\*\.test\.mjs` suites.*?"
        r"(\d+) `\*\.browser\.mjs`.*?imported by (\d+) suites",
        tests_doc, re.S,
    )
    if not m:
        fail("server/tests/AGENTS.md no longer states the file, suite, browser and harness counts")
    claimed = [int(g) for g in m.groups()]
    actual = [test_files, suites, browsers, harness_users]
    if claimed != actual:
        fail(f"server/tests/AGENTS.md says files/suites/browser/harness {claimed}, "
             f"repo has {actual}")

    android_dir = ROOT / "android/app/src/androidTest/java/com/diplomaquest/nativeapp"
    instrumented = list(android_dir.glob("*.kt"))
    classes = [p for p in instrumented if p.stem.endswith("Test")]
    helpers = len(instrumented) - len(classes)
    jvm = len(list((ROOT / "android/app/src/test").rglob("*.kt")))
    m = re.search(r"\((\d+) instrumented classes \+ (\d+) helpers, (\d+) JVM unit test files\)", root_doc)
    if not m:
        fail("AGENTS.md no longer states the Android test counts")
    claimed = [int(g) for g in m.groups()]
    actual = [len(classes), helpers, jvm]
    if claimed != actual:
        fail(f"AGENTS.md says Android classes/helpers/JVM {claimed}, repo has {actual}")

    # A hard-coded document count rots the same way the table count did; the docs
    # name the documents instead.
    if re.search(r"\b\d+ committed evidence documents", docs_doc):
        fail("docs/AGENTS.md pins a numeric document count; name the documents instead")

    # A hard-coded test count in PILOT_READINESS would rot; demand the file
    # describes npm test without a pass/fail number.
    if re.search(r"npm test\s*#\s*\d+/\d+", pilot_doc):
        fail("docs/PILOT_READINESS.md pins a numeric npm test count")

    for label, needle, path in REQUIRED_ANCHORS:
        if needle:
            if needle not in read(path):
                fail(f"{label} but {path} does not contain {needle!r}")
        elif not (ROOT / path).exists():
            fail(f"{label} but {path} is missing")

    version_parity(root_doc)
    deployment_parity()

    print(f"docs-truth: OK ({workflows} workflows, {tables} tables, "
          f"{test_files} test files, {suites} suites, {browsers} browser scripts, "
          f"{len(classes)} Android classes, anchors verified)")
    return 0


if __name__ == "__main__":
    sys.exit(main())
