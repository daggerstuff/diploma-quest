"""Structural checks for the generated Xcode project.

Linux has no xcodebuild, so this validates what can be validated without a Mac:
the committed project matches the generator, every object reference resolves,
both targets carry a usable product name, the resource phase ships the asset
catalog and privacy manifest, the XCTest target is hosted by the app, the
shared scheme points at real targets, and the icon/manifest bytes are valid.

Run: python3 ios/qa/check_ios_project.py
"""

import plistlib
import re
import shutil
import struct
import subprocess
import sys
import tempfile
import xml.etree.ElementTree as ET
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
PROJECT = ROOT / "DiplomaQuest.xcodeproj" / "project.pbxproj"
SCHEME = ROOT / "DiplomaQuest.xcodeproj" / "xcshareddata" / "xcschemes" / "DiplomaQuest.xcscheme"
CATALOG = ROOT / "DiplomaQuest" / "Resources" / "Assets.xcassets"
PRIVACY = ROOT / "DiplomaQuest" / "Resources" / "PrivacyInfo.xcprivacy"
INFO = ROOT / "DiplomaQuest" / "Resources" / "Info.plist"
ICON = CATALOG / "AppIcon.appiconset" / "AppIcon.png"
ENTITLEMENTS = {
    "app": ROOT / "DiplomaQuest" / "Resources" / "DiplomaQuest.entitlements",
    "widget": ROOT / "DiplomaQuestWidget" / "DiplomaQuestWidget.entitlements",
}
INFO_PLISTS = {
    "app": INFO,
    "widget": ROOT / "DiplomaQuestWidget" / "Info.plist",
}
SERVER_ORIGIN = ROOT / "DiplomaQuest" / "Services" / "ServerOrigin.swift"
APP_GROUP_ENTITLEMENT = "com.apple.security.application-groups"

failures = []


def fail(message):
    failures.append(message)


HEX_ID = re.compile(r"^[0-9A-F]{24}$")


def unquote(token):
    if token.startswith('"'):
        return token[1:-1].replace('\\"', '"').replace("\\\\", "\\")
    return token


def tokenize_openstep_plist(text):
    tokens = []
    index, size = 0, len(text)
    while index < size:
        char = text[index]
        if char.isspace():
            index += 1
        elif text.startswith("/*", index):
            end = text.find("*/", index + 2)
            index = size if end < 0 else end + 2
        elif text.startswith("//", index):
            end = text.find("\n", index + 2)
            index = size if end < 0 else end + 1
        elif char == '"':
            end = index + 1
            while end < size and text[end] != '"':
                end += 2 if text[end] == "\\" else 1
            tokens.append(text[index:end + 1])
            index = end + 1
        elif char in "{}();=,":
            tokens.append(char)
            index += 1
        else:
            end = index
            while end < size and not text[end].isspace() and text[end] not in '{}();=,"' and not text.startswith(("/*", "//"), end):
                end += 1
            tokens.append(text[index:end])
            index = end
    return tokens


def parse_openstep_plist(text):
    tokens = tokenize_openstep_plist(text)
    position = 0

    def value():
        nonlocal position
        token = tokens[position]
        position += 1
        if token == "{":
            result = {}
            while tokens[position] != "}":
                key = unquote(tokens[position])
                position += 1
                if tokens[position] != "=":
                    raise SystemExit("pbxproj: expected '=' after %r" % key)
                position += 1
                result[key] = value()
                if tokens[position] == ";":
                    position += 1
            position += 1
            return result
        if token == "(":
            result = []
            while tokens[position] != ")":
                result.append(value())
                if tokens[position] == ",":
                    position += 1
            position += 1
            return result
        return unquote(token)

    parsed = value()
    if position != len(tokens):
        raise SystemExit("pbxproj: trailing tokens at %d" % position)
    return parsed


def settings_of(objects, config_list_id):
    configs = objects[config_list_id]["buildConfigurations"]
    return {objects[c]["name"]: objects[c]["buildSettings"] for c in configs}


