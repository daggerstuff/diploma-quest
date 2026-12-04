import type { AdventurePack } from "./core.js";
import { samplePack } from "./sample-pack.js";

export const expeditionPack: AdventurePack = {
  ...samplePack,
  version: "0.3.0",
  publisher: "Adventure Packs editorial prototype",
  estimatedMinutes: 45,
  worlds: [
    { id: "hardware-harbor", title: "Hardware Harbor", questIds: ["device-diagnostics", "peripherals-and-ports"] },
    { id: "network-nexus", title: "Network Nexus", questIds: ["network-basics"] },
    { id: "security-shore", title: "Security Shore", questIds: ["account-access", "data-safety"] },
    { id: "service-desk-summit", title: "Service Desk Summit", questIds: ["support-scenario", "ticket-quality"] },
  ],
  quests: [
    {
      id: "device-diagnostics",
      title: "The Unresponsive Workstation",
      description: "Practice initial troubleshooting",
      prerequisiteQuestIds: [],
      masteryThresholdPct: 100,
      objectives: ["Distinguish a power failure from a startup failure.", "Record a baseline and test one safe change at a time.", "Stop and escalate when a hazard is present."],
      lessons: [
        { title: "Observe before changing", body: "Ask what the person expected, what happened instead, and what changed recently. Record exact symptoms without collecting passwords or unrelated personal information. No lights or fans suggests a power-path problem; lights and fans with a blank display suggests a different path. Do not treat these observations as a final diagnosis." },
        { title: "Start with safe, reversible checks", body: "With permission, check the outlet, power strip, external cable and device power switch. Use a known-working outlet when safe. Never open a power supply or work on live internal components. Smoke, liquid damage, sparks or a burning smell mean stop using the device and escalate under workplace safety procedures." },
        { title: "A worked incident", body: "A desk move precedes a computer losing power. You record the symptoms, find a disconnected external power cable, reconnect it safely, and verify normal startup with the user. Document the single change and outcome. Changing several settings together would hide which action helped." },
      ],
      questions: [
        { id: "power-check", prompt: "A desktop has no lights or fans. What should you check first?", choices: [{ id: "a", text: "Verify its outlet, power cable, and switch." }, { id: "b", text: "Reinstall the operating system." }, { id: "c", text: "Replace storage." }], correctChoiceId: "a", explanation: "Check simple power-path issues before invasive fixes." },
        { id: "record-symptoms", prompt: "Before changing several settings, what is a useful first action?", choices: [{ id: "a", text: "Change all settings together." }, { id: "b", text: "Record symptoms and recent changes." }, { id: "c", text: "Discard the user's report." }], correctChoiceId: "b", explanation: "A clear baseline makes troubleshooting reproducible." },
        { id: "safety-stop", prompt: "The user reports a burning smell from the computer. What is the safest next step?", choices: [{ id: "a", text: "Open the power supply while it is connected." }, { id: "b", text: "Keep restarting until it works." }, { id: "c", text: "Stop use and follow workplace safety escalation procedures." }], correctChoiceId: "c", explanation: "A possible electrical hazard takes priority over diagnosis. Do not open power supplies or continue powering a suspect device." },
      ],
    },
    {
      id: "peripherals-and-ports",
      title: "The Silent Monitor",
      description: "Trace a peripheral connection and change one thing at a time",
      prerequisiteQuestIds: ["device-diagnostics"],
      masteryThresholdPct: 100,
      objectives: ["Identify the connection a device actually uses before changing anything.", "Swap one cable or port at a time and confirm the result.", "Escalate damaged hardware instead of forcing a connector."],
      lessons: [
        { title: "Trace the cable before you touch it", body: "A peripheral can pass through a dock, an adapter or a wall plate, so follow the whole path rather than the visible end. On a monitor, confirm which input source is selected and match it to the port in use. Note what the person changed last: a new dock or a moved desk explains more than a guess about the hardware." },
        { title: "One change, then look", body: "Reseat a single connector, then test the original task before trying anything else. If you swap the cable and the port at the same time, you cannot tell which change helped. Record the result of each step so the next technician does not repeat it. Keep known-good cables and ports available for comparison." },
        { title: "When not to force it", body: "A connector that will not seat with light pressure is a warning, not a challenge. Inspect for bent pins, debris or a damaged port, and stop if you find them. Do not hot-plug equipment where the manufacturer or workplace policy says not to. Damaged hardware goes to the approved repair or replacement process." },
      ],
      questions: [
        { id: "input-source", prompt: "A monitor shows \"no signal\" while the computer is clearly on. What is a useful first check?", choices: [{ id: "a", text: "Confirm the monitor's selected input and the cable at both ends." }, { id: "b", text: "Replace the computer's storage." }, { id: "c", text: "Reinstall the operating system." }], correctChoiceId: "a", explanation: "A blank display often means the monitor is reading a different input or the cable is loose. Check the simple path before internal repairs." },
        { id: "one-port", prompt: "A USB device is not recognised. What is a safe first step?", choices: [{ id: "a", text: "Swap the cable, the port and the device all at once." }, { id: "b", text: "Reseat it in a known-good port and test, one change at a time." }, { id: "c", text: "Force the connector until it seats." }], correctChoiceId: "b", explanation: "One change at a time keeps the result attributable. Forcing a connector can damage the port." },
        { id: "damaged-port", prompt: "A connector will not seat with light pressure. What should you do?", choices: [{ id: "a", text: "Push harder until it clicks." }, { id: "b", text: "Stop, inspect for damage, and escalate through the approved process." }, { id: "c", text: "Bend the pins back with a screwdriver." }], correctChoiceId: "b", explanation: "Resistance usually means damage or a wrong connector. Stop and escalate rather than risk injury or a worse fault." },
      ],
    },
    {
      id: "network-basics",
      title: "The Missing Connection",
      description: "Diagnose connectivity issues",
      prerequisiteQuestIds: ["device-diagnostics"],
      masteryThresholdPct: 100,
      objectives: ["Separate local connectivity, DNS and remote service problems.", "Use evidence without assuming one failed test proves a cause.", "Establish scope before changing shared equipment."],
      lessons: [
        { title: "Find the scope", body: "Check whether one application, one device, or several devices are affected. Confirm the expected Wi-Fi network or Ethernet connection. Ask whether other services work. A failed website alone does not prove the internet connection is down." },
        { title: "Names and addresses", body: "DNS translates host names into addresses. If an approved test reaches an IP address but name resolution fails, investigate DNS configuration or service. This is a clue, not proof: firewalls and service-specific restrictions can affect tests. A failed ping alone does not prove a host is down." },
        { title: "A worked incident", body: "One laptop cannot browse, while a colleague on the same network can. Start with that laptop's connection and configuration rather than restarting shared infrastructure. Avoid disabling security controls or resetting shared equipment without authorization. Record each observation and test." },
      ],
      questions: [
        { id: "reachability", prompt: "No websites load. What's a useful first distinction?", choices: [{ id: "a", text: "Assume all websites are offline." }, { id: "b", text: "Check local connectivity and other services." }, { id: "c", text: "Erase browser history." }], correctChoiceId: "b", explanation: "Isolate local connectivity from DNS and remote service failures." },
        { id: "dns-clue", prompt: "An approved address-based connectivity test works, but host-name lookups fail. What should you investigate next?", choices: [{ id: "a", text: "DNS configuration and service." }, { id: "b", text: "Replace the monitor." }, { id: "c", text: "Assume every remote server is offline." }], correctChoiceId: "a", explanation: "Successful address-based communication alongside failed name lookups points toward name resolution. Confirm with further tests before changing configuration." },
        { id: "wired-scope", prompt: "A laptop works on Wi-Fi, but a desktop on Ethernet cannot reach the intranet. What is the most useful next question?", choices: [{ id: "a", text: "Whether other devices on the same wired network are also affected." }, { id: "b", text: "Which browser theme the user prefers." }, { id: "c", text: "Whether the laptop has a larger screen." }], correctChoiceId: "a", explanation: "Scope decides whether this is one device or the shared wired path. That choice changes who owns the fix." },
      ],
    },
    {
      id: "account-access",
      title: "The Locked Account",
      description: "Handle access requests without collecting secrets",
      prerequisiteQuestIds: ["device-diagnostics"],
      masteryThresholdPct: 100,
      objectives: ["Verify identity through approved channels before an account change.", "Explain MFA and least privilege without asking for a password.", "Tell a lockout apart from a possible compromise and escalate correctly."],
      lessons: [
        { title: "Verify, then act", body: "Account changes start with identity verification through the approved process, not with a friendly voice on the phone. Never ask a person to say their password, and never type one you were given. Use the reset flow your workplace provides so the event is logged and the user chooses the new secret." },
        { title: "MFA and least privilege", body: "Multi-factor authentication adds a second proof, such as an approved app prompt, so a stolen password is not enough on its own. Least privilege means granting only the access the task needs for as long as it needs it. Shared accounts hide who did what, so use named accounts and approved delegation instead." },
        { title: "Lockout or compromise?", body: "Repeated failed sign-ins can be a forgotten password, a stale saved password, or someone guessing. Prompts the user did not initiate are different: treat them as a possible compromise and follow the security procedure rather than simply resetting the password. Record what you observed without copying secrets into the ticket." },
      ],
      questions: [
        { id: "verify-identity", prompt: "A caller asks you to reset a colleague's password. What comes first?", choices: [{ id: "a", text: "Reset it immediately to be helpful." }, { id: "b", text: "Verify the caller's identity through the approved process." }, { id: "c", text: "Ask the caller for the colleague's old password." }], correctChoiceId: "b", explanation: "Helpfulness is not authorization. Verification protects the account owner and the organization." },
        { id: "never-ask", prompt: "Why should support staff never ask a user to read out their password?", choices: [{ id: "a", text: "Because passwords are usually too long to say." }, { id: "b", text: "Because staff never need it; use the approved reset flow instead." }, { id: "c", text: "Because it slows the call down." }], correctChoiceId: "b", explanation: "Knowing a password breaks accountability and turns every support call into a secret-sharing event. The reset flow exists so nobody needs it." },
        { id: "possible-compromise", prompt: "A user reports sign-in approval prompts they did not start. What is the right response?", choices: [{ id: "a", text: "Ignore it; prompts sometimes repeat." }, { id: "b", text: "Ask them to approve one so you can see what happens." }, { id: "c", text: "Treat it as a possible compromise and follow the security escalation procedure." }], correctChoiceId: "c", explanation: "Unexpected authentication prompts can mean someone has the password. Escalate and follow the procedure instead of experimenting on the account." },
      ],
    },
    {
      id: "data-safety",
      title: "The Convincing Email",
      description: "Recognise phishing and handle data with care",
      prerequisiteQuestIds: ["account-access"],
      masteryThresholdPct: 100,
      objectives: ["Recognise common phishing indicators and report without using the link.", "Collect only the data the task needs and store it in the approved place.", "Explain why a backup is only credible once a restore has been tested."],
      lessons: [
        { title: "Phishing: slow down", body: "Urgency, an unexpected attachment, a mismatched sender address and a link that does not match the organization are common warning signs. Do not use the link or open the attachment to find out. Report the message through the approved channel and let the security process decide, and do not forward it to colleagues as a warning." },
        { title: "Collect the minimum", body: "A ticket rarely needs a full document when one line answers the question. Keep personal data out of personal email, chat and removable media, and use the approved storage for the task. When in doubt, ask what the task actually requires before copying anything. Redact what is not needed." },
        { title: "A backup you have not restored is a hope", body: "A scheduled backup job proves only that something ran. A backup is credible when a restore has been tested and the recovered data was checked. Know where the copy lives, who can restore it, and how long it takes. Never delete the only copy as part of a cleanup." },
      ],
      questions: [
        { id: "phishing-report", prompt: "An email urges immediate action and asks you to sign in through a link. What is the best first step?", choices: [{ id: "a", text: "Click the link to see whether it looks real." }, { id: "b", text: "Report it through the approved channel without using the link." }, { id: "c", text: "Forward it to every colleague as a warning." }], correctChoiceId: "b", explanation: "Reporting preserves evidence and lets the security process act. Using the link or forwarding the message spreads the risk." },
        { id: "minimum-data", prompt: "A user sends a screenshot with personal data for a ticket. What should you do?", choices: [{ id: "a", text: "Keep only what the task needs and store it in the approved system." }, { id: "b", text: "Save it to your personal phone for reference." }, { id: "c", text: "Post it in the team chat so everyone can help." }], correctChoiceId: "a", explanation: "Minimum necessary data in the approved system limits exposure and keeps the record auditable." },
        { id: "backup-proof", prompt: "What makes a backup credible?", choices: [{ id: "a", text: "A job that runs on a schedule." }, { id: "b", text: "A recent restore that was tested and checked." }, { id: "c", text: "A file name that includes today's date." }], correctChoiceId: "b", explanation: "Only a tested restore shows the data can actually come back. A schedule and a file name are claims, not proof." },
      ],
    },
    {
      id: "support-scenario",
      title: "The Helpful Technician",
      description: "Communicate during unresolved incidents",
      prerequisiteQuestIds: ["network-basics"],
      masteryThresholdPct: 100,
      objectives: ["Give an honest status update and safe handoff.", "Verify resolution and document reusable evidence.", "Hand off with the evidence a specialist needs."],
      lessons: [
        { title: "Keep the learner in the loop", body: "A good incident update states the observed impact, work completed, next action and when another update will arrive. Distinguish an update time from a promised fix time. Explain uncertainty without blaming the user." },
        { title: "Escalate with useful evidence", body: "A handoff should include symptoms, scope, recent changes, safe tests, results and business impact. Share only information needed for the incident. Never include passwords. Get authorization before accessing files or making disruptive changes." },
        { title: "Close the loop", body: "After a change, test the original problem and ask the user to confirm their normal task works. Record the resolution and any follow-up. If the problem remains, communicate the next step rather than declaring success. Practice explaining your reasoning aloud without looking at these notes." },
      ],
      questions: [
        { id: "update-user", prompt: "An incident cannot be fixed immediately. What should you communicate?", choices: [{ id: "a", text: "Status, next action, and realistic follow-up." }, { id: "b", text: "Invent a resolution time." }, { id: "c", text: "Say nothing until closure." }], correctChoiceId: "a", explanation: "Transparent status updates help users plan." },
        { id: "verify-fix", prompt: "After reconnecting a cable, the status light returns. What should happen before closing the incident?", choices: [{ id: "a", text: "Close immediately because a light is on." }, { id: "b", text: "Verify the original task works with the user and document the outcome." }, { id: "c", text: "Ask the user to send their password for the record." }], correctChoiceId: "b", explanation: "A status light is only one observation. Resolution means the original task works and the outcome is recorded without collecting secrets." },
        { id: "handoff", prompt: "You must hand the incident to a specialist. What belongs in the handoff?", choices: [{ id: "a", text: "Symptoms, scope, changes, tests and results, impact, and no secrets." }, { id: "b", text: "Only the phrase \"it is broken\"." }, { id: "c", text: "The user's password so the specialist can sign in." }], correctChoiceId: "a", explanation: "A specialist needs reproducible evidence and impact, not credentials. Secrets never travel in a handoff." },
      ],
    },
    {
      id: "ticket-quality",
      title: "The Note That Saved a Shift",
      description: "Write notes another technician can reproduce",
      prerequisiteQuestIds: ["support-scenario"],
      masteryThresholdPct: 100,
      objectives: ["Write a note another technician can follow.", "Separate an observation from a hypothesis.", "Close only after the original task is confirmed."],
      lessons: [
        { title: "Notes someone else can follow", body: "A useful note carries a time, the symptom, the scope, what changed and the result. Write it as you go, not from memory at the end of the shift. Use the same words the user used for the symptom, then add your own observation. Another technician should be able to repeat your steps." },
        { title: "Observation versus guess", body: "\"No link light at the wall port\" is an observation. \"The network card is dead\" is a hypothesis. Both can be useful, but only the observation can be checked. Keep guesses labelled so the next person does not inherit them as facts." },
        { title: "Close with evidence", body: "An incident is ready to close when the original task works for the user and the outcome is recorded. If you changed something, note what and why. Leave a follow-up when the fix is temporary. A closed ticket with no evidence is a story, not a record." },
      ],
      questions: [
        { id: "useful-note", prompt: "Which note is most useful to the next technician?", choices: [{ id: "a", text: "10:05 — reseated the Ethernet cable at the wall; link light on; the user loaded the intranet." }, { id: "b", text: "Fixed it." }, { id: "c", text: "Network was weird, probably the card." }], correctChoiceId: "a", explanation: "Time, action, observation and verification let another person reproduce and trust the result." },
        { id: "observation", prompt: "Which statement is an observation rather than a hypothesis?", choices: [{ id: "a", text: "The monitor shows no signal on input HDMI-2." }, { id: "b", text: "The graphics card is failing." }, { id: "c", text: "The user probably spilled coffee on it." }], correctChoiceId: "a", explanation: "An observation can be checked directly. The others are guesses that may or may not be true." },
        { id: "close-evidence", prompt: "When is an incident ready to close?", choices: [{ id: "a", text: "As soon as you have changed something." }, { id: "b", text: "After the user confirms the original task works and the outcome is recorded." }, { id: "c", text: "When the shift ends." }], correctChoiceId: "b", explanation: "Closure needs the original task verified with the user and the evidence recorded, not just an action taken." },
      ],
    },
  ],
};
