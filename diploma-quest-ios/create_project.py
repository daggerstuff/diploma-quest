"""Generate the app, resources, hosted XCTest target and shared scheme deterministically."""
from pathlib import Path
from uuid import NAMESPACE_DNS, uuid5

ROOT = Path(__file__).resolve().parent
APP = "DiplomaQuest"
TESTS = "DiplomaQuestTests"
sources = sorted((ROOT / APP).rglob("*.swift"))
tests = sorted((ROOT / TESTS).rglob("*.swift"))
resources = {
    "DiplomaQuest/Resources/Assets.xcassets": "folder.assetcatalog",
    "DiplomaQuest/Resources/PrivacyInfo.xcprivacy": "text.xml",
}
for required in ["DiplomaQuest/Resources/Info.plist", *resources,
                 "DiplomaQuest/Resources/Assets.xcassets/AppIcon.appiconset/Contents.json",
                 "DiplomaQuest/Resources/Assets.xcassets/AppIcon.appiconset/AppIcon.png"]:
    if not (ROOT / required).exists():
        raise SystemExit(f"missing {required}")
if not sources or not tests:
    raise SystemExit("App and test Swift sources are required")


def identifier(value):
    return uuid5(NAMESPACE_DNS, "diplomaquest." + value).hex[:24].upper()


def quote(value):
    return '"' + value.replace('\\', '\\\\').replace('"', '\\"') + '"'


objects = {}


def add(key, title, lines):
    objects[key] = (f"\t\t{key} /* {title} */ = {{\n" +
                    "\n".join("\t\t\t" + line for line in lines) + "\n\t\t};")


def file_refs(paths, kind=None):
    refs, builds = [], []
    for path in paths:
        key = path.relative_to(ROOT).as_posix()
        ref, build = identifier("ref" + key), identifier("build" + key)
        add(ref, path.name, ["isa = PBXFileReference;",
                            f"lastKnownFileType = {kind or resources.get(key, 'sourcecode.swift')};",
                            f"path = {quote(key)};", 'sourceTree = "<group>";'])
        add(build, path.name, ["isa = PBXBuildFile;", f"fileRef = {ref};"])
        refs.append(ref)
        builds.append(build)
    return refs, builds


app_refs, app_builds = file_refs(sources)
test_refs, test_builds = file_refs(tests)
resource_refs, resource_builds = file_refs([ROOT / key for key in resources])
info_refs, _ = file_refs([ROOT / "DiplomaQuest/Resources/Info.plist"], "text.plist.xml")
project, group, products = map(identifier, ["project", "group", "products"])
app_target, test_target = identifier("target"), identifier("test-target")
app_product, test_product = identifier("product"), identifier("test-product")
proxy, dependency = identifier("test-proxy"), identifier("test-dependency")
for product, name, file_type in [(app_product, APP + ".app", "wrapper.application"),
                                  (test_product, TESTS + ".xctest", "wrapper.cfbundle")]:
    add(product, name, ["isa = PBXFileReference;", f"explicitFileType = {file_type};",
                       "includeInIndex = 0;", f"path = {name};", "sourceTree = BUILT_PRODUCTS_DIR;"])
add(group, "Main Group", ["isa = PBXGroup;", "children = (" + ",".join(
    app_refs + test_refs + resource_refs + info_refs + [products]) + ");", 'sourceTree = "<group>";'])
add(products, "Products", ["isa = PBXGroup;", f"children = ({app_product},{test_product});",
                           'name = Products;', 'sourceTree = "<group>";'])
for key, phase_type, builds in [("sources", "Sources", app_builds),
                                ("resources", "Resources", resource_builds),
                                ("test-sources", "Sources", test_builds)]:
    add(identifier(key), key, [f"isa = PBX{phase_type}BuildPhase;", "buildActionMask = 2147483647;",
                               "files = (" + ",".join(builds) + ");", "runOnlyForDeploymentPostprocessing = 0;"])
add(proxy, "App proxy", ["isa = PBXContainerItemProxy;", f"containerPortal = {project};",
                         "proxyType = 1;", f"remoteGlobalIDString = {app_target};", f"remoteInfo = {APP};"])
add(dependency, "App dependency", ["isa = PBXTargetDependency;", f"target = {app_target};", f"targetProxy = {proxy};"])
for target, name, product, config, phases, dependencies, product_type in [
    (app_target, APP, app_product, "conft", ["sources", "resources"], [], "application"),
    (test_target, TESTS, test_product, "test-configs", ["test-sources"], [dependency], "bundle.unit-test"),
]:
    add(target, name, ["isa = PBXNativeTarget;", f"buildConfigurationList = {identifier(config)};",
                       "buildPhases = (" + ",".join(map(identifier, phases)) + ");", "buildRules = ();",
                       "dependencies = (" + ",".join(dependencies) + ");", f"name = {name};",
                       f"productName = {name};", f"productReference = {product};",
                       f'productType = "com.apple.product-type.{product_type}";'])
add(project, "Project object", ["isa = PBXProject;",
    "attributes = { LastUpgradeCheck = 1600; TargetAttributes = { " + app_target +
    " = { CreatedOnToolsVersion = 16.0; }; " + test_target +
    " = { CreatedOnToolsVersion = 16.0; TestTargetID = " + app_target + "; }; }; };",
    f"buildConfigurationList = {identifier('confp')};", 'compatibilityVersion = "Xcode 15.0";',
    "developmentRegion = en;", "hasScannedForEncodings = 0;", "knownRegions = (en, Base);",
    f"mainGroup = {group};", f"productRefGroup = {products};", 'projectDirPath = "";',
    'projectRoot = "";', f"targets = ({app_target},{test_target});"])

