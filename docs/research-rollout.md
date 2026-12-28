# Coordinated release: research protection and scientific correctness

This candidate combines the protection and scientific-correctness branches with a
per-account sync protocol fence. Do not merge the earlier protection or science
PRs separately into main: main pushes publish to production.

## Preflight (synthetic accounts only)
- Unit tests, route rendering, types and production web build.
- Firestore emulator on the demo project: existing access rules, legacy reads,
  queued legacy writes, stale pointer updates, chunk/backup deletes, deletion
  permit replay, two simultaneous writers, cross-account access and tombstones.
- Auth + Firestore emulator: signed-in phone-sized and desktop Chromium contexts,
  exact multi-chunk Arabic/English text, live save, offline edit and explicit
  deletion. These are browser sessions, not a native Android installation.
- Test consent with a synthetic prompt, including absence of consent, before
  relying on external AI. Never use real manuscripts or patient identifiers in QA.

## Before production approval
1. Record the current hosting version, ruleset, functions revision, APK signature
   and version; confirm a restricted, recoverable backup under the owner's
   existing authorised backup process. No bulk research data copy in this repo.
2. Test the actual signed Android upgrade (including OTA, existing account,
   local edits awaiting sync, sign out/in, and backup export); test desktop
   alongside it. Check the existing course, reader, and private service messages.
3. Notify researchers before the upgrade: save pending edits and download their
   own backups, then update all devices. Older clients can still read, but after
   a newer client activates the account fence they cannot write research records.
   They should not uninstall or clear storage to resolve a failed sync.
4. Release the combined candidate once, in an agreed maintenance window. Verify
   the backend prerequisites, consent smoke test, signed APK, and live manifests.
   While the new consent-protected backend is live but the client is old, AI
   requests may be refused until the client updates; do not weaken consent.
5. Re-run signed-in synthetic acceptance checks after the release. Verify service
   messaging, course reader/progress, consent and stats result reproducibility.
   Watch failures and stop further rollout on any lost data or permission error.

## Recovery
The marker is permanent for a client and lives outside the legacy store. Do not
rollback by removing security rules or markers, or expose accounts to the old writer.
If release fails before clients are published, old clients can still use accounts
that have not activated the fence; the new consent gate may reject their AI calls.
Repair forward with a protocol-compatible build. A rollback of UI features must
retain the sync adapter, matching rules, and AI consent gate. Preserve originals,
current pointers and their backups; no blind restore or mass deletion. Escalate
individual recovery only after verifying owner, exact generation and scope.

## Independent research-agent backend
The deployed agent is built from the separate research-agent branch, not main.
The existing private Phase 1 library contains 46,318 papers and 1,130,022 passages.
The main branch's older go-live artifact is expired and must never be used to
overwrite the live agent. Release its separate consent-patch PR against the
research-agent branch first, in the same approved maintenance window, with the
existing private corpus tag and index-guard checks unchanged; the main release
blocks publishing if the agent consent smoke fails. Never upload private corpus
materials to the public code repository. No corpus migration is needed.
