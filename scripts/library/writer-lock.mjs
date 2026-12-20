// Library v2: the writer lock.
//
// The shard legs are serialised by a GitHub job-level concurrency group, and that is
// the safety property the whole per-shard design rests on: if two legs ever wrote the
// corpus at once the failure would be a corrupted library, not a slow one. GitHub's
// group is documented to hold, but a guarantee that fails silently is not a guarantee,
// so this puts a second, visible one underneath it (main, 20 Dec 2026: make it loud
// rather than silent if a leg finds the group already held).
//
// The lock is a Firestore document claimed with an exists:false precondition, which
// Firestore refuses to create twice. A leg that cannot claim it says so in capitals
// and exits non-zero, which turns the job red rather than letting it write.
//
// A leg that dies leaves the lock behind. A lock older than STALE_MINUTES is taken
// over, loudly, because the alternative - a library that cannot be built until
// somebody deletes a document by hand - is worse than a lock that can go stale.
//
//   FIREBASE_SA=... LIBRARY_ID=child-core-v2 node scripts/library/writer-lock.mjs acquire
//   ... node scripts/library/writer-lock.mjs release
import { call, PROJECT } from './gcp.mjs';

const LIBRARY = process.env.LIBRARY_ID || 'child-core-v2';
const LOCK = `libraries/${LIBRARY}-writer`;
const STALE_MINUTES = Number(process.env.LOCK_STALE_MINUTES || 90);
const WHO = `${process.env.GITHUB_RUN_ID || 'local'}/${process.env.GITHUB_JOB || 'job'}`;
const mode = process.argv[2] || '';
const name = `projects/${PROJECT}/databases/(default)/documents/${LOCK}`;
const log = (...a) => console.log(...a);

if (mode === 'acquire') {
  const now = new Date();
  const r = await call('POST', '/documents:commit', {
    writes: [{
      update: { name, fields: { holder: { stringValue: WHO }, at: { timestampValue: now.toISOString() } } },
      currentDocument: { exists: false },
    }],
  });
  if (r.ok) { log(`writer lock claimed by ${WHO}.`); process.exit(0); }

  // Held. Is it stale?
  const held = await call('GET', `/documents/${LOCK}`);
  const at = held.ok ? held.j.fields?.at?.timestampValue : null;
  const holder = held.ok ? held.j.fields?.holder?.stringValue : 'unknown';
  const ageMin = at ? Math.round((Date.now() - Date.parse(at)) / 60000) : null;
  if (ageMin !== null && ageMin < STALE_MINUTES) {
    log('WRITER LOCK IS HELD: another leg is writing this library.');
    log(`  holder ${holder}, since ${at} (${ageMin} minutes ago; stale after ${STALE_MINUTES}).`);
    log('  NOT WRITING. Two legs on one corpus is a corrupted library, not a slow one.');
    process.exit(1);
  }
  log(`writer lock held by ${holder} since ${at} (${ageMin} minutes): stale, taking it over.`);
  const del = await call('POST', '/documents:commit', { writes: [{ delete: name }] });
  if (!del.ok) { log(`could not clear the stale lock: ${del.status} ${del.msg}. NOT WRITING.`); process.exit(1); }
  const again = await call('POST', '/documents:commit', {
    writes: [{ update: { name, fields: { holder: { stringValue: WHO }, at: { timestampValue: new Date().toISOString() }, tookOver: { stringValue: holder } } }, currentDocument: { exists: false } }],
  });
  if (!again.ok) { log('WRITER LOCK WAS TAKEN WHILE CLEARING IT. NOT WRITING.'); process.exit(1); }
  log(`writer lock taken over from ${holder}.`);
  process.exit(0);
}

if (mode === 'release') {
  const held = await call('GET', `/documents/${LOCK}`);
  const holder = held.ok ? held.j.fields?.holder?.stringValue : '';
  if (holder && holder !== WHO) { log(`not releasing: held by ${holder}, not ${WHO}.`); process.exit(0); }
  const r = await call('POST', '/documents:commit', { writes: [{ delete: name }] });
  log(r.ok ? 'writer lock released.' : `release failed: ${r.status} ${r.msg}`);
  process.exit(r.ok ? 0 : 1);
}

log('usage: writer-lock.mjs acquire|release');
process.exit(1);
