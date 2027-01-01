import { useMemo, useState } from 'react';
import { Check, CircleAlert, ShieldCheck } from 'lucide-react';
import { ErrorNote } from './ui.jsx';
import { useDetailedWorking } from '../lib/working.js';
import { useAiReady } from './AiLocked.jsx';
import { usePipelineLive } from '../lib/pipelinerunner.js';
import { claimFlags, citedClaims, sayOfPapers, takeCitationOff, takeSentenceOut, uncheckedClaims, unreadClaimDetails, gapClaimDetails } from '../lib/proposalclaims.js';
import { proposalPublisherLink } from '../lib/proposalSearch.js';
import { checkClaims } from '../lib/claimrun.js';

/** Why one sentence is shown, in plain words. */
function reason(flag, L) {
  const names = flag.papers.map((p) => `${p.authors?.[0]?.family || 'Paper'} ${p.year || ''}`.trim()).join('; ');
  if (flag.kind === 'absence') return L(`This says that evidence is missing. ${names} cannot be cited for what it did not study.`, `تقول هذه الجملة إن الأدلة غير موجودة. لا يُستشهد بـ ${names} على ما لم تدرسه.`);
  if (flag.kind === 'numbers') return L(`${flag.detail} is not in the abstract of ${names}. Check it in the paper itself.`, `${flag.detail} غير موجود في ملخص ${names}. تحقق منه في الورقة نفسها.`);
  if (flag.kind === 'bare') return L('This gives a number with no source. Name the paper or the report it came from, as (Author, Year).', 'رقم بلا مصدر. اذكر الورقة أو التقرير هكذا (المؤلف، السنة).');
  if (flag.kind === 'nostudy' && flag.detail) return L('This says that evidence is missing. Only the papers you kept were read, so say it of them.', 'تقول هذه الجملة إن الأدلة غائبة. لم تُقرأ إلا أوراقك، فقلها عنها.');
  if (flag.kind === 'nostudy') return L('This says that nobody has studied it. Only the papers you kept were read, so say it of them.', 'تقول هذه الجملة إن أحدًا لم يدرس هذا. لم تُقرأ إلا الأوراق التي احتفظت بها، فقلها عنها.');
  if (flag.kind === 'many') return L(`${flag.detail} papers are cited for one claim: ${names}. Keep the one or two that say it.`, `${flag.detail} أوراق لادعاء واحد: ${names}. أبقِ ما يقوله منها.`);
  if (flag.kind === 'subject') return L(`This is about ${flag.detail}, and the abstract of ${names} does not name it. Check the original paper before deciding whether this is unsupported.`, `الجملة عن ${flag.detail} ولا يذكره ملخص ${names}. استشهد بورقة درسته.`);
  const head = flag.verdict === 'opposite' ? L(`${names} says the contrary of the factual claim.`, `${names} تقول العكس.`) : flag.verdict === 'partly' ? L(`${names} supports only part of the factual claim.`, `${names} تدعم جزءًا من هذا فقط.`) : L(`${names} does not establish the factual claim in the supplied evidence.`, `${names} لا تقول هذا في ملخصها.`);
  return `${head}${flag.detail ? ` ${flag.detail}` : ''}`;
}

