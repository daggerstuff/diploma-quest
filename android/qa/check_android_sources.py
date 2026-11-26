"""Source consistency gate. Not a replacement for Gradle compilation or device tests."""
from dataclasses import dataclass
from pathlib import Path
import re
import struct

_DECL_BOUNDARY_RE = re.compile(
    r'^(?:@[A-Za-z_]\w*(?:\([^)]*\))?\s+)*'
    r'(?:(?:private|internal|protected|public|override|open|abstract|final|'
    r'inline|noinline|crossinline|suspend|operator|infix|tailrec|external|'
    r'expect|actual|const|lateinit|companion|data|sealed|enum|inner|value|annotation)\s+)*'
    r'(?:fun|val|var|class|interface|object|typealias|init|constructor)\b'
)
_FUN_RE = re.compile(r'\bfun\s+(?:<[^>{}]*>\s*)?(\w+)\s*\(')
_CALL_RE = re.compile(r'\b(\w+)\s*(\(|\{)')
_TEST_RE = re.compile(
    r'@Test(?:\([^)]*\))?\s+(?:(?:private|internal|public|open|suspend|final|override)\s+)*fun\s+(\w+)\s*\('
)
_KOTLIN_KEYWORDS = frozenset({
    'if', 'else', 'for', 'while', 'when', 'try', 'catch', 'finally', 'do',
    'return', 'throw', 'class', 'object', 'interface', 'fun', 'val', 'var',
    'init', 'constructor', 'get', 'set',
})
_DECL_PREFIX_KEYWORDS = frozenset({'fun', 'class', 'interface', 'object', 'enum', 'annotation'})


@dataclass(frozen=True)
class ParamSpec:
    name: str
    type_name: str
    has_default: bool = False
    is_vararg: bool = False

    @property
    def is_required(self) -> bool:
        return not self.has_default and not self.is_vararg


@dataclass(frozen=True)
class CallSite:
    name: str
    positional_count: int
    named_args: tuple[str, ...] = ()
    has_trailing_lambda: bool = False


@dataclass(frozen=True)
class FunctionDecl:
    params: tuple[ParamSpec, ...]
    body: str
    is_test: bool = False

    @property
    def min_args(self) -> int:
        return sum(1 for param in self.params if param.is_required)

    @property
    def max_args(self) -> int | None:
        if any(param.is_vararg for param in self.params):
            return None
        return len(self.params)

    @property
    def param_names(self) -> tuple[str, ...]:
        return tuple(param.name for param in self.params)

    def bind(
        self, call: CallSite
    ) -> tuple[tuple[str, ...], tuple[tuple[str, str], ...], str, bool, int] | None:
        """Bind call arguments to parameters, returning signature key + omitted-default count."""
        bound: set[int] = set()
        pos_types: list[str] = []
        p_idx = 0
        for _ in range(call.positional_count):
            if p_idx >= len(self.params):
                return None
            param = self.params[p_idx]
            bound.add(p_idx)
            if param.is_vararg:
                pos_types.append(f'vararg:{param.type_name}')
            else:
                pos_types.append(param.type_name)
                p_idx += 1

        if call.has_trailing_lambda:
            if not self.params:
                return None
            last_idx = len(self.params) - 1
            last_param = self.params[last_idx]
            if last_idx in bound and not last_param.is_vararg:
                return None
            bound.add(last_idx)
            lambda_type = last_param.type_name
        else:
            lambda_type = ''

        name_to_idx = {param.name: idx for idx, param in enumerate(self.params) if param.name}
        named_pairs: list[tuple[str, str]] = []
        for arg_name in call.named_args:
            if arg_name not in name_to_idx:
                return None
            idx = name_to_idx[arg_name]
            if idx in bound:
                return None
            bound.add(idx)
            named_pairs.append((arg_name, self.params[idx].type_name))

        if any(param.is_required and idx not in bound for idx, param in enumerate(self.params)):
            return None

        omitted_defaults = sum(
            1 for idx, param in enumerate(self.params) if param.has_default and idx not in bound
        )
        has_vararg = any(param.is_vararg for param in self.params)
        return tuple(pos_types), tuple(sorted(named_pairs)), lambda_type, has_vararg, omitted_defaults

    def accepts(
        self,
        arg_count: int,
        named_args: tuple[str, ...] = (),
        positional_count: int | None = None,
        has_trailing_lambda: bool = False,
    ) -> bool:
        if positional_count is None:
            positional_count = max(0, arg_count - len(named_args) - (1 if has_trailing_lambda else 0))
        return self.bind(CallSite('', positional_count, named_args, has_trailing_lambda)) is not None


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
            out.append('"""')
            i += 3
            while i < n and source[i : i + 3] != '"""':
                out.append('\n' if source[i] == '\n' else ' ')
                i += 1
            if i < n:
                out.append('"""')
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


