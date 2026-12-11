# Easy Research Assistant — Developer Brief

**Prepared:** 11 December 2026 · **Owner:** Dr Qusay Eltayeb (Easy)
**Purpose of this document:** a complete summary of what has been built so far,
the technology behind it, what is still missing, and where a developer can
enhance it — for consultation before further investment.

---

## 1. What the product is

A web + Android app that helps doctors and researchers through the **entire
research lifecycle in one place**: clinical questions → literature review →
proposal → data collection → statistical analysis → meta-analysis →
manuscript editing → journal selection → submission tracking. It also turns
papers into a two-host podcast.

**Target user:** Arabic-speaking doctors/researchers (Egypt, Sudan, Gulf),
many with poor English writing skills and poor familiarity with AI/apps.
**Business goal:** personal tool first, then paid freemium product
(Egypt-first pricing ~149 EGP/month, international ~$7/month), later
institutional licences. Full business plan: `PLAN.md`.

**Key differentiators vs competitors** (Elicit, Consensus, Scite, SciSpace,
Paperpal, Covidence, Rayyan, OpenEvidence — each covers one stage and
charges $12–49/month):
- Whole lifecycle in one phone app; no competitor covers all stages.
- Arabic-first (voice input in Arabic, Arabic interface toggle, RTL).
- Publishing intelligence for low-income countries: journal search sorted by
  quality / article-processing charge (APC) / **fee-waiver availability**.
- Price in EGP with local payment (planned), not a dollar card subscription.

---

## 2. Current status (honest)

| Item | Status |
|---|---|
| App code | **Complete Phase 0/1 feature set**, in local tree `~/easy-research` |
| Automated tests | **40/40 passing** (statistics verified against R/hand calculations) |
| Production build | Clean |
| Live deployment | **NOT yet live.** Awaiting owner: create GitHub repo `easy-research-assistant`, create Firebase project `easy-research-assistant` (Hosting + service-account secret), paste the prepared CI workflow. Then it deploys to `easy-research-assistant.web.app` + Android APK via GitHub Releases |
| Users / accounts | None yet — single-user, all data on-device |
| AI | User's **own Gemini API key**, entered in Settings, called directly from the device. No server yet |

**This is the most important fact for the developer:** everything below runs
client-side. There is no backend, no database, no authentication, no
multi-user support yet. That was deliberate (personal MVP), and the
architecture was kept ready for a backend (see §6).

---

## 3. Technology stack

- **Frontend:** React 18, Vite 7, Tailwind CSS 3.4, lucide-react icons,
  react-router-dom 7 (HashRouter — works on static hosting and in WebView).
- **Mobile:** Capacitor 7 (Android; app id `com.easy.research`).
  Plugins: filesystem + share (save files to Documents/EasyResearch).
- **Hosting (prepared):** Firebase Hosting; GitHub Actions workflow builds
  web + Android debug APK and publishes both on every push to `main`.
- **Storage:** browser `localStorage` via a tiny store abstraction
  (`src/lib/store.js`, keys prefixed `era:`). All user data lives on-device:
  settings, library, projects, datasets, proposals, submissions, podcasts.
- **Design:** deep academic navy + gold, Tajawal font, card UI, floating
  pill bottom navigation, Arabic labels beside English, RTL toggle.
- **Notable libraries:** Citation.js (CSL journal styles, lazy-loaded),
  SheetJS/xlsx (Excel import/export), pdfjs-dist (PDF text extraction),
  fflate (own .docx writer), edge-tts-universal (free neural voices),
  kokoro-js (on-device English TTS, lazy-loaded ~90 MB model).
- **Own-written engines (no library):** statistics engine, meta-analysis
  engine, SPSS .sav parser, citation formatter, originality checker,
  screening active-learning ranker, readiness scanner, DOCX writer.

