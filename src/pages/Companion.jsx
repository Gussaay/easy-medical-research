import { BOOK_DISTRIBUTION_PAUSED } from '../lib/bookDistribution.js';
import { createContext, useContext, useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ArrowLeft, ArrowRight, BookOpen, CheckCircle2, ChevronRight, Copy, Download, FileText, FolderDown, House } from 'lucide-react';
import Logo from '../components/Logo.jsx';
import BookCalculator from '../components/BookCalculator.jsx';
import { useStore } from '../lib/store.js';
import { companionCall } from '../lib/cloud.js';
import { deviceToken } from '../lib/serviceAccess.js';
const Data=createContext(null);
const useContent=()=>useContext(Data);
const workshopId=id=>/^([1-9]|10|11)$/.test(String(id||''))?Number(id):null;
const workshopPath=id=>'/companion'+(workshopId(id)?'?workshop='+workshopId(id):'');
const workshopLink=id=>'https://easy-medical-research.web.app'+workshopPath(id);
const file=(title,filename,content,type='text/plain;charset=utf-8')=>({title,filename,content,type});
const value=r=>typeof r.content==='function'?r.content():r.content;
function useDownloads(){
  const { CASE_TITLE,CASE_FILES,LEGACY_FILES,SEARCH_FILES,LEGACY_EXTRA,WORKSHOPS,PAPER_FILE,PAPER_MARKDOWN }=useContent();
  const [note,setNote]=useState(''),[busy,setBusy]=useState(false);
  async function run(fn){setBusy(true);setNote('');try{const {saveToDevice}=await import('../lib/saveFile.js');const [blob,name]=await fn();setNote(await saveToDevice(blob,name,{offer:false}));}catch(e){setNote(e.message||'Unable to download.');}finally{setBusy(false);}}
  const download=r=>run(async()=>[new Blob([value(r)],{type:r.type}),r.filename]);
  const word=()=>run(async()=>{const {markdownToDocx}=await import('../lib/docx.js');return [markdownToDocx(PAPER_MARKDOWN,CASE_TITLE),'sample_neonatal_paper.docx'];});
  const pack=(legacy=false)=>run(async()=>{
    const {zipSync,strToU8}=await import('fflate');
    const fs=legacy?[...LEGACY_FILES,...LEGACY_EXTRA]:[...CASE_FILES,...SEARCH_FILES,PAPER_FILE,...WORKSHOPS.map(w=>w.workedFile)];
    const files=Object.fromEntries(fs.map(r=>[r.filename,strToU8(value(r))]));
    if(!legacy){const {markdownToDocx}=await import('../lib/docx.js');files['sample_neonatal_paper.docx']=new Uint8Array(await markdownToDocx(PAPER_MARKDOWN,CASE_TITLE).arrayBuffer());}
    files['README.txt']=strToU8(legacy?'Original four-field referral-focused course files. Do not combine with expanded workshop data.':'Expanded v2 synthetic project. Follow Workshops 1–11. Run neonatal_analysis_v2.R alongside neonatal_teaching_v2.csv. All records are invented; the sample paper must not be submitted as real research.');
    return [new Blob([zipSync(files)],{type:'application/zip'}),legacy?'original_referral_practice.zip':'neonatal_workshop_project.zip'];
  });
  return {download,pack,word,note,busy};
}
function Status({note}){return note?<p className="muted text-sm break-words" role="status">{note}</p>:null;}
function FileButtons({files,download,busy}){return <div className="flex flex-wrap gap-2">{files.map(r=><button key={r.filename} type="button" className="btn-soft" disabled={busy} onClick={()=>download(r)}><Download size={16}/>{r.title}</button>)}</div>;}
// The signed-in original course retains its original files and outcome definition.
export function ResourceDownloads(){return <Link to="/companion?view=downloads" className="btn-soft">Open book-owner companion downloads</Link>;}
function CopyLink({id}){
  const [copied,setCopied]=useState(false);
  const url=workshopLink(id);
  useEffect(()=>setCopied(false),[url]);
  return <div className="flex flex-wrap items-center gap-2"><button className="btn-soft" type="button" onClick={async()=>{try{await navigator.clipboard.writeText(url);setCopied(true);}catch{setCopied(false);}}}><Copy size={16}/>{copied?'Copied':'Copy workshop link'}</button><a className="text-sm break-all underline" href={url}>{url}</a></div>;
}
function Table({table}){
  return table?<div className="space-y-2"><h4 className="font-semibold text-sm">{table.title}</h4><p className="text-xs muted sm:hidden">Swipe sideways if needed to see the complete table.</p><div className="overflow-x-auto rounded-lg border border-line" tabIndex={0} role="region" aria-label={table.title}><table className={'w-full text-start text-sm '+(table.headers.length>3?'min-w-[560px]':'min-w-[340px]')}><thead><tr className="border-b border-line">{table.headers.map(h=><th key={h} scope="col" className="text-start p-2.5 font-semibold break-normal">{h}</th>)}</tr></thead><tbody>{table.rows.map((r,i)=><tr key={i} className="border-b border-line last:border-0">{r.map((v,j)=>j===0?<th key={j} scope="row" className="text-start font-medium p-2.5">{v}</th>:<td key={j} className={'p-2.5 '+(table.headers[0]==='Factor'?'whitespace-nowrap break-normal':'')}>{v}</td>)}</tr>)}</tbody></table></div></div>:null;
}
function WorkshopList(){
  const {CASE_QUESTION,WORKSHOPS}=useContent();
  return <section className="space-y-3">
    <div className="card space-y-2"><h2 className="font-display text-xl font-bold">One project, 11 workshops, one finished paper</h2><p className="text-sm leading-relaxed">Each workshop has a task, a worked example and a link to the completed paper.</p><details><summary className="cursor-pointer text-sm font-semibold">Our neonatal research question</summary><p className="text-sm mt-2">{CASE_QUESTION}</p></details><p className="muted text-xs">420 invented admissions · Expanded v2 teaching case · Not clinical evidence.</p></div>
    <h2 className="font-display text-xl font-semibold">Workshops</h2>
    <ol className="rounded-xl border border-line bg-card divide-y divide-line overflow-hidden">{WORKSHOPS.map(w=><li key={w.id}><Link to={workshopPath(w.id)} className="flex items-center gap-3 p-4 hover:bg-brand-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand-600"><span className="grid place-items-center shrink-0 w-10 h-10 rounded-xl bg-brand-50 text-brand-800 font-bold">{w.id}</span><span className="flex-1 min-w-0"><strong className="block">{w.title}</strong><span className="block text-sm muted mt-0.5">Produce: {w.output}</span></span><ChevronRight size={20} className="shrink-0"/></Link></li>)}</ol>
    <Link to="/companion?view=paper" className="card flex items-center gap-3"><FileText size={26} className="shrink-0 text-[color:var(--brand-ink)]"/><span className="flex-1"><strong className="block">Completed sample research paper</strong><span className="muted text-sm">Read the paper assembled from all workshop outputs.</span></span><ArrowRight size={20}/></Link>
    <Link to="/companion?view=downloads" className="btn-soft"><FolderDown size={18}/> All project files</Link>
  </section>;
}
function Workshop({id}){
  const {WORKSHOPS,PAPER,CASE_FILES,SEARCH_FILES}=useContent();
  const w=WORKSHOPS.find(x=>x.id===id),d=useDownloads();
  const [draft,setDraft]=useState('');
  // keyed by parent on navigation, so drafts never leak into another task
  return <section aria-label={'Workshop '+id} className="space-y-3">
    <Link to="/companion" className="btn-soft"><ArrowLeft size={16}/> All workshops</Link>
    <article className="card space-y-4">
      <div><p className="eyebrow">Workshop {id} of 11</p><h2 className="font-display text-2xl font-bold mt-1">{w.title}</h2><p className="mt-2 text-sm"><strong>You will produce:</strong> {w.output}.</p></div>
      <div className="space-y-2"><h3 className="font-semibold">1. Do the task</h3><ol className="space-y-2 text-sm list-decimal ps-5">{w.steps.map(s=><li key={s}>{s}</li>)}</ol>{w.links?.map(l=><a key={l.url} href={l.url} target="_blank" rel="noopener noreferrer" className="block underline text-sm">{l.title}</a>)}
      {w.files&&<FileButtons files={CASE_FILES} {...d}/>}
      {w.id===2&&<FileButtons files={SEARCH_FILES} {...d}/>}
      {w.calc&&<details className="border border-line rounded-lg p-3"><summary className="cursor-pointer font-medium text-sm">Optional calculator</summary><BookCalculator kind={w.calc} initialValues={w.calc==='prevalence'?[15,4]:w.calc==='risk'?[32,66,32,290]:[0,0]}/></details>}</div>
      <div className="space-y-2 border-t border-line pt-4"><h3 className="font-semibold">2. Write your own output</h3><label htmlFor="workshop-draft" className="muted text-sm">Use the teaching case only. Your draft stays on this page until you download it; navigating away clears it.</label><textarea id="workshop-draft" rows={5} className="input w-full" placeholder={w.output} value={draft} onChange={e=>setDraft(e.target.value)}/><button className="btn-soft" disabled={!draft.trim()||d.busy} type="button" onClick={()=>d.download(file('My draft','workshop_'+id+'_my_draft.txt','Workshop '+id+' · Synthetic teaching exercise\n\n'+draft))}><Download size={16}/> Save my draft</button></div>
      <div className="space-y-3 border-t border-line pt-4"><h3 className="font-semibold flex items-center gap-2"><CheckCircle2 size={18}/> 3. Compare with the worked example</h3><p className="text-sm whitespace-pre-wrap break-words leading-relaxed">{w.example}</p><Table table={w.table}/><Table table={w.extraTable}/><FileButtons files={[w.workedFile]} {...d}/></div>
      <div className="rounded-xl border border-line p-3 space-y-2"><h3 className="font-semibold">4. See how it becomes part of the paper</h3><p className="text-sm muted">This output supports the {PAPER.find(s=>s.id===w.section).title.toLowerCase()} section of our completed sample manuscript.</p><Link className="btn-primary" to={'/companion?view=paper&section='+w.section+'&from='+id}><BookOpen size={18}/> View sample paper <ArrowRight size={16}/></Link></div>
      <Status note={d.note}/><CopyLink id={id}/>
    </article>
    <nav className="flex justify-between flex-wrap gap-2" aria-label="Workshop navigation">{id>1?<Link to={workshopPath(id-1)} className="btn-soft"><ArrowLeft size={16}/> Previous workshop</Link>:<span/>}{id<11?<Link to={workshopPath(id+1)} className="btn-primary">Next workshop <ArrowRight size={16}/></Link>:<Link to="/companion?view=paper" className="btn-primary">Finish: completed paper <ArrowRight size={16}/></Link>}</nav>
  </section>;
}
function SamplePaper({section,from}){
  const {PAPER,SOURCES,CASE_TITLE,PAPER_FILE}=useContent();
  const d=useDownloads();
  useEffect(()=>{if(PAPER.some(s=>s.id===section))requestAnimationFrame(()=>document.getElementById('paper-'+section)?.scrollIntoView({block:'start'}));},[section]);
  return <section className="space-y-3" aria-label="Completed sample paper"><Link to={from?workshopPath(from):'/companion'} className="btn-soft"><ArrowLeft size={16}/>{from?'Back to Workshop '+from:'All workshops'}</Link><article className="card space-y-5"><div><p className="eyebrow">Completed worked example · synthetic data</p><h2 className="font-display text-2xl font-bold mt-2">{CASE_TITLE}</h2><p className="text-sm muted mt-2">Educational simulation only. No clinical evidence or journal submission.</p></div><div className="flex flex-wrap gap-2"><button type="button" className="btn-primary" disabled={d.busy} onClick={d.word}><Download size={17}/> Download sample paper (Word)</button><FileButtons files={[PAPER_FILE]} {...d}/></div><Status note={d.note}/>{PAPER.map(s=><section key={s.id} id={'paper-'+s.id} className={'space-y-3 scroll-mt-4 '+(section===s.id?'border-s-4 border-brand-600 ps-3':'')}><h3 className="font-display text-lg font-bold">{s.title}</h3>{s.id==='references'?<><ol className="list-decimal ps-5 space-y-2 text-sm">{SOURCES.map(([title,url])=><li key={url}><a href={url} target="_blank" rel="noopener noreferrer" className="underline">{title}</a></li>)}</ol><p className="text-sm muted">Sources are published literature; all research data and study outputs above are invented.</p></>:<p className="text-sm leading-relaxed whitespace-pre-wrap break-words">{s.text}</p>}{s.tables?.map(t=><Table key={t.title} table={t}/>)}</section>)}</article></section>;
}
function Downloads(){
  const {CASE_FILES,LEGACY_FILES,PAPER_FILE}=useContent();
  const d=useDownloads();return <section className="space-y-3"><Link to="/companion" className="btn-soft"><ArrowLeft size={16}/> All workshops</Link><div className="card space-y-3"><h2 className="font-display text-xl font-bold">Complete workshop project</h2><p className="text-sm">One archive: the expanded 420-record teaching register, dictionary, R script, all 11 worked outputs and sample paper.</p><button type="button" disabled={d.busy} className="btn-primary" onClick={()=>d.pack()}><FolderDown size={18}/> Download complete project (ZIP)</button><FileButtons files={[...CASE_FILES,PAPER_FILE]} {...d}/><Status note={d.note}/></div><details className="card space-y-3"><summary className="font-semibold cursor-pointer">Original course resources (earlier referral-focused edition)</summary><p className="muted text-sm">These older files use a different analysis subset and endpoint. Keep them separate from the expanded workshops above. The signed-in course has not been changed.</p><FileButtons files={LEGACY_FILES} {...d}/><button type="button" className="btn-soft" disabled={d.busy} onClick={()=>d.pack(true)}><Download size={16}/> Original practice pack and templates</button></details></section>;
}
export function CompanionContent({content}){return <Data.Provider value={content}><CompanionWorkshops/></Data.Provider>;}
function CompanionWorkshops(){
  const {title:BOOK_TITLE}=useContent();
  const [p]=useSearchParams(),id=workshopId(p.get('workshop'))||workshopId(p.get('chapter')),view=p.get('view');
  const target=view==='paper'?'paper':view==='downloads'?'downloads':view==='calculators'?'calculators':id?'workshop':'list';
  useEffect(()=>{window.scrollTo?.(0,0);},[target,id]);
  const legacyCalc=['prevalence','risk','diagnostic','transfers'].includes(p.get('calc'))?p.get('calc'):'prevalence';
  return <main className="min-h-screen pb-10">
    <header className="hero pt-safe"><div className="mx-auto max-w-3xl p-4 md:p-6 space-y-2"><div className="flex items-center gap-3"><Logo size={36} variant="light"/><span className="font-semibold flex-1">Easy Medical Research</span><Link to="/" className="flex gap-1 items-center text-white text-sm"><House size={16}/> App home</Link></div><Link to="/companion" className="block"><h1 className="font-display text-2xl md:text-3xl font-bold">{BOOK_TITLE}</h1></Link><p className="text-sm text-white/90">Book companion · From research question to sample paper</p></div></header><span className="er-band" aria-hidden="true"/>
    <div className="mx-auto max-w-3xl px-4 pt-4 space-y-4">{target==='paper'?<SamplePaper section={p.get('section')} from={workshopId(p.get('from'))}/>:target==='downloads'?<Downloads/>:target==='calculators'?<section className="card space-y-2"><Link to="/companion" className="btn-soft"><ArrowLeft size={16}/> All workshops</Link><BookCalculator key={legacyCalc} kind={legacyCalc}/></section>:target==='workshop'?<Workshop key={id} id={id}/>:<WorkshopList/>}
      <footer className="muted text-xs border-t border-line pt-3 space-y-2"><p>{BOOK_DISTRIBUTION_PAUSED?'Supplementary book-owner resources. Full digital book and matching guided course are temporarily paused.':'Book-owner teaching resources only. The printed book and signed-in course may use an earlier edition; use the matching files.'}</p><div className="flex gap-3 flex-wrap"><Link className="underline" to="/book">{BOOK_DISTRIBUTION_PAUSED?'Book status':'Interactive book (sign in)'}</Link><Link className="underline" to="/learn?tab=path">{BOOK_DISTRIBUTION_PAUSED?'Course status':'Guided course (sign in)'}</Link><Link className="underline" to="/companion?view=downloads">Project downloads</Link></div></footer>
    </div>
  </main>;
}