def _has_generic_prefix(text: str, open_angle: int) -> bool:
    if open_angle <= 0:
        return False
    prev = text[open_angle - 1]
    if prev == '>':
        return True
    if not (prev.isalnum() or prev == '_'):
        return False
    j = open_angle - 1
    while j > 0 and (text[j - 1].isalnum() or text[j - 1] == '_'):
        j -= 1
    return text[j].isalpha() or text[j] == '_'


def _matching_generic_end(text: str, open_angle: int) -> int:
    """Return closing '>' index for a Kotlin generic type argument list, or -1 for comparisons."""
    if not _has_generic_prefix(text, open_angle):
        return -1
    angle = 0
    paren = 0
    bracket = 0
    i = open_angle
    n = len(text)
    while i < n:
        ch = text[i]
        if ch == '(':
            paren += 1
        elif ch == ')':
            if paren == 0:
                return -1
            paren -= 1
        elif ch == '[':
            bracket += 1
        elif ch == ']':
            if bracket == 0:
                return -1
            bracket -= 1
        elif paren == 0 and bracket == 0:
            if ch == '<':
                if i + 1 < n and text[i + 1] == '=':
                    return -1
                angle += 1
            elif ch == '>' and (i == open_angle or text[i - 1] != '-'):
                angle -= 1
                if angle == 0:
                    k = i + 1
                    while k < n and text[k].isspace():
                        k += 1
                    if k == n or text[k] in '(),=:?.>{[];' or text[k : k + 2] == '->':
                        return i
                    return -1
            elif ch == '-' and i + 1 < n and text[i + 1] == '>':
                i += 2
                continue
            elif not (ch.isalnum() or ch in '_.,:?*@ \t\r\n'):
                return -1
        i += 1
    return -1


def _iter_top_level(text: str):
    """Yield (index, ch) for characters at delimiter depth 0, skipping balanced generic <...>."""
    paren = bracket = brace = 0
    i = 0
    n = len(text)
    while i < n:
        ch = text[i]
        if ch == '<' and paren == bracket == brace == 0:
            generic_end = _matching_generic_end(text, i)
            if generic_end >= 0:
                i = generic_end + 1
                continue
        if paren == bracket == brace == 0:
            yield i, ch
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
        i += 1


def _split_top_level(text: str) -> list[str]:
    if not text.strip():
        return []
    parts: list[str] = []
    start = 0
    for i, ch in _iter_top_level(text):
        if ch == ',':
            parts.append(text[start:i])
            start = i + 1
    parts.append(text[start:])
    return [part for part in parts if part.strip()]


