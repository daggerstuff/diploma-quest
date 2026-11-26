"""Source consistency gate. Not a replacement for Gradle compilation or device tests."""
from dataclasses import dataclass
from pathlib import Path
import re
import struct

_DECL_BOUNDARY_RE = re.compile(
    r'^(?:@[A-Za-z_]\w*(?:\([^)]*\))?\s+)*'
    r'(?:(?:private|internal|protected|public|override|open|abstract|final|inline|suspend|const|lateinit|companion|data|sealed|enum)\s+)*'
    r'(?:fun|val|var|class|interface|object|typealias|init)\b'
)
_FUN_RE = re.compile(r'\bfun\s+(?:<[^>{}]*>\s*)?(\w+)\s*\(')
_CALL_RE = re.compile(r'\b(\w+)\s*\(')
_TEST_RE = re.compile(r'@Test(?:\([^)]*\))?\s+(?:(?:private|internal|public|open|suspend)\s+)*fun\s+(\w+)\s*\(')


@dataclass(frozen=True)
class FunctionDecl:
    min_args: int
    max_args: int | None
    param_names: tuple[str, ...]
    body: str
    is_test: bool = False

    def accepts(self, arg_count: int, named_args: tuple[str, ...] = ()) -> bool:
        if arg_count < self.min_args:
            return False
        if self.max_args is not None and arg_count > self.max_args:
            return False
        return all(name in self.param_names for name in named_args)


def strip_comments_and_strings(source: str) -> str:
    """Blank out Kotlin comments and string/char contents while preserving newlines and delimiters."""
    out: list[str] = []
    i = 0
    n = len(source)
    while i < n:
        ch = source[i]
        nxt = source[i + 1] if i + 1 < n else ''
        if ch == '/' and nxt == '/':
            end = source.find('\n', i)
            if end < 0:
                out.append(' ' * (n - i))
                break
            out.append(' ' * (end - i))
            i = end
        elif ch == '/' and nxt == '*':
            depth = 1
            out.extend((' ', ' '))
            i += 2
            while i < n and depth > 0:
                if source[i : i + 2] == '/*':
                    depth += 1
                    out.extend((' ', ' '))
                    i += 2
                elif source[i : i + 2] == '*/':
                    depth -= 1
                    out.extend((' ', ' '))
                    i += 2
                else:
                    out.append('\n' if source[i] == '\n' else ' ')
                    i += 1
        elif source[i : i + 3] == '"""':
            out.append('   ')
            i += 3
            while i < n and source[i : i + 3] != '"""':
                out.append('\n' if source[i] == '\n' else ' ')
                i += 1
            if i < n:
                out.append('   ')
                i += 3
        elif ch == '"':
            out.append('"')
            i += 1
            while i < n and source[i] != '"':
                if source[i] == '\\' and i + 1 < n:
                    out.append('\n' if source[i + 1] == '\n' else '  ')
                    i += 2
                else:
                    out.append('\n' if source[i] == '\n' else ' ')
                    i += 1
            if i < n:
                out.append('"')
                i += 1
        elif ch == "'":
            out.append("'")
            i += 1
            while i < n and source[i] != "'":
                if source[i] == '\\' and i + 1 < n:
                    out.append('  ')
                    i += 2
                else:
                    out.append(' ')
                    i += 1
            if i < n:
                out.append("'")
                i += 1
        else:
            out.append(ch)
            i += 1
    return ''.join(out)


def _matching_delimiter(source: str, opener: int, open_ch: str, close_ch: str) -> int:
    depth = 0
    for index in range(opener, len(source)):
        ch = source[index]
        if ch == open_ch:
            depth += 1
        elif ch == close_ch:
            depth -= 1
            if depth == 0:
                return index
    return -1


