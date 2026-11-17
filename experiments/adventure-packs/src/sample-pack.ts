import type { AdventurePack } from "./core.js";
/** Original educational examples; no vendor exam affiliation or credential claim. */
export const samplePack:AdventurePack={
  schemaVersion:1,id:"it-support-foundations",version:"0.1.0",title:"IT Support Foundations: First Expedition",
  audience:"Adults exploring entry-level IT support",publisher:"Diploma Quest",license:"Original demo content, rights reserved",access:"free",
  estimatedMinutes:25,
  disclaimer:"Independent practice only. Not affiliated with or endorsed by any certification vendor. No academic credit is awarded.",
  worlds:[
    {id:"hardware-harbor",title:"Hardware Harbor",questIds:["device-diagnostics"]},
    {id:"network-nexus",title:"Network Nexus",questIds:["network-basics","support-scenario"]}
  ],
  quests:[
    {id:"device-diagnostics",title:"The Unresponsive Workstation",description:"Practice initial troubleshooting",prerequisiteQuestIds:[],masteryThresholdPct:100,
     questions:[
       {id:"power-check",prompt:"A desktop has no lights or fans. What should you check first?",choices:[{id:"a",text:"Verify its outlet, power cable, and switch."},{id:"b",text:"Reinstall the operating system."},{id:"c",text:"Replace storage."}],correctChoiceId:"a",explanation:"Check simple power-path issues before invasive fixes."},
       {id:"record-symptoms",prompt:"Before changing several settings, what is a useful first action?",choices:[{id:"a",text:"Change all settings together."},{id:"b",text:"Record symptoms and recent changes."},{id:"c",text:"Discard the user's report."}],correctChoiceId:"b",explanation:"A clear baseline makes troubleshooting reproducible."}
     ]},
    {id:"network-basics",title:"The Missing Connection",description:"Diagnose connectivity issues",prerequisiteQuestIds:["device-diagnostics"],masteryThresholdPct:100,
     questions:[{id:"reachability",prompt:"No websites load. What's a useful first distinction?",choices:[{id:"a",text:"Assume all websites are offline."},{id:"b",text:"Check local connectivity and other services."},{id:"c",text:"Erase browser history."}],correctChoiceId:"b",explanation:"Isolate local connectivity from DNS and remote service failures."}]},
    {id:"support-scenario",title:"The Helpful Technician",description:"Communicate during unresolved incidents",prerequisiteQuestIds:["network-basics"],masteryThresholdPct:100,
     questions:[{id:"update-user",prompt:"An incident cannot be fixed immediately. What should you communicate?",choices:[{id:"a",text:"Status, next action, and realistic follow-up."},{id:"b",text:"Invent a resolution time."},{id:"c",text:"Say nothing until closure."}],correctChoiceId:"a",explanation:"Transparent status updates help users plan."}]}
  ]
};
