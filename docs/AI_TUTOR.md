# AI tutor: grounded explanations, learner privacy and inference economics

Linear: DIP-27. Written 2026-12-05. Pricing moves; re-measure before committing.

## The question

Ellie already answers study questions. Should that become a **tutor** — an
explanation that is grounded in the curriculum, cites what it used, and refuses when
the curriculum does not support an answer — and what does that cost per learner?

## What exists today

- `/api/study/{ask,explain,quiz,quiz/score,chat,notes}` is the only model path. The
  server proxies an OpenAI-compatible chat completion (default Cloudflare Workers AI
  `@cf/deepseek-ai/deepseek-v4.1-flash-1017`), holds the key, caps each learner per
  local day in `study_questions`, scores quizzes server-side and stores notes.
- No retrieval, no citations, no refusal policy: the model answers from its own
  weights, which is exactly the failure mode a study tool must not have.
- The curriculum is a closed corpus: `server/curriculum.json`, 28 entries and 170
  modules, each module carrying a `learn` and a `mastery` line. That is small enough
  to retrieve from exactly, and large enough to be useful.

## Grounding: the cheap, defensible design

1. **Retrieve, do not fine-tune.** Match the question to a course and module by the
   same deterministic rules the workspace uses (code/id first, normalized name second,
   never title-guessing across courses). Inject only that module's `learn` and
   `mastery` text plus the course name.
2. **Require a citation.** The answer must name the module it came from. An answer
   without a citation is rejected server-side and returned as "the curriculum does not
   cover this yet" — which is a feature, not an error.
3. **Refuse out-of-scope questions.** Exam dumps, other courses' content, "write my
   assignment" and anything that would be submitted as the learner's own work are out
   of scope by policy (the USCI academic code prohibits AI-generated work submitted as
   the learner's own; see `docs/USCI_CONNECTION.md`).
4. **Log counters, not content.** The existing pattern — counters-only log lines — is
   the right one. Do not log prompts or answers.

This is cheaper and safer than a general chat model: the context is a few hundred
tokens, the failure mode is a refusal, and every claim is checkable against a file in
the repo.

## Privacy

- Learners may be minors. The pilot-readiness review already records that legal review
  (FERPA/COPPA/GDPR applicability) is a blocker for outside learners
  (`docs/STUDENT_RECORDS.md`); nothing here changes that.
- Prompts must carry **no identity**: no name, email, school, grade or account id.
  Send the module text and the question only. The server, not the client, assembles it.
- Keep the provider behind the server. No key, endpoint or model name in any client.
- A tutor answer is study help, not an assessment result. It must never touch XP,
  coins, credits, evidence or a grade.

## Economics

The current provider prices in **neurons**: $0.011 per 1,000 neurons, with 10,000
neurons per day free (<https://developers.cloudflare.com/workers-ai/platform/pricing/>).
Neurons are model-specific units, so the honest first step is measurement, not a
spreadsheet:

```
cost per learner per day = requests × neurons per request × $0.011 / 1000
```

- Measure `neurons per request` from the provider's usage field for the model in use,
  with the real prompt shape (one module of context, one question, one answer).
- Multiply by the existing `STUDY_DAILY_CAP`. The cap is already the cost ceiling, so
  the number to watch is *cap × neurons*, not average usage.
- Compare against a second provider only after that number exists. OpenAI publishes
  per-token prices (<https://developers.openai.com/api/docs/pricing>); a token-based
  bill is easier to model but is a different privacy and latency story, so it is a
  fallback rather than a default.
- The 10,000 free neurons per day mean a single learner's light use is likely free.
  A paid tier only becomes a real cost at concurrency, not at one student.

## Recommendation

1. **Build grounding before calling it a tutor.** Retrieval from `curriculum.json`,
   a required citation, and a refusal path. That is a contained change to
   `/api/study/*` and a new test file.
2. **Keep the daily cap and make it per-learner, not per-process.** It is already
   keyed by learner and local day; leave it as the cost ceiling.
3. **Measure neurons per request** and record the number in this doc; do not pick a
   provider on list price alone.
4. **No second provider, no fine-tuning, no embeddings store** until the measurement
   says the simple design is insufficient.

## What would change this

- Measured cost per active learner above what the product can charge for.
- A privacy review that forbids sending curriculum text to a third party: then the
  tutor becomes a local retrieval-and-template feature (module text plus the learner's
  own notes), with no model call at all.
- A curriculum large enough that retrieval by code/name stops working: then an index,
  not a bigger model.
