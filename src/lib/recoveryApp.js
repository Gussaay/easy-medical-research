// Settings-facing recovery adapter. Account identity is never imported from a
// backup and research stores are explicitly allowlisted; credentials, roles,
// quota, sync bookkeeping and file-home settings cannot be changed by import.
import { getStore, setStore, storedKeys, preloadStore, writeSafe } from './store.js';
import { isSynced, PER_PROJECT } from './cloud.js';
import { THESIS_LOCAL } from './thesisStore.js';
import { buildResearchBackup, inspectResearchBackup, previewRestore, verifyRestorePreview } from './researchRecovery.js';

const localKeys=new Set([
  'analysisHistory','analysisOutcome','analysisRoles','askHistory','caseReportFields','checkPart','checkRuns',
  'citeStances','councilSessions','deviceFiles','evidenceDecisions','figureExport','guidedReading','journalAbstractLimits',
  'journalProfiles','journeys','myJournals','pathways','pipelineAbs','podcasts','projectProgress',
  'readingList','readingPick','readingText','recipes','refs','refChecks','researchSprint','responseBuilder','reviewEarlier',
  'reviewPacks','searchLog','sixDayPlan','specificAims','styleProfile','submissionCopies','submissions',
  'supervisorFeedback','targetJournalRules','teamRuns','verifyJobs','workNotes',...THESIS_LOCAL,
]);
const projectPrefixes=[...PER_PROJECT,'drafts:','originality:',...THESIS_LOCAL.map(p=>p+':')];
export const projectIdFor = key => { const p=projectPrefixes.find(p=>key.startsWith(p));return p?key.slice(p.length):null; };
// Project-file metadata is excluded here: its actual blobs live in a separate
// browser DB. Including metadata alone creates broken file links on restore.
export const isResearchBackupKey = key => typeof key==='string' && !key.startsWith('@') && !/[~\/]/.test(key) &&
  (projectIdFor(key)!==null ? projectIdFor(key).length>0 : isSynced(key) || localKeys.has(key));
export function recoveryOwner() {
  const uid=getStore('account',null)?.uid;
  if (!uid || getStore('dataOwner',null)!==uid || (typeof localStorage !== 'undefined' && JSON.parse(localStorage.getItem('era:dataOwner') || 'null') !== uid)) throw Error('Sign in to the account that owns this work first.');
  return uid;
}
function guardOwner(uid){if(recoveryOwner()!==uid)throw Error('The signed-in account has changed. Nothing was restored.');}
const copy = value => value===undefined?undefined:JSON.parse(JSON.stringify(value));
export async function currentResearchData(uid=recoveryOwner()) {
  guardOwner(uid);
  // Pull in IDB-only values, but not another account’s or storage metadata.
  await writeSafe();
  await preloadStore();
  guardOwner(uid);
  const data=Object.create(null);
  for (const key of storedKeys().filter(isResearchBackupKey)) {
    const value=getStore(key,undefined);
    if(value===undefined){
      // A known research key without content indicates an incomplete load:
      // fail the export rather than silently omit it.
      throw Error('Could not read all local work ('+key+'). Try again before making a backup.');
    }
    data[key]=copy(value);
  }
  guardOwner(uid);
  return data;
}
export async function exportLocalResearch() {
  const ownerId=recoveryOwner();
  const data=await currentResearchData(ownerId);
  const backup=await buildResearchBackup({ownerId,data,allowed:isResearchBackupKey});
  guardOwner(ownerId);
  return backup;
}
export async function exportPreviousResearch(snapshot) {
  guardOwner(snapshot.ownerId);
  const backup=await buildResearchBackup({ownerId:snapshot.ownerId,data:{[snapshot.key]:snapshot.value},allowed:isResearchBackupKey,source:'previous-account-generation'});
  guardOwner(snapshot.ownerId);
  return backup;
}
export async function inspectForRestore(json,{replace=false}={}) {
  const uid=recoveryOwner();
  const inspected=await inspectResearchBackup(json,uid,isResearchBackupKey);
  const current=await currentResearchData(uid);
  guardOwner(uid);
  const gone=copy(getStore('syncGone',{})||{});
  const plan=previewRestore({data:inspected.data,current,gone,projectIdFor,replace});
  return {uid,inspected,plan,witness:{gone,projects:current.projects}};
}
export function previewWithReplacement(review,replace) {
  guardOwner(review.uid);
  const current=Object.fromEntries(Object.keys(review.inspected.data).map(k=>[k,copy(getStore(k,undefined))]).filter(([,v])=>v!==undefined));
  current.projects=copy(getStore('projects',undefined));
  const gone=copy(getStore('syncGone',{})||{});
  return {...review,plan:previewRestore({data:review.inspected.data,current,gone,projectIdFor,replace}),witness:{gone,projects:current.projects}};
}
export async function applyReviewedRestore(review) {
  guardOwner(review.uid);
  if (JSON.stringify(review.witness.gone)!==JSON.stringify(getStore('syncGone',{})||{}) ||
      JSON.stringify(review.witness.projects)!==JSON.stringify(getStore('projects',undefined)) ||
      !verifyRestorePreview(review.plan,key=>getStore(key,undefined))) {
    throw Error('Your work changed after the preview. Review the backup again before restoring.');
  }
  // All comparisons are finished before any write. Restoration does not
  // manufacture deletion notes; regular dirty tracking and the CAS fence apply.
  for (const {key,after} of review.plan.changes) setStore(key,after,{recovery:true});
  await writeSafe();
  guardOwner(review.uid);
  if (getStore('saveTrouble',null) || review.plan.changes.some(({key,after}) => JSON.stringify(getStore(key,undefined))!==JSON.stringify(after))) {
    throw Error('The restored copy could not be verified on this device. Keep your rollback backup and review the current work before retrying.');
  }
  return review.plan.changes.length;
}