def resolve_group_paths(objects, main_group):
    resolved = {}

    def walk(group_id, prefix):
        group = objects[group_id]
        here = prefix
        if group.get("path"):
            here = str(Path(prefix) / group["path"]) if prefix else group["path"]
        for child_id in group.get("children", []):
            child = objects[child_id]
            if child["isa"] == "PBXGroup":
                walk(child_id, here)
            elif child.get("path") and child.get("sourceTree") not in ("BUILT_PRODUCTS_DIR", "SDKROOT", "DEVELOPER_DIR"):
                resolved[child_id] = str(Path(here) / child["path"]) if here else child["path"]

    walk(main_group, "")
    return resolved


def check_generator_is_idempotent():
    with tempfile.TemporaryDirectory() as temp:
        copy = Path(temp) / "ios"
        shutil.copytree(ROOT, copy, ignore=shutil.ignore_patterns("release", "__pycache__"))
        subprocess.run([sys.executable, "create_project.py"], cwd=copy, check=True, capture_output=True)
        regenerated = (copy / "DiplomaQuest.xcodeproj" / "project.pbxproj").read_bytes()
        regenerated_scheme = (copy / "DiplomaQuest.xcodeproj" / "xcshareddata" / "xcschemes" / "DiplomaQuest.xcscheme").read_bytes()
    if regenerated != PROJECT.read_bytes():
        fail("committed project.pbxproj differs from create_project.py output; regenerate it")
    if regenerated_scheme != SCHEME.read_bytes():
        fail("committed shared scheme differs from create_project.py output; regenerate it")


def check_icon():
    data = ICON.read_bytes()
    if data[:8] != b"\x89PNG\r\n\x1a\n":
        fail("AppIcon.png is not a PNG")
        return
    width, height, depth, color_type = struct.unpack(">IIBB", data[16:26])
    if (width, height) != (1024, 1024):
        fail("AppIcon.png is %dx%d, App Store requires 1024x1024" % (width, height))
    if depth != 8 or color_type not in (0, 2, 3, 6):
        fail("AppIcon.png has unexpected bit depth/colour type %d/%d" % (depth, color_type))
    if color_type in (4, 6):
        fail("AppIcon.png has an alpha channel; App Store icons must be opaque")
    if b"tRNS" in data:
        fail("AppIcon.png carries transparency")


REQUIRED_REASON_APIS = {
    "NSPrivacyAccessedAPICategoryUserDefaults": (r"UserDefaults", r"NSUserDefaults"),
    "NSPrivacyAccessedAPICategorySystemBootTime": (r"systemUptime", r"mach_absolute_time"),
    "NSPrivacyAccessedAPICategoryDiskSpace": (r"volumeAvailableCapacity", r"attributesOfFileSystem"),
    "NSPrivacyAccessedAPICategoryFileTimestamp": (r"attributesOfItem", r"creationDate", r"modificationDate"),
    "NSPrivacyAccessedAPICategoryActiveKeyboards": (r"UITextInputMode",),
}


def check_privacy_manifest():
    with PRIVACY.open("rb") as handle:
        manifest = plistlib.load(handle)
    if manifest.get("NSPrivacyTracking") is not False:
        fail("PrivacyInfo.xcprivacy must set NSPrivacyTracking to false")
    if manifest.get("NSPrivacyCollectedDataTypes"):
        fail("PrivacyInfo.xcprivacy declares collected data; the app collects none")
    reasons = {
        entry.get("NSPrivacyAccessedAPIType"): entry.get("NSPrivacyAccessedAPITypeReasons")
        for entry in manifest.get("NSPrivacyAccessedAPITypes", [])
    }
    if "CA92.1" not in (reasons.get("NSPrivacyAccessedAPICategoryUserDefaults") or []):
        fail("PrivacyInfo.xcprivacy must declare UserDefaults access with reason CA92.1")
    sources = "\n".join(path.read_text() for path in (ROOT / "DiplomaQuest").rglob("*.swift"))
    for category, patterns in REQUIRED_REASON_APIS.items():
        used = [pattern for pattern in patterns if re.search(pattern, sources)]
        if used and category not in reasons:
            fail("sources use %s, which needs %s in PrivacyInfo.xcprivacy" % (used[0], category))


