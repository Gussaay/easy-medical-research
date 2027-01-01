import { getStore, setStore, uid } from './store.js';
import { MEMORY_ENABLED, memoryKey, memoryScope, approveDecision, captureProposalApproval, inspectMemory, buildMemoryContext } from './projectMemory.js';

export function currentMemoryScope(projectId) {
  if(!MEMORY_ENABLED)return null;
  const ownerId=getStore('account',null)?.uid;
  if(typeof localStorage!=='undefined'){try{if(JSON.parse(localStorage.getItem('era:dataOwner')||'null')!==ownerId)return null;}catch{return null;}}
  return memoryScope({projectId,ownerId,dataOwner:getStore('dataOwner',null),projects:getStore('projects',[])});
}
export function sameMemoryScope(scope) {
  const current=currentMemoryScope(scope?.projectId);
  return !!(current&&current.ownerId===scope.ownerId);
}
function storeEvent(projectId,make,expectedOwner) {
  const scope=currentMemoryScope(projectId);
  if(!scope||expectedOwner!==scope.ownerId)throw Error('This project or account changed. Please open it again.');
  const key=memoryKey(projectId),events=getStore(key,[]);
  const next=make({events,scope,library:getStore('library',[]),id:globalThis.crypto?.randomUUID?.()||uid(),at:Date.now()});
  if(!sameMemoryScope(scope))throw Error('The account changed. Nothing was saved.');
  if(next!==events)setStore(key,next);
  return next;
}
export function saveProjectDecision(projectId,expectedOwner,fields) {
  return storeEvent(projectId,base=>approveDecision({...fields,...base}),expectedOwner);
}
export function recordProposalApproval(projectId,expectedOwner,proposal,step) {
  return storeEvent(projectId,base=>captureProposalApproval({...base,proposal,step}),expectedOwner);
}
export function projectMemoryForAsk(projectId,question,stage) {
  const scope=currentMemoryScope(projectId);
  if(!scope)return {text:'',trace:[],chars:0};
  const view=inspectMemory({scope,events:getStore(memoryKey(projectId),[]),proposals:getStore('proposals',[]),library:getStore('library',[])});
  return buildMemoryContext(view,{question,stage});
}
