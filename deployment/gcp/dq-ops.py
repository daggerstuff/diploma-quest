"""dq-ops: allowlisted maintenance/deploy operations for Diploma Quest.

Executed via `sudo -n /usr/bin/python3 /opt/dq/bin/dq-ops.py <op> [args]`.
Any operation not in the allowlist is rejected; free-form command execution is
not provided. State-changing ops require an explicit, validated full commit SHA
passed by an already-gated workflow.

There is deliberately no operation that publishes an APK. Public APK
publication lives only in android-publish.yml, which verifies the signed
artifact manifest and the pinned production certificate before an atomic
replace. The retired root refresh_apk helper selected debug artifacts and must
never return.
"""
import getpass
import hashlib
import json
import math
import os
import re
import shutil
import sqlite3
import stat
import subprocess
import sys
import tempfile
import time
from pathlib import Path
from typing import NoReturn

APP_DIR = "/opt/dq/app/repo"
# Untracked artifact directories the publishers write into and Compose bind-mounts into the API.
# The API runs with a read-only root, so runc cannot create a mountpoint under /app: the tree has
# to carry the directory itself, and this list keeps it present and runner-writable before Compose
# starts. A directory missing here does not degrade the deploy, it stops it: `compose up` failed
# with EROFS on `/app/public/ipa` and the whole release rolled back.
ARTIFACT_DIRS = ("server/public/apk", "server/public/ipa")
GIT_SSH = ("ssh -i /opt/dq/secrets/dq-deploy.key -o IdentitiesOnly=yes "
           "-o UserKnownHostsFile=/opt/dq/secrets/deploy_known_hosts "
           "-o StrictHostKeyChecking=yes -o BatchMode=yes")
# Compose project name is the deployment/ directory basename, so the data
# volume stays deployment_quest-data whether the file comes from the checkout
# or the verified serve snapshot.
VOLUME_NAME = "deployment_quest-data"
# Public paths a deploy must serve after a reload; a broken Caddyfile passes the
# container healthchecks, so the proxy is exercised through the production names.
PUBLIC_HOSTS = {"quest": "quest.pixelthis.app", "lock": "lock.pixelthis.app"}
# The lock hostname is a Cloudflare Workers custom domain (quest-to-the-cap), not a Caddy
# vhost on this VM. DQ_LOCK_DOMAIN stays as the advertised wallpaper link host and the name
# the public-health workflow asks for; the default above is the fallback when the file does
# not set it.
DEFAULT_LOCK_HOST = PUBLIC_HOSTS["lock"]
# The quest vhost comes from DQ_DOMAIN when the deployment environment names one, so a host
# serving a different name gates on that name instead of the compiled production default.
DEFAULT_QUEST_HOST = PUBLIC_HOSTS["quest"]
HOSTNAME_RE = re.compile(r"^(?=.{1,253}$)([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,}$")
IPV4_RE = re.compile(r"^\d{1,3}(?:\.\d{1,3}){3}$")
# An AAAA answer is an answer even when it is not a plain address - an IPv4-mapped
# `::ffff:1.2.3.4` still sends the client somewhere this VM does not serve.
IPV6_ANSWER_RE = re.compile(r"^[0-9a-fA-F:.]+$")
METADATA_ADDRESS_URL = (
    "http://metadata.google.internal/computeMetadata/v1/instance/network-interfaces/0/"
    "access-configs/0/external-ip"
)
PUBLIC_PATHS = (
    ("quest", "/api/bootstrap", ("application/json",), None),
    ("quest", "/", ("text/html",), None),
    ("quest", "/apk/diploma-quest-latest.apk",
     ("application/vnd.android.package-archive", "application/octet-stream"), None),
)
# The lock surface is not a vhost on this host: lock.pixelthis.app is a Cloudflare
# Workers custom domain (#116), so Caddy here holds no certificate for it and its DNS
# does not point at this VM. A deploy gate that pinned it failed a correct release on
# 2026-12-05. The dq-public-health workflow probes that hostname unpinned instead, and
# `lock_host` stays because that workflow asks this helper for the configured name.
# The iOS sideload surface answers on the quest host, so a deploy that drops the guide, the
# AltStore source or the release manifest still passes every route above. Like the lock paths
# these follow the snapshot being served, so a rollback to a release that predates the feature
# still moves its stamp. `/ipa/diploma-quest-latest.ipa` is deliberately not probed: it answers
# 302 only once a build is published and 404 until then, which no route gate can expect.
SIDELOAD_CAPABILITY_PATH = "server/ios-release.mjs"
SIDELOAD_PATHS = (
    ("quest", "/ios", ("text/html",), None),
    ("quest", "/altstore.json", ("application/json",), None),
    ("quest", "/api/ios-release", ("application/json",), None),
)
ENV_FILE = "/opt/dq/secrets/deployment.env"
# The override exists so the operations can run against a scratch data dir and
# state dir in tests; sudo's env_reset means an unprivileged caller cannot set it.
STATE_DIR = os.environ.get("DQ_OPS_STATE_DIR", "/opt/dq/state")
BACKUP_DIR = "/opt/dq/backups"
BACKUP_SCRIPT = "/opt/dq/bin/dq-backup.sh"
SNAPSHOT_SCRIPT = "/opt/dq/bin/sqlite_snapshot.mjs"
VERIFY_SCRIPT = "/opt/dq/bin/verify-backup.py"
TUNNEL_UNIT = "cloudflared-dq.service"
OPS = {
    "status", "diagnostics", "deploy", "restart", "health", "ensure_serving",
    "rollback", "reject", "restore", "backup_check", "runner_check", "recover", "restore_check",
    "repair_permissions", "lock_host", "password-reset", "mfa-reset",
}
ALLOWED_SERVICES = {"api", "caddy"}
SHA_OK = re.compile(r"^[0-9a-f]{40}$")
ARCHIVE_OK = re.compile(r"^/opt/dq/backups/dq-data-[0-9]{8}T[0-9]{6}Z\.tar\.gz$")
# Bumped only when a deploy depends on a new helper capability. A host never installs a
# helper below this version, so a rollback cannot leave a copy that cannot repair host
# ownership, install the next release, or verify its public routes. Version 3 added
# repair_permissions and the checkout ownership repair that recovery runs. Version 4
# verifies the iOS sideload routes: rolling back to a version-3 release would otherwise
# install its helper, and every later `ensure_serving`/`restart` on that host would go
# back to the shorter route list without saying so.
# Version 5 stops gating the lock hostname from a deploy: it is served by a Cloudflare
# worker, so a v4 helper pins a host this VM does not answer and fails every deploy.
# Version 9 ships sqlite_snapshot.mjs next to dq-backup.sh: the backup script runs the
# snapshot script from beside itself, so a helper that ships the backup script alone
# leaves an installed backup that fails immediately.
# Version 10 points dq-backup.sh at the replacement GCP daphne host (34.170.63.175) so
# a rollback cannot revert backups to the retired OVH IP.
# Version 11 adds `mfa-reset`: a learner who loses the authenticator and the recovery
# codes needs the second factor cleared without an operator hand-edit of the database.
HELPER_VERSION = 11
# The canonical repository is the trust anchor for helper installs: compiled in
# here, or named by the root-owned /etc/dq-ops/trusted.json when that file exists.
# remote.origin.url lives in the runner-writable .git/config and is never read.
CANONICAL_REPO_URL = "git@github.com:daggerstuff/diploma-quest.git"
TRUSTED_CONFIG_FILE = "/etc/dq-ops/trusted.json"
# The trust anchor for helper installs and serve snapshots is a bare repository
# under /opt/dq/state, which dq-runner cannot write. Fetching, ancestry checks,
# and file reads all run against it, so the runner-owned checkout's config,
# hooks, refs, and replace refs never reach a root-run decision.
TRUSTED_GIT_DIR = "/opt/dq/state/trusted.git"
# Compose runs against an archive of a verified commit extracted here, so the
# Compose configuration root applies is never the runner-writable checkout.
SERVE_DIR = "/opt/dq/state/serve"


class HelperRefused(Exception):
    """A helper the trusted master does not carry, or that cannot be read.

    A deploy exits on it; recovery reports it and keeps the installed copy.
    """


class SnapshotFailed(Exception):
    """A verified serve snapshot could not be built.

    A deploy exits on it; recovery reports it and falls back to the snapshot
    that is already installed, if any.
    """


def die(code, msg, **extra) -> NoReturn:
    print(json.dumps({"ok": False, "error": msg, **extra}))
    sys.exit(code)


def out(data, code=0):
    print(json.dumps({"ok": code == 0, **data}))
    sys.exit(code)


def run(cmd, cwd=None, timeout=180, extra_env=None):
    # The checkout is dq-runner-owned while dq-ops runs as root, so git takes no
    # configuration from anything the runner can write: inherited GIT_* env
    # (including GIT_CONFIG_PARAMETERS) is dropped, and the global and system
    # config files are pinned to /dev/null. The per-command flags in git() close
    # the hooks and fsmonitor channels the repo config could still open.
    # GIT_NO_REPLACE_OBJECTS keeps refs/replace/* in the checkout from
    # substituting the content a verified commit name resolves to.
    e = {key: value for key, value in os.environ.items()
         if not key.startswith("GIT_")}
    e["PATH"] = "/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin"
    e["DEBIAN_FRONTEND"] = "noninteractive"
    e["GIT_CONFIG_NOSYSTEM"] = "1"
    e["GIT_CONFIG_SYSTEM"] = "/dev/null"
    e["GIT_CONFIG_GLOBAL"] = "/dev/null"
    e["GIT_NO_REPLACE_OBJECTS"] = "1"
    e["GIT_CONFIG_COUNT"] = "1"
    e["GIT_CONFIG_KEY_0"] = "safe.directory"
    e["GIT_CONFIG_VALUE_0"] = APP_DIR
    if extra_env:
        e.update(extra_env)
    try:
        p = subprocess.run(cmd, cwd=cwd, env=e, capture_output=True,
                           text=True, timeout=timeout, check=False)
        return p.returncode, p.stdout, p.stderr
    except subprocess.TimeoutExpired:
        return 124, "", f"timeout after {timeout}s"


def sh(cmd_str, cwd=None, timeout=180):
    return run(["/bin/bash", "-c", cmd_str], cwd=cwd, timeout=timeout)


def git(args, timeout=180, extra_env=None):
    """Run git over the checkout with the runner's hook and config channels closed.

    dq-ops runs as root against a dq-runner-owned checkout, so refs, hooks, and
    config under APP_DIR/.git are attacker-controlled. Every invocation pins the
    git directory explicitly and disables hooks and fsmonitor on the command
    line, where nothing under the checkout can override them.
    """
    return run(["/usr/bin/git", "-C", APP_DIR,
                "--git-dir=" + APP_DIR + "/.git",
                "-c", "core.hooksPath=/dev/null",
                "-c", "core.fsmonitor=false", *args],
               timeout=timeout, extra_env=extra_env)


