#!/bin/bash
# Consistent off-host backup of the Diploma Quest data volume.
#
# A fail-closed snapshot is staged inside the api container: the WAL is
# checkpointed (a busy checkpoint after retries aborts the run instead of
# archiving a main file that is missing the latest commits), VACUUM INTO
# writes a self-contained copy, and PRAGMA integrity_check proves it before
# anything leaves the volume. Only that proven copy provides the archive's
# database bytes; the rest of the volume (evidence attachments and any other
# non-DB files) is staged around it, and the live database files never are.
# The archive is pushed
# to two off-box targets - the daphne host over SSH (rsync, key-only,
# source-IP pinned on the target) and Cloudflare R2 object storage. Each leg
# runs independently and reads its own copy back against the local SHA-256,
# so one provider's outage cannot stop the other copy; a run is only a
# success when both legs pass, and a partial run records which target failed. Local and remote retention are both enforced. GCS was the previous
# target and is unusable while its project's billing is off.
set -u
PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin:/snap/bin
export PATH
RETAIN_LOCAL=7
RETAIN_REMOTE=14
STATE_DIR=/opt/dq/state
BACKUP_DIR=/opt/dq/backups
STAMP=$(date -u +%Y%m%dT%H%M%SZ)
TMP=$(mktemp -d)
FINAL=""
# The in-volume stage is per-invocation, named by this run's $STAMP: the EXIT
# trap only removes this invocation's stage, so it can never delete the stage
# of a backup that is actively running or the leftover of a run killed
# mid-backup, and the volume walk excludes every .backup-snapshot.* stage so a
# stale one can never enter an archive.
SNAP_FILE="/data/.backup-snapshot.$STAMP.sqlite"
log() { echo "[$(date -u +%FT%TZ)] $*" >> /var/log/dq-backup.log; }

LOCK_HELD=0
cleanup() {
  rm -rf "$TMP"
  # Only the invocation that won the lock can have created the in-volume stage:
  # the timer's lock-busy skip (exit 0) and a timed-out waiter (fail) both run
  # this trap without ever creating a snapshot, and deleting the stage of a
  # backup that is actively running would fail that backup and could abort a
  # deploy. The stage is per-invocation ($SNAP_FILE), so even the owner's
  # remove can only touch this run's file. The owner cleans up on both
  # success and failure.
  if [ "$LOCK_HELD" = 1 ]; then
    # The staged snapshot lives on the data volume inside the api container and
    # must not outlive the run, whether the backup succeeded or failed.
    docker exec deployment-api-1 rm -f "$SNAP_FILE" 2>/dev/null
  fi
}
trap cleanup EXIT

fail() { log "FAIL: $1"; python3 - <<PY
import json
try:
    s=json.load(open("$STATE_DIR/backup_state.json"))
except Exception:
    s={}
s.update({"last_status":"failed","last_error":$2,"last_attempt":"$STAMP"})
json.dump(s,open("$STATE_DIR/backup_state.json","w"))
PY
exit 1
}

mkdir -p "$BACKUP_DIR" "$STATE_DIR"

# A deletion holds this lock from its COMMIT until the evidence files are gone, so a copy can
# never capture half-deleted state. Skipping is success: the next timer run picks it up.
command -v flock >/dev/null || fail "flock missing" "\"flock missing\""
exec 9>"$STATE_DIR/backup.lock" || fail "cannot open backup lock" "\"cannot open backup lock\""
# The timer may skip while a deletion owns the lock. The manual and pre-deploy paths
# (do_deploy runs this script with a 300 s timeout) must never report a backup that did
# not happen: they wait for the deletion, then fail closed so the deploy aborts.
if [ "${DQ_BACKUP_SKIP_IF_LOCKED:-0}" = "1" ]; then
  flock -n 9; lock_rc=$?
  if [ "$lock_rc" -eq 1 ]; then
    log "SKIP: a deletion holds the backup lock"
    exit 0
  fi
else
  flock -w "${DQ_BACKUP_LOCK_WAIT:-120}" 9; lock_rc=$?
