"""Source consistency gate. Not a replacement for Gradle compilation or device tests."""
import re
from pathlib import Path

root = Path(__file__).resolve().parents[1]
java = root / 'app/src/main/java/com/diplomaquest/nativeapp'
ui = '\n'.join((java / name).read_text() for name in ('MainActivity.kt', 'PlayerScreens.kt', 'MasterScreen.kt', 'AuthAndConfigScreens.kt', 'StudyProgressCards.kt'))
vm = (java / 'QuestViewModel.kt').read_text()
api = (java / 'QuestApi.kt').read_text()
manifest = (root / 'app/src/main/AndroidManifest.xml').read_text()
theme = (java / 'ui/theme/Theme.kt').read_text()
gradle = (root / 'app/build.gradle.kts').read_text()
widget = (java / 'QuestCountdownWidget.kt').read_text()
widget_provider = (root / 'app/src/main/res/xml/quest_countdown_widget_info.xml').read_text()
widget_test = root / 'app/src/androidTest/java/com/diplomaquest/nativeapp/CountdownWidgetTest.kt'
widget_test_source = widget_test.read_text() if widget_test.is_file() else ''


def body_of(source, opener):
    """The brace-matched body that starts at the opening brace after `opener`."""
    start = source.find('{', opener)
    if start < 0:
        return ''
    depth = 0
    for index in range(start, len(source)):
        if source[index] == '{':
            depth += 1
        elif source[index] == '}':
            depth -= 1
            if depth == 0:
                return source[start:index + 1]
    return ''


def declared_functions(source):
    """name -> every body declared under that name, because Kotlin allows overloads."""
    declarations = [(match.group(1), match.end()) for match in re.finditer(r'\bfun\s+(\w+)\s*\(', source)]
    bounds = [opener for _, opener in declarations] + [len(source)]
    functions = {}
    for index, (name, opener) in enumerate(declarations):
        brace = source.find('{', opener)
        # An expression body has no brace of its own; taking the next declaration's block would
        # credit this function with code it never runs.
        body = body_of(source, opener) if 0 <= brace < bounds[index + 1] else ''
        functions.setdefault(name, []).append(body)
    return functions


def test_names(source):
    """Every enabled @Test method, including annotations that carry arguments."""
    return [match.group(1) for match in re.finditer(r'@Test(?:\([^)]*\))?\s+fun\s+(\w+)\s*\(', source)]


def reaches_widget_render(functions, name, seen=None):
    """True when `name` renders the widget, directly or through another local function."""
    seen = set() if seen is None else seen
    if name in seen or name not in functions:
        return False
    seen.add(name)
    return any(
        'QuestCountdownWidget.render' in body
        or any(reaches_widget_render(functions, called, seen) for called in re.findall(r'\b(\w+)\s*\(', body))
        for body in functions[name]
    )