def _split_top_level(text: str) -> list[str]:
    if not text.strip():
        return []
    parts: list[str] = []
    start = 0
    paren = bracket = brace = angle = 0
    for i, ch in enumerate(text):
        if ch == '(':
            paren += 1
        elif ch == ')' and paren > 0:
            paren -= 1
        elif ch == '[':
            bracket += 1
        elif ch == ']' and bracket > 0:
            bracket -= 1
        elif ch == '{':
            brace += 1
        elif ch == '}' and brace > 0:
            brace -= 1
        elif ch == '<':
            angle += 1
        elif ch == '>' and angle > 0 and (i == 0 or text[i - 1] != '-'):
            angle -= 1
        elif ch == ',' and paren == bracket == brace == angle == 0:
            parts.append(text[start:i])
            start = i + 1
    parts.append(text[start:])
    return [part for part in parts if part.strip()]


def _parse_parameters(params_text: str) -> tuple[int, int | None, tuple[str, ...]]:
    min_args = 0
    max_args: int | None = 0
    names: list[str] = []
    for raw in _split_top_level(params_text):
        is_vararg = bool(re.search(r'\bvararg\b', raw.split(':', 1)[0]))
        has_default = False
        paren = bracket = brace = angle = 0
        for i, ch in enumerate(raw):
            if ch == '(':
                paren += 1
            elif ch == ')' and paren > 0:
                paren -= 1
            elif ch == '[':
                bracket += 1
            elif ch == ']' and bracket > 0:
                bracket -= 1
            elif ch == '{':
                brace += 1
            elif ch == '}' and brace > 0:
                brace -= 1
            elif ch == '<':
                angle += 1
            elif ch == '>' and angle > 0 and (i == 0 or raw[i - 1] != '-'):
                angle -= 1
            elif ch == '=' and paren == bracket == brace == angle == 0:
                has_default = True
                break
        head = raw.split(':', 1)[0].strip()
        ident = re.findall(r'\b(\w+)\b', head)
        if ident:
            names.append(ident[-1])
        if not has_default and not is_vararg:
            min_args += 1
        if is_vararg:
            max_args = None
        elif max_args is not None:
            max_args += 1
    return min_args, max_args, tuple(names)


def _expression_end(source: str, start: int) -> int:
    brace = paren = bracket = 0
    i = start
    n = len(source)
    while i < n:
        ch = source[i]
        if ch == '{':
            brace += 1
        elif ch == '}':
            if brace == 0:
                return i
            brace -= 1
        elif ch == '(':
            paren += 1
        elif ch == ')' and paren > 0:
            paren -= 1
        elif ch == '[':
            bracket += 1
        elif ch == ']' and bracket > 0:
            bracket -= 1
        elif brace == paren == bracket == 0:
            if ch == ';':
                return i
            if ch == '\n':
                rest = source[i + 1 :]
                stripped = rest.lstrip(' \t\r\n')
                if stripped.startswith('}') or _DECL_BOUNDARY_RE.match(stripped):
                    return i
        i += 1
    return n


def body_of(source: str, opener: int) -> str:
    """The brace-matched body that starts at the opening brace after `opener`."""
    start = source.find('{', opener)
    if start < 0:
        return ''
    end = _matching_delimiter(source, start, '{', '}')
    return source[start : end + 1] if end >= 0 else ''


def _extract_body(clean: str, close_paren: int) -> str:
    paren = bracket = 0
    i = close_paren + 1
    n = len(clean)
    while i < n:
        ch = clean[i]
        if ch == '(':
            paren += 1
        elif ch == ')' and paren > 0:
            paren -= 1
        elif ch == '[':
            bracket += 1
        elif ch == ']' and bracket > 0:
            bracket -= 1
        elif paren == bracket == 0:
            if ch == '{':
                end = _matching_delimiter(clean, i, '{', '}')
                return clean[i : end + 1] if end >= 0 else ''
            if ch == '}':
                return ''
            if ch == '=':
                prev = clean[i - 1] if i > 0 else ''
                nxt = clean[i + 1] if i + 1 < n else ''
                if prev not in ('=', '!', '<', '>') and nxt not in ('=', '>'):
                    end = _expression_end(clean, i + 1)
                    return clean[i + 1 : end]
            if ch == '\n':
                stripped = clean[i + 1 :].lstrip(' \t\r\n')
                if stripped.startswith('}') or _DECL_BOUNDARY_RE.match(stripped):
                    return ''
        i += 1
    return ''


