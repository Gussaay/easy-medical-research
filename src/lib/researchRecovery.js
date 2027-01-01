// Local-only logical record staging. This is a reversible representation of the
// existing stores, not a new Firestore schema. No migration writes are performed.
export const BACKUP_FORMAT = 2;
const unsafe = new Set(['__proto__', 'prototype', 'constructor']);
const own = (o,k) => Object.prototype.hasOwnProperty.call(o,k);
const object = v => Boolean(v) && typeof v === 'object' && !Array.isArray(v);
const equal = (a,b) => JSON.stringify(a) === JSON.stringify(b);
const copy = v => v===undefined?undefined:JSON.parse(JSON.stringify(v));
const invalid = message => { throw Error(message); };
const safeKey = k => typeof k === 'string' && k.length > 0 && k.length <= 512 && !unsafe.has(k) && !/[\u0000-\u001f]/.test(k);
function verifyJson(value) {
  // JSON-only, preserving unknown fields and IDs. Reject prototype pollution
  // rather than feeding imported executable/control data into the app.
  const stack = [value];
  while (stack.length) {
    const v = stack.pop();
    if (v === null || typeof v === 'string' || typeof v === 'boolean' || (typeof v === 'number' && Number.isFinite(v))) continue;
    if (!v || typeof v !== 'object') invalid('The backup contains unsupported data.');
    for (const k of Object.keys(v)) {
      if (unsafe.has(k)) invalid('The backup contains an unsafe field.');
      stack.push(v[k]);
    }
  }
}
const recordId = item => object(item) && ['string','number'].includes(typeof item.id) && String(item.id).length > 0 ? String(item.id) : null;
const mapKeys = new Set(['refChecks','readingDocs','deviceFiles','reviewWork','projectProgress','evidenceDecisions','analysisRoles','thesisCiteSupport','thesisApprovals','thesisChapterSources','thesisThemes']);
function modeOf(key,value) {
  if (Array.isArray(value) && value.every(x=>recordId(x)!==null)) {
    const ids=value.map(recordId);
    if (new Set(ids).size!==ids.length) invalid('Duplicate record IDs in '+key+'. Nothing was migrated.');
    return 'list';
  }
  if (object(value) && (mapKeys.has(key.split(':')[0]) || key.startsWith('readings:'))) return 'map';
  return 'value'; // scalar, document, or list without durable IDs: preserve atomically
}
export function stageLogical(data, allowed) {
  if (!object(data)) invalid('Not a research backup.');
  const groups=[], records=[];
  for (const [key,value] of Object.entries(data)) {
    if (!safeKey(key) || !allowed(key)) invalid('Unsupported research store: '+key);
    verifyJson(value);
    const mode=modeOf(key,value);
    const entries=mode==='list' ? value.map(v=>[recordId(v),v]) : mode==='map' ? Object.entries(value) : [['',value]];
    groups.push({key,mode,count:entries.length});
    entries.forEach(([recordId,value],position)=>records.push({key,recordId,position,value}));
  }
  return {groups,records};
}
export function unstageLogical(stage,allowed) {
  if (!object(stage) || !Array.isArray(stage.groups) || !Array.isArray(stage.records)) invalid('Invalid logical record package.');
  const groups=new Map(), data=Object.create(null);
  for (const g of stage.groups) {
    if (!g || !safeKey(g.key) || !allowed(g.key) || groups.has(g.key) || !['list','map','value'].includes(g.mode) || !Number.isSafeInteger(g.count) || g.count<0) invalid('Invalid logical store.');
    if (g.mode==='value' && g.count!==1) invalid('Incomplete document.');
    groups.set(g.key,{...g,docs:[]});
  }
  for (const r of stage.records) {
    const g=groups.get(r?.key);
    if (!g || !Number.isSafeInteger(r.position) || r.position<0 || r.position>=g.count || typeof r.recordId!=='string' || unsafe.has(r.recordId)) invalid('Invalid logical record.');
    verifyJson(r.value);
    g.docs.push(r);
  }
  for (const g of groups.values()) {
    const docs=g.docs.sort((a,b)=>a.position-b.position);
    if (docs.length!==g.count || docs.some((d,i)=>d.position!==i) || new Set(docs.map(d=>d.recordId)).size!==docs.length) invalid('Missing or duplicate logical records.');
    if (g.mode==='list' && docs.some(d=>recordId(d.value)!==d.recordId)) invalid('Record ID changed in '+g.key);
    if (g.mode==='value' && docs[0].recordId!=='') invalid('Invalid document ID.');
    data[g.key]=g.mode==='list'?docs.map(d=>d.value):g.mode==='map'?Object.fromEntries(docs.map(d=>[d.recordId,d.value])):docs[0].value;
    // Prevent forged representation from reclassifying atomic documents.
    if (modeOf(g.key,data[g.key])!==g.mode) invalid('Unexpected record shape.');
  }
  return data;
}
const digest = async value => {
  const data=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(value)));
  return [...new Uint8Array(data)].map(n=>n.toString(16).padStart(2,'0')).join('');
};
export async function buildResearchBackup({ownerId,data,allowed,at=Date.now(),source='device'}) {
  if (typeof ownerId!=='string' || !ownerId) invalid('Sign in to the account that owns this work first.');
  const stage=stageLogical(data,allowed);
  if (!equal(data,unstageLogical(stage,allowed))) invalid('Record staging did not round-trip.');
  const payload={app:'easy-research',formatVersion:BACKUP_FORMAT,ownerId,at,source,...stage};
  return {...payload,sha256:await digest(payload)};
}
export async function inspectResearchBackup(json,ownerId,allowed) {
  if (!ownerId || json?.app!=='easy-research') invalid('Not a research backup from this app.');
  if (json.formatVersion===BACKUP_FORMAT) {
    const {sha256,...payload}=json;
    if (json.ownerId!==ownerId) invalid('This backup belongs to a different account.');
    if (typeof sha256!=='string' || await digest(payload)!==sha256) invalid('Backup integrity check failed. No data was restored.');
    const data=unstageLogical(json,allowed);
    return {data,legacy:false,skipped:[],at:json.at,records:json.records.length};
  }
  if (json.formatVersion!=null || !object(json.data)) invalid('Unsupported backup format.');
  // The previous app exported dataOwner along with every localStorage key.
  // Never import its account/settings/sync-control records or unbound files.
  if (json.data.dataOwner!==ownerId) invalid('This older backup has no matching account owner. It cannot be restored automatically.');
  const data=Object.create(null), skipped=[];
  for (const [key,value] of Object.entries(json.data)) {
    if (safeKey(key) && allowed(key)) data[key]=value;
    else skipped.push(key);
  }
  const stage=stageLogical(data,allowed);
  if (!equal(data,unstageLogical(stage,allowed))) invalid('Older backup did not round-trip.');
  return {data,legacy:true,skipped,at:json.at,records:stage.records.length};
}

