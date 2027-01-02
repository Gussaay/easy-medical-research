// Passwordless document-scoped review. The only durable copy is the exact text
// the author previews. No project store, files, keys, or AI services are read.
import { createHash, randomBytes } from 'node:crypto';
import { assistantAccess } from './serviceAccessPolicy.js';

export const SHARE_LIMITS = Object.freeze({
  snapshotBytes: 350000, paragraphs: 600, paragraphChars: 12000,
  commentChars: 3000, reviewerChars: 100, titleChars: 240,
  linksPerOwner: 100, linksPerDay: 8, submissions: 200,
  guestReadsPerHour: 120, guestWritesPerHour: 50,
  expiryDays: [1, 3, 7, 14, 30],
});
const HOUR = 3600000;
const DAY = 24 * HOUR;
const tokenPattern = /^[a-f0-9]{64}$/;
const idPattern = /^[0-9a-zA-Z_-]{1,120}$/;
const docKeyPattern = /^[0-9a-zA-Z_:-]{1,160}$/;
const control = /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/;
const dispositions = ['accepted','rejected','imported','resolved'];

export class LinkError extends Error {
  constructor(code, message) { super(message); this.code = code; }
}
const fail = (code, msg) => { throw new LinkError(code, msg); };
const bad = (msg = 'Invalid review request.') => fail('invalid-argument', msg);
const unavailable = () => fail('not-found', 'This review link is unavailable. Ask the author for a new link.');
const denied = () => fail('permission-denied', 'This review belongs to another account or is unavailable.');
const limited = () => fail('resource-exhausted', 'The review limit was reached. Try again later or contact the author.');
const hash = x => createHash('sha256').update(x, 'utf8').digest('hex');
const plain = (value, max, { empty = false } = {}) => {
  if (typeof value !== 'string' || value.length > max || control.test(value) || (!empty && !value.trim())) bad('Invalid or oversized text.');
  return value;
};
const key = (value, pattern = idPattern) => {
  if (typeof value !== 'string' || !pattern.test(value)) bad();
  return value;
};
const active = profile => !!profile && (profile.status ?? 'active') === 'active';

export function cleanReviewSnapshot(data) {
  if (!data || !Array.isArray(data.paragraphs) || data.paragraphs.length < 1 || data.paragraphs.length > SHARE_LIMITS.paragraphs) bad('Choose a document with 1–600 paragraphs, or share a smaller excerpt.');
  const title = plain(data.title, SHARE_LIMITS.titleChars);
  const seen = new Set();
  const paragraphs = data.paragraphs.map(p => {
    const id = key(p?.id);
    if (seen.has(id)) bad('Duplicate paragraph identifier.');
    seen.add(id);
    return { id, text: plain(p.text, SHARE_LIMITS.paragraphChars) };
  });
  const snapshot = { title, paragraphs };
  if (Buffer.byteLength(JSON.stringify(snapshot), 'utf8') > SHARE_LIMITS.snapshotBytes) bad('The review snapshot is too large. Share a smaller excerpt.');
  return snapshot;
}
// Best-effort, instance-local abuse control before any Firestore read. The
// authoritative per-link read/write counters below are transactional and
// shared across instances. Do not persist an IP address or caller token.
export function makeReviewThrottle({clock=Date.now,limit=100,maxKeys=2000}={}) {
  let window=-1;
  const counts = new Map();
  return (request) => {
    const minute=Math.floor(clock()/60000);
    if(minute!==window){counts.clear();window=minute;}
    const ip=String(request.rawRequest?.ip || 'unknown');
    const key=hash(ip);
    if(!counts.has(key) && counts.size>=maxKeys) limited();
    const count=counts.get(key)||0;
    if(count>=limit) limited();
    counts.set(key,count+1);
  };
}
export function shareVersion(snapshot) { return hash(JSON.stringify(snapshot)); }
export function shareIdForToken(token) {
  if (typeof token !== 'string' || !tokenPattern.test(token)) unavailable();
  return hash(token);
}
export function linkOpen(link, now) {
  return !!link && !link.revokedAt && Number.isFinite(link.expiresAt) && now < link.expiresAt;
}
export function guestWindow(link, field, now, limit) {
  const old = link[field];
  const start = Math.floor(now / HOUR) * HOUR;
  const count = old?.start === start ? Number(old.count) || 0 : 0;
  if (count >= limit) limited();
  return { start, count: count + 1 };
}
export function cleanReviewFeedback(data, snapshot, now) {
  if (!data || !['edit', 'comment'].includes(data.kind)) bad();
  const id = key(data.id);
  const paragraphId = key(data.paragraphId);
  const p = snapshot.paragraphs.find(x => x.id === paragraphId);
  if (!p) bad('The selected paragraph is not in this snapshot.');
  const name = plain(data.name, SHARE_LIMITS.reviewerChars).trim();
  const comment = plain(data.comment ?? '', SHARE_LIMITS.commentChars, { empty: data.kind === 'edit' }).trim();
  const replacement = data.kind === 'edit' ? plain(data.replacement, SHARE_LIMITS.paragraphChars, { empty: true }) : '';
  if (data.kind === 'edit' && replacement === p.text) bad('There is no change to submit.');
  return { id, paragraphId, name, kind: data.kind, comment, replacement, base: p.text, at: now, status: 'new' };
}

