# Easy Research Assistant — Final Summary for Developers

**Prepared:** 11 December 2026 · **Status:** complete personal-use build, tests
**63/63**, production build clean, **26 pages / 27 routes**. Not yet deployed
(see "Go-live" — three owner steps remain).

This summary supersedes the earlier developer brief. It records everything
built after both developers' documents were reviewed and their adoptable
ideas implemented, plus competitive studies done since.

---

## 1. What the product is

One web + Android app covering the **whole research lifecycle** for
Arabic-speaking medical researchers: question → literature → screening →
extraction → analysis/meta-analysis → writing → publishing → learning.
Differentiators: Arabic-first medicine, whole lifecycle on one phone,
APC/fee-waiver intelligence for low-income countries, Egyptian-Arabic
voice, honest-by-design (no fabricated references, no AI-detection score,
no plagiarism verdicts), EGP pricing potential.

**Stack (keep, do not rewrite):** React 18 + Vite 7 + Tailwind 3.4 +
Capacitor 7, HashRouter, route-level code splitting (main bundle ~50 KB).
Owner's proven stack in production (Easy Pedia, The Disciplined).
State: localStorage store (`era:<key>`) behind one API, ready for
Firestore per-item sync. AI: owner's own Gemini key on-device
(`gemini-3.5-flash` + lite fallback), single transport file `src/lib/ai.js`.
**Ground rule in every prompt: never invent a reference, number, or
finding; work only from fetched/pasted material.**

## 2. Module inventory (all built and verified)

### Core five
- **Literature** — PubMed + Semantic Scholar search, dedupe (DOI/title),
  AI search-strategy builder (MeSH + Scholar queries), deep review
  (sub-questions → synthesis → self-verification), watched searches +
  author follows with Home alerts, **local evidence finder** (OpenAlex
  Sudan/Egypt author-country filter + WHO Global Index Medicus link),
  **trial registries** (ClinicalTrials.gov), **search translation**
  (PubMed → Embase/Cochrane/Scopus/WoS) + PRISMA-S search log,
  **topic trend** chart, source attribution line.
- **Library** — projects, tags/notes, BibTeX/RIS import-export,
  retraction check (OpenAlex `include_pulled=true` — retracted works are
  excluded by default since Nov 2026), reference-existence check,
  free-PDF (OA) finder, Europe PMC full text, multi-seed citation
  network, contradictions finder, ask-your-sources (cited answers),
  hybrid keyword + meaning search (embeddings), IndexedDB offline backup.
- **Citation studio** — DOI/PMID/manual → APA/Vancouver/AMA/Harvard/MLA
  + **CSL journal styles** (Lancet, BMJ, JAMA, NEJM, Nature, Pediatrics,
  ADC, PLOS Med, BMC Med, Cochrane…) via Citation.js lazy-loaded.
- **Screening** — ASReview-style active learning, PubMed load ≤1,000 or
  BibTeX/RIS paste, dedupe, keyword highlighting, exclusion-reason chips,
  stopping advice, screening-log export.
- **Writing studio** — human-voice rewrite, **style profile** from own
  writing + edit-to-my-style with change list, plain-English checks,
  quote-backed critical appraisal (no quote, no judgement),
  **originality self-check** (exact passages, patchwriting alerts,
  meaning-level overlap via embeddings) and **Turnitin-style similarity
  report** (index + band, match overview, highlighted draft,
  exclude-quotes/bibliography/min-match filters, Word download, coverage
  stated, never a plagiarism verdict). **AI-detection score removed**
  deliberately (detectors flag non-native writers).

### Analysis & synthesis
- **Data collection** — survey form builder, phone data entry,
  Excel/CSV import (SheetJS), **SPSS .sav import** (own browser parser:
  dictionary, value labels, long names, compressed data), summary stats,
  CSV/Excel/SPSS-syntax export, patient-identifier warning.
- **Analysis** — own verified stats engine (checked against R values):
  descriptives + normality, t/paired/Mann-Whitney/Wilcoxon, ANOVA/
  Kruskal-Wallis, chi-square/Fisher/OR/RR/NNT, McNemar, correlations,
  linear + logistic regression, Cronbach alpha, ROC, diagnostic accuracy,
  Kaplan-Meier + log-rank; suggested analysis plan, data-quality audit
  with score, cleaning ops with undo + audit log, **Table 1 + figures**
  with Word export, AI interpretation.
