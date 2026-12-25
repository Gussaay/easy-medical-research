import { useContext, useEffect, useMemo, useRef, useState } from 'react';
import { BookOpen, Check, FilePenLine, Loader2, Quote, Search } from 'lucide-react';
import { CopyButton, ErrorNote } from './ui.jsx';
import { ChangePreview, PreviewContext, WhereItSays } from './FixKit.jsx';
import { useStore } from '../lib/store.js';
import { NEEDS, needById } from '../lib/claimneeds.js';
import { findForAll, findSources, findsKey, keepFind, matchLevel } from '../lib/sourcefinder.js';
import { wordsKey } from '../lib/onecheck.js';
import { librarySourcesForClaim } from '../lib/agent.js';
import { searchRecent } from '../lib/sources.js';
import { formatReference } from '../lib/citations.js';

// The sentences of a paper that need a source, each with the paper that fits it best and the
// very words that paper uses. It searches by itself when the page opens (Dr Qusay, 25 Dec 2026:
// "search automatic and come with suggestion rather than make user do it").
const ASK = {
  library: async (sentence) => (await librarySourcesForClaim(sentence, [])).library,
  web: (query) => searchRecent(query, 0, 6),
};
const FROM = { saved: ['Saved in your project', 'محفوظة في مشروعك'], library: ['Child health library', 'مكتبة صحة الطفل'] };
const LEVEL = {
  close: ['Says much the same', 'يقول الشيء نفسه تقريبًا', 'bg-emerald-50 text-emerald-800'],
  near: ['On the same point', 'في النقطة نفسها', 'bg-sky-50 text-sky-800'],
  weak: ['Only loosely related', 'صلته ضعيفة', 'bg-amber-50 text-amber-900'],
};

function Match({ p, L }) {
  const lv = LEVEL[matchLevel(p.score)];
  return (
    <span className="flex flex-wrap gap-1.5 text-[11px] font-semibold leading-5">
      <span className={`rounded-full px-2 ${lv[2]}`}>{L(lv[0], lv[1])}</span>
      <span className="rounded-full bg-slate-100 px-2 text-slate-700">{FROM[p.from] ? L(...FROM[p.from]) : (p.source || 'PubMed')}</span>
    </span>
  );
}
const about = (p) => [((p.authors || [])[0]?.family || (p.authors || [])[0]?.name || ''), p.year, p.journal].filter(Boolean).join(' \u00b7 ');

