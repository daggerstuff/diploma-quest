#!/usr/bin/env bash
# Idempotent host provisioning for the Diploma Quest Google Cloud VM.
#
# Target: n2-standard-4 (4 vCPU / 16 GiB) with enableNestedVirtualization=true,
# Ubuntu 26.04+ x86_64. Safe to re-run; every step is guarded.
#
# Installs Node.js 24 LTS, Temurin JDK 25, Gradle 9.9.4, the Android SDK
# (cmdline-tools 23.0, platform 37.1, build-tools 37.0.0, emulator, API 35 x86_64
# system image), emulator runtime libraries, cloudflared, Docker, and the two
# unprivileged runner accounts.
#
# Usage: sudo bash deployment/gcp/provision-host.sh
set -euo pipefail
export DEBIAN_FRONTEND=noninteractive

NODE_MAJOR=24
JAVA_VERSION=25.0.5+8
GRADLE_VERSION=9.9.4
CMDLINE_TOOLS=23.0
CMDLINE_TOOLS_ZIP=16111833
BUILD_TOOLS=37.0.0
SYSTEM_IMAGE='system-images;android-35;google_apis;x86_64'
SDK=/opt/android-sdk
JAVA_HOME_DIR=/opt/java/temurin-25

# Pinned SHA-256 digests for every binary this script fetches outside apt. The
# values come from the publishers' release metadata (GitHub asset digests,
# services.gradle.org .sha256, and a one-time download of the Google cmdline
# archive, which publishes none). A bump means updating the pin in the same
# commit as the version, so a compromised mirror cannot slip a binary past
# provisioning. Node.js stays on the NodeSource apt repo: its packages are
# signature-verified by apt, and the moving setup script has no stable digest.
JDK_SHA256=68982529869257d0ee6b824ec5aa270ff8b118bb438670da0b97ebdab178d7fb
GRADLE_SHA256=b2e9488498a2495d12f499d55c9a16fc48b1961ef051d384e13276e333de9f9b
CLOUDFLARED_VERSION=2026.12.2
CLOUDFLARED_SHA256=758796d8fdea3c095a6899865e50a7a80b99d12d63a6e0e881ac14dcb1da51c2
CMDLINE_TOOLS_SHA256=0877a1d048fe4a24efe2eff536ca4223f7adeb58648bb81909d33c446918cfa8

log() { printf '==> %s\n' "$*"; }

verify_sha256() {
  local file="$1" expected="$2" label="$3"
  local actual
  actual=$(sha256sum "$file" | awk '{print $1}')
  if [ "$actual" != "$expected" ]; then
    rm -f "$file"
    echo "checksum mismatch for $label: got $actual want $expected" >&2
    exit 1
  fi
}

if ! swapon --show=NAME --noheadings | grep -q .; then
  log "creating 4G swapfile"
  fallocate -l 4G /swapfile
  chmod 600 /swapfile
  mkswap /swapfile >/dev/null
  swapon /swapfile
fi
grep -q '^/swapfile' /etc/fstab || echo '/swapfile none swap sw 0 0' >> /etc/fstab

log "installing base packages"
apt-get update -qq
apt-get install -y -qq \
  ca-certificates curl git unzip zip xz-utils jq rsync python3 python3-pip bind9-dnsutils \
  docker.io docker-compose-v2 qemu-system-x86 \
  libpulse0 libnss3 libx11-6 libxcomposite1 libxcursor1 libxi6 libxtst6 \
  libglu1-mesa libasound2t64 libgbm1 >/dev/null
systemctl enable --now docker >/dev/null 2>&1 || true

if ! command -v node >/dev/null || ! node -v | grep -q "^v${NODE_MAJOR}\."; then
  log "installing Node.js ${NODE_MAJOR}"
  curl -fsSL "https://deb.nodesource.com/setup_${NODE_MAJOR}.x" | bash - >/dev/null 2>&1
  apt-get install -y -qq nodejs >/dev/null
fi

