# Easy Research Assistant — the plan, from scratch to maximum

*Written 2026-12-10 at Easy's request: the way forward from zero to the
maximum level reachable — first for his own research, then as a
product that earns. Build paused until he approves this plan.*

---

## 1. What this product really is

Five tools researchers already pay for separately, in one calm app:

| Tool | What people pay today (approx.) | Our version |
|---|---|---|
| Literature search + AI summaries (Elicit, Consensus, SciSpace) | $12/mo | Semantic Scholar + PubMed search, AI summary & appraisal per paper |
| Citation manager (EndNote, Mendeley, Zotero) | $0–165/yr | DOI/PMID → APA, Vancouver, AMA, Harvard, MLA, BibTeX; bibliography builder |
| Critical analysis (Scite, Elicit) | $20/mo | PICO extraction, strengths/limitations, evidence tables, compare papers |
| Plagiarism check (Turnitin / iThenticate) | institutional only | Originality self-check vs your library + distinctive-phrase web checks + paraphrase help |
| Human-voice rewriting (QuillBot, Paperpal, Grammarly) | $10–25/mo | Rewrite to natural academic English (or Arabic), AI-likeness self-score before/after |

Nobody sells all five together for the Arabic-speaking medical world.
That gap is the business.

## 2. Your unfair advantages (why you, why now)

1. **You are the customer.** Paediatric specialist, MRCPCH world,
   writing and reviewing research in a second language. Every feature
   gets tested on real work — yours.
2. **You already have distribution.** Easy Pedia's audience (medical
   students, MRCPCH candidates), the child health programme network,
   and your reels. Competitors pay for users; yours arrive free.
3. **Arabic + medicine is unserved.** Elicit/Consensus/Scite are
   English-only, general-science, priced for the US. A tool that
   understands Arabic researchers writing English papers — and
   Sudanese/Egyptian university thesis formats — has no direct rival.
4. **Your stack is already paid for.** React + Capacitor + Firebase,
   the Easy Pedia AI cloud function pattern, Play closed-test
   experience from The Disciplined plan. Marginal cost of building:
   near zero.
5. **Trust.** "Dr Qusay Eltayeb" on the product means something in
   your niche that a faceless SaaS cannot buy.

## 3. The maximum level — what "maximum" honestly looks like

Not "beat Elicit globally" — they have venture money and a head
start. Your realistic maximum is bigger than it sounds:

> **The default research assistant for Arabic-speaking medical
> academia** — every postgraduate, resident and lecturer in Egypt,
> Sudan, Saudi, Jordan, Iraq and the diaspora who writes a thesis,
> a case report or a paper opens Easy Research first.

At that level the product is: literature search across PubMed +
Semantic Scholar with Arabic query help, a personal library with
PDFs, evidence tables and literature-review drafting with real
citations, thesis templates per university, supervisor sharing,
originality self-check before submission, human-voice polish in
English *and* Arabic, journal finder, and department licences sold
to universities and training programmes. A solo/small-team product
at that level earns a strong six figures a year (see §7) and is an
acquisition target for regional edtech. Seven figures needs the
institutional arm and a small team — possible, not promised.

## 4. The way forward, phase by phase

### Phase 0 — Personal MVP (days, cost ≈ 0) ← build already started
The five modules working for you alone: search (Semantic Scholar +
PubMed), save to projects, AI summary/appraisal, citation studio,
evidence table + literature-review draft, originality self-check,
human-voice editor. Your own Gemini key in Settings (like The
Disciplined), everything stored on-device. Web + Android from one
codebase.
*Already done before this plan: project scaffold, citation engine
(5 styles + BibTeX) with tests, originality engine (similarity,
distinctive phrases, AI-likeness) with tests, literature API layer.*
**Exit test:** you use it for one real task — a literature search or
a draft — and it saves you an hour.

### Phase 1 — Personal power tool (2–4 weeks of evenings)
What makes it *your* daily instrument: PDF library (upload, read,
highlight), reference import (BibTeX/RIS from Zotero/Mendeley),
projects with notes, Firebase sync across phone/web, Arabic UI
toggle, export to Word. Still free, still just you.
**Exit test:** you stop opening the other tools.

### Phase 2 — Closed beta with your audience (1 month, cost ≈ $25)
Invite 30–100 people from Easy Pedia and colleagues. Free, with a
feedback button and a waitlist page. Server-side AI through a cloud
function (the Easy Pedia `aiStudy` pattern) so beta users need no
key — with per-user daily quotas from day one. Google Play closed
test (12 testers × 14 days) runs in parallel — the same gate as The
Disciplined's paid plan, so one closed test can carry both apps'
learning.
**Exit test:** 10+ people use it weekly without you reminding them,
and at least 5 say they'd pay.

### Phase 3 — Paid public v1 (the money switch)
Freemium, Egypt/Arab-first pricing, web + Android:
- **Free:** search, 20 saved papers, citation studio, 5 AI actions/day.
- **Pro:** unlimited library/projects, evidence tables, literature
  drafts, originality + human voice unlimited, PDF library, sync.
- **Price:** Egypt **149 EGP/mo · 1,199/yr**; international
  **$7/mo · $59/yr** (under Elicit/Consensus/QuillBot, far under
  Paperpal). Student discount via university email later.
- **Payments:** Play Billing on Android; web via Paymob/Fawry for
  Egypt + Paddle/Stripe internationally (Paddle handles tax/VAT —
  important for a solo seller).
