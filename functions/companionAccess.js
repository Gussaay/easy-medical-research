import { companionStatus } from './companionPolicy.js';
export { companionStatus } from './companionPolicy.js';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { HttpsError } from 'firebase-functions/v2/https';
import { FieldValue } from 'firebase-admin/firestore';
const payload=JSON.parse(readFileSync(new URL('./companion-content.json', import.meta.url),'utf8'));
const hash=s=>createHash('sha256').update(s).digest('hex');
export const normalizeOrder=s=>String(s||'').trim().toUpperCase().replace(/[\s-]/g,'');
export const validOrder=s=>/^[A-Z0-9]{8,40}$/.test(normalizeOrder(s));
const deviceHash=token=>{
  if(!/^[a-f0-9]{64}$/.test(String(token||''))) throw new HttpsError('invalid-argument','Use this device to request access.');
  return hash(String(token));
};
const isAdmin=p=>p?.status!=='blocked'&&['super_user','admin'].includes(p?.role);
const cleanProof=s=>{
  if(typeof s!=='string'||s.length>600000||!/^data:image\/(jpeg|png);base64,[A-Za-z0-9+/=]+$/.test(s))throw new HttpsError('invalid-argument','Upload a redacted JPEG or PNG receipt (under 450 KB).');
  const bytes=Buffer.from(s.split(',')[1],'base64');
  const correct=s.startsWith('data:image/png;')?bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10])):bytes.subarray(0,3).equals(Buffer.from([255,216,255]));
  if(!correct||bytes.length>450000)throw new HttpsError('invalid-argument','Receipt must be a valid JPEG or PNG.');
  return s;
};
// Routed through the existing deployed callable without using an AI provider.
// Only the participant and reviewers can see proof; the server is the sole writer.
export async function companionAccess(db, req) {
  const uid=req.auth?.uid;
  if(!uid)throw new HttpsError('unauthenticated','Sign in to continue.');
  const data=req.data||{}, p=(await db.doc('users/'+uid).get()).data();
  if(!p||p.status==='blocked')throw new HttpsError('permission-denied','Account unavailable.');
  const admin=isAdmin(p), action=data.action;
  const entRef=db.doc('companionEntitlements/'+uid), requestRef=db.doc('companionRequests/'+uid);
  if(action==='admin-list') {
    if(!admin)throw new HttpsError('permission-denied','Reviewers only.');
    const rows=(await db.collection('companionRequests').where('state','==','pending').limit(30).get()).docs;
    return {requests:rows.map(d=>{const {state,version,orderReference,buyerName,email,transfer,requestedAt}=d.data();return {uid:d.id,state,version,orderReference,buyerName,email,transfer,requestedAt};})};
  }
  if(action==='admin-proof') {
    if(!admin||typeof data.uid!=='string'||data.uid.includes('/'))throw new HttpsError('permission-denied','Reviewers only.');
    const r=(await db.doc('companionRequests/'+data.uid).get()).data();
    if(!r||r.state!=='pending'||r.version!==data.version)throw new HttpsError('failed-precondition','Request no longer pending.');
    return {proof:r.proof};
  }
  if(action==='admin-review') {
    if(!admin)throw new HttpsError('permission-denied','Reviewers only.');
    if(typeof data.uid!=='string'||data.uid.includes('/')||!['approve','reject'].includes(data.decision))throw new HttpsError('invalid-argument','Invalid review.');
    const ref=db.doc('companionRequests/'+data.uid), ent=db.doc('companionEntitlements/'+data.uid);
    await db.runTransaction(async tx=>{
      const snap=await tx.get(ref), r=snap.data();
      if(!r||r.state!=='pending'||r.version!==data.version)throw new HttpsError('failed-precondition','Request has changed. Refresh the list.');
      if(data.decision==='approve') {
        const claim=db.doc('companionOrders/'+r.orderHash), c=await tx.get(claim);
        if(c.exists&&c.data().uid!==data.uid)throw new HttpsError('already-exists','This order reference has already been approved for another account.');
        tx.set(claim,{uid:data.uid,at:FieldValue.serverTimestamp()},{merge:true});
        tx.set(ent,{active:true,deviceHash:r.deviceHash,orderHash:r.orderHash,approvedAt:FieldValue.serverTimestamp(),reviewedBy:uid});
      }
      // Remove the receipt after review; do not keep a copy of unnecessary private information.
      tx.update(ref,{state:data.decision==='approve'?'approved':'rejected',reviewedAt:FieldValue.serverTimestamp(),reviewedBy:uid,proof:FieldValue.delete(),orderReference:FieldValue.delete()});
    });
    return {ok:true};
  }
  const device=deviceHash(data.deviceToken);
  if(action==='request') {
    const order=normalizeOrder(data.orderReference);
    if(!validOrder(order))throw new HttpsError('invalid-argument','Enter a valid purchase order reference.');
    const proof=cleanProof(data.proof), orderHash=hash(order);
    await db.runTransaction(async tx=>{
      const [es,rs,claim]=await Promise.all([tx.get(entRef),tx.get(requestRef),tx.get(db.doc('companionOrders/'+orderHash))]);
      const e=es.data(),r=rs.data();
      if(e?.active&&e.deviceHash===device)return;
      if(r?.state==='pending')throw new HttpsError('failed-precondition','Your verification request is already pending.');
      if(claim.exists&&claim.data().uid!==uid)throw new HttpsError('already-exists','This purchase is already linked to another account.');
      tx.set(requestRef,{state:'pending',version:hash(device+Date.now()+orderHash),deviceHash:device,orderReference:order,orderHash,proof,requestedAt:FieldValue.serverTimestamp(),buyerName:String(p.name||'').slice(0,120),email:String(p.email||'').slice(0,160),transfer:!!e?.active});
    });
    return {state:'pending'};
  }
  if(action!=='open'&&action!=='status')throw new HttpsError('invalid-argument','Unknown access request.');
  const [es,rs]=await Promise.all([entRef.get(),requestRef.get()]);
  const state=companionStatus(es.data(),rs.data(),device,admin);
  return {state,...(action==='open'&&state==='approved'?{content:payload}:{})};
}
