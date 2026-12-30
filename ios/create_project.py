from pathlib import Path
from sys import exit
from uuid import uuid5, NAMESPACE_DNS
root=Path(__file__).parent
files=sorted([p for p in (root/'DiplomaQuest').rglob('*.swift')])
widgetfiles=sorted([p for p in (root/'DiplomaQuestWidget').rglob('*.swift')])
tests=root/'DiplomaQuestTests'
testfiles=sorted([p for p in tests.rglob('*.swift')])
uitests=root/'DiplomaQuestUITests'
uitestfiles=sorted([p for p in uitests.rglob('*.swift')])
info=root/'DiplomaQuest/Resources/Info.plist'
catalog=root/'DiplomaQuest/Resources/Assets.xcassets'
privacy=root/'DiplomaQuest/Resources/PrivacyInfo.xcprivacy'
fontdir=root/'DiplomaQuest/Resources/Fonts'
fonts=sorted(fontdir.glob('*.ttf')) if fontdir.exists() else []
for required in (info,catalog,privacy,tests,uitests):
    if not required.exists():exit('missing '+str(required.relative_to(root)))

def id(s):return uuid5(NAMESPACE_DNS,'diplomaquest.'+s).hex[:24].upper()
def q(s):return '"'+s.replace('\\','\\\\').replace('"','\\"')+'"'
proj=id('project'); main=id('main'); target=id('target'); srcphase=id('sources'); resphase=id('resources'); catref=id('refAssets.xcassets'); catbuild=id('buildAssets.xcassets'); privref=id('refPrivacyInfo.xcprivacy'); privbuild=id('buildPrivacyInfo.xcprivacy'); group=id('group'); prodgroup=id('products'); product=id('product'); confp=id('confp'); conft=id('conft')
testtarget=id('testtarget'); testproduct=id('testproduct'); testsrcphase=id('testsources'); testgroup=id('testgroup'); testconft=id('testconft'); testproxy=id('testproxy'); testdep=id('testdep')
uitesttarget=id('uitesttarget'); uitestproduct=id('uitestproduct'); uitestsrcphase=id('uitestsources'); uitestgroup=id('uitestgroup'); uitestconft=id('uitestconft'); uitestproxy=id('uitestproxy'); uitestdep=id('uitestdep')
widgettarget=id('widgettarget'); widgetproduct=id('widgetproduct'); widgetsrcphase=id('widgetsources'); widgetresphase=id('widgetresources'); widgetconft=id('widgetconft'); widgetproxy=id('widgetproxy'); widgetdep=id('widgetdep'); widgetembedbuild=id('widgetembedbuild'); embedphase=id('embedphase'); widgetinfo=id('refDiplomaQuestWidget/Info.plist')
obj={}
def add(k,t,lines):obj[k]='\t\t'+k+' /* '+t+' */ = {\n'+ '\n'.join('\t\t\t'+x for x in lines)+'\n\t\t};'
refs=[]; builds=[]
for f in files:
    key=str(f.relative_to(root))
    rid=id('ref'+key);bid=id('build'+key)
    add(rid,f.name,['isa = PBXFileReference;','lastKnownFileType = sourcecode.swift;','path = '+q(key)+';','sourceTree = "<group>";'])
    add(bid,f.name,['isa = PBXBuildFile;','fileRef = '+rid+';'])
    refs.append(rid);builds.append(bid)
widgetrefs=[]
for f in widgetfiles:
    key=str(f.relative_to(root))
    rid=id('ref'+key)
    add(rid,f.name,['isa = PBXFileReference;','lastKnownFileType = sourcecode.swift;','path = '+q(key)+';','sourceTree = "<group>";'])
    widgetrefs.append(rid)
testrefs=[];testbuilds=[]
for f in testfiles:
    name=f.name
    rid=id('testref'+name);bid=id('testbuild'+name)
    add(rid,name,['isa = PBXFileReference;','lastKnownFileType = sourcecode.swift;','path = '+q(name)+';','sourceTree = "<group>";'])
    add(bid,name,['isa = PBXBuildFile;','fileRef = '+rid+';'])
    testrefs.append(rid);testbuilds.append(bid)
