import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { BookOpen, CheckCircle2, ChevronDown, GraduationCap, List, Lock, Play, AlertCircle } from 'lucide-react';
import { Sheet } from './ui.jsx';
import { companionPath } from '../lib/companionResources.js';
import { BOOK_COURSE_ID, MODULES } from '../lib/bookCourse.js';
import { activityKey, gradeQuiz, lessonStates, isFacilitator, orderedLessons } from '../lib/fullBookCourse.js';
import { loadCourseLesson, loadCourseExercise, readCourseAsset, loadCourseProgress, recordCourseActivity } from '../lib/fullBookCourseStore.js';
import { setActiveProject } from '../lib/projects.js';
import { projectToolUrl } from '../lib/projectscope.js';
import { openTeachingProject } from '../lib/bookProject.js';
import { useStore } from '../lib/store.js';
import { ResourceDownloads } from '../pages/Companion.jsx';

function Figure({batch,block}){
  const [src,setSrc]=useState(''),[error,setError]=useState('');
  useEffect(()=>{
    let live=true,owned='';
    readCourseAsset(batch,block.path).then(blob=>{
      if(!live)return;owned=URL.createObjectURL(blob);setSrc(owned);
    }).catch(e=>{if(live)setError(e.message);});
    return()=>{live=false;if(owned)URL.revokeObjectURL(owned);};
  },[batch,block.path]);
  return <figure className="space-y-1 rounded-xl border border-line overflow-hidden">
    {src?<img src={src} alt={block.alt||block.caption||'Book illustration'} className="mx-auto max-w-full h-auto" loading="lazy"/>:
      <p className="p-3 text-sm muted">{error?('Figure unavailable: '+error):'Loading figure…'}</p>}
    {(block.caption||block.page)&&<figcaption className="px-3 pb-3 text-sm muted">{block.caption}{block.page?' · Source page '+block.page:''}</figcaption>}
  </figure>;
}
function Video({video}){
  const [node,setNode]=useState(null),direct=/\.(mp4|webm|ogg)(?:\?|$)/i.test(video.url||'');
  const safe=typeof video.url==='string'&&/^https:\/\//i.test(video.url);
  const start=typeof video.start==='number'?video.start:0,end=typeof video.end==='number'?video.end:null;
  useEffect(()=>{if(node&&node.readyState>0)node.currentTime=start;},[node,start]);
  const isYouTube=safe&&/^(https:\/\/(?:www\.)?(?:youtube\.com|youtu\.be)\/)/i.test(video.url);
  let embed='';
  if(isYouTube){try{const u=new URL(video.url),id=u.hostname==='youtu.be'?u.pathname.slice(1):u.searchParams.get('v')||u.pathname.split('/').at(-1);if(/^[\w-]{11}$/.test(id||''))embed='https://www.youtube-nocookie.com/embed/'+id+'?start='+Math.floor(start)+(end?'&end='+Math.ceil(end):'');}catch{}}
  return <figure className="rounded-xl border border-line p-3 space-y-2">
    <figcaption className="font-semibold">{video.title||'Video demonstration'} {video.script&&<span className="chip text-xs">{video.script}</span>}</figcaption>
    {!safe?<div className="aspect-video flex flex-col items-center justify-center rounded-xl bg-slate-100 text-slate-600"><Play/>Video recording not yet added</div>:
      direct?<video className="w-full rounded-xl" controls preload="metadata" ref={setNode} src={video.url} onLoadedMetadata={e=>{e.currentTarget.currentTime=start;}} onTimeUpdate={e=>{if(end&&e.currentTarget.currentTime>=end)e.currentTarget.pause();}}/>:
      embed?<iframe title={video.title||'Video demonstration'} src={embed} loading="lazy" className="w-full aspect-video rounded-xl" allowFullScreen referrerPolicy="strict-origin-when-cross-origin"/>:
      <a className="btn-soft" href={video.url} target="_blank" rel="noreferrer">Open video {start||end?'(clip '+start+'–'+(end??'end')+' s)':''}</a>}
    {video.caption&&<p className="text-sm">{video.caption}</p>}
    {!safe&&<p className="muted text-xs">Placeholder does not block lesson progress.</p>}
  </figure>;
}
const plainCell=c=>typeof c==='object'&&c!==null?(c.text??''):String(c??'');
function Table({block}){
  const rows=block.rows.map(r=>Array.isArray(r)?r:r.cells);
  const colSpan=(i,j)=>block.rows[i]?.spans?.[j]||block.colSpans?.[i]?.[j]||1;
  return <div className="overflow-x-auto rounded-xl border border-line">{block.caption&&<p className="p-2 font-semibold">{block.caption}</p>}<table className="w-full text-sm border-collapse"><tbody>{rows.map((row,i)=><tr key={i} className={i===0?'bg-brand-50 font-semibold':'border-t border-line'}>{row.map((c,j)=>i===0?<th key={j} colSpan={colSpan(i,j)} scope="col" className="p-2 text-start align-top border-e border-line whitespace-pre-wrap">{plainCell(c)}</th>:<td key={j} colSpan={colSpan(i,j)} className="p-2 align-top border-e border-line whitespace-pre-wrap">{plainCell(c)}</td>)}</tr>)}</tbody></table></div>;
}
function Check({block,done,save}){
  const [selected,setSelected]=useState([]),[feedback,setFeedback]=useState(null),[busy,setBusy]=useState(false);
  const answers=Array.isArray(block.answers)?block.answers:[block.answer];
  const toggle=i=>setSelected(answers.length===1?[i]:selected.includes(i)?selected.filter(x=>x!==i):[...selected,i]);
  const submit=async()=>{
    const ok=selected.length===answers.length&&answers.every(x=>selected.includes(x));
    setFeedback(ok);setBusy(true);try{await save({done:ok,correct:ok,score:ok?100:0});}catch{ /* parent displays save error */ }finally{setBusy(false);}
  };
  return <fieldset className="card ux-knowledge space-y-3 border-brand-200">
    <legend className="font-bold text-brand-800">Knowledge check {done&&'✓'}</legend>
    <p className="whitespace-pre-wrap font-semibold">{block.text}</p>
    {block.options.map((o,i)=><label key={i} className="ux-choice flex gap-3 rounded-xl border border-line p-3 text-sm"><input type={answers.length===1?'radio':'checkbox'} name={'q-'+block.id} checked={selected.includes(i)} onChange={()=>toggle(i)}/>{o}</label>)}
    <button className="btn-primary" type="button" disabled={!selected.length||busy} onClick={submit}>Check answer</button>
    {feedback!==null&&<p role="status" className={'p-2 rounded-lg text-sm '+(feedback?'bg-emerald-50 text-emerald-900':'bg-amber-50 text-amber-900')}><strong>{feedback?'Correct. ':'Try again. '}</strong>{block.explanation||block.feedback}</p>}
    {done&&<p className="muted text-xs">Activity completed.</p>}
  </fieldset>;
}
function Reveal({block,done,save}){
  const [open,setOpen]=useState(false);
  return <div className="card ux-knowledge space-y-3 border-brand-200"><p className="font-semibold whitespace-pre-wrap">{block.text||block.prompt}</p>
    <button className="btn-soft" type="button" onClick={()=>{setOpen(!open);if(!open&&!done)save({done:true,correct:true,score:100}).catch(()=>{});}}>{open?'Hide worked answer':'Reveal worked answer'}</button>
    {open&&<p className="rounded-lg bg-brand-50 p-3 whitespace-pre-wrap">{block.answer}</p>}{done&&<p className="muted text-xs">Worked answer reviewed.</p>}
  </div>;
}
function Quiz({batch,block,done,save}){
  const [open,setOpen]=useState(false),[exercise,setExercise]=useState(null),[responses,setResponses]=useState({}),[result,setResult]=useState(null),[error,setError]=useState(''),[busy,setBusy]=useState(false);
  const load=async()=>{setOpen(true);setError('');setResult(null);setResponses({});try{setExercise(await loadCourseExercise(batch,block.exerciseId));}catch(e){setError(e.message);}};
  const correct=q=>Array.isArray(q.correct)?q.correct:[q.answer];
  const toggle=(q,i)=>{
    const existing=responses[q.id]||[];
    setResponses({...responses,[q.id]:correct(q).length===1?[i]:existing.includes(i)?existing.filter(x=>x!==i):[...existing,i]});
  };
  const submit=async()=>{
    const v=gradeQuiz(exercise,responses);if(!v.attempted)return;
    setBusy(true);setResult(v);
    try{await save({done:v.passed,correct:v.correct===v.total,score:v.score});}catch(e){setError(e.message);}finally{setBusy(false);}
  };
  return <div className="card ux-knowledge space-y-3 border-brand-200">
    <p className="font-semibold">{block.note||'Open the exercise'}</p>
    <button className="btn-primary" onClick={load} type="button">{done?'Review completed exercise':'Start exercise'} {done&&'✓'}</button>
    <Sheet open={open} onClose={()=>setOpen(false)} title={exercise?.title||'Loading exercise'}>
    {error&&<p role="alert"  className="text-red-700">{error}</p>}
      {exercise&&<div className="space-y-4">
        <p className="muted text-sm">{exercise.assessment==='pre'?'Complete the pre-test to establish a baseline. No minimum score is required.':('Pass mark: '+(exercise.passMark??80)+'%.')}</p>
        {exercise.questions.map((q,i)=><fieldset key={q.id} className="space-y-2 border-t border-line pt-2">
          <legend className="font-semibold">{i+1}. {q.question||q.text||q.title}</legend>
          {q.video&&<Video video={q.video}/>}
          {q.options.map((o,j)=><label key={j} className="ux-choice flex gap-3 p-3 border border-line rounded-xl text-sm"><input name={q.id} type={correct(q).length===1?'radio':'checkbox'} disabled={!!result} checked={(responses[q.id]||[]).includes(j)} onChange={()=>toggle(q,j)}/>{o}</label>)}
          {result&&<div className="p-2 bg-brand-50 rounded-lg text-sm"><strong>{result.feedback[i].correct?'Correct.':'Incorrect.'}</strong> Correct answer: {correct(q).map(j=>q.options[j]).join('; ')}. {q.explanation}{q.answerVideo&&<Video video={q.answerVideo}/>}</div>}
        </fieldset>)}
        {result?<div className="space-y-2"><p role="status" className="font-bold">{result.correct}/{result.total} correct ({Math.round(result.score)}%). {result.passed?'Activity complete.':'Review the answers and repeat the exercise.'}</p>
          {!result.passed&&<button className="btn-soft" onClick={()=>{setResponses({});setResult(null);}}>Retake exercise</button>}
          <button className="btn-primary" disabled={busy} onClick={()=>setOpen(false)}>{result.passed?'Close exercise':'Close and retry later'}</button>
        </div>:<button className="btn-primary" disabled={busy||!exercise.questions.every(q=>responses[q.id]?.length)} onClick={submit}>Submit answers</button>}
      </div>}
    </Sheet>
  </div>;
}
export function LessonBlock({batch,block,done,save}){
  if(isFacilitator(block))return null;
  if(block.type==='heading')return <h3 className="font-display text-lg font-bold whitespace-pre-wrap">{block.text}</h3>;
  if(block.type==='paragraph')return <p className="leading-relaxed whitespace-pre-wrap">{block.text}</p>;
  if(block.type==='list')return <ul className="list-disc ps-6 space-y-1">{block.items.map((x,i)=><li key={i} className="whitespace-pre-wrap">{typeof x==='object'?x.text:x}</li>)}</ul>;
  if(block.type==='table')return <Table block={block}/>;
  if(block.type==='image'||block.type==='page')return <Figure batch={batch} block={block}/>;
  if(block.type==='code')return <pre className="overflow-x-auto rounded-xl bg-slate-900 text-slate-100 p-3 text-sm">{block.text}</pre>;
  if(block.type==='note')return <aside className="rounded-xl bg-brand-50 p-3 whitespace-pre-wrap"><strong>{block.label&&block.label+' '}</strong>{block.text}</aside>;
  if(block.type==='video')return <Video video={block}/>;
  if(block.type==='question')return <Check block={block} done={done} save={save}/>;
  if(block.type==='reveal')return <Reveal block={block} done={done} save={save}/>;
  if(block.type==='exercise')return <Quiz batch={batch} block={block} done={done} save={save}/>;
  return null;
}
function Contents({course,lessonId,progress,setLesson}){
  const states=lessonStates(course.modules,progress);
  const [expanded,setExpanded]=useState(null);
  return <div className="space-y-2">{course.modules.map((m,mi)=>{
    const current=m.sections.some(l=>l.id===lessonId),first=states[m.sections[0].id],complete=m.sections.every(l=>states[l.id]?.completed);
    const show=expanded===null?current:expanded===m.id;
    return <section key={m.id} className="card ux-module p-3">
      <button type="button" onClick={()=>setExpanded(show?'':m.id)} aria-expanded={show} className="flex min-h-[48px] w-full items-center gap-3 text-start font-semibold"><span className="rounded-lg bg-brand-50 p-2">{complete?<CheckCircle2 size={17}/>:first?.locked?<Lock size={16}/>:mi+1}</span><span className="flex-1">{m.title}</span><ChevronDown size={17}/></button>
      {show&&<ul className="mt-2 space-y-1">{m.sections.map(l=>{
        const state=states[l.id]||{};
        return <li key={l.id}><button disabled={state.locked} onClick={()=>setLesson(l.id)} className={'w-full min-h-[48px] flex items-center gap-3 text-start p-3 rounded-xl border border-line '+(lessonId===l.id?'bg-brand-50':'')+(state.locked?' opacity-60':'')}>
          <span>{state.completed?<CheckCircle2 size={16}/>:state.locked?<Lock size={16}/>:<Play size={16}/>}</span>
          <span className="flex-1 text-sm">{l.title}</span><span className="muted text-xs">{state.locked?'Locked':state.completed?'Complete':state.done+'/'+state.total}</span></button></li>;
      })}</ul>}
    </section>;
  })}</div>;
}
export default function FullBookCourse({course}){
  const [progress,setProgress]=useState(null),[lessonId,setLessonId]=useState(''),[lesson,setLesson]=useState(null),[error,setError]=useState(''),[showContents,setShowContents]=useState(false);
  const [projects]=useStore('projects',[]),[datasets]=useStore('datasets',[]);
  const project=projects.find(p=>p?.syntheticTeaching===BOOK_COURSE_ID&&datasets.some(d=>d?.id===p.dataId&&d.syntheticTeaching===BOOK_COURSE_ID));
  const lessons=orderedLessons(course.modules);
  const states=lessonStates(course.modules,progress||{});
  useEffect(()=>{
    let live=true;setProgress(null);setLessonId('');setLesson(null);
    loadCourseProgress().then(p=>{
      if(!live)return;
      setProgress(p);
      const current=lessonStates(course.modules,p);
      setLessonId(lessons.find(l=>!current[l.id].locked&&!current[l.id].completed)?.id||lessons.at(-1)?.id||'');
    }).catch(e=>{if(live)setError(e.message);});
    return()=>{live=false;};
  },[course.id]);
  useEffect(()=>{
    if(!lessonId||!progress||states[lessonId]?.locked)return;
    let live=true;setLesson(null);setError('');
    loadCourseLesson(course.id,lessonId).then(l=>{if(live)setLesson(l);}).catch(e=>{if(live)setError(e.message);});
    return()=>{live=false;};
  },[lessonId,course.id]);
  const choose=id=>{if(progress&&!states[id]?.locked){setLessonId(id);setShowContents(false);if(typeof window!=='undefined')requestAnimationFrame(()=>document.getElementById('active-book-lesson')?.scrollIntoView({block:'start'}));}};
  const save=async(block,attempt)=>{
    if(!lesson||states[lesson.id]?.locked)return;
    try{
      const key=activityKey(lesson.id,block), result=await recordCourseActivity(key,attempt);
      setProgress(p=>({...p,[key]:result}));
    }catch(e){setError('Progress not saved: '+e.message);throw e;}
  };
  const current=lessons.find(l=>l.id===lessonId), index=lessons.findIndex(l=>l.id===lessonId), next=lessons[index+1];
  const completed=Object.values(states).filter(s=>s.completed).length;
  const chapterNo=Number(String(current?.moduleId||'').match(/(?:chapter|module)[-_]?(\d+)/i)?.[1]);
  const task=MODULES.find(m=>m.id===chapterNo);
  return <section className="space-y-3">
    <div className="ux-feature ux-course-hero space-y-2">
      <p className="ux-feature-label"><GraduationCap size={16}/> Main training course</p>
      <h2 className="ux-feature-heading">{course.title}</h2>
      <div className="flex items-center justify-between text-sm font-semibold"><span>Your progress</span><span>{lessons.length?Math.round(completed/lessons.length*100):0}%</span></div>
      <progress max={lessons.length||1} value={completed} className="ux-progress w-full" aria-label="Course progress"/>
      <p className="ux-feature-copy">{completed} of {lessons.length} lessons completed. Continue at your next unlocked lesson.</p>
      <div className="ux-feature-actions"><button type="button" className="ux-feature-primary" aria-expanded={showContents} onClick={()=>setShowContents(v=>!v)}><List size={17}/>{showContents?'Hide outline':'Chapter outline'}</button><Link className="ux-feature-secondary" to="/book"><BookOpen size={16}/> Read book</Link></div>
    </div>
      <details className="card space-y-2"><summary className="font-semibold">Synthetic register and companion downloads</summary>
      <ResourceDownloads/>
      {project?<Link className="btn-soft" to={'/project/'+encodeURIComponent(project.id)} onClick={()=>setActiveProject(project.id)}>Open my practice project</Link>:<button className="btn-soft" onClick={()=>{try{openTeachingProject();}catch(e){setError(e.message);}}}>Create my synthetic practice project</button>}
      <Link className="btn-ghost" to={companionPath(task?.id)}>Public chapter companion</Link>
    </details>
    {error&&<p role="alert" className="rounded-xl bg-red-50 text-red-800 p-3 text-sm"><AlertCircle size={16} className="inline"/> {error}</p>}
    {!progress?<p className="card text-sm">Loading your personal course progress…</p>:<>
      {showContents&&<Contents course={course} lessonId={lessonId} progress={progress} setLesson={choose}/>}
      {current&&!states[lessonId]?.locked&&<article id="active-book-lesson" className="card ux-lesson space-y-4 scroll-mt-24">
        <div className="ux-lesson-heading"><p className="eyebrow">{current.moduleTitle} · Lesson {index+1} of {lessons.length}</p><h2 className="font-display text-xl font-bold mt-1">{current.title}</h2></div>
        {lesson?.id===lessonId?<div className="space-y-4">{lesson.read.map(b=>{const activity=progress[activityKey(lesson.id,b)];return <div key={b.id}><LessonBlock batch={course.id} block={b} done={activity?.done===true} save={a=>save(b,a)}/>{activity&&<p className="muted text-xs mt-1">{activity.attempts} attempt{activity.attempts===1?'':'s'} · {activity.done?'Complete':'Review and retry'}</p>}</div>;})}</div>:<p className="muted">Loading lesson…</p>}
        {task&&<div className="rounded-xl bg-brand-50 p-3 space-y-2"><p className="font-semibold">Linked practical tool: {task.tool}</p><Link className="btn-ghost" to={companionPath(task.id)}>Chapter companion and worksheets</Link>{project?<Link to={projectToolUrl(task.to+(task.to==='/analysis'?'?data='+encodeURIComponent(project.dataId):task.to==='/data'?'?form='+encodeURIComponent(project.dataId):''),project.id)} onClick={()=>setActiveProject(project.id)} className="btn-soft">Open practice tool</Link>:<button className="btn-soft" onClick={()=>{try{openTeachingProject();}catch(e){setError(e.message);}}}>Create synthetic practice project</button>}</div>}
        <div className="border-t border-line pt-3"><p className="font-semibold text-sm">{states[lessonId].done}/{states[lessonId].total} required activities completed</p>
          {next?<button className="btn-primary w-full mt-2" disabled={!states[lessonId].completed} onClick={()=>choose(next.id)}>{states[lessonId].completed?'Next lesson: '+next.title:'Next lesson locked until activities are complete'}</button>:states[lessonId].completed?<p className="mt-2 font-bold text-emerald-700">Course activities complete.</p>:null}
        </div>
      </article>}
    </>}
  </section>;
}
