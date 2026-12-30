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


def _strip_comments(source: str) -> str:
    """Source with Kotlin comments blanked, so a literal in a comment cannot satisfy a check."""
    without_block = re.sub(r"/\*.*?\*/", "", source, flags=re.DOTALL)
    return re.sub(r"//[^\n]*", "", without_block)


def _call_texts(source: str, callee_suffix: str,
                 within: tuple[int, int] | None = None) -> list[str]:
    """Raw text of every call expression whose callee ends with `callee_suffix`.

    Nodes, not lines: a call inside a comment or a string is not a call expression, so a
    commented-out control cannot satisfy a rule. Scope is not resolved - that needs type
    information a parser does not have - so a rule matches the call by its callee and its
    own arguments, and `within` restricts the search to a byte range such as one function.
    """
    if not source:
        return []
    data = source.encode()
    out = []
    for node in _kotlin_nodes(source):
        if within and not (within[0] <= node.start_byte and node.end_byte <= within[1]):
            continue
        if node.type == 'call_expression' and node.children:
            callee = ''.join(data[node.children[0].start_byte:node.children[0].end_byte].decode().split())
            if callee.endswith(callee_suffix):
                out.append(data[node.start_byte:node.end_byte].decode())
    return out


def _function_span(source: str, name: str) -> tuple[int, int] | None:
    """Byte range of the function declaration named `name`, or None when absent."""
    data = source.encode()
    for node in _kotlin_nodes(source):
        if node.type == 'function_declaration':
            for child in node.children:
                if child.type == 'identifier' and data[child.start_byte:child.end_byte].decode() == name:
                    return node.start_byte, node.end_byte
    return None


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
    arcade = (java / 'ArcadeScreen.kt').read_text()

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
        'Consent row is one toggleable checkbox for TalkBack': bool(_call_texts(auth, '.toggleable')) and any(
            re.search(r'value\s*=\s*acceptPolicy', t) and re.search(r'role\s*=\s*Role\.Checkbox', t)
            for t in _call_texts(auth, '.toggleable')
        ) and any(
            re.search(r'checked\s*=\s*acceptPolicy', t) and re.search(r'onCheckedChange\s*=\s*null', t)
            for t in _call_texts(auth, 'Checkbox')
        ),
        'Course completion is a toggleable row': any(
            re.search(r'value\s*=\s*completed', t) and re.search(r'role\s*=\s*Role\.Checkbox', t)
            for t in _call_texts(player, '.toggleable')
        ),
        # Every tabIcon call site (the phone bar, the rail and the overflow-menu row) stays decorative.
        'Bottom nav icons are decorative': (
            lambda icons: len(icons) >= 2
            and all(re.search(r'contentDescription\s*=\s*null', t) for t in icons)
        )([t for t in _call_texts(main_activity, 'Icon') if t.startswith('Icon(') and 'tabIcon(' in t]),
        'Arcade offers both ways in (ticket and coin spins)': (
            lambda calls: any('"ticket"' in call for call in calls)
            and any('"coins"' in call for call in calls)
            and 'FREE SPIN' in _strip_comments(arcade)
        )(_call_texts(arcade, 'spinArcade')),
        'Arcade settings button keeps a 48dp target and a name': any(
            re.search(r'size\s*\(\s*48\.dp\s*\)', t) and re.search(r'contentDescription\s*=\s*"Arcade settings"', t)
            for t in _call_texts(arcade, 'IconButton')
        ),
        'Study helper asks the server, never a client SDK': 'study/chat' in vm and 'study/quiz' in vm and 'study/notes' in vm and 'firebase' not in gradle.lower() and 'generativelanguage' not in (ui + vm).lower(),
    }
    for name, ok in checks.items():
        print(f'{"PASS" if ok else "FAIL"} {name}')
    if not all(checks.values()):
        raise SystemExit(1)

    # RIFF length validation catches a truncated WebP before Gradle produces an APK.
    web = root.parent / 'server/public/art'
    seen: set[bytes] = set()
    for state in ('master', 'welcome', 'guide', 'thinking', 'celebrate', 'jackpot', 'encourage'):
        resource = root / f'app/src/main/res/drawable-nodpi/ellie_{state}.webp'
        data = resource.read_bytes()
        assert data[:4] == b'RIFF' and data[8:12] == b'WEBP', resource
        assert struct.unpack('<I', data[4:8])[0] + 8 == len(data), f'Truncated image: {resource}'
        assert data == (web / f'ellie-{state}.webp').read_bytes(), f'Client artwork mismatch: {state}'
        assert data not in seen, f'Duplicate pose: {state}'
        seen.add(data)
    for state in ('master', 'welcome', 'guide', 'thinking', 'celebrate', 'encourage'):
        resource = root / f'app/src/main/res/drawable-nodpi/ellie_newyear_{state}.webp'
        web_file = web / f'ellie-newyear-{state}.webp'
        assert resource.is_file() and web_file.is_file(), resource
        data = resource.read_bytes()
        assert data[:4] == b'RIFF' and data[8:12] == b'WEBP', resource
        assert struct.unpack('<I', data[4:8])[0] + 8 == len(data), f'Truncated image: {resource}'
        assert data == web_file.read_bytes(), f'New Year artwork mismatch: {state}'
        assert data not in seen, f'Duplicate New Year pose: {state}'
        seen.add(data)
    pattern = root / 'app/src/main/res/drawable-nodpi/newyear_pattern.webp'
    assert pattern.is_file() and pattern.read_bytes() == (web / 'newyear-pattern.webp').read_bytes(), 'New Year pattern mismatch'
    print('PASS Seven complete WebP files plus New Year variants and pattern tile, distinct poses, identical web/Android bytes')


if __name__ == '__main__':
    main()
