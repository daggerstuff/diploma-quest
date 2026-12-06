#!/usr/bin/env bash
# Rebuild the offline signing VM image from this recipe.
# Usage: bash deployment/signing-vm/build.sh [VM_DIR]
# VM_DIR defaults to ~/offline-signing-vm. Needs network, QEMU/KVM, genisoimage,
# qemu-img, curl and the Android build-tools apksigner.jar this repo's release
# workflow pins (ANDROID_HOME/build-tools/<ver>/lib/apksigner.jar).
set -euo pipefail

recipe=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
vm_dir=${1:-$HOME/offline-signing-vm}
repo=$(git -C "$recipe" rev-parse --show-toplevel)
work="$vm_dir/rebuild-$(date +%Y%m%d)"
mkdir -p "$work"

[ -r /dev/kvm ] && [ -w /dev/kvm ] || { echo 'This build needs /dev/kvm (run where you can access the kvm group)' >&2; exit 1; }
for tool in qemu-system-x86_64 qemu-img genisoimage curl python3; do
  command -v "$tool" >/dev/null || { echo "missing tool: $tool" >&2; exit 1; }
done
git -C "$repo" diff --quiet -- deployment/signing-vm || {
  echo 'deployment/signing-vm has uncommitted changes; commit the recipe first so the built image is traceable' >&2
  exit 1; }

build_tools_ver=37.0.0
apksigner=${ANDROID_HOME:-/opt/android-sdk}/build-tools/$build_tools_ver/lib/apksigner.jar
[ -f "$apksigner" ] || { echo "apksigner.jar not found: $apksigner" >&2; exit 1; }

cd "$work"
echo "== $(date -u +%FT%TZ) build in $work"

echo '1/6 verifying recipe'
python3 "$recipe/check-drift.py"

echo '2/6 downloading Debian 12 base'
curl -fsSL -o debian-12.qcow2 https://cloud.debian.org/images/cloud/bookworm/latest/debian-12-generic-amd64.qcow2
curl -fsSL -o SHA512SUMS.debian https://cloud.debian.org/images/cloud/bookworm/latest/SHA512SUMS
grep 'debian-12-generic-amd64.qcow2$' SHA512SUMS.debian | sed 's/debian-12-generic-amd64.qcow2/debian-12.qcow2/' | sha512sum --check --status

echo '3/6 staging recovery tools'
mkdir -p seed tools
cp "$recipe"/user-data "$recipe"/meta-data seed/
cp "$apksigner" tools/apksigner.jar
curl -fsSL -o tools/current.apk https://quest.pixelthis.app/apk/diploma-quest-latest.apk
cp "$recipe"/certificate.sha256 "$recipe"/recovery-check tools/
python3 "$repo/deployment/verify_apk_signature.py" tools/current.apk \
  "$(python3 -c 'import json;print(json.load(open("'"$repo"'/deployment/android-signing-identity.json"))["certificate_sha256"])')"
chmod 0444 seed/* tools/*
genisoimage -quiet -output seed.iso -volid cidata -joliet -rock seed/
genisoimage -quiet -output tools.iso -volid RECOVERY_TOOLS -joliet -rock tools/

echo '4/6 provisioning guest (cloud-init powers off at the end)'
qemu-img create -f qcow2 -b debian-12.qcow2 -F qcow2 disk.qcow2 8G
qemu-system-x86_64 -name dq-signing-build -machine q35,accel=kvm -cpu host \
  -m 2048 -smp 2 \
  -drive file=disk.qcow2,format=qcow2,if=virtio \
  -drive file=seed.iso,format=raw,if=virtio,readonly=on \
  -drive file=tools.iso,format=raw,if=virtio,readonly=on \
  -nic none -display none -serial stdio -monitor none -no-reboot \
  > build-console.log 2>&1
grep -q 'Powering off' build-console.log || { tail -20 build-console.log >&2; echo 'guest did not power off cleanly' >&2; exit 1; }

echo '5/6 sealing the image'
qemu-img convert -O qcow2 -c disk.qcow2 offline-signing.qcow2
sha256sum offline-signing.qcow2 > SHA256SUMS.new

echo '6/6 re-pinning the workstation tree'
old_pin=$(cat "$vm_dir/SHA256SUMS" 2>/dev/null || echo none)
[ -d "$vm_dir" ] || mkdir -p "$vm_dir"
for f in README.md SHA256SUMS start.sh verify-recovered.py; do
  [ -e "$vm_dir/$f" ] || { echo "workstation tree is missing $f; refusing to touch it" >&2; exit 1; }
done
prev_image="$vm_dir/offline-signing.qcow2"
if [ -f "$prev_image" ] && [ "$old_pin" != none ]; then
  cp -- "$prev_image" "$work/offline-signing.prev.qcow2"
fi
mv -- offline-signing.qcow2 "$prev_image"
mv -- SHA256SUMS.new "$vm_dir/SHA256SUMS"
cp -- "$recipe"/user-data "$recipe"/meta-data "$recipe"/certificate.sha256 "$recipe"/recovery-check "$vm_dir/build/"
cp -- tools.iso "$vm_dir/build/tools.iso"
cp -- seed.iso "$vm_dir/build/seed-v2.iso"
python3 "$recipe/check-drift.py" --vm-dir "$vm_dir"

echo "== done. previous pin: $old_pin"
cat "$vm_dir/SHA256SUMS"
echo "Previous image kept at $work/offline-signing.prev.qcow2 until the next recovery drill passes."
