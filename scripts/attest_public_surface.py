#!/usr/bin/env python3
"""Outside-in attestation of the public surface, run from Bitbucket Pipelines.

The GitHub Actions watchdogs (`dq-uptime`, `dq-watchdog`, `dq-runner-watchdog`) run in
the same account and on the same host as the deploy pipeline they guard. This script is
the independent second pair of eyes: it runs on a Bitbucket-hosted runner with no
repository secrets, reads only public endpoints (the GitHub repository is public, so
its Actions API answers without a token), and fails when one of these observable
contracts breaks:

  * the served APK bytes verify against the pinned production signing certificate
    and match the digest the server publishes for them;
  * the published iOS archive matches its own metadata and download path;
  * the public routes answer, the security headers keep their required values, and
    the TLS certificates keep headroom;
  * the GitHub watchdogs have run recently (dead-man's switch: a silent watchdog is
    itself an outage, and only an outside observer can see it).

It never treats a Cloudflare challenge or an unexpected redirect as a pass: an edge
that blocks the probe has not proven the origin is healthy.

Usage:
    python3 scripts/attest_public_surface.py [--base URL] [--skip-apk]

Exit 0 when every check passes, 1 otherwise. Stdlib only; the APK is verified with
`deployment/verify_apk_signature.py` read from the checkout.
"""

import argparse
import datetime
import hashlib
import json
import ssl
import socket
import sys
import tempfile
import urllib.error
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "deployment"))
import verify_apk_signature  # noqa: E402

DEFAULT_BASE = "https://quest.pixelthis.app"
LOCK_HOST = "https://lock.pixelthis.app"
BROWSER_UA = (
    "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) "
    "Chrome/131 Safari/537.36"
)
GITHUB_API = "https://api.github.com/repos/daggerstuff/diploma-quest/actions/workflows"
# Limits reflect the observed cadence, not the cron text: GitHub throttles scheduled
# workflows to roughly one run per 6-7 hours under load (dq-watchdog's */15 cron
# actually lands ~6.5h apart), and restore-capability is weekly.
WATCHDOG_MAX_AGE_HOURS = {
    "dq-uptime.yml": 12,
    "dq-watchdog.yml": 12,
    "dq-runner-watchdog.yml": 12,
    "restore-capability.yml": 9 * 24,
}
# (header, validator) pairs: the value must still enforce the policy the Caddyfile sets,
# so a disabled HSTS or a permissive frame policy fails the attestation.
REQUIRED_HEADERS = {
    "strict-transport-security": lambda value: "max-age=" in value.lower()
    and int(value.lower().split("max-age=")[1].split(";")[0].strip() or 0) >= 86400,
    "x-content-type-options": lambda value: value.strip().lower() == "nosniff",
    "x-frame-options": lambda value: value.strip().upper() in {"DENY", "SAMEORIGIN"},
    "referrer-policy": lambda value: value.strip().lower() != "unsafe-url",
    "content-security-policy": lambda value: "frame-ancestors 'none'" in value.lower(),
}
APK_MAX_BYTES = 100 * 1024 * 1024
MAX_BODY_BYTES = 1024 * 1024


def get(url, *, ua=BROWSER_UA, timeout=30, max_bytes=MAX_BODY_BYTES):
    """Fetch a URL without following redirects and bound the body size.

    A redirect that lands on a 200 page must not hide a broken route, and a huge body
    must not exhaust the runner before a size cap is checked.
    """
    request = urllib.request.Request(url, headers={"User-Agent": ua}, method="GET")

    class _NoRedirect(urllib.request.HTTPRedirectHandler):
        def redirect_request(self, *args, **kwargs):
            return None

    opener = urllib.request.build_opener(_NoRedirect)
    try:
        with opener.open(request, timeout=timeout) as response:
            chunks, total = [], 0
            while True:
                chunk = response.read(65536)
                if not chunk:
                    break
                total += len(chunk)
                if total > max_bytes:
                    return 599, dict(response.headers), b""
                chunks.append(chunk)
            return response.status, dict(response.headers), b"".join(chunks)
    except urllib.error.HTTPError as error:
        return error.code, dict(error.headers), error.read(max_bytes)


def is_cloudflare_challenge(headers, body):
    lowered = {name.lower(): value for name, value in headers.items()}
    if lowered.get("cf-mitigated", "").lower() == "challenge":
        return True
    text = body.decode("utf-8", "replace")[:4000]
    return any(marker in text for marker in (
        "Just a moment", "cf-chl-", "Attention Required", "Enable JavaScript and cookies",
    ))


def check_routes(base):
    failures = []
    for path in ("/api/bootstrap", "/api/countdown", "/", "/ios", "/lock/",
                 "/altstore.json", "/api/ios-release"):
        status, headers, body = get(base + path)
        if status == 200:
            continue
        if status == 403 and is_cloudflare_challenge(headers, body):
            failures.append(f"{path}: Cloudflare challenge (edge up, origin unverified)")
        elif status in (301, 302, 303, 307, 308):
            failures.append(f"{path}: redirected ({status})")
        else:
            failures.append(f"{path}: answered {status}")
    return failures


def check_headers(base):
    failures = []
    status, headers, _ = get(base + "/")
    if status != 200:
        return [f"/ answered {status}"]
    lowered = {name.lower(): value for name, value in headers.items()}
    for name, valid in REQUIRED_HEADERS.items():
        value = lowered.get(name)
        if value is None:
            failures.append(f"missing security header {name}")
        elif not valid(value):
            failures.append(f"security header {name} has an unexpected value: {value!r}")
    return failures


