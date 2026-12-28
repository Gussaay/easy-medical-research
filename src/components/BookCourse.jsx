import { lazy, Suspense, useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ArrowRight, BookOpen, CheckCircle2, ChevronDown, GraduationCap, Lock } from 'lucide-react';
import { CopyButton } from './ui.jsx';
import { BOOK_COURSE_ID, BOOK_TITLE, BOOK_QUESTION, MODULES } from '../lib/bookCourse.js';
import { openTeachingProject } from '../lib/bookProject.js';
import { setActiveProject } from '../lib/projects.js';
import { useStore } from '../lib/store.js';
import { ResourceDownloads } from '../pages/Companion.jsx';
import { BOOK_DISTRIBUTION_PAUSED, BOOK_PAUSE_MESSAGE } from '../lib/bookDistribution.js';
const FullBookCourse=lazy(()=>import('./FullBookCourse.jsx'));

function TransferScenarios(){
  const [r,setR]=useState(0), [i,setI]=useState(0);
  return <section className="rounded-xl border border-line p-3 space-y-2 text-sm">
    <h3 className="font-semibold">What-if transfer outcomes (teaching only)</h3>
    <p>Assume how many of the unresolved transferred infants in each group died. This does not change any record.</p>
    <label className="block">Referred: {r} of 12 <input type="range" min="0" max="12" value={r} onChange={e=>setR(Number(e.target.value))} className="w-full"/></label>
    <label className="block">Inborn: {i} of 8 <input type="range" min="0" max="8" value={i} onChange={e=>setI(Number(e.target.value))} className="w-full"/></label>
    <p role="status" className="font-bold">Assumed risk difference: {((30+r)/112*100-(34+i)/308*100).toFixed(1)} percentage points</p>
    <p className="muted">Extreme bounds: 13.1 to 26.5 percentage points. These are scenarios, not a confidence interval. Restore the full source data and report unknowns separately.</p>
  </section>
}

function Lesson({ item, entry, onChange, project, initiallyOpen, locked }) {
  const correct = entry.answer === item.answer;
  const done = correct && (entry.taskDone || String(entry.taskResponse||'').trim().length>=10);
  const [show, setShow] = useState(!!initiallyOpen&&!locked);
  useEffect(() => { if (initiallyOpen) document.getElementById('chapter-'+item.id)?.scrollIntoView({block:'start'}); }, [initiallyOpen,item.id]);
  const to = project?.dataId && ['/data','/analysis'].includes(item.to) ? item.to+(item.to==='/data'?'?form=':'?data=')+encodeURIComponent(project.dataId) : item.to;
  return <section className="card space-y-3" id={'chapter-'+item.id}>
    <button className="flex w-full items-start gap-3 text-start" type="button" disabled={locked} onClick={() => setShow(!show)} aria-expanded={show&&!locked}>
      <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-brand-50 font-bold text-brand-800">{locked?<Lock size={18}/>:done ? <CheckCircle2 size={20} className="text-emerald-700"/> : item.id}</span>
      <span className="min-w-0 flex-1"><span className="block font-bold leading-6">{item.title}</span><span className="muted block text-sm">{locked?'Locked — complete earlier chapters.':item.hook}</span></span>
      <ChevronDown size={20} className={'mt-2 shrink-0 '+(show?'rotate-180':'')}/>
    </button>
    {show && !locked && <div className="space-y-3 border-t border-line pt-3">
      <p className="text-sm leading-relaxed">{item.learn}</p>
      <div className="rounded-xl bg-brand-50 p-3 text-sm leading-relaxed"><p className="font-semibold">Try it in Easy Medical Research</p>{item.task}</div>
      {item.id===6 && <TransferScenarios/>}
      {project ? <Link to={to} className="btn-primary inline-flex" onClick={() => setActiveProject(project.id)}>{item.tool} <ArrowRight size={17}/></Link> : <p className="muted text-sm">Create your synthetic practice project above to open the tool in that project.</p>}
      {project && item.id===2 && <Link className="btn-soft" to="/library" onClick={()=>setActiveProject(project.id)}>My library</Link>}
      {project && item.id===9 && <div className="flex flex-wrap gap-2">{[['Verify references','/verify'],['Journal finder','/publishing?tab=journals'],['Reviewer comments','/comments?part=reviewers']].map(([label,path])=><Link key={path} className="btn-soft" to={path} onClick={()=>setActiveProject(project.id)}>{label}</Link>)}</div>}
      <fieldset className="space-y-2"><legend className="mb-2 font-semibold">{item.question}</legend>
        {item.options.map((answer,idx)=><label key={answer} className="flex cursor-pointer items-start gap-3 rounded-xl border border-line p-3 text-sm"><input type="radio" name={'quiz-'+item.id} className="mt-1" checked={entry.answer===idx} onChange={()=>onChange({...entry,answer:idx})}/>{answer}</label>)}
      </fieldset>
      {entry.answer !== undefined && <p role="status" className={'rounded-xl p-3 text-sm leading-relaxed '+(correct?'bg-emerald-50 text-emerald-900':'bg-amber-50 text-amber-900')}><strong>{correct?'Correct. ':'Try again. '}</strong>{item.feedback}</p>}
      {entry.taskDone ? <p className="muted text-xs">Previous practical-task completion preserved.</p> : <label className="block text-sm font-semibold">Record one takeaway or result from your practical task (synthetic only; no patient data)
        <textarea className="input w-full mt-2" rows={3} value={entry.taskResponse||''} onChange={e=>onChange({...entry,taskResponse:e.target.value.slice(0,1000)})} placeholder="Write your result or observation…"/>
      </label>}
      <p className="muted text-xs">{done?'Module complete (self-directed task plus correct assessment).':'Answer the knowledge check correctly and complete the practical task to mark this module complete.'}</p>
    </div>}
  </section>;
}