def trusted_git(args, timeout=180):
    """Run git against the root-owned trusted object store.

    TRUSTED_GIT_DIR lives under /opt/dq/state, which dq-runner cannot write, so
    its config, hooks, refs, and replace refs are not runner-controlled. Every
    commit a root-run decision trusts is authenticated here: the fetch that
    fills it, the ancestry checks, and the file reads.
    """
    return run(["/usr/bin/git",
                "--git-dir=" + TRUSTED_GIT_DIR,
                "--no-replace-objects",
                "-c", "core.hooksPath=/dev/null",
                "-c", "core.fsmonitor=false", *args], timeout=timeout)


def serve_stamp_path():
    return os.path.join(STATE_DIR, "serve.json")


def serve_dir_for(sha):
    return os.path.join(SERVE_DIR, sha)


def compose_root():
    """The tree whose deployment/compose.yaml root applies.

    Once a verified snapshot exists, Compose runs against it so the
    configuration root applies is never the runner-writable checkout. Each
    served commit gets its own directory, so a changed snapshot changes the
    Compose file path and Docker recreates the API's bind mount rather than
    reusing a container attached to a deleted tree. Before the first deploy
    the checkout is the only source; ops that apply configuration always
    build the snapshot first.
    """
    stamped = load_json(serve_stamp_path(), {}).get("sha")
    if stamped:
        return serve_dir_for(stamped)
    return APP_DIR


def _snapshot_ready(root):
    """True when root holds a completed snapshot Compose can actually use."""
    deployment_dir = os.path.join(root, "deployment")
    compose_yaml = os.path.join(deployment_dir, "compose.yaml")
    return (os.path.isdir(deployment_dir) and not os.path.islink(deployment_dir)
            and os.path.isfile(compose_yaml) and not os.path.islink(compose_yaml))


def ensure_artifact_host_dirs():
    """Keep the publishers' artifact directories present and runner-writable.

    Compose bind-mounts each of them into the API at /app/public/<name>, and Docker
    creates a missing mountpoint root-owned, which would lock the dq-runner publisher
    out of the directory it must write. A missing directory also stops the container
    outright: the API root is read-only, so runc cannot make the mountpoint under /app
    and `compose up` fails with EROFS. Nothing is created before the checkout itself
    exists, so an early status call cannot leave a stub repo behind.
    """
    if not os.path.isdir(os.path.join(APP_DIR, ".git")):
        return
    for rel in ARTIFACT_DIRS:
        host_dir = _confined_dir(APP_DIR, rel)
        if host_dir is None:
            continue
        run(["/bin/chown", "dq-runner:dq-runner", host_dir], timeout=30)


def _confined_dir(root, rel):
    """Create rel under root component by component, refusing symlinks.

    The deploy runner controls the checkout, so a symlinked component here
    would aim a root chown at whatever it points to - including a protected
    host directory. Each level is lstat'ed before it is used, and only a real
    directory chain rooted inside the checkout is ever returned.
    """
    base = os.path.realpath(root)
    current = base
    for part in rel.split("/"):
        current = os.path.join(current, part)
        if os.path.islink(current):
            return None
        try:
            os.mkdir(current)
        except FileExistsError:
            if not os.path.isdir(current):
                return None
        except OSError:
            return None
    if os.path.realpath(current) != current or not current.startswith(base + os.sep):
        return None
    return current


def compose(*args, timeout=180):
    root = compose_root()
    if root != APP_DIR:
        sync_serve_apk(root)
    ensure_artifact_host_dirs()
    return run(["/usr/bin/docker", "compose",
                "--env-file", ENV_FILE,
                "-f", os.path.join(root, "deployment", "compose.yaml"), *args],
               cwd=os.path.join(root, "deployment"), timeout=timeout)


def runner_units():
    rc, o, _ = run(["/usr/bin/systemctl", "list-unit-files",
                    "actions.runner.*.service", "--no-legend"])
    if rc != 0:
        return []
    return [line.split()[0] for line in o.splitlines() if line.strip()]


def current_sha():
    rc, stdout, _ = git(["rev-parse", "HEAD"])
    return stdout.strip() if rc == 0 else None


def load_json(path, default):
    try:
        with open(path) as f:
            return json.load(f)
    except (OSError, UnicodeDecodeError, json.JSONDecodeError):
        return default


def deployed_stamp():
    return load_json(os.path.join(STATE_DIR, "deployed.json"), {})


def rejected_path():
    return os.path.join(STATE_DIR, "rejected.json")


def rejected_sha():
    return load_json(rejected_path(), {}).get("sha")


def mark_rejected(sha):
    os.makedirs(STATE_DIR, exist_ok=True)
    with open(rejected_path(), "w") as f:
        json.dump({"sha": sha}, f)


def clear_rejected():
    try:
        os.remove(rejected_path())
    except OSError:
        pass


def write_stamp(sha, record_previous=True):
    os.makedirs(STATE_DIR, exist_ok=True)
    history = load_json(os.path.join(STATE_DIR, "deploy_history.json"), [])
    if not record_previous:
        history = [entry for entry in history if entry.get("sha") != sha]
    prev = deployed_stamp()
    if record_previous and prev.get("sha") and prev.get("sha") != sha:
        history.insert(0, {"sha": prev["sha"], "at": prev.get("at")})
    history = history[:10]
    stamp = {"sha": sha,
             "at": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())}
    with open(os.path.join(STATE_DIR, "deployed.json"), "w") as f:
        json.dump(stamp, f)
    with open(os.path.join(STATE_DIR, "deploy_history.json"), "w") as f:
        json.dump(history, f)
    return stamp, history


def restore_volume_owner():
    """Keep quest-data owned by the API runtime user.

    The API runs as root with cap_drop ALL, so it cannot override file ownership.
    A volume that drifts to another uid turns the SQLite database read-only and the
    recreated container fails its healthcheck while Caddy serves 502. Repair runs
    before the pre-deploy backup because that backup checkpoints SQLite through the
    running container and would fail on a read-only database.
    """
    rc, out_mp, err = run(["/usr/bin/docker", "volume", "inspect",
                           VOLUME_NAME, "--format", "{{.Mountpoint}}"], timeout=60)
    if rc != 0:
        if "no such volume" in (err or "").lower():
            return
        die(6, "volume inspection failed", stderr=(err or "")[-300:])
    mountpoint = out_mp.strip()
    if not mountpoint:
        die(6, "volume mountpoint unavailable")
    rc, _, err = run(["/bin/chown", "-R", "root:root", mountpoint], timeout=300)
    if rc != 0:
        die(7, "volume ownership repair failed", stderr=(err or "")[-300:])
    return mountpoint


def restore_repo_owner():
    """Keep the repo checkout and public APK directories owned by dq-runner:dq-runner.

    dq-ops runs as root, so files checked out by git reset or copied during sync_apk_directory
    can drift to root:root. The checkout and public APK directory must remain writable by the
    unprivileged dq-runner user so signed artifact publishing succeeds.
    """
    if not os.path.isdir(APP_DIR):
        return
    rc, _, err = run(["/bin/chown", "-R", "dq-runner:dq-runner", APP_DIR], timeout=120)
    if rc != 0:
        die(7, "repo ownership repair failed", stderr=(err or "")[-300:])


def _regular_file(path):
    try:
        return stat.S_ISREG(path.lstat().st_mode)
    except OSError:
        return False


def _same_content(one, other):
    """Compare two regular files in chunks; an unreadable file never matches."""
    try:
        with open(one, "rb") as left, open(other, "rb") as right:
            while True:
                block = left.read(1024 * 1024)
                if block != right.read(1024 * 1024):
                    return False
                if not block:
                    return True
    except OSError:
        return False


def _manifest_matches(latest, manifest):
    """A manifest older than the installer still counts when it describes it.

    A republication rewrites identical bytes before touching the manifest, so a
    stale manifest timestamp does not by itself invalidate the pair.
    """
    try:
        with open(manifest, encoding="utf-8") as handle:
            recorded = json.load(handle).get("sha256")
    except (OSError, ValueError):
        return False
    if not isinstance(recorded, str) or len(recorded) != 64:
        return False
    digest = hashlib.sha256()
    try:
        with open(latest, "rb") as handle:
            for block in iter(lambda: handle.read(1024 * 1024), b""):
                digest.update(block)
    except OSError:
        return False
    return digest.hexdigest() == recorded


def sync_apk_directory():
    """Mirror the published installer artifacts from the newest layout to the other.

    APKs and release metadata are untracked runtime files. The layout with the newest
    latest installer is authoritative: its set is copied to the other layout and any
    extra APK or release.json there is removed, so publication retention survives and a
    rollback cannot resurrect an older download. Symlinks are never followed or copied.
    """
    repo = Path(APP_DIR)
    legacy_apk = repo / "diploma-quest-v3" / "public" / "apk"
    server_apk = repo / "server" / "public" / "apk"
    if not (legacy_apk.is_dir() and server_apk.is_dir()):
        return
    if legacy_apk.is_symlink() or server_apk.is_symlink():
        die(7, "public APK directory is a symlink")

    def ranked(directory):
        latest = directory / "diploma-quest-latest.apk"
        if not _regular_file(latest):
            return -1.0, False
        manifest = directory / "release.json"
        if not _regular_file(manifest):
            return latest.lstat().st_mtime, False
        # The publisher writes release.json last, so a manifest that predates the
        # latest installer is an interrupted publication unless it still describes
        # the bytes on disk.
        if (manifest.lstat().st_mtime >= latest.lstat().st_mtime
                or _manifest_matches(latest, manifest)):
            return latest.lstat().st_mtime, True
        return latest.lstat().st_mtime, False

    server_rank = ranked(server_apk)
    legacy_rank = ranked(legacy_apk)
    if server_rank[0] < 0 and legacy_rank[0] < 0:
        return
    # A layout without release.json is a partial mirror; never let it win on the
    # latest installer's timestamp alone.
    if server_rank[1] != legacy_rank[1]:
        source, target = ((server_apk, legacy_apk) if server_rank[1]
                          else (legacy_apk, server_apk))
    else:
        source, target = ((server_apk, legacy_apk)
                          if server_rank[0] >= legacy_rank[0]
                          else (legacy_apk, server_apk))

    _mirror_apk_files(source, target)