uitestrefs=[];uitestbuilds=[]
for f in uitestfiles:
    name=f.name
    rid=id('uitestref'+name);bid=id('uitestbuild'+name)
    add(rid,name,['isa = PBXFileReference;','lastKnownFileType = sourcecode.swift;','path = '+q(name)+';','sourceTree = "<group>";'])
    add(bid,name,['isa = PBXBuildFile;','fileRef = '+rid+';'])
    uitestrefs.append(rid);uitestbuilds.append(bid)
add(catref,'Assets.xcassets',['isa = PBXFileReference;','lastKnownFileType = folder.assetcatalog;','path = DiplomaQuest/Resources/Assets.xcassets;','sourceTree = "<group>";'])
add(catbuild,'Assets.xcassets',['isa = PBXBuildFile;','fileRef = '+catref+';'])
add(privref,'PrivacyInfo.xcprivacy',['isa = PBXFileReference;','lastKnownFileType = text.xml;','path = DiplomaQuest/Resources/PrivacyInfo.xcprivacy;','sourceTree = "<group>";'])
add(privbuild,'PrivacyInfo.xcprivacy',['isa = PBXBuildFile;','fileRef = '+privref+';'])
fontrefs=[];fontbuilds=[]
for f in fonts:
    key=str(f.relative_to(root))
    rid=id('ref'+key);bid=id('build'+key)
    add(rid,f.name,['isa = PBXFileReference;','lastKnownFileType = file;','path = '+q(key)+';','sourceTree = "<group>";'])
    add(bid,f.name,['isa = PBXBuildFile;','fileRef = '+rid+';'])
    fontrefs.append(rid);fontbuilds.append(bid)
