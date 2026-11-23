from pathlib import Path
from sys import exit
from uuid import uuid5, NAMESPACE_DNS
root=Path(__file__).parent
files=sorted([p for p in (root/'DiplomaQuest').rglob('*.swift')])
tests=root/'DiplomaQuestTests'
testfiles=sorted([p for p in tests.rglob('*.swift')])
info=root/'DiplomaQuest/Resources/Info.plist'
catalog=root/'DiplomaQuest/Resources/Assets.xcassets'
privacy=root/'DiplomaQuest/Resources/PrivacyInfo.xcprivacy'
for required in (info,catalog,privacy,tests):
    if not required.exists():exit('missing '+str(required.relative_to(root)))

def id(s):return uuid5(NAMESPACE_DNS,'diplomaquest.'+s).hex[:24].upper()
def q(s):return '"'+s.replace('\\','\\\\').replace('"','\\"')+'"'
proj=id('project'); main=id('main'); target=id('target'); srcphase=id('sources'); resphase=id('resources'); catref=id('refAssets.xcassets'); catbuild=id('buildAssets.xcassets'); privref=id('refPrivacyInfo.xcprivacy'); privbuild=id('buildPrivacyInfo.xcprivacy'); group=id('group'); prodgroup=id('products'); product=id('product'); confp=id('confp'); conft=id('conft')
testtarget=id('testtarget'); testproduct=id('testproduct'); testsrcphase=id('testsources'); testgroup=id('testgroup'); testconft=id('testconft'); testproxy=id('testproxy'); testdep=id('testdep')
obj={}
def add(k,t,lines):obj[k]='\t\t'+k+' /* '+t+' */ = {\n'+ '\n'.join('\t\t\t'+x for x in lines)+'\n\t\t};'
refs=[]; builds=[]
for f in files:
    key=str(f.relative_to(root))
    rid=id('ref'+key);bid=id('build'+key)
    add(rid,f.name,['isa = PBXFileReference;','lastKnownFileType = sourcecode.swift;','path = '+q(key)+';','sourceTree = "<group>";'])
    add(bid,f.name,['isa = PBXBuildFile;','fileRef = '+rid+';'])
    refs.append(rid);builds.append(bid)
testrefs=[];testbuilds=[]
for f in testfiles:
    name=f.name
    rid=id('testref'+name);bid=id('testbuild'+name)
    add(rid,name,['isa = PBXFileReference;','lastKnownFileType = sourcecode.swift;','path = '+q(name)+';','sourceTree = "<group>";'])
    add(bid,name,['isa = PBXBuildFile;','fileRef = '+rid+';'])
    testrefs.append(rid);testbuilds.append(bid)
