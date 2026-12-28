import { useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ArrowLeft, ArrowRight, BookOpen, Calculator, CheckCircle2, ChevronRight, ClipboardCheck, Copy, Download, FileText, FolderDown, GraduationCap, House, ListChecks } from 'lucide-react';
import Logo from '../components/Logo.jsx';
import BookCalculator from '../components/BookCalculator.jsx';
import { BOOK_TITLE, BOOK_QUESTION, MODULES, teachingCsv, teachingR, teachingDictionary } from '../lib/bookCourse.js';
import { COMPANION_CASE_LABEL, CHAPTER_PRACTICE, COMPANION_TEMPLATES, companionChapter, companionLink, companionCounts, companionTemplate, chapterWorksheet } from '../lib/companionResources.js';

const BASE_FILES = [
  { title:'Synthetic CSV', filename:'neonatal_teaching.csv', type:'text/csv;charset=utf-8', content:teachingCsv, description:'420 original synthetic admissions with all three exit statuses.' },
  { title:'R script', filename:'neonatal_analysis.R', type:'text/plain;charset=utf-8', content:teachingR, description:'Reproduce the published training example from the CSV.' },
  { title:'Data dictionary', filename:'neonatal_dictionary.txt', type:'text/plain;charset=utf-8', content:teachingDictionary, description:'Understand the variables, coding and deliberate unknown outcomes.' },
];
const resourceContent = r => typeof r.content === 'function' ? r.content() : r.content;
function useDownloads() {
  const [note,setNote]=useState(''), [busy,setBusy]=useState(false);
  const download = async r => {
    setBusy(true);setNote('');
    try {
      const {saveToDevice}=await import('../lib/saveFile.js');
      setNote(await saveToDevice(new Blob([resourceContent(r)],{type:r.type}),r.filename,{offer:false}));
    } catch(error) {setNote(error.message||'Unable to download this file.');}
    finally {setBusy(false);}
  };
  const downloadPack=async()=>{
    setBusy(true);setNote('');
    try{
      const [{zipSync,strToU8},{saveToDevice}]=await Promise.all([import('fflate'),import('../lib/saveFile.js')]);
      const instructions='Easy Paediatric Research Guide — public companion practice pack\n'+COMPANION_CASE_LABEL+'\n\nThis pack supplements the currently available teaching edition. Downloadable files use independently invented data only. They do not contain the complete book or its private interactive content.\n\nOpen neonatal_teaching.csv, read neonatal_dictionary.txt, then run neonatal_analysis.R from the same folder. Use chapter worksheets and blank templates to record your own practice work. Course progress and any personal research projects are separate.\n\nCompanion: '+companionLink()+'\n';
      const files=Object.fromEntries([ ...BASE_FILES,...COMPANION_TEMPLATES,...MODULES.map(m=>chapterWorksheet(m.id)) ].map(r=>[r.filename,strToU8(resourceContent(r))]));
      files['README.txt']=strToU8(instructions);
      setNote(await saveToDevice(new Blob([zipSync(files)],{type:'application/zip'}),'easy_paediatric_companion_practice.zip',{offer:false}));
    }catch(error){setNote(error.message||'Unable to download the practice pack.');}
    finally{setBusy(false);}
  };
  return {note,busy,download,downloadPack};
}
function DownloadStatus({note}) {return note ? <p role="status" className="muted text-sm break-words">{note}</p> : null;}