add(product,'DiplomaQuest.app',['isa = PBXFileReference;','explicitFileType = wrapper.application;','includeInIndex = 0;','path = DiplomaQuest.app;','sourceTree = BUILT_PRODUCTS_DIR;'])
add(testproduct,'DiplomaQuestTests.xctest',['isa = PBXFileReference;','explicitFileType = wrapper.cfbundle;','includeInIndex = 0;','path = DiplomaQuestTests.xctest;','sourceTree = BUILT_PRODUCTS_DIR;'])
add(uitestproduct,'DiplomaQuestUITests.xctest',['isa = PBXFileReference;','explicitFileType = wrapper.cfbundle;','includeInIndex = 0;','path = DiplomaQuestUITests.xctest;','sourceTree = BUILT_PRODUCTS_DIR;'])
add(widgetproduct,'DiplomaQuestWidget.appex',['isa = PBXFileReference;','explicitFileType = "wrapper.app-extension";','includeInIndex = 0;','path = DiplomaQuestWidget.appex;','sourceTree = BUILT_PRODUCTS_DIR;'])
add(widgetinfo,'Info.plist',['isa = PBXFileReference;','lastKnownFileType = text.plist.xml;','path = DiplomaQuestWidget/Info.plist;','sourceTree = "<group>";'])
add(testgroup,'DiplomaQuestTests',['isa = PBXGroup;','children = ('+','.join(testrefs)+');','path = DiplomaQuestTests;','sourceTree = "<group>";'])
add(uitestgroup,'DiplomaQuestUITests',['isa = PBXGroup;','children = ('+','.join(uitestrefs)+');','path = DiplomaQuestUITests;','sourceTree = "<group>";'])
add(group,'Main Group',['isa = PBXGroup;','children = ('+','.join(refs)+','+','.join(widgetrefs)+','+widgetinfo+','+catref+','+privref+','+','.join(fontrefs)+','+testgroup+','+uitestgroup+','+prodgroup+');','sourceTree = "<group>";'])
add(prodgroup,'Products',['isa = PBXGroup;','children = ('+product+','+testproduct+','+widgetproduct+','+uitestproduct+');','name = Products;','sourceTree = "<group>";'])
add(srcphase,'Sources',['isa = PBXSourcesBuildPhase;','buildActionMask = 2147483647;','files = ('+','.join(builds)+');','runOnlyForDeploymentPostprocessing = 0;'])
add(resphase,'Resources',['isa = PBXResourcesBuildPhase;','buildActionMask = 2147483647;','files = ('+','.join([catbuild,privbuild]+fontbuilds)+');','runOnlyForDeploymentPostprocessing = 0;'])
add(target,'DiplomaQuest',['isa = PBXNativeTarget;','buildConfigurationList = '+conft+';','buildPhases = ('+srcphase+','+resphase+','+embedphase+');','buildRules = ();','dependencies = ('+widgetdep+');','name = DiplomaQuest;','productName = DiplomaQuest;','productReference = '+product+';','productType = "com.apple.product-type.application";'])
add(testsrcphase,'Sources',['isa = PBXSourcesBuildPhase;','buildActionMask = 2147483647;','files = ('+','.join(testbuilds)+');','runOnlyForDeploymentPostprocessing = 0;'])
add(testproxy,'PBXContainerItemProxy',['isa = PBXContainerItemProxy;','containerPortal = '+proj+';','proxyType = 1;','remoteGlobalIDString = '+target+';','remoteInfo = DiplomaQuest;'])
add(testdep,'PBXTargetDependency',['isa = PBXTargetDependency;','target = '+target+';','targetProxy = '+testproxy+';'])
add(testtarget,'DiplomaQuestTests',['isa = PBXNativeTarget;','buildConfigurationList = '+testconft+';','buildPhases = ('+testsrcphase+');','buildRules = ();','dependencies = ('+testdep+');','name = DiplomaQuestTests;','productName = DiplomaQuestTests;','productReference = '+testproduct+';','productType = "com.apple.product-type.bundle.unit-test";'])
add(uitestsrcphase,'Sources',['isa = PBXSourcesBuildPhase;','buildActionMask = 2147483647;','files = ('+','.join(uitestbuilds)+');','runOnlyForDeploymentPostprocessing = 0;'])
add(uitestproxy,'PBXContainerItemProxy',['isa = PBXContainerItemProxy;','containerPortal = '+proj+';','proxyType = 1;','remoteGlobalIDString = '+target+';','remoteInfo = DiplomaQuest;'])
add(uitestdep,'PBXTargetDependency',['isa = PBXTargetDependency;','target = '+target+';','targetProxy = '+uitestproxy+';'])
add(uitesttarget,'DiplomaQuestUITests',['isa = PBXNativeTarget;','buildConfigurationList = '+uitestconft+';','buildPhases = ('+uitestsrcphase+');','buildRules = ();','dependencies = ('+uitestdep+');','name = DiplomaQuestUITests;','productName = DiplomaQuestUITests;','productReference = '+uitestproduct+';','productType = "com.apple.product-type.bundle.ui-testing";'])
widgetbuilds=[]
for key in [str(p.relative_to(root)) for p in (root/'DiplomaQuest/Models/Countdown.swift',root/'DiplomaQuest/Models/Models.swift',root/'DiplomaQuest/Models/ArcadeModels.swift',root/'DiplomaQuest/Services/ServerOrigin.swift',root/'DiplomaQuest/LiveActivity/CountdownActivityAttributes.swift')]+[str(p.relative_to(root)) for p in widgetfiles]:
    bid=id('widgetbuild'+key)
    add(bid,Path(key).name,['isa = PBXBuildFile;','fileRef = '+id('ref'+key)+';'])
    widgetbuilds.append(bid)
