"""Verify a real signed APK version upgrade on a disposable emulator.

The saved origin is synthetic. This never signs in or touches production records.
"""
import hashlib
import json
import os
import re
import subprocess
import sys
import time
import xml.etree.ElementTree as ET
from collections.abc import Callable, Iterator
from pathlib import Path
from typing import TypedDict, TypeVar, cast

PACKAGE = "com.diplomaquest.nativeapp"
ORIGIN = "https://upgrade-test.invalid"
SERIAL = os.environ["ANDROID_SERIAL"]
ROOT = Path(__file__).resolve().parents[2]


class SigningIdentity(TypedDict):
    certificate_sha256: str


class Baseline(TypedDict):
    apk_sha256: str
    version_code: int


PIN = cast(
    SigningIdentity, json.loads((ROOT / "deployment/android-signing-identity.json").read_text())
)["certificate_sha256"]
BASELINE = cast(Baseline, json.loads((ROOT / "deployment/upgrade-baseline.json").read_text()))

T = TypeVar("T")


def command(*args: str, timeout: float = 90) -> str:
    return subprocess.check_output(args, text=True, stderr=subprocess.STDOUT, timeout=timeout)


def adb(*args: str, timeout: float = 90) -> str:
    return command("adb", "-s", SERIAL, *args, timeout=timeout)


def require(condition: bool, message: str) -> None:
    if not condition:
        raise RuntimeError(message)


def wait_for(check: Callable[[], T | None], message: str, timeout: float = 90) -> T:
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        try:
            value = check()
            if value is not None and (isinstance(value, ET.Element) or bool(value)):
                return cast(T, value)
        except (subprocess.SubprocessError, ET.ParseError):
            pass
        time.sleep(2)
    raise RuntimeError(message)


def ui() -> Iterator[ET.Element[str]]:
    _ = adb("shell", "uiautomator", "dump", "/sdcard/dq-upgrade.xml", timeout=30)
    return ET.fromstring(adb("exec-out", "cat", "/sdcard/dq-upgrade.xml")).iter("node")


