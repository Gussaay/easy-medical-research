// The private course contract is content-agnostic; the copyrighted book is
// imported by its owner from a local ZIP, never bundled or committed here.
import { unzipSync, strFromU8 } from 'fflate';
import { inspectBook } from './interactiveBook.js';
import { BOOK_COURSE_ID } from './bookCourse.js';
export const COURSE_FORMAT = 'easy-medical-research-course';
export const COURSE_VERSION = 1;
export const COURSE_ID = BOOK_COURSE_ID;
const MB = 1024 * 1024;
export const IMPORT_LIMITS = { zip: 150*MB, expanded: 300*MB, json:20*MB, image:10*MB, lesson:700000, exercise:700000, assetCount:2000, lessons:500 };
const types = new Set(['heading','paragraph','list','table','image','page','code','note','video','question','reveal','exercise']);
const facilitatorLabels = new Set(['from your facilitator','course timetable']);
const text = v => typeof v === 'string' && Boolean(v.trim());
const arr = v => Array.isArray(v) ? v : [];
const idOk = id => typeof id === 'string' && /^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,119}$/.test(id) && !['__proto__','constructor','prototype'].includes(id);
export const isFacilitator = block => block?.type === 'note' && facilitatorLabels.has(String(block.label||'').trim().toLowerCase());
export const assetPathOk = path => typeof path === 'string' && /^assets\/[a-zA-Z0-9_.\/-]+\.(?:png|jpe?g|webp)$/i.test(path) && !path.split('/').some(x=>!x||x==='.'||x==='..') && path.length<300;
export const imageType = path => /\.png$/i.test(path)?'image/png':/\.webp$/i.test(path)?'image/webp':'image/jpeg';
const safeVideo = value => {
  if (!value) return true;
  if (typeof value !== 'string') return false;
  try { const u = new URL(value); return u.protocol==='https:' && !u.username && !u.password; } catch { return false; }
};
function fileMatches(bytes,type){
  if (!bytes || bytes.length<12) return false;
  if(type==='image/png') return bytes[0]===137 && bytes[1]===80 && bytes[2]===78 && bytes[3]===71 && bytes[4]===13 && bytes[5]===10 && bytes[6]===26 && bytes[7]===10;
  if(type==='image/jpeg') return bytes[0]===255 && bytes[1]===216 && bytes[2]===255;
  return String.fromCharCode(...bytes.slice(0,4))==='RIFF' && String.fromCharCode(...bytes.slice(8,12))==='WEBP';
}
const size = x => new TextEncoder().encode(JSON.stringify(x)).length;
const questionText = q => q.question ?? q.text ?? q.title;
const quizAnswers = q => Array.isArray(q.correct)?q.correct:Number.isInteger(q.answer)?[q.answer]:[];
function validateQuizQuestion(q,label,errors){
  if (!q || typeof q!=='object') {errors.push(label+': missing quiz question.');return;}
  if(!text(questionText(q)))errors.push(label+': empty question.');
  if(!idOk(q.id))errors.push(label+': missing/invalid question ID.');
  const types= ['mcq','tf'];
  if(!types.includes(q.kind||'mcq'))errors.push(label+': question must be mcq or tf.');
  if(!Array.isArray(q.options)||q.options.length<2||q.options.length>20||!q.options.every(text))errors.push(label+': invalid options.');
  if(!quizAnswers(q).length||quizAnswers(q).some(i=>!Number.isInteger(i)||i<0||i>=arr(q.options).length)||new Set(quizAnswers(q)).size!==quizAnswers(q).length)
    errors.push(label+': correct answer index outside options or duplicate.');
  for(const v of [q.video,q.answerVideo]) if(v && (!safeVideo(v.url)||!clipOk(v)))errors.push(label+': invalid video URL or clip.');
}
const clipOk = b => (b.start==null||(Number.isFinite(b.start)&&b.start>=0)) && (b.end==null||(Number.isFinite(b.end)&&b.end>(b.start||0)));
export function validateExercise(e){
  const errors=[];
  if(!e||!idOk(e.id)||!text(e.title)||e.kind!=='quiz') return ['Exercise must have a valid ID, title, and kind "quiz".'];
  if(!arr(e.questions).length||arr(e.questions).length>100)errors.push('Exercise '+e.id+': requires 1–100 questions.');
  const ids=new Set();
  arr(e.questions).forEach((q,i)=>{
    validateQuizQuestion(q,e.id+' question '+(i+1),errors);
    if(ids.has(q?.id))errors.push(e.id+': duplicate question ID '+q?.id);
    ids.add(q?.id);
  });
  if(e.passMark!=null && (!Number.isFinite(e.passMark)||e.passMark<0||e.passMark>100))errors.push(e.id+': invalid pass mark.');
  if(size(e)>IMPORT_LIMITS.exercise)errors.push(e.id+': exercise exceeds document size limit.');
  return errors;
}
// Placeholder videos are visual aids, never a required activity; every lesson
// needs a check, reveal or exercise after its teaching content.
export const isActivity = block => ['question','reveal','exercise'].includes(block?.type);
export const activityKey = (lessonId,block) => lessonId+'--'+block.id;
export const lessonActivities = lesson => Array.isArray(lesson?.read) ? lesson.read.filter(isActivity) : arr(lesson?.activityIds).map(id=>({id}));
export const lessonComplete = (lesson,progress={}) => {
  const activities=lessonActivities(lesson);
  return activities.length>0&&activities.every(b=>progress[activityKey(lesson.id,b)]?.done===true);
};
export function orderedLessons(modules){
  return arr(modules).flatMap(m=>arr(m.sections).map(lesson=>({...lesson,moduleId:m.id,moduleTitle:m.title})));
}
export function lessonStates(modules,progress={}){
  const states={};let unlocked=true;
  for(const l of orderedLessons(modules)){
    const completed=lessonComplete(l,progress);
    const done=lessonActivities(l).filter(b=>progress[activityKey(l.id,b)]?.done===true).length;
    states[l.id]={locked:!unlocked,completed:unlocked&&completed,done,total:lessonActivities(l).length};
    unlocked=unlocked&&completed;
  }
  return states;
}
// Expose only learner content to reader documents. Facilitator notes are separate
// manager-only documents, not merely hidden by JSX.
export function learnerLesson(l){return {...l,read:arr(l.read).filter(b=>!isFacilitator(b))};}
// Firestore supports arrays of maps, but not nested arrays. Preserve exact
// table cells and merged-column information inside row maps; no source text
// is changed or omitted. Facilitator notes are separately stored.
export function firestoreLesson(l){
  const lesson=learnerLesson(l);
  return {...lesson,read:lesson.read.map(b=>{
    if(b.type!=='table')return b;
    const {rows,colSpans,...rest}=b;
    return {...rest,rows:rows.map((r,i)=>({
      ...(Array.isArray(r)?{cells:r}:r),
      ...((Array.isArray(colSpans?.[i]))?{spans:colSpans[i]}:{})
    }))};
  })};
}