def _mirror_apk_files(source, target):
    """Copy the published APK set from source into target and prune the rest.

    Copy versioned installers first and release.json last, so an interrupted
    mirror never looks complete to the next run.
    """
    target.mkdir(parents=True, exist_ok=True)
    published = [item for item in source.iterdir()
                 if (item.suffix == ".apk" or item.name == "release.json")
                 and _regular_file(item)]
    published.sort(key=lambda item: (item.name == "release.json",
                                     item.name == "diploma-quest-latest.apk"))
    keep = {item.name for item in published}
    for item in published:
        destination = target / item.name
        # Content decides: a same-size file with a fresh timestamp can still be a
        # stale manifest whose installer no longer exists, and skipping it would
        # leave update metadata that names a pruned download.
        if _regular_file(destination) and _same_content(item, destination):
            continue
        temp = None
        try:
            handle, temp = tempfile.mkstemp(dir=target, prefix=".sync-", suffix=".tmp")
            os.close(handle)
            shutil.copyfile(item, temp, follow_symlinks=False)
            shutil.copystat(item, temp, follow_symlinks=False)
            os.chmod(temp, 0o644)
            os.replace(temp, destination)
        except OSError as e:
            if temp and os.path.exists(temp):
                try:
                    os.unlink(temp)
                except OSError:
                    pass
            die(7, f"failed to copy artifact {item.name}", stderr=str(e))
    for item in target.iterdir():
        if (item.suffix == ".apk" or item.name == "release.json") and item.name not in keep:
            if _regular_file(item):
                try:
                    item.unlink()
                except OSError as e:
                    die(7, f"failed to remove stale artifact {item.name}", stderr=str(e))


def sync_serve_apk(root):
    """Mirror the published APK artifacts into a serve snapshot.

    Snapshots whose Compose file predates the APK bind mount still serve
    /apk/* from their own server tree, and the installers are untracked
    runtime files a commit archive cannot carry. Both historical layouts are
    mirrored so a rollback to either still serves the published bytes;
    publication can land between deploys, so this runs on every Compose call
    rather than only when the snapshot is built.
    """
    for rel in ("server/public/apk", "diploma-quest-v3/public/apk"):
        source = Path(APP_DIR) / rel
        if not source.is_dir() or source.is_symlink():
            continue
        _mirror_apk_files(source, Path(root) / rel)


def _snapshot_refuse(fatal, code, message, **extra):
    """Exit a deploy on a failed snapshot; recovery receives SnapshotFailed."""
    if fatal:
        die(code, message, **extra)
    raise SnapshotFailed(message)


def _write_serve_stamp(sha):
    os.makedirs(STATE_DIR, exist_ok=True)
    stamp = {"sha": sha,
             "at": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())}
    tmp = serve_stamp_path() + ".tmp"
    with open(tmp, "w") as f:
        json.dump(stamp, f)
    os.replace(tmp, serve_stamp_path())


def _prune_serve_snapshots(keep):
    """Drop old snapshot trees while retaining the stamped and newest few.

    A container bind-mounts the directory it was created with, so a tree a
    still-running container may reference is never the first to go.
    """
    try:
        entries = []
        for name in os.listdir(SERVE_DIR):
            path = os.path.join(SERVE_DIR, name)
            if name.startswith(".") or not os.path.isdir(path):
                continue
            try:
                entries.append((os.path.getmtime(path), name))
            except OSError:
                continue
    except OSError:
        return
    entries.sort(reverse=True)
    keep = set(keep) | {name for _, name in entries[:3]}
    for _, name in entries:
        if name not in keep:
            shutil.rmtree(os.path.join(SERVE_DIR, name), ignore_errors=True)


def ensure_serve_snapshot(sha, fatal=True):
    """Extract a verified commit into its own serve snapshot directory.

    Each served commit gets SERVE_DIR/<sha>, built in a staging directory and
    renamed into place before the stamp moves, so the snapshot an earlier
    deploy verified stays intact until its replacement is complete. The
    stamp under STATE_DIR is root-owned, so the runner cannot point Compose
    at a tree it controls.
    """
    target = serve_dir_for(sha)
    stamped = load_json(serve_stamp_path(), {}).get("sha")
    if stamped == sha and _snapshot_ready(target):
        return target
    if _snapshot_ready(target):
        # A completed snapshot of this commit already exists (the stamp was
        # lost or moved); reactivating it beats rebuilding it.
        _write_serve_stamp(sha)
        _prune_serve_snapshots({sha, stamped} if stamped else {sha})
        return target
    os.makedirs(SERVE_DIR, exist_ok=True)
    os.makedirs(STATE_DIR, exist_ok=True)
    staging = os.path.join(SERVE_DIR, ".staging-" + sha + "-" + str(os.getpid()))
    if os.path.islink(staging):
        os.unlink(staging)
    elif os.path.isdir(staging):
        shutil.rmtree(staging, ignore_errors=True)
    os.makedirs(staging, exist_ok=True)
    archive = os.path.join(STATE_DIR, "serve-snapshot.tar")
    try:
        rc, _, err = trusted_git(["archive", "--output=" + archive, sha], timeout=300)
        if rc != 0:
            _snapshot_refuse(fatal, 7, "verified commit could not be archived for serving",
                             stderr=(err or "")[-300:])
        try:
            rc, _, err = run(["/bin/tar", "-xf", archive, "-C", staging], timeout=300)
        finally:
            try:
                os.unlink(archive)
            except OSError:
                pass
        if rc != 0:
            _snapshot_refuse(fatal, 7, "verified commit archive could not be extracted",
                             stderr=(err or "")[-300:])
        # A symlinked deployment/ or compose.yaml would let the archive point
        # Compose at a tree outside the verified snapshot.
        if not _snapshot_ready(staging):
            _snapshot_refuse(fatal, 7, "verified commit has no deployment/compose.yaml to serve")
        if os.path.islink(target):
            os.unlink(target)
        elif os.path.isdir(target):
            shutil.rmtree(target)
        elif os.path.lexists(target):
            os.unlink(target)
        os.rename(staging, target)
    finally:
        if os.path.isdir(staging):
            shutil.rmtree(staging, ignore_errors=True)
    _write_serve_stamp(sha)
    _prune_serve_snapshots({sha, stamped} if stamped else {sha})
    return target


def helper_version(content):
    """Read the capability version a helper source declares; unversioned is 0."""
    match = re.search(r"^HELPER_VERSION = (\d+)$", content, re.MULTILINE)
    return int(match.group(1)) if match else 0


def canonical_repo_url():
    """The repository a helper install trusts: root-owned config or the constant.

    remote.origin.url lives in the runner-writable .git/config, so it cannot name
    the trusted source; the compiled-in URL is the default and only a file root
    controls can replace it.
    """
    trusted = load_json(TRUSTED_CONFIG_FILE, {})
    if isinstance(trusted, dict) and trusted.get("repo_url"):
        return trusted["repo_url"]
    return CANONICAL_REPO_URL


def fetch_trusted_master():
    """Return (tip, error): the master tip the canonical remote advertises.

    The fetch runs against TRUSTED_GIT_DIR, a bare repository under /opt/dq/state
    that dq-runner cannot write. Its config carries no url.insteadOf the runner
    could plant, so the canonical URL cannot be redirected, and the fetched ref
    is itself the authenticated tip: there is no second lookup that could
    diverge from it. When the remote cannot be reached the error is returned
    and no local ref is consulted.
    """
    url = canonical_repo_url()
    if not os.path.isdir(TRUSTED_GIT_DIR):
        rc, _, err = run(["/usr/bin/git", "-c", "core.hooksPath=/dev/null",
                          "init", "--bare", TRUSTED_GIT_DIR], timeout=60)
        if rc != 0:
            return None, (err or "cannot create the trusted object store")[-400:]
    rc, _, err = trusted_git(["-c", "core.sshCommand=" + GIT_SSH,
                              "fetch", url,
                              "+refs/heads/master:refs/heads/master"],
                             timeout=180)
    if rc != 0:
        return None, (err or "")[-400:]
    rc, tip, err = trusted_git(["rev-parse", "refs/heads/master"], timeout=60)
    tip = tip.strip()
    if rc != 0 or not SHA_OK.match(tip):
        return None, "trusted master ref is not a full commit sha"
    return tip, None


def master_commit_refusal(sha, tip):
    """Return None when the trusted master carries sha, else the refusal.

    A candidate is accepted only as the advertised tip itself or as a verified
    ancestor of it in the trusted object store. The refs under the checkout's
    .git are runner-writable and never consulted.
    """
    if sha == tip:
        return None
    rc, _, _ = trusted_git(["cat-file", "-e", sha + "^{commit}"])
    if rc != 0:
        return f"commit {sha} not found in the trusted object store"
    rc, _, _ = trusted_git(["merge-base", "--is-ancestor", sha, tip])
    if rc != 0:
        return f"commit {sha} is not reachable from the trusted master tip {tip}"
    return None


def _refuse(fatal, code, message, **extra):
    """Exit a deploy on a refused helper; recovery receives HelperRefused."""
    if fatal:
        die(code, message, **extra)
    raise HelperRefused(message)


def require_master_commit(sha, tip):
    """Refuse a commit the trusted master tip does not carry.

    Deploy names a release and recovery reads HEAD from the runner-owned checkout;
    neither may become the root-run helper unless the canonical remote's advertised
    master tip contains it.
    """
    refusal = master_commit_refusal(sha, tip)
    if refusal:
        die(3, refusal, sha=sha)


