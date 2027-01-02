# Research workspace consolidation

## What this branch changes

- The registered research workspace groups the existing route into four milestones: Proposal, Data or Studies, Manuscript, Submit & Publish. Canonical stage and step IDs remain unchanged, including existing deep links. Route settings remain in project settings. The current work screen has one primary route to the relevant tool, expandable detailed checklist, contextual learning and a compact suggestions entry. The four main service gates remain in place.
- Proposal work groups scientific components into four phases. A single explicit review action confirms the complete phase; incomplete phases may remain drafts without declaring them reviewed. Earlier dependency changes and edited decisions invalidate confirmation. Institutional guidance can be uploaded up front. Existing proposal import preserves original text and maps headings into the same project. Original unrecognized material is kept.
- Scientific suggestions use project-scoped, versioned local screening and user dispositions. The optional Council review is explicitly consented and cached by version. No hidden paid inference; no claim to consultant or ethics clearance. Previously available specialist controls remain discoverable.
- Shared project search uses DOI/PMID/title deduplication across PubMed and Europe PMC, source-specific progress, query cache/pagination and legal open-access in-app reading. Evidence checks and reading history are scoped. Existing private library and access controls are not migrated.
- Data imports require a mapping preview. Original source snapshots are preserved, existing edited forms are not overwritten, and analysis artifacts have a source version. Stale results cannot be inserted as current; proposed results are tracked changes in the manuscript.
- The canonical proposal section editor and manuscript editor share a tracked edit workflow and file export history. DOCX/PDF generation and retention are versioned. The browser can verify handoff to Downloads, not completion of the browser's write; Android uses existing native Documents/EasyResearch and file-open APIs. This is an in-app export/download ledger, not the operating-system DownloadManager or a persistent server job scheduler.
- Passwordless review links share only the explicitly previewed text snapshot. The isolated guest entry does not mount the full App or local project store; guest bearer tokens are randomly generated, stored hashed, expiring and revocable. Only comments and tracked edit proposals are written via a restricted server callable. Direct Firestore access is denied; author accepts or rejects against current document content. Reviewer names are self-declared, and possession of a link grants access to its snapshot. The existing offline review pack remains available.

## Release safety

1. Run the full automated suite and production build.
2. Verify isolated mobile and desktop workflow/browser fixtures, signed-in service gating, and the review backend in local emulators. Use invented examples or mocked lawful scholarly API responses only. No real patient data, private corpus mutation, or paid AI requests are needed.
3. Treat guest review as security-sensitive: deploy the new callable, restrictive rules and hosting route together. Keep registration and subscription gates intact; test invalid/revoked token, owner isolation, expiration and overlapping edit conflict. Existing projects must reopen without loss of progress or content. Confirm account/project deletion behavior and link management.
4. Verify actual Android hardware download/open/share and app update installation before claiming native-device success. Any background work here runs within the opened app; durable closed-app queueing requires an additional explicit server implementation. Existing AI-provider/usage limits remain unchanged.
5. Do not automatically merge, deploy, change pricing or provision extra paid infrastructure. Keep the release branch and prior production build available for rollback.

## Local verification (2 January 2027)

- Type check and production web build pass. The existing large-chunk bundler warning remains.
- Full automated suite: 1,702 tests passed, zero failures, at the integrated freeze.
- Browser QA: 390px phone and desktop project workflow, registered sign-in and three-day trial gate, verified companion chapter links, real sample ZIP and Word downloads, safe scoped navigation, old protocol link, manuscript version comparison, no uncaught errors. Synthetic account against local Firebase Auth/Firestore emulators.
- Targeted browser QA: versioned local suggestions and project separation; public evidence search and lawful in-app reading using mocked responses; explicit data import mapping and preserved snapshot; stale analysis blocked and tracked result insertion; actual proposal Word/PDF bytes and retained versions; passwordless selected-text reviewer snapshot, tracked feedback, revocation, no main account access from guest route; online and explicitly acknowledged offline project-delete handling.
- Review service tests: token scope/expiry/revocation, owner separation, size and rate bounds, decision conflicts and direct Firestore access denial in emulator. The deletion path is also tested with isolated service logic.

These are local synthetic checks. Native Android file handling and the deployed Firebase callable were not tested in production. No public deployment or new paid AI usage has been performed.
- Proposal-specific 390px browser tests passed: optional guideline uploaded/reviewed/saved, descriptive question framework, one phase confirmation, actual text-file proposal import into the same project with exact original and unmatched section preserved, fresh project creation without duplicates. Search pagination and restricted/open-text access also passed. The DOCX/PDF reader is reused; scanned images are not silently reconstructed.
