import { useEffect, useMemo, useRef, useState } from 'react';
import { BookOpen, Bookmark, Loader2, PenLine, Plus, Quote, Search } from 'lucide-react';
import { BusyButton, CopyButton, ErrorNote } from './ui.jsx';
import { WhereItSays } from './FixKit.jsx';
import DoneLine from './DoneLine.jsx';
import { AddedRow, Handled, LeftRow } from './HandledRow.jsx';
import { inPlace } from '../lib/inplace.js';
import { setStore, getStore, useStore } from '../lib/store.js';
import { NEEDS, needById } from '../lib/claimneeds.js';
import { currentFinds, findForAll, findSources, findsKey, keepFind, matchLevel } from '../lib/sourcefinder.js';
import { around, paragraphsRead } from '../lib/nearby.js';
import { wordsKey } from '../lib/onecheck.js';
import { librarySourcesForClaim } from '../lib/agent.js';
import { searchRecent } from '../lib/sources.js';
import { formatReference } from '../lib/citations.js';

// The sentences of a paper that need a source, each with the paper that fits it best and the
// very words that paper uses. It searches by itself when the page opens (Dr Qusay, 25 Dec 2026:
// "search automatic and come with suggestion rather than make user do it").
const ASK = {
  library: async (sentence) => (await librarySourcesForClaim(sentence, [])).library,
  web: (query, until) => searchRecent(query, 0, 10, until),
};
const FROM = { saved: ['Saved in your project', 'محفوظة في مشروعك'], library: ['Child health library', 'مكتبة صحة الطفل'] };
const LEVEL = {
  close: ['Says much the same', 'يقول الشيء نفسه تقريبًا', 'bg-emerald-50 text-emerald-800'],
  near: ['On the same point', 'في النقطة نفسها', 'bg-sky-50 text-sky-800'],
};

function Match({ p, L }) {
  const lv = LEVEL[matchLevel(p.score)] || LEVEL.near;
  return (
    <span className="flex flex-wrap gap-1.5 text-[11px] font-semibold leading-5">
      <span className={`rounded-full px-2 ${lv[2]}`}>{L(lv[0], lv[1])}</span>
      <span className="rounded-full bg-slate-100 px-2 text-slate-700">{FROM[p.from] ? L(...FROM[p.from]) : (p.source || 'PubMed')}</span>
    </span>
  );
}
const about = (p) => [((p.authors || [])[0]?.family || (p.authors || [])[0]?.name || ''), p.year, p.journal].filter(Boolean).join(' \u00b7 ');

const idOf = (p, i = 0) => p.doi || p.id || p.title || String(i);

/** A paper found: how near it is, the words that say it, and what it is. */
function Paper({ p, L }) {
  return (
    <>
      <Match p={p} L={L} />
      {p.passage
        ? <blockquote dir="ltr" className="border-s-4 border-brand-600 ps-2.5 text-[14px] leading-6">“{p.passage}”</blockquote>
        : <p className="muted text-[13px] leading-5">{L('Its abstract has no sentence on this point. Read it before you cite it.', 'لا توجد في ملخصه جملة عن هذه النقطة. اقرأه قبل الاستشهاد به.')}</p>}
      <a href={p.url || (p.doi ? `https://doi.org/${p.doi}` : undefined)} target="_blank" rel="noreferrer" dir="ltr" className="block text-[13px] font-semibold leading-5 underline">{p.title}</a>
      <p className="muted text-[12px] leading-4" dir="ltr">{about(p)}</p>
    </>
  );
}

/**
 * One sentence: why it needs a source, the best paper found, and one tap to cite it. Other papers can be
 * ticked, so one sentence cites two or three at once.
 * onCite(papers, sentence) -> { at, said, undo }; onEdit(words) -> { undo }; done: what was done with it.
 */
