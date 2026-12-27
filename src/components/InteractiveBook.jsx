import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ArrowLeft, ArrowRight, BookOpen, Bookmark, ChevronDown, Search, Maximize2, Moon, Sun } from 'lucide-react';
import { findBookTarget, blockText, normalizeText, searchBook, sourceLink, teachingCalculation, bookToolPath } from '../lib/interactiveBook.js';
import { publishedCourse, loadInteractiveBook, loadInteractiveSection, loadInteractiveSections, readCourseAsset } from '../lib/fullBookCourseStore.js';
import { MODULES } from '../lib/bookCourse.js';
import { useStore } from '../lib/store.js';

const bookUrl=(section,anchor='',q='')=>'/book?'+new URLSearchParams({section,...(anchor?{anchor}:{}),...(q?{q}:{})});
const printable=x=>typeof x==='object'&&x!==null?x.text:String(x??'');
function escapeRegExp(s){return s.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');}
function highlight(text,q){if(!q||q.length<2)return text;const parts=String(text).split(new RegExp('('+escapeRegExp(q)+')','ig'));return parts.map((s,i)=>i%2?<mark key={i} className="rounded bg-amber-200 text-slate-950">{s}</mark>:s);}
function linkRegex(index,chapter){
  const labels=(index.references||[]).filter(r=>String(r.chapter)===String(chapter)||r.chapter==null||/^(fig(?:ure)?|table|flow chart|section|workshop)\b/i.test(r.label)).map(r=>r.label).filter(x=>x&&x.length<100);
  // Glossary terms are contextual popovers, never rewritten source text.
  const terms=(index.glossary||[]).map(r=>r.term).filter(x=>x&&x.length>2&&x.length<45);
  const tokens=[...new Set([...labels,...terms])].sort((a,b)=>b.length-a.length).slice(0,1000);
  return tokens.length?new RegExp('('+tokens.map(t=>(/^\w/.test(t)?'(?<![A-Za-z0-9])':'')+escapeRegExp(t)+(/\w$/.test(t)?'(?![A-Za-z0-9])':'')).join('|')+')','gi'):null;
}
function LinkedText({text,index,chapter,q,onReference,regex}){
  const raw=String(text??'');
  if(!regex)return highlight(raw,q);
  return raw.split(regex).map((part,i)=>{
    if(i%2===0)return <span key={i}>{highlight(part,q)}</span>;
    const n=normalizeText(part);
    const reference=(index.references||[]).find(r=>normalizeText(r.label)===n&&String(r.chapter)===String(chapter))||
      (index.references||[]).find(r=>normalizeText(r.label)===n&&!/^\[\d+\]$/.test(part));
    const term=(index.glossary||[]).find(r=>normalizeText(r.term)===n);
    return reference||term?<button key={i} type="button" className="inline text-inherit underline decoration-dotted underline-offset-2 hover:decoration-solid" onClick={()=>onReference(reference||term)}>{highlight(part,q)}</button>:<span key={i}>{highlight(part,q)}</span>;
  });
}
export function BookFigure({batch,block,renderText}){
  const [src,setSrc]=useState(''),[error,setError]=useState(''),[zoom,setZoom]=useState(false),[scale,setScale]=useState(1);
  const dlg=useRef(null);
  useEffect(()=>{let live=true,owned='';setSrc('');setError('');
    readCourseAsset(batch,block.path).then(blob=>{if(live){owned=URL.createObjectURL(blob);setSrc(owned);}}).catch(e=>{if(live)setError(e.message);});
    return()=>{live=false;if(owned)URL.revokeObjectURL(owned);};
  },[batch,block.path]);
  useEffect(()=>{if(zoom&&dlg.current&&!dlg.current.open)dlg.current.showModal();else if(!zoom&&dlg.current?.open)dlg.current.close();},[zoom]);
  return <figure className="ux-book-figure my-4 border border-slate-300 rounded-xl overflow-hidden bg-white">
    {src?<button type="button" className="relative block w-full" onClick={()=>{setScale(1);setZoom(true);}} aria-label="Enlarge illustration"><img src={src} className="w-full h-auto object-contain" alt={block.alt||block.caption||'Book illustration'} loading="lazy"/><span className="absolute bottom-2 end-2 bg-white/90 p-2 rounded-lg shadow"><Maximize2 size={18}/></span></button>:<p className="p-4 text-sm">{error?'Image unavailable: '+error:'Loading illustration…'}</p>}
    {block.caption&&<figcaption className="p-3 text-sm">{renderText(block.caption)}</figcaption>}
    <dialog ref={dlg} onClose={()=>setZoom(false)} className="fixed inset-0 max-w-[98vw] max-h-[96vh] rounded-xl p-3 backdrop:bg-black/80">
      <div className="flex flex-wrap items-center gap-2 mb-2"><button className="btn-soft" onClick={()=>setScale(s=>Math.max(1,s-.5))}>−</button><button className="btn-soft" onClick={()=>setScale(s=>Math.min(4,s+.5))}>+</button><span>{Math.round(scale*100)}%</span><button className="ms-auto btn-primary" onClick={()=>setZoom(false)}>Close</button></div>
      {src&&<div className="max-h-[80vh] max-w-[90vw] overflow-auto"><img src={src} alt={block.alt||block.caption||'Book illustration'} style={{width:scale*100+'%',maxWidth:'none'}}/></div>}
    </dialog>
  </figure>;
}
export function BookTable({block,renderText}){
  const rows=(block.rows||[]).map((r,i)=>Array.isArray(r)?{cells:r,spans:block.colSpans?.[i]}:r), headings=rows[0]?.cells||[];
  // Simple grids become labelled row cards on small screens. Complex merged cells
  // stay a true table, horizontally scrollable instead of losing structure.
  const simple=headings.length>2&&rows.length>1&&rows.every(r=>r.cells.length===headings.length&&(!r.spans||r.spans.every(n=>n===1)));
  return <figure className="my-4 min-w-0"><figcaption className="font-bold mb-2">{renderText(block.caption||'')}</figcaption>
    <div className={'overflow-x-auto rounded-lg border border-slate-300 '+(simple?'hidden sm:block':'')} tabIndex={0} aria-label="Scrollable data table"><table className="w-full border-collapse text-sm text-start">
      <thead className="bg-[#123567] text-white"><tr>{headings.map((c,i)=><th key={i} colSpan={rows[0]?.spans?.[i]||1} scope="col" className="p-2 text-start align-top">{renderText(printable(c))}</th>)}</tr></thead>
      <tbody>{rows.slice(1).map((r,i)=><tr key={i}>{r.cells.map((c,j)=><td key={j} colSpan={r.spans?.[j]||1} className="border-t border-slate-300 align-top p-2 whitespace-pre-wrap min-w-[5rem]">{renderText(printable(c))}</td>)}</tr>)}</tbody>
    </table></div>
    {simple&&<div className="sm:hidden space-y-2">{rows.slice(1).map((r,i)=><dl key={i} className="rounded-lg border border-slate-300 p-3 space-y-2">{r.cells.map((c,j)=><div key={j}><dt className="text-xs font-bold opacity-80">{renderText(printable(headings[j]))}</dt><dd className="whitespace-pre-wrap">{renderText(printable(c))}</dd></div>)}</dl>)}</div>}
  </figure>;
}
export function BookContent({section,batch,index={references:[],glossary:[]},q='',onReference=()=>{}}){
  const regex=useMemo(()=>linkRegex(index,section.chapter),[index,section.chapter]);
  const renderText=t=><LinkedText text={t} index={index} chapter={section.chapter} q={q} regex={regex} onReference={onReference}/>;
  return <article className="space-y-4 min-w-0 break-words leading-relaxed">{section.blocks.map(b=><section key={b.id} id={'book-block-'+b.id} data-source-page={b.sourcePage||b.sourcePages?.[0]||section.startPage} data-source-pages={(b.sourcePages||[b.sourcePage||section.startPage]).join(' ')} className={'scroll-mt-24 '+(q&&normalizeText(blockText(b)).includes(normalizeText(q))?'ring-1 ring-amber-300 rounded-md':'')}>
    {b.type==='heading'?<h3 className={'font-display font-bold leading-snug '+(b.level===1?'text-2xl':'text-xl')}>{renderText(b.text)}</h3>:
      b.type==='list'?<ul className="list-disc ps-6 space-y-1">{b.items.map((t,i)=><li key={i}>{renderText(printable(t))}</li>)}</ul>:
      b.type==='table'?<BookTable block={b} renderText={renderText}/>:
      ['image','page'].includes(b.type)?<BookFigure batch={batch} block={b} renderText={renderText}/>:
      b.type==='code'?<pre className="overflow-auto text-sm p-3 rounded-lg bg-slate-900 text-slate-100 whitespace-pre-wrap">{b.text}</pre>:
      b.type==='note'?<aside className="ux-book-note border-s-4 border-[#173b70] rounded p-3 whitespace-pre-wrap">{b.label&&<strong>{renderText(b.label)} </strong>}{renderText(b.text)}</aside>:
      <p className={'whitespace-pre-wrap '+(b.type==='caption'?'text-sm opacity-80':'')+(b.emphasis==='bold'?' font-bold':b.emphasis==='italic'?' italic':'')}>{renderText(b.text)}</p>}
    </section>)}</article>;
}
const calculationConfig={
  prevalence:{title:'Prevalence precision (normal-approximation illustration)',labels:['Expected prevalence (%)','Target half-width (percentage points)'],defaults:[20,5],source:'Section 3.4'},
  risk:{title:'Compare outcome risks in a 2×2 table',labels:['Exposed: outcomes','Exposed: no outcome','Unexposed: outcomes','Unexposed: no outcome'],defaults:[30,70,34,266],source:'Section 5.7'},
  diagnostic:{title:'Diagnostic test accuracy',labels:['True positive','False positive','False negative','True negative'],defaults:[25,10,5,60],source:'Section 6.1'},
  transfers:{title:'What-if transfer outcomes (synthetic training project)',labels:['Referred transfer deaths assumed (0–12)','Inborn transfer deaths assumed (0–8)'],defaults:[0,0],source:'Workshop 6'}
};
const percent=x=>x==null?'Undefined':(x*100).toFixed(1)+'%';
const ratio=x=>x==null?'Undefined':x.toFixed(2);
export function BookCalculator({kind}){
  const config=calculationConfig[kind], [v,setV]=useState(config.defaults);
  const r=teachingCalculation(kind,v);
  return <aside className="mt-5 rounded-xl border-2 border-[#123567] p-3 space-y-3" aria-label="Interactive teaching aid">
    <p className="text-xs font-bold uppercase">Optional interactive teaching aid · {config.source}</p><h3 className="text-lg font-bold">{config.title}</h3>
    <p className="text-sm">Illustrative calculations only, separate from the printed book. Do not enter identifiable patient information.</p>
    <div className="grid sm:grid-cols-2 gap-2">{config.labels.map((label,i)=><label className="text-sm font-semibold" key={label}>{label}<input aria-label={label} type="number" min={0} step={kind==='prevalence'?'any':1} max={kind==='transfers'?(i===0?12:8):undefined} className="input w-full mt-1" value={v[i]} onChange={e=>setV(x=>x.map((n,j)=>j===i?e.target.value:n))}/></label>)}</div>
    <div className="ux-book-result rounded-lg p-3 font-semibold text-sm" role="status">{!r?'Enter valid values.':kind==='prevalence'?<>Approximate n = {r.n}. {r.flag?'Warning: small/extreme expected counts or boundary overlap; use Wilson/exact planning.':'Expected margin only; not a guaranteed confidence interval width.'}</>:kind==='risk'?<>Risk (exposed): {percent(r.r1)} · Risk (unexposed): {percent(r.r0)}<br/>Risk difference: {r.rd==null?'Undefined':(100*r.rd).toFixed(1)} percentage points; risk ratio: {ratio(r.rr)}; odds ratio: {ratio(r.or)}. These are descriptive point estimates, not causal effects; report confidence intervals in formal analysis.</>:kind==='diagnostic'?<>Sensitivity {percent(r.sensitivity)} · Specificity {percent(r.specificity)}<br/>PPV {percent(r.ppv)} · NPV {percent(r.npv)}. Predictive values depend on prevalence.</>:<>Assumed risk difference {r.rd.toFixed(1)} percentage points. Extreme bounds 13.1–26.5 points. This is a sensitivity scenario, not a confidence interval, and other transfer outcomes remain unknown in the original dataset.</>}</div>
  </aside>;
}
function calculatorFor(s){
  if(!s)return null;
  const key=s.id+' '+s.title;
  if(/(?:^|\b)3[.-]4(?:\b|$)|sample size and power/i.test(key))return 'prevalence';
  if(/(?:^|\b)5[.-]7(?:\b|$)|yes or no outcomes/i.test(key))return 'risk';
  if(/(?:^|\b)6[.-]1(?:\b|$)|diagnostic tests/i.test(key))return 'diagnostic';
  if(/workshop[- ]6(?:\b|$)|investigate missing outcomes/i.test(key))return 'transfers';
  return null;
}
const appendixTool=s=>/appendix[- ]a(?:\b|$)|protocol template/i.test(s?.id+' '+s?.title)?['Proposal builder','/proposal']:/appendix[- ]b(?:\b|$)|data dictionary/i.test(s?.id+' '+s?.title)?['Forms & data','/data']:/appendix[- ]c(?:\b|$)|analysis plan/i.test(s?.id+' '+s?.title)?['Statistical analysis','/analysis']:null;
function SettingsButton({children,onClick,label,pressed}){return <button type="button" onClick={onClick} aria-label={label} aria-pressed={pressed} className="ux-reader-control">{children}</button>;}
function BookReader({batch,index,uid,initialSection=null}){
  const [params,setParams]=useSearchParams(),[section,setSection]=useState(initialSection),[error,setError]=useState(''),[loading,setLoading]=useState(false),[query,setQuery]=useState(params.get('q')||''),[all,setAll]=useState(null),[searching,setSearching]=useState(false),[findOpen,setFindOpen]=useState(false),[toc,setToc]=useState(()=>typeof window!=='undefined'&&window.matchMedia?.('(min-width: 1024px)').matches),[pageInput,setPageInput]=useState(''),[filter,setFilter]=useState(''),[popover,setPopover]=useState(null);
  const [prefs,setPrefs]=useState({font:18,night:false,bookmarks:[],recent:[]});
  const key='emr:book-prefs:'+uid+':'+batch,ready=useRef(false);
  useEffect(()=>{ready.current=false;try{const p=JSON.parse(localStorage.getItem(key)||'{}');setPrefs({font:Number.isFinite(p.font)?Math.max(14,Math.min(28,p.font)):18,night:p.night===true,bookmarks:Array.isArray(p.bookmarks)?p.bookmarks.filter(x=>typeof x==='string'):[],recent:Array.isArray(p.recent)?p.recent.filter(x=>typeof x==='string'):[]});}catch{}ready.current=true;},[key]);
  const update=p=>setPrefs(old=>{let n=typeof p==='function'?p(old):{...old,...p};if(ready.current)try{localStorage.setItem(key,JSON.stringify(n));}catch{}return n;});
  const target=findBookTarget(index,{section:params.get('section'),anchor:params.get('anchor'),printedPage:Number(params.get('page'))||null,chapter:params.get('chapter')});
  const current=index.sections.find(s=>s.id===target.section),pos=index.sections.indexOf(current);
  const go=(id,anchor='',q='',page)=>{setPopover(null);if(typeof window!=='undefined'&&window.matchMedia('(max-width: 1023px)').matches)setToc(false);setParams({section:id,...(anchor?{anchor}:{}),...(q?{q}:{}),...(page?{page:String(page)}:{})});};
  useEffect(()=>{if(!current)return;let alive=true;setLoading(true);setError('');
    const cached=all?.find(s=>s.id===current.id)||(initialSection?.id===current.id?initialSection:null);
    Promise.resolve(cached||loadInteractiveSection(batch,current.id)).then(s=>{if(alive){setSection(s);update(p=>({...p,recent:[s.id,...p.recent.filter(x=>x!==s.id)].slice(0,12)}));}}).catch(e=>{if(alive)setError(e.message);}).finally(()=>{if(alive)setLoading(false);});
    return()=>{alive=false;};
  },[batch,current?.id]);
  useEffect(()=>{if(!section||section.id!==current?.id)return;const p=Number(params.get('page')),id=params.get('anchor');if(!p&&!id&&!params.get('section'))return;const el=id?document.getElementById('book-block-'+id):p?document.querySelector('[data-source-page="'+p+'"]')||document.querySelector('[data-source-pages~="'+p+'"]'):document.getElementById('reading-section');el?.scrollIntoView({block:'start'});},[section,params]);
  const live=useRef(true);useEffect(()=>{live.current=true;return()=>{live.current=false;};},[]);
  const openSearch=async()=>{setFindOpen(true);if(all||searching)return;setSearching(true);try{const data=await loadInteractiveSections(batch);if(live.current)setAll(data);}catch(e){if(live.current)setError(e.message);}finally{if(live.current)setSearching(false);}};
  const hits=useMemo(()=>all?searchBook(all,query):[],[all,query]);
  const groups=Object.entries(Object.groupBy?Object.groupBy(hits,h=>h.chapterTitle||h.chapter||'Other'):hits.reduce((a,h)=>{const k=h.chapterTitle||h.chapter||'Other';(a[k]??=[]).push(h);return a;},Object.create(null)));
  const prefsList=(ids,label)=><div className="space-y-1"><h3 className="text-sm font-bold">{label}</h3>{ids.length?ids.map(id=>{const s=index.sections.find(x=>x.id===id);return s&&<button key={id} className="text-start block text-sm underline" onClick={()=>go(id)}>{s.title}</button>;}):<p className="text-xs opacity-70">None yet</p>}</div>;
  const bookmarked=prefs.bookmarks.includes(current?.id);
  const activeTool=MODULES.find(m=>String(m.id)===String(current?.chapter));
  const linkedTools=(index.toolLinks||[]).filter(t=>t.sectionId===current?.id&&bookToolPath(t.href));
  return <main className={'ux-reader max-w-6xl mx-auto mb-24 min-w-0 '+(prefs.night?'ux-reader-night':'ux-reader-day')}>
    <header className="ux-reader-header p-4 space-y-2" id="reader-top"><Link to="/education" className="flex gap-2 items-center text-sm"><ArrowLeft size={16}/> Research education</Link><h1 className="text-2xl font-display font-bold">{index.book.title}</h1><p className="text-sm">{[index.book.author,index.book.edition].filter(Boolean).join(' · ')}</p><p className="text-xs text-white/80">Interactive reference · Read any section in any order. Separate from course progress.</p></header>
    <div className={'ux-reader-toolbar sticky top-0 z-10 flex items-center gap-1.5 p-2 border-b '+(prefs.night?'bg-[#101c31]':'bg-white')}><SettingsButton label="Contents" pressed={toc} onClick={()=>{setToc(x=>!x);if(!toc&&typeof window!=='undefined'&&window.matchMedia?.('(max-width: 1023px)').matches)requestAnimationFrame(()=>document.getElementById('reader-contents')?.scrollIntoView({block:'start'}));}}><BookOpen size={16} className="inline me-1"/> <span>Contents</span></SettingsButton><SettingsButton label="Search full book" pressed={findOpen} onClick={openSearch}><Search size={16} className="inline me-1"/> <span>Search</span></SettingsButton><SettingsButton label="Bookmark section" pressed={bookmarked} onClick={()=>current&&update(p=>({...p,bookmarks:bookmarked?p.bookmarks.filter(x=>x!==current.id):[...p.bookmarks,current.id]}))}><Bookmark size={16} fill={bookmarked?'currentColor':'none'}/></SettingsButton><SettingsButton label="Smaller text" onClick={()=>update(p=>({...p,font:Math.max(14,p.font-2)}))}>A−</SettingsButton><SettingsButton label="Larger text" onClick={()=>update(p=>({...p,font:Math.min(28,p.font+2)}))}>A+</SettingsButton><SettingsButton label={prefs.night?'Light mode':'Night mode'} pressed={prefs.night} onClick={()=>update(p=>({...p,night:!p.night}))}>{prefs.night?<Sun size={16}/>:<Moon size={16}/>}</SettingsButton></div>
    {findOpen&&<section className="p-3 border-b space-y-2"><div className="flex gap-2 items-center"><input className="input flex-1 min-w-0" aria-label="Search entire book" placeholder="Search text, tables and captions…" value={query} onChange={e=>setQuery(e.target.value)}/><button className="btn-soft" onClick={()=>setFindOpen(false)}>Close</button></div>
      {searching?<p role="status">Loading the private search index…</p>:query.trim().length>=2?<><p className="text-sm">{hits.length===180?'First 180':hits.length} matching blocks</p><div className="max-h-80 overflow-auto space-y-2">{groups.map(([heading,items])=><div key={heading}><h3 className="font-bold text-sm mt-2">{heading}</h3>{items.map(h=><button className="block w-full text-start border-b border-slate-300 p-2" key={h.sectionId+h.blockId} onClick={()=>{go(h.sectionId,h.blockId,query);setFindOpen(false);}}><strong className="text-sm">{h.title} · p.{h.page}</strong><p className="text-sm">{highlight(h.snippet,query)}</p></button>)}</div>)}</div></>:<p className="text-sm">Enter at least two characters.</p>}
    </section>}
    {error&&<p role="alert" className="p-3 text-red-700">{error}</p>}
    <div className="grid gap-4 lg:grid-cols-[minmax(0,280px)_minmax(0,1fr)] p-3 sm:p-5">
      {toc&&<aside id="reader-contents" className="ux-reader-contents min-w-0 space-y-4 border rounded-xl p-3 self-start scroll-mt-24">
        <div className="flex justify-between items-center"><h2 className="font-bold">Contents</h2><button aria-label="Hide contents" onClick={()=>setToc(false)}><ChevronDown/></button></div>
        <form className="flex gap-2" onSubmit={e=>{e.preventDefault();const p=Number(pageInput),t=findBookTarget(index,{printedPage:p});if(t.printedPage)go(t.section,'','',p);else setError('That printed page is not available.');}}><input className="input min-w-0 w-full" type="number" min={1} value={pageInput} onChange={e=>setPageInput(e.target.value)} placeholder="Printed page" aria-label="Printed page"/><button className="btn-soft">Go</button></form>
        <input className="input w-full" aria-label="Filter contents" value={filter} onChange={e=>setFilter(e.target.value)} placeholder="Filter chapter or section"/>
        <nav className="max-h-[48vh] overflow-auto space-y-1" aria-label="Chapters and sections">{index.sections.filter(s=>normalizeText([s.title,s.chapterTitle].join(' ')).includes(normalizeText(filter))).map(s=><button key={s.id} onClick={()=>go(s.id)} aria-current={s.id===current?.id?'page':undefined} className={'block w-full text-start rounded p-2 border '+(s.id===current?.id?'bg-[#123567] text-white':'border-transparent hover:border-slate-300')}><span className="block text-xs opacity-80">{s.chapterTitle||s.chapter}</span><span className="text-sm font-semibold">{s.title} · {s.startPage}</span></button>)}</nav>
        {prefsList(prefs.bookmarks,'Bookmarks')}{prefsList(prefs.recent,'Recently viewed')}
      </aside>}
      <div id="reading-section" className={toc?'min-w-0 scroll-mt-24':'lg:col-span-2 min-w-0 scroll-mt-24'}>
        {current&&<><p className="text-xs opacity-80">{current.chapterTitle||current.chapter} · Printed pp. {current.startPage}–{current.endPage} · Section {pos+1}/{index.sections.length}</p>{!(section?.id===current.id&&section.blocks[0]?.type==='heading'&&section.blocks[0]?.text===current.title)&&<h2 className="text-2xl font-display font-bold my-2 tracking-tight">{current.title}</h2>}<progress value={pos+1} max={index.sections.length} className="ux-progress w-full h-1.5 mb-3" aria-label="Position in book"/>
          {section?.id===current.id && <><details className="mb-3 border-b pb-2"><summary className="font-bold text-sm">On this page</summary>{section.blocks.filter(b=>b.type==='heading').map(b=><button key={b.id} onClick={()=>go(current.id,b.id)} className="block text-start text-sm py-1 underline">{b.text}</button>)}</details>
          <div className="ux-reading-body" style={{fontSize:prefs.font}}><BookContent section={section} batch={batch} index={index} q={params.get('q')||''} onReference={setPopover}/></div></>}
          {loading&&section?.id!==current.id&&<p role="status" className="p-4">Loading section…</p>}
          {calculatorFor(current)&&<BookCalculator key={current.id} kind={calculatorFor(current)}/>}
          {appendixTool(current)&&<aside className="border rounded-lg p-3 mt-6"><h3 className="font-bold">App template</h3><Link className="underline" to={appendixTool(current)[1]}>{appendixTool(current)[0]}</Link></aside>}
          {linkedTools.length>0&&<aside className="border rounded-lg p-3 mt-6"><h3 className="font-bold">Related research tools</h3>{linkedTools.map(t=><Link className="block underline" key={t.href+t.label} to={bookToolPath(t.href)}>{t.label}</Link>)}</aside>}
          {activeTool&&<aside className="border rounded-lg p-3 mt-6"><h3 className="font-bold">Practise in Easy Medical Research</h3><Link className="underline" to={activeTool.to}>{activeTool.tool}</Link> · <Link className="underline" to={'/learn?tab=path&chapter='+activeTool.id}>Guided course</Link></aside>}
          <div className="grid grid-cols-2 gap-2 mt-5">{pos>0&&<Link className="border rounded-xl p-3 text-sm" to={bookUrl(index.sections[pos-1].id)}><ArrowLeft size={16}/> Previous<br/>{index.sections[pos-1].title}</Link>}{pos<index.sections.length-1&&<Link className="border rounded-xl p-3 text-sm col-start-2" to={bookUrl(index.sections[pos+1].id)}><ArrowRight size={16}/> Next<br/>{index.sections[pos+1].title}</Link>}</div><button className="block mx-auto underline mt-4" onClick={()=>document.getElementById('reader-top')?.scrollIntoView()}>Back to top</button>
        </>}
      </div>
    </div>
    {popover&&<div role="dialog" aria-modal="true" aria-label="Book reference" className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4" onClick={()=>setPopover(null)}><div className="ux-book-reference rounded-xl p-4 max-w-lg w-full space-y-3" onClick={e=>e.stopPropagation()}><h3 className="font-bold">{popover.label||popover.term}</h3>{popover.definition&&<p>{popover.definition}</p>}<p>Printed page {popover.page}</p>{sourceLink(popover)&&<a target="_blank" rel="noopener noreferrer" href={sourceLink(popover)} className="block underline">Open source link provided in the book</a>}<button className="btn-primary" onClick={()=>go(popover.sectionId,popover.blockId)}>Go to original in book</button><button className="btn-soft ms-2" onClick={()=>setPopover(null)}>Close</button></div></div>}
  </main>;
}
export default function InteractiveBook(){
  const [account]=useStore('account',null),[cloud]=useStore('cloud',{}),[result,setResult]=useState(undefined),[error,setError]=useState('');
  useEffect(()=>{let alive=true;setResult(undefined);setError('');if(account?.uid&&cloud.authChecked)publishedCourse().then(async c=>c?.hasBook?{batch:c.id,index:await loadInteractiveBook(c.id)}:null).then(r=>{if(alive)setResult(r?{...r,uid:account.uid}:null);}).catch(e=>{if(alive){setError(e.message);setResult(null);}});return()=>{alive=false;};},[account?.uid,cloud.authChecked]);
  if(result&&result.uid===account?.uid)return <BookReader key={account.uid+result.batch} {...result}/>;
  return <section className="card space-y-3"><h1 className="font-display text-xl font-bold">Easy Paediatric Research Guide · Interactive book</h1><p>{result===undefined&&account?.uid?'Checking published edition…':'The interactive book is available after its author activates a private edition. Sign in for access.'}</p>{error&&<p role="alert">{error}</p>}<Link className="btn-soft" to="/learn?tab=path">Main course</Link> <Link className="btn-soft" to="/companion">Public companion</Link></section>;
}
export {BookReader};
