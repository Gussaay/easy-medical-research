import test from 'node:test';
import assert from 'node:assert/strict';
import { scopedEvidencePapers, savePaperForProject, readingArtifactsFor, savedEvidencePaper } from './evidenceWorkspace.js';
import { startProposalSearch,nextProposalSearch,keepEvidenceSearch,getEvidenceSearch } from './proposalSearch.js';
import { fillForm,datasetFromRows } from './projectdata.js';
import { normalizeDataset } from './datacollection.js';
import { analysisSourceVersion,analysisArtifactFresh } from './analysisArtifacts.js';

const paper={id:'pubmed:1',doi:'10.1234/example',title:'Perinatal care in a synthetic set of newborns',year:2024,abstract:'Public abstract'};
test('evidence is isolated by explicit project association; other folders never appear implicitly',()=>{
 const a={...paper,projectId:'A'},b={...paper,id:'b',doi:'10.1234/b',projectId:'B'},unfiled={...paper,id:'c',doi:'10.1234/c'};
 assert.deepEqual(scopedEvidencePapers([a,b,unfiled],'A',[]).map(x=>x.id),[a.id]);
 assert.deepEqual(scopedEvidencePapers([a,b,unfiled],null,[]).map(x=>x.id),['c']);
 const legacy=[{projectId:'A',chain:{papers:['b']}}];
 assert.deepEqual(scopedEvidencePapers([a,b,unfiled],'A',legacy).map(x=>x.id),[a.id,'b']);
 assert.equal(scopedEvidencePapers([a,b,unfiled],null,[],{all:true}).length,3);
});
test('dedup uses bibliographic identity within scope and never moves or overwrites the old record',()=>{
 const a={...paper,projectId:'A',note:'Private A note',tags:['A']};
 const same=savePaperForProject({...paper,id:'epmc:1'},'A',[a],()=> 'new');
 assert.equal(same.inserted,false);assert.equal(same.paper,a);
 const b=savePaperForProject(a,'B',[a],()=> 'new');
 assert.equal(b.inserted,true);assert.equal(b.paper.id,'new');assert.equal(b.paper.projectId,'B');assert.equal(b.paper.note,undefined);assert.equal(b.library[1],a);
 assert.equal(savedEvidencePaper({...paper,id:'other'},scopedEvidencePapers(b.library,'B')).id,'new');
});
test('reading artifacts from mixed or unassociated evidence stay out of the project',()=>{
 const rows=[{id:'A',projectId:'A'},{id:'B',projectId:'B'},{id:'legacy',keys:['lib:pubmed:1']},{id:'mixed',keys:['lib:pubmed:1','lib:b']},{id:'ref',key:'ref:A:2'}];
 assert.deepEqual(readingArtifactsFor(rows,'A',[paper],[]).map(x=>x.id),['A','legacy','ref']);
 assert.deepEqual(readingArtifactsFor(rows,'B',[],[]).map(x=>x.id),['B']);
});
test('shared discovery caches exact account, project, and query; reports source progress independently',async()=>{
 const progress=[];
 const session=await nextProposalSearch(startProposalSearch('perinatal care'),{pubmed:async()=>({papers:[paper],next:20,total:21}),epmc:async()=>{throw Error('offline')},onProgress:p=>progress.push(p)});
 assert.deepEqual(progress.map(p=>p.status).sort(),['complete','failed','searching','searching']);
 assert.equal(session.papers.length,1);assert.deepEqual(session.errors,['Europe PMC']);
 keepEvidenceSearch('owner','A',session);
 assert.equal(getEvidenceSearch('owner','A','perinatal care'),session);
 assert.equal(getEvidenceSearch('owner','B','perinatal care'),null);
 assert.equal(getEvidenceSearch('other','A','perinatal care'),null);
 assert.equal(getEvidenceSearch('owner','A','other query'),null);
});
test('column mapping preview lists matched, extra and missing fields without modifying form',()=>{
 const form=normalizeDataset({id:'form',fields:[{name:'age',label:'Age',type:'number'},{name:'sex',label:'Sex',type:'choice',options:['Male','Female']},{name:'weight',label:'Weight',type:'number'}],records:[]});
 const raw=datasetFromRows('test',[{Age:4,Sex:'Male','extra measure':2}]);
 const old=JSON.stringify(form);
 const next=fillForm(form,raw);
 assert.equal(next.filled,2);assert.deepEqual(next.empty,['Weight']);
 assert.equal(next.mapping[0].question,'Age');assert.equal(next.mapping[0].source,'Age');
 assert.deepEqual(next.extraColumns,['extra measure']);
 assert.equal(JSON.stringify(form),old);
 assert.deepEqual(next.dataset.sourceSnapshot,raw.sourceSnapshot);
});
test('result artifact becomes stale when values or variable definitions change',()=>{
 const ds={id:'d',fields:[{name:'age',type:'number'}],records:[{values:{age:2}}]};
 const artifact={datasetId:'d',sourceVersion:analysisSourceVersion(ds)};
 assert.equal(analysisArtifactFresh(artifact,ds),true);
 assert.equal(analysisArtifactFresh(artifact,{...ds,id:'other'}),false);
 assert.equal(analysisArtifactFresh(artifact,{...ds,records:[{values:{age:3}}]}),false);
 assert.equal(analysisArtifactFresh(artifact,{...ds,fields:[{name:'age',type:'choice'}]}),false);
 assert.equal(analysisArtifactFresh({datasetId:'d'},ds),false);
});

test('systematic review transfer saves its own project association and carries legal open text',async()=>{
 const {setStore,getStore}=await import('./store.js');
 const {addToLibrary}=await import('./pipelinerunner.js');
 setStore('projects',[{id:'A'},{id:'B'}]);
 setStore('library',[{...paper,projectId:'B',note:'Private note'}]);
 const rec={...paper,id:'record',authors:[]};
 setStore('pipelines',[{id:'pipeline',projectId:'A',records:[rec],screen:{record:{decision:'include'}},oa:{record:{status:'text'}}}]);
 setStore('pipelineAbs',{pipeline:{record:'Indexed abstract'}});
 setStore('readingText',{'pl:record':{kind:'full',text:'Public source text'}});
 const result=addToLibrary('pipeline','A');
 assert.equal(result.added,1);
 const a=getStore('library',[]).find(p=>p.id===result.ids[0]);
 assert.equal(a.projectId,'A');assert.notEqual(a.id,paper.id);
 assert.equal(getStore('readingText',{})['lib:'+a.id].text,'Public source text');
 assert.equal(addToLibrary('pipeline','A').added,0);
 assert.throws(()=>addToLibrary('pipeline','B'),/another project/);
});

test('different method inputs and different data outputs have distinct stable artifact identities',async()=>{
 const {analysisMethodKey,analysisArtifactId}=await import('./analysisArtifacts.js');
 const spec={test:'compare',varA:'age',varB:'group',predictors:[]};
 assert.equal(analysisMethodKey(spec),analysisMethodKey({...spec,ran:'Welch t test',levels:['x','y']}));
 assert.notEqual(analysisMethodKey(spec),analysisMethodKey({...spec,varB:'sex'}));
 assert.notEqual(analysisArtifactId(spec,{input:'one',result:'two'}),analysisArtifactId(spec,{input:'three',result:'two'}));
});
