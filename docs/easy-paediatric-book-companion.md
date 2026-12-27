# Easy Paediatric Research Guide companion

Canonical printed QR target: https://easy-medical-research.web.app/#/companion
(also accepts /companion). This is a **public** menu, not a login route. Chapters
can be read and the synthetic CSV, R script and data dictionary downloaded
without an account. Practice tools and the main course require normal sign-in.

## Course and data

Home → Research education and training → **Main course** → Create my practice
project. The new opt-in synthetic project has its own unique ID and a separate
dataset. Clicking it again reopens the practice project, not any other study.
The work is based on the book's eleven modules (see src/lib/bookCourse.js),
with chapter tasks, objective questions, feedback and a self-directed progress
portfolio. External learning resources are supplementary. Do not promise video
recordings until they have actually been added.

The fixture reconstructs Workshop 5 exactly (12 cells, 420 first admissions).
The public CSV has the original four fields; the app derives the binary death
variable explicitly, leaving 20 transferred outcomes blank. The data tool has
the full five-column view; analysis provides three workshop shortcuts. An
interactive transfer scenario is in Chapter 6. The original CSV never changes.

Expected results: 420 records, 400 resolved, 64 deaths, 336 living discharges,
20 unresolved transfers. Referred 30/100, inborn 34/300; risk difference
18.7 percentage points, RR 2.65, crude OR 3.35 and OR for referral adjusted for
low birth weight 2.41 (95% CI 1.34–4.34, approximate Wald); extreme assumed
transfer bounds 13.1–26.5 percentage points (not confidence intervals).
The dataset is independently simulated for education only. No clinical data.

## Checks

- Run `node --test src/lib/bookCourse.test.js src/lib/stats.test.js src/lib/analysisplus.test.js src/lib/datacollection.test.js src/lib/resultscheck.test.js`
- Run `npm run test:routes` and `npm run build`.
- In a new browser session, open both /#/companion and /companion without
  signing in. Download and check the CSV, dictionary and R script.
- Sign in to a test account, create a practice project, complete one lesson,
  count all outcomes and run the two comparisons. Reopen the course. Make sure
  the previous research projects and private tools are unaffected.
- A main-branch release is not performed by this PR. Verify the actual public
  URL after authorised deployment and before publishing the printed QR.
