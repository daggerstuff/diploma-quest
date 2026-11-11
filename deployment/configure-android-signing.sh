#!/usr/bin/env bash
# Run on the trusted operator's computer. Credentials never enter chat or Git.
set -euo pipefail
umask 077
for tool in keytool gh python3; do command -v "$tool" >/dev/null || { echo "Missing tool: $tool" >&2; exit 1; }; done
gh auth status >/dev/null
read -r -p 'Existing keystore path, or new path to create: ' dq_keystore
read -r -p 'Release key alias: ' dq_alias
test -n "$dq_keystore" && test -n "$dq_alias"
if [ ! -f "$dq_keystore" ]; then
  echo 'Creating a new release identity. Use an existing keystore if this app has a production signing identity.'
  keytool -genkeypair -keystore "$dq_keystore" -alias "$dq_alias" -keyalg RSA -keysize 3072 -validity 10000
fi
keytool -list -keystore "$dq_keystore" -alias "$dq_alias" >/dev/null
echo 'Keep an encrypted offline backup of the keystore and its passwords before proceeding.'
read -r -p 'Backup secured? Type yes to upload signing configuration: ' dq_confirm
[ "$dq_confirm" = yes ] || exit 1
python3 - "$dq_keystore" <<'PY' | gh secret set DQ_RELEASE_KEYSTORE_B64 --repo daggerstuff/diploma-quest
import base64,sys
with open(sys.argv[1],'rb') as source:
    print(base64.b64encode(source.read()).decode())
PY
printf '%s' "$dq_alias" | gh secret set DQ_RELEASE_KEY_ALIAS --repo daggerstuff/diploma-quest
echo 'Enter the keystore password into the GitHub CLI prompt.'
gh secret set DQ_RELEASE_STORE_PASSWORD --repo daggerstuff/diploma-quest
echo 'Enter the key password (usually the same password for PKCS12) into the GitHub CLI prompt.'
gh secret set DQ_RELEASE_KEY_PASSWORD --repo daggerstuff/diploma-quest
echo 'Signing configuration stored. Run the Signed release build workflow and verify its certificate fingerprint.'
