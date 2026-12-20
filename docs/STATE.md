# State of the Easy Library pipeline

What has actually been done, at a glance. Every claim says where it is true: a file,
a test, a commit, a run id, or "never run". **Fixture-only** means the code exists
and passes a test that fakes the outside world, and has never met the real service.

This file describes the tree it is committed in, and it is updated in the same commit
as the work it describes.

Last updated: 19 Dec 2026, 09:50 EET.

## Built, and verified

| Area | What it does | Where that is true |
|---|---|---|
| Budget gate | A run file that lists a step with no budget entry is refused before anything starts, including `merge`, which `harvest` implies | `scripts/library/v2/budget.mjs`, `plan.mjs`; local check 18 Dec: plan exits 1 on a harvest run with no merge budget and names the missing entry |
| Kill switch | `agent/library-stop.json` stops a long step before its next batch, keeps the checkpoint, exits 0, records the reason. Since 19 Dec the catalogue search honours it too, not just the paper loop | `scripts/library/v2/stop.mjs`; local check 18 Dec: embed stopped at 0 of 48 with `kill switch: test the switch` in the ledger. Local check 19 Dec: with the file present, harvest stops in 0.05 s at the catalogue, reports "stopped by the kill switch" and makes no request. The gap was real: run 59's two completed shards spent 49 and 55 minutes in the catalogue before the paper loop ever saw the switch |
| Job-minutes deadline | `harvest` stops at `jobMinutes`, keeps what it has and reports how many candidates were left untried. Since 19 Dec the catalogue search honours it too, not just the paper loop | `harvest.mjs`; local check 19 Dec: with `jobMinutes` at 0.0001 and no stop file, harvest stopped at the catalogue with `deadline - job minutes reached in the catalogue (cap 0.0001 min)`, kept 0 papers, left 59 candidates untried and made no further request. Found the same way as the kill-switch gap, by watching a run that would not stop: run 59's three pneumonia shards ran 62 minutes against a 40-minute budget, all of it in the catalogue |
| Register cap | `maxCalls` is the outer limit: the last batch is trimmed to it, the run reports `written / of` and the reason, and the switch is re-read before every batch. Before 19 Dec the budget was required by the gate and never read | `register.mjs` (`writeCapped`); local check 19 Dec with a fake writer: 1,000 items at cap 450 wrote exactly 450 in batches of 200, 200, 50 with `cap reached: maxCalls 450`; under the cap, 100 items wrote 100 with no reason; a switch thrown before batch 2 stopped at 200 with `kill switch: ...`; a refused write stopped with `write failed`. **Never run against Firestore under a cap** |
| Pacing wait honours the stop | The `embed.mjs` pacer - the wait while the per-minute token window is full - and its backoff loop re-read the switch, so a stop ends the wait where it is instead of being discovered once the window has drained | `embed.mjs`; local check 19 Dec against a fake endpoint with a 100-token quota and a stop file written while the pacer waited: stopped at 1 of 4 passages in 2 requests with `kill switch: ...`. The same test on the previous commit embedded another batch after the stop - 2 of 4 in 3 requests |
| Ledger | One line per batch, one file per job, rebase and retry before the push so a later job's line still lands | `scripts/library/v2/ledger.mjs` (in the tree at c47190c2; local hash 4acefda); local check: two writers on two clones both landed on a bare remote. 486 lines in `agent/library/child-core-v2/ledger.jsonl` from runs to 18 Dec. The rebase itself has **never run in Actions** |
| Per-topic cap by rank | 400 papers a topic unless the run file says otherwise; the papers that lose the cut are written to `capped-<topic>.json` with their rank inputs | `scripts/library/v2/rank.mjs`, `merge.mjs`; local dry run 18 Dec on synthetic parts: 6 papers, cap 3, 3 kept and 3 cut with rank inputs. **Never run at a 400 cap** |
| Merge strictness | De-duplicates by PMCID and DOI, checks Europe PMC preprint and retraction status, and refuses a corpus that was not checked | `merge.mjs`, `v2/status.mjs`; local check 18 Dec: the merge stops unless `ALLOW_UNCHECKED_STATUS=1` when the status pass is skipped. The status pass has run over 3,242 papers (ledger) |
| Staged runs | plan, then the harvest matrix, then build (merge, embed, smoke), then embed2 to embed12, then load, all driven by `agent/pipeline-run.json` | `.github/workflows/library.yml`; run 58 (id 50355241299) ran plan, five harvest shards and merge, and is still in its embed step |
| Free keys only | No paid Gemini key is referenced anywhere in the library workflow | `.github/workflows/library.yml` (ba05a50); a grep for the six paid secret names returns 0 |

