# Research storage recovery and canonical dry-run (wave 2)
 
## User workflow
Settings → **Your data** now exports account-owned research values from the
device's normal and large-value stores, stages them into logical records, and
verifies the conversion can reproduce the source JSON exactly. A version 2
backup carries an account-owner ID and SHA-256 integrity digest. It deliberately
excludes authentication, AI keys, permissions, settings, quotas, sync state,
tombstones, and unrelated application control data. It contains research
content and must be stored securely. Original uploaded Word/PDF and other
project-file blobs maintained in separate browser databases, Drive, or the
account file bucket are not included by this JSON export; download attachments
separately. A device-only file stored in the app's `deviceFiles` value is
included and remains device-only.

To recover:
1. Preview a backup. The owner, format, integrity, shape, stable record identity
   and round-trip are checked before any restore writes.
2. Review missing items, differences, and blocked deleted/orphan items. Current
   IDs and current list order are kept; missing IDs are appended. Choose
   individual differing records only if you intend to replace their contents.
   Incompatible shapes are not overwritten. Older backups are accepted only
   if the recorded owner matches, and unrecognised fields are skipped.
3. Download a rollback backup of the current work and ensure it is saved.
4. Confirm the reviewed restore. Local values, project list and tombstones
   are checked again against the preview. Normal local dirty tracking and the
   version-2 cloud publication fence remain in force. Restore does not create
   deletion notes or override file-home choices.
5. If necessary, preview the rollback backup and select the old changed records.
   Rollback restores their contents without deleting newly created records; it
   is not a destructive whole-account reset.

**Find previous account versions** reads available preceding generation pointers
for the current owner's research keys, then verifies the selected pointer and
all chunks. Available versions can be previewed or downloaded before any
restore. No protocol marker or pointer is written by these reads. For file
content, previous account versions are offered only when account file storage
is currently selected. A retired or damaged previous generation is reported
as unavailable; it is never silently replaced by a newer version. A generation
number is opaque, not a timestamp. There is one preceding version, not unlimited
history.

## Canonical logical record staging
The existing chunked Firestore wire format and sync protocol remain unchanged.
The local v2 export is an additive, reversible migration staging format:
- `groups`: original store key, shape (identified collection, known keyed map,
  or atomic value), and record count, including empty collections.
- `records`: original store key, stable record ID, position, and full original
  value. Numeric ID types, unknown research fields, Unicode content, and
  ordering are preserved. Duplicate IDs fail the dry-run rather than silently
  merging records. Structures without durable IDs stay atomic.
- Version, account owner, source and SHA-256 digest cover the complete payload.

The original stores remain the source of truth. This release performs no bulk
production migration, remote per-record writes, or source deletion. A future
online cutover requires a separate reviewed design for authorization rules,
dual-read/dual-write compatibility, tombstones, attachment coverage, conflict
resolution, retention, and rollout. Until then the logical package serves as
portable verified staging and rollback evidence.

## Verification
Run the focused tests with synthetic data:
```
node --test src/lib/researchRecovery.test.js src/lib/recoveryApp.test.js \
  src/lib/cloudgeneration.test.js src/lib/twowindows.test.js \
  src/lib/filehome.test.js src/lib/thesisStore.test.js
```
The emulator fixture `scripts/cloud-generation-emulator-test.mjs` also reads the
previous committed generation through the same protocol and tests current
pointer preservation, legacy-client fencing, account isolation and explicit
deletion. Run only on an isolated local Firestore emulator.

The SHA-256 digest detects accidental corruption; it is not a signature and
does not make an untrusted external file authentic. Backups include local
research data, not a guaranteed snapshot of all files on every device.
Account-level concurrent changes may still be merged by normal synchronization;
restoring a conflicting older record locally does not override a concurrent
newer record on another device automatically.