add(widgetembedbuild,'DiplomaQuestWidget.appex in Embed Foundation Extensions',['isa = PBXBuildFile;','fileRef = '+widgetproduct+';','settings = {ATTRIBUTES = (RemoveHeadersOnCopy, );};'])
add(widgetsrcphase,'Sources',['isa = PBXSourcesBuildPhase;','buildActionMask = 2147483647;','files = ('+','.join(widgetbuilds)+');','runOnlyForDeploymentPostprocessing = 0;'])
add(widgetresphase,'Resources',['isa = PBXResourcesBuildPhase;','buildActionMask = 2147483647;','files = ();','runOnlyForDeploymentPostprocessing = 0;'])
add(embedphase,'Embed Foundation Extensions',['isa = PBXCopyFilesBuildPhase;','buildActionMask = 2147483647;','dstPath = "";','dstSubfolderSpec = 13;','files = ('+widgetembedbuild+');','name = "Embed Foundation Extensions";','runOnlyForDeploymentPostprocessing = 0;'])
add(widgetproxy,'PBXContainerItemProxy',['isa = PBXContainerItemProxy;','containerPortal = '+proj+';','proxyType = 1;','remoteGlobalIDString = '+widgettarget+';','remoteInfo = DiplomaQuestWidget;'])
add(widgetdep,'PBXTargetDependency',['isa = PBXTargetDependency;','target = '+widgettarget+';','targetProxy = '+widgetproxy+';'])
add(widgettarget,'DiplomaQuestWidget',['isa = PBXNativeTarget;','buildConfigurationList = '+widgetconft+';','buildPhases = ('+widgetsrcphase+','+widgetresphase+');','buildRules = ();','dependencies = ();','name = DiplomaQuestWidget;','productName = DiplomaQuestWidget;','productReference = '+widgetproduct+';','productType = "com.apple.product-type.app-extension";'])
add(proj,'Project object',['isa = PBXProject;','attributes = { LastUpgradeCheck = 1600; TargetAttributes = { '+target+' = { CreatedOnToolsVersion = 16.0; }; '+testtarget+' = { CreatedOnToolsVersion = 16.0; TestTargetID = '+target+'; }; '+uitesttarget+' = { CreatedOnToolsVersion = 16.0; TestTargetID = '+target+'; }; '+widgettarget+' = { CreatedOnToolsVersion = 16.0; }; }; };','buildConfigurationList = '+confp+';','compatibilityVersion = "Xcode 15.0";','developmentRegion = en;','hasScannedForEncodings = 0;','knownRegions = (en, Base);','mainGroup = '+group+';','productRefGroup = '+prodgroup+';','projectDirPath = "";','projectRoot = "";','targets = ('+target+','+testtarget+','+widgettarget+','+uitesttarget+');'])
configs=[];targetconfigs=[]
for name in ['Debug','Release']:
    pc=id('projcfg'+name);tc=id('targetcfg'+name)
    add(pc,name,['isa = XCBuildConfiguration;','buildSettings = { ALWAYS_SEARCH_USER_PATHS = NO; DQ_APP_BUNDLE_ID = "com.diplomaquest.app"; DQ_APP_GROUP = "group.com.diplomaquest.app"; IPHONEOS_DEPLOYMENT_TARGET = 17.0; SDKROOT = iphoneos; SWIFT_VERSION = 5.0; };','name = '+name+';'])
    settings=['PRODUCT_NAME = "$(TARGET_NAME)";','PRODUCT_BUNDLE_IDENTIFIER = "$(DQ_APP_BUNDLE_ID)";','CODE_SIGN_ENTITLEMENTS = DiplomaQuest/Resources/DiplomaQuest.entitlements;','GENERATE_INFOPLIST_FILE = NO;','INFOPLIST_FILE = DiplomaQuest/Resources/Info.plist;','SWIFT_VERSION = 5.0;','TARGETED_DEVICE_FAMILY = "1,2";','IPHONEOS_DEPLOYMENT_TARGET = 17.0;','CODE_SIGN_STYLE = Automatic;','ASSETCATALOG_COMPILER_APPICON_NAME = AppIcon;','ASSETCATALOG_COMPILER_GENERATE_SWIFT_ASSET_SYMBOL_EXTENSIONS = NO;']
    if name=='Debug':settings+=['SWIFT_OPTIMIZATION_LEVEL = "-Onone";','DEBUG_INFORMATION_FORMAT = dwarf;','ENABLE_TESTABILITY = YES;','ONLY_ACTIVE_ARCH = YES;']
    else:settings+=['SWIFT_OPTIMIZATION_LEVEL = "-O";','DEBUG_INFORMATION_FORMAT = "dwarf-with-dsym";']
    add(tc,name,['isa = XCBuildConfiguration;','buildSettings = { '+ ' '.join(settings)+' };','name = '+name+';'])
    configs.append(pc);targetconfigs.append(tc)