def install_operator_helper(sha, tip, fatal=True):
    """Keep the installed helper at the capability the host requires.

    The release workflow runs /opt/dq/bin/dq-ops.py, which nothing refreshed, so a
    fix merged into this file stayed inactive on the host. The bytes come from a
    verified commit rather than the runner-writable working tree, are compile-checked,
    and replace the target atomically so an interruption cannot leave a half helper.
    The running process keeps its loaded code; the next invocation runs the new copy.

    The backup script ships in the same bundle. Until this change only dq-ops.py was
    installed, so a release that changed dq-backup.sh left the host running the
    previous copy: the R2 target merged as #155 never reached the timer or the
    pre-deploy gate until someone ran install-ops.sh by hand. sqlite_snapshot.mjs
    ships with it: dq-backup.sh runs the snapshot script from beside itself, so both
    are read from the same commit and a pair from mixed generations is refused
    rather than installed.

    A deploy of a release older than the installed capability must not lower the copy
    and must not leave it missing or stale: when the deployed commit's helper predates
    HELPER_VERSION, the newest trusted-master helper is installed instead. A helper
    below HELPER_VERSION is never installed, so a rollback cannot downgrade the host.

    The source commit is checked against the master tip the canonical remote
    advertised before anything is read, so a runner-owned checkout cannot hand root a
    helper the trusted master does not carry. A refused, missing, or uncompilable
    helper is fatal for a deploy; recovery passes fatal=False and receives
    HelperRefused, so the installed copy stays and service recovery continues.
    """
    refusal = master_commit_refusal(sha, tip)
    if refusal:
        _refuse(fatal, 3, refusal, sha=sha)
    source = None
    helper_body = None
    readable = False
    err = ""
    for ref in (sha, tip):
        rc, candidate, err = trusted_git(["show", ref + ":deployment/gcp/dq-ops.py"],
                                         timeout=60)
        if rc != 0 or not candidate.strip():
            continue
        readable = True
        if helper_version(candidate) >= HELPER_VERSION:
            source = ref
            helper_body = candidate
            break
    if source is None:
        if not readable:
            _refuse(fatal, 10, "helper missing from the deployed commit",
                    stderr=(err or "")[-300:])
        return False
    # helper_body is set only from a non-empty candidate that passed the version gate.
    wanted = [("dq-ops.py", helper_body or "", "python", 0o644)]
    # The backup script and the snapshot script are one pair: dq-backup.sh runs the
    # snapshot script from beside itself, so both must come from the same commit.
    body = None
    snapshot_body = None
    for ref in (source, tip):
        rc_b, candidate_b, err_b = trusted_git(
            ["show", ref + ":deployment/gcp/dq-backup.sh"], timeout=60)
        rc_s, candidate_s, err_s = trusted_git(
            ["show", ref + ":deployment/gcp/sqlite_snapshot.mjs"], timeout=60)
        if rc_b == 0 and candidate_b.strip() and rc_s == 0 and candidate_s.strip():
            body = candidate_b
            snapshot_body = candidate_s
            err = err_b + err_s
            break
    if body is None:
        _refuse(fatal, 10,
                "dq-backup.sh or sqlite_snapshot.mjs missing from the helper commit",
                stderr=(err or "")[-300:])
    wanted.append(("dq-backup.sh", body, "bash", 0o755))
    wanted.append(("sqlite_snapshot.mjs", snapshot_body, "node", 0o644))
    staged = []
    try:
        for name, body, validator, mode in wanted:
            if name == "dq-ops.py":
                target = os.path.realpath(__file__)
            elif name == "sqlite_snapshot.mjs":
                target = SNAPSHOT_SCRIPT
            else:
                target = BACKUP_SCRIPT
            try:
                with open(target) as current:
                    if current.read() == body:
                        continue
            except OSError:
                pass
            # The node validator checks the staged copy as a module: a plain .tmp name
            # would make node guess the module system, which is version-dependent.
            suffix = ".mjs" if validator == "node" else ".tmp"
            handle, temp = tempfile.mkstemp(dir=os.path.dirname(target),
                                            prefix=".dq-ops-", suffix=suffix)
            staged.append((temp, target))
            with os.fdopen(handle, "w") as out:
                out.write(body)
            os.chmod(temp, mode)
            if validator == "python":
                check = [sys.executable, "-c",
                         "import sys;compile(open(sys.argv[1]).read(),sys.argv[1],'exec')",
                         temp]
            elif validator == "node":
                check = ["node", "--check", temp]
            else:
                check = ["bash", "-n", temp]
            rc, _, err = run(check, timeout=60)
            if rc != 0:
                _refuse(fatal, 10, "staged " + name + " does not validate",
                        stderr=(err or "")[-300:])
    except BaseException:
        for temp, _ in staged:
            if os.path.exists(temp):
                os.unlink(temp)
        raise
    for temp, target in staged:
        os.replace(temp, target)
    return bool(staged)


def public_probe(hostname, path, expected_types, redirect_to, deadline, pin=True):
    """Request one public path through Caddy, retrying until the deadline.

    The host is part of the route: each configured hostname answers on its own name, so a
    probe pinned to the quest name never proves another configured host is reachable.

    Compose only proves the API container answers and Caddy runs, so a Caddyfile
    change that breaks public routing passes that gate. The request goes through
    Caddy on the production name and TLS, pinned to loopback so it tests the proxy
    rather than DNS - which is also why a pinned probe cannot prove a record. `pin=False`
    resolves the name publicly instead, so the request goes wherever clients go: that is
    the only proof that a proxied hostname reaches this host.
    """
    origin = "https://" + hostname
    pinned = " --resolve " + hostname + ":443:127.0.0.1" if pin else ""
    expected_url = origin + (redirect_to or path)
    detail = ""
    while True:
        remaining = deadline - time.time()
        if remaining <= 0:
            return False, detail, None
        budget = min(20, max(1, math.ceil(remaining)))
        # The APK route answers with a binary body: discarding it keeps that download out
        # of the text-mode subprocess. -L follows a redirect, so a redirect that leads
        # nowhere fails here instead of being counted as a served route. The fields are
        # newline-separated because a Content-Type may carry a parameter with a space
        # ("application/json; charset=utf-8"), which a space split would read as the URL.
        rc, o, err = sh("curl -fsSL -o /dev/null --max-redirs 3 "
                        "-w '%{http_code}\\n%{content_type}\\n%{url_effective}' "
                        "--max-time " + str(budget) + pinned +
                        " " + origin + path, timeout=60)
        if rc == 0:
            fields = o.strip().splitlines()
            code = fields[0].strip() if fields else ""
            content_type = fields[1].strip() if len(fields) > 1 else ""
            final_url = fields[2].strip() if len(fields) > 2 else ""
            media_type = content_type.split(";", 1)[0].strip().lower()
            # A redirect to another origin or to a different path, or a body of the wrong
            # kind, is not proof that Caddy serves this route. A route whose expected
            # landing differs from its own path (for example a redirect) is only served
            # when it lands where the site block says it does.
            if code == "200" and media_type.startswith(expected_types) and final_url == expected_url:
                return True, "", {"status": 200, "content_type": content_type, "url": final_url}
            detail = "code=" + code + " type=" + content_type + " url=" + final_url
        else:
            detail = (err or "") + (o or "")
        time.sleep(max(0.0, min(2.0, deadline - time.time())))


def volume_state():
    """Report the quest-data mountpoint and its current owner."""
    rc, mount, _ = run(["/usr/bin/docker", "volume", "inspect", VOLUME_NAME,
                        "--format", "{{.Mountpoint}}"], timeout=60)
    mountpoint = mount.strip() if rc == 0 else ""
    if not mountpoint:
        return None, None
    rc, owner, _ = run(["/usr/bin/stat", "-c", "%U:%G", mountpoint], timeout=30)
    return mountpoint, (owner.strip() if rc == 0 else None)


def served_tree(sha):
    """Every path the verified target commit carries, read once for all capability gates.

    Capabilities are read from the commit that will actually run, never from this
    helper's version and never from an HTTP 404: a release that serves the routes but
    answers one of them wrongly must still fail its gate, and a release that predates a
    feature must not fail on routes it never had. One listing answers every capability,
    so a rollback cannot land between two reads and leave a route probed against a host
    the gate never resolved.

    The tree is listed rather than asked about with `cat-file -e`, which answers the same
    non-zero status for a path the commit does not carry and for a repository it cannot
    read at all. That reading turned a timeout or a missing object into "this release
    predates the countdown": the lock routes left the gate and a deploy whose public
    surface was never probed reported success.
    """
    rc, stdout, stderr = trusted_git(["ls-tree", "-r", "--name-only", sha], timeout=60)
    if rc != 0:
        die(7, "cannot read the target commit's tree", sha=sha,
            stderr=(stderr or stdout or "")[-300:])
    return set((stdout or "").splitlines())


def env_text(raw):
    """One environment-file value with compose's quoting and comment rules.

    Compose ends an unquoted value at a `#` that follows whitespace and keeps a quoted
    value whole, so `DQ_LOCK_DOMAIN=countdown.example.com # lock host` configures the
    hostname and leaves the note behind. Stripping quotes only, as this used to, carried
    the note into the name: the hostname was read back as a name no DNS record can hold,
    and the probe pinned `--resolve` at a host that does not exist.
    """
    if raw[:1] in ('"', "'"):
        end = raw.find(raw[0], 1)
        return raw[1:end] if end > 0 else raw[1:]
    for index, char in enumerate(raw):
        if char == "#" and index and raw[index - 1] in " \t":
            return raw[:index].rstrip()
    return raw


def env_value(key):
    """A setting from the deployment environment file, with compose's precedence.

    Compose interpolates the shell environment first and --env-file second, so a probe
    that read only the file would disagree with Caddy whenever the unit overrides it.
    """
    if key in os.environ:
        return os.environ[key]
    try:
        with open(ENV_FILE) as f:
            for line in f:
                line = line.strip()
                if not line or line.startswith("#") or "=" not in line:
                    continue
                name, _, value = line.partition("=")
                if name.strip() == key:
                    return env_text(value.strip())
    except OSError:
        pass
    return None


def quest_host():
    """The quest vhost's configured name, validated, with the compiled default as the floor."""
    candidate = (env_value("DQ_DOMAIN") or DEFAULT_QUEST_HOST).strip().lower()
    if not HOSTNAME_RE.match(candidate):
        die(7, "DQ_DOMAIN is not a hostname", value=candidate[:120])
    return candidate

def lock_host():
    """The lock surface hostname's configured name, validated, with the compiled default.

    The public health probe asks which lock hostname this deployment advertises, so it
    reads it here. A value that is not a hostname is refused rather than probed.
    """
    candidate = (env_value("DQ_LOCK_DOMAIN") or DEFAULT_LOCK_HOST).strip().lower()
    if not HOSTNAME_RE.match(candidate):
        die(7, "DQ_LOCK_DOMAIN is not a hostname", value=candidate[:120])
    return candidate


def public_surface(sha):
    """The hosts and routes this deploy is probed on, from one capability read.

    Every list follows the same listing - which capabilities the served commit carries -
    so it is read once. Read twice, a rollback between the two reads could hand the route
    list a lock path whose hostname was never resolved, and the probe would pin
    `--resolve` at a name this gate never validated.

    Only hosts this VM answers are listed. The lock hostname is a Cloudflare Workers
    custom domain, so the public-health workflow probes it instead of this gate.
    """
    hosts = {"quest": quest_host()}
    paths = PUBLIC_PATHS
    if not sha:
        return hosts, paths
    served = served_tree(sha)
    if SIDELOAD_CAPABILITY_PATH in served:
        paths = paths + SIDELOAD_PATHS
    return hosts, paths


def vm_public_address():
    """The external address this instance publishes, from the GCP metadata server.

    A host with no metadata server - a developer machine, a test - has no address of its
    own to compare a record against, so it answers None and the DNS gate is skipped there
    rather than failed on a fact it cannot see.
    """
    rc, stdout, _ = run(["curl", "-fsS", "--max-time", "5",
                         "-H", "Metadata-Flavor: Google", METADATA_ADDRESS_URL], timeout=20)
    value = (stdout or "").strip()
    return value if rc == 0 and IPV4_RE.match(value) else None


