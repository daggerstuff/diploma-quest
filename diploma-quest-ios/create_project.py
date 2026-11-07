from pathlib import Path
from uuid import uuid5, NAMESPACE_DNS
root=Path(__file__).parent
files=sorted([p for p in (root/'DiplomaQuest').rglob('*.swift')])
resources=[root/'DiplomaQuest/Resources/Info.plist']

def id(s):return uuid5(NAMESPACE_DNS,'diplomaquest.'+s).hex[:24].upper()
def q(s):return '"'+s.replace('\\','\\\\').replace('"','\\"')+'"'
proj=id('project'); main=id('main'); target=id('target'); srcphase=id('sources'); group=id('group'); prodgroup=id('products'); product=id('product'); confp=id('confp'); conft=id('conft')
obj={}
def add(k,t,lines):obj[k]='\t\t'+k+' /* '+t+' */ = {\n'+ '\n'.join('\t\t\t'+x for x in lines)+'\n\t\t};'
refs=[]; builds=[]
for f in files:
    key=str(f.relative_to(root))
    rid=id('ref'+key);bid=id('build'+key)
    add(rid,f.name,['isa = PBXFileReference;','lastKnownFileType = sourcecode.swift;','path = '+q(key)+';','sourceTree = "<group>";'])
    add(bid,f.name,['isa = PBXBuildFile;','fileRef = '+rid+';'])
    refs.append(rid);builds.append(bid)
add(product,'DiplomaQuest.app',['isa = PBXFileReference;','explicitFileType = wrapper.application;','includeInIndex = 0;','path = DiplomaQuest.app;','sourceTree = BUILT_PRODUCTS_DIR;'])
add(group,'Main Group',['isa = PBXGroup;','children = ('+','.join(refs)+','+prodgroup+');','sourceTree = "<group>";'])
add(prodgroup,'Products',['isa = PBXGroup;','children = ('+product+');','name = Products;','sourceTree = "<group>";'])
add(srcphase,'Sources',['isa = PBXSourcesBuildPhase;','buildActionMask = 2147483647;','files = ('+','.join(builds)+');','runOnlyForDeploymentPostprocessing = 0;'])
add(target,'DiplomaQuest',['isa = PBXNativeTarget;','buildConfigurationList = '+conft+';','buildPhases = ('+srcphase+');','buildRules = ();','dependencies = ();','name = DiplomaQuest;','productName = DiplomaQuest;','productReference = '+product+';','productType = "com.apple.product-type.application";'])
add(proj,'Project object',['isa = PBXProject;','attributes = { LastUpgradeCheck = 1600; TargetAttributes = { '+target+' = { CreatedOnToolsVersion = 16.0; }; }; };','buildConfigurationList = '+confp+';','compatibilityVersion = "Xcode 15.0";','developmentRegion = en;','hasScannedForEncodings = 0;','knownRegions = (en, Base);','mainGroup = '+group+';','productRefGroup = '+prodgroup+';','projectDirPath = "";','projectRoot = "";','targets = ('+target+');'])
configs=[];targetconfigs=[]
for name in ['Debug','Release']:
    pc=id('projcfg'+name);tc=id('targetcfg'+name)
    add(pc,name,['isa = XCBuildConfiguration;','buildSettings = { IPHONEOS_DEPLOYMENT_TARGET = 17.0; SDKROOT = iphoneos; SWIFT_VERSION = 5.0; };','name = '+name+';'])
    settings=['PRODUCT_BUNDLE_IDENTIFIER = "com.diplomaquest.app";','GENERATE_INFOPLIST_FILE = NO;','INFOPLIST_FILE = DiplomaQuest/Resources/Info.plist;','SWIFT_VERSION = 5.0;','TARGETED_DEVICE_FAMILY = "1,2";','IPHONEOS_DEPLOYMENT_TARGET = 17.0;','CODE_SIGN_STYLE = Automatic;','ASSETCATALOG_COMPILER_GENERATE_SWIFT_ASSET_SYMBOL_EXTENSIONS = NO;']
    if name=='Debug':settings+=['SWIFT_OPTIMIZATION_LEVEL = "-Onone";','DEBUG_INFORMATION_FORMAT = dwarf;']
    else:settings+=['SWIFT_OPTIMIZATION_LEVEL = "-O";','DEBUG_INFORMATION_FORMAT = "dwarf-with-dsym";']
    add(tc,name,['isa = XCBuildConfiguration;','buildSettings = { '+ ' '.join(settings)+' };','name = '+name+';'])
    configs.append(pc);targetconfigs.append(tc)
add(confp,'Project configs',['isa = XCConfigurationList;','buildConfigurations = ('+','.join(configs)+');','defaultConfigurationIsVisible = 0;','defaultConfigurationName = Release;'])
add(conft,'Target configs',['isa = XCConfigurationList;','buildConfigurations = ('+','.join(targetconfigs)+');','defaultConfigurationIsVisible = 0;','defaultConfigurationName = Release;'])
# order in object dictionary is irrelevant
out='// !$*UTF8*$!\n{\n archiveVersion = 1;\n classes = {};\n objectVersion = 60;\n objects = {\n'+'\n'.join(obj.values())+'\n };\n rootObject = '+proj+';\n}\n'
path=root/'DiplomaQuest.xcodeproj/project.pbxproj';path.write_text(out);print('Generated',path,'Swift sources',len(files))