- **Costs:** Play $25 once, domain ~$12/yr, Firebase ≈ $0–25/mo at
  this scale, AI ≈ $0.05–0.20 per active user per month on
  Flash-class models (see §7 — margins are fat).
**Exit test:** first 100 paying subscribers.

### Phase 4 — The moat (months 3–9)
Features competitors won't copy for this niche:
- **Arabic research writing**: draft in Arabic → academic English;
  human-voice polish for Arabic papers too.
- **Thesis templates**: Sudanese/Egyptian/Gulf university formats
  (title page, chapter structure, reference style per faculty).
- **Supervisor mode**: share a project, comments on drafts.
- **Journal finder**: match abstract → suitable journals, impact,
  fees, turnaround, predatory-journal warning.
- **Submission checker**: word count, structure, reference-style
  audit of a whole manuscript before you send it.
**Exit test:** users describe it as "made for us", not "another AI tool".

### Phase 5 — Institutions (months 6–18)
Departments, faculties, training programmes (your child health
network is the first door): site licences ($2,000–5,000/yr per
department), admin seats, usage reports, originality reports a
supervisor can file. This is where revenue stops depending on
individual wallets in a hard-currency-poor region.
**Exit test:** first signed department.

### Phase 6 — Maximum (year 2+)
Regional category leader; small team (support + one developer);
conference presence; partnerships with medical societies; optional
API for universities. Acquisition optionality opens. You decide
then whether to scale, hold as a cash-flow asset, or sell.

## 5. Honest limits — read before building

1. **Plagiarism checking has a ceiling.** Turnitin's power is its
   corpus (billions of student papers + publisher content) — no
   independent app can match it, and iThenticate licensing is
   institutional and expensive. Our honest product: *originality
   self-check* — verbatim overlap vs your library and any source
   you paste (exact passages shown), one-tap quoted-phrase searches
   of the open web, and paraphrase-with-citation help. Positioned
   as "check yourself before your university checks you", this is
   genuinely useful and never overclaims. If Phase 5 lands, a
   corpus licence can be revisited with institutional money.
2. **"Not AI-written" is an arms race — sell the legitimate side.**
   Detectors are unreliable and improving; promising to "beat
   Turnitin AI" would be dishonest and a store-policy risk. The
   defensible product: *human-voice academic editing for
   non-native speakers* — your ideas, your citations, natural
   English. That is what Paperpal/Grammarly sell openly. Marketing
   stays on that line, always.
3. **Free ChatGPT is the real competitor.** The defence is workflow,
   not raw AI: real citations from real databases (ChatGPT invents
   references — ours never does, it only cites papers it fetched),
   library, evidence tables, thesis formats. Sell the system, not
   the chatbot.
4. **AI cost discipline.** Server-side keys + quotas from Phase 2;
   your personal key never serves the public (same rule as The
   Disciplined paid plan).
5. **Payment friction.** Egypt/Sudan cards are the bottleneck —
   hence Play Billing + Fawry/Paymob + annual plans pushed hard.

## 6. What it costs to run

| Item | Phase 0–1 | Phase 2–3 | Phase 4+ |
|---|---|---|---|
| Google Play console | — | $25 once | — |
| Domain | — | ~$12/yr | ~$12/yr |
| Firebase (hosting/functions/DB) | $0 | $0–25/mo | $25–150/mo |
| AI API (per active user) | your key | $0.05–0.20/mo | same, volume-discounted |
| Your time | evenings | evenings | part-time → team |

## 7. Money math (conservative, mixed Egypt/international)

Average revenue per paying user ≈ $4/mo blended (149 EGP Egypt,
$7 international, annual discounts). AI + infra ≈ $0.30/user/mo.
Gross margin ≈ 90%+.

| Paying users | Monthly revenue | Yearly | What it means |
|---|---|---|---|
| 100 | ~$400 | ~$4,800 | Covers all costs + a nice side income |
| 1,000 | ~$4,000 | ~$48,000 | A real second salary, solo-run |
| 5,000 | ~$20,000 | ~$240,000 | Small team, category leader in the niche |
| + 10 departments | +$2–4k/mo | +$24–48k | Institutional arm on top |

For scale: Egypt alone graduates tens of thousands of medical
postgraduates a year; 5,000 paying users is a small slice of the
Arabic medical world, not a fantasy — but it is earned over
2–3 years of Phase 4–5 work, not at launch.

## 8. Decisions that are yours

1. **Market order** — recommended: you → Easy Pedia audience →
   Egypt/Arab medical → global English. (Alternative: global-first,
   but then you fight Elicit on their field with no advantage.)
2. **Name** — "Easy Research Assistant" fits the Easy Pedia family;
   Arabic name for the store listing: «مساعد إيزي البحثي» or keep
   English-only branding.
3. **Free/paid split** — recommended above; the citation studio
   stays free forever (it's the hook that spreads).
4. **Go-live accounts** — only you can create: GitHub repo
   `easy-research-assistant` and Firebase project
   `easy-research-assistant` (2 minutes each), then I push and wire
   everything, and you paste one workflow file.

## 9. Immediate next step

Approve (or amend) this plan → I finish the Phase 0 build already
started → you create the repo + Firebase project → it goes live on
web, Android APK follows from the same code → you use it for real
research for two weeks → we judge Phase 1 from your actual use.