const statuses = {
  'abstract-ready':['Indexed abstract available','الملخص متاح'], 'no-abstract':['No sufficient abstract','لا ملخص كافٍ'],
  'missing-identifier':['No stable DOI or PubMed ID','لا معرّف موثوق'], limit:['Not selected (20-paper limit)','لم تُختر (حد ٢٠ ورقة)'],
  retracted:['Retracted — not eligible','مسحوبة'], submitted:['Selected for writing prompt; awaiting consent or result','مختارة للمسودة؛ بانتظار الإذن أو النتيجة'],
  'quote-verified':['Supporting quote found in source','تم التحقق من الاقتباس'], 'no-quote-used':['No verified quotation used in draft','لا اقتباس موثّق في المسودة'],
  'not-submitted':['Not submitted at model context limit','لم تُرسل بسبب حد السياق'], 'generation-failed':['Draft generation failed; source remains available','تعذرت المسودة والمصدر لا يزال متاحًا'],
  'looking-for-open-text':['Checking lawful open access','أبحث عن نص مفتوح قانوني'], 'open-excerpts-ready':['Relevant open-text excerpts available','مقتطفات مفتوحة متاحة'],
  'no-accessible-text':['No accessible text returned','لم يُرجع نص متاح'], 'access-failed':['Access lookup failed','تعذر التحقق من الوصول'], checking:['Comparing factual claim','أقارن الادعاء'],
  compared:['Comparison complete (see verdict)','اكتملت المقارنة؛ راجع النتيجة'], partial:['Some comparisons could not finish','تعذر إكمال بعض المقارنات'], unverified:['Comparison could not be verified','تعذر التحقق من المقارنة'],
};
const stages = {prepare:['Preparing source list','أجهز المصادر'],draft:['Writing from eligible abstracts','أكتب من الملخصات'], 'draft-ready':['Draft generated; quotation check complete','أُنجزت المسودة'], failed:['Draft generation stopped; source list retained','توقفت المسودة وبقيت المصادر'], retrieve:['Checking publication access','أتحقق من الوصول'],checking:['Checking factual claims','أتحقق من الادعاءات'],done:['Citation check finished','اكتمل فحص الاستشهادات']};
export function ProposalProgress({ progress, live, L }) {
  if (!progress) return null;
  const { stage, current, done, total, papers = [] } = progress;
  const title = stages[stage] || ['Preparing','أجهز'];
  const waiting=live?.wait?.until>Date.now();
  return <section role="status" aria-live="polite" data-proposal-progress className="rounded-xl border border-line bg-surface-wash p-3 space-y-2">
    <div className="flex gap-2 items-start justify-between"><b className="text-[14px]">{L(...title)}</b><span className="muted text-[12px] shrink-0">{done}/{total}</span></div>
    {!!total&&<progress aria-label={L('Completed items','العناصر المكتملة')} className="w-full h-2 accent-blue-700" value={done} max={total}/>}
    {current&&<p className="break-words text-[13px]">{current}</p>}
    {waiting&&<p className="text-[12px] text-amber-800 dark:text-amber-200">{L('AI provider is busy; retrying within the bounded attempt limit.','النموذج مشغول؛ نحاول مجددًا ضمن الحد.')}</p>}
    <ul className="divide-y divide-line max-h-[52vh] overflow-y-auto">{papers.map(p=><li key={p.id} className="py-2 text-[12px]"><p className="font-medium break-words" dir="auto">{p.title} {p.year?(`(${p.year})`):''}</p><p className={['unverified','partial','generation-failed','access-failed','retracted','no-abstract','no-accessible-text','missing-identifier'].includes(p.status)?'text-amber-800 dark:text-amber-200':'muted'}>{L(...(statuses[p.status]||['Pending','قيد الانتظار']))}{p.total? ` · ${p.checked||0} ${L('compared','تمت المقارنة')}, ${p.failed||0} ${L('unverified','غير متحقق')}/${p.total}`:''}</p>{p.access&&<p className="muted">{L(...(({ 'open-text':['Lawful open text retrieved; only excerpts used','تم جلب نص مفتوح واستخدام مقتطفات'], 'not-open-indexed':['No open text indexed; may require subscription','لا نص مفتوح مفهرس'], 'open-link-only':['Open-text body unavailable in reader','النص غير متاح في القارئ'], 'access-failed':['Access check failed','تعذر التحقق من الوصول'], 'lookup-limit':['Open-text retry limit reached; retry remaining sources separately','بلغ حد إعادة المحاولة'], unknown:['Access not established','الوصول غير مؤكد']}[p.access])||['Access not established','الوصول غير مؤكد']))}</p>}{p.snippet&&<details className="mt-1"><summary className="cursor-pointer underline">{L('Locally matched abstract passage (not a verdict)','مقتطف مطابق محليًا (ليس حكمًا)')}</summary><p className="mt-1 break-words" dir="auto">{p.snippet}</p>{proposalPublisherLink(p)&&<a href={proposalPublisherLink(p)} target="_blank" rel="noreferrer" className="underline text-brand-800">{L('Open source','افتح المصدر')}</a>}</details>}</li>)}</ul>
  </section>;
}
const paperName = p => [p.authors?.[0]?.family,p.year].filter(Boolean).join(' ') || p.title || p.ref || 'Unresolved reference';
const PaperLinks = ({ papers, L }) => <ul className="space-y-1">{papers.map((p,i)=>{const url=proposalPublisherLink(p);return <li key={p.id||i} className="text-[12px] break-words"><strong>{paperName(p)}</strong>{p.title&&' — '+p.title}{url&&<> · <a href={url} target="_blank" rel="noreferrer" className="underline text-brand-800">{L('Open source','افتح المصدر')}</a></>}</li>;})}</ul>;
const failureWhy = (r,L) => {
  const reasons={'missing-verdict':['AI did not return a verdict for this sentence.','لم يُرجع النموذج حكمًا لهذه الجملة.'],'unverified-quote':['The returned quotation was not found in accessible text. This is not evidence that the citation is wrong.','لم نجد الاقتباس في النص المتاح؛ لا يعني أن الاستشهاد خاطئ.'],'no-source-text':['No usable abstract or lawful open-text excerpt could be retrieved.','لم يتوفر نص قابل للقراءة.'],'access-failed':['The source access lookup failed.','تعذر التحقق من الوصول.'],'retracted-source':['A cited record is retracted; do not use as supporting evidence.','ورقة مسحوبة؛ لا تُستخدم كدليل.'],'comparison-failed':['The comparison request failed or timed out; earlier results were kept.','فشل طلب المقارنة؛ حُفظت النتائج السابقة.'],'meaning-needs-review':['The local text check found no exact match. This is not a failed citation; a paraphrase needs semantic or manual comparison.','لا يوجد تطابق حرفي محلي؛ قد تكون إعادة صياغة تحتاج مراجعة.'],'comparison-blocked':['The AI request was blocked by access, consent or allowance settings. Check those settings before retrying.','تعذر الطلب بسبب الوصول أو الإذن أو الحصة.']};
  return L(...(reasons[r.reason]||['Earlier comparison could not be verified. Retry to identify the cause.','تعذر التحقق من المقارنة السابقة. حاول مجددًا.']));
};
/**
 * Does each cited paper say what its sentence says? The rules read at once; the AI reads when asked.
 * kept and onKept hold the verdicts with the proposal, so nothing is read twice.
 */