# A widget only exists on a launcher, so the instrumented suite is the only place it is ever laid
# out. The gate follows the call graph from each enabled @Test to QuestCountdownWidget.render
# instead of naming a helper, so renaming one keeps the suite covered and dropping either link
# fails the check.
widget_functions = declared_functions(widget_test_source)
widget_rendered = any(reaches_widget_render(widget_functions, name) for name in test_names(widget_test_source))
checks = {
    'No direct writes to private ViewModel toast setter': 'vm.toast =' not in ui,
    'CSV preview receives public notification method': 'vm.setNotice(' in ui and 'fun setNotice(' in vm,
    'CSV I/O happens on IO dispatcher': 'fun importCsv(' in vm and 'withContext(Dispatchers.IO)' in vm,
    'CSV import limited to 120 KB': 'output.size() > 120_000' in vm,
    'Focus session uses elapsed realtime': 'SystemClock.elapsedRealtime()' in vm,
    'Focus completion is timer-driven, not a manual claim button': 'FocusTimerCard(' in ui and 'finishFocus' not in vm and 'focusState' in vm,
    'TLS-only remote server': 'url.protocol == "https"' in api,
    'No cleartext': 'android:usesCleartextTraffic="false"' in manifest,
    'App does not allow Android backup': 'android:allowBackup="false"' in manifest,
    'Easter egg retained': 'I love you, Tailer' in ui,
    'Root Android debug workflow exists': (root.parent/'.github/workflows/android-debug.yml').exists(),
    'Bundled curriculum matches web source of truth': (root/'app/src/main/assets/curriculum.json').read_bytes() == (root.parent/'server/curriculum.json').read_bytes(),
    'Canonical Ellie WebP resource exists': (root/'app/src/main/res/drawable-nodpi/ellie_master.webp').is_file(),
    'Android uses canonical Ellie mascot composable': bool(re.search(r'painterResource\(\s*when \(mood\)', theme)) and 'EllieMascot(' in theme,
    'Gift landing uses canonical Ellie art': 'EllieMascot(' in (java/'GiftLanding.kt').read_text(),
    'Retired Ellie vector is not referenced': 'R.drawable.ellie_hero' not in ui and 'R.drawable.ellie_hero' not in (java/'GiftLanding.kt').read_text(),
    'Launcher icon declared in manifest': 'android:icon="@mipmap/ic_launcher"' in manifest and 'android:roundIcon="@mipmap/ic_launcher_round"' in manifest,
    'Adaptive launcher icon exists': (root/'app/src/main/res/mipmap-anydpi/ic_launcher.xml').is_file() and (root/'app/src/main/res/mipmap-anydpi/ic_launcher_round.xml').is_file(),
    'Launcher foreground and monochrome exist': (root/'app/src/main/res/drawable-nodpi/ic_launcher_foreground.png').is_file() and (root/'app/src/main/res/drawable-nodpi/ic_launcher_monochrome.png').is_file(),
    'Launcher background colour declared': '<color name="ic_launcher_background">#FFC259</color>' in (root/'app/src/main/res/values/ic_launcher_background.xml').read_text(),
    'Countdown widget is registered for AppWidget updates': '.QuestCountdownWidget' in manifest and 'android.appwidget.action.APPWIDGET_UPDATE' in manifest,
    'Countdown widget declares its provider metadata': 'android.appwidget.provider' in manifest and (root/'app/src/main/res/xml/quest_countdown_widget_info.xml').is_file(),
    'Countdown widget refreshes itself instead of the 30-minute minimum': 'android:updatePeriodMillis="0"' in widget_provider and 'setAndAllowWhileIdle' in widget,
    'Countdown widget is available on the lock screen': 'keyguard' in widget_provider and 'initialKeyguardLayout' in widget_provider,
    'Countdown widget reads the server-owned target': 'api/countdown' in widget and 'Instant.parse' in widget,
    'Countdown widget is rendered by the instrumented suite': widget_rendered,
    'Study helper asks the server, never a client SDK': 'study/chat' in vm and 'study/quiz' in vm and 'study/notes' in vm and 'firebase' not in gradle.lower() and 'generativelanguage' not in (ui + vm).lower(),
}
for name, ok in checks.items():
    print(f'{"PASS" if ok else "FAIL"} {name}')
if not all(checks.values()):
    raise SystemExit(1)


# RIFF length validation catches a truncated WebP before Gradle produces an APK.
import struct

web = root.parent / 'server/public/art'
seen = set()
for state in ('master', 'welcome', 'guide', 'thinking', 'celebrate', 'encourage'):
    resource = root / f'app/src/main/res/drawable-nodpi/ellie_{state}.webp'
    data = resource.read_bytes()
    assert data[:4] == b'RIFF' and data[8:12] == b'WEBP', resource
    assert struct.unpack('<I', data[4:8])[0] + 8 == len(data), f'Truncated image: {resource}'
    assert data == (web / f'ellie-{state}.webp').read_bytes(), f'Client artwork mismatch: {state}'
    assert data not in seen, f'Duplicate pose: {state}'
    seen.add(data)
print('PASS Six complete WebP files, distinct poses, identical web/Android bytes')