### External APIs used (all keyless/free except Gemini)
| Service | Used for |
|---|---|
| Google Gemini (user's key) | All AI: summaries, reviews, editing, appraisal, podcast scripts + Gemini TTS voices, embeddings |
| PubMed E-utilities | Literature + clinical search, identifier lookup |
| Semantic Scholar | Search, related papers, citation network |
| OpenAlex | Retraction check, open-access PDF links, journal quality signals |
| Europe PMC | Open-access full text |
| DOAJ | Journal finder: APC prices, fee waivers, time-to-publish |
| Microsoft Edge TTS (unofficial) | 322 free voices incl. Egyptian Arabic — personal use only, must be replaced before commercial launch |

**Ground rule in every AI prompt:** never invent a reference, number, or
finding; work only from fetched/pasted material; mark gaps instead of
guessing. This is the product's trust position vs ChatGPT.

---

## 4. Features built, module by module

### Home / ease of use (for doctors with poor app skills)
- Big **«اسأل سؤالك» voice button** (Arabic speech recognition → clinical Q&A).
- **«ابدأ بحثي» guided wizard**: one decision per screen, routes to the
  right module.
- **Arabic interface toggle** (RTL, Arabic-first tiles).
- Loadable **example project** so no screen starts empty.
- Watched-search alerts card (new papers since last check).

### Clinical Q&A (daily-use hook, OpenEvidence-style)
Ask in Arabic/English by voice or text → PubMed search → AI answer grounded
only in fetched papers: bottom line, cited evidence, strength grading,
cautions. NICE/WHO guideline links. Paper cards with save/cite/summary.

### Literature
PubMed + Semantic Scholar search; AI search-strategy builder (MeSH query,
Scholar query, keywords); **deep review** (topic → sub-questions → search →
synthesis → self-verification); watch-this-search alerts; per-paper: save,
cite, AI summary, related papers (citation network), free-PDF finder,
open-access full text with listen button, retraction badge.

### Library & review
Projects; tags/notes/filter; BibTeX/RIS import & export; retraction check
for whole library; multi-seed citation network; **synthesis matrix**
(Author/Year | Theory | Methodology | Findings | Limitations + themes,
agreements, disagreements, gap); thematic outline with expert-perspective
questions; full literature-review draft with self-verification loop;
ask-your-sources Q&A citing every claim; find-contradictions; hybrid
keyword + meaning (embeddings) search.

### Screening (systematic reviews, ASReview-style)
Load ≤100 PubMed records or paste BibTeX/RIS; include/exclude decisions
re-rank the queue by active learning; stopping advice; save included as
project; export screening log.

### Citation studio
DOI/PMID/manual entry → APA 7, Vancouver, AMA, Harvard, MLA + **CSL journal
styles** (Lancet, BMJ, JAMA, NEJM, Nature, Pediatrics, Cochrane…);
in-text citations; BibTeX; full bibliography.

### Writing studio
Human-voice academic editing with AI-likeness score before/after (sold as
editing for non-native speakers, never "beat the detector"); critical
appraisal with PICO and quote-backed judgements; **originality self-check**
(exact-phrase matching vs library/pasted source, meaning-level similarity
via embeddings, quoted-phrase web searches) — honestly labelled self-check,
not a Turnitin verdict.

### Proposal
Four templates (thesis, systematic-review protocol PRISMA-P, clinical
SPIRIT-lite, grant) with section hints, word targets, compliance meters;
PICO builder; AI section drafting grounded in library with [cite]/[DECIDE]
placeholders; question refiner + FINER check; methodology advisor; gap
finder; **real sample-size calculator** (Cochran, two proportions, two
means, dropout); timeline + budget builders; enhance-existing-proposal mode
(section detector → peer-reviewer critique with scores → strengthened
rewrite); document assembly with auto-references; **"Start the research"**
creates project, watch, tasks, and data-collection file.

### Data collection
Survey form builder (text/number/date/choice/Likert, validation); phone
data entry with search/edit/delete; summary statistics; **import Excel
(.xlsx/.xls), CSV, and SPSS (.sav)** — own browser-native SPSS parser
(value labels become options); export CSV / Excel / SPSS syntax bridge.
Dataset can be generated from proposal variables.

### Analysis (own statistics engine, verified vs R)
Suggested analysis plan (rule-based routing parametric vs rank-based + AI
methods text); data-quality audit with score (missingness, duplicates,
outliers, straight-lining…); cleaning operations with undo + audit log;
descriptives + normality; t-tests, Mann–Whitney, Wilcoxon, ANOVA,
Kruskal–Wallis, chi-square, Fisher, OR/RR/NNT, McNemar, correlations,
linear + logistic regression, Cronbach's alpha, ROC, diagnostic accuracy,
Kaplan–Meier + log-rank. Effect sizes + 95% CIs throughout; AI
interpretation of results.

### Meta-analysis & systematic review
OR/RR/MD/SMD/generic pooling, fixed + DerSimonian–Laird random effects,
Q/I²/τ², prediction interval, Egger test, leave-one-out; **forest plot +
funnel plot**; **PRISMA 2020 flow generator**; risk-of-bias forms
(RoB 2, ROBINS-I, Newcastle–Ottawa) with traffic-light summary; **GRADE**
summary-of-findings with auto certainty; AI data-extraction pre-fill.

### Publishing
Journal finder from keywords **or pasted abstract** (match % per journal):
DOAJ vetted open-access journals with real APC, fee-waiver flags,
weeks-to-publish, quality score from citation signals; sort by **quality /
free & cheapest / waiver first / fastest**; side-by-side compare;
suggested reviewers from the user's library; predatory caution flags;
"where your field publishes" from library journals.
Manuscript tools: **readiness scan /100** with desk-reject risks,
uncited-claim flags, DOI reference verification (retracted flagged),
statistics-wording check (p-value contradictions), AI editor review,
English polish, structured abstract + titles + MeSH keywords, reporting
checklists (STROBE/CONSORT/PRISMA/CARE/SPIRIT), double-blind anonymiser,
highlights + graphical-abstract brief + AI-use disclosure,
author-guidelines compliance check, cover letter, **fee-waiver request
letter**, response-to-reviewers drafter. Submission tracker with statuses.

### Case report, PDF chat, Thesis
Guided CARE case-report builder → draft → Word → journal finder.
Chat-with-PDF (on-device text extraction, quoted grounded answers).
Thesis formatter (title page/abstract/contents/chapters/references →
formatted Word document). Own **.docx writer** used across modules.

### Podcast
Pick library papers or paste text → AI two-host dialogue script (editable)
→ voiced audio, English/Arabic, 3/5/8 minutes, save to device + share.
Three voice engines: Gemini TTS (30 voices, direction steering),
Microsoft Edge neural voices (322, free, unofficial endpoint),
Kokoro on-device English (offline after one-time model download).

---

## 5. What is deliberately NOT built yet (known gaps)

1. **No backend/accounts/sync** — data is per-device; losing the phone
   loses the library. Biggest structural gap.
2. **API-key friction** — users must get and paste a Gemini key. This is
   the #1 adoption killer for the target audience; needs server-side AI.
3. **No payments** — no Play Billing, Paymob/Fawry, or Paddle integration.
4. **No collaboration** — no supervisor sharing, comments, or dual
   screening with inter-rater agreement (Cohen's kappa).
5. **Arabic UI is partial** — Home/tiles/wizard Arabic; inner module
   screens still English-first.
6. **Subscription (non-OA) journals** are not in the journal finder
   (DOAJ covers open access only, where APC/waiver data exists).
7. **No acceptance-rate / CiteScore data** (not publicly available).
8. **Plagiarism ceiling** — self-check only; no Turnitin-scale corpus
   exists for independents. Positioned honestly.
9. **Edge TTS is an unofficial endpoint** — fine personally, must be
   replaced (Azure/Google TTS or Gemini) before charging money.
10. **Android APK is debug-signed** in the prepared workflow; Play release
    needs a proper keystore, closed test (12 testers × 14 days), listing.
11. No analytics, crash reporting, push notifications, or admin panel.
12. Large datasets: localStorage limits (~5 MB) cap library/dataset size.

## 6. Architecture notes for the developer

- `src/lib/store.js` is the single data layer — sync/accounts can be added
  behind the same API without touching pages.
- `src/lib/ai.js` holds every AI prompt as a function — moving AI behind a
  cloud function (with per-user quotas) means changing one file's transport.
- Pure engines (`stats.js`, `meta.js`, `spss.js`, `citations.js`,
  `screening.js`, `readiness.js`, `publishing*.js`) are framework-free and
  unit-tested — safe to reuse server-side or in another client.
- Heavy dependencies are lazy-loaded (Citation.js, Kokoro, pdf.js) to keep
  first load small for low-end phones and slow connections.
- Owner's existing stack to reuse: Firebase (Auth, Firestore/RTDB, Cloud
  Functions), Capacitor, GitHub Actions → Firebase Hosting + APK releases.
  He already runs several production apps this way (Easy Pedia, The
  Disciplined, child-health monitor).

## 7. Enhancement roadmap (recommended order)

**Phase A — go live + remove friction (highest value)**
1. Deploy as prepared (repo + Firebase project + workflow).
2. Firebase Auth (Google + email) and cloud sync of the store.
3. Server-side AI proxy (Cloud Function) with per-user daily quotas —
   removes API-key setup; owner's key never serves the public.
4. Full Arabic RTL interface; Arabic onboarding video inside the app.

**Phase B — paid launch**
5. Freemium gates (free: search, 20 saved, citation studio, 5 AI/day;
   Pro: everything) + Play Billing + Paymob/Fawry (Egypt) + Paddle (intl).
6. Replace Edge TTS with a commercial-safe voice API for paying users.
7. Play Store release: signed AAB, closed test, listing, privacy policy.
8. Analytics + crash reporting; admin view of usage/quotas.

**Phase C — moat**
9. Supervisor mode: share project, comment, track student progress.
10. Curated Egyptian/Sudanese/Arab journal database with local APC/waiver
    knowledge; university thesis templates per institution.
11. Dual screening with kappa; data-extraction collaboration.
12. Arabic research-writing assistant (write in Arabic → academic English).
13. Journal-fit predictor trained on acceptance outcomes from the tracker.
14. Institutional licences: department dashboards, seat management, SSO.

**Technical debt to watch:** localStorage size limits (move datasets to
IndexedDB/Firestore), bundle size as modules grow (route-level code
splitting), API rate limits (OpenAlex/Semantic Scholar keyless tiers),
and Gemini model churn (model names are centralised in `ai.js`).

## 8. Questions for the developer consultation

1. Backend choice: stay Firebase-only, or add a small API server for AI
   proxy + quotas + payments webhooks?
2. Sync model: Firestore documents per user vs RTDB JSON mirror (owner's
   other apps use RTDB mirror successfully)?
3. AI cost control: quota design, caching of summaries, cheaper model
   routing for simple tasks?
4. Payments: Play Billing first vs Paymob/Fawry first for Egypt?
5. Voice: which commercial TTS gives natural Egyptian Arabic at viable cost?
6. What would you rebuild vs keep, given the single-file-per-module
   structure and the tested pure engines?