def certificate_days(hostname):
    context = ssl.create_default_context()
    with socket.create_connection((hostname, 443), timeout=20) as sock:
        with context.wrap_socket(sock, server_hostname=hostname) as tls:
            certificate = tls.getpeercert()
    expires = datetime.datetime.strptime(certificate["notAfter"], "%b %d %H:%M:%S %Y %Z")
    expires = expires.replace(tzinfo=datetime.timezone.utc)
    now = datetime.datetime.now(datetime.timezone.utc)
    return (expires - now).days


def check_certificates():
    failures = []
    for hostname in ("quest.pixelthis.app", "lock.pixelthis.app"):
        days = certificate_days(hostname)
        print(f"{hostname}: certificate expires in {days} days")
        if days < 10:
            failures.append(f"{hostname}: certificate expires in {days} days")
    return failures


def check_lock_host():
    status, headers, body = get(LOCK_HOST + "/")
    if status == 200:
        return []
    if status == 403 and is_cloudflare_challenge(headers, body):
        return ["lock host: Cloudflare challenge (edge up, origin unverified)"]
    return [f"lock host: answered {status}"]


def check_apk(base):
    failures = []
    status, _, body = get(base + "/api/app-release")
    if status != 200:
        return [f"/api/app-release answered {status}"]
    release = json.loads(body)
    if not release.get("available"):
        return ["/api/app-release reports no published release"]
    digest = release.get("sha256", "")
    path = release.get("downloadPath", "")
    if not path.startswith("/apk/") or not digest:
        return ["/api/app-release carries no usable digest or download path"]
    status, _, apk = get(base + path, max_bytes=APK_MAX_BYTES)
    if status != 200:
        return [f"{path} answered {status}"]
    if len(apk) > APK_MAX_BYTES:
        return [f"{path} exceeds the {APK_MAX_BYTES} byte cap"]
    if hashlib.sha256(apk).hexdigest() != digest:
        failures.append(f"{path} bytes do not match the digest /api/app-release publishes")
    pinned = json.loads((ROOT / "deployment" / "android-signing-identity.json").read_text())
    wanted = pinned["certificate_sha256"]
    with tempfile.NamedTemporaryFile(suffix=".apk") as handle:
        handle.write(apk)
        handle.flush()
        try:
            signer = verify_apk_signature.verify(handle.name, wanted)
            print(f"APK signer_certificate_sha256={signer}")
        except verify_apk_signature.Bad as failure:
            failures.append(f"APK signature check failed: {failure}")
    latest_status, _, latest = get(base + "/apk/diploma-quest-latest.apk",
                                   max_bytes=APK_MAX_BYTES)
    if latest_status != 200:
        failures.append(f"/apk/diploma-quest-latest.apk answered {latest_status}")
    elif hashlib.sha256(latest).hexdigest() != digest:
        failures.append("/apk/diploma-quest-latest.apk differs from the published release digest")
    return failures


def check_ios(base):
    failures = []
    status, _, body = get(base + "/api/ios-release")
    if status != 200:
        return [f"/api/ios-release answered {status}"]
    release = json.loads(body)
    if not release.get("available"):
        return ["/api/ios-release reports no published release"]
    path = release.get("downloadPath", "")
    digest = release.get("sha256", "")
    if not path.startswith("/ipa/") or not digest:
        return ["/api/ios-release carries no usable digest or download path"]
    status, _, archive = get(base + path, max_bytes=APK_MAX_BYTES)
    if status != 200:
        return [f"{path} answered {status}"]
    if len(archive) != release.get("size"):
        failures.append(f"{path} size does not match /api/ios-release")
    if hashlib.sha256(archive).hexdigest() != digest:
        failures.append(f"{path} bytes do not match the digest /api/ios-release publishes")
    return failures


def check_watchdogs(now=None):
    failures = []
    now = now or datetime.datetime.now(datetime.timezone.utc)
    for workflow, max_age in WATCHDOG_MAX_AGE_HOURS.items():
        url = f"{GITHUB_API}/{workflow}/runs?per_page=1&status=completed"
        status, _, body = get(url, ua="diploma-quest-attest")
        if status != 200:
            failures.append(f"GitHub runs API for {workflow} answered {status}")
            continue
        runs = json.loads(body).get("workflow_runs", [])
        if not runs:
            failures.append(f"{workflow} has no completed run")
            continue
        updated = datetime.datetime.fromisoformat(runs[0]["updated_at"].replace("Z", "+00:00"))
        age_hours = (now - updated).total_seconds() / 3600
        print(f"{workflow}: last completed run {age_hours:.1f}h ago")
        if age_hours > max_age:
            failures.append(f"{workflow} last completed {age_hours:.1f}h ago (limit {max_age}h)")
    return failures


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--base", default=DEFAULT_BASE)
    parser.add_argument("--skip-apk", action="store_true")
    args = parser.parse_args(argv)
    checks = [
        ("routes", lambda: check_routes(args.base)),
        ("headers", lambda: check_headers(args.base)),
        ("certificates", check_certificates),
        ("lock host", check_lock_host),
        ("ios release", lambda: check_ios(args.base)),
        ("watchdogs", check_watchdogs),
    ]
    if not args.skip_apk:
        checks.insert(4, ("apk release", lambda: check_apk(args.base)))
    failures = []
    for name, check in checks:
        try:
            problems = check()
        except Exception as error:  # a probe that cannot run is a failed probe
            problems = [f"{name}: probe raised {type(error).__name__}: {error}"]
        if problems:
            failures.extend(problems)
            for problem in problems:
                print(f"FAIL {problem}")
        else:
            print(f"ok   {name}")
    if failures:
        print(f"\nattestation failed: {len(failures)} problem(s)")
        return 1
    print("\nattestation ok")
    return 0


if __name__ == "__main__":
    sys.exit(main())