export default function ClaimCheck({ id, text, sources, kept, onKept, onText, L, bare = false }) {
  const ready = useAiReady();
  const live = usePipelineLive(`claims:${id}`);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [progress,setProgress]=useState(null);
  useDetailedWorking(Boolean(busy));
  const flags = useMemo(() => claimFlags(text, sources, kept, { bare }), [text, sources, kept, bare]);
  const cited = useMemo(() => citedClaims(text, sources).length, [text, sources]);
  const left = useMemo(() => uncheckedClaims(text, sources, kept), [text, sources, kept]);
  const unreadRows = useMemo(() => unreadClaimDetails(text,sources,kept),[text,sources,kept]);
  const unread=unreadRows.length;
  const gaps=useMemo(()=>gapClaimDetails(text,sources,kept),[text,sources,kept]);
  if (!cited && !flags.length) return null;
  const run = async (retryOpen=false, localOnly=false) => {
    setBusy('checking'); setError('');setProgress(null);
    try {
      onKept(await checkClaims({ liveId: `claims:${id}`, text, sources, kept, retryOpen, localOnly, onProgress:setProgress, onPartial:onKept }));
    } catch (e) { setError(e.message === 'stopped' ? '' : e.message); }
    setBusy('');
  };
  return (
    <div className="space-y-2" data-claim-check={flags.length}>
      {flags.length > 0 ? (
        <div className="rounded-[14px] border border-amber-300 bg-amber-50 p-3 text-amber-900 dark:bg-amber-900/20 dark:text-amber-100">
          <p className="flex items-center gap-2 text-[14px] font-semibold"><CircleAlert size={16} aria-hidden="true" /> {L(`${flags.length} ${flags.length === 1 ? 'sentence needs' : 'sentences need'} a look`, `${flags.length} من الجمل المستشهد لها تحتاج مراجعة`)}</p>
          <ul className="mt-1 divide-y divide-amber-200 dark:divide-amber-800">
            {flags.map((x) => (
              <li key={x.text} className="space-y-1 py-2 text-[13px] leading-5">
                <p className="font-semibold" dir="auto">“{x.text}”</p>
                <p>{reason(x, L)}</p>
                {x.checkedText&&x.checkedText!==x.text&&<p><b>{L('Factual clause checked:','الادعاء المفحوص:')}</b> {x.checkedText}</p>}
                <PaperLinks papers={x.papers} L={L}/>
                {x.quote && x.kind === 'source' && <p className="opacity-80" dir="auto">{L(x.sourceKind==='open-text-excerpts'?'Verified open-text excerpt: ':'Verified source words: ', 'كلمات المصدر: ')}“{x.quote}”{x.paperId&&x.papers.find(p=>p.id===x.paperId)&&<span> ({paperName(x.papers.find(p=>p.id===x.paperId))})</span>}</p>}
                <div className="flex flex-wrap gap-2 pt-0.5">
                  {x.kind === 'nostudy'
                    ? <button type="button" className="btn-soft min-h-[40px] px-3 text-[13px]" onClick={() => onText(sayOfPapers(text, x.text))}>{L('Say it of my papers', 'قلها عن أوراقي')}</button>
                    : x.kind !== 'bare' && !x.gap && <button type="button" className="btn-soft min-h-[40px] px-3 text-[13px]" onClick={() => onText(takeCitationOff(text, x.text))}>{L('Take the citation off', 'احذف الاستشهاد')}</button>}
                  {x.kind !== 'absence' && !x.gap && <button type="button" className="btn-ghost min-h-[40px] px-3 text-[13px]" onClick={() => onText(takeSentenceOut(text, x.text))}>{L('Take the sentence out', 'احذف الجملة')}</button>}
                  {x.kind !== 'absence' && <button type="button" className="btn-ghost min-h-[40px] px-3 text-[13px]" onClick={() => onKept({ rows: kept?.rows || [], at: kept?.at || 0, ok: [...(kept?.ok || []), x.text] })}>{x.kind === 'bare' ? L('It needs no source', 'لا يحتاج إلى مصدر') : x.kind === 'nostudy' ? L('I searched, it is so', 'بحثت وهو كذلك') : x.kind === 'many' ? L('I read them, they all say this', 'قرأتها وكلها تقول هذا') : L('I read the paper, it says this', 'قرأت الورقة وهي تقول هذا')}</button>}
                </div>
              </li>
            ))}
          </ul>
        </div>
      ) : cited > 0 && left === 0 && !unread && <p className="flex items-center gap-2 text-[13px] font-semibold text-emerald-800 dark:text-emerald-300"><Check size={15} aria-hidden="true" /> {L('No unresolved citation alerts in the checks performed. This is not full-text appraisal.', 'قورنت كل جملة بورقتها.')}</p>}
      {gaps.length>0&&<section className="rounded-xl border border-blue-200 bg-surface-wash p-3 space-y-2"><h4 className="text-[14px] font-semibold">{L('Finding and research-gap inference','النتيجة والفجوة البحثية')}</h4>{gaps.map(g=><div key={g.text} className="space-y-1 border-t border-line pt-2 text-[13px]"><p className="font-semibold" dir="auto">{g.text}</p><p><b>{L('Source finding:','نتيجة المصدر:')}</b> {g.finding}</p>{g.verdict==='supports'&&<p className="text-emerald-700 dark:text-emerald-300">{L('Finding supported; keep the citation.','النتيجة مدعومة؛ أبقِ الاستشهاد.')}</p>}{g.quote&&<p>{L('Verified source words: ','كلمات المصدر: ')}“{g.quote}”</p>}<p><b>{L('Your gap inference:','استنتاجك للفجوة:')}</b> {g.gap}</p><p className="muted">{L('This is a question about the study’s scope, not a claim the paper needs to state verbatim. Qualify it as limited to the evidence reviewed; confirm the full text before asserting it did not measure the outcome.','هذا استنتاج يخص نطاق الدراسة، وليس ادعاءً يجب أن تقوله الورقة حرفيًا. قيّده بالأدلة المقروءة وتحقق من النص الكامل قبل الجزم.')}</p><PaperLinks papers={g.papers} L={L}/></div>)}</section>}
      {unread>0&&<section className="rounded-xl border border-amber-300 p-3 space-y-2" data-unread="true"><h4 className="font-semibold text-[14px]">{L(`${unread} cited sentences remain unverified`,`${unread} جملة لم تُتحقق`)}</h4>{unreadRows.map(r=><div key={r.text} className="border-t border-line pt-2 text-[13px] space-y-1"><p className="font-semibold" dir="auto">“{r.text}”</p><p>{failureWhy(r,L)}</p><PaperLinks papers={r.papers} L={L}/></div>)}</section>}
      {progress&&<ProposalProgress progress={progress} live={live} L={L}/>}
      {!busy&&(left>0||unread>0||flags.some(f=>f.kind==='source'&&['no','partly'].includes(f.verdict)))&&<button type="button" className="btn-soft min-h-[44px] w-full px-3 text-[14px]" disabled={!ready} onClick={()=>run(unread>0||left===0,false)}><ShieldCheck size={16} aria-hidden="true"/>{left>0?L(`Check factual claims (local first, AI if needed; ${left} pending)`,`تحقق من الادعاءات (${left})`):L('Retry comparisons / look for lawful open text','أعد المقارنة وابحث عن نص مفتوح قانوني')}</button>}
      {!busy&&(left>0||unread>0)&&<button type="button" className="btn-ghost min-h-[44px] w-full px-3 text-[13px]" onClick={()=>run(false,true)}>{L('Check exact wording locally — no AI requests','تحقق حرفيًا محليًا دون طلبات الذكاء الاصطناعي')}</button>}
      <ErrorNote error={error} />
    </div>
  );
}