add(catref,'Assets.xcassets',['isa = PBXFileReference;','lastKnownFileType = folder.assetcatalog;','path = DiplomaQuest/Resources/Assets.xcassets;','sourceTree = "<group>";'])
add(catbuild,'Assets.xcassets',['isa = PBXBuildFile;','fileRef = '+catref+';'])
add(privref,'PrivacyInfo.xcprivacy',['isa = PBXFileReference;','lastKnownFileType = text.xml;','path = DiplomaQuest/Resources/PrivacyInfo.xcprivacy;','sourceTree = "<group>";'])
add(privbuild,'PrivacyInfo.xcprivacy',['isa = PBXBuildFile;','fileRef = '+privref+';'])
add(product,'DiplomaQuest.app',['isa = PBXFileReference;','explicitFileType = wrapper.application;','includeInIndex = 0;','path = DiplomaQuest.app;','sourceTree = BUILT_PRODUCTS_DIR;'])
add(testproduct,'DiplomaQuestTests.xctest',['isa = PBXFileReference;','explicitFileType = wrapper.cfbundle;','includeInIndex = 0;','path = DiplomaQuestTests.xctest;','sourceTree = BUILT_PRODUCTS_DIR;'])
add(testgroup,'DiplomaQuestTests',['isa = PBXGroup;','children = ('+','.join(testrefs)+');','path = DiplomaQuestTests;','sourceTree = "<group>";'])
add(group,'Main Group',['isa = PBXGroup;','children = ('+','.join(refs)+','+catref+','+privref+','+testgroup+','+prodgroup+');','sourceTree = "<group>";'])
add(prodgroup,'Products',['isa = PBXGroup;','children = ('+product+','+testproduct+');','name = Products;','sourceTree = "<group>";'])
add(srcphase,'Sources',['isa = PBXSourcesBuildPhase;','buildActionMask = 2147483647;','files = ('+','.join(builds)+');','runOnlyForDeploymentPostprocessing = 0;'])
add(resphase,'Resources',['isa = PBXResourcesBuildPhase;','buildActionMask = 2147483647;','files = ('+catbuild+','+privbuild+');','runOnlyForDeploymentPostprocessing = 0;'])
add(target,'DiplomaQuest',['isa = PBXNativeTarget;','buildConfigurationList = '+conft+';','buildPhases = ('+srcphase+','+resphase+');','buildRules = ();','dependencies = ();','name = DiplomaQuest;','productName = DiplomaQuest;','productReference = '+product+';','productType = "com.apple.product-type.application";'])
add(testsrcphase,'Sources',['isa = PBXSourcesBuildPhase;','buildActionMask = 2147483647;','files = ('+','.join(testbuilds)+');','runOnlyForDeploymentPostprocessing = 0;'])
add(testproxy,'PBXContainerItemProxy',['isa = PBXContainerItemProxy;','containerPortal = '+proj+';','proxyType = 1;','remoteGlobalIDString = '+target+';','remoteInfo = DiplomaQuest;'])
add(testdep,'PBXTargetDependency',['isa = PBXTargetDependency;','target = '+target+';','targetProxy = '+testproxy+';'])
add(testtarget,'DiplomaQuestTests',['isa = PBXNativeTarget;','buildConfigurationList = '+testconft+';','buildPhases = ('+testsrcphase+');','buildRules = ();','dependencies = ('+testdep+');','name = DiplomaQuestTests;','productName = DiplomaQuestTests;','productReference = '+testproduct+';','productType = "com.apple.product-type.bundle.unit-test";'])
add(proj,'Project object',['isa = PBXProject;','attributes = { LastUpgradeCheck = 1600; TargetAttributes = { '+target+' = { CreatedOnToolsVersion = 16.0; }; '+testtarget+' = { CreatedOnToolsVersion = 16.0; TestTargetID = '+target+'; }; }; };','buildConfigurationList = '+confp+';','compatibilityVersion = "Xcode 15.0";','developmentRegion = en;','hasScannedForEncodings = 0;','knownRegions = (en, Base);','mainGroup = '+group+';','productRefGroup = '+prodgroup+';','projectDirPath = "";','projectRoot = "";','targets = ('+target+','+testtarget+');'])
configs=[];targetconfigs=[]
for name in ['Debug','Release']:
    pc=id('projcfg'+name);tc=id('targetcfg'+name)
    add(pc,name,['isa = XCBuildConfiguration;','buildSettings = { ALWAYS_SEARCH_USER_PATHS = NO; IPHONEOS_DEPLOYMENT_TARGET = 17.0; SDKROOT = iphoneos; SWIFT_VERSION = 5.0; };','name = '+name+';'])
    settings=['PRODUCT_NAME = "$(TARGET_NAME)";','PRODUCT_BUNDLE_IDENTIFIER = "com.diplomaquest.app";','GENERATE_INFOPLIST_FILE = NO;','INFOPLIST_FILE = DiplomaQuest/Resources/Info.plist;','SWIFT_VERSION = 5.0;','TARGETED_DEVICE_FAMILY = "1,2";','IPHONEOS_DEPLOYMENT_TARGET = 17.0;','CODE_SIGN_STYLE = Automatic;','ASSETCATALOG_COMPILER_APPICON_NAME = AppIcon;','ASSETCATALOG_COMPILER_GENERATE_SWIFT_ASSET_SYMBOL_EXTENSIONS = NO;']
    if name=='Debug':settings+=['SWIFT_OPTIMIZATION_LEVEL = "-Onone";','DEBUG_INFORMATION_FORMAT = dwarf;','ENABLE_TESTABILITY = YES;','ONLY_ACTIVE_ARCH = YES;']
    else:settings+=['SWIFT_OPTIMIZATION_LEVEL = "-O";','DEBUG_INFORMATION_FORMAT = "dwarf-with-dsym";']
    add(tc,name,['isa = XCBuildConfiguration;','buildSettings = { '+ ' '.join(settings)+' };','name = '+name+';'])
    configs.append(pc);targetconfigs.append(tc)
add(confp,'Project configs',['isa = XCConfigurationList;','buildConfigurations = ('+','.join(configs)+');','defaultConfigurationIsVisible = 0;','defaultConfigurationName = Release;'])
add(conft,'Target configs',['isa = XCConfigurationList;','buildConfigurations = ('+','.join(targetconfigs)+');','defaultConfigurationIsVisible = 0;','defaultConfigurationName = Release;'])
testconfigs=[]
for name in ['Debug','Release']:
    tc=id('testcfg'+name)
    settings=['PRODUCT_NAME = "$(TARGET_NAME)";','PRODUCT_BUNDLE_IDENTIFIER = "com.diplomaquest.app.tests";','GENERATE_INFOPLIST_FILE = YES;','SWIFT_VERSION = 5.0;','TARGETED_DEVICE_FAMILY = "1,2";','IPHONEOS_DEPLOYMENT_TARGET = 17.0;','CODE_SIGN_STYLE = Automatic;','TEST_HOST = "$(BUILT_PRODUCTS_DIR)/DiplomaQuest.app/$(BUNDLE_EXECUTABLE_FOLDER_PATH)/DiplomaQuest";','BUNDLE_LOADER = "$(TEST_HOST)";']
    if name=='Debug':settings+=['SWIFT_OPTIMIZATION_LEVEL = "-Onone";','DEBUG_INFORMATION_FORMAT = dwarf;','ONLY_ACTIVE_ARCH = YES;']
    else:settings+=['SWIFT_OPTIMIZATION_LEVEL = "-O";','DEBUG_INFORMATION_FORMAT = "dwarf-with-dsym";']
    add(tc,name,['isa = XCBuildConfiguration;','buildSettings = { '+ ' '.join(settings)+' };','name = '+name+';'])
    testconfigs.append(tc)