fi
[ "$lock_rc" -eq 0 ] || fail "backup lock busy or unavailable (flock rc $lock_rc)" "\"backup lock busy or unavailable (flock rc $lock_rc)\""
LOCK_HELD=1

# Ships next to this script (both live in /opt/dq/bin); the snapshot script
# refuses to stage while a checkpoint cannot complete and proves the stage
# with PRAGMA integrity_check, so a busy WAL aborts the run instead of
# producing a silently stale archive.
SNAPSHOT_SCRIPT="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/sqlite_snapshot.mjs"
[ -r "$SNAPSHOT_SCRIPT" ] || fail "snapshot script missing: $SNAPSHOT_SCRIPT" "\"snapshot script missing: $SNAPSHOT_SCRIPT\""
SNAP_JSON=$(docker exec -i deployment-api-1 node - --db /data/quest.sqlite \
  --out "$SNAP_FILE" < "$SNAPSHOT_SCRIPT") \
  || fail "sqlite snapshot failed (busy WAL or corrupt stage)" "\"sqlite snapshot failed (busy WAL or corrupt stage)\""
[ -n "$SNAP_JSON" ] || fail "sqlite snapshot produced no result" "\"sqlite snapshot produced no result\""
log "snapshot: $SNAP_JSON"

docker run --rm -v deployment_quest-data:/from:ro -v "$TMP:/to" alpine \
  cp /from/.backup-snapshot.$STAMP.sqlite /to/quest.sqlite \
  || fail "snapshot staging failed" "\"snapshot staging failed\""

# The rest of the volume is staged around the snapshot. Only the top level is
# walked because the database files live at the volume root; the whole database
# family - quest.sqlite and any sidecar (-wal, -shm, a hot rollback journal,
# or whatever a future SQLite version adds) - and every per-invocation in-volume
# stage (.backup-snapshot.*, including the leftover of a run killed before its
# trap could run) are excluded so their bytes never enter the archive and no
# nested file that merely shares a name is caught up in it. cp runs as
# '-exec cp -a -t /to/ {} +'
# rather than '... \;' because only the '+' form makes find exit nonzero when a
# copy fails (verified on alpine busybox), so a full destination disk trips the
# staging guard instead of shipping a partial evidence archive; the destination
# goes through -t because find (GNU) requires {} to be the command's last
# argument. Both forms were checked on alpine and on the test host.
docker run --rm -v deployment_quest-data:/from:ro -v "$TMP:/to" alpine \
  sh -c 'cd /from && find . -maxdepth 1 ! -name . ! -name "quest.sqlite*" ! -name ".backup-snapshot.*" -exec cp -a -t /to/ {} +' \
  || fail "volume staging failed" "\"volume staging failed\""


FINAL="$BACKUP_DIR/dq-data-$STAMP.tar.gz"
tar -C "$TMP" -czf "$FINAL" . || fail "tar failed" "\"tar failed\""
chmod 600 "$FINAL"
SIZE=$(stat -c %s "$FINAL")
SHA=$(sha256sum "$FINAL" | awk '{print $1}')

