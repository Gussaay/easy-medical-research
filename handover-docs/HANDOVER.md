# Developer handover — Easy Research Assistant

Complete source + documentation. Start with FINAL-SUMMARY.md, then
DEVELOPER-BRIEF.md, PLAN.md, GAP-STUDY.md, OPEN-SOURCE-STUDY.md.

## Run locally
npm install --ignore-scripts --no-bin-links --legacy-peer-deps
npm test            # 63 tests
npm run dev         # or: node node_modules/vite/bin/vite.js build

## Go live (owner steps first)
1. Create GitHub repo `easy-research-assistant`
2. Create Firebase project `easy-research-assistant` (Hosting on,
   service-account JSON -> repo secret FIREBASE_SERVICE_ACCOUNT)
3. Paste .github/workflows/deploy.yml (included) into the repo
Then push main: web deploy + Android APK release run automatically.

## Architecture
- src/pages/   26 pages (routes in src/App.jsx, lazy-loaded)
- src/lib/     pure tested engines (stats, meta, verifier, evidence,
               screening, citations, originality, spss parser, docx...)
               + ai.js (single Gemini transport) + sources.js (keyless APIs)
- src/components/ ui.jsx + round2/round2b sections
- State: localStorage store era:<key> (src/lib/store.js) — swap for
  Firestore per-item sync behind the same API.
- Design: navy/gold, Tajawal, motions in src/index.css,
  logo public/logo.png, council avatars public/avatars/.

## Rules that must not break
- Never invent a reference/number/finding (every AI prompt).
- No AI-detection score, no plagiarism verdict, no complete-search claim.
- Edge TTS (unofficial) removed before public release.
- AGPL/GPL projects: ideas only, never ship their code.
- NC-licensed learning content stays outside any paywall.
- Masterguide (c)2026: no copying without licence.
