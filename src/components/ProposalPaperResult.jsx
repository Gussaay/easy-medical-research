import { useEffect, useRef, useState } from 'react';
import { BookOpen, ExternalLink, FileText, Loader2 } from 'lucide-react';
import { plainText } from '../lib/plainText.js';
import { checkRetractionsAndAccess, europePmcOpenText } from '../lib/sources.js';
import { doiKey } from '../lib/referenceIdentity.js';
import { proposalAccess, proposalPublisherLink } from '../lib/proposalSearch.js';
import { getStore } from '../lib/store.js';

const legalUrl=u=>{try{const x=new URL(u);return x.protocol==='https:'?x.href:'';}catch{return '';}};
const styles='btn-soft min-h-[44px] px-3 text-[13px]';
export default function ProposalPaperResult({paper,action,match,L}){
 const [open,setOpen]=useState(false),[result,setResult]=useState(null),[busy,setBusy]=useState(''),[error,setError]=useState(''),[legal,setLegal]=useState(null);
 const active=useRef(true);
 useEffect(()=>{active.current=true;return()=>{active.current=false;};},[]);
 const source=paper.foundIn?.join(' / ')||paper.source||'';
 const access=result?.status||proposalAccess(paper);
 const retracted=paper.retracted===true||legal?.retracted===true;
 const publisher=proposalPublisherLink(paper);
 const labels={
   'open-indexed':L('Open access indexed · full text may be available','وصول مفتوح مفهرس · قد يتوفر النص الكامل'),
   'open-text':L('Open-access article text loaded','تم تحميل نص المقالة المفتوح'),
   'open-link-only':L('Open access indexed · in-app text unavailable','وصول مفتوح مفهرس · النص غير متاح داخل التطبيق'),
   'not-open-indexed':L('No open full text indexed · access may be restricted','لا يوجد نص كامل مفتوح مفهرس · قد يكون الوصول مقيّدًا'),
   'unknown':L('Full-text access not established','لم يتم تأكيد الوصول للنص الكامل'),
 };
 const identity=[paper.doi&&'DOI: '+paper.doi,paper.pmid&&'PMID: '+paper.pmid,paper.pmcid].filter(Boolean).join(' · ');
 const allowed=()=>active.current&&getStore('account',null)?.uid===owner;
 let owner=getStore('account',null)?.uid;
 const checkText=async()=>{
   owner=getStore('account',null)?.uid;setBusy('text');setError('');
   try{const r=await europePmcOpenText(paper);if(allowed())setResult(r);}
   catch{if(allowed())setError(L('Access check did not answer. Try again; this is not evidence of a paywall.','تعذّر التحقق من الوصول. حاول مجددًا؛ لا يعني ذلك أن الوصول مدفوع.'));}
   finally{if(allowed())setBusy('');}
 };
 const checkLegal=async()=>{
   owner=getStore('account',null)?.uid;setBusy('legal');setError('');
   try{const checked=await checkRetractionsAndAccess([{...paper,doi:doiKey(paper.doi)}]);if(allowed())setLegal(checked.get(doiKey(paper.doi))||{});}
   catch{if(allowed())setError(L('Access check did not answer.','تعذّر التحقق من الوصول.'));}
   finally{if(allowed())setBusy('');}
 };
 return <li className="py-3 space-y-2 min-w-0" data-proposal-paper>
   <div className="flex items-start gap-2">
    <div className="min-w-0 flex-1">
     <h4 className="text-[14px] font-semibold leading-5 break-words" dir="auto">{plainText(paper.title)}</h4>
     <p className="muted text-[12px] break-words">{[paper.authors?.[0]?.family&&paper.authors[0].family+(paper.authors.length>1?' et al.':''),paper.year,paper.journal,source].filter(Boolean).join(' · ')}</p>
     {identity&&<p className="muted text-[11px] break-all">{identity}</p>}
    </div>
    {action}
   </div>
   <div className="flex flex-wrap gap-1.5 items-center text-[11px] leading-4">
     {match?.total>0&&<span className="rounded-full bg-surface-wash px-2 py-1">{match.matched===match.total?L('All entered concepts found','تطابق جميع المفاهيم المدخلة'):L('Related candidate · screen first','مرشح ذو صلة · افحصه أولًا')}</span>}
     <span className={'rounded-full px-2 py-1 '+(access==='open-text'||access==='open-indexed'?'bg-emerald-50 text-emerald-800':'bg-amber-50 text-amber-900')}>{labels[access]||labels.unknown}</span>
     {!paper.abstract&&<span className="rounded-full bg-surface-wash px-2 py-1">{L('Metadata only','بيانات مرجعية فقط')}</span>}
   </div>
   {retracted&&<p className="text-red-700 dark:text-red-300 text-[13px] font-bold">{L('Retracted or retraction notice — do not use as supporting evidence.','مسحوبة أو إشعار سحب — لا تستخدمها كدليل داعم.')}</p>}
   <div className="flex flex-wrap gap-2">
     <button type="button" className={styles} onClick={()=>setOpen(v=>!v)}><BookOpen size={15}/>{open?L('Close reader','أغلق القارئ'):L('Read inside app','اقرأ داخل التطبيق')}</button>
     {publisher&&<a className={styles} href={publisher} target="_blank" rel="noreferrer"><ExternalLink size={15}/>{paper.doi?L('Publisher / DOI','الناشر / DOI'):L('Source record','سجل المصدر')}</a>}
   </div>
   {open&&<section className="rounded-xl border border-line bg-surface-wash p-3 space-y-3" data-proposal-reader>
     <p className="font-semibold text-[13px]">{L('Indexed abstract','الملخص المفهرس')}</p>
     <p className="text-[13px] whitespace-pre-wrap break-words leading-6" dir="auto">{plainText(paper.abstract)||L('No abstract was supplied by these indexes. This is a citation candidate, not evidence of results.','لم توفر الفهارس ملخصًا. هذا مرجع محتمل وليس دليلًا على النتائج.')}</p>
     <p className="muted text-[12px]">{L('Only the text actually read can support claims. Abstract-only reading is not full-text appraisal.','لا تستند الادعاءات إلا إلى النص المقروء. قراءة الملخص ليست تقييمًا للنص الكامل.')}</p>
     {result?.status!=='open-text'&&(paper.doi||paper.pmid||paper.pmcid)&&<button type="button" disabled={!!busy} className={styles} onClick={checkText}>{busy==='text'?<Loader2 size={15} className="animate-spin"/>:<FileText size={15}/>} {L('Check and read lawful open text','تحقق واقرأ النص المفتوح القانوني')}</button>}
     {result&&result.status!=='open-text'&&<p role="status" className="text-[13px] text-amber-900 dark:text-amber-200">{L('Full text unavailable in this reader. Open the publisher or look for a lawful author/institutional copy; access may require a subscription.','النص الكامل غير متاح في القارئ. افتح موقع الناشر أو ابحث عن نسخة قانونية؛ قد يتطلب اشتراكًا.')}</p>}
     {paper.doi&&result?.status!=='open-text'&&!legal&&<button type="button" className={styles} disabled={!!busy} onClick={checkLegal}>{busy==='legal'?<Loader2 size={15} className="animate-spin"/>:<SearchIcon/>} {L('Find legal open copy','ابحث عن نسخة مفتوحة قانونية')}</button>}
     {legal&&legalUrl(legal.oaPdf)&&<a className={styles} href={legalUrl(legal.oaPdf)} target="_blank" rel="noreferrer"><ExternalLink size={15}/>{L('Legal open-access copy','نسخة مفتوحة قانونية')}</a>}
     {legal&&!legalUrl(legal.oaPdf)&&<p className="text-[12px] muted">{L('No legal open-copy link returned by OpenAlex. This does not prove no other copy exists.','لم يُرجع OpenAlex رابط نسخة مفتوحة قانونية. لا يثبت ذلك عدم وجود نسخة أخرى.')}</p>}
     {result?.status==='open-text'&&<div className="space-y-2" data-proposal-fulltext><h4 className="font-semibold text-[13px]">{L('Open-access article body · Europe PMC','نص المقالة المفتوح · Europe PMC')}</h4><a className="text-[12px] underline text-brand-800 break-words" href={'https://europepmc.org/articles/'+result.pmcid} target="_blank" rel="noreferrer">{result.pmcid}</a><p className="text-[12px] muted">{L('Text view omits figures, tables and references. Consult the original for complete appraisal.','العرض النصي لا يشمل الأشكال والجداول والمراجع. راجع الأصل للتقييم الكامل.')}{result.truncated&&L(' Text shortened at display limit.',' اختُصر النص عند حد العرض.')}</p><div className="max-h-[65vh] overflow-y-auto whitespace-pre-wrap break-words text-[14px] leading-6" dir="auto">{result.text}</div></div>}
     {error&&<p role="alert" className="text-red-700 text-[13px]">{error}</p>}
   </section>}
 </li>;
}
const SearchIcon=()=> <ExternalLink size={15}/>;
