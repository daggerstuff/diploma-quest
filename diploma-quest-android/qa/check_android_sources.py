"""Source consistency gate. Not a replacement for Gradle compilation or device tests."""
from pathlib import Path
import json
import re

root = Path(__file__).resolve().parents[1]
java = root / 'app/src/main/java/com/diplomaquest/nativeapp'
ui = (java / 'MainActivity.kt').read_text()
vm = (java / 'QuestViewModel.kt').read_text()
api = (java / 'QuestApi.kt').read_text()
manifest = (root / 'app/src/main/AndroidManifest.xml').read_text()
checks = {
    'No direct writes to private ViewModel toast setter': 'vm.toast =' not in ui,
    'CSV preview receives public notification method': 'vm.setNotice(' in ui and 'fun setNotice(' in vm,
    'CSV I/O happens on IO dispatcher': 'fun importCsv(' in vm and 'withContext(Dispatchers.IO)' in vm,
    'CSV import limited to 120 KB': 'output.size() > 120_000' in vm,
    'Focus session uses elapsed realtime': 'SystemClock.elapsedRealtime()' in vm,
    'Focus cannot be claimed before timer completes in UI': 'enabled = vm.focusReady && !vm.working' in ui,
    'TLS-only remote server': 'url.protocol == "https"' in api,
    'No cleartext': 'android:usesCleartextTraffic="false"' in manifest,
    'App does not allow Android backup': 'android:allowBackup="false"' in manifest,
    'Easter egg retained': 'CONCEALED_EGG_PHRASE' in ui,
    'GitHub build workflow exists': (root/'.github/workflows/android-debug.yml').exists(),
    'Canonical Ellie WebP resource exists': (root/'app/src/main/res/drawable-nodpi/ellie_master.webp').is_file(),
    'Android uses canonical Ellie mascot composable': 'painterResource(R.drawable.ellie_master)' in ui and 'EllieMascot(' in ui,
    'Gift landing uses canonical Ellie art': 'EllieMascot(' in (java/'GiftLanding.kt').read_text(),
    'Retired Ellie vector is not referenced': 'R.drawable.ellie_hero' not in ui and 'R.drawable.ellie_hero' not in (java/'GiftLanding.kt').read_text(),
}
for name, ok in checks.items():
    print(f'{"PASS" if ok else "FAIL"} {name}')
if not all(checks.values()):
    raise SystemExit(1)
