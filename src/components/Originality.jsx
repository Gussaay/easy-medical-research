import { useContext, useEffect, useMemo, useState } from 'react';
import { ChangePreview, PreviewContext } from './FixKit.jsx';
import { Check, FileDown, FilePenLine, Loader2, Quote, RefreshCw, Sparkles } from 'lucide-react';
import { ErrorNote } from './ui.jsx';
import { hasKey } from '../lib/ai.js';
import { BeforeAfter, lostTokens, safeParaphrase } from './SafeParaphrase.jsx';
import { locatePassage } from '../lib/originality.js';
import { citeMarker, citeStyle, withCitation } from '../lib/cite.js';
import { useStore } from '../lib/store.js';
import { DEFAULT_FILTERS, checkOriginality, compareOriginality, heldSources, originalityBody, originalityKey, useOriginalityFailure, useOriginalityStep } from '../lib/originalityrunner.js';
import { markdownToDocx } from '../lib/docx.js';
import { originalityVerdict, thinCoverage } from '../lib/originalityverdict.js';
import { coverageWords, plural, readOf } from '../lib/coverage.js';
import { BANDS } from '../lib/similarityReport.js';
import { saveToDevice } from '../lib/saveFile.js';
import { LimitError, spend } from '../lib/limits.js';
import UsageMeter from './UsageMeter.jsx';

// The check itself lives in originalityrunner.js, so it can run in the background.
export { originalityBody };

const STATE_WORDS = {
  full: ['full text read', 'نص كامل مقروء'],
  abstract: ['abstract read', 'ملخص مقروء'],
  book: ['book, report or guideline (no text online)', 'كتاب أو تقرير أو دليل (بلا نص متاح)'],
  website: ['web page', 'صفحة ويب'],
  'no-abstract': ['found, no abstract published', 'موجود، بلا ملخص منشور'],
  'not-found': ['not found', 'غير موجود'],
  'not-read': ['not read (past the first 150, or the sources took too long)', 'لم يُقرأ (بعد أول 150، أو تأخرت المصادر)'],
};

/**
 * The figure always goes with what it covers: "Similarity 0.8% in checked
 * sources (35 of 70 references)", never an originality verdict (owner's test,
 * 2026-12-16: "No matches" when 60 of 70 references were never read).
 */
export function similarityLine(result, L) {
  const c = result.coverage || {};
  const checked = readOf(c);
  const refs = c.refs || 0;
  const v = originalityVerdict(result);
  // The band leads; the exact figure is available in the report itself (18 Dec 2026).
  if (!v.judged) {
    return L(`Read ${checked} of ${refs} ${plural(refs, 'reference', 'references')}, too few to judge similarity`,
      `قُرئ ${checked} من ${refs} مرجعًا، وهذا أقل من أن يُحكم بالتشابه`);
  }
  return L(`Similarity ${v.band.toLowerCase()} in checked sources (${checked} of ${refs} ${plural(refs, 'reference', 'references')}, plus ${c.similar || 0} similar ${plural(c.similar || 0, 'paper', 'papers')})`,
    `التشابه ${v.bandAr} في المصادر المفحوصة (${checked} من ${refs} مرجعًا، و${c.similar || 0} أوراق مشابهة)`);
}

/** True when under half the references were read, so the figure says little. */
// No reference read at all, also when the list could not be split, is thin too: a green "no match"
// then says nothing (review 1.0.55). The rule lives in originalityverdict.js.
export { thinCoverage };