export function SourceCard({ sentence, near = null, need, n, papers, waiting, failed, until, L, onCite, onEdit, onFound, onLeave, onLater = null, done = null, onDone, onBack }) {
  const [on, setOn] = useState(null); // the ids ticked; null: the best one alone
  const [others, setOthers] = useState(true); // there is a choice from the start
  const [read, setRead] = useState(false);
  const [error, setError] = useState('');
  const [words, setWords] = useState(null);
  const [draft, setDraft] = useState(null);
  const [busy, setBusy] = useState(false);
  const rule = needById(need);
  const paper = papers?.[0] || null;
  useEffect(() => { setOn(null); setRead(false); }, [papers]);
  const ticked = on || (paper ? [idOf(paper)] : []);
  const picked = (papers || []).filter((p, i) => ticked.includes(idOf(p, i)));
  const toggle = (id) => setOn(ticked.includes(id) ? ticked.filter((x) => x !== id) : [...ticked, id]);
  const act = (fn) => { setError(''); try { onDone(fn()); } catch (e) { setError(e.message || String(e)); } };
  const search = async (e) => {
    e.preventDefault(); setBusy(true); setError('');
    try { onFound(await findSources(sentence, { ask: ASK, query: words.trim(), until, near: near?.setting })); setWords(null); } catch (x) { setError(x.message || String(x)); }
    setBusy(false);
  };
  const tick = (p, i) => (
    <label className="flex min-h-[44px] cursor-pointer items-center gap-2.5 text-[14px] font-semibold">
      <input type="checkbox" checked={ticked.includes(idOf(p, i))} onChange={() => toggle(idOf(p, i))} className="h-5 w-5 shrink-0" /> {L('Cite this one', 'استشهد بهذه')}
    </label>
  );
  return (
    <li className="space-y-2.5 rounded-[18px] border border-line bg-card p-4 shadow-card" data-source-card={need}>
      <div>
        <p className="text-[12px] font-semibold leading-5 text-amber-800">{n}. {rule ? L(rule.en, rule.ar) : ''}</p>
        {draft === null && (
          <p className="text-[15px] leading-6" dir="auto" data-in-paragraph={near?.words ? true : undefined}>
            {near?.words?.before && <span className="muted text-[14px]">{near.words.before} </span>}
            <span className={near?.words && (near.words.before || near.words.after) ? 'rounded bg-brand-100 px-0.5 font-semibold text-slate-900' : ''}>{sentence}</span>
            {near?.words?.after && <span className="muted text-[14px]"> {near.words.after}</span>}
          </p>
        )}
      </div>
      {done ? <DoneLine text={done.said} undo={done.undo} onBack={onBack} L={L} /> : draft !== null ? (
        <div className="space-y-2">
          <textarea dir="auto" autoFocus className="input min-h-[110px] text-[15px] leading-6" rows={Math.min(10, Math.max(4, Math.ceil(draft.length / 38)))} value={draft} onChange={(e) => setDraft(e.target.value)} aria-label={L('The sentence', 'الجملة')} />
          <div className="flex flex-wrap gap-2">
            <BusyButton disabled={!draft.trim() || draft.trim() === sentence.trim()} icon={Plus} busyLabel={L('Adding…', 'أضيف…')} onClick={() => act(() => ({ ...onEdit(draft.trim()), said: L('Changed in your document, as a tracked change.', 'عُدّلت في مستندك كتعديل متتبَّع.') }))} className="mod-solid inline-flex min-h-[44px] items-center gap-1.5 rounded-full px-5 text-[14px] font-semibold disabled:opacity-50">{L('Add', 'أضف')}</BusyButton>
            <button type="button" onClick={() => setDraft(null)} className="btn-soft min-h-[44px] px-4 text-[14px]">{L('Cancel', 'إلغاء')}</button>
          </div>
        </div>
      ) : (
        <>
          {!papers && !failed && <p className="muted flex items-center gap-2 text-[13px]" role="status"><Loader2 size={14} className={waiting ? 'animate-spin' : 'hidden'} aria-hidden="true" /> {waiting ? L('Searching for a source…', 'أبحث عن مصدر…') : L('Not searched yet.', 'لم يُبحث عنه بعد.')}</p>}
          {!papers && failed && <p className="text-[13px] text-amber-800">{failed}</p>}
          {papers && !papers.length && <p className="rounded-[12px] bg-amber-50 p-3 text-[13px] leading-5 text-amber-900" data-no-source>{L('It still needs a source. No paper I found says this, so I suggest none.', 'ما زالت تحتاج مصدرًا. لم أجد ورقة تقول هذا، فلا أقترح شيئًا.')}</p>}
          {paper && (
            <div className="space-y-2 rounded-[14px] bg-surface-wash p-3" data-best-source={paper.from}>
              <Paper p={paper} L={L} />
              {read && <WhereItSays paper={paper} claim={sentence} L={L} />}
              {others && papers.length > 1 && onCite && tick(paper, 0)}
              {!read && paper.abstract && <button type="button" onClick={() => setRead(true)} className="btn-ghost inline-flex min-h-[40px] items-center gap-1.5 px-1 text-[13px]"><BookOpen size={14} aria-hidden="true" /> {L('Read more', 'اقرأ المزيد')}</button>}
            </div>
          )}
          {others && papers?.length > 1 && papers.slice(1).map((p, i) => (
            <div key={idOf(p, i + 1)} className="space-y-2 rounded-[14px] border border-line p-3" data-other-source>
              <Paper p={p} L={L} />
              {onCite && tick(p, i + 1)}
            </div>
          ))}
          {paper && (onCite
            ? (
              <BusyButton disabled={!picked.length} icon={Quote} size={15} busyLabel={L('Citing…', 'أستشهد…')} onClick={() => act(() => onCite(picked, sentence))} data-cite className="mod-solid flex min-h-[48px] w-full items-center justify-center gap-1.5 rounded-full px-4 text-[14px] font-semibold disabled:opacity-50">
                {picked.length > 1 ? L(`Cite these ${picked.length} papers`, `استشهد بهذه الأوراق (${picked.length})`) : L('Cite this paper', 'استشهد بهذه الورقة')}
              </BusyButton>
            ) : <CopyButton text={formatReference(paper, 'vancouver')} label={L('Copy the reference', 'انسخ المرجع')} />)}
          {words !== null && (
            <form onSubmit={search} className="flex gap-2">
              <input value={words} onChange={(e) => setWords(e.target.value)} className="input min-h-[44px] flex-1 text-[14px]" dir="auto" placeholder={L('Words to search with', 'كلمات البحث')} aria-label={L('Words to search with', 'كلمات البحث')} />
              <button type="submit" disabled={busy || !words.trim()} className="btn-soft inline-flex min-h-[44px] items-center px-4">{busy ? <Loader2 size={15} className="animate-spin" aria-hidden="true" /> : <Search size={15} aria-label={L('Search', 'ابحث')} />}</button>
            </form>
          )}
          <div className="flex flex-wrap gap-x-1 gap-y-1">
            {papers?.length > 1 && <button type="button" aria-expanded={others} onClick={() => setOthers((v) => !v)} className="btn-soft min-h-[40px] px-3 text-[13px]">{others ? L('Hide the others', 'أخفِ الأخرى') : L(`${papers.length - 1} other ${papers.length === 2 ? 'paper' : 'papers'}`, `استشهد بأكثر من ورقة (${papers.length - 1} أخرى)`)}</button>}
            {(papers || failed) && words === null && <button type="button" onClick={() => setWords('')} className={`${papers?.length ? 'btn-ghost' : 'btn-soft'} min-h-[40px] px-3 text-[13px]`}>{L('Search other words', 'ابحث بكلمات أخرى')}</button>}
            {onEdit && <button type="button" onClick={() => setDraft(sentence)} className={`${papers?.length ? 'btn-ghost' : 'btn-soft'} inline-flex min-h-[40px] items-center gap-1.5 px-3 text-[13px]`}><PenLine size={14} aria-hidden="true" /> {L('Edit the sentence', 'عدّل الجملة')}</button>}
            {onLater && (papers || failed) && <button type="button" onClick={onLater} className={`${papers?.length ? 'btn-ghost' : 'btn-soft'} inline-flex min-h-[40px] items-center gap-1.5 px-3 text-[13px]`}><Bookmark size={14} aria-hidden="true" /> {L('Needs a source, not found yet', 'تحتاج مصدرًا، لم يوجد بعد')}</button>}
            {onLeave && <button type="button" onClick={onLeave} className="btn-ghost min-h-[40px] px-3 text-[13px]">{L('Needs no source', 'لا تحتاج مصدرًا')}</button>}
          </div>
        </>
      )}
      <ErrorNote error={error} />
    </li>
  );
}