const publicInfo = (id, link) => ({
  id, title: link.snapshot.title, reviewerLabel: link.reviewerLabel,
  version: link.version, createdAt: link.createdAt, expiresAt: link.expiresAt,
  ...(link.revokedAt ? { revokedAt: link.revokedAt } : {}),
  feedbackCount: link.feedbackCount || 0,
});
const sameFeedback = (a, b) => ['id','paragraphId','name','kind','comment','replacement','base'].every(k => a[k] === b[k]);

// Factory accepts the Admin Firestore db and a clock for deterministic tests.
export function reviewLinkService(db, clock = Date.now) {
  const links = db.collection('reviewShares');
  const owners = db.collection('reviewShareOwners');
  const profileRef = uid => db.doc(`users/${uid}`);
  const closedProject = (uid,projectId) => owners.doc(uid).collection('closedProjects').doc(hash(projectId));
  const ownRef = (id) => links.doc(key(id, tokenPattern));
  const hasOwner = (snap, uid) => {
    if (!snap.exists || snap.data().ownerUid !== uid) denied();
    return snap.data();
  };
  const owner = async (request, create = false) => {
    const uid = request.auth?.uid;
    if (!uid) fail('unauthenticated', 'Sign in to manage review links.');
    if (request.data?.expectedUid !== uid) denied();
    const me = await profileRef(uid).get();
    const profile = me.exists ? me.data() : null;
    if (!active(profile)) denied();
    if (create && !assistantAccess(profile, clock()).allowed) denied();
    return uid;
  };

  return async (request) => {
    const data = request.data;
    const now = clock();
    if (!data || typeof data !== 'object') bad();

    if (data.action === 'read' || data.action === 'submit') {
      const ref = links.doc(shareIdForToken(data.token));
      return db.runTransaction(async tx => {
        const snap = await tx.get(ref);
        const link = snap.exists ? snap.data() : null;
        if (!linkOpen(link, now)) unavailable();
        // Closing/deleting the owner's account also closes the guest route.
        const profile = await tx.get(profileRef(link.ownerUid));
        if (!profile.exists || !active(profile.data())) unavailable();
        if ((await tx.get(closedProject(link.ownerUid,link.projectId))).exists) unavailable();
        if (data.action === 'read') {
          tx.update(ref, { guestReads: guestWindow(link, 'guestReads', now, SHARE_LIMITS.guestReadsPerHour) });
          // Whitelist the response: no owner id, project id, other reviewers,
          // hidden edits, or even the token hash.
          return { snapshot: link.snapshot, version: link.version, expiresAt: link.expiresAt };
        }
        if (data.version !== link.version) fail('failed-precondition','This review is for a different document version.');
        const feedback = cleanReviewFeedback(data.feedback, link.snapshot, now);
        const feedbackRef = ref.collection('feedback').doc(feedback.id);
        const previous = await tx.get(feedbackRef);
        if (previous.exists) {
          if (sameFeedback(previous.data(), feedback)) return { submitted: true, id: feedback.id };
          fail('already-exists', 'That feedback identifier is already in use.');
        }
        if ((link.feedbackCount || 0) >= SHARE_LIMITS.submissions) limited();
        tx.set(feedbackRef, feedback);
        tx.update(ref, {
          feedbackCount: (link.feedbackCount || 0) + 1,
          guestWrites: guestWindow(link, 'guestWrites', now, SHARE_LIMITS.guestWritesPerHour),
        });
        return { submitted: true, id: feedback.id };
      });
    }

    // The remaining actions are never accessible via a guest token.
    const uid = await owner(request, data.action === 'create');
    if (data.action === 'create') {
      if (data.confirmed !== true) bad('Preview the exact document and confirm it may be shared.');
      const projectId = key(data.projectId);
      const documentKey = key(data.documentKey, docKeyPattern);
      const reviewerLabel = plain(data.reviewerLabel, SHARE_LIMITS.reviewerChars).trim();
      if (!SHARE_LIMITS.expiryDays.includes(data.expiryDays)) bad('Choose an expiry from 1 to 30 days.');
      const snapshot = cleanReviewSnapshot(data.snapshot);
      const token = randomBytes(32).toString('hex');
      const id = shareIdForToken(token);
      const link = { ownerUid: uid, projectId, documentKey, reviewerLabel, snapshot,
        version: shareVersion(snapshot), createdAt: now, expiresAt: now + data.expiryDays * DAY, feedbackCount: 0 };
      await db.runTransaction(async tx => {
        const ownerRef = owners.doc(uid);
        const me = await tx.get(profileRef(uid));
        if (!me.exists || !active(me.data()) || !assistantAccess(me.data(), clock()).allowed) denied();
        if ((await tx.get(closedProject(uid,projectId))).exists) fail('failed-precondition','Review sharing was closed when this project was deleted.');
        const quota = (await tx.get(ownerRef)).data() || {};
        const day = Math.floor(now / DAY);
        const usedToday = quota.day === day ? quota.usedToday || 0 : 0;
        if ((quota.total || 0) >= SHARE_LIMITS.linksPerOwner || usedToday >= SHARE_LIMITS.linksPerDay) limited();
        tx.set(ownerRef, { day, usedToday: usedToday + 1, total: (quota.total || 0) + 1 });
        tx.set(links.doc(id), link);
      });
      return { token, link: publicInfo(id, link) };
    }
    if (['list','listProject','listAll'].includes(data.action)) {
      const projectId = data.action==='listAll'?'':key(data.projectId);
      const documentKey = data.action==='list'?key(data.documentKey,docKeyPattern):'';
      const q = await links.where('ownerUid', '==', uid).limit(SHARE_LIMITS.linksPerOwner)
        .select('projectId','documentKey','reviewerLabel','snapshot.title','version','createdAt','expiresAt','revokedAt','feedbackCount').get();
      const candidates=q.docs.filter(s => (!projectId || s.data().projectId === projectId) && (!documentKey || s.data().documentKey === documentKey));
      const ids=[...new Set(candidates.map(s=>s.data().projectId))];
      const closed=new Map(await Promise.all(ids.map(async id=>[id,(await closedProject(uid,id).get()).data()])));
      return { links: candidates.map(s => {
        const link=s.data(), marker=closed.get(link.projectId);
        return {...publicInfo(s.id,marker?{...link,revokedAt:link.revokedAt||marker.closedAt}:link),projectId:link.projectId,documentKey:link.documentKey};
      }).sort((a,b) => b.createdAt-a.createdAt) };
    }
    if (data.action === 'closeProject') {
      const projectId=key(data.projectId);
      if(data.confirmed!==true)bad('Confirm that the project and its review snapshots should be deleted.');
      // Block new links AND all guest access before deletion. This marker
      // is read in the create/read/submit transactions, including other devices.
      await db.runTransaction(async tx=>{
        const ref=closedProject(uid,projectId);
        const was=await tx.get(ref);
        if(!was.exists)tx.set(ref,{closedAt:now});
      });
      const q=await links.where('ownerUid','==',uid).limit(SHARE_LIMITS.linksPerOwner).select('projectId').get();
      const own=q.docs.filter(s=>s.data().projectId===projectId);
      for(const s of own) await db.recursiveDelete(links.doc(s.id));
      // Re-query the bounded owner collection to free deleted link slots.
      // Keep the lifetime per-day quota; never increase the allowance.
      await db.runTransaction(async tx=>{
        const marker=closedProject(uid,projectId);
        const closed=(await tx.get(marker)).data()||{};
        const ref=owners.doc(uid),quota=(await tx.get(ref)).data();
        if(!closed.cleanupComplete){
          if(quota)tx.set(ref,{...quota,total:Math.max(0,(quota.total||0)-own.length)});
          tx.set(marker,{...closed,cleanupComplete:true});
        }
      });
      return {closed:true,deleted:own.length};
    }
    if (data.action === 'feedback') {
      const ref = ownRef(data.shareId);
      const link = hasOwner(await ref.get(), uid);
      const result = await ref.collection('feedback').limit(SHARE_LIMITS.submissions).get();
      return { link: publicInfo(ref.id, link), feedback: result.docs.map(s => s.data()).sort((a,b) => a.at - b.at) };
    }
    if (data.action === 'revoke') {
      const ref = ownRef(data.shareId);
      return db.runTransaction(async tx => {
        const link = hasOwner(await tx.get(ref), uid);
        if (!link.revokedAt) tx.update(ref, { revokedAt: now });
        return { link: publicInfo(ref.id, { ...link, revokedAt: link.revokedAt || now }) };
      });
    }
    if (['claim','release','decide'].includes(data.action)) {
      const ref = ownRef(data.shareId);
      const feedbackRef = ref.collection('feedback').doc(key(data.feedbackId));
      const applying = ['accepted','imported'].includes(data.status);
      if (data.action === 'decide' && !dispositions.includes(data.status)) bad();
      const claimId = data.action !== 'decide' || applying ? key(data.claimId) : '';
      return db.runTransaction(async tx => {
        const link = hasOwner(await tx.get(ref), uid);
        const snap = await tx.get(feedbackRef);
        if (!snap.exists) denied();
        const feedback = snap.data();
        // A lease is per document paragraph, not per link. Two browsers cannot
        // silently accept different suggestions on the same shared base text.
        const anchor = owners.doc(uid).collection('anchors').doc(hash(JSON.stringify([link.projectId, link.documentKey, feedback.paragraphId])));
        const lock = (await tx.get(anchor)).data() || {};
        const hasLease = Boolean(lock.lease && lock.lease.until > now);
        const mine = hasLease && lock.lease.claimId === claimId && lock.lease.shareId === ref.id && lock.lease.feedbackId === feedback.id;
        if (data.action === 'release') {
          if (mine) tx.set(anchor, { ...lock, lease: null });
          return { released: mine };
        }
        if (data.action === 'decide' && feedback.status === data.status) return { feedback };
        if (feedback.status !== 'new') fail('failed-precondition','This feedback has already been decided.');
        if (data.action === 'claim') {
          if (feedback.kind !== 'edit') bad();
          if (hasLease && !mine) fail('failed-precondition','Another review decision is in progress for this paragraph. Refresh in a moment.');
          if (lock.decision?.baseHash === hash(feedback.base) && lock.decision.replacementHash !== hash(feedback.replacement)) {
            fail('failed-precondition','Conflict: another reviewer change to this same paragraph has already been accepted. Reconcile the changes in your editor.');
          }
          tx.set(anchor, { ...lock, lease: { claimId, shareId: ref.id, feedbackId: feedback.id, until: now + 2*60*1000 } });
          return { feedback };
        }
        if (feedback.kind === 'comment' && !['resolved','rejected'].includes(data.status)) bad();
        if (feedback.kind === 'edit' && data.status === 'resolved') bad();
        if (applying && !mine) fail('failed-precondition','This review decision must be reserved first. Refresh and retry.');
        if (!applying && hasLease && lock.lease.shareId === ref.id && lock.lease.feedbackId === feedback.id) {
          fail('failed-precondition','Another decision for this feedback is in progress. Refresh in a moment.');
        }
        const next = { ...feedback, status: data.status, decidedAt: now };
        tx.set(feedbackRef, next);
        if (applying) tx.set(anchor, { ...lock, lease: null, decision: { baseHash:hash(feedback.base), replacementHash:hash(feedback.replacement), at:now } });
        return { feedback: next };
      });
    }
    bad();
  };
}