def resolved_addresses(hostname, family="A"):
    """The addresses one record answers for, in the resolver's own answer order.

    The resolver is asked directly, through `dig`, and never through `getent`: the libc
    lookup honours NSS and `AI_ADDRCONFIG`, so this VM - which has no IPv6 route - was
    answered "no AAAA" whatever the zone held, and a stale AAAA record, the one that
    sends a client elsewhere, could never fail the gate. `dig` asks the question this
    deploy is judged on. A host without `dig` fails the deploy rather than passing it
    blind, which is also why `provision-host.sh` installs bind9-dnsutils.
    """
    pattern = IPV4_RE if family == "A" else IPV6_ANSWER_RE
    try:
        rc, stdout, stderr = run(
            ["dig", "+short", "+time=5", "+tries=1", hostname, family], timeout=20)
    except FileNotFoundError:
        rc, stdout, stderr = 127, "", "dig: not found"
    if rc != 0:
        die(7, "the resolver did not answer for this record", host=hostname, family=family,
            status=rc, stderr=(stderr or "").strip()[-200:])
    addresses = []
    for line in (stdout or "").splitlines():
        value = line.strip()
        if pattern.match(value) and value not in addresses:
            addresses.append(value)
    return addresses


def tunnel_active():
    """Whether the provisioned Cloudflare Tunnel is serving this host right now."""
    rc, stdout, _ = run(["/usr/bin/systemctl", "is-active", TUNNEL_UNIT], timeout=30)
    return rc == 0 and (stdout or "").strip() == "active"


def origin_instance():
    """The instance id the API stored in its data volume, or None.

    The API writes one id per volume and sends it as X-DQ-Instance on every response. That
    is what binds a public response to this deployment: the edge could reach a stale copy of
    the app on another host, and every status and content type would still match.
    """
    rc, out_mp, _ = run(["/usr/bin/docker", "volume", "inspect", VOLUME_NAME,
                         "--format", "{{.Mountpoint}}"], timeout=60)
    if rc != 0 or not out_mp.strip():
        return None
    try:
        with open(os.path.join(out_mp.strip(), "instance"), encoding="utf-8") as handle:
            value = handle.read().strip()
    except OSError:
        return None
    return value if re.fullmatch(r"[0-9a-f]{16}", value) else None


def edge_instance(hostname):
    """The X-DQ-Instance header the public name answers with, or None."""
    rc, out, _ = run(["curl", "-sS", "-D", "-", "-o", "/dev/null", "--max-time", "15",
                      "https://" + hostname + "/api/bootstrap"], timeout=30)
    if rc != 0:
        return None
    for line in (out or "").splitlines():
        if line.lower().startswith("x-dq-instance:"):
            return line.split(":", 1)[1].strip()
    return None


def cloudflare_edge(hostname):
    """True when the public name answers with Cloudflare's `cf-ray` header.

    The header is the edge's own signature: only Cloudflare adds it, so a record hijacked
    to another origin cannot produce one. It says nothing about whether the edge reaches
    this VM, which is what the unpinned route probes after it establish.
    """
    rc, out, _ = run(["curl", "-sS", "-I", "--max-time", "15",
                      "https://" + hostname + "/"], timeout=30)
    return rc == 0 and "cf-ray:" in (out or "").lower()


def emits_instance(sha):
    """True when the release being served sends the X-DQ-Instance header.

    A rollback to a release that predates the header must still deploy: those servers never
    send it, so requiring it would fail a rollback even when the edge reaches this VM. The
    served snapshot answers the question, the same way public_surface(sha) decides which
    routes a release has. An unreadable snapshot keeps the strict check rather than
    skipping it, because "cannot tell" is not "this release predates the header".
    """
    if not sha:
        return True
    try:
        with open(os.path.join(SERVE_DIR, sha, "server", "server.mjs"), encoding="utf-8") as handle:
            return "X-DQ-Instance" in handle.read()
    except OSError:
        return True


def verify_public_dns(hosts, paths, deadline, sha=""):
    """Prove every probed hostname reaches this deployment, directly or through the tunnel.

    The route probe pins the public name to loopback on purpose, which is what makes it
    independent of DNS - and therefore blind to it. A record that is missing, one still
    proxied through Cloudflare, or one carrying a stale second answer passes every route
    check while clients land somewhere else, so the record is gated here.

    Direct: every answer is this VM's own external address. One extra A answer, or any
    AAAA answer, is a client sent elsewhere and fails the deploy - this VM publishes no
    IPv6, so an AAAA record cannot be current.

    Tunnel: a proxied CNAME answers with Cloudflare's edge addresses, so comparing them
    to the VM proves nothing at all. What proves the public path is the public path: with
    `cloudflared-dq.service` running, the same routes the pinned probe just validated are
    requested again without `--resolve`, over real DNS and the edge, and must answer with
    the same status and content type. A proxied name whose tunnel is stopped, and one
    still pointing at another origin, fail here instead of passing.

    Proxied origin: an orange-clouded A record answers with edge addresses too, but the
    edge reaches this VM directly instead of through the tunnel. The address comparison is
    still meaningless, so the same unpinned proof is used - and the edge itself is what
    identifies the mode: only Cloudflare adds a `cf-ray` header, so a hijacked record
    cannot fake it. A proxied name whose edge cannot reach this origin fails on the probe.
    Cloudflare also publishes synthetic AAAA answers for a proxied hostname, so IPv6
    answers are expected here and are not the stale-record signal they are for a direct one.
    """
    address = vm_public_address()
    if address is None:
        return {"address": None, "hosts": {}, "skipped": "no metadata address"}
    tunnel = tunnel_active()
    resolved = {}
    for hostname in sorted(set(hosts.values())):
        answers4 = resolved_addresses(hostname)
        answers6 = resolved_addresses(hostname, family="AAAA")
        published = answers4 + answers6
        if answers4 == [address] and not answers6:
            resolved[hostname] = {"mode": "direct", "addresses": [address]}
            continue
        if address in answers4:
            die(7, "public DNS carries an answer this VM does not serve", host=hostname,
                address=address, answers=",".join(published[:5]))
        if answers4 and tunnel:
            proofs = {}
            for host, path, expected_types, redirect_to in paths:
                if hosts.get(host) != hostname:
                    continue
                ok, detail, evidence = public_probe(hostname, path, expected_types, redirect_to,
                                                    deadline, pin=False)
                if not ok:
                    die(7, "the public name does not reach this VM through the tunnel",
                        host=hostname, path=path, stderr=(detail or "")[-300:])
                proofs[path] = evidence
            resolved[hostname] = {"mode": "tunnel", "addresses": published[:5],
                                  "routes": proofs}
            continue
        # Cloudflare publishes synthetic AAAA answers for proxied hostnames (IPv6 compatibility),
        # so an AAAA answer is expected here rather than a stale record; the cf-ray proof below
        # is what distinguishes the edge from a hijack.
        if (answers4 or answers6) and cloudflare_edge(hostname):
            proofs = {}
            for host, path, expected_types, redirect_to in paths:
                if hosts.get(host) != hostname:
                    continue
                ok, detail, evidence = public_probe(hostname, path, expected_types, redirect_to,
                                                    deadline, pin=False)
                if not ok:
                    die(7, "the public name does not reach this origin through Cloudflare",
                        host=hostname, path=path, stderr=(detail or "")[-300:])
                proofs[path] = evidence
            local = None
            if emits_instance(sha):
                local = origin_instance()
                remote = edge_instance(hostname)
                if not local or remote != local:
                    die(7, "the edge does not reach this origin", host=hostname,
                        local=local or "unknown", edge=remote or "none")
            resolved[hostname] = {"mode": "proxied", "addresses": published[:5],
                                  "routes": proofs,
                                  "instance": local or "not emitted by this release"}
            continue
        die(7, "public DNS does not reach this VM", host=hostname, address=address,
            answers=",".join(published[:5]) or "none")
    return {"address": address, "tunnel": tunnel, "hosts": resolved}


def verify_public_routes(sha):
    """Request every public path through Caddy and return the validated evidence.

    Compose only proves the API container answers and Caddy runs. A Caddyfile change
    that breaks public routing passes that gate, so the request is made through Caddy
    on the production name and TLS, pinned to loopback so it cannot test DNS instead.
    A recreated Caddy serves only once its certificates are loaded, so the probe is
    retried: a single early attempt would fail a deploy that is merely still starting.
    The route list follows the served snapshot, so a rollback is verified against the
    routes its release actually has.
    """
    deadline = time.time() + 90
    routes = {}
    hosts, paths = public_surface(sha)
    for host, path, expected_types, redirect_to in paths:
        hostname = hosts.get(host)
        if not hostname:
            # public_surface pairs the two lists, so this can only mean a route was added
            # to one of them alone. Probing it unpinned, or skipping it, would gate nothing.
            die(7, "a selected route has no hostname", host=host, path=path)
        ok, detail, evidence = public_probe(hostname, path, expected_types, redirect_to,
                                            deadline)
        if not ok:
            die(7, "public routing check failed", host=hostname, path=path,
                stderr=(detail or "")[-300:])
        routes["https://" + hostname + path] = evidence
    # The pinned probes above cannot see DNS, so the records are gated separately after
    # Caddy is known to serve: a deployment whose names do not reach this VM has no public
    # surface even though every loopback request answered.
    routes["dns"] = verify_public_dns(hosts, paths, time.time() + 60, sha)
    return routes


def reload_runtime(sha):
    """Make the running containers serve the checkout, then gate on their health.

    compose up leaves a running container alone while compose.yaml is unchanged, so
    the API keeps the process it started with and a source-only deploy - or a rollback
    to an older commit - would otherwise keep the previous code running. Caddy
    bind-mounts the Caddyfile as a single file and the checkout replaces that file's
    inode, so only a recreate remounts it; a restart keeps serving the old routes.
    The health gate runs last so a reload that leaves the stack unhealthy fails here
    instead of being stamped as a release, and it checks the routes of the commit that
    is now running rather than a fixed list.
    """
    sync_apk_directory()
    restore_repo_owner()
    rc, o, err = compose("restart", "api", timeout=180)
    if rc != 0:
        die(7, "restart of the api after the checkout failed",
            stderr=((err or "") + (o or ""))[-400:])
    rc, o, err = compose("up", "-d", "--force-recreate", "caddy", timeout=420)
    if rc != 0:
        die(7, "recreate of caddy after the checkout failed",
            stderr=((err or "") + (o or ""))[-400:])
    rc, o, err = compose("up", "-d", "--wait", "--wait-timeout", "180",
                         timeout=420)
    if rc != 0:
        die(5, "compose up failed after reloading the checkout",
            stderr=((err or "") + (o or ""))[-800:])
    return verify_public_routes(sha)


