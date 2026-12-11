# Easy Research Assistant

Literature review · citation · analysis · originality · human voice.
React web + Capacitor Android, one codebase. Phase 0 of the plan in
`PLAN.md` (kept with the project notes): a personal research
assistant that only cites papers it actually fetched — PubMed,
Semantic Scholar, Crossref — and never invents a reference or a
number.

## Go live (one-time, ~5 minutes)

1. **GitHub repo** — create `Gussaay/easy-research-assistant`
   (public or private). Musa pushes the code.
2. **Firebase project** — console.firebase.google.com → Add project
   → name it `easy-research-assistant` → in the project, enable
   **Hosting**. Then Project settings → Service accounts →
   Generate new private key, and add the JSON as a GitHub repo
   secret named `FIREBASE_SERVICE_ACCOUNT`
   (repo → Settings → Secrets and variables → Actions).
3. **Workflow** — paste `.github/workflows/deploy.yml` into the
   repo on GitHub (Musa's GitHub connection cannot push workflow
   files). Every push to `main` then tests, builds, deploys the web
   app to `easy-research-assistant.web.app`, and publishes the APK
   at `releases/latest/download/easy-research.apk`.
4. **Your AI key** — open the app → Settings → paste your Gemini
   key (free at aistudio.google.com). It stays on your device.

## Develop

```bash
npm install
npm run dev     # web
npm test        # citation + originality engines
npm run build   # production web build
```

Android: `npm run build && npx cap sync android`, or let CI build
the APK.
