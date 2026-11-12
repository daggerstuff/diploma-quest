#!/bin/bash
set -euo pipefail
export DEBIAN_FRONTEND=noninteractive

RUNNER_USER=dq-android
SDK=/opt/android-sdk

if [ ! -f /swapfile ]; then
  fallocate -l 2G /swapfile
  chmod 600 /swapfile
  mkswap /swapfile >/dev/null
  swapon /swapfile
fi
grep -q '^/swapfile' /etc/fstab || echo '/swapfile none swap sw 0 0' >> /etc/fstab

apt-get update -qq
apt-get install -y -qq \
  openjdk-17-jdk-headless unzip curl \
  libpulse0 libnss3 libx11-6 libxcomposite1 libxcursor1 libxi6 libxtst6 \
  libglu1-mesa libasound2t64 >/dev/null

id -u "$RUNNER_USER" >/dev/null 2>&1 || useradd -m -s /bin/bash "$RUNNER_USER"
usermod -aG kvm "$RUNNER_USER"

if [ ! -x "$SDK/cmdline-tools/latest/bin/sdkmanager" ]; then
  curl -sSLo /tmp/cmdline-tools.zip https://dl.google.com/android/repository/commandlinetools-linux-11076708_latest.zip
  rm -rf /tmp/cmdline-unpack
  mkdir -p /tmp/cmdline-unpack "$SDK/cmdline-tools"
  unzip -q -o /tmp/cmdline-tools.zip -d /tmp/cmdline-unpack
  mv /tmp/cmdline-unpack/cmdline-tools "$SDK/cmdline-tools/latest"
fi

export ANDROID_HOME="$SDK"
export ANDROID_SDK_ROOT="$SDK"
yes | "$SDK/cmdline-tools/latest/bin/sdkmanager" --licenses >/dev/null 2>&1 || true
"$SDK/cmdline-tools/latest/bin/sdkmanager" --install \
  platform-tools 'platforms;android-36' 'build-tools;36.0.0' 'build-tools;35.0.0' \
  emulator 'system-images;android-35;google_apis;x86_64' >/dev/null

chown -R "$RUNNER_USER:$RUNNER_USER" "$SDK"

cat > /etc/profile.d/android-sdk.sh <<'EOF'
export ANDROID_HOME=/opt/android-sdk
export ANDROID_SDK_ROOT=/opt/android-sdk
export PATH=$PATH:/opt/android-sdk/cmdline-tools/latest/bin:/opt/android-sdk/platform-tools:/opt/android-sdk/emulator
EOF

if [ ! -d "/home/$RUNNER_USER/.android/avd/dq-ci.avd" ]; then
  sudo -H -u "$RUNNER_USER" env ANDROID_HOME="$SDK" ANDROID_SDK_ROOT="$SDK" \
    PATH="$PATH:$SDK/cmdline-tools/latest/bin:$SDK/platform-tools:$SDK/emulator" \
    bash -c "cd /home/$RUNNER_USER && echo no | avdmanager create avd -n dq-ci -k 'system-images;android-35;google_apis;x86_64' -d pixel_6 --force" >/dev/null
fi

echo "provision-host: java=$(java -version 2>&1 | head -1)"
echo "provision-host: sdk=$(du -sh "$SDK" | cut -f1) swap=$(swapon --show=SIZE --noheadings | tr -d ' ')"