def _parse_parameters(params_text: str) -> tuple[ParamSpec, ...]:
    params: list[ParamSpec] = []
    for raw in _split_top_level(params_text):
        eq_idx = next((i for i, ch in _iter_top_level(raw) if ch == '='), -1)
        has_default = eq_idx >= 0
        decl = raw[:eq_idx] if has_default else raw
        colon_idx = next((i for i, ch in _iter_top_level(decl) if ch == ':'), -1)
        head = decl[:colon_idx].strip() if colon_idx >= 0 else decl.strip()
        type_part = decl[colon_idx + 1 :] if colon_idx >= 0 else ''
        type_name = re.sub(r'\s+', ' ', type_part).strip()
        is_vararg = bool(re.search(r'\bvararg\b', head))
        ident = re.findall(r'\b(\w+)\b', head)
        name = ident[-1] if ident else ''
        params.append(ParamSpec(name=name, type_name=type_name, has_default=has_default, is_vararg=is_vararg))
    return tuple(params)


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
        params = _parse_parameters(clean[open_paren + 1 : close_paren])
        body = _extract_body(clean, close_paren)
        decl = FunctionDecl(
            params=params,
            body=body,
            is_test=match.end(1) in test_positions,
        )
        functions.setdefault(name, []).append(decl)
    return functions


def test_names(source: str) -> list[str]:
    """Every enabled @Test method, including annotations that carry arguments."""
    clean = strip_comments_and_strings(source)
    return [match.group(1) for match in _TEST_RE.finditer(clean)]


def _call_sites(body: str) -> list[CallSite]:
    sites: list[CallSite] = []
    for match in _CALL_RE.finditer(body):
        name = match.group(1)
        if name in _KOTLIN_KEYWORDS:
            continue
        prefix = body[: match.start()].rstrip()
        prev_word = re.search(r'\b(\w+)$', prefix)
        if prev_word and prev_word.group(1) in _DECL_PREFIX_KEYWORDS:
            continue
        opener = match.group(2)
        if opener == '{':
            open_brace = match.end() - 1
            if _matching_delimiter(body, open_brace, '{', '}') < 0:
                continue
            sites.append(CallSite(name=name, positional_count=0, named_args=(), has_trailing_lambda=True))
            continue
        open_paren = match.end() - 1
        close_paren = _matching_delimiter(body, open_paren, '(', ')')
        if close_paren < 0:
            continue
        raw_args = _split_top_level(body[open_paren + 1 : close_paren])
        positional_count = 0
        named: list[str] = []
        for arg in raw_args:
            named_match = re.match(r'^\s*(\w+)\s*=(?!=)', arg)
            if named_match:
                named.append(named_match.group(1))
            else:
                positional_count += 1
        after = body[close_paren + 1 :].lstrip()
        sites.append(
            CallSite(
                name=name,
                positional_count=positional_count,
                named_args=tuple(named),
                has_trailing_lambda=after.startswith('{'),
            )
        )
    return sites


def _resolve_candidates(overloads: list[FunctionDecl], call: CallSite) -> list[int]:
    applicable = [(idx, fn.bind(call)) for idx, fn in enumerate(overloads)]
    matched = [(idx, sig) for idx, sig in applicable if sig is not None]
    if len(matched) <= 1:
        return [idx for idx, _ in matched]
    # When overloads bind identical parameter types, Kotlin prefers the candidate requiring
    # the fewest omitted default arguments. Keep distinct signatures conservative.
    min_defaults_by_sig: dict[tuple[tuple[str, ...], tuple[tuple[str, str], ...], str, bool], int] = {}
    for _, sig in matched:
        key = sig[:4]
        defaults = sig[4]
        if key not in min_defaults_by_sig or defaults < min_defaults_by_sig[key]:
            min_defaults_by_sig[key] = defaults
    return [idx for idx, sig in matched if sig[4] == min_defaults_by_sig[sig[:4]]]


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
    for call in _call_sites(body):
        if call.name not in functions:
            continue
        candidates = _resolve_candidates(functions[call.name], call)
        if len(candidates) == 1:
            if reaches_widget_render(functions, call.name, candidates[0], seen):
                return True
        elif len(candidates) > 1:
            # Ambiguous calls never prove coverage on the strength of a single unverified overload.
            if all(reaches_widget_render(functions, call.name, idx, seen) for idx in candidates):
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
