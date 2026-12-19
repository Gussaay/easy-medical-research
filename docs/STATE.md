# State of the Easy Library pipeline

What has actually been done, at a glance. Every claim says where it is true: a file,
a test, a commit, a run id, or "never run". **Fixture-only** means the code exists
and passes a test that fakes the outside world, and has never met the real service.

This file describes the tree it is committed in, and it is updated in the same commit
as the work it describes.

Last updated: 19 Dec 2026, 02:15 EET.

## Built, and verified

| Area | What it does | Where that is true |
|---|---|---|
| Budget gate | A run file that lists a step with no budget entry is refused before anything starts, including `merge`, which `harvest` implies | `scripts/library/v2/budget.mjs`, `plan.mjs`; local check 18 Dec: plan exits 1 on a harvest run with no merge budget and names the missing entry |
| Kill switch | `agent/library-stop.json` stops a long step before its next batch, keeps the checkpoint, exits 0, records the reason | `scripts/library/v2/stop.mjs`; local check 18 Dec: embed stopped at 0 of 48 with `kill switch: test the switch` in the ledger |
| Ledger | One line per batch, one file per job, rebase and retry before the push so a later job's line still lands | `scripts/library/v2/ledger.mjs` (in the tree at c47190c2; local hash 4acefda); local check: two writers on two clones both landed on a bare remote. 486 lines in `agent/library/child-core-v2/ledger.jsonl` from runs to 18 Dec. The rebase itself has **never run in Actions** |
| Per-topic cap by rank | 400 papers a topic unless the run file says otherwise; the papers that lose the cut are written to `capped-<topic>.json` with their rank inputs | `scripts/library/v2/rank.mjs`, `merge.mjs`; local dry run 18 Dec on synthetic parts: 6 papers, cap 3, 3 kept and 3 cut with rank inputs. **Never run at a 400 cap** |
| Merge strictness | De-duplicates by PMCID and DOI, checks Europe PMC preprint and retraction status, and refuses a corpus that was not checked | `merge.mjs`, `v2/status.mjs`; local check 18 Dec: the merge stops unless `ALLOW_UNCHECKED_STATUS=1` when the status pass is skipped. The status pass has run over 3,242 papers (ledger) |
| Staged runs | plan, then the harvest matrix, then build (merge, embed, smoke), then embed2 to embed12, then load, all driven by `agent/pipeline-run.json` | `.github/workflows/library.yml`; run 58 (id 50355241299) ran plan, five harvest shards and merge, and is still in its embed step |
| Free keys only | No paid Gemini key is referenced anywhere in the library workflow | `.github/workflows/library.yml` (ba05a50); a grep for the six paid secret names returns 0 |

## Built, fixture-only

| Area | What it does | What has actually been run |
|---|---|---|
| Multi-key embed workers | One worker per key: own slice of passages, own vector file, own ledger file, stitched back into one vector file in passage order, each pacing itself to the quota its key names | `embed.mjs`; fake endpoint only: three workers, 48 of 48 passages, resume with 0 requests, the reshard guard, and an invalid key isolated while the others finished. **Never run against Gemini** |
| Token count from the API | Reads `usageMetadata.promptTokenCount` and reports measured and estimated tokens separately | `embed.mjs`; fake endpoint only. No real `usageMetadata` has been seen yet |
| Daily-quota pause | A per-day 429 checkpoints and stops instead of waiting out the deadline | `embed.mjs`; fake 429 with a per-day quota stopped at 30 of 48 with the reason. **No real per-day 429 seen** |
| Chain | A run that stops writes the next run file and pushes it, waits for the quota reset when it is within its window, and is bounded at 60 attempts | `scripts/library/chain.mjs` and the `chain` job; stubbed API and a real zip: the run file was written with `fromRun` and attempt 1. **Never run in Actions** |
| Retrieval smoke | Known-answer questions built from each paper's title and abstract, plus five off-topic questions that must stay under the 0.74 floor, all on the artifact with no Firestore write | `scripts/library/smoke.mjs`; synthetic corpus and fake embedder: 3 of 3 known-answer hits, 0 off-topic above the floor. **Never produced a real hit rate.** On run 58 it ran against a paused embed and exited 1 in 0 seconds, so the smoke step now skips when the embed did not complete |

## Blocked, and on whom

| What | On whom | Why |
|---|---|---|
| Run 58's measured numbers: passages, embedding rate, smoke hit rate | nobody yet: they exist only in run 58's `report.json` | Run 58 was never cancelled. Both cancel calls came back 403 because the token cannot reach the cancel endpoint, so it is still embedding. Its ledger lines do not land: the `commitLedger` in that run has no rebase and is best effort, so a rejected push is silent. Its five `part-58-*` artifacts are uploaded and public until 25 Dec, and only its end-of-run artifact will carry the numbers |
| A paid Gemini key being reachable in a queued run | whoever starts the next run | 8f684ab4, the base of queued run 59, still names six paid secrets in the workflow: the plan job's probe and every embed step fall back to them when the run file says `freeOnly` false. Only `freeOnly: true` in `agent/pipeline-run.json` keeps them unreached. The reference itself is removed only in `cc699fa` |
| Loading a new corpus into Firestore | Dr Qusay | `load.mjs` writes into the same `passages` and `papers` collections the app reads, so a load is a live change. The build skill asks for a versioned collection instead |
| The 3 x 400 run | run 58's rate | the budget for it should be sized from the measured rate, not from an estimate |
| Voyage embedding | main | held pending a decision; nothing is built |
| Paid keys in the app runtime | Dr Qusay | `agent-functions/index.js`, `deploy.yml`, `agent-golive.yml` and `functions/index.js` still carry paid wiring; whether the free-keys-only rule reaches the app's own paid tier is his call |

## Runs

| Run | What it does | Where it is |
|---|---|---|
| 58 (id 50355241299) | five harvest shards at 10 papers, merge, embed on one free key under a 2,000-passage cap, smoke; no load | harvest and merge succeeded; the embed step has run since 18:16Z and is still going. Its ledger lines are lost to the push race, so its numbers exist only in its end-of-run `report.json` |
| 59 (queued at c47190c2) | the same 50-paper batch on the paced five-key embed, with its own harvest, embed and smoke; no load | pushed by the auto-fix agent on top of the merge `db59c89`. It waits in the `library-v2` concurrency group and starts by itself when run 58 ends, and it cannot be cancelled. Its tree already carries the ledger rebase and the per-job ledger files, so its ledger lines should land |
| 60 (prepared, unpushed) | merge from run 58's five parts, embed on the five free keys with the ledger fixes, smoke; no load | `agent/pipeline-run.json` on local ref `libv2-run60`. It is deliberately not in the bundle, because pushing a run file is what starts a run |

## Corpus

| Library | State |
|---|---|
| child-core-v1 (served) | 3,288 papers, 76,085 passages, embedded with `gemini-embedding-001` at 768 dimensions, live in the app (see `docs/library-v2.md`) |
| child-core-v2 | **No corpus yet.** Runs 58 and 59 harvest and embed the same 50 papers and neither loads. Run 58's five `part-58-*` artifacts are public until 25 Dec, so a later run can take them with `partsFrom: {id: 50355241299, number: 58}` instead of harvesting again (`plan.mjs`, `library.yml` "Take the topic parts of an earlier run") |

## Version

- App `package.json` 1.0.0.
- Library pipeline: the tree this file is in. The workflow's runs are numbered per workflow, not per app version.