- **Meta-analysis & SR** — OR/RR/**RD**/MD/SMD/GIV + prevalence pooling;
  fixed + DerSimonian-Laird random + **REML** + Hartung-Knapp,
  prediction interval, Egger, trim-and-fill, leave-one-out, subgroups,
  meta-regression; forest/funnel SVG; converters (Wan/Luo/CI→SD/combine/
  OR→SMD); **graph data extractor**; PRISMA 2020 flow; RoB 2/ROBINS-I/
  Newcastle-Ottawa + traffic-light; GRADE summary-of-findings + Word;
  AI extraction pre-fill; **diagnostic accuracy meta-analysis**
  (sensitivity/specificity/DOR, univariate — limitation stated);
  **trial sequential analysis** (RIS, cumulative Z, Lan-DeMets
  O'Brien-Fleming boundaries); **network meta-analysis** frequentist
  (league table + P-scores; no Bayesian — stated).
  → Covers all five types Meta-Analysis Accelerator advertises
  (single-arm, double-arm, network, DTA, TSA) plus everything around them.
- **Proposal** — 4 templates with compliance meters, PICO builder,
  question refiner + FINER, methodology advisor, gap finder, grounded AI
  drafting with [cite]/[DECIDE] placeholders, sample-size calculator
  (9 types incl. diagnostic, cluster, non-inferiority, survival),
  timeline, budget, enhance-existing mode (peer-reviewer critique),
  **PROSPERO/PACTR registration export**, start-the-research handoff.

### Trust layer (second developer's spec, implemented)
- **Verify references (F1)** — Crossref DOI-first then bibliographic;
  five states (verified / partially / mismatch / no-index-record /
  could-not-check), field-by-field diffs never auto-applied, index +
  timestamp per verdict, cleaned reference list, "how was this paper
  cited?" (Semantic Scholar contexts).
- **Citation audit (F2)** — deterministic: cited-not-listed,
  listed-not-cited, duplicates, gaps, order; numeric + author-year.
- **Claim → source (F3)** — claims extracted, candidate passages,
  verbatim quote gate at stored offsets, human-only
  Supports/Contradicts/Insufficient, rejection binds exact pair,
  five reviewer checks, CSV export with coverage.
- **Check runs (F5)** — append-only, new/fixed/still-open diff.
- **Limits page** — "what this cannot see", linked from coverage lines.

### Publishing
- Journal finder (DOAJ vetted OA only — stated): keywords or abstract
  matching with match %, real APC, free/waiver flags, weeks-to-publish,
  OpenAlex citedness enrichment (fail-soft), sort quality/free/waiver/
  fastest, side-by-side compare, suggested reviewers, where-your-field-
  publishes, predatory caution flags, **Research4Life** note (Sudan
  Group A free, Egypt Group B low-cost).
- Manuscript: readiness scan /100 + desk-reject risks, consistency
  checker (spelling/abbreviations/p-values), uncited-claim flags,
  statcheck-lite, DOI verification incl. retracted, AI editor review,
  polish, structured abstract/titles/MeSH, reporting checklists,
  double-blind anonymiser, highlights/disclosure/social post,
  guidelines compliance, cover/waiver/reviewer-response letters,
  submission tracker.

### Clinical, documents, voice
- **Clinical Q&A** — Arabic/English voice question → PubMed-grounded
  cited answer + strength + cautions, NICE/WHO links, strong
  research/learning disclaimer.
- **Case report** CARE builder; **chat with PDF** (on-device extraction,
  quoted answers) + **read-in-Arabic** explainer; **thesis formatter**
  → Word; own .docx writer (OOXML) used across modules.
- **Child health tools** — WHO 2006 z-scores (official LMS, monthly
  sample + interpolation), MUAC reading, 20 MCH indicator definitions.
- **Podcast** — two-host grounded dialogue, three engines: Gemini TTS
  (30 voices, direction steering, Flash/Pro), Edge neural voices
  (322 voices incl. Egyptian Arabic — **unofficial endpoint, personal
  use; remove before public release**), Kokoro on-device English
  (Apache, ~90 MB model, offline). Save-to-device + share.
- **Research council** — ASCollab-inspired (Liu et al., NeurIPS 2026):
  four heterogeneous personas (clinician, epidemiologist, statistician,
  critic) propose hypotheses grounded in the library, peer-review each
  other, synthesis ranks; sessions kept as shared memory. Hypotheses
  are proposals, not findings; human decides.

### Round 2 (developer's second feature list — all 10 implemented)
- **KoBoToolbox/ODK** — XLSForm import/export, submission pull with the
  user's own API token (used once, never stored).
- **Advanced models** — Cox regression (hazard ratios), Poisson rates,
  Friedman, repeated-measures ANOVA, Cohen kappa, ICC.
- **Journal club deck** — library paper → real PowerPoint (pptxgenjs,
  MIT); **conference abstract** within a word limit.
- **De-identification** — identifier detection, drop/pseudonymise,
  date-of-birth → age, study IDs, k-anonymity check.
- **PDF extraction with page-linked quotes** into meta-analysis.
- **Living review** pathway (watched search → ranked screening →
  re-run meta, influence via leave-one-out).
- **Funding & collaborator finder** (OpenAlex awards, CC0).
- **Preprint status + public peer reviews** (Europe PMC).
- **Arabic references** — transliteration + [English translation], APA.
- **ORCID & portfolio** — public works import, research CV export.
Skip list honoured: no AI peer review of others' work (NIH
confidentiality), no Bayesian network, no generated poster images.