## Built, fixture-only

| Area | What it does | What has actually been run |
|---|---|---|
| Multi-key embed workers | One worker per key: own slice of passages, own vector file, own ledger file, stitched back into one vector file in passage order, each pacing itself to the quota its key names. Batch is 100 by default (19 Dec) on the hypothesis, not yet measured, that the free tier's daily cap counts requests: 1,239 passages is 13 requests at 100 and 42 at 30. The run summary reports `requests` and `passagesPerRequest` | `embed.mjs`; fake endpoint only: three workers, batch 100 accepted, 14 of 14 passages in 3 requests, resume with 0 requests, the reshard guard, an invalid key isolated while the others finished, and a per-day 429 stopping that worker in 0 seconds with "daily quota exhausted". **Never run against Gemini** |
| Token count from the API | Reads `usageMetadata.promptTokenCount` and reports measured and estimated tokens separately | `embed.mjs`; fake endpoint only. No real `usageMetadata` has been seen yet |
| Daily-quota pause | A per-day 429 checkpoints and stops instead of waiting out the deadline | `embed.mjs`; fake 429 with a per-day quota stopped at 30 of 48 with the reason. **No real per-day 429 seen** |
| Chain | A run that stops writes the next run file and pushes it, waits for the quota reset when it is within its window, and is bounded at 60 attempts | `scripts/library/chain.mjs` and the `chain` job; stubbed API and a real zip: the run file was written with `fromRun` and attempt 1. **Never run in Actions** |
| Five-key probe | One request per free key, printing the status and the quota names only, and a verdict on whether the keys are in separate projects | `scripts/library/probe-keys.mjs`, wired into the plan job; local check 19 Dec against a stub Google: 2 keys answered, 3 refused per-day, verdict line printed. **Never run in Actions** |
| Retrieval smoke | Known-answer questions built from each paper's title and abstract, plus five off-topic questions that must stay under the 0.74 floor, all on the artifact with no Firestore write. Since 19 Dec it runs in the chain job, the one job that sees the corpus complete, it fails loudly on an empty library instead of passing on nothing, and it writes its hit rate into the ledger line | `scripts/library/smoke.mjs`, `chain.mjs`; **first real result, run 61: 20 of 20 known-answer hits, every one at rank 1, 0 of 5 off-topic above the floor.** Local checks 19 Dec: an empty library exits 1; a 2-paper synthetic library gives 2 of 2. The caveat that belongs with the number: those questions are seeded from the library itself, so 20 of 20 says retrieval works end to end, not that it is accurate on real questions, where the 100-question eval on main is 51 raw and 58 corrected |

## Blocked, and on whom

