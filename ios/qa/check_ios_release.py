"""Verify a published unsigned IPA against the metadata the sideload source serves.

The server only advertises a build whose release.json agrees with the file on disk, and a
market that downloads a truncated or swapped archive fails on the phone. This runs the same
checks without the server, plus the archive layout: an .ipa is a zip whose entries live under
Payload/DiplomaQuest.app/, with ditto's __MACOSX/ resource-fork sidecars tolerated.

Run: python3 ios/qa/check_ios_release.py [directory]
The default directory is server/public/ipa; a missing release.json is reported, not failed,
because "no build published yet" is a valid state before the first sideload release.
"""

import datetime
import hashlib
import json
import re
import sys
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent.parent
DEFAULT = ROOT / "server" / "public" / "ipa"
APP_BUNDLE = "Payload/DiplomaQuest.app"
NAME = re.compile(r"^diploma-quest-(\d{1,3}\.\d{1,3}\.\d{1,3})-([a-f0-9]{12})\.ipa$")

failures = []

def fail(message):
    failures.append(message)

def check_metadata(directory):
    release_path = directory / "release.json"
    if not release_path.is_file():
        return None
    try:
        release = json.loads(release_path.read_text())
    except ValueError as error:
        fail("release.json is not valid JSON: %s" % error)
        return None
    if not isinstance(release, dict):
        fail("release.json has to hold an object")
        return None

    version = str(release.get("version", ""))
    build = release.get("build")
    commit = str(release.get("commit", ""))
    digest = str(release.get("sha256", ""))
    size = release.get("size")
    published = str(release.get("publishedAt", ""))

    if not NAME.match("diploma-quest-%s-%s.ipa" % (version, commit[:12])):
        fail("version %r is not a three-part version" % version)
    if not isinstance(build, int) or isinstance(build, bool) or build < 1:
        fail("build has to be a positive integer (got %r)" % (build,))
    if not re.fullmatch(r"[a-f0-9]{40}", commit):
        fail("commit has to be a full 40-character sha (got %r)" % commit)
    if not re.fullmatch(r"[a-f0-9]{64}", digest):
        fail("sha256 has to be 64 lowercase hex characters")
    if not isinstance(size, int) or isinstance(size, bool) or size < 1024:
        fail("size has to be an integer of at least 1024 bytes (got %r)" % (size,))
    try:
        datetime.datetime.fromisoformat(published.replace("Z", "+00:00"))
    except ValueError:
        fail("publishedAt is not an ISO-8601 timestamp (got %r)" % published)

    filename = "diploma-quest-%s-%s.ipa" % (version, commit[:12])
    archive = directory / filename
    if not archive.is_file():
        fail("%s is missing; the source would advertise a build that cannot be downloaded" % filename)
        return None
    if isinstance(size, int) and archive.stat().st_size != size:
        fail("%s is %d bytes but release.json says %d" % (filename, archive.stat().st_size, size))
    actual = hashlib.sha256(archive.read_bytes()).hexdigest()
    if actual != digest:
        fail("%s hashes to %s but release.json says %s" % (filename, actual, digest))
    return archive

def check_archive(archive):
    if not zipfile.is_zipfile(archive):
        fail("%s is not a zip archive, so no market can unpack it" % archive.name)
        return
    with zipfile.ZipFile(archive) as bundle:
        names = bundle.namelist()
    if not names:
        fail("%s is empty" % archive.name)
        return
    for name in names:
        if not name.startswith("Payload/") and not name.startswith("__MACOSX/"):
            fail("%s holds %r outside Payload/, which installers reject" % (archive.name, name))
            break
    for required in (APP_BUNDLE + "/Info.plist", APP_BUNDLE + "/DiplomaQuest", APP_BUNDLE + "/PrivacyInfo.xcprivacy"):
        if required not in names:
            fail("%s is missing %s" % (archive.name, required))

def main():
    directory = Path(sys.argv[1]).resolve() if len(sys.argv) > 1 else DEFAULT
    archive = check_metadata(directory)
    if archive is not None:
        check_archive(archive)
    if failures:
        for failure in failures:
            print("FAIL " + failure)
        print("%d problem(s) in the published iOS build" % len(failures))
        return 1
    if archive is None:
        print("No iOS build is published in %s; the source will advertise none until one lands" % directory)
        return 0
    print("iOS release OK: %s matches release.json and unpacks to %s/" % (archive.name, APP_BUNDLE))
    return 0

if __name__ == "__main__":
    sys.exit(main())