def tap_node(node: ET.Element[str]) -> None:
    bounds = list(map(int, re.findall(r"\d+", node.attrib["bounds"])))
    require(len(bounds) == 4, "Invalid control bounds")
    _ = adb("shell", "input", "tap", str((bounds[0] + bounds[2]) // 2), str((bounds[1] + bounds[3]) // 2))


def find_text(text: str) -> ET.Element[str] | None:
    return next(
        (
            node
            for node in ui()
            if node.get("enabled") != "false" and (node.get("text") == text or node.get("content-desc") == text)
        ),
        None,
    )


def tap_text(text: str) -> None:
    node = wait_for(lambda: find_text(text), "Control unavailable: " + text)
    tap_node(node)


def open_settings() -> ET.Element[str]:
    tap_text("Server")

    def origin_field() -> ET.Element[str] | None:
        # Server navigation is asynchronous. The login screen also has EditTexts;
        # identify the actual labelled origin field rather than the first field.
        return next(
            (
                node
                for node in ui()
                if node.get("class") == "android.widget.EditText"
                and any(child.get("text") == "HTTPS origin" for child in node.iter("node"))
            ),
            None,
        )

    try:
        return wait_for(origin_field, "Server touch navigation did not settle", timeout=12)
    except RuntimeError:
        # The baseline's header touch did not navigate on this emulator. The
        # Server button is the first focusable control after a fresh launch.
        # Activate it through real keyboard navigation, then require the field.
        print("UPGRADE_STAGE activating Server through keyboard focus", file=sys.stderr, flush=True)
        _ = adb("shell", "input", "keyevent", "KEYCODE_TAB", "KEYCODE_ENTER")
        return wait_for(origin_field, "Labelled HTTPS origin field unavailable")


def launch() -> None:
    _ = wait_for(
        lambda: "MainActivity" in adb("shell", "cmd", "package", "resolve-activity", "--brief", PACKAGE),
        "Activity unavailable",
    )
    output = adb("shell", "am", "start", "-W", "-n", PACKAGE + "/.MainActivity")
    require("Status: ok" in output, "Activity did not launch")
    _ = wait_for(lambda: adb("shell", "pidof", PACKAGE).strip(), "Application process did not remain alive")


def installed_version() -> int:
    match = re.search(r"versionCode=(\d+)", adb("shell", "dumpsys", "package", PACKAGE))
    if match is None:
        raise RuntimeError("Installed version unavailable")
    return int(match.group(1))


def installed_uid() -> str:
    match = re.search(r"uid:(\d+)", adb("shell", "pm", "list", "packages", "-U", PACKAGE))
    if match is None:
        raise RuntimeError("Package UID unavailable")
    return match.group(1)


def verify_apk(apk: Path, tools: Path) -> int:
    report = command(str(tools / "apksigner"), "verify", "--verbose", "--print-certs", str(apk))
    matches = cast(list[str], re.findall(r"certificate SHA-256 digest: ([0-9a-fA-F]{64})", report))
    digests = {digest.lower() for digest in matches}
    require(digests == {PIN}, "APK certificate does not match production")
    badging = command(str(tools / "aapt2"), "dump", "badging", str(apk))
    match = re.search(r"package: name='([^']+)' versionCode='(\d+)'", badging)
    if match is None or match.group(1) != PACKAGE:
        raise RuntimeError("Unexpected APK package")
    return int(match.group(2))


def main() -> None:
    require(len(sys.argv) == 3, "Expected baseline and candidate APK paths")
    baseline, candidate = Path(sys.argv[1]), Path(sys.argv[2])
    require(
        hashlib.sha256(baseline.read_bytes()).hexdigest() == BASELINE["apk_sha256"],
        "Baseline hash mismatch",
    )
    sdk = Path(os.environ["ANDROID_HOME"])
    tools = max(
        (path for path in (sdk / "build-tools").iterdir() if re.fullmatch(r"\d+\.\d+\.\d+", path.name)),
        key=lambda path: tuple(map(int, path.name.split("."))),
    )
    old_version, new_version = verify_apk(baseline, tools), verify_apk(candidate, tools)
    require(
        old_version == BASELINE["version_code"] and new_version > old_version,
        "This check requires a genuine pinned-baseline to newer-version upgrade",
    )
    _ = subprocess.run(
        ["adb", "-s", SERIAL, "uninstall", PACKAGE],
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
        timeout=90,
        check=False,
    )
    require("Success" in adb("install", str(baseline), timeout=180), "Baseline install failed")
    require(installed_version() == old_version, "Baseline version not installed")
    uid = installed_uid()
    print("UPGRADE_STAGE baseline installed; configuring synthetic origin", file=sys.stderr, flush=True)
    launch()
    origin = open_settings()
    tap_node(origin)
    _ = adb("shell", "input", "keyevent", "KEYCODE_MOVE_END")
    _ = adb("shell", "input", "keyevent", *(["KEYCODE_DEL"] * (len(origin.get("text", "")) + 8)))
    _ = adb("shell", "input", "text", ORIGIN)
    _ = wait_for(
        lambda: any(
            node.get("class") == "android.widget.EditText" and node.get("text") == ORIGIN for node in ui()
        ),
        "Synthetic origin was not entered in the server field",
    )
    keyboard = adb("shell", "dumpsys", "input_method")
    if re.search(r"(?:mInputShown|isInputShown|mIsInputViewShown)=true", keyboard):
        _ = adb("shell", "input", "keyevent", "KEYCODE_BACK")
        time.sleep(1)
    tap_text("Connect securely")
    # Allow SharedPreferences.apply to persist before terminating the process.
    time.sleep(3)
    _ = adb("shell", "am", "force-stop", PACKAGE)
    launch()
    require(ORIGIN in open_settings().get("text", ""), "Baseline origin was not persisted before upgrade")
    print("UPGRADE_STAGE baseline setting persisted; replacing with newer signed APK", file=sys.stderr, flush=True)
    _ = adb("shell", "am", "force-stop", PACKAGE)
    require("Success" in adb("install", "-r", str(candidate), timeout=180), "Cross-version install failed")
    require(installed_version() == new_version, "Installed version did not advance")
    require(installed_uid() == uid, "Upgrade changed the application UID")
    launch()
    require(ORIGIN in open_settings().get("text", ""), "Upgrade lost the saved server origin")
    print(
        json.dumps(
            {
                "baseline_version": old_version,
                "installed_version": new_version,
                "production_certificate_verified": True,
                "application_uid_preserved": True,
                "saved_origin_preserved": True,
                "launch_after_upgrade": True,
            }
        )
    )


if __name__ == "__main__":
    try:
        main()
    except Exception:
        # Only the fresh synthetic upgrade fixture is present on this emulator.
        output = Path(os.environ["RUNNER_TEMP"])
        try:
            image = subprocess.check_output(["adb", "-s", SERIAL, "exec-out", "screencap", "-p"], timeout=30)
            _ = (output / "upgrade-failure.png").write_bytes(image)
            _ = adb("shell", "uiautomator", "dump", "/sdcard/dq-upgrade.xml", timeout=30)
            _ = (output / "upgrade-failure.xml").write_text(adb("exec-out", "cat", "/sdcard/dq-upgrade.xml"))
        except (subprocess.SubprocessError, OSError):
            pass
        raise
