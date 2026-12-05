import type { AdventurePack } from "./core.js";

// Deliberately not a slice of the expedition: duplicated content would let the
// two published packs drift apart, and each edit would have to be made twice.
export const demoPack: AdventurePack = {
  schemaVersion: 1,
  id: "it-support-demo",
  version: "1.0.0",
  title: "IT Support: The First Shift",
  audience: "Adults exploring entry-level IT support",
  publisher: "Adventure Packs editorial prototype",
  license: "Original demo content, rights reserved",
  access: "free",
  estimatedMinutes: 10,
  disclaimer: "Independent practice only. Not affiliated with or endorsed by any certification vendor. No academic credit is awarded.",
  worlds: [{ id: "first-shift", title: "The First Shift", questIds: ["take-the-report", "close-the-loop"] }],
  quests: [
    {
      id: "take-the-report",
      title: "Take the report",
      description: "Turn a vague complaint into something you can check",
      prerequisiteQuestIds: [],
      masteryThresholdPct: 100,
      objectives: ["Ask what was expected and what happened instead.", "Record a baseline before changing anything.", "Stop when a hazard is present."],
      lessons: [
        { title: "Ask before you touch", body: "A report like \"it is broken\" hides the only useful facts: what the person expected, what happened instead, and when it started. Ask those three questions and write the answers in their own words. You are not diagnosing yet; you are building something you can check later." },
        { title: "One change at a time", body: "After you change something, test the original task again before changing anything else. Two changes at once hide which one helped, and a fix you cannot explain is a coincidence. If a device is hot, smoking, wet or sparking, stop and escalate: a possible hazard outranks any diagnosis." },
      ],
      questions: [
        { id: "first-questions", prompt: "A user says \"the computer is broken\". What do you ask first?", choices: [{ id: "a", text: "What they expected, what happened instead, and when it started." }, { id: "b", text: "Which browser they prefer to use." }, { id: "c", text: "Their password, so you can look yourself." }], correctChoiceId: "a", explanation: "The three questions turn a complaint into an observation you can test. A password is never needed, and a preference is not a symptom." },
        { id: "baseline", prompt: "Why write the symptoms down before changing a setting?", choices: [{ id: "a", text: "So you can tell whether your change helped, and the next person can reproduce it." }, { id: "b", text: "To fill in the ticket fields." }, { id: "c", text: "So there is someone to blame if it stays broken." }], correctChoiceId: "a", explanation: "A baseline is what makes a change testable. Without it, a working device and a lucky restart look the same." },
        { id: "hazard", prompt: "The device smells of burning. What do you do?", choices: [{ id: "a", text: "Stop using it and follow the safety escalation procedure." }, { id: "b", text: "Open the case to see what is burning." }, { id: "c", text: "Keep restarting it until the smell goes away." }], correctChoiceId: "a", explanation: "A burning smell is a possible electrical hazard. Safety first, diagnosis second; never open a power supply or keep powering a suspect device." },
      ],
    },
    {
      id: "close-the-loop",
      title: "Close the loop",
      description: "Finish an incident so it stays finished",
      prerequisiteQuestIds: ["take-the-report"],
      masteryThresholdPct: 100,
      objectives: ["Verify the original task with the user.", "Write a note another technician can follow.", "Close only on confirmed resolution."],
      lessons: [
        { title: "Verify, do not assume", body: "A status light, a green tick or a successful test is an observation, not the user's task. Ask the person to try the thing they were trying to do. If it still fails, the incident stays open, and you now have a better description of the failure than you started with." },
        { title: "A note you would want to inherit", body: "Write the time, the symptom, what you changed, what you observed and what the user confirmed. Keep guesses labelled as guesses. The next person should be able to repeat your steps without asking you, and a closed ticket with no evidence is a story rather than a record." },
      ],
      questions: [
        { id: "verify", prompt: "You reseated a cable and the link light came on. What comes next?", choices: [{ id: "a", text: "Ask the user to try the original task and record the result." }, { id: "b", text: "Close the incident; the light is on." }, { id: "c", text: "Replace the cable as well, to be safe." }], correctChoiceId: "a", explanation: "The light proves the link, not the user's task. Verification is the user trying the thing they wanted to do." },
        { id: "handover", prompt: "A colleague inherits this ticket tomorrow morning. What should your note let them do?", choices: [{ id: "a", text: "Repeat your steps, see what you observed, and know what the user confirmed." }, { id: "b", text: "See that you closed it quickly." }, { id: "c", text: "See your best guess at the cause." }], correctChoiceId: "a", explanation: "A handover note is a reproducible record: time, symptom, change, observation and the user's confirmation. Speed and guesses are not evidence." },
        { id: "open", prompt: "After your fix the user says it still fails. What now?", choices: [{ id: "a", text: "Keep the incident open, record the failed verification, and continue." }, { id: "b", text: "Close it as fixed and move on." }, { id: "c", text: "Ask them to try again tomorrow." }], correctChoiceId: "a", explanation: "A failed verification is information, not a setback. The incident stays open until the original task works." },
      ],
    },
  ],
};