add(confp,'Project configs',['isa = XCConfigurationList;','buildConfigurations = ('+','.join(configs)+');','defaultConfigurationIsVisible = 0;','defaultConfigurationName = Release;'])
add(conft,'Target configs',['isa = XCConfigurationList;','buildConfigurations = ('+','.join(targetconfigs)+');','defaultConfigurationIsVisible = 0;','defaultConfigurationName = Release;'])
testconfigs=[]
for name in ['Debug','Release']:
    tc=id('testcfg'+name)
    settings=['PRODUCT_NAME = "$(TARGET_NAME)";','PRODUCT_BUNDLE_IDENTIFIER = "$(DQ_APP_BUNDLE_ID).tests";','GENERATE_INFOPLIST_FILE = YES;','SWIFT_VERSION = 5.0;','TARGETED_DEVICE_FAMILY = "1,2";','IPHONEOS_DEPLOYMENT_TARGET = 17.0;','CODE_SIGN_STYLE = Automatic;','TEST_HOST = "$(BUILT_PRODUCTS_DIR)/DiplomaQuest.app/$(BUNDLE_EXECUTABLE_FOLDER_PATH)/DiplomaQuest";','BUNDLE_LOADER = "$(TEST_HOST)";']
    if name=='Debug':settings+=['SWIFT_OPTIMIZATION_LEVEL = "-Onone";','DEBUG_INFORMATION_FORMAT = dwarf;','ONLY_ACTIVE_ARCH = YES;']
    else:settings+=['SWIFT_OPTIMIZATION_LEVEL = "-O";','DEBUG_INFORMATION_FORMAT = "dwarf-with-dsym";']
    add(tc,name,['isa = XCBuildConfiguration;','buildSettings = { '+ ' '.join(settings)+' };','name = '+name+';'])
    testconfigs.append(tc)
add(testconft,'Test configs',['isa = XCConfigurationList;','buildConfigurations = ('+','.join(testconfigs)+');','defaultConfigurationIsVisible = 0;','defaultConfigurationName = Release;'])
uitestconfigs=[]
for name in ['Debug','Release']:
    tc=id('uitestcfg'+name)
    settings=['PRODUCT_NAME = "$(TARGET_NAME)";','PRODUCT_BUNDLE_IDENTIFIER = "$(DQ_APP_BUNDLE_ID).uitests";','GENERATE_INFOPLIST_FILE = YES;','SWIFT_VERSION = 5.0;','TARGETED_DEVICE_FAMILY = "1,2";','IPHONEOS_DEPLOYMENT_TARGET = 17.0;','CODE_SIGN_STYLE = Automatic;','TEST_TARGET_NAME = DiplomaQuest;']
    if name=='Debug':settings+=['SWIFT_OPTIMIZATION_LEVEL = "-Onone";','DEBUG_INFORMATION_FORMAT = dwarf;','ONLY_ACTIVE_ARCH = YES;']
    else:settings+=['SWIFT_OPTIMIZATION_LEVEL = "-O";','DEBUG_INFORMATION_FORMAT = "dwarf-with-dsym";']
    add(tc,name,['isa = XCBuildConfiguration;','buildSettings = { '+ ' '.join(settings)+' };','name = '+name+';'])
    uitestconfigs.append(tc)
add(uitestconft,'UI test configs',['isa = XCConfigurationList;','buildConfigurations = ('+','.join(uitestconfigs)+');','defaultConfigurationIsVisible = 0;','defaultConfigurationName = Release;'])
widgetconfigs=[]
for name in ['Debug','Release']:
    tc=id('widgetcfg'+name)
    settings=['PRODUCT_NAME = "$(TARGET_NAME)";','PRODUCT_BUNDLE_IDENTIFIER = "$(DQ_APP_BUNDLE_ID).widget";','CODE_SIGN_ENTITLEMENTS = DiplomaQuestWidget/DiplomaQuestWidget.entitlements;','GENERATE_INFOPLIST_FILE = NO;','INFOPLIST_FILE = DiplomaQuestWidget/Info.plist;','SWIFT_VERSION = 5.0;','TARGETED_DEVICE_FAMILY = "1,2";','IPHONEOS_DEPLOYMENT_TARGET = 17.0;','CODE_SIGN_STYLE = Automatic;','SKIP_INSTALL = YES;','LD_RUNPATH_SEARCH_PATHS = "$(inherited) @executable_path/Frameworks @executable_path/../../Frameworks";']
    if name=='Debug':settings+=['SWIFT_OPTIMIZATION_LEVEL = "-Onone";','DEBUG_INFORMATION_FORMAT = dwarf;','ONLY_ACTIVE_ARCH = YES;']
    else:settings+=['SWIFT_OPTIMIZATION_LEVEL = "-O";','DEBUG_INFORMATION_FORMAT = "dwarf-with-dsym";']
    add(tc,name,['isa = XCBuildConfiguration;','buildSettings = { '+ ' '.join(settings)+' };','name = '+name+';'])
    widgetconfigs.append(tc)
