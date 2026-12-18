"""Source consistency gate. Not a replacement for Gradle compilation or device tests."""
from collections.abc import Iterator
from pathlib import Path
import re
import struct

from tree_sitter import Language, Node, Parser
import tree_sitter_kotlin

_KOTLIN = Language(tree_sitter_kotlin.language())


def _kotlin_nodes(source: str) -> Iterator[Node]:
    stack = [Parser(_KOTLIN).parse(source.encode()).root_node]
    while stack:
        node = stack.pop()
        yield node
        stack.extend(reversed(node.children))


def renders_widget(source: str) -> bool:
    """True when the source calls `QuestCountdownWidget.render`.

    Structural on purpose. That the call executes is proven by the connected instrumentation gate,
    which fails unless every `@Test` passes on a device, so this rule only has to catch the call
    disappearing from the suite. It deliberately resolves no scopes, receivers or overloads: doing
    that from syntax alone was wrong often enough to produce eleven review rounds on #90, and every
    one of those cases needs type information a parser does not have.
    """
    if not source:
        return False
    data = source.encode()
    for node in _kotlin_nodes(source):
        if node.type == 'call_expression' and node.children:
            callee = node.children[0]
            # Kotlin allows a line break before the member-access dot, so compare the tokens
            # rather than the formatted source.
            if ''.join(data[callee.start_byte:callee.end_byte].decode().split()) == 'QuestCountdownWidget.render':
                return True
    return False