### Learning module
Five tabs: **learning path** (Masterguide five parts mapped to modules
with practical tasks — chapter map only, no copyrighted text),
**books & courses** (open-licence library: Pathway to Publishing CC BY,
Penrose & Katz, BCcampus, Stanford Writing in the Sciences, Rising
Scholars/AuthorAID; NC items must stay outside any paywall),
**SR Sprint** (12 graded tasks mirroring the 500 EGP competitor course,
portfolio summary), **checklists & forms** (proposal/manuscript/SR
checklists, informed-consent generator), **illustration cards**
(8 original SVG teaching infographics, downloadable).
Plus ease pack: voice-ask home button, guided wizard, Arabic interface
toggle (partial RTL), example project, share-target, BETA badges on
non-core tiles.

## 3. Decisions already made (do not relitigate)

- Keep React/Capacitor/Firebase; **no Next.js/Supabase rewrite, no
  Python stats service** (JS engine verified, offline, zero running cost).
- Sync: **Firestore one-document-per-item** + offline cache; Cloud
  Storage for datasets/PDFs/audio; IndexedDB on device.
- AI: server-side **paid** Gemini key before public use (free tier
  trains on prompts), Flash-Lite bulk / Flash drafting, shared summary
  cache by DOI/PMID, per-user quotas, token logs, own-key option.
- Payments: **Paymob web first** (2.75% + 3 EGP), Play Billing before
  paid Android (15%, no external pointing), Play merchant account in
  **Egypt** (Sudan not a merchant country), institutions by invoice,
  Paddle later. Originality sold as credits; human-voice editing, never
  "beat the detector".
- Voice: Gemini TTS main, Azure Neural backup, Kokoro offline English;
  **Edge TTS removed before any public release** (held only because
  current use is personal).
- Launch: core five modules, rest BETA-labelled; Play closed test
  **12 testers × 14 days** — start recruiting now.
- Licence discipline: MIT/Apache buildable; AGPL/GPL (Zotero, Khoj,
  RobotReviewer, JASP, WebPlotDigitizer) ideas only; Semantic Scholar
  attribution + no API resale (demote behind OpenAlex/PubMed before
  charging); Masterguide ©2026 — partnership/licence needed, no copying.

## 4. Known limits / simplifications (honest list)

- Not deployed; no accounts/sync/payments/analytics/push yet;
  localStorage ~5 MB ceiling; debug-signed APK.
- API-key setup is the #1 adoption killer → server-side AI is Phase 2.
- Arabic UI partial (Home + tiles; inner screens English-first).
- Journal finder OA-only; no acceptance-rate/CiteScore data exists publicly.
- Verifier compares year/pages/title (authors/journal/volume not yet
  field-compared); retraction notice types not separated.
- Evidence table: single-sentence passages, no PDF page numbers yet.
- DTA univariate (no bivariate/HSROC); network fixed-effect frequentist
  (no Bayesian, no inconsistency model); TSA simplified boundaries.
- Similarity report sees only provided sources — commercial checkers
  with bigger corpora will report higher; stated on the report.
- Golden sets + published precision/recall and prompt-injection fixture
  (second developer) not yet built.

## 5. Go-live (owner steps, then one push)

1. Create GitHub repo **`easy-research-assistant`**.
2. Create Firebase project **`easy-research-assistant`** (Hosting on;
   service-account JSON → repo secret `FIREBASE_SERVICE_ACCOUNT`).
3. Paste `.github/workflows/deploy.yml` from the tree (GitHub App
   cannot push workflow files).
Then: push tree → web at `easy-research-assistant.web.app`, APK at
`releases/latest/download/easy-research.apk` (direct link).

## 6. Roadmap after go-live

- **Phase A:** Auth + Firestore sync, server AI proxy + quotas + App
  Check + budget alert, full Arabic RTL, Analytics/Crashlytics.
- **Phase B:** freemium (Egypt 149 EGP/mo proposed; consider one-time
  "Sprint" bundle vs the 500 EGP course anchor), Paymob + Play Billing,
  commercial TTS, signed AAB, Play release.
- **Phase C:** supervisor mode, dual screening with kappa, local journal
  database, Arabic writing assistant, institutional licences,
  Masterguide partnership, golden-set trust metrics.

## 7. Competitive notes gathered

- **Meta-Analysis Accelerator** (Abbas et al.; CVIR Q2 paper Dec 2026):
  deep meta-only tool; we now match its five types and exceed on
  lifecycle. Their proof style (publish with the tool) is worth copying.
- **Systematic Review Sprint** (Dr Peter Atef, 500 EGP): sells portfolio/
  team entry in Egyptian Arabic; our SR Sprint pathway mirrors the skills.
- **ASCollab** (NeurIPS 2026): diversity > identical agents; council built.
- Lifecycle competitors (Elicit, Consensus, Scite, Covidence, Rayyan,
  RevMan, OpenEvidence): none covers the whole lifecycle; none serves
  Arabic medicine.
