# Easy Research Assistant — gap study (2026-12-11)

Studied: OpenEvidence / Glass Health (clinical Q&A), Elicit / Consensus /
Scite / SciSpace (literature), Covidence / Rayyan / DistillerSR / ASReview /
RevMan / metafor (systematic review + meta-analysis), Research Gold and
Mettasensus (new all-in-one SR platforms), Paperpal / Trinka / Writefull
(editing), plus the earlier open-source study (Open Notebook, PaperQA2,
STORM, GPT Researcher, Local Citation Network).

## What we already cover
Literature search + strategy + deep review, library with retraction/OA/
full-text/citation-network, ASReview screening, citation studio with CSL
journal styles, writing studio (voice, appraisal, originality), proposal
builder + sample size, data collection (survey/Excel/SPSS), full statistics,
publishing (journal finder APC/waiver, readiness, editing, tracker),
two-host podcast in 3 engines. No single competitor covers this whole
lifecycle; each covers one stage (Elicit $49/mo, Covidence $339/yr/review,
Paperpal $12/mo, Scite $40/mo).

## Missing features, ranked by importance

### Tier 1 — completes the systematic-review promise
1. **Meta-analysis**: pooled OR/RR/MD/SMD, fixed + random effects
   (DerSimonian–Laird), heterogeneity I²/τ², forest plot, funnel plot +
   Egger test, subgroup + leave-one-out sensitivity. RevMan/metafor
   territory; our own stats engine can do it, verified against R.
2. **PRISMA 2020 flow diagram** generated from screening numbers.
3. **Risk-of-bias forms** (RoB 2 for RCTs, ROBINS-I, Newcastle–Ottawa)
   with traffic-light summary plot (robvis-style).
4. **GRADE summary-of-findings table** builder.
5. **Structured data-extraction forms** per included study, AI pre-fill
   from abstract/full text (Elicit/Covidence core feature).

### Tier 2 — daily-use hook and doctor-shaped tools
6. **Clinical Q&A (OpenEvidence-style)**: ask a clinical question in
   Arabic or English → cited answer from PubMed/guidelines with
   evidence strength. Research is occasional; clinical questions are
   daily — this is the retention engine and the Easy Pedia bridge.
7. **Case report builder (CARE)**: a case report is most doctors' first
   publication; guided form → manuscript → journal suggestions.
8. **PDF upload + chat with the paper** (SciSpace/NotebookLM parity;
   pdf.js already proven in Easy Pedia).
9. **Word (.docx) export** for manuscript/proposal/review — supervisors
   and journals live in Word; we currently export .md/.txt.
10. **Thesis formatter**: university templates (title page, TOC,
    headings, page numbers) — very large Egypt/Sudan demand.

### Tier 3 — platform
11. Accounts + sync + supervisor sharing/comments (Phase 1/2 plan).
12. Full Arabic RTL interface.
13. Guideline finder (NICE/WHO) beside literature search.
14. Collaboration: dual screening with Cohen's kappa (Rayyan/Covidence).

## How to be unique
- **Arabic-first medicine**: nobody serves Arabic-speaking doctors
  end-to-end; OpenEvidence is US-physician-only.
- **Whole lifecycle on one phone**: idea → proposal → data → analysis →
  meta-analysis → journal → submission. Competitors each own one stage.
- **Low-income-country publishing intelligence**: APC + waiver sorting,
  curated Egyptian/Sudanese/Arab journal list, waiver letters — no
  Western tool cares about this; it is our users' #1 barrier.
- **Voice in Arabic** in and out (ask by voice, listen as podcast).
- **Price in EGP** with Fawry/Paymob, not a $49 card subscription.
- **Supervisor mode**: supervisor sees student progress, comments —
  built for how Arab academia actually works.

## Ease of use for doctors with poor AI/app skills
The API-key setup is the #1 killer — server-side AI (Phase 2) removes it.
Until then, and permanently:
1. **One-question home**: one big microphone button — «اسأل سؤالك» —
   speak Arabic, the app routes to the right module automatically.
2. **Guided journey wizard**: «ابدأ بحثي» — one decision per screen,
   sensible defaults pre-chosen, progress bar, never a blank page.
3. **Arabic UI toggle (RTL)**, large type, icon + word on every button,
   tap any technical term for a one-line Arabic explanation.
4. **Preloaded example project** (e.g. zinc for diarrhoea) so no screen
   is ever empty or intimidating.
5. **Templates over blank pages** everywhere; examples inside fields.
6. **One-tap outputs**: WhatsApp share, PDF, Word — the formats doctors
   already use with supervisors.
7. **Low-data/offline reading** for hospital connectivity.
8. **2-minute Arabic video** inside the app showing the whole journey.

## Recommendation
Build Tier 1 (meta-analysis suite) + the ease-of-use pack (Arabic UI,
voice home, wizard, demo project) first: Tier 1 makes the product
complete for systematic reviews — the highest-value academic use case —
and the ease pack makes it usable by the doctors it is for. Clinical
Q&A next as the daily hook.
