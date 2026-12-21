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

### `servable` is a cache, never a source

`servable` is not data of its own. It is the stored result of one pure function,
`servableFor(licence, mode)` in `agent-functions/core/licence.js`, computed from the
paper's `licence` and the build's `LIBRARY_LICENCE_MODE` when the passage is written.

**Never edit `servable` by hand, and never treat a stored `true` as the record of a
licence decision.** The record is `licence`. Two consequences follow from that, and
both have bitten:

- **If `licence` is lost, `servable` becomes unrecomputable.** A document with a
  `servable` and no `licence` cannot be audited or re-decided; the only remaining
  move is to rebuild it from the bundle. `licence` is the field to protect.
- **`licenceMode` is not a display flag.** It records which rule produced the
  verdict. A document that carries a `servable` without a `licenceMode` cannot be
  audited either, because nobody can say whether the `true` meant "cleared for
  public release" or "personal phase, nothing decided yet". Every writer and every
  restore must keep both fields together.

In mode `all` every code is servable, so a restored corpus of `true` values is
correct rather than permissive. That is exactly why the mode has to travel with the
flag: the same `true` means something different under `open`.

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
| licenceMode | the mode the build ran under; written with every verdict, restored with it |
| servable | licence + licence mode - a stored cache of `servableFor()`, never edited directly; see [Licence and servable](#licence-and-servable) |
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

## Free-tier embedding, and the smoke check

The free key is limited per minute on input tokens, and a request larger than that
minute's quota is refused every time it is tried: a batch that is too big waits out
the whole job and embeds nothing. `embed.mjs` starts at `EMBED_BATCH` (30 passages,
about 15,000 tokens, the free tier's measured size) and halves the batch when a
refusal names a token quota, down to one passage. A run that ends before every
passage is embedded is normal: it checkpoints, and the next embed job carries on.

`freeOnly: true` in the run file picks the free key for the first embed job and for
every continuation job (embed2 to embed12), and the plan job probes that same key,
so a free-only run cannot fall back to the paid key anywhere in the chain.

`scripts/library/smoke.mjs` (step `smoke`, budget `maxQuestions`) answers one
question on the built artifact alone, with no Firestore write: for each sampled
paper the question is that paper's title and the first words of its abstract, and
the paper has to be in the top 5; five off-topic questions have to stay under the
0.74 floor. It is a retrieval sanity check on the batch that was just built, not the
clinical test set: the known-answer questions come from the papers themselves, which
makes them easier than a real question. The clinical sets live in `agent/testset`
and run through the live agent (`evaluate.mjs`).

## Several keys, several workers

`GEMINI_API_KEYS` takes a comma-separated list and each key becomes a worker of its
own (owner, 18 Dec 2026). Worker k embeds every Nth passage, keeps its own vector
file (`embeddings.w<k>.f32` and `.json`) and its own ledger file
(`ledger.embed-w<k>.jsonl`), so nothing is shared and a key being refused parks
that worker while the others carry on. When the workers stop, `stitch()` writes the
single `embeddings.f32` and `embeddings.ids.json` that load and the smoke test read,
in passage order.

The keys must be in different projects. Google counts the free-tier quota per
project, not per key, so five keys in one project share one quota and gain nothing.

A worker paces itself to the quota its key names in a 429 (`quotaValue` on a token
metric): before each request it checks the tokens it has sent in the last minute and
waits only for the room it needs. Backing off blindly after a refusal sleeps past
the moment the quota comes back, which is how a free run spends hours asleep.

Resuming with a different number of keys is refused rather than silently resharded:
the checkpoint records how many workers wrote it.

## The load target is the live collection

`load.mjs` writes into the `passages` and `papers` collections the app reads, with a
`library` field and a `libraries/<id>` document. So a load is visible to users as
soon as it commits; there is no separate corpus collection. The build skill asks for
`library-<id>-<corpusVersion>` collections instead. That is not what this code does,
and changing it needs the app's read path and a second set of vector indexes, so a
measurement batch is run with `harvest`, `embed` and `smoke` and no `load`. A load of
a new corpus is a live change and needs the owner's yes.

## Running overnight without a human

A free-key build does not finish inside one run, and none of the three things that
stop it is a failure: the day's request quota ends, a job reaches its time limit, or
the run is cut off. Each is a pause.

- `embed.mjs` checkpoints after every batch, writes `progress.json` next to the
  vectors, and on a refusal that names a per-day quota it stops at once instead of
  waiting out its deadline. A job that waits is a job that burns five hours to learn
  what the 429 already said.
- The `chain` job runs after every embed job and reads `progress.json` from the
  run's artifact. When the corpus is not complete it writes the run file for the
  next run, with `steps` minus `harvest`, `fromRun` pointing at this artifact and
  the attempt count incremented, and pushes it to `library-v2`. A push of
  `agent/pipeline-run.json` is what starts a run, so the chain needs no scheduler
  and no file on `main`.
- If the last stop was the daily quota, the chain job sleeps until just after the
  reset (midnight Pacific, 08:00 UTC) when the reset is within its wait window, and
  otherwise asks for the next run at once; that run's embed stops immediately and
  its own chain job waits the rest. Jobs are free on a public repository, so
  bridging the gap with two short hops costs nothing.
- It stops on its own when the corpus is complete, when `agent/library-stop.json`
  exists, or when the attempt count reaches `CHAIN_MAX_ATTEMPTS` (60), so a bug
  cannot spin runs for a day.

What still needs a person: nothing in the loop above. What needs his yes is the
load of a new corpus into the live `passages` collection.

## Not in v2

- No dispatch of a run from this branch: the owner schedules the first measured
  run with main.
- No change to `main`, to `research-agent`, or to repository settings.
- The guideline register and the pass marks are unchanged from the approved
  build skill.

## Retrieval cost as shipped, and the prefilter: unproven

**The number to quote is the unfiltered floor, measured in run 44 on all 368
questions with no failures:** 806.07 billed reads per search (789 index reads
+ 17.07 document reads), 7.63 passages returned, 1.29 shown at floor 0.74, worst
case 879. Free key, $0.

The **metadata prefilter is not in the proven query path.** A filtered vector
search on `passages` is refused by Firestore, and the refusal names the index it
wants:

```
Missing vector index configuration. Please create the required index with the
following gcloud command: gcloud firestore indexes composite create
  --project=easy-medical-research --collection-group=passages --query-scope=COLLECTION
  --field-config=order=ASCENDING,field-path=servable
  --field-config=order=ASCENDING,field-path=topic
  --field-config=vector-config='{"dimension":"768","flat": {}}',field-path=embedding
```

The order matters: `servable` first, then `topic`, then the vector. Creating it
was attempted in runs 53 and 56 and did **not** take: the collection's index list
still shows only `topic+__name__+embedding` and `__name__+embedding` (probe, run
57, 09:51Z), and the filtered query still returns 400. The cause of the failed
creation is not established.

What that means for the app today: `agent-functions/index.js` `vectorSearch()`
catches a refused prefiltered search, logs "prefiltered vector search refused,
searching every passage", and runs the unfiltered search, applying `servable`
after the read. **The app therefore works, at the measured unfiltered cost.** No
user-visible behaviour depends on the prefilter.

To finish it later: create the index above (or fix `scripts/library/index.mjs`'s
creation request), confirm it appears READY in the collection's index list — not
merely that the step said ready — then re-run the floor with `PREFILTER=1` and
quote the number only when all 368 questions measure.

### The lesson, so it is not repeated

For two runs we reasoned from a status code: a filtered query returned HTTP 400
with an empty message, and the retry loop turned it into what looked like a
three-hour hang. Firestore's rejection **body** carried the answer the whole
time. Read the provider's own words first: `scripts/library/probe-floor.mjs`
prints the index list with states and the response body, and every phase should
log the body of a refusal rather than its status. A swallowed error is worse than
a failure: run 51 averaged 197 of 368 questions and printed a clean number, which
is the exact kind of plausible-but-wrong output this pipeline exists to avoid.

## The live check, and the empty-result defect

Run on the live build 1.0.121, signed in, on `#/ask` (18 Dec 2026):

- "What antibiotic is recommended for chest indrawing pneumonia in a child under
  five?" answered oral amoxicillin first-line, citing Pathak 2025, Wilkes 2022,
  Pathak 2026, the EMPIC trial 2022 and Patel 2015, and returned 22 papers
  ordered by study type. The top hits are on the question and carry the quote
  that answers it ("Oral amoxicillin (5-day course)… is recommended (RR = 0.66
  for treatment failure)"); papers that do not answer it are labelled "Not about
  this" rather than silently ranked. It cites PMC12793930, one of the backfilled
  papers, so the corpus being served is the backfilled one.
- "In a child with severe pneumonia, what oxygen saturation threshold should
  trigger oxygen therapy?" answered SpO2 below 90%, with 90–93% as moderate
  hypoxaemia needing reassessment, sourced to Graham et al. 2024, and said
  plainly that no systematic review or trial on that threshold was among the
  supplied papers.

**Latency, honestly:** 43 seconds on the first and between 40 and 75 seconds on
the second, measured loosely between click and rendered answer. That is slow for
a clinical question; the time is dominated by the answer models, not the search,
and it deserves its own look now that correctness is settled.

**The empty-result defect, found by this check and fixed.** `vectorSearch` caught
a *refused* prefiltered query and retried unfiltered, but had no handling for one
that returned *nothing*. A passage lacking `servable` is excluded by the where
clause with no error at all — before the backfill every passage was in that
state, so the search would have returned an empty list that looked like "the
library has nothing". Fixed in `agent-functions/core/searchfallback.js`: a
filtered search that returns nothing now retries unfiltered before giving up, and
the result says which of the four things happened (`filtered`,
`unfiltered-after-refusal`, `unfiltered-after-empty`, `nothing-anywhere`) so the
screen can tell "no passage answers this" apart from "the search never looked".
`src/lib/searchfallback.test.js` holds the case that would have caught it: a
corpus where a passage has no `servable`, asserted to be findable anyway.