/** One sentence: why it needs a source, the best paper found, and one tap to cite it. */
export function SourceCard({ sentence, need, n, papers, waiting, failed, L, onCite, onFound, onLeave, onShow }) {
  const [pick, setPick] = useState(0);
  const [others, setOthers] = useState(false);
  const [read, setRead] = useState(false);
  const [shown, setShown] = useState(null);
  const [done, setDone] = useState('');
  const [error, setError] = useState('');
  const [words, setWords] = useState(null);
  const [busy, setBusy] = useState(false);
  const preview = useContext(PreviewContext);
  const rule = needById(need);
  const paper = papers?.[pick] || null;
  useEffect(() => { setPick(0); setShown(null); setRead(false); }, [papers]);
  const go = () => { setError(''); try { setDone(onCite(paper, sentence) || L('your text', 'نصك')); setShown(null); } catch (e) { setError(e.message || String(e)); } };
  const cite = () => {
    setError('');
    if (!preview) { go(); return; }
    try { setShown(preview.cite(paper, sentence)); } catch (e) { setError(e.message || String(e)); }
  };
  const search = async (e) => {
    e.preventDefault(); setBusy(true); setError('');
    try { onFound(await findSources(sentence, { ask: ASK, query: words.trim() })); setWords(null); } catch (x) { setError(x.message || String(x)); }
    setBusy(false);
  };
  return (
    <li className="space-y-2.5 rounded-[18px] border border-line bg-card p-4 shadow-card" data-source-card={need}>
      <div>
        <p className="text-[12px] font-semibold leading-5 text-amber-800">{n}. {rule ? L(rule.en, rule.ar) : ''}</p>
        <p className="text-[15px] leading-6" dir="auto">{sentence}</p>
      </div>
      {done ? <p className="flex items-start gap-1.5 text-[13px] font-semibold text-emerald-700"><Check size={16} className="mt-0.5 shrink-0" aria-hidden="true" /> {L(`Cited in ${done}, and added to your reference list, as tracked changes.`, `استُشهد به في ${done} وأُضيف إلى قائمة مراجعك كتعديلات متتبَّعة.`)}</p> : (
        <>
          {!papers && !failed && <p className="muted flex items-center gap-2 text-[13px]" role="status"><Loader2 size={14} className={waiting ? 'animate-spin' : 'hidden'} aria-hidden="true" /> {waiting ? L('Searching for a source…', 'أبحث عن مصدر…') : L('Not searched yet.', 'لم يُبحث عنه بعد.')}</p>}
          {!papers && failed && <p className="text-[13px] text-amber-800">{failed}</p>}
          {papers && !papers.length && <p className="text-[13px] leading-5">{L('No paper found that speaks of this. Try other words, or change the sentence if nothing backs it.', 'لم أجد ورقة تتحدث عن هذا. جرّب كلمات أخرى، أو عدّل الجملة إن لم يدعمها شيء.')}</p>}
          {paper && !shown && (
            <div className="space-y-2 rounded-[14px] bg-surface-wash p-3" data-best-source={paper.from}>
              {matchLevel(paper.score) === 'weak' && <p className="text-[13px] font-semibold leading-5">{L('No close match found. The nearest paper:', 'لا يوجد تطابق قريب. أقرب ورقة:')}</p>}
              <Match p={paper} L={L} />
              {paper.passage
                ? <blockquote dir="ltr" className="border-s-4 border-brand-600 ps-2.5 text-[14px] leading-6">“{paper.passage}”</blockquote>
                : <p className="muted text-[13px] leading-5">{L('Its abstract has no sentence on this point. Read it before you cite it.', 'لا توجد في ملخصه جملة عن هذه النقطة. اقرأه قبل الاستشهاد به.')}</p>}
              <a href={paper.url || (paper.doi ? `https://doi.org/${paper.doi}` : undefined)} target="_blank" rel="noreferrer" dir="ltr" className="block text-[13px] font-semibold leading-5 underline">{paper.title}</a>
              <p className="muted text-[12px] leading-4" dir="ltr">{about(paper)}</p>
              {read && <WhereItSays paper={paper} claim={sentence} L={L} />}
              <div className="flex flex-wrap gap-2">
                {onCite ? <button type="button" onClick={cite} className={`${matchLevel(paper.score) === 'weak' ? 'btn-soft' : 'mod-solid rounded-full'} inline-flex min-h-[44px] items-center gap-1.5 px-4 text-[14px] font-semibold`}><Quote size={15} aria-hidden="true" /> {L('Cite this paper', 'استشهد بهذه الورقة')}</button>
                  : <CopyButton text={formatReference(paper, 'vancouver')} label={L('Copy the reference', 'انسخ المرجع')} />}
                {!read && paper.abstract && <button type="button" onClick={() => setRead(true)} className="btn-soft inline-flex min-h-[44px] items-center gap-1.5 px-3 text-[13px]"><BookOpen size={14} aria-hidden="true" /> {L('Read more', 'اقرأ المزيد')}</button>}
              </div>
            </div>
          )}
          {shown && (
            <div className="space-y-2">
              <ChangePreview changes={shown.changes} where={shown.where} L={L} />
              <div className="flex flex-wrap gap-2">
                <button type="button" onClick={go} className="mod-solid inline-flex min-h-[44px] items-center gap-1.5 rounded-full px-4 text-[14px] font-semibold"><FilePenLine size={15} aria-hidden="true" /> {L('Make this change', 'نفّذ هذا التعديل')}</button>
                <button type="button" onClick={() => setShown(null)} className="btn-ghost min-h-[44px] px-3 text-[13px]">{L('Cancel', 'إلغاء')}</button>
              </div>
            </div>
          )}
          {!shown && others && papers?.length > 1 && (
            <ul className="divide-y divide-line rounded-[14px] border border-line" role="radiogroup" aria-label={L('Other papers', 'أوراق أخرى')}>
              {papers.map((p, i) => (i === pick ? null : (
                <li key={p.id || p.doi || i}>
                  <button type="button" role="radio" aria-checked={false} onClick={() => { setPick(i); setRead(false); setOthers(false); }} className="block w-full space-y-1 p-3 text-start">
                    <Match p={p} L={L} />
                    <span className="block text-[13px] font-semibold leading-5" dir="ltr">{p.title}</span>
                    {p.passage && <span className="muted block text-[12px] leading-5" dir="ltr">“{p.passage.length > 170 ? `${p.passage.slice(0, 170)}…` : p.passage}”</span>}
                  </button>
                </li>
              )))}
            </ul>
          )}
          {words !== null && (
            <form onSubmit={search} className="flex gap-2">
              <input value={words} onChange={(e) => setWords(e.target.value)} className="input min-h-[44px] flex-1 text-[14px]" dir="auto" placeholder={L('Words to search with', 'كلمات البحث')} aria-label={L('Words to search with', 'كلمات البحث')} />
              <button type="submit" disabled={busy || !words.trim()} className="btn-soft inline-flex min-h-[44px] items-center px-4">{busy ? <Loader2 size={15} className="animate-spin" aria-hidden="true" /> : <Search size={15} aria-label={L('Search', 'ابحث')} />}</button>
            </form>
          )}
          {!shown && (
            <div className="flex flex-wrap gap-x-1 gap-y-1">
              {papers?.length > 1 && <button type="button" aria-expanded={others} onClick={() => setOthers((v) => !v)} className="btn-ghost min-h-[40px] px-2 text-[13px]">{others ? L('Hide the others', 'أخفِ الأخرى') : L(`${papers.length - 1} other ${papers.length === 2 ? 'paper' : 'papers'}`, `أوراق أخرى (${papers.length - 1})`)}</button>}
              {(papers || failed) && words === null && <button type="button" onClick={() => setWords('')} className="btn-ghost min-h-[40px] px-2 text-[13px]">{L('Search other words', 'ابحث بكلمات أخرى')}</button>}
              {onShow && <button type="button" onClick={() => onShow(sentence)} className="btn-ghost min-h-[40px] px-2 text-[13px]">{L('Show it in the text', 'اعرضها في النص')}</button>}
              {onLeave && <button type="button" onClick={onLeave} className="btn-ghost min-h-[40px] px-2 text-[13px]">{L('Needs no source', 'لا تحتاج مصدرًا')}</button>}
            </div>
          )}
        </>
      )}
      <ErrorNote error={error} />
    </li>
  );
}

