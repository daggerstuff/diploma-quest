"""Gate a candidate APK against the server's registration contract.

The server is the authority on what POST /api/register accepts. This checker
derives the JSON body fields that the register handler requires, straight out
of server/server.mjs, and fails when a candidate APK's DEX strings do not
contain one of them: an APK whose code never sends a required field can never
complete registration against this server, so publishing it would strand
fresh installs. The required-field list is derived, not hardcoded, so a new
server-side registration requirement turns the publish gate red on the next
release that ships an APK built before it.

Only the handler's validation preamble counts as "required": the reads before
the transaction body, where the handler throws on a missing or invalid value.
Reads inside the transaction body are optional (they fall back to defaults),
so an APK that omits one still registers.

CLI:
    python3 deployment/apk_contract.py --apk candidate.apk --server server/server.mjs

Prints "contract ok: <comma separated fields>" and exits 0 when the APK
contains every required field as a DEX string; prints "missing registration
field: <name>" per missing field and exits 1 otherwise. Exits 2 on usage or
input errors.
"""

import argparse
import re
import sys
import zipfile

_REGISTER_MARKER = re.compile(
    r"req\.method\s*===\s*['\"]POST['\"]\s*&&\s*pathname\s*===\s*['\"]\/api\/register['\"]"
)
_TRANSACTION_START = re.compile(r"\btx\(\s*\(\)\s*=>")
_BODY_DOT = re.compile(r"(?<![\w$])b\.([A-Za-z_$][\w$]*)")
_BODY_BRACKET = re.compile(r"(?<![\w$])b\[\s*<S(\d+)>\s*\]")
_IDENTIFIER = re.compile(r"[A-Za-z_$][\w$]*")
_ASCII_RUN = re.compile(rb"[ -~]{4,}")
_DEX_ENTRY = re.compile(r"classes(\d+)?\.dex")


def _skip_string(source: str, at: int) -> int:
    """`at` points at a quote character; return the index just past its closing quote."""
    quote = source[at]
    n = len(source)
    at += 1
    while at < n:
        char = source[at]
        if char == "\\":
            at += 2
            continue
        if char == quote or (char == "\n" and quote != "`"):
            return at + 1
        at += 1
    return n


def _register_branch(server_source: str) -> tuple[str, list[str]]:
    """Return the POST /api/register branch with non-code masked.

    A single pass over the branch source: string literals become <S<n>> tokens
    (their contents kept at index n of the returned list, so a b["field"]
    access - whose name is itself a string literal - resolves through the
    lookup instead of disappearing), and // and /* */ comments become spaces.
    Comments are consumed in the same pass as strings, so a quote inside a
    comment cannot open a string and a // inside a string cannot open a
    comment. Brace balancing therefore sees code only.
    """
    marker = _REGISTER_MARKER.search(server_source)
    if not marker:
        raise ValueError("POST /api/register branch not found in server source")
    n = len(server_source)
    at = marker.end()
    # Advance to the branch's opening brace, past strings and comments only.
    while at < n:
        char = server_source[at]
        if char in "'\"`":
            at = _skip_string(server_source, at)
        elif char == "/" and server_source.startswith("//", at):
            at += 2
            while at < n and server_source[at] != "\n":
                at += 1
        elif char == "/" and server_source.startswith("/*", at):
            end = server_source.find("*/", at + 2)
            at = n if end == -1 else end + 2
        elif char == "{":
            break
        elif char == ";":
            raise ValueError("POST /api/register branch has no body")
        else:
            at += 1
    else:
        raise ValueError("POST /api/register branch has no body")
    masked: list[str] = []
    strings: list[str] = []
    depth = 0
    while at < n:
        char = server_source[at]
        if char in "'\"`":
            end = _skip_string(server_source, at)
            strings.append(server_source[at + 1 : max(at + 1, min(end, n) - 1)])
            masked.append("<S%d>" % (len(strings) - 1))
            at = end
            continue
        if char == "/" and server_source.startswith("//", at):
            masked.append(" ")
            at += 2
            while at < n and server_source[at] != "\n":
                at += 1
            continue
        if char == "/" and server_source.startswith("/*", at):
            end = server_source.find("*/", at + 2)
            masked.append(" ")
            at = n if end == -1 else end + 2
            continue
        if char == "{":
            depth += 1
        elif char == "}":
            depth -= 1
            if depth == 0:
                break
        masked.append(char)
        at += 1
    else:
        raise ValueError("POST /api/register branch is not brace-balanced")
    return "".join(masked), strings


