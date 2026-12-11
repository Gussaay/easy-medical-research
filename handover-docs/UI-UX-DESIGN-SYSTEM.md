# Easy Research Assistant — UI/UX Design System

**Version:** 1.0 · **Date:** 11 December 2026 · **Status:** provisional,
applied in the current build (logo, council avatars, journey strip,
motions). This document is the contract for keeping it consistent.

**Design goal in one line:** a doctor with low tech experience opens the
app and knows the one next step — in Arabic or English — without training.

---

## 1. Principles

1. **One primary action per screen.** Everything else is secondary.
2. **Voice first.** The biggest button on Home is "اسأل سؤالك / Ask by
   voice". Typing is the fallback, never the requirement.
3. **Bilingual by default.** Arabic + English labels together on Home,
   journey steps, and primary actions; full RTL when Arabic is selected.
4. **Journey, not menu.** Research is shown as five numbered steps:
   Question → Literature → Analyse → Write → Publish. Modules hang off
   the journey; the user always knows where they are.
5. **Honest states.** BETA badges on non-core modules; coverage lines on
   checks; limitations stated in the UI, not hidden in docs.
6. **Thumb-first.** Minimum touch target 46px, primary actions in the
   lower half, floating pill bottom navigation.
7. **Calm motion.** Motion explains (entry, listening, success), never
   decorates. All animation respects `prefers-reduced-motion`.

## 2. Brand

- **Logo:** open book whose pages rise into an evidence curve ending in
  the gold forest-plot diamond. Navy ground, gold mark.
  Assets: `public/logo.png` (512), `public/icon-192.png`.
  Clear space = height of the diamond on all sides. Never recolor,
  stretch, or place on busy imagery. On light backgrounds use the navy
  rounded-square version as-is.
- **Voice:** warm, plain, professional. Arabic first for encouragement,
  English for technical terms doctors already use (meta-analysis, PICO).
  Never hype, never detector/plagiarism verdict language.

## 3. Color tokens

| Token | Value | Use |
|---|---|---|
| Navy 900 | `#0A2342` | Hero, headings, primary buttons |
| Navy 800 | `#12294A` | Primary button base, journey numbers |
| Navy 700 | `#1A3862` | Hover/pressed, links |
| Gold 400 | `#C9A86A` | Accent, focus ring, result highlights |
| Gold 300 | `#EBCB73` | Icons on navy |
| Gold 100 | `#F7EDD3` | Notice cards (add-key prompt) |
| Paper | `#FAF8F3` | App background |
| Ink | `#16233A` | Body text |
| Teal | `#0E7490` | Analysis/statistics accents |
| Plum | `#7A4A8C` | Writing/council accents |
| Rose | `#B8436B` | Clinical accents |
| Emerald | `#047857` | Success, de-identification |
| Amber | `#B45309` | Warnings, identifiers, cautions |
| Red | `#DC2626` | Recording, retracted, destructive |

Rules: navy + gold carry the brand; module colors are small doses
(icon chip backgrounds at 10% tint, never full cards). Text contrast
≥ 4.5:1. Gold is never body text on white.

## 4. Typography

- **Arabic:** Tajawal (400/500/700/800). **Latin:** Tajawal Latin or
  Inter. One family keeps bilingual lines harmonious.
- Scale: hero title 21px extrabold; page title 20px; card title 16–17px
  extrabold; body 15–16px; secondary 13px; eyebrow 12px uppercase
  tracking-wide. **Nothing below 11px, and 11px only for journey labels.**
- Numbers: tabular figures for statistics (`font-variant-numeric`).
- Line height 1.6 for AI/manuscript text (readable measure).

## 5. Layout

- Mobile-first, max content width ~640px centered on larger screens.
- Page padding 16px; card padding 16px; gap between cards 12–16px.
- Cards: white, radius **1.4rem**, soft two-layer shadow
  `0 1px 2px rgba(18,41,74,.05), 0 14px 34px -18px rgba(18,41,74,.30)`.
- Hero: navy gradient (160deg `#0B1C33 → #12294A → #1A3862`) with gold
  radial glow top-end, radius 1.6rem, logo left/start, stat chips
  (white/10, ring white/20), settings button top-end.
- Bottom navigation: floating pill, five destinations (Home,
  Literature, Library, Citation, Studio), filled capsule for active.
  Everything else is reached from Home tiles — do not grow the bar.
- Home order: hero → add-key notice (if no key) → voice + guided start
  (two large cards) → research journey strip → watched-search alerts →
  module tile grid (BETA badges) → footer notes.