def api_running():
    rc, out, _ = run(["/usr/bin/docker", "inspect", "-f", "{{.State.Running}}",
                      "deployment-api-1"], timeout=30)
    return rc == 0 and out.strip() == "true"


def proxy_secret_configured(env_file=None):
    """True when the deployment environment carries a non-empty DQ_PROXY_SECRET.

    The API honours X-Forwarded-For only from a request Caddy stamped with this
    value; with it unset the header is trusted from any peer on the network, which
    is how a container could forge a client address and win a fresh rate-limit
    budget. Compose defaults it to empty so a restart never breaks, so the deploy
    is where the requirement is enforced: no new release lands until the operator
    adds one line to the environment file.
    """
    path = env_file or ENV_FILE
    try:
        with open(path, encoding="utf-8") as handle:
            for line in handle:
                line = line.strip()
                if not line.startswith("DQ_PROXY_SECRET="):
                    continue
                value = line.split("=", 1)[1].strip().strip('"').strip("'")
                return bool(value)
    except OSError:
        return False
    return False


def do_deploy(sha, allow_reexec=True, record_previous=True, skip_backup_if_down=False):
    tip, fetch_error = fetch_trusted_master()
    if fetch_error is not None:
        die(3, "git fetch failed", stderr=fetch_error)
    require_master_commit(sha, tip)
    rc, _, err = git(["clean", "-fdx", "deployment"], timeout=60)
    if rc != 0:
        die(4, "git clean of deployment/ failed", stderr=(err or "")[-300:])
    git(["checkout", "--", "."], timeout=60)
    # Deploy names the commit that must run, and a rollback names an ancestor of it. A
    # forward-only merge answers "Already up to date" for that ancestor and leaves the
    # newer checkout in place, so the host would run one commit's files next to another
    # commit's helper. Resetting to the requested commit makes deploy and rollback the
    # same operation, and the assertion below refuses a checkout that did not move.
    # Pull the verified objects into the checkout itself before moving HEAD, so
    # the reset and every later Git command resolve the deployed commit without
    # help. The trusted store stays the only authority; content addressing keeps
    # the borrowed objects unforgeable, and they persist for the runner's own
    # Git commands after dq-ops finishes.
    rc, _, err = git(["fetch", TRUSTED_GIT_DIR, "refs/heads/master"], timeout=300)
    if rc != 0:
        die(4, "verified objects could not be fetched into the checkout",
            stderr=(err or "")[-400:])
    rc, _, err = git(["reset", "--hard", sha], timeout=120)
    if rc != 0:
        die(4, "checkout of the requested commit failed; repository in unexpected "
               "state", stderr=(err or "")[-400:])
    checked_out = current_sha()
    if checked_out != sha:
        die(4, f"checkout is at {checked_out} after deploying {sha}", sha=sha)
    rc, _, _ = git(["cat-file", "-e", sha + "^{commit}"], timeout=60)
    if rc != 0:
        die(4, "checkout cannot resolve the deployed commit", sha=sha)
    volume_mount = restore_volume_owner()
    sync_apk_directory()
    restore_repo_owner()
    helper_changed = install_operator_helper(sha, tip)
    if allow_reexec and helper_changed and not os.environ.get("DQ_OPS_HELPER_REEXEC"):
        # The process that started this deploy is the previously installed helper, so its
        # own code cannot report the checks this commit adds. Restart from the installed
        # copy and let that run take the backup, reload and report the evidence.
        os.environ["DQ_OPS_HELPER_REEXEC"] = "1"
        os.execv(sys.executable, [sys.executable, os.path.realpath(__file__), "deploy", sha])
    if not (skip_backup_if_down and not api_running()):
        b_rc, b_out, b_err = run([BACKUP_SCRIPT], timeout=300)
        if b_rc != 0:
            die(8, "pre-deploy backup failed; deploy aborted",
                stderr=(b_err or b_out or "")[-300:])
    # Recreate definitions without waiting: the health gate belongs after the reload,
    # so a commit whose API cannot start fails there - and can still be rolled back -
    # rather than blocking on an unhealthy container that is running old code.
    # Compose runs against the verified snapshot, never the runner-writable
    # checkout, so a process that rewrites files after the reset cannot change
    # the configuration root applies.
    ensure_serve_snapshot(sha)
    rc, o, err = compose("up", "-d", timeout=420)
    if rc != 0:
        die(5, "compose up failed", stderr=((err or "") + (o or ""))[-800:])
    routes = reload_runtime(sha)
    stamp, history = write_stamp(sha, record_previous=record_previous)
    clear_rejected()
    out({"op": "deploy", "deployed_sha": sha, "stamp": stamp,
         "previous_deploy": history[0] if history else None,
         "volume_mount": volume_mount, "volume_owner": "root:root",
         "public_routes": routes})


def do_reject(sha):
    """Return to the newest other release without recording the rejected one.

    The stamp keeps naming the release that is actually served until the return deploy
    completes. write_stamp then drops the selected release from previous-release history
    so it cannot become its own rollback target.
    """
    history_path = os.path.join(STATE_DIR, "deploy_history.json")
    history = [entry for entry in load_json(history_path, []) if entry.get("sha") != sha]
    with open(history_path, "w") as f:
        json.dump(history, f)
    if not history:
        die(6, "no previous release to return to", rejected=sha)
    previous = history[0]["sha"]
    mark_rejected(sha)
    do_deploy(previous, allow_reexec=False, record_previous=False,
              skip_backup_if_down=True)
    clear_rejected()
    out({"op": "reject", "rejected": sha, "deployed": previous})


def do_restore(sha):
    """Return to a named release without recording the release it replaces."""
    do_deploy(sha, allow_reexec=False, record_previous=False,
              skip_backup_if_down=True)
    out({"op": "restore", "restored": sha})


def do_recover():
    """Start missing services and verify the Quest stack after an interruption."""
    steps = []
    targets = ["docker.service"]
    _, enabled, _ = run(["/usr/bin/systemctl", "is-enabled", TUNNEL_UNIT])
    if enabled.strip() == "enabled":
        targets.append(TUNNEL_UNIT)
    for unit in targets:
        rc, _, err = run(["/usr/bin/systemctl", "start", unit], timeout=120)
        steps.append({"unit": unit, "rc": rc, "error": (err or "").strip()[-200:]})
        if rc != 0 and unit == "docker.service":
            die(9, "docker start failed", steps=steps)
    # Runner units are only started when inactive: restarting the unit that is
    # executing this operation would kill the job that asked for recovery.
    for unit in runner_units():
        # A retired registration keeps its unit file; only an enabled unit may
        # be revived, or recovery reconnects the old identity.
        _, unit_state, _ = run(["/usr/bin/systemctl", "is-enabled", unit])
        if unit_state.strip() != "enabled":
            steps.append({"unit": unit, "skipped": f"is-enabled={unit_state.strip() or 'unknown'}"})
            continue
        rc, _, err = run(["/usr/bin/systemctl", "start", unit], timeout=120)
        steps.append({"unit": unit, "rc": rc, "error": (err or "").strip()[-200:]})
    # The recovery workflow runs the installed helper, so the helper update is
    # best-effort: the master tip the canonical remote advertises decides what may
    # be installed, and an unreachable remote or a refused candidate is reported on
    # its own while the ownership repair and service startup below always run.
    tip, fetch_error = fetch_trusted_master()
    if fetch_error is not None:
        # The remote is unreachable, but the trusted store may still hold the
        # last master it verified; those objects remain authentic.
        rc, cached, _ = trusted_git(["rev-parse", "refs/heads/master"], timeout=30)
        cached = cached.strip()
        tip = cached if rc == 0 and SHA_OK.match(cached) else None
    helper_changed = False
    helper_install_error = fetch_error
    serve_sha = None
    serve_error = fetch_error
    head = current_sha()
    rejected = rejected_sha()
    stamped = deployed_stamp().get("sha")
    history = load_json(os.path.join(STATE_DIR, "deploy_history.json"), [])
    # Compose applies whatever tree it is pointed at, so recovery serves a
    # commit the trusted master carries: the stamped release first, then the
    # recorded previous releases, then the checkout, then the tip itself. A
    # release that failed production checks is never a candidate, and neither
    # is a checkout the trusted master refuses.
    raw_candidates = (([stamped] if stamped else [])
                      + [entry.get("sha") for entry in history]
                      + ([head] if head else [])
                      + ([tip] if tip else []))
    candidates = []
    for candidate in raw_candidates:
        if (candidate and SHA_OK.match(candidate) and candidate != rejected
                and candidate not in candidates):
            candidates.append(candidate)
    if tip is not None:
        if head:
            try:
                helper_changed = install_operator_helper(head, tip, fatal=False)
            except HelperRefused as refused:
                helper_install_error = str(refused)
        for candidate in candidates:
            if master_commit_refusal(candidate, tip) is None:
                serve_sha = candidate
                break
        else:
            serve_error = serve_error or "no verified commit to serve"
    restore_repo_owner()
    if serve_sha:
        try:
            ensure_serve_snapshot(serve_sha, fatal=False)
        except SnapshotFailed as failed:
            serve_error = str(failed)
            serve_sha = None
    if serve_sha is None:
        # However the fetch went, a snapshot an earlier deploy already built
        # is a completed verified tree on disk and can still serve.
        for candidate in candidates:
            if _snapshot_ready(serve_dir_for(candidate)):
                serve_sha = candidate
                break
        if serve_sha is None:
            steps.append({"unit": "compose", "rc": 1,
                          "error": (serve_error or "no trusted commit to serve")[-300:]})
            die(9, "recovery has no trusted commit to serve", steps=steps)
        previous_stamp = load_json(serve_stamp_path(), {}).get("sha")
        _write_serve_stamp(serve_sha)
        _prune_serve_snapshots({serve_sha, previous_stamp} if previous_stamp else {serve_sha})
    # Compose reuses a running container while its definition is unchanged, so
    # a release that differs only in bind-mounted files keeps the code and
    # Caddyfile it started with. Reload the way a deploy does: restart the API
    # for its process and mounts, recreate Caddy for its single-file bind, and
    # only then take the health-gated compose up.
    rc, o, err = compose("up", "-d", timeout=420)
    steps.append({"unit": "compose-up", "rc": rc,
                  "error": ((err or "") + (o or "")).strip()[-300:]})
    if rc != 0:
        die(9, "compose up failed during recovery", steps=steps)
    rc, o, err = compose("restart", "api", timeout=180)
    steps.append({"unit": "api-restart", "rc": rc,
                  "error": ((err or "") + (o or "")).strip()[-300:]})
    if rc != 0:
        die(9, "api restart failed during recovery", steps=steps)
    rc, o, err = compose("up", "-d", "--force-recreate", "caddy", timeout=420)
    steps.append({"unit": "caddy-recreate", "rc": rc,
                  "error": ((err or "") + (o or "")).strip()[-300:]})
    if rc != 0:
        die(9, "caddy recreate failed during recovery", steps=steps)
    rc, o, err = compose("up", "-d", "--wait", "--wait-timeout", "180",
                         timeout=420)
    steps.append({"unit": "compose", "rc": rc,
                  "error": ((err or "") + (o or "")).strip()[-300:]})
    if rc != 0:
        die(9, "compose up failed during recovery", steps=steps)
    h_rc, _, _ = run(["/usr/bin/docker", "exec", "deployment-api-1",
                          "node", "-e",
                          ("fetch('http://127.0.0.1:3000/api/bootstrap')"
                          ".then(r=>{if(!r.ok)throw new Error('HTTP '+r.status);return r.text()}).then(t=>console.log(t))"
                          ".catch(err=>{console.error(err.message);process.exit(1)})")],
                         timeout=60)
    # Compose reuses a running container while its configuration is unchanged,
    # so a container can still be mounted to a directory a snapshot rebuild
    # replaced. The mount source must be the verified snapshot's server tree.
    # A release predating the server split mounts the nested app tree at /app,
    # and recovery must accept either layout rather than rejecting a healthy
    # older release. Only a source directly under the compose root counts.
    root = compose_root()
    expected_mounts = {os.path.join(root, "server"),
                       os.path.join(root, "diploma-quest-v3")}
    expected_mount = " or ".join(sorted(expected_mounts))
    rc, mounts, _ = run(["/usr/bin/docker", "inspect", "deployment-api-1",
                         "--format", "{{json .Mounts}}"], timeout=30)
    mount_ok = False
    if rc == 0:
        try:
            mount_ok = any(os.path.realpath(entry.get("Source") or "") in expected_mounts
                           for entry in json.loads(mounts))
        except (ValueError, AttributeError):
            mount_ok = False
    if not mount_ok:
        die(9, "api container is not mounted to the verified serve snapshot",
            steps=steps, expected_mount=expected_mount)
    out({"op": "recover", "steps": steps, "helper_changed": helper_changed,
         "helper_fetch_error": fetch_error, "helper_install_error": helper_install_error,
         "serve_sha": serve_sha, "serve_error": serve_error,
         "serve_root": compose_root(),
         "health_rc": h_rc, "health_ok": h_rc == 0}, code=h_rc)