const THIS_YEAR = new Date().getFullYear();
/** items: [{ text, need, leave? }]. scope keeps what was found with the project; saved: its papers; year: the year of the paper. */
export default function SourcesPage({ scope, items, text = '', title = '', saved = [], year = THIS_YEAR, L, onCite = null, onEdit = null, order = null, record = null, left = [], on = null }) {
  const [raw] = useStore(findsKey(scope), {});
  const untilKey = `sourceUntil:${scope}`;
  const laterKey = `sourceLater:${scope}`;
  const [chosen] = useStore(untilKey, 0);
  const [later] = useStore(laterKey, {});
  const until = Number(chosen) || year;
  const finds = useMemo(() => currentFinds(raw, until), [raw, until]);
  const [step, setStep] = useState(null);
  const [failed, setFailed] = useState({});
  const [done, setDone] = useState({}); // what was done on this page: { key: { text, need, said, undo } }
  const seq = useRef([]);
  const since = useState(() => Date.now())[0];
  const [last, setLast] = useState('');
  const stopped = useRef(false);
  const running = useRef(false);
  const [paused, setPaused] = useState(false);
  const mine = useMemo(() => saved.filter((p) => p?.abstract), [saved]);
  // Each sentence with its paragraph: shown beside it, and used to keep the search on the subject.
  const nearBy = useMemo(() => {
    const paras = text ? paragraphsRead(text) : [];
    return new Map(items.map((x) => { const words = around(paras, x.text); return [wordsKey(x.text), { words, setting: text ? { near: words?.all || '', title, text } : null }]; }));
  }, [text, title, items.map((x) => wordsKey(x.text)).join(',')]); // eslint-disable-line react-hooks/exhaustive-deps
  const byKey = new Map(items.map((x) => [wordsKey(x.text), x]));
  const keys = [...byKey.keys()].join(',');
  const run = async () => {
    if (running.current) return;
    running.current = true; stopped.current = false; setPaused(false); setFailed({});
    const bad = await findForAll(scope, items.map((x) => x.text), { ask: ASK, saved: mine, until, nearOf: (s) => nearBy.get(wordsKey(s))?.setting || null, stop: () => stopped.current, onStep: (x) => { setStep(x); setFailed(x.failed); } });
    running.current = false; setStep(null); setFailed(bad);
  };
  useEffect(() => { if (!paused) run(); }, [scope, keys, until]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => { stopped.current = true; }, []);
  const missed = items.filter((x) => !finds[wordsKey(x.text)]).length;
  const setLater = (key, on) => { const next = { ...(getStore(laterKey, {}) || {}) }; if (on) next[key] = Date.now(); else delete next[key]; setStore(laterKey, next); };
  const waitingKeys = [...byKey.keys()].filter((k) => !later?.[k] || done[k]);
  const older = left.filter((f) => !Object.values(done).some((x) => x.left && x.f?.id === f.id));
  const put = [...byKey.keys()].filter((k) => later?.[k] && !done[k]);
  // A sentence just cited leaves the check, but stays where it was on the page, with its Undo.
  const shown = inPlace(seq.current, waitingKeys, Object.keys(done));
  useEffect(() => { seq.current = shown; });
  // What was dealt with folds to a row with its badge where it stood; on the next visit it is under the others.
  const mineRows = record ? record.rows.filter((r) => r.check === 'sources') : [];
  const rowFor = (k) => (done[k]?.said ? mineRows.find((r) => r.at >= since && r.id === done[k].f?.id) : null);
  const placed = new Set(shown.map((k) => rowFor(k)?.k).filter(Boolean));
  const undone = (k) => setDone((d) => ({ ...d, [k]: { ...d[k], said: '', left: false } }));
  const card = (k, i) => {
    const x = byKey.get(k) || done[k];
    const row = rowFor(k);
    if (row) return <AddedRow key={row.k} row={row} record={record} L={L} fresh sight={last === k} onUndone={() => undone(k)} />;
    if (done[k]?.left && done[k].f && on) return <LeftRow key={`left:${k}`} f={done[k].f} on={{ ...on, leave: (f, x2) => { undone(k); on.leave(f, x2); } }} L={L} fresh sight={last === k} onDone={() => undone(k)} />;
    return (
      <SourceCard key={k} n={i + 1} sentence={x.text} near={nearBy.get(k) || null} need={x.need} papers={finds[k]?.papers || null} waiting={Boolean(step)} failed={failed[k]} until={until}
        L={L} onCite={onCite && ((picked, sentence) => onCite(picked, sentence, x.f))} onEdit={onEdit && ((words) => onEdit(x.text, words, x.f))} onLeave={x.leave && (() => { setLast(k); if (on) setDone((d) => ({ ...d, [k]: { ...x, left: true, said: '' } })); x.leave(); })} onLater={later?.[k] ? null : () => setLater(k, true)} onFound={(papers) => keepFind(scope, x.text, papers, until)}
        done={done[k]?.said ? done[k] : null} onDone={(r) => { setLast(k); setDone((d) => ({ ...d, [k]: { ...x, said: r.said, undo: r.undo || null } })); }}
        onBack={() => setDone((d) => ({ ...d, [k]: { ...d[k], said: '' } }))} />
    );
  };
  return (
    <div className="space-y-3">
      <p className="text-[14px] leading-6">{L('Each sentence below states something your own study did not find, and cites nobody. I looked for a source for each one. Read the quoted words before you cite.', 'كل جملة أدناه تذكر شيئًا لم تجده دراستك، ولا تستشهد بأحد. بحثت لكل منها عن مصدر. اقرأ الكلمات المقتبسة قبل الاستشهاد.')}</p>
      <label className="flex flex-wrap items-center gap-x-2 gap-y-1 rounded-[14px] border border-line bg-card px-3.5 py-2 text-[14px] leading-6" data-source-until={until}>
        <span className="min-w-0 flex-1">{L('Only papers published up to', 'أوراق منشورة حتى')}</span>
        <select value={until} onChange={(e) => setStore(untilKey, Number(e.target.value))} className="input min-h-[44px] w-28 text-[15px]">
          {Array.from({ length: Math.max(1, THIS_YEAR - Math.min(year, until, THIS_YEAR - 14) + 1) }, (_, i) => THIS_YEAR - i).map((y) => <option key={y} value={y}>{y}</option>)}
        </select>
        <span className="muted w-full text-[13px] leading-5">{until === year && year !== THIS_YEAR ? L('This is the year of your paper, so nothing newer is suggested.', 'هذه سنة ورقتك، فلا يُقترح ما هو أحدث.') : L('Nothing newer is suggested.', 'لا يُقترح ما هو أحدث.')}</span>
      </label>
      <details className="rounded-[14px] border border-line bg-card px-3.5 py-2 text-[13px] leading-5">
        <summary className="min-h-[32px] cursor-pointer font-semibold leading-8">{L('How a sentence is chosen', 'كيف تُختار الجملة')}</summary>
        <ul className="list-disc space-y-0.5 ps-5">{NEEDS.map((x) => <li key={x.id}>{L(x.en, x.ar)}.</li>)}</ul>
        <p className="mt-1.5">{L('Left out: your aims, methods, results and advice, a sentence that already cites, and one that says nobody has studied something. One citation also covers the sentences and the paragraph beside it when they are on the same point.', 'يُستثنى: أهدافك ومنهجيتك ونتائجك وتوصياتك، والجملة التي فيها استشهاد، والتي تقول إن أحدًا لم يدرس الأمر. ويغطي الاستشهاد الواحد الجمل والفقرة المجاورة حين تكون في النقطة نفسها.')}</p>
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
      <ol className="space-y-3">{shown.map(card)}</ol>
      {put.length > 0 && (
        <details open={!shown.length} className="rounded-[16px] border border-line bg-card px-3.5 py-2" data-source-later={put.length}>
          <summary className="min-h-[36px] cursor-pointer text-[15px] font-semibold leading-9">{L(`Still need a source (${put.length})`, `ما زالت تحتاج مصدرًا (${put.length})`)}</summary>
          <p className="muted pb-2 text-[13px] leading-5">{L('No source was found yet. They stay in the count until you cite one, or change the sentence.', 'لم يوجد لها مصدر بعد. تبقى في العدد حتى تستشهد بمصدر أو تعدّل الجملة.')}</p>
          <CopyButton text={put.map((k, i) => `${i + 1}. ${byKey.get(k).text}`).join('\n')} label={L('Copy these sentences', 'انسخ هذه الجمل')} />
          <ol className="space-y-3 pb-2 pt-2">{put.map(card)}</ol>
        </details>
      )}
      {record && <Handled rows={mineRows.filter((r) => !placed.has(r.k))} left={older} record={record} on={on} L={L} />}
      {!items.length && !shown.length && <p className="rounded-[16px] border border-line bg-card p-4 text-[14px] leading-6">{L('Every sentence that needs a source has one.', 'كل جملة تحتاج مصدرًا لها مصدر.')}</p>}
    </div>
  );
}