export default function Companion(){
  const [account]=useStore('account',null);
  const [result,setResult]=useState(null),[error,setError]=useState(''),[busy,setBusy]=useState(false);
  const [order,setOrder]=useState(''),[proof,setProof]=useState(''),[redacted,setRedacted]=useState(false);
  const [params]=useSearchParams();
  const uid=account?.uid;
  const open=async()=>{setBusy(true);setError('');try{const r=await companionCall('open',{deviceToken:deviceToken()});setResult({uid,...r});}catch(e){setResult(null);setError(e.message||'Unable to verify access.');}finally{setBusy(false);}};
  // A printed QR or direct URL always passes this check. Reverify after route change,
  // when the app returns to the foreground, and periodically to honor device transfers.
  useEffect(()=>{if(!uid)return;setResult(null);open();const focus=()=>{if(document.visibilityState==='visible')open();};document.addEventListener('visibilitychange',focus);const timer=setInterval(open,60000);return()=>{clearInterval(timer);document.removeEventListener('visibilitychange',focus);};},[uid,params.toString()]);
  const readProof=async e=>{
    const f=e.target.files?.[0];setProof('');setError('');
    if(!f)return;
    if(!['image/png','image/jpeg'].includes(f.type)||f.size>450000){setError('Choose a redacted JPEG or PNG under 450 KB.');return;}
    const fr=new FileReader();fr.onload=()=>setProof(String(fr.result||''));fr.onerror=()=>setError('Could not read receipt.');fr.readAsDataURL(f);
  };
  const send=async e=>{e.preventDefault();if(!redacted||!order.trim()||!proof)return;setBusy(true);setError('');try{const r=await companionCall('request',{deviceToken:deviceToken(),orderReference:order,proof});setResult({uid,...r});setProof('');setOrder('');setRedacted(false);}catch(e){setError(e.message);}finally{setBusy(false);}};
  const state=result?.uid===uid?result?.state:null;
  if(state==='approved'&&result.content)return <CompanionContent content={result.content}/>;
  return <main className="mx-auto max-w-lg px-4 pt-safe pb-12 space-y-4"><Link to="/" className="btn-soft mt-5"><House size={17}/> App home</Link>
    <section className="card space-y-3"><p className="eyebrow">Research Companion · Book owners</p><h1 className="font-display text-2xl font-bold">Easy Paediatric Research Guide</h1>
      <p className="muted text-sm">Access is included for verified book purchasers. Sign in, submit proof of purchase, and wait for approval. The eleven workshops, synthetic dataset and sample paper are linked to one active device at a time.</p>
      <a href="https://www.amazon.com/dp/B0HYL9YHY1" target="_blank" rel="noopener noreferrer" className="btn-soft">View the paperback on Amazon <ArrowRight size={16}/></a>
      {state==='pending'&&<p role="status" className="rounded-xl bg-amber-100 p-3 text-sm text-amber-900">Purchase verification is pending. We will review your receipt; refresh this page to see your status.</p>}
      {state==='other-device'&&<p role="status" className="rounded-xl bg-amber-100 p-3 text-sm text-amber-900">Your book is active on another device. Request a transfer below. The old device remains active until the research team approves the transfer.</p>}
      {state==='rejected'&&<p role="status" className="text-sm text-red-700">The claim wasn’t approved. Submit a clear, redacted proof of purchase again or contact the research team.</p>}
      {error&&<p role="alert" className="text-sm text-red-700">{error}</p>}
      {busy&&!state&&<p role="status" className="muted text-sm">Checking your access…</p>}
      <button className="btn-soft" type="button" disabled={busy} onClick={open}>Refresh access</button>
    </section>
    {['unverified','rejected','other-device'].includes(state)&&<form className="card space-y-3" onSubmit={send} data-purchase-proof>
      <h2 className="font-display text-xl font-bold">{state==='other-device'?'Request device transfer':'Verify your book purchase'}</h2>
      <label className="block text-sm font-medium">Amazon order reference<input className="input mt-1 w-full" value={order} onChange={e=>setOrder(e.target.value)} maxLength={64} required /></label>
      <label className="block text-sm font-medium">Redacted proof of purchase (JPEG or PNG under 450 KB)<input className="mt-1 block max-w-full text-sm" type="file" accept="image/png,image/jpeg" onChange={readProof} required/></label>
      {proof&&<img src={proof} alt="Your redacted proof preview" className="max-h-48 rounded-lg object-contain max-w-full"/>}
      <p className="muted text-xs">Keep the book title and order reference visible; hide your address, payment details and other purchases. Only the review team can see the proof, and it is removed after the decision.</p>
      <label className="flex items-start gap-2 text-sm"><input type="checkbox" checked={redacted} onChange={e=>setRedacted(e.target.checked)} required/> I have removed unnecessary personal details.</label>
      <button type="submit" className="btn-primary w-full" disabled={busy||!redacted||!proof||!order.trim()}>Submit for review</button>
    </form>}
    <Link to="/services/consult" className="btn-soft w-full">Contact research team</Link>
  </main>;
}