| What | On whom | Why |
|---|---|---|
| Run 58's measured numbers: passages, embedding rate, smoke hit rate | nobody yet: they exist only in run 58's `report.json` | Run 58 was never cancelled. Both cancel calls came back 403 because the token cannot reach the cancel endpoint, so it is still embedding. Its ledger lines do not land: the `commitLedger` in that run has no rebase and is best effort, so a rejected push is silent. Its five `part-58-*` artifacts are uploaded and public until 25 Dec, and only its end-of-run artifact will carry the numbers |
| A paid Gemini key being reachable in a queued run | whoever starts the next run | 8f684ab4, the base of queued run 59, still names six paid secrets in the workflow: the plan job's probe and every embed step fall back to them when the run file says `freeOnly` false. Only `freeOnly: true` in `agent/pipeline-run.json` keeps them unreached. The reference itself is removed only in `cc699fa` |
| The daily budget, settled from the ledger | **settled 20 Dec 2026** | Per account, not per project: the five free keys are five separate Google accounts (owner, 20 Dec 2026), and the ledger shows every account stopping at the same place on both days. 19 Dec, per worker: 938 to 997 passages and 230,168 to 240,751 tokens (run 60's 1,239 passages and run 62's 3,600 both fall inside one Pacific day). 20 Dec, per worker: 990 passages and 233,628 to 241,878 tokens. **No account has ever exceeded 241,878 tokens or 997 passages in a day**, which puts the cap at about a quarter of a million tokens, or about a thousand passages, per account per day. Five accounts buy about 4,950 passages a day, so 20 Dec's 4,950 is the whole day's budget, not a burst rate. Nothing is gained by splitting projects - they are already split - and the only ways faster are more accounts or a paid key; the owner's rule is free tools only, so the corpus takes about four more days |
| Loading a new corpus into Firestore | Dr Qusay | `load.mjs` writes into the same `passages` and `papers` collections the app reads, so a load is a live change. The build skill asks for a versioned collection instead |
| The 3 x 400 run | run 58's rate | the budget for it should be sized from the measured rate, not from an estimate |
| Voyage embedding | main | held pending a decision; nothing is built |
| Paid keys in the app runtime | Dr Qusay | `agent-functions/index.js`, `deploy.yml`, `agent-golive.yml` and `functions/index.js` still carry paid wiring; whether the free-keys-only rule reaches the app's own paid tier is his call |

## Runs

| Run | What it does | Where it is |
|---|---|---|
| 58 (id 50355241299) | five harvest shards at 10 papers, merge, embed on one free key under a 2,000-passage cap, smoke; no load | harvest and merge succeeded, and the merged batch is **1,239 passages** for the 50 papers, so 24.8 a paper. Its embed embedded **0 of 1,239** in 335 minutes: Google answered 429 with `EmbedContentRequestsPerDayPerProjectPerModel-FreeTier`, value 1,000, because the day's quota was spent before the step began, and that tree has no per-day check, so the step retried the wall until its deadline. Its smoke then exited 1 in 0 seconds on the empty library, and its ledger lines are lost to the push race. Its `library-58` artifact exists (807 KB, id 17278571019) but cannot be downloaded without a token. Its chain is now running `embed2` and will keep retrying until the quota resets at midnight Pacific, which is 10:00 Cairo, and it holds the `library-v2` concurrency group while it does, so run 59 cannot start until the chain ends |
| 59 (queued at c47190c2) | the same 50-paper batch on the paced five-key embed, with its own harvest, embed and smoke; no load | pushed by the auto-fix agent on top of the merge `db59c89`. It waits in the `library-v2` concurrency group and starts by itself when run 58 ends, and it cannot be cancelled. Its tree already carries the ledger rebase and the per-job ledger files, so its ledger lines should land |
| 60 (id 50449410825) | merge from run 58's five parts, embed on the five free keys, smoke; no load | **completed, and this is the measurement.** 1,239 passages for the 50 papers, 24.8 a paper. Embedded in two jobs, 3 min 11 s then 2 min 12 s, in **42 requests** and **300,283 input tokens** (242 a passage) at **$0.00**. Its ledger lines are the first real ones in `agent/library/child-core-v2/ledger.embed-w*.jsonl`. Its smoke was skipped, which is the gap the chain-job smoke now closes. One worker lost a batch to a real "fetch failed" and the next job resumed from its checkpoint |
| 61 (id 50473204757) | smoke only, on run 60's `library-60` artifact: `fromRun` that artifact, no embed, no merge, no load | **completed, success, and the first real smoke on a built library.** 20 known-answer questions, **20 hit in the top 5, every one at rank 1**, similarities 0.821 to 0.877. 5 off-topic questions scored 0.456 to 0.505 against the 0.74 floor, so none entered. 25 questions, ledger commit 0cd8973, artifact `library-61` 7,862,304 bytes. The hit rate itself went to the job log and died with it, so the ledger line now carries it as a `note` and the number is recorded there by hand |
| 59 (id 50378677934) | the same batch on the paced five-key code, with its own harvest | completed on an empty library: the kill switch stopped all five shards at the paper loop, so it embedded 0 passages and its smoke passed on nothing |