OFFBOX_USER="vivi"
OFFBOX_HOST="34.170.63.175"
OFFBOX_DIR="/home/vivi/dq-backups"
# The backup carries the whole data volume, so the host key is pinned rather than
# accepted-on-first-use: accept-new would let a first-connect MITM terminate the
# SSH session and receive the archive. These are the daphne host's current host
# keys (all three types, so algorithm negotiation cannot strand the run);
# rotating the host's sshd keys means updating this block in the same commit.
BACKUP_KNOWN_HOSTS="$TMP/backup_known_hosts"
cat > "$BACKUP_KNOWN_HOSTS" <<'EOF'
34.170.63.175 ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIJcRGxMWPWcuKGKtAyYIJcjTXu0ruRi7Gdz2Qr41KPkm
34.170.63.175 ecdsa-sha2-nistp256 AAAAE2VjZHNhLXNoYTItbmlzdHAyNTYAAAAIbmlzdHAyNTYAAABBBMXi9oTEx+i1xEyozK/Zhh3M91VILLbn2XX1zoLvMvcb16DIZgAh942fvL3tKm6CyCEgPdYWqSbotACBlegEHUI=
34.170.63.175 ssh-rsa AAAAB3NzaC1yc2EAAAADAQABAAABgQCbWmwWj20iQCLrhvyQpDjs1WTui7FS/fo+uuU1yD4mpF8aBcQJ3NiIGkZcBg8wMExPG2o2P3q2aFqHMVhy7BTvy00y7NkM121w2aKfMo+Nt3FkiTlmuYX4NaXDRo15sIEm9CqN94se9w1eDr7ApsMZgRtLYLIN6ieN77t0DJL19g6l2EZJE++oUjt7v/x5WqgsuqMUZNCUbEJbCVxSE0OFawI+J/G5fBrTLebz/fp16MX/wrz0m/+Bm0aHhUMIsbQxnhyZ7ryfQfz+y0jaMvxVowubpNCXfOlhoPtBUa2OP55Gm5+ErpFZ2nksqWNufHqHEm93hIiWf4fJo7jrIbBUlFmB2ftWeZjLQf1CVIgWh8tZcsBs79dBSeIE+F6P2+dPPrT4uhj5AFxwPIY2lUp4mOhlO6T/vMeENpz03HS5WWAL5pwWHUASkc+vCtPIYbkIFzAg0dTiKx/S1KdInbg5WjsMUZqeZGah/ygbVTPyyZZN8ViEQsyz+QN7v0Qq26E=
EOF
chmod 600 "$BACKUP_KNOWN_HOSTS"
SSH_OPTS="-i /root/.ssh/dq-backup -o BatchMode=yes -o UserKnownHostsFile=$BACKUP_KNOWN_HOSTS -o StrictHostKeyChecking=yes -o ConnectTimeout=15"
DAPHNE_ERROR=""
R2_ERROR=""

# Each off-box target runs on its own: a daphne outage must not stop the R2
# copy, and an R2 outage must not stop the daphne copy. A leg returns nonzero
# without exiting; the run records which target failed below.
push_daphne() {
  rsync -q -e "ssh $SSH_OPTS" "$FINAL" "$OFFBOX_USER@$OFFBOX_HOST:$OFFBOX_DIR/" 2>>/var/log/dq-backup.log \
    || { DAPHNE_ERROR="offbox push failed"; log "FAIL: $DAPHNE_ERROR"; return 1; }
  REMOTE_SHA=$(ssh $SSH_OPTS "$OFFBOX_USER@$OFFBOX_HOST" "sha256sum $OFFBOX_DIR/$(basename "$FINAL") | cut -d' ' -f1" 2>>/var/log/dq-backup.log)
  if [ "$REMOTE_SHA" != "$SHA" ]; then
    DAPHNE_ERROR="offbox checksum mismatch"
    log "FAIL: $DAPHNE_ERROR"
    return 1
  fi
  ssh $SSH_OPTS "$OFFBOX_USER@$OFFBOX_HOST" "ls -1t $OFFBOX_DIR/dq-data-*.tar.gz 2>/dev/null | tail -n +$((RETAIN_REMOTE+1)) | xargs -r rm -f" 2>>/var/log/dq-backup.log \
    || log "remote retention sweep failed (non-fatal)"
}