// Preview a conflict-aware restoration. Existing IDs/order are never removed.
// A reviewed conflict can replace its own record, not the whole collection.
export function previewRestore({data,current,gone={},projectIdFor=()=>null,replace=false}) {
  const changes=[], conflicts=[], blocked=[], unchanged=[];
  const wants=(key,id)=>replace===true || (Array.isArray(replace) && replace.includes(JSON.stringify([key,id])));
  const projectIds=new Set((Array.isArray(current.projects)?current.projects:[]).map(recordId));
  const incomingProjects=Array.isArray(data.projects)&&data.projects.every(p=>recordId(p)!==null);
  const currentProjects=current.projects==null||(Array.isArray(current.projects)&&current.projects.every(p=>recordId(p)!==null));
  // Do not infer that a per-project value will have a valid owner when the
  // project list itself is damaged and cannot safely be restored.
  if(incomingProjects&&currentProjects) for (const p of data.projects) if (!gone.projects?.[recordId(p)]) projectIds.add(recordId(p));
  let added=0;
  const noteFor=(key,id,item)=>Boolean(gone[key]?.[id]) || (item?.projectId!=null && Boolean(gone.projects?.[String(item.projectId)]) && !projectIds.has(String(item.projectId)));
  for (const [key,v] of Object.entries(data)) {
    const pid=projectIdFor(key);
    if (pid!=null && (!projectIds.has(String(pid)) || gone.projects?.[String(pid)] && !(Array.isArray(current.projects)&&current.projects.some(p=>recordId(p)===String(pid))))) {blocked.push({key,id:pid});continue;}
    const before=own(current,key)?current[key]:undefined;
    const mode=modeOf(key,v);
    // Even a malformed/partially ID'd list must not lose existing identifiable
    // records when an atomic replacement is requested.
    const losesIds=Array.isArray(before)&&Array.isArray(v)&&before.some(x=>recordId(x)!==null&&!v.some(y=>recordId(y)===recordId(x)));
    const compatible=(before===undefined || before===null || modeOf(key,before)===mode) && !(mode==='value'&&losesIds);
    const collision=(id,item)=>conflicts.push({key,id,label:String(item?.title||item?.name||'').slice(0,120)});
    let after=before;
    if (!compatible) { collision('incompatible shape'); continue; }
    if (mode==='list' || mode==='map') {
      const entries=mode==='list'?v.map(x=>[recordId(x),x]):Object.entries(v);
      const original=mode==='list'?(Array.isArray(before)?before.map(x=>[recordId(x),x]):[]):Object.entries(before||{});
      const merged=new Map(original);
      for (const [id,item] of entries) {
        if (noteFor(key,id,item)) {blocked.push({key,id});continue;}
        if (!merged.has(id)) {merged.set(id,item);added++;}
        else if (!equal(merged.get(id),item)) {
          // Decision versions are immutable: a backup can add missing history,
          // not overwrite an event or turn an old approval into a new one.
          if (key.startsWith('projectMemory:')) {blocked.push({key,id});continue;}
          collision(id,item);if(wants(key,id)) merged.set(id,item);
        }
        else unchanged.push({key,id});
      }
      after=mode==='list'?[...merged.values()]:Object.fromEntries(merged);
    } else if (before===undefined || before===null) {after=v;added++;}
    else if (!equal(before,v)) {collision('document',v);if(wants(key,'document')) after=v;}
    else unchanged.push({key,id:'document'});
    if (after!==undefined && !equal(before,after)) changes.push({key,before:copy(before),after:copy(after)});
  }
  return {changes,conflicts,blocked,unchanged,added,replace};
}
export function verifyRestorePreview(plan, get) {
  return plan.changes.every(c=>equal(c.before,get(c.key)));
}
