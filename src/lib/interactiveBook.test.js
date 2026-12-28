import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {normalizeBookSection,noNestedArrays,inspectBook,searchBook,findBookTarget,bookManifest,sourceLink,teachingCalculation} from './interactiveBook.js';
const b={format:'easy-medical-research-book',version:1,book:{id:'easy-paediatric-research-v1',title:'Test book'},sections:[{id:'sec-1',title:'Study examples',chapter:1,order:1,startPage:9,endPage:11,blocks:[{id:'h',type:'heading',text:'Study methods',sourcePage:9},{id:'a',type:'table',rows:[['Header','Other'],['FiO₂','25']],colSpans:[[1,1],[1,1]],sourcePage:10},{id:'i',type:'image',path:'assets/test.png',caption:'A useful figure',sourcePage:11}]}],references:[{label:'Figure 1.1',sectionId:'sec-1',blockId:'i',page:11}],glossary:[{term:'Study',definition:'Example',sectionId:'sec-1',blockId:'h',page:9}]};
test('book sections keep exact table rows/spans, image paths and reference anchors',()=>{
 assert.equal(inspectBook(b,{'assets/test.png':new Uint8Array([1])}).valid,true);
 const s=normalizeBookSection(b.sections[0]);assert.deepEqual(s.blocks[1].rows,[{cells:['Header','Other'],spans:[1,1]},{cells:['FiO₂','25'],spans:[1,1]}]);assert(noNestedArrays(s));assert(noNestedArrays(bookManifest(b)));
 assert.equal(inspectBook({...b,references:[{label:'Bad',sectionId:'sec-1',blockId:'missing',page:1}]},{'assets/test.png':new Uint8Array([1])}).valid,false);
 assert.equal(inspectBook(b,{}).valid,false);
});
test('find and search text, table values, captions, exact anchors and printed pages',()=>{
 assert.equal(searchBook(b.sections,'fio_2')[0].blockId,'a');
 assert.equal(searchBook(b.sections,'useful figure')[0].blockId,'i');
 assert.equal(searchBook(b.sections,'study methods')[0].blockId,'h');
 const m=bookManifest(b);assert.deepEqual(findBookTarget(m,{printedPage:10}),{section:'sec-1',anchor:'',printedPage:10});
 assert.deepEqual(findBookTarget(m,{anchor:'Figure 1.1'}),{section:'sec-1',anchor:'i'});
 assert.equal(sourceLink({doi:'10.1000/abc'}),'https://doi.org/10.1000/abc');assert.equal(sourceLink({url:'javascript:alert(1)'}),'');
});
test('sample size flags extreme approximation, risk and diagnostic counts, transfer bounds',()=>{
 assert.equal(teachingCalculation('prevalence',[10,10]).flag,true);assert.equal(teachingCalculation('prevalence',[20,5]).n,246);
 assert.equal(teachingCalculation('risk',[30,70,34,266]).rr.toFixed(2),'2.65');
 assert.equal(teachingCalculation('diagnostic',[25,10,5,60]).sensitivity.toFixed(2),'0.83');
 assert.equal(teachingCalculation('transfers',[0,8]).rd.toFixed(1),'13.1');
 assert.equal(teachingCalculation('transfers',[12,0]).rd.toFixed(1),'26.5');
 assert.equal(teachingCalculation('transfers',[13,0]),null);assert.equal(teachingCalculation('risk',[0,0,0,0]),null);
});
test('book rules restrict private sections and index to active publication and admin staging/undo',()=>{
 const rules=readFileSync(new URL('../../firestore.rules',import.meta.url),'utf8');
 assert.match(rules,/match \/bookSections\/\{id\} \{\s*allow get, list: if courseManager\(\) \|\| \(learnerBookBatch\(batch\) && bookStatus\(batch\) == 'published'\)/);
 assert.match(rules,/match \/bookIndex\/\{id\} \{\s*allow get: if courseManager\(\)/);
});

test('edition-linked general tools are standalone, never a stale active project',async()=>{
  const {standaloneBookToolPath}=await import('./interactiveBook.js');
  assert.equal(standaloneBookToolPath('/analysis?project=old&open=quality'),'/analysis?open=quality&text=1');
  assert.equal(standaloneBookToolPath('/proposal'),'/proposal?text=1');
  assert.equal(standaloneBookToolPath('/learn?chapter=5'),'/learn?chapter=5');
  assert.equal(standaloneBookToolPath('/companion?chapter=5'),'/companion?chapter=5');
  assert.equal(standaloneBookToolPath('https://evil.example/'),'');
});