# R2 is a second provider and a second failure domain. Its credentials live in a
# root-only file the deploy never writes, so a repository checkout cannot carry them.
push_r2() {
  local r2_env=/opt/dq/backup-r2.env
  [ -r "$r2_env" ] || { R2_ERROR="R2 credentials missing ($r2_env)"; log "FAIL: $R2_ERROR"; return 1; }
  set -a
  . "$r2_env"
  set +a
  local bucket=${DQ_R2_BUCKET:-diploma-quest-backups}
  local object="R2:$bucket/$(basename "$FINAL")"
  command -v rclone >/dev/null || { R2_ERROR="rclone missing (R2 target)"; log "FAIL: $R2_ERROR"; return 1; }
  # The credential is scoped to this bucket, so rclone's bucket-level probe gets 403 and it
  # would try to create the bucket, which is also denied. --s3-no-check-bucket skips the
  # probe; the upload itself is the check, and the read-back below is the proof.
  local flags="--s3-no-check-bucket"
  rclone --config /dev/null copyto $flags -q "$FINAL" "$object" 2>>/var/log/dq-backup.log \
    || { R2_ERROR="R2 push failed"; log "FAIL: $R2_ERROR"; return 1; }
  local remote_sha
  remote_sha=$(rclone --config /dev/null cat $flags "$object" 2>>/var/log/dq-backup.log | sha256sum | awk '{print $1}')
  if [ "$remote_sha" != "$SHA" ]; then
    R2_ERROR="R2 checksum mismatch"
    log "FAIL: $R2_ERROR"
    return 1
  fi
  rclone --config /dev/null lsf $flags --files-only "R2:$bucket" 2>>/var/log/dq-backup.log \
    | grep -E '^dq-data-.*\.tar\.gz$' | sort | head -n -"$RETAIN_REMOTE" \
    | while read -r stale; do
        rclone --config /dev/null deletefile $flags -q "R2:$bucket/$stale" 2>>/var/log/dq-backup.log \
          || log "R2 retention delete failed: $stale"
      done
}

DAPHNE_RC=0
R2_RC=0
push_daphne || DAPHNE_RC=1
push_r2 || R2_RC=1

ls -1t "$BACKUP_DIR"/dq-data-*.tar.gz 2>/dev/null | tail -n +$((RETAIN_LOCAL+1)) | xargs -r rm -f

if [ "$DAPHNE_RC" -ne 0 ] || [ "$R2_RC" -ne 0 ]; then
  FAILED=""
  [ "$DAPHNE_RC" -eq 0 ] || FAILED="daphne"
  [ "$R2_RC" -eq 0 ] || FAILED="${FAILED:+$FAILED,}r2"
  python3 - "$STAMP" "$SIZE" "$SHA" "$FAILED" "$DAPHNE_ERROR" "$R2_ERROR" <<'PY'
import json, sys
stamp, size, sha, failed, daphne_error, r2_error = sys.argv[1], int(sys.argv[2]), sys.argv[3], sys.argv[4], sys.argv[5], sys.argv[6]
parts = [p for p in (("daphne: " + daphne_error) if daphne_error else "", ("r2: " + r2_error) if r2_error else "") if p]
try:
    s = json.load(open("/opt/dq/state/backup_state.json"))
except Exception:
    s = {}
s.update({
    "last_status": "partial" if failed != "daphne,r2" else "failed",
    "last_attempt": stamp,
    "last_archive": {"at": stamp, "size_bytes": size, "sha256": sha},
    "failed_targets": failed.split(","),
    "last_error": "; ".join(parts),
})
json.dump(s, open("/opt/dq/state/backup_state.json", "w"), indent=1)
PY
  log "PARTIAL $FINAL size=$SIZE sha=$SHA failed=$FAILED"
  exit 1
fi

python3 - "$STAMP" "$SIZE" "$SHA" <<'PY'
import json, sys
stamp, size, sha = sys.argv[1], int(sys.argv[2]), sys.argv[3]
try:
    s = json.load(open("/opt/dq/state/backup_state.json"))
except Exception:
    s = {}
s.update({
    "last_status": "success",
    "last_backup_at": stamp,
    "last_size_bytes": size,
    "last_sha256": sha,
    "last_attempt": stamp,
    "last_error": None,
    "offbox_target": "sftp://vivi@34.170.63.175:/home/vivi/dq-backups",
    "offbox_r2_target": "r2://diploma-quest-backups",
    "retain_local": 7, "retain_remote": 14,
    "history": ([{"at": stamp, "size": size, "sha256": sha[:12]}] + s.get("history", []))[:20],
})
json.dump(s, open("/opt/dq/state/backup_state.json", "w"), indent=1)
PY
log "OK $FINAL size=$SIZE sha=$SHA"
