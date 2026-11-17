import type { AdventurePack } from "./core.js";
import { samplePack } from "./sample-pack.js";

export const expeditionPack: AdventurePack = {
  ...samplePack,
  version: "0.2.0",
  publisher: "Adventure Packs editorial prototype",
  estimatedMinutes: 15,
  quests: samplePack.quests.map(quest => {
    switch (quest.id) {
      case "device-diagnostics": return {
        ...quest,
        objectives: ["Distinguish a power failure from a startup failure.", "Record a baseline and test one safe change at a time."],
        lessons: [
          { title: "Observe before changing", body: "Ask what the person expected, what happened instead, and what changed recently. Record exact symptoms without collecting passwords or unrelated personal information. No lights or fans suggests a power-path problem; lights and fans with a blank display suggests a different path. Do not treat these observations as a final diagnosis." },
          { title: "Start with safe, reversible checks", body: "With permission, check the outlet, power strip, external cable and device power switch. Use a known-working outlet when safe. Never open a power supply or work on live internal components. Smoke, liquid damage, sparks or a burning smell mean stop using the device and escalate under workplace safety procedures." },
          { title: "A worked incident", body: "A desk move precedes a computer losing power. You record the symptoms, find a disconnected external power cable, reconnect it safely, and verify normal startup with the user. Document the single change and outcome. Changing several settings together would hide which action helped." },
        ],
        questions: [...quest.questions, {
          id: "safety-stop", prompt: "The user reports a burning smell from the computer. What is the safest next step?",
          choices: [{ id: "a", text: "Open the power supply while it is connected." }, { id: "b", text: "Keep restarting until it works." }, { id: "c", text: "Stop use and follow workplace safety escalation procedures." }],
          correctChoiceId: "c", explanation: "A possible electrical hazard takes priority over diagnosis. Do not open power supplies or continue powering a suspect device.",
        }],
      };
      case "network-basics": return {
        ...quest,
        objectives: ["Separate local connectivity, DNS and remote service problems.", "Use evidence without assuming one failed test proves a cause."],
        lessons: [
          { title: "Find the scope", body: "Check whether one application, one device, or several devices are affected. Confirm the expected Wi-Fi network or Ethernet connection. Ask whether other services work. A failed website alone does not prove the internet connection is down." },
          { title: "Names and addresses", body: "DNS translates host names into addresses. If an approved test reaches an IP address but name resolution fails, investigate DNS configuration or service. This is a clue, not proof: firewalls and service-specific restrictions can affect tests. A failed ping alone does not prove a host is down." },
          { title: "A worked incident", body: "One laptop cannot browse, while a colleague on the same network can. Start with that laptop's connection and configuration rather than restarting shared infrastructure. Avoid disabling security controls or resetting shared equipment without authorization. Record each observation and test." },
        ],
        questions: [...quest.questions, {
          id: "dns-clue", prompt: "An approved address-based connectivity test works, but host-name lookups fail. What should you investigate next?",
          choices: [{ id: "a", text: "DNS configuration and service." }, { id: "b", text: "Replace the monitor." }, { id: "c", text: "Assume every remote server is offline." }],
          correctChoiceId: "a", explanation: "Successful address-based communication alongside failed name lookups points toward name resolution. Confirm with further tests before changing configuration.",
        }],
      };
      case "support-scenario": return {
        ...quest,
        objectives: ["Give an honest status update and safe handoff.", "Verify resolution and document reusable evidence."],
        lessons: [
          { title: "Keep the learner in the loop", body: "A good incident update states the observed impact, work completed, next action and when another update will arrive. Distinguish an update time from a promised fix time. Explain uncertainty without blaming the user." },
          { title: "Escalate with useful evidence", body: "A handoff should include symptoms, scope, recent changes, safe tests, results and business impact. Share only information needed for the incident. Never include passwords. Get authorization before accessing files or making disruptive changes." },
          { title: "Close the loop", body: "After a change, test the original problem and ask the user to confirm their normal task works. Record the resolution and any follow-up. If the problem remains, communicate the next step rather than declaring success. Practice explaining your reasoning aloud without looking at these notes." },
        ],
        questions: [...quest.questions, {
          id: "verify-fix", prompt: "After reconnecting a cable, the status light returns. What should happen before closing the incident?",
          choices: [{ id: "a", text: "Close immediately because a light is on." }, { id: "b", text: "Verify the original task works with the user and document the outcome." }, { id: "c", text: "Ask the user to send their password for the record." }],
          correctChoiceId: "b", explanation: "A status light is only one observation. Resolution means the original task works and the outcome is recorded without collecting secrets.",
        }],
      };
      default: throw new Error(`Missing lesson content for ${quest.id}`);
    }
  }),
};