if [ ! -x "$JAVA_HOME_DIR/bin/java" ]; then
  log "installing Temurin JDK ${JAVA_VERSION}"
  mkdir -p "$(dirname "$JAVA_HOME_DIR")"
  curl -fsSL -o /tmp/jdk25.tar.gz \
    "https://github.com/adoptium/temurin25-binaries/releases/download/jdk-${JAVA_VERSION//+/%2B}/OpenJDK25U-jdk_x64_linux_hotspot_${JAVA_VERSION//+/_}.tar.gz"
  verify_sha256 /tmp/jdk25.tar.gz "$JDK_SHA256" "Temurin JDK ${JAVA_VERSION}"
  rm -rf /tmp/jdk25-unpack && mkdir -p /tmp/jdk25-unpack
  tar -xzf /tmp/jdk25.tar.gz -C /tmp/jdk25-unpack
  mv /tmp/jdk25-unpack/* "$JAVA_HOME_DIR"
  rm -rf /tmp/jdk25-unpack /tmp/jdk25.tar.gz
fi

if [ ! -x "/opt/gradle/gradle-${GRADLE_VERSION}/bin/gradle" ]; then
  log "installing Gradle ${GRADLE_VERSION}"
  mkdir -p /opt/gradle
  curl -fsSL -o /tmp/gradle.zip \
    "https://services.gradle.org/distributions/gradle-${GRADLE_VERSION}-bin.zip"
  verify_sha256 /tmp/gradle.zip "$GRADLE_SHA256" "Gradle ${GRADLE_VERSION}"
  unzip -q -o /tmp/gradle.zip -d /opt/gradle
  rm -f /tmp/gradle.zip
fi
ln -sf "/opt/gradle/gradle-${GRADLE_VERSION}/bin/gradle" /usr/local/bin/gradle

if [ ! -x /usr/local/bin/cloudflared ]; then
  log "installing cloudflared"
  curl -fsSL -o /usr/local/bin/cloudflared \
    "https://github.com/cloudflare/cloudflared/releases/download/${CLOUDFLARED_VERSION}/cloudflared-linux-amd64"
  verify_sha256 /usr/local/bin/cloudflared "$CLOUDFLARED_SHA256" "cloudflared ${CLOUDFLARED_VERSION}"
  chmod 755 /usr/local/bin/cloudflared
fi

log "configuring runner accounts"
id -u dq-runner >/dev/null 2>&1 || useradd -m -s /bin/bash dq-runner
id -u dq-android >/dev/null 2>&1 || useradd -m -s /bin/bash dq-android
usermod -aG docker dq-runner
# KVM is scoped to the Android runner account only; dq-runner keeps no device access.
usermod -aG kvm dq-android
# /dev/kvm stays root:kvm 0660 (the udev default); never world-writable.
cat > /etc/udev/rules.d/70-dq-kvm.rules <<'EOF'
KERNEL=="kvm", GROUP="kvm", MODE="0660"
EOF
udevadm control --reload-rules >/dev/null 2>&1 || true
udevadm trigger --name-match=kvm >/dev/null 2>&1 || true

if [ ! -x "$SDK/cmdline-tools/${CMDLINE_TOOLS}/bin/sdkmanager" ]; then
  log "installing Android cmdline-tools ${CMDLINE_TOOLS}"
  curl -fsSL -o /tmp/cmdline-tools.zip \
    "https://dl.google.com/android/repository/commandlinetools-linux-${CMDLINE_TOOLS_ZIP}_latest.zip"
  verify_sha256 /tmp/cmdline-tools.zip "$CMDLINE_TOOLS_SHA256" "Android cmdline-tools ${CMDLINE_TOOLS}"
  rm -rf /tmp/cmdline-unpack && mkdir -p /tmp/cmdline-unpack "$SDK/cmdline-tools"
  unzip -q -o /tmp/cmdline-tools.zip -d /tmp/cmdline-unpack
  mv /tmp/cmdline-unpack/cmdline-tools "$SDK/cmdline-tools/${CMDLINE_TOOLS}"
  ln -sfn "$SDK/cmdline-tools/${CMDLINE_TOOLS}" "$SDK/cmdline-tools/latest"
  rm -rf /tmp/cmdline-unpack /tmp/cmdline-tools.zip
fi

export ANDROID_HOME="$SDK" ANDROID_SDK_ROOT="$SDK" JAVA_HOME="$JAVA_HOME_DIR"
export PATH="$JAVA_HOME/bin:$SDK/cmdline-tools/latest/bin:$SDK/platform-tools:$SDK/emulator:$PATH"
yes | sdkmanager --licenses >/dev/null 2>&1 || true
log "installing Android SDK packages"
sdkmanager --install \
  platform-tools 'platforms;android-37.1' "build-tools;${BUILD_TOOLS}" \
  emulator "$SYSTEM_IMAGE" >/dev/null

cat > /etc/profile.d/android-sdk.sh <<EOF
export ANDROID_HOME=$SDK
export ANDROID_SDK_ROOT=$SDK
export JAVA_HOME=$JAVA_HOME_DIR
export PATH=\$PATH:$SDK/cmdline-tools/latest/bin:$SDK/platform-tools:$SDK/emulator:/usr/local/bin
EOF

if [ ! -d "/home/dq-android/.android/avd/dq-ci.avd" ]; then
  log "creating dq-ci AVD"
  sudo -H -u dq-android env ANDROID_HOME="$SDK" ANDROID_SDK_ROOT="$SDK" \
    PATH="$PATH" bash -c \
    "echo no | avdmanager create avd -n dq-ci -k '${SYSTEM_IMAGE}' -d pixel_6 --force && \
     sed -i 's/disk.dataPartition.size=.*/disk.dataPartition.size=4096M/' /home/dq-android/.android/avd/dq-ci.avd/config.ini && \
     sed -i 's/hw.ramSize=.*/hw.ramSize=3072M/' /home/dq-android/.android/avd/dq-ci.avd/config.ini && \
     sed -i 's/vm.heapSize=.*/vm.heapSize=512M/' /home/dq-android/.android/avd/dq-ci.avd/config.ini" >/dev/null
fi
chown -R dq-android:dq-android "$SDK" /home/dq-android/.android 2>/dev/null || true

log "verification"
echo "node=$(node -v)"
echo "java=$("$JAVA_HOME_DIR/bin/java" -version 2>&1 | head -1)"
echo "gradle=$(gradle -v 2>&1 | grep '^Gradle ' | head -1)"
echo "docker=$(docker --version)"
echo "cloudflared=$(cloudflared --version 2>&1 | head -1)"
echo "sdk=$(du -sh "$SDK" | cut -f1)"
echo "swap=$(swapon --show=SIZE --noheadings | tr -d ' ')"
sudo -u dq-android python3 -c '
import fcntl, os
fd = os.open("/dev/kvm", os.O_RDWR)
assert fcntl.ioctl(fd, 0xAE00, 0) == 12
os.close(fd)
print("kvm_api=12 for dq-android")
'
