// Evidence associations are scoped to the exact project. Legacy proposal
// selections are intentional links, not permission to implicitly see every
// paper from another project.
import { sameProposalPaper } from './proposalSearch.js';

export function scopedEvidencePapers(library=[],projectId=null,proposals=[],{all=false}={}){
  if(!projectId)return all ? library.filter(Boolean) : library.filter(p=>p&&!p.projectId);
  const links = new Set(proposals.filter(p=>p?.projectId===projectId).flatMap(p=>p.chain?.papers||[]));
  return library.filter(p=>p&&(p.projectId===projectId||links.has(p.id)));
}

/** A paper can be selected in multiple projects without moving the earlier
 * record or accidentally editing the other project's notes. Within a scope,
 * DOI, PMID or a distinctive title is used instead of a source-specific ID.
 * Legacy IDs stay unchanged for existing citation and reading links. */
export function savePaperForProject(paper,projectId,library=[],nextId=()=>globalThis.crypto.randomUUID()){
  const scope=projectId||null;
  const existing=library.find(p=>p&&(p.projectId||null)===scope&&(sameProposalPaper(p,paper)||p.id===paper.id));
  if(existing)return {library,paper:existing,inserted:false};
  const collides=library.some(p=>p?.id===paper.id);
  const saved={...paper,id:(!paper.id||collides)?nextId():paper.id,projectId:scope,savedAt:Date.now()};
  // Do not copy project notes and relationship-specific review decisions.
  delete saved.note; delete saved.tags;
  return {library:[saved,...library],paper:saved,inserted:true};
}
export function savedEvidencePaper(paper,library=[]){
  return library.find(p=>p?.id===paper.id||sameProposalPaper(p,paper))||null;
}

/** Legacy reading outputs without an explicit owner are shown in a project
 * only when every input was deliberately associated with that project. */
export function readingArtifactsFor(items=[],projectId=null,papers=[],docs=[]){
  const belongs=key=>papers.some(p=>'lib:'+p.id===key)||docs.some(d=>'doc:'+d.id===key)||Boolean(projectId&&String(key).startsWith('ref:'+projectId+':'));
  return items.filter(x=>{
    if(!x)return false;
    if(Object.hasOwn(x,'projectId'))return (x.projectId||null)===(projectId||null);
    const keys=x.keys||[x.key].filter(Boolean);
    return keys.length>0&&keys.every(belongs);
  });
}
