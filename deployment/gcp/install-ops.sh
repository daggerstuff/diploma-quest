#!/usr/bin/env bash
# Install the operator helper scripts, sudoers grant and systemd units on the
# Diploma Quest host. Idempotent; run as root from a checkout of this repo.
set -euo pipefail

SRC=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)

install -d -m 755 /opt/dq/bin /opt/dq/state
install -d -m 700 /opt/dq/backups
id -u cloudflared >/dev/null 2>&1 || useradd --system --no-create-home --shell /usr/sbin/nologin cloudflared
install -m 755 "$SRC/dq-ops.py" /opt/dq/bin/dq-ops.py
install -m 755 "$SRC/../verify-backup.py" /opt/dq/bin/verify-backup.py
install -m 755 "$SRC/dq-backup.sh" /opt/dq/bin/dq-backup.sh
install -m 644 "$SRC/sqlite_snapshot.mjs" /opt/dq/bin/sqlite_snapshot.mjs
chown root:root /opt/dq/bin/dq-ops.py /opt/dq/bin/verify-backup.py /opt/dq/bin/dq-backup.sh /opt/dq/bin/sqlite_snapshot.mjs
chmod 644 /opt/dq/bin/dq-ops.py /opt/dq/bin/verify-backup.py /opt/dq/bin/sqlite_snapshot.mjs

cat > /etc/sudoers.d/dq-runner <<'EOF'
dq-runner ALL=(ALL) NOPASSWD: /usr/bin/python3 /opt/dq/bin/dq-ops.py *
EOF
chmod 440 /etc/sudoers.d/dq-runner
visudo -cf /etc/sudoers.d/dq-runner >/dev/null

install -m 644 "$SRC/dq-backup.service" /etc/systemd/system/dq-backup.service
install -m 644 "$SRC/dq-backup.timer" /etc/systemd/system/dq-backup.timer
install -m 644 "$SRC/cloudflared-dq.service" /etc/systemd/system/cloudflared-dq.service

systemctl daemon-reload
systemctl enable --now dq-backup.timer

echo "ops installed: $(/usr/bin/python3 /opt/dq/bin/dq-ops.py status | head -c 200)"
