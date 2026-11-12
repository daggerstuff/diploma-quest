#!/usr/bin/env bash
set -euo pipefail

RUNNER_HOME=${RUNNER_HOME:-/opt/dq-android-runner}
RUNNER_USER=${RUNNER_USER:-dq-android}
REPO_URL=${REPO_URL:-https://github.com/daggerstuff/diploma-quest}
LABELS=${LABELS:-diploma-quest-android}
RUNNER_NAME=${RUNNER_NAME:-$(hostname -s)}
SDK=${SDK:-/opt/android-sdk}
TOKEN=${1:-}

if [ "$(id -u)" -ne 0 ]; then
  echo "run as root" >&2
  exit 1
fi
if [ -z "$TOKEN" ]; then
  echo "usage: register-runner.sh <registration-token>" >&2
  exit 1
fi

RUNNER_VERSION=${RUNNER_VERSION:-$(curl -sS https://api.github.com/repos/actions/runner/releases/latest | sed -n 's/.*"tag_name": *"v\([^"]*\)".*/\1/p')}
if [ -z "$RUNNER_VERSION" ]; then
  echo "could not resolve runner version; set RUNNER_VERSION" >&2
  exit 1
fi

mkdir -p "$RUNNER_HOME"
chown "$RUNNER_USER:$RUNNER_USER" "$RUNNER_HOME"

if [ ! -x "$RUNNER_HOME/config.sh" ]; then
  sudo -H -u "$RUNNER_USER" bash -c "cd $RUNNER_HOME && curl -sSLo runner.tar.gz https://github.com/actions/runner/releases/download/v$RUNNER_VERSION/actions-runner-linux-x64-$RUNNER_VERSION.tar.gz && tar xzf runner.tar.gz && rm -f runner.tar.gz"
fi

if [ ! -f "$RUNNER_HOME/.runner" ]; then
  sudo -H -u "$RUNNER_USER" env RUNNER_TOKEN="$TOKEN" bash -c "cd $RUNNER_HOME && ./config.sh --url $REPO_URL --token \"\$RUNNER_TOKEN\" --labels $LABELS --name $RUNNER_NAME --work _work --unattended --replace"
fi

printf '%s\n' "/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin:$SDK/cmdline-tools/latest/bin:$SDK/platform-tools:$SDK/emulator" > "$RUNNER_HOME/.path"
chown "$RUNNER_USER:$RUNNER_USER" "$RUNNER_HOME/.path"

cd "$RUNNER_HOME"
./svc.sh install "$RUNNER_USER" >/dev/null

UNIT=$(systemctl list-unit-files 'actions.runner.*.service' --no-legend | awk '{print $1}' | head -1)
mkdir -p "/etc/systemd/system/${UNIT}.d"
cat > "/etc/systemd/system/${UNIT}.d/android.conf" <<EOF
[Service]
Environment=ANDROID_HOME=$SDK
Environment=ANDROID_SDK_ROOT=$SDK
Environment=JAVA_HOME=/usr/lib/jvm/java-17-openjdk-amd64
EOF

systemctl daemon-reload
systemctl enable "$UNIT" >/dev/null 2>&1
systemctl restart "$UNIT"
sleep 3
systemctl is-active "$UNIT"
echo "runner=$RUNNER_NAME unit=$UNIT labels=$LABELS"
