# Content operation

The 0.1.0 four-question fixture remains unchanged. The 0.4.1 original IT-support
introduction contains five regions, eight quests, twenty-three lesson sections,
twenty-four explicit objectives and twenty-six single-choice questions. The final
region is a field test: novel scenario items that require applying the objectives to
situations the lessons never showed, available only after all seven expedition quests
are mastered. Suggested duration is an untested estimate. There are no copied provider questions, personal
artwork or private learner details.

| Region | Quests | Objective coverage | Assessment evidence |
| --- | --- | --- | --- |
| Hardware Harbor | device-diagnostics, peripherals-and-ports | Power vs startup failure, baseline, hazard stop, connection tracing, one change at a time, damage escalation | power-check, record-symptoms, safety-stop, input-source, one-port, damaged-port |
| Network Nexus | network-basics | Local vs DNS vs remote, evidence limits, scope before shared changes | reachability, dns-clue, wired-scope |
| Security Shore | account-access, data-safety | Identity verification, MFA and least privilege, lockout vs compromise, phishing, minimum data, tested restore | verify-identity, never-ask, possible-compromise, phishing-report, minimum-data, backup-proof |
| Service Desk Summit | support-scenario, ticket-quality | Honest updates, verified resolution, handoff evidence, reproducible notes, observation vs hypothesis, closure evidence | update-user, verify-fix, handoff, useful-note, observation, close-evidence |
| Field Test | unfamiliar-desk | Apply the sequence to unfamiliar symptoms, choose the safe action on incomplete evidence, keep an incident open until the original task is verified | projector, same-floor, offered-password, light-on, backup-claim |

## Question-to-objective map

Each question is written against one objective of its quest; the objective text is
listed in the quest page the learner reads before answering.

| Quest | Question | Objective |
| --- | --- | --- |
| device-diagnostics | power-check | Distinguish a power failure from a startup failure. |
| device-diagnostics | record-symptoms | Record a baseline and test one safe change at a time. |
| device-diagnostics | safety-stop | Stop and escalate when a hazard is present. |
| peripherals-and-ports | input-source | Identify the connection a device actually uses before changing anything. |
| peripherals-and-ports | one-port | Swap one cable or port at a time and confirm the result. |
| peripherals-and-ports | damaged-port | Escalate damaged hardware instead of forcing a connector. |
| network-basics | reachability | Separate local connectivity, DNS and remote service problems. |
| network-basics | dns-clue | Use evidence without assuming one failed test proves a cause. |
| network-basics | wired-scope | Establish scope before changing shared equipment. |
| account-access | verify-identity | Verify identity through approved channels before an account change. |
| account-access | never-ask | Explain MFA and least privilege without asking for a password. |
| account-access | possible-compromise | Tell a lockout apart from a possible compromise and escalate correctly. |
| data-safety | phishing-report | Recognise common phishing indicators and report without using the link. |
| data-safety | minimum-data | Collect only the data the task needs and store it in the approved place. |
| data-safety | backup-proof | Explain why a backup is only credible once a restore has been tested. |
| support-scenario | update-user | Give an honest status update and safe handoff. |
| support-scenario | verify-fix | Verify resolution and document reusable evidence. |
| support-scenario | handoff | Hand off with the evidence a specialist needs. |
| ticket-quality | useful-note | Write a note another technician can follow. |
| ticket-quality | observation | Separate an observation from a hypothesis. |
| ticket-quality | close-evidence | Close only after the original task is confirmed. |
| unfamiliar-desk | projector | Apply the sequence to an unfamiliar symptom without a scripted answer. |
| unfamiliar-desk | same-floor | Choose the safe action when the evidence is incomplete. |
| unfamiliar-desk | offered-password | Choose the safe action when the evidence is incomplete. |
| unfamiliar-desk | light-on | Keep an incident open until the original task is verified. |
| unfamiliar-desk | backup-claim | Apply the sequence to an unfamiliar symptom without a scripted answer. |

Every incorrect answer receives explanatory feedback; retries do not count as
completion until the server grades a passing attempt. Three questions per quest at a
100% threshold still permit recognition and answer harvesting. The field test adds
five novel-scenario items at an 80% threshold, the in-app transfer check: it is
harder by design (one slip is tolerated) and its items never reuse lesson text. A
delayed multi-day transfer measurement is not possible in the app and remains open.
This set does not establish independent transfer, durable competency or exam
readiness. No external
subject-matter or learner review has occurred. Do not label the content professionally
reviewed.

## Review checklist before a pilot

None of these are complete. Record reviewer, date, source/licensing evidence and
disposition per version before any paid or public release.

- [ ] A qualified IT educator checks every lesson for factual accuracy and safe practice.
- [ ] The same reviewer checks that no question rewards an unsafe shortcut.
- [ ] Distractors are checked for plausibility and for accidental correctness.
- [x] Novel scenario variants and a transfer task are added (the Field Test region, 0.4.1).
- [ ] The Field Test items and distractors receive the same factual/safety review as the rest.
- [ ] A delayed (multi-day) transfer task is defined and measured.
- [ ] An accessibility and plain-language review is recorded.
- [ ] Licensing and originality are recorded per version.

Authoring workflow: original plain-text lessons and objectives -> strict bounded
schema -> structural validation -> human factual/safety/licensing review -> objective
coverage and ambiguous-distractor review -> choose free or paid access -> keyboard/
player preview -> publish a new immutable semantic version. Preserve old versions for
their pinned enrollments. A paid entitlement applies to the exact published version;
new versions require an explicit access decision and grant.
Correcting released scoring or requirements requires a new version; explicit progress
migration is future work. A schema revision is required for incompatible formats.

Before a pilot, a qualified IT educator should verify safe language and examples,
test distractor plausibility, add novel scenario variants and review transfer tasks.
Record reviewer, date, source/licensing evidence and disposition per version. Future
scheduled review should measure retrieval on fresh items rather than award mastery
for opening a lesson. New pack content must remain separate from learner state.
