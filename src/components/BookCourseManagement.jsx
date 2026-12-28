import { BOOK_DISTRIBUTION_PAUSED } from '../lib/bookDistribution.js';
import { useEffect, useState } from 'react';
import { parseCourseZip } from '../lib/fullBookCourse.js';
import { listCourseImports, importCourseDraft, activateCourseBatch, revertCourseBatch, undoCourseBatch, loadCourseExercise, editDraftExercise, loadCourseLesson, loadFacilitatorNotes, loadInteractiveSection, loadInteractiveBook } from '../lib/fullBookCourseStore.js';
import { BookContent } from './InteractiveBook.jsx';
import { LessonBlock } from './FullBookCourse.jsx';
function Confirmation({phrase,label,onConfirm,disabled=false}){
  const [input,setInput]=useState('');
  return <div className="rounded-xl border border-line p-3 space-y-2">
    <label className="text-sm">Type <strong>{phrase}</strong> to confirm
      <input className="input w-full mt-1" value={input} disabled={disabled} onChange={e=>setInput(e.target.value)} placeholder={phrase}/>
    </label>
    <button className="btn-primary w-full" disabled={disabled||input!==phrase} onClick={()=>{setInput('');onConfirm(phrase);}}>{label}</button>
  </div>;
}
export default function BookCourseManagement(){
  const [preview,setPreview]=useState(null),[filename,setFilename]=useState(''),[status,setStatus]=useState(null),[busy,setBusy]=useState(''),[error,setError]=useState(''),[imports,setImports]=useState({imports:[],active:null}),[selected,setSelected]=useState(''),[exerciseId,setExerciseId]=useState(''),[exercise,setExercise]=useState(''),[lessonId,setLessonId]=useState(''),[lesson,setLesson]=useState(null),[notes,setNotes]=useState([]);
  const [bookPreview,setBookPreview]=useState(null);
  const refresh=async()=>{try{setImports(await listCourseImports());}catch(e){setError(e.message);}};
  useEffect(()=>{refresh();},[]);
  const current=imports.imports.find(b=>b.id===selected);
  const select=id=>{setBookPreview(null);setSelected(id);setExerciseId('');setExercise('');setLessonId('');setLesson(null);setNotes([]);};
  const run=async(name,fn)=>{if(busy)return;setBusy(name);setError('');setStatus(null);try{const id=await fn();await refresh();if(typeof id==='string')select(id);setStatus({message:'Completed: '+name});}catch(e){setError(e.message);}finally{setBusy('');}};
  const parse=async(file)=>{
    if(!file)return;setBusy('dry run');setError('');setPreview(null);setFilename(file.name);
    try{if(file.size>150*1024*1024)throw Error('ZIP exceeds 150 MB.');const result=parseCourseZip(new Uint8Array(await file.arrayBuffer()));setPreview(result);}
    catch(e){setError(e.message);}finally{setBusy('');}
  };
  return <section className="space-y-3">
    <div className="card space-y-2"><h2 className="font-display text-xl font-bold">Private book course management</h2>
      <p className="text-sm">Choose the author-approved course ZIP from your device. Preview validates every lesson, quiz, image and reference locally; nothing is uploaded during the dry run. Import creates an unpublished batch. Publish is a separate confirmed action.</p>
      <p className="muted text-xs">{BOOK_DISTRIBUTION_PAUSED?'Learner distribution is paused for the publishing trial. The stored publication pointer and all learner progress remain intact. Only managers can preview.':'Only course managers can write. Unpublished lessons and facilitator notes are never visible to learners. No existing projects or learner progress are modified by any import.'}</p>
      <input aria-label="Private course package ZIP" type="file" accept=".zip,application/zip" disabled={!!busy} onChange={e=>parse(e.target.files?.[0])}/>
    </div>
    {busy&&<p role="status" className="card font-semibold text-sm">{busy}…</p>}
    {status&&<p role="status" className="card text-sm">{status.message||((status.importBatch||'')+' · '+status.done+'/'+status.total)}</p>}
    {error&&<p role="alert" className="card text-red-800 text-sm">{error}</p>}
    {preview&&<div className="card space-y-3">
      <h3 className="font-bold">Dry-run preview · {filename}</h3>
      <p className={preview.report.valid?'text-emerald-700':'text-red-700'}>{preview.report.valid?'Validation passed. Nothing uploaded.':'Validation failed. No import available.'}</p>
      <div className="grid grid-cols-2 gap-2">{Object.entries(preview.report.counts).map(([k,v])=><p key={k} className="rounded-lg bg-brand-50 p-2 text-sm"><span className="font-bold">{v}</span> {k}</p>)}</div>
      <p className="font-semibold">{preview.pkg.course?.title}</p>
      <p className="text-sm">Active edition: {imports.active||'none'}. New version is independent and does not replace this automatically.</p>
      {(preview.report.errors.length>0||preview.report.warnings.length>0)&&<details open={!preview.report.valid}><summary>Validation details ({preview.report.errors.length} errors; {preview.report.warnings.length} review warnings)</summary><ul className="text-sm list-disc ps-5">{[...preview.report.errors,...preview.report.warnings].map((v,i)=><li key={i}>{v}</li>)}</ul></details>}
      {preview.pkg.modules?.map(m=><details key={m.id}><summary className="font-semibold">{m.title} · {m.sections?.length||0} lessons</summary><ol className="text-sm list-decimal ps-5">{m.sections?.map(l=><li key={l.id}>{l.title}</li>)}</ol></details>)}
      {preview.book&&<details><summary className="font-semibold">Interactive book · {preview.book.sections.length} sections</summary><ul className="text-sm list-disc ps-5">{preview.book.sections.map(s=><li key={s.id}>{s.title} · pp. {s.startPage}–{s.endPage}</li>)}</ul></details>}
      {preview.report.valid&&<Confirmation phrase="IMPORT DRAFT" label="Upload unpublished draft (confirmed)" disabled={!!busy} onConfirm={confirm=>run('Import draft',async()=>{const id=await importCourseDraft(preview,confirm,setStatus);setPreview(null);return id;})}/>}
    </div>}
    <div className="card space-y-2"><h3 className="font-bold">Imported editions</h3><button className="btn-soft" onClick={refresh} disabled={!!busy}>Refresh editions</button>{!imports.imports.length&&<p className="muted text-sm">No imported versions detected.</p>}
      {imports.imports.map(b=><button type="button" key={b.id} className={'w-full text-start rounded-xl p-3 border border-line '+(selected===b.id?'bg-brand-50':'')} onClick={()=>select(b.id)}><span className="font-semibold">{b.title}</span><span className="muted block text-xs">{b.id} · {b.id===imports.active?'ACTIVE':b.status} · {b.counts?.lessons||0} lessons</span></button>)}
    </div>
    {current&&<div className="card space-y-3">
      <h3 className="font-bold">Manage {current.title}</h3><p className="muted text-xs">{current.id} · {current.status}</p>
      {!BOOK_DISTRIBUTION_PAUSED&&current.status==='draft'&&<Confirmation phrase="PUBLISH COURSE" label="Activate this complete draft for signed-in learners" disabled={!!busy} onConfirm={c=>run('Publish course',()=>activateCourseBatch(current.id,c))}/>}
      {!BOOK_DISTRIBUTION_PAUSED&&current.id===imports.active&&<Confirmation phrase="REVERT PUBLICATION" label="Restore previous edition / withdraw current" disabled={!!busy} onConfirm={c=>run('Revert publication',()=>revertCourseBatch(current.id,c))}/>}
      {['staging','draft','undoing'].includes(current.status)&&current.id!==imports.active&&<Confirmation phrase="UNDO IMPORT" label="Undo exact unpublished batch; keep learner progress" disabled={!!busy} onConfirm={c=>run('Undo import',async()=>{await undoCourseBatch(current.id,c,setStatus);select('');})}/>}
      {current.hasBook&&<><h4 className="font-semibold">Manager-only interactive book preview</h4><select aria-label="Book section to preview" className="input w-full" onChange={async e=>{const id=e.target.value;setBookPreview(null);if(id)try{const [section,index]=await Promise.all([loadInteractiveSection(current.id,id),loadInteractiveBook(current.id)]);setBookPreview({section,index});}catch(err){setError(err.message);}}}><option value="">Choose book section</option>{current.bookSectionIds.map(id=><option key={id} value={id}>{id}</option>)}</select>{bookPreview&&<BookContent {...bookPreview} batch={current.id}/>}</>}
      <h4 className="font-semibold">Manager-only lesson preview</h4><select className="input w-full" value={lessonId} disabled={!!busy} onChange={async e=>{
        const id=e.target.value;setLessonId(id);setLesson(null);setNotes([]);if(!id)return;
        try{setLesson(await loadCourseLesson(current.id,id));setNotes(await loadFacilitatorNotes(current.id,id));}catch(er){setError(er.message);}
      }}><option value="">Choose any lesson (Manage mode)</option>{current.modules?.map(m=><optgroup key={m.id} label={m.title}>{m.sections.map(l=><option key={l.id} value={l.id}>{l.title}</option>)}</optgroup>)}</select>
      {lesson&&<article className="space-y-3 border border-line rounded-xl p-3"><h3 className="font-bold">{lesson.title}</h3>{lesson.read.map(b=><LessonBlock key={b.id} batch={current.id} block={b} save={async()=>{}}/>)}
        {!!notes.length&&<aside className="p-3 bg-amber-50 rounded-xl"><strong>Manager-only facilitator notes</strong>{notes.map(n=><p className="whitespace-pre-wrap" key={n.id}>{n.label}: {n.text}</p>)}</aside>}
      </article>}
      {current.status==='draft'&&<>
        <h4 className="font-semibold">Edit draft exercises</h4><p className="muted text-xs">Exercise IDs and assessment role remain unchanged; edit questions and answer indices before publishing. Published editions cannot be edited directly.</p>
        <select className="input w-full" value={exerciseId} onChange={async e=>{
          const id=e.target.value;setExerciseId(id);setExercise('');if(!id)return;
          try{const dbExercise=await loadCourseExercise(current.id,id);const editable={...dbExercise};delete editable.importBatch;delete editable.editedAt;setExercise(JSON.stringify(editable,null,2));}catch(er){setError(er.message);}
        }}><option value="">Choose exercise</option>{current.exerciseIds?.map(id=><option key={id}>{id}</option>)}</select>
        {exercise&&<><textarea rows={14} className="input w-full font-mono text-xs" value={exercise} onChange={e=>setExercise(e.target.value)}/><Confirmation phrase="SAVE EXERCISE" label="Validate and save draft exercise" disabled={!!busy} onConfirm={c=>run('Save draft exercise',()=>editDraftExercise(current.id,exerciseId,JSON.parse(exercise),c))}/></>}
      </>}
    </div>}
  </section>;
}