def check_identifiers(objects, project_object, app, tests, widget, uitests):
    project_settings = settings_of(objects, project_object["buildConfigurationList"])
    app_group = None
    for configuration, values in project_settings.items():
        if not values.get("DQ_APP_BUNDLE_ID"):
            fail("project %s has no DQ_APP_BUNDLE_ID; the app, test and widget ids must derive from it" % configuration)
        if not values.get("DQ_APP_GROUP"):
            fail("project %s has no DQ_APP_GROUP; the App Group must be one project setting" % configuration)
        else:
            app_group = values["DQ_APP_GROUP"]
    targets = (
        ("app", app, "$(DQ_APP_BUNDLE_ID)"),
        ("test", tests, "$(DQ_APP_BUNDLE_ID).tests"),
        ("widget", widget, "$(DQ_APP_BUNDLE_ID).widget"),
        ("uitests", uitests, "$(DQ_APP_BUNDLE_ID).uitests"),
    )
    target_settings = {label: settings_of(objects, target["buildConfigurationList"]) for label, target, _ in targets}
    for label, _, expected in targets:
        for configuration, values in target_settings[label].items():
            actual = values.get("PRODUCT_BUNDLE_IDENTIFIER")
            if actual != expected:
                fail("%s %s PRODUCT_BUNDLE_IDENTIFIER %r is not %r" % (label, configuration, actual, expected))
    # The file a configuration selects is the one Xcode signs, so the group is validated there:
    # checking only the committed paths would accept a target whose setting points somewhere
    # else while the entitlements that do declare the group are never used.
    for label in ("app", "widget"):
        for configuration, values in target_settings[label].items():
            path = values.get("CODE_SIGN_ENTITLEMENTS")
            if not path:
                fail("%s %s has no CODE_SIGN_ENTITLEMENTS, so the App Group is never signed in" % (label, configuration))
                continue
            selected = ROOT / path
            if not selected.exists():
                fail("%s %s CODE_SIGN_ENTITLEMENTS points at missing %s" % (label, configuration, path))
                continue
            with selected.open("rb") as handle:
                declared = plistlib.load(handle)
            if "$(DQ_APP_GROUP)" not in (declared.get(APP_GROUP_ENTITLEMENT) or []):
                fail("%s %s signs %s, which must declare %s with $(DQ_APP_GROUP)"
                     % (label, configuration, path, APP_GROUP_ENTITLEMENT))
    for label, path in ENTITLEMENTS.items():
        if not path.exists():
            fail("%s entitlements %s is missing" % (label, path.relative_to(ROOT)))
    # The plist a configuration selects is the one the built bundle carries, so the group is
    # validated there as well: a generator that points the widget at another file would
    # otherwise leave the committed plist green while the bundle never expands the group.
    for label in ("app", "widget"):
        for configuration, values in target_settings[label].items():
            path = values.get("INFOPLIST_FILE")
            if not path:
                fail("%s %s has no INFOPLIST_FILE, so DQAppGroup never reaches the bundle" % (label, configuration))
                continue
            selected = ROOT / path
            if not selected.exists():
                fail("%s %s INFOPLIST_FILE points at missing %s" % (label, configuration, path))
                continue
            with selected.open("rb") as handle:
                selected_info = plistlib.load(handle)
            if selected_info.get("DQAppGroup") != "$(DQ_APP_GROUP)":
                fail("%s %s INFOPLIST_FILE %s must expand $(DQ_APP_GROUP) into DQAppGroup"
                     % (label, configuration, path))
    # A team-owned group only reaches the runtime if the build setting is expanded into the
    # bundle, because ServerOrigin reads it from Info.plist rather than from a literal.
    for label, path in INFO_PLISTS.items():
        if not path.exists():
            fail("%s Info.plist %s is missing" % (label, path.relative_to(ROOT)))
            continue
        with path.open("rb") as handle:
            info = plistlib.load(handle)
        if info.get("DQAppGroup") != "$(DQ_APP_GROUP)":
            fail("%s Info.plist must expand $(DQ_APP_GROUP) into DQAppGroup" % label)
    source = SERVER_ORIGIN.read_text() if SERVER_ORIGIN.exists() else ""
    if 'forInfoDictionaryKey: "DQAppGroup"' not in source:
        fail("ServerOrigin.swift must read the App Group from the bundle's DQAppGroup key")
    elif app_group and not re.search(r'appGroup\s*:\s*String', source):
        fail("ServerOrigin.appGroup must be resolved at runtime, not declared as a literal")