add(widgetconft,'Widget configs',['isa = XCConfigurationList;','buildConfigurations = ('+','.join(widgetconfigs)+');','defaultConfigurationIsVisible = 0;','defaultConfigurationName = Release;'])
# order in object dictionary is irrelevant
out='// !$*UTF8*$!\n{\n archiveVersion = 1;\n classes = {};\n objectVersion = 60;\n objects = {\n'+'\n'.join(obj.values())+'\n };\n rootObject = '+proj+';\n}\n'
path=root/'DiplomaQuest.xcodeproj/project.pbxproj';path.parent.mkdir(parents=True,exist_ok=True);path.write_text(out)
# The shared scheme carries the TestAction; without it xcodebuild test runs nothing.
def buildable(bid,name,test_only):
    return ('      <BuildActionEntry buildForTesting="YES" buildForRunning="'+('NO' if test_only else 'YES')+'" buildForProfiling="'+('NO' if test_only else 'YES')+'" buildForArchiving="'+('NO' if test_only else 'YES')+'" buildForAnalyzing="'+('NO' if test_only else 'YES')+'">\n'
            '        <BuildableReference BuildableIdentifier="primary" BlueprintIdentifier="'+bid+'" BuildableName="'+name+'" BlueprintName="'+name.split('.')[0]+'" ReferencedContainer="container:DiplomaQuest.xcodeproj"/>\n'
            '      </BuildActionEntry>')
reference=lambda bid,name:'<BuildableReference BuildableIdentifier="primary" BlueprintIdentifier="'+bid+'" BuildableName="'+name+'" BlueprintName="'+name.split('.')[0]+'" ReferencedContainer="container:DiplomaQuest.xcodeproj"/>'
scheme='<?xml version="1.0" encoding="UTF-8"?>\n<Scheme LastUpgradeVersion="1600" version="1.3">\n  <BuildAction parallelizeBuildables="YES" buildImplicitDependencies="YES">\n    <BuildActionEntries>\n'+buildable(target,'DiplomaQuest.app',False)+'\n'+buildable(widgettarget,'DiplomaQuestWidget.appex',False)+'\n'+buildable(testtarget,'DiplomaQuestTests.xctest',True)+'\n'+buildable(uitesttarget,'DiplomaQuestUITests.xctest',True)+'\n    </BuildActionEntries>\n  </BuildAction>\n  <TestAction buildConfiguration="Debug" selectedDebuggerIdentifier="Xcode.DebuggerFoundation.Debugger.LLDB" selectedLauncherIdentifier="Xcode.IDEFoundation.Launcher.LLDB" shouldUseLaunchSchemeArgsEnv="YES">\n    <Testables>\n      <TestableReference skipped="NO">\n        '+reference(testtarget,'DiplomaQuestTests.xctest')+'\n      </TestableReference>\n      <TestableReference skipped="NO">\n        '+reference(uitesttarget,'DiplomaQuestUITests.xctest')+'\n      </TestableReference>\n    </Testables>\n  </TestAction>\n  <LaunchAction buildConfiguration="Debug" selectedDebuggerIdentifier="Xcode.DebuggerFoundation.Debugger.LLDB" selectedLauncherIdentifier="Xcode.IDEFoundation.Launcher.LLDB" launchStyle="0" useCustomWorkingDirectory="NO" ignoresPersistentStateOnLaunch="NO" debugDocumentVersioning="YES" allowLocationSimulation="YES"><BuildableProductRunnable runnableDebuggingMode="0">'+reference(target,'DiplomaQuest.app')+'</BuildableProductRunnable></LaunchAction>\n  <ProfileAction buildConfiguration="Release" shouldUseLaunchSchemeArgsEnv="YES" savedToolIdentifier="" useCustomWorkingDirectory="NO" debugDocumentVersioning="YES"><BuildableProductRunnable runnableDebuggingMode="0">'+reference(target,'DiplomaQuest.app')+'</BuildableProductRunnable></ProfileAction>\n  <AnalyzeAction buildConfiguration="Debug"/>\n  <ArchiveAction buildConfiguration="Release" revealArchiveInOrganizer="YES"/>\n</Scheme>\n'
schemepath=root/'DiplomaQuest.xcodeproj/xcshareddata/xcschemes/DiplomaQuest.xcscheme';schemepath.parent.mkdir(parents=True,exist_ok=True);schemepath.write_text(scheme)
print('Generated',path,'and',schemepath,'Swift sources',len(files),'test sources',len(testfiles),'UI test sources',len(uitestfiles))