def declared_functions(source: str) -> dict[str, list[FunctionDecl]]:
    """name -> every overload declared under that name, keeping signature arity and body."""
    clean = strip_comments_and_strings(source)
    test_positions = {match.end(1) for match in _TEST_RE.finditer(clean)}
    functions: dict[str, list[FunctionDecl]] = {}
    for match in _FUN_RE.finditer(clean):
        name = match.group(1)
        open_paren = match.end() - 1
        close_paren = _matching_delimiter(clean, open_paren, '(', ')')
        if close_paren < 0:
            continue
        min_args, max_args, param_names = _parse_parameters(clean[open_paren + 1 : close_paren])
        body = _extract_body(clean, close_paren)
        decl = FunctionDecl(
            min_args=min_args,
            max_args=max_args,
            param_names=param_names,
            body=body,
            is_test=match.end(1) in test_positions,
        )
        functions.setdefault(name, []).append(decl)
    return functions


def test_names(source: str) -> list[str]:
    """Every enabled @Test method, including annotations that carry arguments."""
    clean = strip_comments_and_strings(source)
    return [match.group(1) for match in _TEST_RE.finditer(clean)]


def _call_sites(body: str) -> list[tuple[str, int, tuple[str, ...]]]:
    sites: list[tuple[str, int, tuple[str, ...]]] = []
    for match in _CALL_RE.finditer(body):
        prefix = body[: match.start()].rstrip()
        if prefix.endswith('fun') and (len(prefix) == 3 or not prefix[-4].isalnum()):
            continue
        open_paren = match.end() - 1
        close_paren = _matching_delimiter(body, open_paren, '(', ')')
        if close_paren < 0:
            continue
        raw_args = _split_top_level(body[open_paren + 1 : close_paren])
        named: list[str] = []
        for arg in raw_args:
            named_match = re.match(r'^\s*(\w+)\s*=(?!=)', arg)
            if named_match:
                named.append(named_match.group(1))
        arg_count = len(raw_args)
        after = body[close_paren + 1 :].lstrip()
        if after.startswith('{'):
            arg_count += 1
        sites.append((match.group(1), arg_count, tuple(named)))
    return sites


def reaches_widget_render(
    functions: dict[str, list[FunctionDecl]],
    name: str,
    overload_index: int | None = None,
    seen: frozenset[tuple[str, int]] | None = None,
) -> bool:
    """True when `name` renders the widget, following only overloads callable at each call site."""
    if name not in functions:
        return False
    overloads = functions[name]
    if overload_index is None:
        roots = [i for i, fn in enumerate(overloads) if fn.is_test]
        if not roots:
            roots = [i for i, fn in enumerate(overloads) if fn.min_args == 0]
        return any(reaches_widget_render(functions, name, idx, frozenset()) for idx in roots)
    seen = frozenset() if seen is None else seen
    key = (name, overload_index)
    if key in seen:
        return False
    seen = seen | {key}
    body = overloads[overload_index].body
    if 'QuestCountdownWidget.render' in body:
        return True
    for called, arg_count, named in _call_sites(body):
        if called not in functions:
            continue
        candidates = [
            idx
            for idx, fn in enumerate(functions[called])
            if fn.accepts(arg_count, named)
        ]
        if len(candidates) == 1:
            if reaches_widget_render(functions, called, candidates[0], seen):
                return True
        elif len(candidates) > 1:
            # Ambiguous calls never prove coverage on the strength of a single unverified overload.
            if all(reaches_widget_render(functions, called, idx, seen) for idx in candidates):
                return True
    return False


def main() -> None:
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
        'Countdown widget is rendered by the instrumented suite': widget_rendered,
        'Study helper asks the server, never a client SDK': 'study/chat' in vm and 'study/quiz' in vm and 'study/notes' in vm and 'firebase' not in gradle.lower() and 'generativelanguage' not in (ui + vm).lower(),
    }
    for name, ok in checks.items():
        print(f'{"PASS" if ok else "FAIL"} {name}')
    if not all(checks.values()):
        raise SystemExit(1)

    # RIFF length validation catches a truncated WebP before Gradle produces an APK.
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


if __name__ == '__main__':
    main()