add(testconft,'Test configs',['isa = XCConfigurationList;','buildConfigurations = ('+','.join(testconfigs)+');','defaultConfigurationIsVisible = 0;','defaultConfigurationName = Release;'])
# order in object dictionary is irrelevant
out='// !$*UTF8*$!\n{\n archiveVersion = 1;\n classes = {};\n objectVersion = 60;\n objects = {\n'+'\n'.join(obj.values())+'\n };\n rootObject = '+proj+';\n}\n'
path=root/'DiplomaQuest.xcodeproj/project.pbxproj';path.parent.mkdir(parents=True,exist_ok=True);path.write_text(out)
# The shared scheme carries the TestAction; without it xcodebuild test runs nothing.
def buildable(bid,name,test_only):
    return ('      <BuildActionEntry buildForTesting="YES" buildForRunning="'+('NO' if test_only else 'YES')+'" buildForProfiling="'+('NO' if test_only else 'YES')+'" buildForArchiving="'+('NO' if test_only else 'YES')+'" buildForAnalyzing="'+('NO' if test_only else 'YES')+'">\n'
            '        <BuildableReference BuildableIdentifier="primary" BlueprintIdentifier="'+bid+'" BuildableName="'+name+'" BlueprintName="'+name.split('.')[0]+'" ReferencedContainer="container:DiplomaQuest.xcodeproj"/>\n'
            '      </BuildActionEntry>')
reference=lambda bid,name:'<BuildableReference BuildableIdentifier="primary" BlueprintIdentifier="'+bid+'" BuildableName="'+name+'" BlueprintName="'+name.split('.')[0]+'" ReferencedContainer="container:DiplomaQuest.xcodeproj"/>'
scheme='<?xml version="1.0" encoding="UTF-8"?>\n<Scheme LastUpgradeVersion="1600" version="1.3">\n  <BuildAction parallelizeBuildables="YES" buildImplicitDependencies="YES">\n    <BuildActionEntries>\n'+buildable(target,'DiplomaQuest.app',False)+'\n'+buildable(testtarget,'DiplomaQuestTests.xctest',True)+'\n    </BuildActionEntries>\n  </BuildAction>\n  <TestAction buildConfiguration="Debug" selectedDebuggerIdentifier="Xcode.DebuggerFoundation.Debugger.LLDB" selectedLauncherIdentifier="Xcode.IDEFoundation.Launcher.LLDB" shouldUseLaunchSchemeArgsEnv="YES">\n    <Testables>\n      <TestableReference skipped="NO">\n        '+reference(testtarget,'DiplomaQuestTests.xctest')+'\n      </TestableReference>\n    </Testables>\n  </TestAction>\n  <LaunchAction buildConfiguration="Debug" selectedDebuggerIdentifier="Xcode.DebuggerFoundation.Debugger.LLDB" selectedLauncherIdentifier="Xcode.IDEFoundation.Launcher.LLDB" launchStyle="0" useCustomWorkingDirectory="NO" ignoresPersistentStateOnLaunch="NO" debugDocumentVersioning="YES" allowLocationSimulation="YES"><BuildableProductRunnable runnableDebuggingMode="0">'+reference(target,'DiplomaQuest.app')+'</BuildableProductRunnable></LaunchAction>\n  <ProfileAction buildConfiguration="Release" shouldUseLaunchSchemeArgsEnv="YES" savedToolIdentifier="" useCustomWorkingDirectory="NO" debugDocumentVersioning="YES"><BuildableProductRunnable runnableDebuggingMode="0">'+reference(target,'DiplomaQuest.app')+'</BuildableProductRunnable></ProfileAction>\n  <AnalyzeAction buildConfiguration="Debug"/>\n  <ArchiveAction buildConfiguration="Release" revealArchiveInOrganizer="YES"/>\n</Scheme>\n'
schemepath=root/'DiplomaQuest.xcodeproj/xcshareddata/xcschemes/DiplomaQuest.xcscheme';schemepath.parent.mkdir(parents=True,exist_ok=True);schemepath.write_text(scheme)
print('Generated',path,'and',schemepath,'Swift sources',len(files),'test sources',len(testfiles))
