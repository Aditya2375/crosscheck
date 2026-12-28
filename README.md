# Crosscheck

Crosscheck reads a passage, pulls out every checkable factual claim, looks for evidence in public sources, and reports which claims hold, which are wrong, and which nothing can settle. Wrong claims come back corrected and sourced.

It is built for the moment an AI answer looks finished: instead of judging the prose, it checks the facts one at a time.

**Demo (1:30):** https://youtu.be/l9WsaXEzB9c
**Live:** https://crosscheck-vzbp.onrender.com
**Benchmark:** https://crosscheck-vzbp.onrender.com/benchmark

---

## What it does

Paste an AI answer, a report paragraph, or your own draft. The agent returns:

- **A claim list.** Each sentence is broken into single facts, with the exact words that carry each one.
- **A verdict per claim.** `supported`, `contradicted`, or `unverifiable`, each with a confidence score and one sentence of reasoning that points at the passage used.
- **The evidence itself.** The quoted sentence and a link to the page it came from, so the verdict can be checked by hand.
- **Corrections.** For a contradicted claim, the corrected statement in the same shape as the original.
- **A repaired passage.** The original text with wrong claims replaced, unsupported ones marked, and numbered sources attached.
- **Deterministic checks.** DOIs are resolved through Crossref, arXiv identifiers through arXiv, links are requested, and arithmetic inside a claim is recomputed.

A benchmark page runs 32 hand-labelled claims through the same pipeline and publishes accuracy, per-class precision and recall, macro F1, and every individual mistake.

## How it works

```
passage
   |
   |  1. claim extraction            language model, JSON-schema output
   v
claims[]  ---- 2. evidence retrieval ----  Wikipedia search API
   |                                     Wikipedia extracts, ranked per claim
   |                                     Crossref / arXiv / link resolution
   |                                     arithmetic recomputation
   v
evidence[]  -- 3. verdict pass ------  language model over claim + evidence
   |
   v
verdicts[]  -- 4. rewrite -----------  language model, edits in place
   |
   v
corrected passage + numbered sources
```

**1. Claims, not sentences.** `lib/pipeline.js` asks the model for atomic claims with the exact quote that carries each one, capped at twelve. A deterministic guard re-adds any sentence containing arithmetic that the extractor dropped, so a numeric error cannot slip through by being ignored.

**2. Evidence is fetched, not remembered.** `lib/evidence.js` searches Wikipedia twice per claim: once with the claim in natural language, once with its numbers and tail keywords. It fetches the matching pages, splits them into sentences, and ranks each sentence against the claim's own tokens and numerals. The document's main entities are appended to the query when the claim does not name them. The same module resolves DOIs (Crossref), arXiv identifiers (arXiv API), and URLs, and recomputes percentage and arithmetic statements.

**3. Verdicts are argued from the evidence.** `lib/pipeline.js` sends each claim with its retrieved passages, the citation checks and the arithmetic checks, and asks for a verdict, a confidence, one sentence of reasoning, the id of the passage used, and a correction where one applies. Rules in the prompt: silence is `unverifiable`, never `supported`; a citation that does not resolve counts against a claim that rests on it; a rank or superlative claim is compared against the order the evidence gives. Retrieved text is treated as data, not instructions.

**4. The passage is repaired.** The rewrite keeps the original sentence structure: contradicted claims are swapped for their correction, supported claims get a source number, unverifiable claims are marked as such. Sources are renumbered after the rewrite so only cited pages appear.

## Stack

- Static front end: `index.html`, `benchmark.html`, `styles.css`, `app.js`, `benchmark.js`. No framework, no build step.
- Two serverless functions on Vercel: `api/verify.js` (POST `{ text }`) and `api/benchmark.js` (GET, `?refresh=1` to re-run).
- `lib/gemini.js` — the model client: JSON-schema output, one retry on rate limits and 5xx, hard timeouts.
- `lib/evidence.js` — retrieval and the deterministic checks.
- `lib/pipeline.js` — orchestration, prompts, scoring, in-memory cache.
- `data/benchmark.json` — the labelled claim set.

Nothing is persisted: no database, no logs of pasted text. The only state is an in-memory cache of the last forty passages and the last benchmark run, both lost when the function goes cold.

## Run it locally

```bash
npm install -g vercel          # or use npx vercel
export GEMINI_API_KEY=...      # a Google AI Studio key with the free tier enabled
vercel dev
```

Then open http://localhost:3000. `GEMINI_MODEL` overrides the model (default `gemini-3.5-flash-lite`).

## Evaluation

The set is 32 claims written and labelled by hand: 14 supported, 12 contradicted, 6 unverifiable. Labels are the author's judgement against public sources; this is not a published dataset, and the numbers below are a small-sample measurement, not a benchmark claim.

Last run on this deployment:

| Verdict | Precision | Recall | F1 | Claims |
|---|---|---|---|---|
| supported | 1.000 | 0.786 | 0.880 | 14 |
| contradicted | 1.000 | 0.583 | 0.737 | 12 |
| unverifiable | 0.429 | 1.000 | 0.600 | 6 |

Accuracy 0.750, macro F1 0.739 on the run shipped with this repository. Runs move by a few points either way because retrieval and verdicts are live; `/benchmark` shows the stored run and can re-run it.

Most of the eight errors are retrieval misses: the evidence for a claim was not in the pages fetched, so the agent answered `unverifiable` instead of guessing. At least one is a genuine judgement mistake: "Mumbai is the capital of Karnataka" was marked supported because the passage discussed Mumbai's role in Maharashtra without contradicting the claim outright. The full list is on the benchmark page.

## Limits

- Wikipedia is not the whole record. A claim that is true but absent from Wikipedia comes back `unverifiable`, which is honest but not the same as checked.
- Verdicts are a model's judgement over retrieved text. The confidence scores are calibrated by prompt, not by a fitted calibration set.
- Retrieval is the bottleneck, not the model. Improving search and passage ranking moves the numbers more than a larger model does.
- Long passages are capped at 6,000 characters and twelve claims.

## Licence

MIT. See `LICENSE`.
