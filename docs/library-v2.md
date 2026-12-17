# Library v2 (`library-v2`)

The v2 line of the Easy Research library pipeline. `research-agent` is v1 and
closed; nothing here patches it. Branch `library-v2` is cut from `main` and does
not push `main`.

Owner decisions behind v2 (17 Dec 2026): open acceptance is off, every topic has
a cap that binds by rank; the personal phase serves everything it holds, with one
switch to open-licence-only before any public or paid release; the first run is a
measurement under a stated budget, not a full build.

## What a run does

`agent/pipeline-run.json` names the steps. A push of that file to `library-v2`
starts the workflow.

| Step | Script | Budget keys | Stops at |
|---|---|---|---|
| plan | `scripts/library/plan.mjs` | every listed step needs an entry | refuses the run |
| harvest | `scripts/library/harvest.mjs` | `shards`, `jobMinutes` | the job-minutes cap, the kill switch |
| merge | `scripts/library/merge.mjs` | `maxPapers` | refuses over the outer cap |
| embed | `scripts/library/embed.mjs` | `maxPassages`, `maxSpendUsd` | either cap, the kill switch |
| load | `scripts/library/load.mjs` | `maxWrites` | the write cap, the kill switch |
| calibrate | `scripts/library/calibrate.mjs` | `maxJudgeCalls` | the cap, the kill switch |
| evaluate / honesty / thesis / compare | `scripts/library/evaluate.mjs` (`EVALUATE_PHASE`) | `maxJudgeCalls` | the cap, the kill switch |
| classify / register / floor / add | `classify.mjs`, `register.mjs`, `floor.mjs`, `harvest.mjs` | `maxPapers`, `maxCalls`, `maxQuestions` | their caps |

A phase with no budget entry refuses to start. Reaching a cap is a normal stop:
the script checkpoints, writes a ledger line and exits 0.

## The ledger and the kill switch

- `agent/library/<library>/ledger.jsonl`, one line per batch: time, phase, model,
  units, input tokens, cost, running total, cap, stop reason. Committed after
  each batch (`LEDGER_COMMIT=1`), so a kill loses at most one batch.
- `agent/library-stop.json` in the repo. Every long script re-reads it before each
  batch and exits 0, checkpointed, when it appears.

## Ranking and caps

Rank, highest first: topic hits in the title, topic hits in the abstract, evidence
type (systematic review/meta-analysis, guideline/consensus, RCT,
cohort/case-control, other), recency, Europe PMC cited-by, PMCID. The cap is 400
papers a topic unless the run file says `"caps": {"<topic>": n}`. Every paper that
loses the cut goes to `capped-<topic>.json` with its rank, so raising a cap needs
no re-harvest. The ranking inputs are written into `report.json`.

## Preprints and retractions

`merge.mjs` checks the merged set against Europe PMC's status API and its
`commentCorrectionList`. The published version wins; an unmatched record keeps
both with the preprint tagged `preprint: true`; withdrawn and removed records are
excluded; retracted papers are flagged (`retracted`, `retractionNotice`), never
deleted. Verdicts are written to `retraction.json`. A status pass that fails stops
the merge (`ALLOW_UNCHECKED_STATUS=1` only for a dry run).

## Licence and servable

Every paper and passage carries `licence` and `servable`.

- `LIBRARY_LICENCE_MODE=all` (personal phase): everything the library holds is
  servable. The licence is still recorded, and the pending-licence list is printed
  in every run report.
- `LIBRARY_LICENCE_MODE=open` (before any public or paid release): only CC0,
  public domain, CC BY, CC BY-SA and CC BY-ND are servable; CC BY-ND stays
  abstract-only and is never translated.

The switch on a loaded corpus is one command, no rebuild:

```
OUT=out/library FIREBASE_SA=... node scripts/library/licence-mode.mjs --mode open --apply
```

Run it dry first (no `--apply`) for the counts. Flip it on staging and confirm
retrieval returns only open-licence content before the launch day, then flip back.

## Judge calibration

`agent/testset/judge-calibration.json` is a frozen 26-item set with the hard cases
in it on purpose. `calibrate.mjs` judges it with the primary judge (Gemini) and a
second model on a different provider (Claude), reports agreement overall, per
class, by kind of hard case and with Cohen's kappa, and writes
`out/library/judge-calibration.report.json`. `gate.mjs` reports every gate number
beside that agreement, and a number below the 85% mark is `uncalibrated` and
cannot pass. Changing an item in the set, or the judge model or prompt, means
re-running calibration.

## Retrieval cost control (runtime)

In `agent-functions`:

- `core/agent.js` exports `LIMITS` (pool 30, k 20, keep 8, lane 3) and clamps
  every caller, so no question can read the whole index.
- `core/prefilter.js` narrows the vector search before it runs: always
  `servable == true`, and one `topic` when the question names exactly one.
  `load.mjs` creates the matching vector indexes (`servable+embedding`,
  `topic+servable+embedding`). If the prefiltered query is refused, the search
  falls back to unfiltered and still drops unservable passages on read.
- `core/cache.js` keys the answer cache by the normalised question, the corpus
  version, the tier, the pinned model and the cache format version, with a
  30-day freshness check.

## Passage schema (frozen)

`scripts/library/v2/schema.mjs` holds the derivation for every field that is not
already stored. One pass writes all of them, once, with an update mask so the
vector is never resent.

| field | source |
|---|---|
| id, paperId, text, words, section, sectionType, topic, licence, translate | already stored |
| servable | licence + licence mode |
| topics (array) | the paper's queries through the query-to-topic map, the IMNCI title rule, else its stored topic |
| year, sourceClass, effectiveDate, register | the paper record |
| evidenceType | paper publication types + title (rank.mjs) |
| peerReview | published where a PMID or a journal is stored; unknown for a programme summary |
| lang | en (the harvest kept English only) |
| position | the numeric suffix of the passage id |
| approxTokens | words x 1.33, an estimate, never the model's own count |
| hasVector | embeddings.ids.json |
| journal, citation | the paper record, authors included once the author pass has run |
| body, jurisdiction, guidelineYear | the register entry's owner, through the five-body jurisdiction map |

Not written, because nothing checked them: `retracted`, `preprint`. They stay
absent until a status pass against Europe PMC says otherwise.

The issuing body and its jurisdiction also reach the reader: `labelled()` carries
`body`, `jurisdiction` and `citation` on every passage, the answer prompt names
the body in the passage header and asks the model to name it in a sentence that
rests on a guideline, and the MCP paper result carries all three.

## The backfill order

1. The author pass (`authors.mjs`, Europe PMC author strings, no writes).
2. `topic+embedding`, then the `PREFILTER=1` floor run: the measured read count.
3. The backfill: 76,085 passage writes and 3,288 paper writes, in commits of 500.
4. The status pass: retraction and preprint verdicts.
5. Deploy, then the switch.

## Not in v2

- No dispatch of a run from this branch: the owner schedules the first measured
  run with main.
- No change to `main`, to `research-agent`, or to repository settings.
- The guideline register and the pass marks are unchanged from the approved
  build skill.