## Decisions

| Date | Decision | Why |
|---|---|---|
| 19 Dec 2026 | The paper library stays on `gemini-embedding-001`. Embedding it locally with `bge-base-en-v1.5` was considered and dropped | On the MTEB leaderboard's RTEB Healthcare v1 the local model scores 43.60 (#76 of 245) against 66.55 (#12 of 245), and it is English-only while the app takes Arabic questions (`synonyms.js`, `fit.js`). The books are a separate index in project `easy-medical-library` with `bge-base`, searched by the book editor; nothing searches both, so one model across both is not a requirement |
| 20 Dec 2026 | Harvest is staged: a shard is merged, embedded and uploaded as soon as it finishes, rather than after the day's whole harvest | Owner, 20 Dec 2026, telegram: "Harvest زاتو يكون مراحل... خلينا pneum6 نرفع، خلصنا نيونين يرفع وهكذا." The cap is allocated across a topic's shards in advance (pneumonia 134/133/133, nutrition 400, imnci 400), so the library keeps the same 400-a-topic bound, nothing is ever evicted, and the corpus only grows - which is what makes a count shown to a reader honest while the library is still being built. Not yet run |
| 20 Dec 2026 | The library reaches Firestore batch by batch, into `passages-v2` and `papers-v2` | Owner, same message: embed as soon as the harvest produces something and upload as soon as the embed produces something. The collection is the record of what the library holds; the artifact is a cache. The app keeps reading `passages` until the corpus is complete enough to switch, which is a separate decision with him |
| 19 Dec 2026 | The embed batch is 100, and the per-project daily cap is what gets measured | On the hypothesis that the daily cap counts requests, which **run 60 tests and nothing has yet established**: 1,239 passages is 13 requests at 100 and 42 at 30. Batch 100 is right either way, because it costs nothing if the cap counts passages and cuts the request count 3.3 times if it counts requests. The embed halves the batch itself when the per-minute token quota refuses it |

## Rules

| Rule | Where it comes from |
|---|---|
| A number that only exists in a job log is not a measurement, it is a rumour that happened to be overheard. Put the field in the ledger first, then run | main, 19 Dec 2026, after run 61's hit rate was printed to a log and to `smoke.json` in a workspace that dies with the job, and had to be recovered by another agent reading the log |
| A number in the ledger must not be counted twice | 20 Dec 2026: run 62 embedded 3,600 passages and the embed ledger read 7,200, because each worker's closing line carried its whole passage count as well as one line per batch. The artifact's `progress.json` and the chain job's commit both said 3,600. The closing line now carries 0 units and its totals in a note; for lines written before that, sum only the lines whose `stopReason` is empty |
| A smoke that asks nothing passes for the wrong reason | run 59's smoke passed on an empty library on 19 Dec; `smoke.mjs` now exits 1 when it has no known-answer set |

## Corpus

| Library | State |
|---|---|
| child-core-v1 (served) | 3,288 papers, 76,085 passages, embedded with `gemini-embedding-001` at 768 dimensions, live in the app (see `docs/library-v2.md`) |
| child-core-v2 | **Built, embedding.** Run 62 harvested 2,278 papers in five shards and merge kept **1,067 papers and 26,781 passages** under the 400-a-topic cap (pneumonia 400, nutrition 400, imnci 267 after status and duplicates). **8,550 of 26,781 passages embedded** as of 08:23Z on 20 Dec (3,600 on 19 Dec, 4,950 on 20 Dec), $0.00, all on the free keys. About 18,200 remain: four more days at ~4,500 a day on one project's quota, under one on five separate projects, or about $0.83 on a paid key. Runs 58 and 59 harvested and embedded the same 50 papers and neither loads. Run 58's five `part-58-*` artifacts are public until 25 Dec, so a later run can take them with `partsFrom: {id: 50355241299, number: 58}` instead of harvesting again (`plan.mjs`, `library.yml` "Take the topic parts of an earlier run") |

## Version

- App `package.json` 1.0.0.
- Library pipeline: the tree this file is in. The workflow's runs are numbered per workflow, not per app version.