## 6. Components

- **Buttons:** radius 1rem (2xl), min-height 46px, 15px bold.
  Primary = navy bg white text. Soft = navy-50 bg navy-800 text.
  Ghost = text only. Pressed: scale 0.98. Disabled: 50% opacity.
- **Inputs:** min-height 46px, radius 1rem, 16px text (prevents iOS
  zoom), border navy/15, focus border navy-500 + gold focus ring.
- **Chips:** pill, min-height 36px, white bg, navy/10 border;
  selected = navy bg white text.
- **Tiles (Home):** icon in tinted rounded square, title EN + Arabic,
  one-line tag, BETA badge top-end when non-core.
- **Paper card:** title, authors/year/journal, abstract toggle,
  actions row (Save, Cite, AI summary, Related, Free PDF, Full text),
  red RETRACTED badge when applicable.
- **Result card:** gold-tinted background for the headline result
  (pooled estimate, synthesis, verdict) — the eye lands there first.
- **Journey strip:** five numbered navy circles with gold numerals,
  EN label + Arabic label under each, connector line, each step a link.
- **Avatars:** council personas as circular portraits, gold ring,
  name + role chip in persona color.
  Assets: `public/avatars/{layla,omar,sara,karim}.png`.
- **States:** skeleton shimmer for loading lists; spinner only inside
  the button that triggered work; empty states explain the next action
  in one sentence; errors in plain language with the fix.

## 7. Motion

| Motion | Spec | Where |
|---|---|---|
| Card entry | fade-up 10px, 0.45s, cubic-bezier(.22,1,.36,1), stagger 50ms | Every page (`main > *`) |
| Logo pop | scale .92→1.03→1, 0.4s | Home hero |
| Voice pulse | gold ring expanding to 14px, 1.6s loop | While listening |
| Press | scale 0.98, 150ms | Buttons/cards |
| Skeleton | shimmer 1.4s linear | Loading placeholders |
| Success | pop-in + emerald check | Saved/completed actions |

No parallax, no autoplay video, no motion on data tables/plots.
`prefers-reduced-motion` disables all of it (already in CSS).

## 8. UX patterns for low-tech doctors

- **Guided wizard** ("ابدأ بحثي"): one decision per screen, big options,
  routes to the right module with the topic prefilled.
- **Example project** loader so the first screen is never empty.
- **Plain-language labels** with the technical term kept:
  "Meta-analysis · التحليل التلوي".
- **Confirm before destroy; undo where possible** (cleaning ops, deletes).
- **Nothing saved silently by AI:** proposals are reviewed first
  (Quick Add pattern, extraction confirmation, quote gate).
- **Offline/low-data:** core engines run on-device; lazy-loaded pages;
  main bundle ~50 KB; heavy engines (Kokoro, pdf.js) load on demand.
- **Accessibility:** 46px targets, focus-visible gold ring, labels on
  icon buttons, color never the only signal (badges carry text).

## 9. RTL & bilingual rules

- `dir=rtl` mirrors layout; directional icons flip (`.flip-rtl`),
  logos/avatars/plots do not.
- Mixed-direction lines: Arabic label + English term in one line is
  fine; numbers and DOIs stay LTR.
- Dates/numbers: Western digits in statistics; Arabic-Indic only in
  purely Arabic prose if the user prefers (future setting).

## 10. Do / Don't

**Do:** one primary action; gold for the result; Arabic encouragement;
state limits in UI; keep BETA honest; test on a Redmi-class phone.
**Don't:** dark-pattern urgency; AI-detection scores; plagiarism
verdicts; generated medical imagery in results; tiny grey text;
more than five bottom-nav items; copying competitor visual identity
(Tafra, Meta-Analysis Accelerator, Eagle Research) — principles only.

## 11. Implementation map (current build)

- Tokens/components/motions: `src/index.css`, `tailwind.config.js`
- Logo + journey + voice pulse: `src/pages/Home.jsx`
- Council avatars: `src/pages/Council.jsx`, `public/avatars/`
- Manifest icons: `public/manifest.webmanifest`
- Illustration cards (original SVG): `src/pages/Gallery.jsx`

## 12. Next design steps (proposed)

1. Full Arabic RTL for inner module screens (currently Home-first).
2. Dark mode variant (navy-charcoal + teal/gold) as a setting.
3. Onboarding: 3 screens (voice, journey, key) with council avatars.
4. Empty-state illustrations per module in the avatar style.
5. Print stylesheet for GRADE/Table 1/similarity report.