def do_restore_check(archive):
    """Isolated restore verification of one production archive.

    Runs the operator verifier, which extracts into a private temporary
    directory and never opens the live database.
    """
    if not ARCHIVE_OK.match(archive or ""):
        die(2, "restore_check requires a path under /opt/dq/backups matching "
               "dq-data-YYYYMMDDTHHMMSSZ.tar.gz")
    if not os.path.isfile(archive):
        die(2, "archive not found", archive=archive)
    rc, o, err = run([sys.executable, VERIFY_SCRIPT, archive], timeout=600)
    payload = None
    try:
        payload = json.loads(o)
    except json.JSONDecodeError:
        payload = {"raw": (o or "")[:400], "stderr": (err or "")[-400:]}
    if rc != 0:
        die(10, "isolated restore check failed", result=payload)
    out({"op": "restore_check", "archive": archive, "result": payload})


def scrypt_hash(password):
    """Hash in the API's exact scheme: 16-byte random salt, scrypt N=16384 r=8 p=1,
    64-byte key, stored as `salt_hex:hash_hex`.

    Node's crypto.scryptSync(password, salt, 64) uses those same defaults, so a hash
    written here passes the server's passcheck and vice versa (the server's tests run
    the reset against a live database and log in through the API to prove it).
    """
    salt = os.urandom(16)
    key = hashlib.scrypt(password.encode("utf-8"), salt=salt,
                         n=16384, r=8, p=1, dklen=64)
    return salt.hex() + ":" + key.hex()


def valid_password(password):
    # Same rules as the server's validPass at setup and registration: at least 12
    # characters and at most 256 UTF-8 bytes.
    return isinstance(password, str) and len(password) >= 12 \
        and len(password.encode("utf-8")) <= 256


def do_password_reset(username, password):
    """Offline operator credential reset for one account (DIP-171).

    Rehashes the user's password in the API's scrypt format and deletes every
    session row for that user. Works whether or not the API is running: auth is
    read from the database on each request, so no restart is needed. The record
    appends to STATE_DIR/password_resets.json (newest first) - that file, not the
    terminal transcript, is the audit trail.
    """
    if not valid_password(password):
        die(2, "new password must be at least 12 characters and at most 256 bytes")
    data_dir = os.environ.get("DQ_DATA_DIR") or None
    if data_dir is None:
        # DQ_DATA_DIR is the test/manual seam; production resolves the compose
        # volume, which is where the API's DQ_DATA_DIR points inside the container.
        mountpoint, _ = volume_state()
        if not mountpoint:
            die(6, "cannot find the quest-data volume mountpoint")
        data_dir = mountpoint
    db_path = os.path.join(data_dir, "quest.sqlite")
    if not os.path.isfile(db_path):
        die(6, "database not found", db=db_path)
    conn = sqlite3.connect(db_path, timeout=10)
    try:
        conn.execute("PRAGMA busy_timeout = 10000")
        user = conn.execute(
            "SELECT id, username, role FROM users WHERE username = ?",
            (username,)).fetchone()
        if user is None:
            die(4, "no user with that name", username=username)
        user_id, name, role = user
        # BEGIN IMMEDIATE so a running API cannot interleave a write between the
        # hash swap and the session revocation.
        conn.execute("BEGIN IMMEDIATE")
        conn.execute("UPDATE users SET hash = ? WHERE id = ?",
                     (scrypt_hash(password), user_id))
        revoked = conn.execute(
            "DELETE FROM sessions WHERE user_id = ?", (user_id,)).rowcount
        # A challenge issued before the reset must not finish a sign-in against the old
        # password. The table only exists once the two-step release has run.
        if conn.execute("SELECT 1 FROM sqlite_master WHERE type = 'table' "
                        "AND name = 'mfa_challenges'").fetchone():
            conn.execute("DELETE FROM mfa_challenges WHERE user_id = ?", (user_id,))
        conn.execute("COMMIT")
    except Exception as failure:  # sqlite3 errors, I/O, lock contention
        try:
            conn.execute("ROLLBACK")
        except sqlite3.Error:
            pass
        die(7, "password reset failed", error=str(failure))
    finally:
        conn.close()
    record = {
        "at": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
        "username": name,
        "role": role,
        "sessions_revoked": revoked,
        "helper_version": HELPER_VERSION,
    }
    os.makedirs(STATE_DIR, exist_ok=True)
    audit_path = os.path.join(STATE_DIR, "password_resets.json")
    history = load_json(audit_path, [])
    if not isinstance(history, list):
        history = []
    history.insert(0, record)
    with open(audit_path, "w", encoding="utf-8") as f:
        json.dump(history, f, indent=1)
        f.write("\n")
    try:
        os.chmod(audit_path, 0o600)
    except OSError:
        pass
    out({"op": "password-reset", "username": name, "role": role,
         "sessions_revoked": revoked, "audit": audit_path})


def write_audit(path, history):
    with open(path, "w", encoding="utf-8") as f:
        json.dump(history, f, indent=1)
        f.write("\n")
        f.flush()
        os.fsync(f.fileno())
    try:
        os.chmod(path, 0o600)
    except OSError:
        pass


def do_mfa_reset(username):
    """Clear one account's second factor and every session it held (DIP-175).

    The learner who loses the phone and the recovery codes signs in with the password
    afterwards; this is the documented operator path for that case. Tables that the
    running release does not have yet are skipped, so a helper installed ahead of the
    release is safe against an older database. The record appends to
    STATE_DIR/mfa_resets.json, which is the audit trail rather than the transcript.
    """
    data_dir = os.environ.get("DQ_DATA_DIR") or None
    if data_dir is None:
        mountpoint, _ = volume_state()
        if not mountpoint:
            die(6, "cannot find the quest-data volume mountpoint")
        data_dir = mountpoint
    db_path = os.path.join(data_dir, "quest.sqlite")
    if not os.path.isfile(db_path):
        die(6, "database not found", db=db_path)
    conn = sqlite3.connect(db_path, timeout=10)
    cleared = {}
    audit_path = os.path.join(STATE_DIR, "mfa_resets.json")
    audit_written = False
    history = []
    try:
        conn.execute("PRAGMA busy_timeout = 10000")
        user = conn.execute(
            "SELECT id, username, role FROM users WHERE username = ?",
            (username,)).fetchone()
        if user is None:
            die(4, "no user with that name", username=username)
        user_id, name, role = user
        present = {row[0] for row in conn.execute(
            "SELECT name FROM sqlite_master WHERE type = 'table'")}
        conn.execute("BEGIN IMMEDIATE")
        for table in ("mfa_recovery", "mfa_challenges", "mfa_secrets"):
            if table in present:
                cleared[table] = conn.execute(
                    "DELETE FROM %s WHERE user_id = ?" % table, (user_id,)).rowcount
        revoked = conn.execute(
            "DELETE FROM sessions WHERE user_id = ?", (user_id,)).rowcount
        # The audit record is written before the commit, so a state directory that cannot
        # take it rolls the reset back instead of clearing the factor without a record.
        record = {
            "at": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
            "username": name,
            "role": role,
            "cleared": cleared,
            "sessions_revoked": revoked,
            "helper_version": HELPER_VERSION,
        }
        os.makedirs(STATE_DIR, exist_ok=True)
        history = load_json(audit_path, [])
        if not isinstance(history, list):
            history = []
        history.insert(0, record)
        write_audit(audit_path, history)
        audit_written = True
        conn.execute("COMMIT")
    except Exception as failure:  # sqlite3 errors, I/O, lock contention
        try:
            conn.execute("ROLLBACK")
        except sqlite3.Error:
            pass
        if audit_written:
            # Best effort: the commit failed, so the record must not claim a reset.
            try:
                write_audit(audit_path, history[1:])
            except OSError:
                pass
        die(7, "MFA reset failed", error=str(failure))
    finally:
        conn.close()
    out({"op": "mfa-reset", "username": name, "role": role,
         "cleared": cleared, "sessions_revoked": revoked, "audit": audit_path})