def _validation_preamble(masked: str) -> str:
    """The branch up to the transaction body, where every read can throw."""
    tx = _TRANSACTION_START.search(masked)
    return masked[: tx.start()] if tx else masked


def required_registration_fields(server_source: str) -> list[str]:
    """Derive the JSON body fields the POST /api/register handler requires.

    Collects every `b.<field>` and `b["<field>"]` reference in the register
    branch of server/server.mjs that sits in the validation preamble - the
    statements before the `tx(...)` body, where the handler throws on a
    missing or invalid value - in first-reference order. Reads inside the
    transaction body are optional and do not make a field required.
    """
    masked, strings = _register_branch(server_source)
    preamble = _validation_preamble(masked)
    fields: list[str] = []
    for match in sorted(
        [*_BODY_DOT.finditer(preamble), *_BODY_BRACKET.finditer(preamble)], key=lambda m: m.start()
    ):
        if match.re is _BODY_BRACKET:
            name = strings[int(match.group(1))]
            if not _IDENTIFIER.fullmatch(name):
                continue
        else:
            name = match.group(1)
        if name not in fields:
            fields.append(name)
    return fields


_MAX_DEX_BYTES = 64 * 1024 * 1024
_MAX_DEX_TOTAL_BYTES = 128 * 1024 * 1024


def apk_strings(apk_path: str) -> set[str]:
    """The exact ASCII strings of length >= 4 in the APK's classes*.dex entries.

    The DEX string table stores each string as a contiguous byte run, so the
    maximal printable-ASCII runs of the DEX bytes are the identifiers the
    code uses. No external tooling: the APK is a plain zip.
    """
    strings: set[str] = set()
    with zipfile.ZipFile(apk_path) as apk:
        dex_entries = [info for info in apk.infolist() if _DEX_ENTRY.fullmatch(info.filename)]
        if not dex_entries:
            raise ValueError("no classes*.dex entries in APK")
        # A dex entry can decompress far beyond the APK's own size limit, and the
        # staged candidate is writable by the build account, so bound every entry
        # and the aggregate before reading any of them.
        total = 0
        for info in dex_entries:
            if info.file_size > _MAX_DEX_BYTES:
                raise ValueError(f"dex entry too large: {info.filename}")
            total += info.file_size
        if total > _MAX_DEX_TOTAL_BYTES:
            raise ValueError("dex entries exceed the aggregate size limit")
        for info in dex_entries:
            strings.update(run.decode("ascii") for run in _ASCII_RUN.findall(apk.read(info)))
    return strings


def missing_fields(apk_path: str, required: list[str]) -> list[str]:
    """Required fields absent from the APK's DEX strings.

    Exact set membership: "name" is missing when the APK's strings contain
    only "username", because the client must send the field on its own.
    """
    present = apk_strings(apk_path)
    return [field for field in required if field not in present]


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        description="Check that a candidate APK satisfies the server registration contract."
    )
    parser.add_argument("--apk", required=True, help="path to the candidate APK")
    parser.add_argument("--server", required=True, help="path to server/server.mjs")
    args = parser.parse_args(argv)
    try:
        with open(args.server, encoding="utf-8") as handle:
            required = required_registration_fields(handle.read())
    except (OSError, ValueError) as failure:
        print("contract check error: " + str(failure), file=sys.stderr)
        return 2
    if not required:
        print("contract check error: no registration fields derived from server source", file=sys.stderr)
        return 2
    try:
        missing = missing_fields(args.apk, required)
    except (OSError, ValueError, zipfile.BadZipFile) as failure:
        print("contract check error: " + str(failure), file=sys.stderr)
        return 2
    if missing:
        for field in missing:
            print("missing registration field: " + field)
        return 1
    print("contract ok: " + ", ".join(required))
    return 0


if __name__ == "__main__":
    sys.exit(main())