def main() -> None:
    root = Path(__file__).resolve().parents[1]
    java = root / 'app/src/main/java/com/diplomaquest/nativeapp'
    ui = '\n'.join((java / name).read_text() for name in ('MainActivity.kt', 'PlayerScreens.kt', 'MasterScreen.kt', 'AuthAndConfigScreens.kt', 'StudyProgressCards.kt'))
    vm = (java / 'QuestViewModel.kt').read_text()
    focus = (java / 'FocusController.kt').read_text()
    api = (java / 'QuestApi.kt').read_text()
    manifest = (root / 'app/src/main/AndroidManifest.xml').read_text()
    theme = (java / 'ui/theme/Theme.kt').read_text()
    gradle = (root / 'app/build.gradle.kts').read_text()
    widget = (java / 'QuestCountdownWidget.kt').read_text()
    widget_provider = (root / 'app/src/main/res/xml/quest_countdown_widget_info.xml').read_text()
    widget_test = root / 'app/src/androidTest/java/com/diplomaquest/nativeapp/CountdownWidgetTest.kt'
    widget_test_source = widget_test.read_text() if widget_test.is_file() else ''
    auth = (java / 'AuthAndConfigScreens.kt').read_text()
    player = (java / 'PlayerScreens.kt').read_text()
    main_activity = (java / 'MainActivity.kt').read_text()
    slots = (java / 'SlotsScreen.kt').read_text()

    # A widget only exists on a launcher, so the instrumented suite is the only place it is ever laid
    # out. The connected test gate proves the suite runs and passes on a device; this rule only has
    # to notice the render call being dropped from the source, so it matches the call node itself.
    checks = {
        'No direct writes to private ViewModel toast setter': 'vm.toast =' not in ui,
        'CSV preview receives public notification method': 'vm.setNotice(' in ui and 'fun setNotice(' in vm,
        'CSV I/O happens on IO dispatcher': 'fun importCsv(' in vm and 'withContext(Dispatchers.IO)' in vm,
        'CSV import limited to 120 KB': 'output.size() > 120_000' in vm,
        'Focus session uses elapsed realtime': 'SystemClock.elapsedRealtime()' in focus,
        'Focus completion is timer-driven, not a manual claim button': 'FocusTimerCard(' in ui and 'finishFocus' not in vm and 'focusState' in vm,
        'TLS-only remote server': 'url.protocol == "https"' in api,
        'No cleartext': 'android:usesCleartextTraffic="false"' in manifest,
        'App does not allow Android backup': 'android:allowBackup="false"' in manifest,
        'Easter egg retained': 'I love you, Tailer' in ui,
        'Root Android debug workflow exists': (root.parent / '.github/workflows/android-debug.yml').exists(),
        'Bundled curriculum matches web source of truth': (root / 'app/src/main/assets/curriculum.json').read_bytes() == (root.parent / 'server/curriculum.json').read_bytes(),
        'Canonical Ellie WebP resource exists': (root / 'app/src/main/res/drawable-nodpi/ellie_master.webp').is_file(),
        'Android uses canonical Ellie mascot composable': bool(re.search(r'painterResource\(\s*when \(mood\)', theme)) and 'EllieMascot(' in theme,
        'Gift landing uses canonical Ellie art': 'EllieMascot(' in (java / 'GiftLanding.kt').read_text(),
        'Retired Ellie vector is not referenced': 'R.drawable.ellie_hero' not in ui and 'R.drawable.ellie_hero' not in (java / 'GiftLanding.kt').read_text(),
        'Launcher icon declared in manifest': 'android:icon="@mipmap/ic_launcher"' in manifest and 'android:roundIcon="@mipmap/ic_launcher_round"' in manifest,
        'Adaptive launcher icon exists': (root / 'app/src/main/res/mipmap-anydpi/ic_launcher.xml').is_file() and (root / 'app/src/main/res/mipmap-anydpi/ic_launcher_round.xml').is_file(),
        'Launcher foreground and monochrome exist': (root / 'app/src/main/res/drawable-nodpi/ic_launcher_foreground.png').is_file() and (root / 'app/src/main/res/drawable-nodpi/ic_launcher_monochrome.png').is_file(),
        'Launcher background colour declared': '<color name="ic_launcher_background">#FFC259</color>' in (root / 'app/src/main/res/values/ic_launcher_background.xml').read_text(),
        'Countdown widget is registered for AppWidget updates': '.QuestCountdownWidget' in manifest and 'android.appwidget.action.APPWIDGET_UPDATE' in manifest,
        'Countdown widget declares its provider metadata': 'android.appwidget.provider' in manifest and (root / 'app/src/main/res/xml/quest_countdown_widget_info.xml').is_file(),
        'Countdown widget refreshes itself instead of the 30-minute minimum': 'android:updatePeriodMillis="0"' in widget_provider and 'setAndAllowWhileIdle' in widget,
        'Countdown widget is available on the lock screen': 'keyguard' in widget_provider and 'initialKeyguardLayout' in widget_provider,
        'Countdown widget reads the server-owned target': 'api/countdown' in widget and 'Instant.parse' in widget,
        'Countdown widget is rendered by the instrumented suite': renders_widget(widget_test_source),
        'Consent row is one toggleable checkbox for TalkBack': '.toggleable(value = acceptPolicy, role = Role.Checkbox' in auth and 'Checkbox(checked = acceptPolicy, onCheckedChange = null)' in auth,
        'Course completion is a toggleable row': '.toggleable(value = completed, role = Role.Checkbox' in player,
        'Bottom nav icons are decorative': main_activity.count('Icon(tabIcon(item), contentDescription = null)') == 2,
        'Arcade lever keeps a 48dp touch target': 'private fun ArcadeLever(' in slots and '.width(48.dp)' in slots,
        'Arcade settings button keeps a 48dp target and a name': 'Modifier.size(48.dp).semantics { contentDescription = "Arcade settings" }' in slots,
        'Study helper asks the server, never a client SDK': 'study/chat' in vm and 'study/quiz' in vm and 'study/notes' in vm and 'firebase' not in gradle.lower() and 'generativelanguage' not in (ui + vm).lower(),
    }
    for name, ok in checks.items():
        print(f'{"PASS" if ok else "FAIL"} {name}')
    if not all(checks.values()):
        raise SystemExit(1)

    # RIFF length validation catches a truncated WebP before Gradle produces an APK.
    web = root.parent / 'server/public/art'
    seen: set[bytes] = set()
    for state in ('master', 'welcome', 'guide', 'thinking', 'celebrate', 'encourage'):
        resource = root / f'app/src/main/res/drawable-nodpi/ellie_{state}.webp'
        data = resource.read_bytes()
        assert data[:4] == b'RIFF' and data[8:12] == b'WEBP', resource
        assert struct.unpack('<I', data[4:8])[0] + 8 == len(data), f'Truncated image: {resource}'
        assert data == (web / f'ellie-{state}.webp').read_bytes(), f'Client artwork mismatch: {state}'
        assert data not in seen, f'Duplicate pose: {state}'
        seen.add(data)
    print('PASS Six complete WebP files, distinct poses, identical web/Android bytes')


if __name__ == '__main__':
    main()