def main():
    args = sys.argv[1:]
    if args and args[0] in ("-h", "--help"):
        print("usage: dq-ops.py <op> [args]")
        for name in sorted(OPS):
            print("  " + name)
        sys.exit(0)
    if not args or args[0] not in OPS:
        die(2, f"unknown or missing operation; allowed: {sorted(OPS)}")
    op = args[0]

    if op == "status":
        _, o1, _ = run(["/usr/bin/systemctl", "is-active", "docker.service"])
        _, o4, _ = run(["/usr/bin/systemctl", "is-active", TUNNEL_UNIT])
        runners = {}
        for unit in runner_units():
            _, active, _ = run(["/usr/bin/systemctl", "is-active", unit])
            runners[unit] = active.strip()
        c_rc, c_out, _ = compose("ps", "--format", "json", "-a", timeout=60)
        containers = []
        if c_rc == 0 and c_out.strip():
            for line in c_out.strip().splitlines():
                try:
                    j = json.loads(line)
                    containers.append({
                        "name": j.get("Name"), "service": j.get("Service"),
                        "state": j.get("State"), "health": j.get("Health"),
                        "status": j.get("Status"),
                    })
                except json.JSONDecodeError as failure:
                    containers.append({"error": f"Invalid compose JSON at column {failure.colno}"})
        _, df_out, _ = sh("df -h / | tail -1")
        _, mem_out, _ = sh("free -m | awk 'NR==2{print $3, $7}'")
        out({
            "op": op,
            "docker_service": o1.strip(),
            "runner_services": runners,
            "tunnel_service": o4.strip(),
            "containers": containers,
            "disk_root": df_out.strip(),
            "mem_used_avail_mb": mem_out.strip(),
            "checkout_sha": current_sha(),
            "last_deploy": deployed_stamp(),
            "time": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
        })

    elif op == "health":
        # A restart answers before the API finishes booting, and workflows on hosts with
        # an older helper call this immediately afterwards. Retry briefly so a healthy
        # release is not reported as a failure.
        deadline = time.time() + 90
        while True:
            rc, o, e = run(["/usr/bin/docker", "exec", "deployment-api-1",
                            "node", "-e",
                            ("fetch('http://127.0.0.1:3000/api/bootstrap')"
                            ".then(r=>{if(!r.ok)throw new Error('HTTP '+r.status);return r.text()}).then(t=>console.log(t))"
                            ".catch(err=>{console.error(err.message);process.exit(1)})")],
                           timeout=60)
            if rc == 0 or time.time() >= deadline:
                break
            time.sleep(2)
        body = None
        try:
            body = json.loads(o)
        except json.JSONDecodeError:
            body = {"raw": (o or "")[:300], "err": (e or "")[:300]}
        out({"op": op, "rc": rc, "api_bootstrap": body}, code=rc)

    elif op == "lock_host":
        # The public health probe runs on the deploy runner and needs the lock hostname this
        # deployment advertises, not the compiled default: DQ_LOCK_DOMAIN lives in the
        # deployment file, which the runner unit never imports. Answering from here keeps one
        # source of truth, and an invalid value fails the read instead of probing a host
        # nobody serves.
        out({"op": op, "lock_host": lock_host()})
    elif op == "diagnostics":
        c_rc, c_out, _ = compose("ps", "-a", "--format", "json", timeout=60)
        services = []
        if c_rc == 0:
            for line in c_out.strip().splitlines():
                try:
                    j = json.loads(line)
                    services.append({"service": j.get("Service"),
                                     "state": j.get("State"),
                                     "status": j.get("Status")})
                except json.JSONDecodeError as failure:
                    services.append({"error": f"Invalid compose JSON at column {failure.colno}"})
        d_rc, d_out, d_err = run(["/usr/bin/docker", "logs", "--tail", "80",
                                  "deployment-api-1"], timeout=30)
        redacted = []
        for line in ((d_out or "") + "\n" + (d_err or "")).splitlines():
            line = re.sub(
                r"(?i)((password|token|secret|api[_-]?key|authorization)\s*[=:]\s*)\S+",
                r"\1[REDACTED]", line)
            line = re.sub(r"(?i)(Bearer\s+)\S+", r"\1[REDACTED]", line)
            redacted.append(line)
        out({"op": op, "services": services, "logs_rc": d_rc,
             "api_logs_tail": redacted[-80:]})

    elif op == "backup_check":
        v_rc, v_out, _ = run(["/usr/bin/docker", "volume", "ls", "--format",
                              "{{.Name}}"])
        sizes = {}
        for name in (v_out.strip().splitlines() if v_rc == 0 else []):
            m_rc, m_out, _ = run(["/usr/bin/docker", "volume", "inspect",
                                  "-f", "{{.Mountpoint}}", name])
            if m_rc == 0 and m_out.strip():
                _, sz_out, _ = sh(f"du -sb '{m_out.strip()}'")
                first = sz_out.strip().split("\t")[0]
                sizes[name] = int(first) if first.isdigit() else None
        state = load_json(os.path.join(STATE_DIR, "backup_state.json"), {})
        out({"op": op, "backup_state": state, "volumes": sizes})

    elif op == "runner_check":
        result = {}
        journal = []
        for unit in runner_units():
            _, active, _ = run(["/usr/bin/systemctl", "is-active", unit])
            _, enabled, _ = run(["/usr/bin/systemctl", "is-enabled", unit])
            result[unit] = {"active": active.strip(), "enabled": enabled.strip()}
            _, r_o, _ = run(["/bin/journalctl", "-u", unit, "-n", "5",
                             "--no-pager"])
            journal.extend((r_o or "").splitlines()[-5:])
        out({"op": op, "runner_service": result, "recent_journal": journal})

    elif op == "deploy":
        if len(args) < 2 or not SHA_OK.match(args[1] or ""):
            die(2, "deploy requires a full 40-hex commit SHA argument")
        # Forward deploys only: rollback and recovery call do_deploy directly and must keep
        # working through an outage, even if the environment file predates this key.
        if not proxy_secret_configured():
            die(3, "DQ_PROXY_SECRET is not set in " + ENV_FILE +
                   "; the API would trust X-Forwarded-For from any peer",
                env_file=ENV_FILE)
        do_deploy(args[1])

    elif op == "ensure_serving":
        # Releases run through the installed helper, which an older deployed commit can
        # still be. Repeating the reload after the deploy keeps that case correct: the
        # second call runs the helper the deploy just installed.
        sha = args[1] if len(args) > 1 else current_sha()
        if not sha or not SHA_OK.match(sha):
            die(2, "ensure_serving requires a full 40-hex commit SHA or a checkout")
        head = current_sha()
        if head != sha:
            die(4, f"checkout is at {head} instead of {sha}", sha=sha)
        served = deployed_stamp()
        mountpoint, owner = volume_state()
        if served.get("sha") == sha:
            # A previous helper may have stamped this release without these checks, so
            # the routes are verified even when no reload is needed.
            restore_repo_owner()
            routes = verify_public_routes(sha)
            out({"op": op, "sha": sha, "reloaded": False,
                 "deployed_at": served.get("at"), "volume_mount": mountpoint,
                 "volume_owner": owner, "public_routes": routes})
        # The reload applies a Compose configuration, so the commit must be one
        # the trusted master carries and Compose runs against its verified
        # snapshot rather than the runner-writable checkout.
        tip, fetch_error = fetch_trusted_master()
        if fetch_error is not None:
            die(3, "git fetch failed", stderr=fetch_error)
        require_master_commit(sha, tip)
        ensure_serve_snapshot(sha)
        routes = reload_runtime(sha)
        stamp, _ = write_stamp(sha)
        out({"op": op, "sha": sha, "reloaded": True, "stamp": stamp,
             "volume_mount": mountpoint, "volume_owner": owner,
             "public_routes": routes})

    elif op == "reject":
        if len(args) < 2 or not SHA_OK.match(args[1] or ""):
            die(2, "reject requires a full 40-hex commit SHA argument")
        do_reject(args[1])

    elif op == "restore":
        if len(args) < 2 or not SHA_OK.match(args[1] or ""):
            die(2, "restore requires a full 40-hex commit SHA argument")
        do_restore(args[1])

    elif op == "rollback":
        # The stamp names the release that last served, and a deploy that failed its
        # health gate leaves the failed commit checked out with the stamp untouched.
        # Rolling back therefore means returning to the stamped release whenever the
        # checkout has moved off it; history answers only once the checkout is already
        # the stamped one, where it holds the releases before it.
        released = deployed_stamp().get("sha")
        head = current_sha()
        if released and released == rejected_sha():
            # A rejection that aborted after checkout leaves the rejected release stamped;
            # the recorded previous release is the recovery target, never the rejected one.
            history = load_json(os.path.join(STATE_DIR, "deploy_history.json"), [])
            prev = history[0]["sha"] if history else None
        elif released and head and released != head:
            prev = released
        else:
            history = load_json(os.path.join(STATE_DIR, "deploy_history.json"), [])
            prev = history[0]["sha"] if history else None
        if not prev:
            die(6, "no previous deploy recorded to roll back to", current=released)
        # Never switch to the older helper mid-rollback: it may predate the reload that
        # keeps a rolled-back checkout from being stamped while the newer API serves.
        do_deploy(prev, allow_reexec=False)

    elif op == "recover":
        do_recover()

    elif op == "repair_permissions":
        volume = restore_volume_owner()
        restore_repo_owner()
        out({"op": "repair_permissions", "volume": volume, "repaired": True})

    elif op == "restore_check":
        if len(args) < 2:
            die(2, "restore_check requires an archive path argument")
        do_restore_check(args[1])

    elif op == "password-reset":
        # Offline credential reset (DIP-171). The new password comes from the third
        # argument or, when this runs on a TTY, from two getpass prompts; it never
        # appears in the JSON on stdout or in the audit record.
        if len(args) < 2 or not (args[1] or "").strip():
            die(2, "password-reset requires a username argument")
        username = args[1].strip()
        password = args[2] if len(args) > 2 else None
        if password is None:
            if not sys.stdin.isatty():
                die(2, "no new password given and no TTY to prompt on; "
                       "pass it as the third argument")
            first = getpass.getpass("New password for %s (12+ characters): " % username)
            second = getpass.getpass("Confirm new password: ")
            if first != second:
                die(2, "password prompts did not match")
            password = first
        do_password_reset(username, password)

    elif op == "mfa-reset":
        if len(args) < 2 or not (args[1] or "").strip():
            die(2, "mfa-reset requires a username argument")
        do_mfa_reset(args[1].strip())

    elif op == "restart":
        svcs = [s for s in args[1:] if s in ALLOWED_SERVICES]
        if not svcs:
            svcs = ["api", "caddy"]
        rc, o, err = compose("restart", *svcs, timeout=180)
        if rc != 0:
            die(7, "restart failed", stderr=((err or "") + (o or ""))[-400:])
        out({"op": op, "restarted": svcs})


if __name__ == "__main__":
    main()