for config_list, prefix in [("confp", "projcfg"), ("conft", "targetcfg"), ("test-configs", "testcfg")]:
    configs = []
    for name in ["Debug", "Release"]:
        config = identifier(prefix + name)
        settings = ['IPHONEOS_DEPLOYMENT_TARGET = 17.0;', 'SDKROOT = iphoneos;', 'SWIFT_VERSION = 5.0;']
        if prefix != "projcfg":
            settings += [f'PRODUCT_NAME = "$(TARGET_NAME)";', 'TARGETED_DEVICE_FAMILY = "1,2";', 'CODE_SIGN_STYLE = Automatic;']
            if prefix == "targetcfg":
                settings += ['PRODUCT_BUNDLE_IDENTIFIER = "com.diplomaquest.app";', 'GENERATE_INFOPLIST_FILE = NO;',
                             'INFOPLIST_FILE = DiplomaQuest/Resources/Info.plist;', 'ASSETCATALOG_COMPILER_APPICON_NAME = AppIcon;',
                             'ASSETCATALOG_COMPILER_GENERATE_SWIFT_ASSET_SYMBOL_EXTENSIONS = NO;']
                if name == "Debug":
                    settings += ['ENABLE_TESTABILITY = YES;']
            else:
                settings += ['PRODUCT_BUNDLE_IDENTIFIER = "com.diplomaquest.app.tests";', 'GENERATE_INFOPLIST_FILE = YES;',
                             'TEST_HOST = "$(BUILT_PRODUCTS_DIR)/DiplomaQuest.app/$(BUNDLE_EXECUTABLE_FOLDER_PATH)/DiplomaQuest";',
                             'BUNDLE_LOADER = "$(TEST_HOST)";']
            settings += ['SWIFT_OPTIMIZATION_LEVEL = "-Onone";' if name == "Debug" else 'SWIFT_OPTIMIZATION_LEVEL = "-O";']
        add(config, name, ["isa = XCBuildConfiguration;", "buildSettings = { " + " ".join(settings) + " };", f"name = {name};"])
        configs.append(config)
    add(identifier(config_list), config_list, ["isa = XCConfigurationList;", "buildConfigurations = (" + ",".join(configs) + ");",
                                              "defaultConfigurationIsVisible = 0;", "defaultConfigurationName = Release;"])

project_dir = ROOT / "DiplomaQuest.xcodeproj"
project_dir.mkdir(exist_ok=True)
(project_dir / "project.pbxproj").write_text(
    '// !$*UTF8*$!\n{\n archiveVersion = 1;\n classes = {};\n objectVersion = 60;\n objects = {\n' +
    '\n'.join(objects.values()) + '\n };\n rootObject = ' + project + ';\n}\n')


def buildable(target, name, product):
    return (f'<BuildableReference BuildableIdentifier="primary" BlueprintIdentifier="{target}" '
            f'BuildableName="{product}" BlueprintName="{name}" ReferencedContainer="container:DiplomaQuest.xcodeproj"/>')


app_ref = buildable(app_target, APP, APP + ".app")
test_ref = buildable(test_target, TESTS, TESTS + ".xctest")
scheme = f'''<?xml version="1.0" encoding="UTF-8"?>
<Scheme LastUpgradeVersion="1600" version="1.3">
  <BuildAction parallelizeBuildables="YES" buildImplicitDependencies="YES">
    <BuildActionEntries>
      <BuildActionEntry buildForTesting="YES" buildForRunning="YES" buildForProfiling="YES" buildForArchiving="YES" buildForAnalyzing="YES">{app_ref}</BuildActionEntry>
      <BuildActionEntry buildForTesting="YES" buildForRunning="NO" buildForProfiling="NO" buildForArchiving="NO" buildForAnalyzing="YES">{test_ref}</BuildActionEntry>
    </BuildActionEntries>
  </BuildAction>
  <TestAction buildConfiguration="Debug" selectedDebuggerIdentifier="Xcode.DebuggerFoundation.Debugger.LLDB" selectedLauncherIdentifier="Xcode.IDEFoundation.Launcher.LLDB" shouldUseLaunchSchemeArgsEnv="YES">
    <Testables><TestableReference skipped="NO">{test_ref}</TestableReference></Testables>
  </TestAction>
  <LaunchAction buildConfiguration="Debug" selectedDebuggerIdentifier="Xcode.DebuggerFoundation.Debugger.LLDB" selectedLauncherIdentifier="Xcode.IDEFoundation.Launcher.LLDB" launchStyle="0" useCustomWorkingDirectory="NO" ignoresPersistentStateOnLaunch="NO" debugDocumentVersioning="YES" allowLocationSimulation="YES">
    <BuildableProductRunnable runnableDebuggingMode="0">{app_ref}</BuildableProductRunnable>
  </LaunchAction>
  <ProfileAction buildConfiguration="Release" shouldUseLaunchSchemeArgsEnv="YES" savedToolIdentifier="" useCustomWorkingDirectory="NO" debugDocumentVersioning="YES">
    <BuildableProductRunnable runnableDebuggingMode="0">{app_ref}</BuildableProductRunnable>
  </ProfileAction>
  <AnalyzeAction buildConfiguration="Debug"/>
  <ArchiveAction buildConfiguration="Release" revealArchiveInOrganizer="YES"/>
</Scheme>
'''
scheme_dir = project_dir / "xcshareddata/xcschemes"
scheme_dir.mkdir(parents=True, exist_ok=True)
(scheme_dir / "DiplomaQuest.xcscheme").write_text(scheme)
print(f"Generated app ({len(sources)} sources), resources and tests ({len(tests)} sources)")
