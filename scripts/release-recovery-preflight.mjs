// Read only administrative recovery metadata. Never access database documents,
// storage objects, users or credentials in logs. Intended for the trusted PR.
import { createSign } from 'node:crypto';
const PROJECT = 'easy-medical-research';
const dbName = 'projects/' + PROJECT + '/databases/(default)';
const base = 'https://firestore.googleapis.com/v1/';
const bucket = PROJECT + '.firebasestorage.app';
async function getToken() {
  const sa = JSON.parse(process.env.FIREBASE_SA || '{}');
  if (!sa.private_key || !sa.client_email || sa.project_id !== PROJECT) throw Error('No matching service account');
  const now = Math.floor(Date.now()/1000);
  const enc = obj => Buffer.from(JSON.stringify(obj)).toString('base64url');
  const assertion = enc({alg:'RS256',typ:'JWT'}) + '.' + enc({iss:sa.client_email,scope:'https://www.googleapis.com/auth/cloud-platform',aud:'https://oauth2.googleapis.com/token',iat:now,exp:now+600});
  const signature = createSign('RSA-SHA256').update(assertion).sign(sa.private_key,'base64url');
  const r = await fetch('https://oauth2.googleapis.com/token',{method:'POST',body:new URLSearchParams({grant_type:'urn:ietf:params:oauth:grant-type:jwt-bearer',assertion:assertion+'.'+signature})});
  const j=await r.json();
  if (!r.ok || !j.access_token) throw Error('Metadata token unavailable');
  return j.access_token;
}
try {
  const token = await getToken();
  async function get(url) {
    const r=await fetch(url,{headers:{Authorization:'Bearer '+token},signal:AbortSignal.timeout(30000)});
    if (!r.ok) return {status:r.status};
    return {status:r.status,data:await r.json()};
  }
  const [db,storage] = await Promise.all([
    get(base+dbName),
    get('https://storage.googleapis.com/storage/v1/b/'+bucket+'?fields=versioning,softDeletePolicy')
  ]);
  const pitr = db.data ? db.data.pointInTimeRecoveryEnablement==='POINT_IN_TIME_RECOVERY_ENABLED' && Number.isFinite(Date.parse(db.data.earliestVersionTime)) : null;
  let recent=null;
  if (db.data?.locationId) {
    let next='', valid=true, found=false;
    do {
      const q=new URLSearchParams({pageSize:'100'});
      if (next) q.set('pageToken',next);
      const r=await get(base+'projects/'+PROJECT+'/locations/'+encodeURIComponent(db.data.locationId)+'/backups?'+q);
      if (!r.data || r.data.unreachable?.length) {valid=false;break;}
      found ||= (r.data.backups||[]).some(b=>b.database===dbName&&b.state==='READY'&&Date.parse(b.snapshotTime)>Date.now()-48*3600000&&Date.parse(b.expireTime)>Date.now()+48*3600000);
      next=r.data.nextPageToken||'';
    } while(next);
    if(valid) recent=found;
  }
  const storageRecovery=storage.data ? storage.data.versioning?.enabled===true || parseInt(storage.data.softDeletePolicy?.retentionDurationSeconds||'0',10)>=86400 : null;
  const fmt = x => x===null?'UNKNOWN':x?'YES':'NO';
  console.log('Firestore point-in-time recovery metadata: '+fmt(pitr));
  console.log('Recent READY Firestore backup metadata: '+fmt(recent));
  console.log('Storage versioning or >=24h soft-delete protection: '+fmt(storageRecovery));
  console.log('Metadata only: does not prove restore permissions, attachment coverage, or recovery from a physical device.');
  if (!(pitr||recent) || storageRecovery!==true) process.exitCode=1;
} catch {
  console.error('Administrative recovery metadata check unavailable. No production writes attempted.');
  process.exitCode=1;
}