export default function BookCourse() {
  const [account] = useStore('account', null);
  const [cloud] = useStore('cloud', {});
  const [projects] = useStore('projects', []);
  const [datasets] = useStore('datasets', []);
  const [progress,setProgress] = useStore('bookCourseProgress:'+ (account?.uid || 'local'), {});
  const [params] = useSearchParams();
  const [error,setError] = useState('');
  const [full,setFull]=useState(undefined),[loadError,setLoadError]=useState('');
  useEffect(()=>{
    let live=true;
    if(account?.uid && cloud.authChecked)import('../lib/fullBookCourseStore.js').then(m=>m.publishedCourse()).then(c=>{if(live)setFull(c);}).catch(e=>{if(live){setFull(null);setLoadError(e.message);}});
    else if(!account?.uid)setFull(null);
    return()=>{live=false;};
  },[account?.uid,cloud.authChecked]);
  const project = projects.find(p=>p?.syntheticTeaching===BOOK_COURSE_ID && datasets.some(d=>d?.id===p.dataId && d.syntheticTeaching===BOOK_COURSE_ID));
  const finished=m=>progress[m.id]?.answer===m.answer && (progress[m.id]?.taskDone||String(progress[m.id]?.taskResponse||'').trim().length>=10);
  let unlocked=true;
  const states=Object.fromEntries(MODULES.map(m=>{const locked=!unlocked;unlocked=unlocked&&finished(m);return [m.id,{locked,complete:!locked&&finished(m)}];}));
  const done=MODULES.filter(m=>states[m.id].complete);
  const first = MODULES.find(m=>String(m.id)===params.get('chapter'));
  const sequence = MODULES;
  if(BOOK_DISTRIBUTION_PAUSED)return <section className="card space-y-3"><h2 className="font-display text-lg font-bold">{BOOK_TITLE} · Guided course</h2><p>{BOOK_PAUSE_MESSAGE}</p><Link className="btn-primary" to="/companion">Open the eleven independent workshops</Link><Link className="btn-soft" to="/learn?tab=books">Supplementary open resources</Link></section>;
  if(full) return <Suspense fallback={<p className="card">Loading full course…</p>}><FullBookCourse course={full}/></Suspense>;
  if(full===undefined && account?.uid)return <p className="card">Checking for published book course…</p>;
  return <>
    <section className="card space-y-3 bg-brand-800 text-white">
      <p className="flex items-center gap-2 font-extrabold"><GraduationCap size={20}/> Book companion practice pathway</p>
      <h2 className="font-display text-xl font-semibold">{BOOK_TITLE}</h2>
      <p className="text-sm leading-relaxed text-brand-100">The full private book course has not yet been activated. This companion pathway remains available in 11 linked chapters. Supplementary books and courses are separate.</p>
      {loadError&&<p className="text-xs text-brand-100">Full edition could not be loaded. {loadError}</p>}
      {['admin','super_user'].includes(account?.role)&&<Link className="btn-soft" to="/admin?tab=bookcourse">Manage book course</Link>}
      <p className="font-semibold">{done.length} of {MODULES.length} modules complete</p>
      <progress className="h-2 w-full" max={MODULES.length} value={done.length}/>
    </section>
    <section className="card space-y-3">
      <h2 className="font-display text-lg font-bold">The Neonatal Register Training Project</h2>
      <p className="font-semibold text-brand-700">420 newborns · 20 unknown outcomes</p>
      <p className="text-sm leading-relaxed">{BOOK_QUESTION}</p>
      <p className="muted text-sm">Synthetic data, never patient information. A new practice-only project will be created; your other research is not changed.</p>
      {project ? <Link to={'/project/'+encodeURIComponent(project.id)} onClick={()=>setActiveProject(project.id)} className="btn-primary"><BookOpen size={18}/> Open my practice project</Link> :
        <button className="btn-primary" type="button" onClick={()=>{try{openTeachingProject();setError('');}catch(e){setError(e.message);}}}>Create my practice project <ArrowRight size={17}/></button>}
      {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
      <ResourceDownloads/>
      <Link className="btn-ghost" to="/companion">Public book companion <ArrowRight size={16}/></Link>
    </section>
    {sequence.map(m=><Lesson key={m.id+(first?.id===m.id?'-featured':'')} item={m} locked={states[m.id].locked} initiallyOpen={first?.id===m.id} entry={progress[m.id]||{}} onChange={entry=>setProgress({...progress,[m.id]:entry})} project={project}/>)}
    <section className="card space-y-3"><h2 className="font-bold">Practice portfolio</h2>
      <p className="muted text-sm">This is a self-directed progress record, not a qualification or proof of independent competence.</p>
      <CopyButton label="Copy my progress and task list" text={[BOOK_TITLE+' — practice portfolio (synthetic project)', ...done.map(m=>m.id+'. '+m.title+': '+m.task),done.length+' of 11 modules completed.'].join('\n')}/>
    </section>
  </>;
}