/** items: [{ text, need, leave? }]. scope keeps what was found with the project; saved: its papers. */
export default function SourcesPage({ scope, items, saved = [], L, onCite = null, onShow = null, order = null }) {
  const [finds] = useStore(findsKey(scope), {});
  const [step, setStep] = useState(null);
  const [failed, setFailed] = useState({});
  const stopped = useRef(false);
  const running = useRef(false);
  const [paused, setPaused] = useState(false);
  const mine = useMemo(() => saved.filter((p) => p?.abstract), [saved]);
  const keys = items.map((x) => wordsKey(x.text)).join(',');
  const run = async () => {
    if (running.current) return;
    running.current = true; stopped.current = false; setPaused(false); setFailed({});
    const bad = await findForAll(scope, items.map((x) => x.text), { ask: ASK, saved: mine, stop: () => stopped.current, onStep: (x) => { setStep(x); setFailed(x.failed); } });
    running.current = false; setStep(null); setFailed(bad);
  };
  useEffect(() => { if (!paused) run(); }, [scope, keys]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => { stopped.current = true; }, []);
  const missed = items.filter((x) => !finds?.[wordsKey(x.text)]).length;
  return (
    <div className="space-y-3">
      <p className="text-[14px] leading-6">{L('Each sentence below states something your own study did not find, and cites nobody. I looked for a source for each one. Read the quoted words before you cite.', 'كل جملة أدناه تذكر شيئًا لم تجده دراستك، ولا تستشهد بأحد. بحثت لكل منها عن مصدر. اقرأ الكلمات المقتبسة قبل الاستشهاد.')}</p>
      <details className="rounded-[14px] border border-line bg-card px-3.5 py-2 text-[13px] leading-5">
        <summary className="min-h-[32px] cursor-pointer font-semibold leading-8">{L('How a sentence is chosen', 'كيف تُختار الجملة')}</summary>
        <ul className="list-disc space-y-0.5 ps-5">{NEEDS.map((x) => <li key={x.id}>{L(x.en, x.ar)}.</li>)}</ul>
        <p className="mt-1.5">{L('Left out: your aims, methods, results and advice, a sentence that already cites, one that goes on from the cited sentence before it, and one that says nobody has studied something.', 'يُستثنى: أهدافك ومنهجيتك ونتائجك وتوصياتك، والجملة التي فيها استشهاد، والتي تكمل جملة مستشهدًا فيها قبلها، والتي تقول إن أحدًا لم يدرس الأمر.')}</p>
        <p className="mb-1 mt-1.5">{L('To search, the sentence goes to the app\u2019s child health library, and its main words to PubMed. Nothing else of your paper is sent.', 'للبحث تُرسل الجملة إلى مكتبة صحة الطفل في التطبيق، وكلماتها الأساسية إلى PubMed. لا يُرسل شيء آخر من ورقتك.')}</p>
      </details>
      {step && step.done < step.total && (
        <div className="flex items-center gap-3 rounded-[14px] bg-surface-wash px-3.5 py-2 text-[14px]" role="status" data-source-progress>
          <Loader2 size={16} className="shrink-0 animate-spin text-brand-700" aria-hidden="true" />
          <span className="min-w-0 flex-1">{L(`Searched ${step.done} of ${step.total}`, `بُحث عن ${step.done} من ${step.total}`)}</span>
          <button type="button" onClick={() => { stopped.current = true; setPaused(true); }} className="btn-ghost min-h-[40px] px-2 text-[13px]">{L('Stop', 'أوقف')}</button>
        </div>
      )}
      {!step && missed > 0 && (
        <button type="button" onClick={run} className="btn-soft inline-flex min-h-[46px] w-full items-center justify-center gap-2 px-4 text-[14px]"><Search size={15} aria-hidden="true" /> {L(`Search for the ${missed} not searched yet`, `ابحث عن الـ${missed} المتبقية`)}</button>
      )}
      {order}
      <ol className="space-y-3">
        {items.map((x, i) => (
          <SourceCard key={wordsKey(x.text)} n={i + 1} sentence={x.text} need={x.need} papers={finds?.[wordsKey(x.text)]?.papers || null} waiting={Boolean(step)} failed={failed[wordsKey(x.text)]}
            L={L} onCite={onCite} onShow={onShow} onLeave={x.leave} onFound={(papers) => keepFind(scope, x.text, papers)} />
        ))}
      </ol>
      {!items.length && <p className="rounded-[16px] border border-line bg-card p-4 text-[14px] leading-6">{L('Every sentence that needs a source has one.', 'كل جملة تحتاج مصدرًا لها مصدر.')}</p>}
    </div>
  );
}
