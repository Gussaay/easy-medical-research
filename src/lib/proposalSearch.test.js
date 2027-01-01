import test from 'node:test';
import assert from 'node:assert/strict';
import { safeProposalQuery, sameProposalPaper, mergeProposalPapers, proposalAccess, proposalPublisherLink, startProposalSearch, nextProposalSearch, proposalRank, proposalSearchHasMore, broaderProposalQuery, proposalSearchSuggestions, PROPOSAL_PAGE } from './proposalSearch.js';
import { nearestFirst } from './proposalchain.js';
import { europePmcOpenText, searchPubMedPage, searchEuropePmcPage } from './sources.js';

const row=(i,extra={})=>({id:'p'+i,title:i<3?'Perinatal care among neonates in setting '+i:'Quality of maternal care and newborn services in region '+i,abstract:i<3?'The perinatal care of neonates was studied.':'Related health service evaluation.',year:2025,doi:'10.1234/test'+i,pmid:String(100+i),source:'PubMed',...extra});

test('proposal discovery retains the records that legacy three-match filtering discarded, including restricted candidates',async()=>{
 const hits=Array.from({length:20},(_,i)=>row(i));
 const n= [['perinatal care'],['neonates']];
 assert.equal(nearestFirst(hits,n).length,3);
 const s=await nextProposalSearch(startProposalSearch('perinatal care AND neonates'),{pubmed:async(q,l,o)=>{assert.equal(l,PROPOSAL_PAGE);assert.equal(o,0);return {papers:hits,next:20,total:80,query:q}},epmc:async(q,l,o)=>{assert.equal(o.cursor,'*');return {papers:[row(0,{source:'Europe PMC',openAccess:false}),row(20,{source:'Europe PMC',openAccess:true,pmcid:'PMC20'}),row(21,{source:'Europe PMC',openAccess:false})],next:'cursor2',total:40,query:q}}});
 assert.equal(s.papers.length,22);
 const ranked=proposalRank(s);
 assert.equal(ranked[0].paper.doi,row(0).doi);
 assert.ok(ranked.some(r=>r.paper.openAccess===false));
 assert.ok(ranked.some(r=>r.matched<r.total));
 assert.equal(s.source.PubMed.total,80);assert.equal(s.source['Europe PMC'].total,40);
 assert.equal(proposalSearchHasMore(s),true);
 const next=await nextProposalSearch(s,{pubmed:async(q,l,o)=>{assert.equal(o,20);return {papers:[row(22),row(1)],next:null,total:80}},epmc:async(q,l,o)=>{assert.equal(o.cursor,'cursor2');return {papers:[row(23),row(0)],next:null,total:40}}});
 assert.equal(next.papers.length,24);assert.equal(proposalSearchHasMore(next),false);
});
test('partial provider failure is distinct from no hits; retry remains available and bound is enforced',async()=>{
 let s=startProposalSearch('newborn care');
 const none=async()=>({papers:[],next:null,total:0});
 const fail=async()=>{throw Error('offline')};
 s=await nextProposalSearch(s,{pubmed:none,epmc:fail});
 assert.deepEqual(s.errors,['Europe PMC']);assert.deepEqual(s.complete,['PubMed']);assert.equal(s.papers.length,0);assert.ok(proposalSearchHasMore(s));
 for(let i=0;i<3;i++)s=await nextProposalSearch(s,{pubmed:none,epmc:fail});
 assert.equal(proposalSearchHasMore(s),false);
 assert.equal(s.pages,4);
});
test('dedup keeps identifiers and richer abstracts without collapsing conflicting IDs; three-state access and lawful links',()=>{
 const a=row(1,{doi:'',abstract:'short'}),b=row(1,{pmcid:'PMC1',source:'Europe PMC',openAccess:true,abstract:'A longer indexed abstract'});
 assert.ok(sameProposalPaper(a,b));
 assert.equal(mergeProposalPapers([a,b]).length,1);
 const p=mergeProposalPapers([a,b])[0];
 assert.equal(p.doi,b.doi);assert.equal(p.abstract,b.abstract);assert.equal(proposalAccess(p),'open-indexed');
 assert.deepEqual(p.foundIn,['PubMed','Europe PMC']);
 assert.equal(sameProposalPaper(b,{...b,doi:'10.1234/other'}),false);
 assert.equal(proposalAccess({...p,openAccess:false}),'not-open-indexed');
 assert.equal(proposalAccess({...p,openAccess:null}),'unknown');
 assert.match(proposalPublisherLink(p),/^https:\/\/doi.org\//);
 assert.equal(proposalPublisherLink({doi:'javascript:alert(1)'}),'');
 assert.equal(safeProposalQuery('MRN: 12345'),false);
 assert.equal(safeProposalQuery('somebody@example.org'),false);
 assert.equal(broaderProposalQuery('perinatal care AND neonates'),'perinatal care');
 assert.equal(broaderProposalQuery('neonates[tiab]'),'');
});
test('open-text reader will not fetch an XML body for a restricted or mismatched bibliographic record',async t=>{
 const paper={doi:'10.1234/test',pmid:'123'};
 let calls=[];
 t.mock.method(globalThis,'fetch',async url=>{
   calls.push(String(url));return new Response(JSON.stringify({resultList:{result:[{doi:paper.doi,pmid:paper.pmid,source:'MED',pmcid:'PMC123',isOpenAccess:'N'}]}}));
 });
 assert.equal((await europePmcOpenText(paper)).status,'not-open-indexed');assert.equal(calls.length,1);
 t.mock.restoreAll();calls=[];
 t.mock.method(globalThis,'fetch',async url=>{
   calls.push(String(url));return new Response(JSON.stringify({resultList:{result:[{doi:'10.1234/another',pmid:'123',source:'MED',pmcid:'PMC123',isOpenAccess:'Y'}]}}));
 });
 assert.equal((await europePmcOpenText(paper)).status,'unknown');assert.equal(calls.length,1);
});
test('Europe PMC pagination retains access metadata and explicit cursor',async t=>{
 t.mock.method(globalThis,'fetch',async url=>{
   assert.match(String(url),/cursorMark=next/);
   return new Response(JSON.stringify({hitCount:73,nextCursorMark:'after',resultList:{result:[{id:'123',source:'MED',pmid:'123',doi:'10.1234/test',title:'Metadata citation',isOpenAccess:'N',pubYear:'2024'}]}}));
 });
 const out=await searchEuropePmcPage('care',20,{cursor:'next'});
 assert.equal(out.next,'after');assert.equal(out.total,73);assert.equal(out.papers[0].openAccess,false);assert.equal(out.papers[0].abstract,'');
});
test('PubMed pagination uses retstart and preserves accurate next offset and count',async t=>{
 t.mock.method(globalThis,'fetch',async url=>{
   const u=new URL(url);
   if(u.pathname.endsWith('esearch.fcgi')){assert.equal(u.searchParams.get('retstart'),'20');return new Response(JSON.stringify({esearchresult:{count:'41',idlist:['123']}}));}
   if(u.pathname.endsWith('esummary.fcgi'))return new Response(JSON.stringify({result:{123:{title:'Metadata only',pubtype:['Journal Article'],articleids:[{idtype:'doi',value:'10.1234/test'}]}}}));
   return new Response('<xml/>');
 });
 const out=await searchPubMedPage('care',20,20);
 assert.equal(out.next,21);assert.equal(out.total,41);assert.equal(out.papers[0].pmid,'123');assert.equal(out.papers[0].doi,'10.1234/test');
});

test('local perinatal care proposal suggests a country and a service-quality search without auto-running either',()=>{
 const f={search:'perinatal care AND Neonates delivered',question:'What is the quality of perinatal care provided to neonates delivered in EmONC facilities in Sudan?'};
 const options=proposalSearchSuggestions(f);
 assert.deepEqual(options.map(x=>x.query),['perinatal care AND newborn AND Sudan','quality of care AND EmONC AND Sudan']);
 assert.equal(broaderProposalQuery(options[0].query),'perinatal care AND newborn');
});