def main():
    text = PROJECT.read_text()
    project = parse_openstep_plist(text)
    objects = project["objects"]

    for key, value in objects.items():
        if not HEX_ID.match(key):
            fail("object key %r is not a 24-character hex id" % key)
        if not isinstance(value, dict) or "isa" not in value:
            fail("object %s has no isa" % key)

    for key, value in objects.items():
        for field, raw in value.items():
            refs = raw if isinstance(raw, list) else [raw]
            for ref in refs:
                if isinstance(ref, str) and HEX_ID.match(ref) and ref not in objects:
                    fail("%s.%s references missing object %s" % (key, field, ref))

    root = objects[project["rootObject"]]
    if root["isa"] != "PBXProject":
        fail("rootObject is not a PBXProject")

    paths = resolve_group_paths(objects, root["mainGroup"])
    for ref_id, relative in paths.items():
        if not (ROOT / relative).exists():
            fail("file reference %s points at missing path %s" % (ref_id, relative))

    targets = [objects[t] for t in root["targets"]]
    app = next((t for t in targets if t.get("productType") == "com.apple.product-type.application"), None)
    tests = next((t for t in targets if t.get("productType") == "com.apple.product-type.bundle.unit-test"), None)
    if app is None:
        fail("no application target")
        return finish()
    if tests is None:
        fail("no unit-test target")
        return finish()
    widget = next((t for t in targets if t.get("productType") == "com.apple.product-type.app-extension"), None)
    if widget is None:
        fail("no widget-extension target")
        return finish()
    uitests = next((t for t in targets if t.get("productType") == "com.apple.product-type.bundle.ui-testing"), None)
    if uitests is None:
        fail("no UI-test target")
        return finish()

    app_settings = settings_of(objects, app["buildConfigurationList"])
    test_settings = settings_of(objects, tests["buildConfigurationList"])
    uitest_settings = settings_of(objects, uitests["buildConfigurationList"])
    target_names = {"app": app["name"], "test": tests["name"], "uitests": uitests["name"]}
    for label, settings in (("app", app_settings), ("test", test_settings), ("uitests", uitest_settings)):
        for configuration, values in settings.items():
            if not values.get("PRODUCT_NAME"):
                fail("%s %s configuration has no PRODUCT_NAME; Xcode builds an unnamed product" % (label, configuration))
            if values.get("PRODUCT_NAME") not in ("$(TARGET_NAME)", target_names[label]):
                fail("%s %s PRODUCT_NAME %r does not resolve to the target name" % (label, configuration, values.get("PRODUCT_NAME")))

    for configuration, values in app_settings.items():
        if values.get("ASSETCATALOG_COMPILER_APPICON_NAME") != "AppIcon":
            fail("app %s does not compile the AppIcon catalog entry" % configuration)
        if values.get("INFOPLIST_FILE") != "DiplomaQuest/Resources/Info.plist":
            fail("app %s does not use the committed Info.plist" % configuration)

    resources = [objects[p] for p in app["buildPhases"] if objects[p]["isa"] == "PBXResourcesBuildPhase"]
    if not resources:
        fail("app target has no resources build phase")
    else:
        shipped = {paths.get(objects[b]["fileRef"]) for b in resources[0]["files"]}
        for required in ("DiplomaQuest/Resources/Assets.xcassets", "DiplomaQuest/Resources/PrivacyInfo.xcprivacy"):
            if required not in shipped:
                fail("%s is not in the app resources phase" % required)

    for configuration, values in test_settings.items():
        host = values.get("TEST_HOST", "")
        if "DiplomaQuest.app" not in host or not host.endswith("/" + app["name"]):
            fail("test %s TEST_HOST %r does not resolve to the app executable" % (configuration, host))
        if values.get("BUNDLE_LOADER") != "$(TEST_HOST)":
            fail("test %s BUNDLE_LOADER must be $(TEST_HOST)" % configuration)

    check_identifiers(objects, root, app, tests, widget, uitests)

    dependencies = [objects[d] for d in tests.get("dependencies", [])]
    if not dependencies or any(objects[d["target"]]["name"] != app["name"] for d in dependencies):
        fail("unit-test target does not depend on the application target")
    ui_dependencies = [objects[d] for d in uitests.get("dependencies", [])]
    if not ui_dependencies or any(objects[d["target"]]["name"] != app["name"] for d in ui_dependencies):
        fail("UI-test target does not depend on the application target")
    for configuration, values in uitest_settings.items():
        if values.get("TEST_TARGET_NAME") != app["name"]:
            fail("uitests %s TEST_TARGET_NAME %r does not name the app target" % (configuration, values.get("TEST_TARGET_NAME")))

    # The extension source is only compiled when the app builds it, and it only reaches the
    # device when the app embeds it. Without the dependency `xcodebuild build` finishes green
    # having never compiled the widget, which is how an unbuilt widget stays "verified".
    app_dependencies = [objects[d] for d in app.get("dependencies", [])]
    if not any(objects[d["target"]]["name"] == widget["name"] for d in app_dependencies):
        fail("app target does not depend on %s, so a build never compiles it" % widget["name"])
    appex = widget["name"] + ".appex"
    embedded = [
        (phase, objects[b]["fileRef"])
        for phase in (objects[p] for p in app["buildPhases"])
        if phase["isa"] == "PBXCopyFilesBuildPhase"
        for b in phase["files"]
    ]
    copies = [(phase, ref) for phase, ref in embedded if objects[ref].get("path", "").endswith(appex)]
    if not copies:
        fail("app target does not embed %s, so the widget never ships" % appex)
    else:
        # A path suffix alone would accept a stale or hand-added reference; the embedded copy has
        # to be the file the widget target itself produces.
        product = widget.get("productReference")
        if any(ref != product for _, ref in copies):
            fail("the embedded %s is not %s's productReference" % (appex, widget["name"]))
        if any(str(phase.get("dstSubfolderSpec")) != "13" for phase, _ in copies):
            fail("%s must be embedded in the PlugIns folder (dstSubfolderSpec 13)" % appex)

    scheme = SCHEME.read_text()
    for blueprint in re.findall(r'BlueprintIdentifier="([0-9A-F]{24})"', scheme):
        if blueprint not in objects:
            fail("scheme references missing blueprint %s" % blueprint)
    try:
        scheme_root = ET.fromstring(scheme)
    except ET.ParseError as error:
        fail("shared scheme is not valid XML: %s" % error)
        scheme_root = None
    testables = []
    if scheme_root is not None:
        testables = scheme_root.findall("./TestAction/Testables/TestableReference/BuildableReference")
    for test_target in (tests, uitests):
        expected = test_target["name"] + ".xctest"
        if not any(ref.get("BlueprintName") == test_target["name"] and ref.get("BuildableName") == expected for ref in testables):
            fail("shared scheme Testables does not list %s as a testable" % expected)
    if not testables:
        fail("shared scheme has no TestAction/Testables, so xcodebuild test runs nothing")

    if not INFO.exists():
        fail("DiplomaQuest/Resources/Info.plist is missing")
    check_icon()
    check_privacy_manifest()
    check_generator_is_idempotent()
    return finish()


def finish():
    if failures:
        for failure in failures:
            print("FAIL " + failure)
        print("%d problem(s) in the generated iOS project" % len(failures))
        return 1
    print("iOS project OK: references, product names, bundle identifiers, App Groups, resources, test host, widget embedding, scheme, icon, privacy manifest, regeneration")
    return 0


if __name__ == "__main__":
    sys.exit(main())