// Also used by the signed-in course. Never attach these to a user's own project.
export function ResourceDownloads() {
  const {note,busy,download}=useDownloads();
  return <div className="space-y-2">
    <div className="flex flex-wrap gap-2">
      {BASE_FILES.map(r=><button type="button" key={r.filename} disabled={busy} className="btn-soft" onClick={()=>download(r)}><Download size={16}/>{r.title}</button>)}
    </div>
    <DownloadStatus note={note}/>
  </div>;
}
function ShareLink({chapter}) {
  const url=companionLink(chapter), ref=useRef(null);
  const [note,setNote]=useState('');
  useEffect(()=>setNote(''),[url]);
  const copy=async()=>{try{await navigator.clipboard.writeText(url);setNote('Link copied.');}catch{ref.current?.focus();ref.current?.select();setNote('Select and copy the link from the field.');}};
  return <div className="space-y-1">
    <label htmlFor="companion-link" className="block text-sm font-semibold">{chapter?'Share a link to this chapter':'Direct book companion link'}</label>
    <div className="flex gap-2 items-center"><input id="companion-link" ref={ref} readOnly onFocus={e=>e.target.select()} className="input min-w-0 flex-1 text-sm" dir="ltr" value={url}/><button type="button" className="btn-soft shrink-0" onClick={copy}><Copy size={16}/> Copy link</button></div>
    <p aria-live="polite" className="muted text-xs">{note||'Keep this address with the printed book or share it with other readers.'}</p>
  </div>;
}
const TABS = [
  {id:'overview',label:'Start here',icon:BookOpen},
  {id:'chapters',label:'Chapter practice',icon:ClipboardCheck},
  {id:'downloads',label:'Downloads',icon:FolderDown},
  {id:'calculators',label:'Calculators',icon:Calculator},
];
const STATS=companionCounts();
function Overview({go}) {
  return <div className="space-y-4">
    <section className="card space-y-4">
      <p className="eyebrow">{COMPANION_CASE_LABEL}</p>
      <h2 className="font-display text-xl font-semibold">One synthetic register, from question to paper</h2>
      <p className="text-sm leading-relaxed">{BOOK_QUESTION}</p>
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2" aria-label="Example register counts">{[[STATS.total,'Admissions'],[STATS.discharges,'Live discharges'],[STATS.deaths,'Deaths'],[STATS.transfers,'Onward transfers']].map(([n,l])=><div key={l} className="rounded-xl border border-line bg-card p-3"><p className="font-display font-bold text-2xl text-[color:var(--brand-ink)]">{n}</p><p className="text-sm muted">{l}</p></div>)}</div>
      <p className="text-sm leading-relaxed">The published training comparisons use {STATS.resolved} resolved outcomes; the {STATS.transfers} babies who transferred have unknown subsequent outcomes. This downloadable dataset is the currently available, referral-focused teaching case. It has not been replaced with a future manuscript revision.</p>
      <ResourceDownloads/>
      <p className="muted text-xs">All records are independently invented. No clinical or patient information is included. Do not use this dataset for clinical research.</p>
    </section>
    <section className="card space-y-3">
      <h2 className="font-display text-xl font-semibold">Use the guide, course and companion together</h2>
      <ol className="space-y-2 text-sm">
        <li className="flex gap-3"><span className="rounded-xl bg-brand-50 text-brand-800 font-bold w-8 h-8 grid place-items-center shrink-0">1</span><div><strong>Understand.</strong> Use your printed guide or <Link className="underline" to="/book">interactive reader (sign in)</Link>.</div></li>
        <li className="flex gap-3"><span className="rounded-xl bg-brand-50 text-brand-800 font-bold w-8 h-8 grid place-items-center shrink-0">2</span><div><strong>Practise.</strong> Choose a chapter below; download its worksheet, blank templates or the synthetic register.</div></li>
        <li className="flex gap-3"><span className="rounded-xl bg-brand-50 text-brand-800 font-bold w-8 h-8 grid place-items-center shrink-0">3</span><div><strong>Apply and check.</strong> Sign in to the <Link className="underline" to="/learn?tab=path">main guided course</Link> and open the practice-only project there. This keeps your own research separate.</div></li>
      </ol>
      <button type="button" className="btn-primary" onClick={()=>go('chapters',1)}>Choose Chapter 1 <ArrowRight size={17}/></button>
    </section>
    <div className="grid sm:grid-cols-2 gap-3">
      <button type="button" onClick={()=>go('downloads')} className="card flex items-start text-start gap-3"><FolderDown size={24} className="shrink-0 text-[color:var(--brand-ink)]"/><span className="flex-1"><strong className="block">Practice pack and templates</strong><span className="muted text-sm">Take the dataset, analysis script, worksheets and blank forms with you.</span></span><ChevronRight size={17}/></button>
      <button type="button" onClick={()=>go('calculators')} className="card flex items-start text-start gap-3"><Calculator size={24} className="shrink-0 text-[color:var(--brand-ink)]"/><span className="flex-1"><strong className="block">Interactive teaching aids</strong><span className="muted text-sm">Experiment with prevalence, 2×2 risks, diagnostics and transfer scenarios.</span></span><ChevronRight size={17}/></button>
    </div>
  </div>;
}
function PracticePanel({chapter,go}) {
  const m=MODULES.find(x=>x.id===chapter)||MODULES[0], p=CHAPTER_PRACTICE[m.id];
  const [checks,setChecks]=useState({}), [showInsight,setShowInsight]=useState(false);
  const {note,busy,download}=useDownloads();
  useEffect(()=>{setChecks({});setShowInsight(false);},[m.id]);
  const complete=p.checks.filter((_,i)=>checks[i]).length, template=companionTemplate(p.template);
  return <section className="space-y-3" aria-label="Chapter practice resources">
    <label className="block text-sm font-semibold">Choose a chapter
      <select aria-label="Choose a chapter" className="input w-full mt-1" value={m.id} onChange={e=>go('chapters',Number(e.target.value))}>
        {MODULES.map(x=><option key={x.id} value={x.id}>{x.id}. {x.title}</option>)}
      </select>
    </label>
    <article className="card space-y-4">
      <div><p className="eyebrow">Chapter {m.id} of {MODULES.length}</p><h2 className="font-display text-xl font-bold mt-1">{m.title}</h2><p className="mt-2 text-sm leading-relaxed">{m.hook}</p></div>
      <div className="space-y-1"><h3 className="font-semibold">What to understand</h3><p className="text-sm leading-relaxed">{m.learn}</p></div>
      <div className="rounded-xl border border-line bg-card p-3 space-y-2"><h3 className="font-bold flex items-center gap-2"><FileText size={17}/> Your practice task</h3><p className="text-sm leading-relaxed">{m.task}</p><p className="text-sm"><strong>Expected output:</strong> {p.output}</p></div>
      <fieldset className="space-y-2">
        <legend className="font-bold flex items-center gap-2 mb-2"><ListChecks size={18}/> Check your work</legend>
        <p className="text-xs muted">{complete} of {p.checks.length} checks ticked. This is a temporary, self-directed checklist, not saved course progress.</p>
        {p.checks.map((line,i)=><label key={line} className="flex items-start gap-3 p-2.5 rounded-xl border border-line text-sm"><input type="checkbox" checked={!!checks[i]} onChange={e=>setChecks(old=>({...old,[i]:e.target.checked}))} className="mt-1"/>{line}</label>)}
      </fieldset>
      <button type="button" className="btn-soft" aria-expanded={showInsight} onClick={()=>setShowInsight(x=>!x)}><CheckCircle2 size={16}/>{showInsight?'Hide research takeaway':'Reveal research takeaway'}</button>
      {showInsight&&<p className="rounded-xl border-2 border-[color:var(--brand-ink)] p-3 text-sm leading-relaxed"><strong>Research takeaway: </strong>{p.insight}</p>}
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" className="btn-soft" disabled={busy} onClick={()=>download(chapterWorksheet(m.id))}><Download size={16}/> Chapter worksheet</button>
        {template&&<button type="button" className="btn-soft" disabled={busy} onClick={()=>download(template)}><Download size={16}/>{template.title}</button>}
        {m.id===2&&<button type="button" className="btn-soft" disabled={busy} onClick={()=>download(companionTemplate('extraction'))}><Download size={16}/> Evidence extraction sheet</button>}
      </div>
      <DownloadStatus note={note}/>
      <div className="border-t border-line pt-3 space-y-2"><h3 className="font-semibold">Continue in Easy Medical Research</h3><p className="muted text-xs">Sign in for the interactive reader, guided exercises and private practice project. Course sequence locks still apply.</p>
        <div className="flex flex-wrap gap-2"><Link className="btn-primary" to={'/book?chapter='+m.id}><BookOpen size={17}/> Read chapter {m.id}</Link><Link className="btn-soft" to={'/learn?tab=path&chapter='+m.id}><GraduationCap size={17}/> Open guided course</Link></div>
        {[3,5,6].includes(m.id)&&<button type="button" className="btn-soft" onClick={()=>go('calculators',null,m.id===3?'prevalence':m.id===5?'risk':'transfers')}><Calculator size={17}/> Try related calculator</button>}
      </div>
      <ShareLink chapter={m.id}/>
    </article>
    <div className="flex flex-wrap justify-between gap-2"><button disabled={m.id===1} type="button" className="btn-soft" onClick={()=>go('chapters',m.id-1)}><ArrowLeft size={16}/> Previous chapter</button><button disabled={m.id===MODULES.length} type="button" className="btn-soft" onClick={()=>go('chapters',m.id+1)}>Next chapter <ArrowRight size={16}/></button></div>
  </section>;
}
function Downloads() {
  const {note,busy,download,downloadPack}=useDownloads();
  return <section className="space-y-3" aria-label="Companion downloads">
    <div className="card space-y-2"><h2 className="font-display text-xl font-bold">Complete practice pack</h2><p className="text-sm leading-relaxed">One ZIP includes the synthetic register, analysis script, dictionary, eleven chapter worksheets and blank research templates. No sign-in required. It is not a copy of the full book.</p><button className="btn-primary" type="button" disabled={busy} onClick={downloadPack}><FolderDown size={18}/> Download all files (ZIP)</button><DownloadStatus note={note}/></div>
    <div className="card space-y-3"><h2 className="font-display text-lg font-bold">Training dataset and analysis</h2>
      {BASE_FILES.map(r=><div key={r.filename} className="flex items-start justify-between gap-3 border-t border-line pt-3"><span><strong className="block">{r.title}</strong><span className="muted text-sm">{r.description}</span></span><button className="btn-soft shrink-0" type="button" disabled={busy} aria-label={'Download '+r.title} onClick={()=>download(r)}><Download size={17}/></button></div>)}
    </div>
    <div className="card space-y-2"><h2 className="font-display text-lg font-bold">Blank worksheets and research templates</h2><p className="text-sm muted">Open CSV files in a spreadsheet and Markdown (MD) notes in a text editor. Fill them as independent practice, not as a clinical record.</p>
      <div className="grid sm:grid-cols-2 gap-2">{COMPANION_TEMPLATES.map(r=><button className="flex items-center gap-2 text-start p-3 border border-line rounded-xl text-sm" type="button" key={r.id} disabled={busy} onClick={()=>download(r)}><FileText size={17} className="shrink-0 text-[color:var(--brand-ink)]"/><span className="flex-1">{r.title}</span><span className="text-xs muted">{r.format}</span><Download size={16} className="shrink-0"/></button>)}</div>
    </div>
  </section>;
}
const CALCULATORS=[
  ['prevalence','Chapter 3 · Prevalence sample size'],
  ['risk','Chapter 5 · Compare two risks'],
  ['diagnostic','Chapter 6 · Diagnostic test accuracy'],
  ['transfers','Workshop 6 · Unknown transfer outcomes'],
];
function Calculators({kind,go}) {
  const selected=CALCULATORS.some(([id])=>id===kind)?kind:CALCULATORS[0][0];
  return <section className="card space-y-3" aria-label="Companion calculators">
    <h2 className="font-display text-xl font-bold">Try a calculation</h2>
    <p className="text-sm leading-relaxed">Change the example numbers to see how the result moves. These are teaching demonstrations only, with no stored entries and no impact on course progress or source data.</p>
    <label className="block font-semibold text-sm">Choose a teaching aid
      <select aria-label="Choose a teaching aid" className="input w-full mt-1" value={selected} onChange={e=>go('calculators',null,e.target.value)}>{CALCULATORS.map(([id,label])=><option key={id} value={id}>{label}</option>)}</select>
    </label>
    <BookCalculator key={selected} kind={selected}/>
    <Link to="/analysis?text=1" className="btn-soft">Open full statistical analysis (sign in)<ArrowRight size={16}/></Link>
  </section>;
}

