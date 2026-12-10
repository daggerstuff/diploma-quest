#!/usr/bin/env bash
# Register one self-hosted GitHub Actions runner on the Diploma Quest host.
#
#   register-runner.sh <registration-token> deploy
#   register-runner.sh <registration-token> android
#
# The deploy runner gets the `diploma-quest-deploy` label and a narrow sudo
# grant for dq-ops. The android runner gets the `diploma-quest-android` label,
# kvm group access and no sudo at all. Idempotent; run as root.
set -euo pipefail

TOKEN=${RUNNER_TOKEN:-${1:-}}
ROLE=${2:-}
REPO_URL=${REPO_URL:-https://github.com/daggerstuff/diploma-quest}
RUNNER_VERSION=${RUNNER_VERSION:-2.338.2}
SDK=/opt/android-sdk
JAVA_HOME_DIR=/opt/java/temurin-25

if [ "$(id -u)" -ne 0 ]; then
  echo "run as root" >&2
  exit 1
fi
if [ -z "$TOKEN" ] && [ ! -t 0 ]; then
  IFS= read -r TOKEN || true
fi
if [ -z "$TOKEN" ] || [ -z "$ROLE" ]; then
  echo "usage: register-runner.sh <registration-token> <deploy|android>" >&2
  exit 1
fi

case "$ROLE" in
  deploy)
    RUNNER_USER=dq-runner
    RUNNER_HOME=/opt/dq/actions-runner
    LABELS=diploma-quest-deploy
    ;;
  android)
    RUNNER_USER=dq-android
    RUNNER_HOME=/opt/dq-android-runner
    LABELS=diploma-quest-android
    ;;
  *)
    echo "unknown role '$ROLE'" >&2
    exit 1
    ;;
esac

RUNNER_NAME=${RUNNER_NAME:-dq-$ROLE-gcp}
RUNNER_HOME=${DQ_RUNNER_HOME:-$RUNNER_HOME}
EXPECTED_NAME="$RUNNER_NAME"
REGISTRATION=""
# A copied host can carry both files, and the listener prefers .runner_migrated
# over .runner, so every registration present has to name this host.
for candidate in "$RUNNER_HOME/.runner" "$RUNNER_HOME/.runner_migrated"; do
  if [ -f "$candidate" ]; then
    REGISTERED_NAME=$(python3 -c 'import json,sys; from pathlib import Path; print(json.loads(Path(sys.argv[1]).read_text(encoding="utf-8-sig"))["agentName"])' "$candidate")
    if [ "$REGISTERED_NAME" != "$EXPECTED_NAME" ]; then
      echo "Existing runner '$REGISTERED_NAME' in $candidate is not '$EXPECTED_NAME'; migrate the copied registration before installing services." >&2
      exit 1
    fi
    [ -n "$REGISTRATION" ] || REGISTRATION="$candidate"
  fi
done

mkdir -p "$RUNNER_HOME"
chown "$RUNNER_USER:$RUNNER_USER" "$RUNNER_HOME"

if [ ! -x "$RUNNER_HOME/config.sh" ]; then
  sudo -H -u "$RUNNER_USER" bash -c \
    "cd $RUNNER_HOME && curl -fsSLo runner.tar.gz https://github.com/actions/runner/releases/download/v$RUNNER_VERSION/actions-runner-linux-x64-$RUNNER_VERSION.tar.gz && tar xzf runner.tar.gz && rm -f runner.tar.gz"
fi

if [ -z "$REGISTRATION" ]; then
  sudo -H -u "$RUNNER_USER" env RUNNER_TOKEN="$TOKEN" bash -c \
    "cd $RUNNER_HOME && ./config.sh --url $REPO_URL --token \"\$RUNNER_TOKEN\" --labels $LABELS --name $EXPECTED_NAME --work _work --unattended"
fi

printf '%s\n' "/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin:$SDK/cmdline-tools/latest/bin:$SDK/platform-tools:$SDK/emulator" \
  > "$RUNNER_HOME/.path"
chown "$RUNNER_USER:$RUNNER_USER" "$RUNNER_HOME/.path"

cd "$RUNNER_HOME"
if [ ! -f "$RUNNER_HOME/.service" ]; then
  ./svc.sh install "$RUNNER_USER" >/dev/null
fi

UNIT=$(systemctl list-unit-files 'actions.runner.*.service' --no-legend | awk '{print $1}' | grep -F "dq-$ROLE-gcp" | head -1)
[ -n "$UNIT" ] || { echo "runner unit not found after install" >&2; exit 1; }
mkdir -p "/etc/systemd/system/${UNIT}.d"
{
  echo "[Service]"
  echo "Environment=JAVA_HOME=$JAVA_HOME_DIR"
  echo "Environment=ANDROID_HOME=$SDK"
  echo "Environment=ANDROID_SDK_ROOT=$SDK"
  echo "Environment=ANDROID_AVD_HOME=/home/$RUNNER_USER/.android/avd"
} > "/etc/systemd/system/${UNIT}.d/runtime.conf"

systemctl daemon-reload
systemctl enable --now "$UNIT" >/dev/null 2>&1
sleep 3
systemctl is-active "$UNIT"
echo "runner=dq-$ROLE-gcp unit=$UNIT labels=$LABELS"
