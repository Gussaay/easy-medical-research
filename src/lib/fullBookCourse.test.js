import {test} from 'node:test';
import assert from 'node:assert/strict';
import {zipSync,strToU8} from 'fflate';
import {readFileSync} from 'node:fs';
import {COURSE_FORMAT,COURSE_ID,parseCourseZip,inspectCoursePackage,isActivity,learnerLesson,firestoreLesson,lessonStates,gradeQuiz,activityKey,validateExercise} from './fullBookCourse.js';
// This is invented test fixture material, not the book.
const quiz=(id,assessment)=>({id,kind:'quiz',assessment,title:id,passMark:80,questions:[{id:'question-a',question:'Example question?',kind:'mcq',options:['Yes','No'],correct:[0],explanation:'Example feedback'}]});
const fixture=()=>({format:COURSE_FORMAT,version:1,course:{id:COURSE_ID,title:'Synthetic test'},modules:[
  {id:'front-matter',title:'Start',order:0,sections:[{id:'how-to-study',title:'How to study',order:1,read:[
    {id:'text1',type:'paragraph',text:'Test content only.'},
    {id:'fac1',type:'note',label:'From your facilitator',text:'Manager-only test note'},
    {id:'video1',type:'video',title:'Demonstration',url:'',script:'TEST1'},
    {id:'pretest',type:'exercise',exerciseId:'pre-test'}
  ]}]},
  {id:'chapter-01',title:'Chapter',order:1,sections:[{id:'lesson-1',title:'Lesson',order:1,read:[
    {id:'heading',type:'heading',text:'Synthetic lesson'},
    {id:'table',type:'table',rows:[['Column 1','Column 2'],{cells:['Example','10']}]},
    {id:'figure',type:'image',path:'assets/test.png',caption:'Synthetic figure'},
    {id:'check',type:'question',text:'Select A',options:['A','B'],answer:0,explanation:'A is correct.'}
  ]},{id:'lesson-2',title:'Final',order:2,read:[
    {id:'text2',type:'paragraph',text:'Example summary.'},
    {id:'posttest',type:'exercise',exerciseId:'post-test'}
  ]}]}
],exercises:[quiz('pre-test','pre'),quiz('post-test','post')]});
const asset=new Uint8Array([137,80,78,71,13,10,26,10,0,0,0,0]);
const zip=(pkg,assets={'assets/test.png':asset})=>zipSync({'course.json':strToU8(JSON.stringify(pkg)),...assets});
test('private course dry run validates schema, references, mixed table representation and all referenced images offline',()=>{
  const result=parseCourseZip(zip(fixture()));
  assert.equal(result.report.valid,true,JSON.stringify(result.report.errors));
  assert.deepEqual(result.report.counts,{modules:2,lessons:3,blocks:10,activities:3,exercises:2,figures:1,videos:1,placeholders:1,facilitator:1});
  const original=result.pkg.modules[0].sections[0];
  assert.ok(original.read.some(b=>b.id==='fac1'));
  assert.ok(!learnerLesson(original).read.some(b=>b.id==='fac1'));
  assert.equal(isActivity(original.read.find(b=>b.id==='video1')),false);
  const lesson=result.pkg.modules[1].sections[0];
  const originalTable=lesson.read.find(b=>b.type==='table');
  originalTable.colSpans=[[1,1],[1,2]];
  const stored=firestoreLesson(lesson).read.find(b=>b.type==='table');
  assert.equal('colSpans' in stored,false);
  assert.deepEqual(stored.rows,[{cells:['Column 1','Column 2'],spans:[1,1]},{cells:['Example','10'],spans:[1,2]}]);
  assert.deepEqual(originalTable.colSpans,[[1,1],[1,2]],'source unchanged');
});
test('reject duplicate IDs, missing links, invalid answers, unsafe ZIP paths, and lessons completed only by placeholder video',()=>{
  let p=fixture();p.modules[1].sections[0].read.at(-1).answer=10;
  assert.ok(inspectCoursePackage(p,{'assets/test.png':asset}).errors.some(s=>s.includes('answer index')));
  p=fixture();p.exercises.pop();assert.ok(inspectCoursePackage(p,{'assets/test.png':asset}).errors.some(s=>s.includes('Missing linked exercise')));
  p=fixture();p.modules[1].sections[1].id='lesson-1';assert.ok(inspectCoursePackage(p,{'assets/test.png':asset}).errors.some(s=>s.includes('Duplicate lesson ID')));
  p=fixture();p.modules[0].sections[0].read=p.modules[0].sections[0].read.filter(b=>b.type!=='exercise');
  assert.ok(inspectCoursePackage(p,{'assets/test.png':asset}).errors.some(s=>s.includes('No required learning activity')));
  assert.throws(()=>parseCourseZip(zip(fixture(),{'../private.txt':strToU8('no')})),/Unexpected/);
  assert.equal(inspectCoursePackage(fixture(),{}).valid,false);
});
test('lesson completion uses stable activity IDs and enforces sequence independent of role',()=>{
  const p=fixture(),a=p.modules[0].sections[0],b=p.modules[1].sections[0],c=p.modules[1].sections[1],first=lessonStates(p.modules,{});
  assert.equal(first[a.id].locked,false);assert.equal(first[b.id].locked,true);
  const progress={[activityKey(b.id,b.read.at(-1))]:{done:true}};
  assert.equal(lessonStates(p.modules,progress)[c.id].locked,true);
  progress[activityKey(a.id,a.read.at(-1))]={done:true};
  assert.equal(lessonStates(p.modules,progress)[c.id].locked,false);
  // Moving a text note doesn't alter activity identity or completed status.
  const copy=fixture();copy.modules[0].sections[0].read.reverse();
  assert.equal(lessonStates(copy.modules,progress)[a.id].completed,true);
});
test('pretest completes on submission, posttest must pass; invalid/duplicate answer rejected',()=>{
  const p=fixture(),pre=p.exercises[0],post=p.exercises[1],wrong={'question-a':[1]},right={'question-a':[0]};
  assert.equal(gradeQuiz(pre,wrong).passed,true);
  assert.equal(gradeQuiz(pre,{}).passed,false);
  assert.equal(gradeQuiz(post,wrong).passed,false);
  assert.equal(gradeQuiz(post,right).passed,true);
  assert.equal(gradeQuiz(post,{'question-a':[0,0]}).passed,false);
  post.questions[0].correct=[5];assert.ok(validateExercise(post).length);
});
test('private paths explicitly gate learner, managers, unpublished facilitator and personal progress',()=>{
  const firestore=readFileSync(new URL('../../firestore.rules',import.meta.url),'utf8');
  const storage=readFileSync(new URL('../../storage.rules',import.meta.url),'utf8');
  assert.match(firestore,/match \/bookCourseBatches\/\{batch\}/);
  assert.match(firestore,/allow get: if courseManager\(\) \|\| \(learnerBookBatch\(batch\) && bookStatus\(batch\) == 'published'\)/);
  assert.match(firestore,/match \/facilitator\/\{id\} \{\s*allow get: if courseManager\(\)/);
  assert.match(firestore,/match \/bookProgress\/\{course\}\/activities\/\{key\} \{\s*allow read: if isMe\(uid\) && active\(\)/);
  assert.match(storage,/match \/bookCourses\/\{batch\}\/assets\/\{assetPath=\*\*\}/);
  assert.match(storage,/allow get: if courseManager\(\) \|\| currentBookBatch\(batch\)/);
  assert.match(firestore,/function bookDistributionOpen\(\) \{ return false; \}/);
  assert.match(storage,/function bookDistributionOpen\(\) \{ return false; \}/);
});