export default function Companion() {
  const [params,setParams]=useSearchParams(), chapter=companionChapter(params.get('chapter'));
  const rawTab=params.get('view'), tab=TABS.some(t=>t.id===rawTab)?rawTab:chapter?'chapters':'overview';
  const go=(view,id=null,calc=null)=>{
    const next={};
    if(view==='chapters')next.chapter=String(companionChapter(id)||chapter||1);
    else if(view!=='overview')next.view=view;
    if(view==='calculators'&&calc)next.calc=calc;
    setParams(next);
  };
  return <main className="min-h-screen pb-10">
    <header className="hero pt-safe"><div className="mx-auto max-w-5xl space-y-4 p-5 md:p-8">
      <div className="flex items-center gap-3"><Logo size={40} variant="light"/><span className="font-semibold flex-1">Easy Medical Research</span><Link to="/" className="flex items-center gap-1 text-white text-sm font-semibold"><House size={16}/> App home</Link></div>
      <p className="eyebrow text-white/80"><BookOpen className="inline me-2" size={16}/> Official book companion</p>
      <h1 className="font-display text-3xl font-bold">{BOOK_TITLE}</h1>
      <p className="max-w-2xl leading-6 text-white/90">The independent practice and resource hub for readers: chapter worksheets, downloadable files and interactive teaching aids. Use it with your printed book, without signing in.</p>
      <div className="flex flex-wrap gap-2"><Link to="/learn?tab=path" className="inline-flex items-center gap-2 rounded-xl bg-white px-4 py-3 font-semibold text-brand-900"><GraduationCap size={20}/> Guided course (sign in) <ArrowRight size={18}/></Link>
      <Link to="/book" className="inline-flex items-center gap-2 rounded-xl bg-white px-4 py-3 font-semibold text-brand-900"><BookOpen size={20}/> Interactive book (sign in)</Link></div>
    </div></header><span className="er-band" aria-hidden="true"/>
    <div className="mx-auto max-w-5xl space-y-4 px-4 pt-5">
      <nav aria-label="Book companion sections" className="grid grid-cols-2 sm:grid-cols-4 gap-2">
        {TABS.map(t=><button key={t.id} type="button" aria-current={tab===t.id?'page':undefined} className={'flex min-h-12 items-center gap-2 rounded-xl px-3 py-2 font-semibold text-sm border border-line '+(tab===t.id?'bg-brand-800 text-white':'bg-card')} onClick={()=>go(t.id)}><t.icon size={18} className="shrink-0"/>{t.label}</button>)}
      </nav>
      {tab==='overview'?<Overview go={go}/>:tab==='chapters'?<PracticePanel chapter={chapter||1} go={go}/>:tab==='downloads'?<Downloads/>:<Calculators kind={params.get('calc')} go={go}/>}
      {tab!=='chapters'&&<div className="card"><ShareLink/></div>}
      <p className="muted text-sm">These public resources are summaries, independent worksheets and synthetic downloads. The full book, course progress and private research tools require sign-in. Videos appear only when published. This companion currently supports the referral-focused training example; the author may update it alongside a later edition.</p>
    </div>
  </main>;
}