/** Why the figure covers little, in words for the warning. */
export function thinWords(c = {}, L) {
  if (!(c.refs || 0)) return L('Your reference list could not be read, so none of your references was compared. A low figure here does not show that the paper is original.', 'تعذّرت قراءة قائمة مراجعك، فلم يُقارن أي مرجع. الرقم المنخفض هنا لا يثبت أصالة الورقة.');
  if (c.ranOut) return L('The sources took too long to answer, so the check stopped before reading most of your references. A low figure here does not show that the paper is original. Check again later.', 'تأخرت المصادر في الرد، فتوقف الفحص قبل قراءة أغلب مراجعك. الرقم المنخفض هنا لا يثبت أصالة الورقة. افحص مجددًا لاحقًا.');
  return L('Most of your references could not be read, so this figure covers only part of your sources. A low figure here does not show that the paper is original.', 'تعذّرت قراءة أغلب مراجعك، فهذا الرقم يغطي جزءًا فقط من مصادرك. الرقم المنخفض هنا لا يثبت أصالة الورقة.');
}
/** The report, by source, as a Word-ready text. */
function reportMarkdown(result, L) {
  const f = result.filters || DEFAULT_FILTERS;
  const c = result.coverage;
  return [
    `# ${L('Originality report', 'تقرير الأصالة')}`,
    '',
    `${L(originalityVerdict(result).en, originalityVerdict(result).ar)}.`,
    `${similarityLine(result, L)}.`,
    L(`Your references ${result.byFrom?.ref || 0}%, similar papers ${result.byFrom?.similar || 0}%.`, `مراجعك ${result.byFrom?.ref || 0}%، أوراق مشابهة ${result.byFrom?.similar || 0}%.`),
    ...(result.before ? [L(`First check ${result.before.index}%, now ${result.index}%.`, `أول فحص ${result.before.index}%، الآن ${result.index}%.`)] : []),
    ...(thinCoverage(c) ? [thinWords(c, L)] : []),
    ...(c.status || []).filter((x) => x.state !== 'full' && x.state !== 'abstract').map((x) => L(`- Reference ${x.number}: ${STATE_WORDS[x.state]?.[0] || x.state}`, `- المرجع ${x.number}: ${STATE_WORDS[x.state]?.[1] || x.state}`)),
    L(`Left out: ${[f.references ? '' : 'the reference list', f.quotes ? 'quotations in quote marks' : '', f.methods ? 'standard methods and ethics wording' : ''].filter(Boolean).join(', ') || 'nothing'}.`,
      `مستبعد: ${[f.references ? '' : 'قائمة المراجع', f.quotes ? 'الاقتباسات بين علامات التنصيص' : '', f.methods ? 'الصيغ القياسية للمنهجية والأخلاقيات' : ''].filter(Boolean).join('، ') || 'لا شيء'}.`),
    '',
    `## ${L('Primary sources', 'المصادر الأساسية')}`,
    ...result.matches.flatMap((m, i) => [
      `${i + 1}. ${m.percent}% ${sourceLine(m)}${m.url ? ` (${m.url})` : ''}`,
      ...m.passages.map((p) => `- "${p}"`),
    ]),
    '',
    L('This is a similarity screen against open sources, not a plagiarism verdict. Matched text may be correctly quoted and cited.', 'هذا فحص تشابه مقابل مصادر مفتوحة، وليس حكمًا بالسرقة العلمية. قد يكون النص المتطابق مقتبسًا وموثقًا بشكل صحيح.'),
  ].join('\n');
}

const RANK_COLORS = ['#DC2626', '#7C3AED', '#0E7490', '#C2410C', '#15803D', '#BE185D', '#1D4ED8', '#A16207'];