export function gradeQuiz(exercise,responses){
  const questions=arr(exercise.questions);
  const attempted=questions.every(q=>Array.isArray(responses[q.id])&&responses[q.id].length>0);
  let correct=0;
  const feedback=questions.map(q=>{
    const selected=responses[q.id]||[];
    const target=quizAnswers(q);
    const ok=selected.length===target.length&&target.every(x=>selected.includes(x));
    if(ok)correct++;
    return {id:q.id,correct:ok,expected:target};
  });
  const score=questions.length?correct/questions.length*100:0;
  return {attempted,correct,total:questions.length,score,passed:attempted&&(exercise.assessment==='pre'||score>=(exercise.passMark??80)),feedback};
}
function validateBlock(b,label,errors,usedAssets,linkedExercises){
  if(!b||typeof b!=='object'||!types.has(b.type)){errors.push(label+': unknown block type '+(b?.type||''));return;}
  if(!idOk(b.id))errors.push(label+': invalid block ID.');
  if(['heading','paragraph','code','note'].includes(b.type)&&!text(b.text))errors.push(label+': empty text.');
  if(b.type==='list'&&(!arr(b.items).length||!arr(b.items).every(x=>text(x)||text(x?.text))))errors.push(label+': empty/invalid list.');
  if(b.type==='table'){
    const rows=arr(b.rows).map(r=>Array.isArray(r)?r:r?.cells);
    if(!rows.length||rows.some(r=>!Array.isArray(r)||!r.length||r.length>30||r.some(c=>typeof c!=='string'&&typeof c!=='number'&&c!=null&&!text(c?.text))))errors.push(label+': invalid table rows.');
    if(b.colSpans!=null && (!Array.isArray(b.colSpans)||b.colSpans.length!==rows.length||b.colSpans.some((span,i)=>!Array.isArray(span)||span.length!==rows[i]?.length||span.some(n=>!Number.isInteger(n)||n<1||n>30))))errors.push(label+': invalid table column spans.');
  }
  if(['image','page'].includes(b.type)){
    if(!assetPathOk(b.path))errors.push(label+': invalid relative asset path.');
    else usedAssets.add(b.path);
  }
  if(b.type==='video'&&(!text(b.script)||!safeVideo(b.url)||!clipOk(b)))errors.push(label+': invalid video code, URL or clip.');
  if(b.type==='question')validateQuizQuestion({...b,kind:'mcq',question:b.text,correct:Array.isArray(b.answers)?b.answers:[b.answer]},label,errors);
  if(b.type==='reveal'&&(!text(b.text??b.prompt)||!text(b.answer)))errors.push(label+': reveal needs question and answer.');
  if(b.type==='exercise'){
    if(!idOk(b.exerciseId))errors.push(label+': invalid exercise reference.');
    else linkedExercises.add(b.exerciseId);
  }
}
export function inspectCoursePackage(pkg,assets={},book=null){
  const errors=[], warnings=[], usedAssets=new Set(), linkedExercises=new Set(), lessonIds=new Set(), moduleIds=new Set(), eids=new Set();
  let lessons=0, blocks=0, activities=0, videos=0, placeholders=0, facilitator=0;
  if(!pkg||pkg.format!==COURSE_FORMAT||pkg.version!==COURSE_VERSION)errors.push('Unsupported course format/version.');
  if(pkg?.course?.id!==COURSE_ID||!text(pkg?.course?.title))errors.push('Package must identify the Easy Paediatric Research Guide course.');
  const modules=arr(pkg?.modules), exercises=arr(pkg?.exercises);
  if(!modules.length||modules.length>50)errors.push('Invalid module count.');
  if(exercises.length>500)errors.push('Too many quizzes.');
  let mo=-Infinity;
  for(const m of modules){
    if(!idOk(m?.id)||!text(m.title)||!Number.isInteger(m.order)||m.order<=mo)errors.push('Invalid module ID/title or non-increasing order.');
    mo=m?.order;
    if(moduleIds.has(m?.id))errors.push('Duplicate module ID '+m?.id);moduleIds.add(m?.id);
    if(!arr(m?.sections).length)errors.push('Module '+m?.id+': no lessons.');
    let so=-Infinity;
    for(const l of arr(m?.sections)){
      lessons++;
      if(!idOk(l?.id)||!text(l.title)||!Number.isInteger(l.order)||l.order<=so)errors.push('Invalid lesson ID/title or non-increasing order in '+m?.id);
      so=l?.order;
      if(lessonIds.has(l?.id))errors.push('Duplicate lesson ID '+l?.id);lessonIds.add(l?.id);
      if(arr(l?.see).length||arr(l?.practise).length)errors.push('Put all lesson blocks in read: '+l?.id);
      if(!arr(l?.read).length)errors.push('Empty lesson '+l?.id);
      if(size(l)>IMPORT_LIMITS.lesson)errors.push('Lesson too large for safe storage '+l?.id);
      if(arr(l?.read).length>20)warnings.push(l?.id+': '+arr(l?.read).length+' blocks; consider a natural split.');
      const ids=new Set();let previousContent=false, gap=0;
      for(const b of arr(l?.read)){
        blocks++;
        if(ids.has(b?.id))errors.push(l?.id+': duplicate block ID '+b?.id);ids.add(b?.id);
        validateBlock(b,l?.id+'/'+b?.id,errors,usedAssets,linkedExercises);
        if(isFacilitator(b)){facilitator++;continue;}
        if(b?.type==='video'){videos++;if(!b.url)placeholders++;}
        if(isActivity(b)){
          activities++;
          if(!previousContent)warnings.push(l?.id+': activity precedes lesson content (allowed only for explicitly marked practice).');
          if(gap>3000)warnings.push(l?.id+': '+gap+' reading characters before this check.');
          gap=0;
        }else if(!['video'].includes(b?.type)){
          previousContent=true;
          gap+=typeof b?.text==='string'?b.text.length:size(b);
        }
      }
      if(gap>3000)warnings.push(l?.id+': '+gap+' reading characters after last check.');
      if(!lessonActivities(l).length)errors.push('No required learning activity in '+l?.id+'; video placeholder alone is not enough.');
    }
  }
  if(lessons>IMPORT_LIMITS.lessons)errors.push('Too many lessons.');
  for(const e of exercises){
    errors.push(...validateExercise(e));
    if(eids.has(e?.id))errors.push('Duplicate exercise ID '+e?.id);eids.add(e?.id);
  }
  for(const id of linkedExercises)if(!eids.has(id))errors.push('Missing linked exercise '+id);
  for(const id of eids)if(!linkedExercises.has(id))warnings.push('Unlinked exercise '+id);
  const first=modules[0]?.sections?.[0], last=modules.at(-1)?.sections?.at(-1);
  const assessment = (l, kind) => arr(l?.read).at(-1)?.type==='exercise' && exercises.some(e=>e.id===arr(l?.read).at(-1).exerciseId&&(e.assessment===kind||new RegExp(kind+'-?test','i').test(e.id||'')));
  if(!assessment(first,'pre'))errors.push('The first lesson must end with the pre-test exercise.');
  if(!assessment(last,'post'))errors.push('The last lesson must end with the post-test exercise.');
  const bookReport=book?inspectBook(book,assets):null;
  if(bookReport){errors.push(...bookReport.errors);warnings.push(...bookReport.warnings);bookReport.assetPaths.forEach(p=>usedAssets.add(p));}
  for(const path of usedAssets){
    const asset=assets[path];
    if(!asset||!asset.length||asset.length>IMPORT_LIMITS.image||!fileMatches(asset,imageType(path)))errors.push('Missing, invalid or oversized image '+path);
  }
  for(const path of Object.keys(assets))if(!usedAssets.has(path))errors.push('Unreferenced image: '+path);
  if(usedAssets.size>IMPORT_LIMITS.assetCount)errors.push('Too many images.');
  return {valid:errors.length===0,errors,warnings,counts:{...(bookReport?.counts||{}),modules:modules.length,lessons,blocks,activities,exercises:exercises.length,figures:usedAssets.size,videos,placeholders,facilitator},assetPaths:[...usedAssets]};
}
export function parseCourseZip(bytes){
  if(!(bytes instanceof Uint8Array)||!bytes.length||bytes.length>IMPORT_LIMITS.zip)throw Error('Choose a course ZIP up to 150 MB.');
  let total=0,num=0; const names=new Set();
  const files=unzipSync(bytes,{filter:info=>{
    if(names.has(info.name))throw Error('Duplicate ZIP path: '+info.name);names.add(info.name);
    if(info.name.endsWith('/') && /^assets\/(?:[a-zA-Z0-9_.-]+\/)*$/.test(info.name) && !info.name.split('/').some(x=>x==='.'||x==='..'))return false;
    if(!['course.json','book.json'].includes(info.name)&&!assetPathOk(info.name))throw Error('Unexpected/private unsafe ZIP entry: '+info.name);
    if(++num>IMPORT_LIMITS.assetCount+2)throw Error('Too many ZIP entries.');
    if(info.originalSize>(['course.json','book.json'].includes(info.name)?IMPORT_LIMITS.json:IMPORT_LIMITS.image))throw Error('Oversized ZIP entry: '+info.name);
    total+=info.originalSize;if(total>IMPORT_LIMITS.expanded)throw Error('Expanded package exceeds 300 MB.');
    return true;
  }});
  if(!files['course.json'])throw Error('ZIP must contain course.json at its root.');
  let pkg;try{pkg=JSON.parse(strFromU8(files['course.json']));}catch{throw Error('Invalid course.json.');}
  let book=null;if(files['book.json']){try{book=JSON.parse(strFromU8(files['book.json']));if(!book)throw Error();}catch{throw Error('Invalid book.json.');}}
  const assets=Object.fromEntries(Object.entries(files).filter(([path])=>!['course.json','book.json'].includes(path)));
  const report=inspectCoursePackage(pkg,assets,book);
  return {pkg,book,assets,report};
}