/** A source as the report lists it: authors, "title", journal, year. */
export function sourceLine(m) {
  const p = m.paper || {};
  const authors = (p.authors || []).slice(0, 4).map((a) => (typeof a === 'string' ? a : a?.name || '')).filter(Boolean);
  const bits = [authors.length ? `${authors.join(', ')}${(p.authors || []).length > 4 ? ' et al.' : ''}.` : '', `"${m.title}"`, p.journal || '', p.year || ''].filter(Boolean);
  return bits.join(' ').replace(/" (\d{4})$/, '", $1');
}

/**
 * The top of the report. From 18 Dec 2026 it leads with the band (low, moderate,
 * high) and the per-source list under it; the exact figure is one tap away, never
 * the headline. The band itself is only given when half the references or more
 * were read (Dr Qusay, 16 Dec), always with that coverage beside it.
 */
export function ReportHead({ result, L }) {
  const c = result.coverage || {};
  const read = readOf(c);
  const words = coverageWords(c);
  const by = result.byFrom || {};
  const thin = thinCoverage(c);
  const verdict = originalityVerdict(result);
  const color = thin ? '#64748B' : verdict.color;
  return (
    <section className="overflow-hidden rounded-[16px] border border-line bg-white" aria-label={L('Similarity report', 'تقرير التشابه')}>
      {thin && (
        <div className="st-ans m-3 mb-0" role="status">
          <p className="text-[15px] font-bold leading-6">{L(verdict.en, verdict.ar)}.</p>
          <p className="text-[13px] leading-5">{L('The figure in the report covers only what was read. ', 'الرقم في التقرير يغطي ما قُرئ فقط. ')}{thinWords(c, L)}</p>
        </div>
      )}
      <div className="px-3 pt-3">
        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="text-[30px] font-bold leading-9" style={{ color }}>
              {thin ? L('Not judged', 'لا يُحكم بعد') : L(verdict.en, verdict.ar)}
            </p>
            <p className="mt-0.5 text-[12px] leading-4 text-slate-700">{L(verdict.detailEn, verdict.detailAr)}</p>
          </div>
          {/* Three steps, low to high: where the paper sits, at a glance. */}
          {!thin && verdict.step != null && (
            <div className="flex shrink-0 items-end gap-1" aria-hidden="true">
              {BANDS.map((b, i) => (
                <span key={b.band} className="w-2.5 rounded-full" style={{ height: `${12 + i * 8}px`, background: i <= verdict.step ? b.color : '#E2E8F0' }} />
              ))}
            </div>
          )}
        </div>
        <p className="mt-1.5 text-[10px] font-semibold uppercase leading-3 tracking-wide text-slate-700">
          {thin ? L('Overlap in what was read', 'التشابه فيما قُرئ') : L('Similarity in checked sources', 'التشابه في المصادر المفحوصة')}
        </p>
      </div>

      {/* The number, on demand: what it is, and what makes it up. */}
      <details className="mt-2 border-t border-line">
        <summary className="cursor-pointer list-none px-3 py-2 text-[12px] font-semibold text-brand-800">
          {L('Show the exact figure', 'اعرض النسبة الدقيقة')}
        </summary>
        <div className="space-y-1 px-3 pb-2 text-[12px] leading-5 text-slate-700">
          <p className="text-[15px] font-semibold text-ink">{L(verdict.exactEn, verdict.exactAr)}</p>
          <p>{L(`Your references ${by.ref ?? 0}%, similar papers ${by.similar ?? 0}%.`,
            `مراجعك ${by.ref ?? 0}%، الأوراق المشابهة ${by.similar ?? 0}%.`)}</p>
          {/* One definition of read, the same words as the card and the breakdown (coverage.js). */}
          <p data-testid="coverage-line">{L(words.en, words.ar)}</p>
          <p>
            {L(`Plus ${c.similar || 0} similar ${plural(c.similar || 0, 'paper', 'papers')} on your topic, ${c.similarFull || 0} of them with a full text.`,
              `و${c.similar || 0} أوراق مشابهة في موضوعك، ${c.similarFull || 0} منها بنص كامل.`)}
          </p>
          <p className="muted">
            {L('A reference counts as read when its abstract or full text was compared with your paper. A web page, a book, and a paper with no abstract online are named as not read, with the reason.',
              'يُعدّ المرجع مقروءًا حين يُقارَن ملخصه أو نصه الكامل ببحثك. أما صفحة الويب والكتاب والورقة التي لا ملخص لها فتُذكر على أنها لم تُقرأ، مع السبب.')}
          </p>
          {result.before && (
            <p className="flex flex-wrap items-center gap-1.5">
              <span className="rounded-full border border-line bg-white px-2 py-0.5 font-semibold">{L('First check', 'أول فحص')} {result.before.index}%</span>
              <span aria-hidden="true">→</span>
              <span className="rounded-full border border-brand-300 bg-white px-2 py-0.5 font-semibold text-brand-900">{L('Now', 'الآن')} {result.index}%</span>
              {result.before.read !== read && <span className="muted">{L(`(${result.before.read} then, ${read} now ${plural(read, 'reference', 'references')} read)`, `(${result.before.read} مقروءة وقتها، ${read} الآن)`)}</span>}
            </p>
          )}
        </div>
      </details>
    </section>
  );
}

/** The sources that matched, largest first, each opening to its passages. */
export function PrimarySources({ result, body, text, L, onApply, onCite }) {
  return (
    <section className="overflow-hidden rounded-[16px] border border-line bg-white">
      <p className="border-b border-line px-3 py-2 text-[11px] font-bold uppercase tracking-wide text-rose-700">{L('Primary sources', 'المصادر الأساسية')}</p>
      <ol data-numerals="latin">
        {result.matches.map((m, i) => (
          <li key={i} className="border-b border-line last:border-b-0">
            <details>
              <summary className="flex cursor-pointer list-none items-start gap-2.5 px-3 py-2.5">
                <span className="mt-0.5 inline-flex h-6 w-6 flex-none items-center justify-center rounded text-[12px] font-bold text-white" style={{ background: RANK_COLORS[i % RANK_COLORS.length] }}>{i + 1}</span>
                <span className="min-w-0 flex-1 text-[13px] leading-5">
                  <span className="block font-semibold" style={{ color: RANK_COLORS[i % RANK_COLORS.length] }} dir="ltr">{sourceLine(m)}</span>
                  <span className="muted block text-[12px]">{m.from === 'ref' ? L(`Your reference ${m.number}`, `مرجعك ${m.number}`) : L('Similar paper, not in your list', 'ورقة مشابهة ليست في قائمتك')} · {m.kind === 'full' ? L('full text', 'نص كامل') : L('abstract only', 'ملخص فقط')} · {L(`${m.passages.length} passage${m.passages.length === 1 ? '' : 's'}, tap to see`, `${m.passages.length} مقاطع، اضغط للعرض`)}</span>
                </span>
                <span className="flex-none text-[22px] font-semibold leading-none tabular-nums">{m.percent}<span className="text-[13px]">%</span></span>
              </summary>
              <div className="space-y-2 px-3 pb-3">
                {m.url && <a href={m.url} target="_blank" rel="noreferrer" className="text-[12px] font-semibold text-brand-800 hover:underline">{L('Open the source', 'افتح المصدر')}</a>}
                {m.passages.map((p) => <Passage key={p} passage={p} body={body} source={m} text={text} L={L} onApply={onApply} onCite={onCite} />)}
              </div>
            </details>
          </li>
        ))}
      </ol>
    </section>
  );
}

/**
 * Checks the paper, on its own, first against the papers in its reference
 * list, then against similar papers found by topic, and offers a rewrite
 * with a citation for each passage that matches.
 */
export default function Originality({ project, analysis, text, L, onApply, onCite }) {
  const [saved] = useStore(originalityKey(project.id), null);
  const [filters, setFilters] = useState(() => saved?.filters || DEFAULT_FILTERS);
  const body = useMemo(() => originalityBody(text, { keepReferences: filters.references }), [text, filters.references]);
  const [stale, setStale] = useState(false);
  const fresh = saved && saved.at === project.manuscript?.at ? saved : null;
  const result = fresh ? { ...fresh, stale } : null;
  const live = useOriginalityStep(project.id);
  const step = live ? L(live.en, live.ar) : '';
  const stopped = useOriginalityFailure(project.id);
  const [error, setError] = useState('');

  const run = async (auto = false) => {
    // Each check counts against the free allowance; one that the limit stops is not run.
    if (!spend('originality')) { if (auto !== true) setError(new LimitError('originality', L('', 'ar') === 'ar').message); return; }
    setError(''); setStale(false);
    try { await checkOriginality(project.id, { text, filters }); } catch (e) { setError(e.message || String(e)); }
  };

  // A change of filter: compare again with the sources already read, or read them again.
  const setFilter = (name) => {
    const f = { ...filters, [name]: !filters[name] };
    setFilters(f);
    const held = heldSources(project.id);
    if (held) { compareOriginality(project.id, text, held.sources, held.coverage, f); setStale(false); } else if (result) setStale(true);
  };
  const [savedMsg, setSaved] = useState('');
  const saveReport = async () => {
    try { setSaved(await saveToDevice(markdownToDocx(reportMarkdown(result, L), L('Originality report', 'تقرير الأصالة')), `${(project.name || 'paper').slice(0, 60)} originality report.docx`)); } catch (e) { setSaved(e?.message || String(e)); }
  };

  useEffect(() => { if (!result && !live && body.split(/\s+/).length > 50) run(true); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  if (step) return <p className="flex items-center gap-2 text-[14px]"><Loader2 size={16} className="animate-spin" aria-hidden="true" /> {step}</p>;
  if (!result) return (<><UsageMeter id="originality" className="mb-2" />{stopped && !error && <p className="mb-2 rounded-xl bg-amber-50 p-2.5 text-[13px] leading-5 text-amber-900" role="status">{L(stopped.en, stopped.ar)}</p>}<ErrorNote error={error} /><button type="button" onClick={() => run()} className="mod-solid inline-flex min-h-[44px] items-center gap-2 rounded-full px-4 text-[14px] font-semibold"><RefreshCw size={16} aria-hidden="true" /> {stopped ? L('Try again', 'حاول مجددًا') : L('Check originality', 'افحص الأصالة')}</button></>);
  const c = result.coverage;
  return (
    <div className="space-y-3">
      <ReportHead result={result} L={L} />
      {result.matches.length === 0
        ? <p className={`text-[14px] font-semibold ${thinCoverage(c) ? 'text-slate-700' : 'text-emerald-700'}`}>{L('No passage of 8 or more words matched the sources that could be read.', 'لم يطابق أي مقطع من 8 كلمات أو أكثر المصادر التي أمكن قراءتها.')}</p>
        : (
          <PrimarySources result={result} body={body} text={text} L={L} onApply={onApply} onCite={onCite} />
        )}
      {(c.status || []).length > 0 && (() => {
        const unread = c.status.filter((x) => x.state !== 'full' && x.state !== 'abstract');
        // The coverage sentence lives in the exact figure above, once. This summary describes only
        // the list under it, so the same line is not printed twice in one panel (tester, 1.0.175).
        const n = unread.length;
        return (
          <details className="rounded-xl border border-line p-2.5 text-[13px] leading-5">
            <summary className="cursor-pointer font-semibold" data-testid="coverage-breakdown">{L(`Each reference not read: ${n} ${plural(n, 'reference', 'references')}`, `كل مرجع لم يُقرأ: ${n} مرجعًا`)}</summary>
            {unread.length > 0 && (
              <ul className="mt-2 space-y-0.5">
                {unread.map((x) => <li key={x.number}>{L(`Reference ${x.number}: ${STATE_WORDS[x.state]?.[0] || x.state}`, `المرجع ${x.number}: ${STATE_WORDS[x.state]?.[1] || x.state}`)}</li>)}
              </ul>
            )}
          </details>
        );
      })()}
      <div className="flex flex-wrap gap-1.5" role="group" aria-label={L('What to leave out', 'ما يُستبعد')}>
        {[
          ['references', L('Leave out the reference list', 'استبعد قائمة المراجع'), true],
          ['quotes', L('Leave out quotations', 'استبعد الاقتباسات'), false],
          ['methods', L('Leave out standard methods wording', 'استبعد الصيغ القياسية للمنهجية'), false],
        ].map(([name, label, inverted]) => {
          const on = inverted ? !filters[name] : filters[name];
          return (
            <button key={name} type="button" aria-pressed={on} onClick={() => setFilter(name)}
              className={`inline-flex min-h-[36px] items-center gap-1.5 rounded-full border px-3 text-[13px] ${on ? 'border-brand-700 bg-brand-700 text-white' : 'border-line'}`}>
              {on && <Check size={13} aria-hidden="true" />} {label}
            </button>
          );
        })}
      </div>
      {result.stale && <p className="text-[12px] font-semibold leading-4 text-amber-700">{L('Check again to apply this change.', 'افحص مجددًا لتطبيق هذا التغيير.')}</p>}
      {(result.filters || filters).methods && result.exemptWords > 0 && <p className="muted text-[12px] leading-4">{L(`${result.exemptWords} words of standard methods and ethics wording (for example "informed consent was obtained from") were not counted.`, `لم تُحسب ${result.exemptWords} كلمة من الصيغ القياسية للمنهجية والأخلاقيات (مثل "تم الحصول على موافقة مستنيرة من").`)}</p>}
      <p className="muted text-[12px] leading-4">{L('Front matter and the appendix are always left out. Paywalled papers and student theses cannot be read here, so a commercial checker may find more.', 'تُستبعد الصفحات الأولى والملاحق دائمًا. لا يمكن قراءة الأوراق المدفوعة ورسائل الطلاب هنا، فقد يجد الفاحص التجاري أكثر.')}</p>
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" onClick={() => run()} className="btn-ghost inline-flex min-h-[40px] items-center gap-1.5 px-3 text-[13px]"><RefreshCw size={14} aria-hidden="true" /> {L('Check again', 'افحص مجددًا')}</button>
        <button type="button" onClick={saveReport} className="btn-soft inline-flex min-h-[40px] items-center gap-1.5 px-3 text-[13px]"><FileDown size={14} aria-hidden="true" /> {L('Report by source (Word)', 'التقرير حسب المصدر (Word)')}</button>
        {savedMsg && <span className="muted text-[12px]">{savedMsg}</span>}
      </div>
    </div>
  );
}

function Passage({ passage, body, source, text, L, onApply, onCite }) {
  const sentence = useMemo(() => locatePassage(body, passage), [body, passage]);
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState('');
  const [error, setError] = useState('');
  const preview = useContext(PreviewContext);
  const [shown, setShown] = useState(null);
  // The change this rewrite makes: a reworded sentence with its citation.
  const plan = (newText) => {
    if (source.number) {
      const marker = citeMarker(citeStyle(text), source.number, {});
      const has = sentence.includes(marker);
      return { fix: { kind: 'replace', find: sentence, text: has ? newText : withCitation(newText, marker), why: `Originality: overlap with reference ${source.number}` } };
    }
    if (source.paper && onCite) return { cite: [source.paper, sentence, { rewrite: newText }] };
    return { fix: { kind: 'replace', find: sentence, text: newText, why: 'Originality: reworded' } };
  };
  const go = (p) => {
    setError('');
    try { setDone(p.fix ? onApply(p.fix) : onCite(...p.cite)); setShown(null); } catch (e) { setError(e.message || String(e)); }
  };
  // Shown first, word by word; it goes in on a second tap.
  const put = (newText) => {
    setError('');
    const p = plan(newText);
    if (!preview) { go(p); return; }
    try { setShown({ ...(p.fix ? preview.fix(p.fix) : preview.cite(...p.cite)), p }); } catch (e) { setError(e.message || String(e)); }
  };
  const rewrite = async () => {
    setBusy(true); setError('');
    try {
      const out = await safeParaphrase(sentence, L);
      setDraft(out.text);
    } catch (e) { setError(e.message || String(e)); } finally { setBusy(false); }
  };
  return (
    <div className="space-y-1.5 rounded-[12px] bg-surface-wash p-2.5 text-[13px] leading-5">
      <p dir="auto">{sentence || passage}</p>
      {done ? <p className="flex items-center gap-1.5 font-semibold text-emerald-700"><Check size={14} aria-hidden="true" /> {L(`Changed in ${done} as a tracked change.`, `عُدّل في ${done} كتعديل متتبَّع.`)}</p> : sentence && (
        shown ? (
          <div className="space-y-2">
            <ChangePreview changes={shown.changes} where={shown.where} L={L} />
            <div className="flex flex-wrap gap-2">
              <button type="button" onClick={() => go(shown.p)} className="mod-solid inline-flex min-h-[36px] items-center gap-1.5 rounded-full px-3 text-[13px] font-semibold"><FilePenLine size={14} aria-hidden="true" /> {L('Make this change', 'نفّذ هذا التعديل')}</button>
              <button type="button" onClick={() => setShown(null)} className="btn-ghost min-h-[36px] px-3 text-[13px]">{L('Cancel', 'إلغاء')}</button>
            </div>
          </div>
        ) : <>
          {draft && <textarea value={draft} onChange={(e) => setDraft(e.target.value)} rows={3} dir="auto" className="input w-full text-[13px] leading-5" />}
          {draft && <BeforeAfter before={sentence} after={draft} L={L} />}
          <div className="flex flex-wrap gap-2">
            {draft ? (
              <button type="button" disabled={lostTokens(sentence, draft).length > 0} onClick={() => put(draft)} className="mod-solid disabled:opacity-50 inline-flex min-h-[36px] items-center gap-1.5 rounded-full px-3 text-[13px] font-semibold"><FilePenLine size={14} aria-hidden="true" /> {L('Use this and cite the source', 'استخدمه واستشهد بالمصدر')}</button>
            ) : hasKey() && (
              <button type="button" disabled={busy} onClick={rewrite} className="mod-solid inline-flex min-h-[36px] items-center gap-1.5 rounded-full px-3 text-[13px] font-semibold">
                {busy ? <Loader2 size={14} className="animate-spin" aria-hidden="true" /> : <Sparkles size={14} aria-hidden="true" />} {L('Reword it, keeping citations and numbers', 'أعد صياغته مع حفظ الاستشهادات والأرقام')}
              </button>
            )}
            <button type="button" onClick={() => put(`"${sentence.replace(/[.!?]+$/, '')}".`)} className="btn-soft inline-flex min-h-[36px] items-center gap-1.5 px-3 text-[13px]"><Quote size={14} aria-hidden="true" /> {L('Quote and cite it', 'اقتبسه واستشهد به')}</button>
          </div>
        </>
      )}
      <ErrorNote error={error} />
    </div>
  );
}
