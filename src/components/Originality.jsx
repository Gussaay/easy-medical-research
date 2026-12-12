import { useContext, useEffect, useMemo, useState } from 'react';
import { ChangePreview, PreviewContext } from './FixKit.jsx';
import { Check, FileDown, FilePenLine, Loader2, Quote, RefreshCw, Sparkles } from 'lucide-react';
import { ErrorNote } from './ui.jsx';
import { hasKey } from '../lib/ai.js';
import { europePmcFullText, referenceTexts, searchRecent } from '../lib/sources.js';
import { guessTitle, splitSections } from '../lib/manuscript.js';
import { bodyForChecklist, topicQuery } from '../lib/fixes.js';
import { similarityReport } from '../lib/similarityReport.js';
import { BeforeAfter, lostTokens, safeParaphrase } from './SafeParaphrase.jsx';
import { locatePassage } from '../lib/originality.js';
import { citeMarker, citeStyle, withCitation } from '../lib/cite.js';
import { getStore, setStore } from '../lib/store.js';
import { markdownToDocx } from '../lib/docx.js';
import { saveToDevice } from '../lib/saveFile.js';
import { LimitError, spend } from '../lib/limits.js';
import UsageMeter from './UsageMeter.jsx';

const SKIP = new Set(['front', 'keywords', 'acknowledgements', 'references', 'appendix']);

/** The paper without its front matter, contents, abbreviations, acknowledgements and (unless asked) references. */
export function originalityBody(text, { keepReferences = false } = {}) {
  const sections = splitSections(bodyForChecklist(text));
  return Object.entries(sections).filter(([id]) => !SKIP.has(id) || (keepReferences && id === 'references')).map(([, v]) => v).join('\n');
}

const key = (id) => `originality:${id}`;
const DEFAULT_FILTERS = { references: false, quotes: true, methods: true };
// The sources read in this visit, so a change of filter needs no second search.
const SOURCES = new Map();

/** The report, by source, as a Word-ready text. */
function reportMarkdown(result, L) {
  const f = result.filters || DEFAULT_FILTERS;
  const c = result.coverage;
  return [
    `# ${L('Originality report', 'تقرير الأصالة')}`,
    '',
    L(`Overall overlap: ${result.index}% (${result.band}).`, `نسبة التشابه الكلية: ${result.index}% (${result.band}).`),
    L(`Checked against ${c.full + c.abstracts} of ${c.refs} references and ${c.similar} similar papers.`, `فُحص مقابل ${c.full + c.abstracts} من ${c.refs} مراجع و${c.similar} أوراق مشابهة.`),
    L(`Left out: ${[f.references ? '' : 'the reference list', f.quotes ? 'quotations in quote marks' : '', f.methods ? 'standard methods and ethics wording' : ''].filter(Boolean).join(', ') || 'nothing'}.`,
      `مستبعد: ${[f.references ? '' : 'قائمة المراجع', f.quotes ? 'الاقتباسات بين علامات التنصيص' : '', f.methods ? 'الصيغ القياسية للمنهجية والأخلاقيات' : ''].filter(Boolean).join('، ') || 'لا شيء'}.`),
    '',
    `## ${L('By source', 'حسب المصدر')}`,
    ...result.matches.flatMap((m, i) => [
      `${i + 1}. ${m.percent}% ${m.title}${m.url ? ` (${m.url})` : ''}`,
      ...m.passages.map((p) => `- "${p}"`),
    ]),
    '',
    L('This is a similarity screen against open sources, not a plagiarism verdict. Matched text may be correctly quoted and cited.', 'هذا فحص تشابه مقابل مصادر مفتوحة، وليس حكمًا بالسرقة العلمية. قد يكون النص المتطابق مقتبسًا وموثقًا بشكل صحيح.'),
  ].join('\n');
}

/**
 * Checks the paper, on its own, first against the papers in its reference
 * list, then against similar papers found by topic, and offers a rewrite
 * with a citation for each passage that matches.
 */
export default function Originality({ project, analysis, text, L, onApply, onCite }) {
  const [filters, setFilters] = useState(() => getStore(key(project.id), null)?.filters || DEFAULT_FILTERS);
  const body = useMemo(() => originalityBody(text, { keepReferences: filters.references }), [text, filters.references]);
  const [result, setResult] = useState(() => {
    const saved = getStore(key(project.id), null);
    return saved && saved.at === project.manuscript?.at ? saved : null;
  });
  const [step, setStep] = useState('');
  const [error, setError] = useState('');

  const run = async (auto = false) => {
    // Each check counts against the free allowance; one that the limit stops is not run.
    if (!spend('originality')) { if (auto !== true) setError(new LimitError('originality', L('', 'ar') === 'ar').message); return; }
    setError(''); setStep(L('Finding the papers in your reference list…', 'أبحث عن أوراق قائمة مراجعك…'));
    try {
      const refs = (analysis.references || []).map((r) => ({ ...r, title: guessTitle(r.raw) }));
      const own = await referenceTexts(refs, { onProgress: (s) => setStep(L(`Your references: ${s}`, `مراجعك: ${s}`)) });
      setStep(L('Looking for similar papers on your topic…', 'أبحث عن أوراق مشابهة في موضوعك…'));
      let similar = [];
      try {
        const q = topicQuery(analysis.facts?.title || '', 0, analysis.facts?.places || []);
        const found = q ? await searchRecent(q, 0, 10) : [];
        const known = new Set(own.sources.map((s) => String(s.doi || '').toLowerCase()).filter(Boolean));
        similar = found.filter((p) => !known.has(String(p.doi || '').toLowerCase()) && (p.abstract || '').split(/\s+/).length > 30)
          .map((p) => ({ title: p.title, text: p.abstract, kind: 'abstract', url: p.url, paper: p }));
        for (let i = 0; i < Math.min(3, similar.length); i += 1) {
          setStep(L(`Similar papers: open full text ${i + 1} of 3`, `أوراق مشابهة: النص الكامل ${i + 1} من 3`));
          try {
            const full = await europePmcFullText(similar[i].paper);
            if (full) similar[i] = { ...similar[i], text: `${similar[i].text}\n${full}`, kind: 'full' };
          } catch { /* abstract only */ }
        }
      } catch { /* the reference list still counts */ }
      setStep(L('Comparing…', 'أقارن…'));
      const sources = [
        ...own.sources.map((s) => ({ title: s.title, text: s.text, kind: s.kind, url: s.url, number: s.number, from: 'ref' })),
        ...similar.map((s) => ({ title: s.title, text: s.text, kind: s.kind, url: s.url, paper: s.paper, from: 'similar' })),
      ];
      const coverage = {
        refs: own.total,
        looked: own.looked,
        full: own.sources.filter((s) => s.kind === 'full').length,
        abstracts: own.sources.filter((s) => s.kind === 'abstract').length,
        missing: own.missing.length,
        similar: similar.length,
        similarFull: similar.filter((s) => s.kind === 'full').length,
      };
      SOURCES.set(project.id, { sources, coverage });
      compareWith(sources, coverage, filters, body);
    } catch (e) { setError(e.message || String(e)); } finally { setStep(''); }
  };

  const compareWith = (sources, coverage, f, draft) => {
    const report = similarityReport(draft, sources, { minMatchWords: 8, excludeQuotes: f.quotes, excludeMethods: f.methods });
    const out = {
        at: project.manuscript?.at,
        when: Date.now(),
        filters: f,
        exemptWords: report.exemptWords,
        index: report.index,
        band: report.band,
        bandColor: report.bandColor,
        totalWords: report.totalWords,
        coverage,
        matches: report.perSource.slice(0, 12).map((s) => ({
          title: s.title, url: s.url, kind: s.kind, number: s.number || null, from: s.from, percent: s.percent,
          paper: s.paper ? { title: s.paper.title, authors: (s.paper.authors || []).slice(0, 6), year: s.paper.year, journal: s.paper.journal, volume: s.paper.volume, issue: s.paper.issue, pages: s.paper.pages, doi: s.paper.doi, url: s.paper.url } : null,
          passages: s.passages.slice(0, 5),
        })),
      };
    setStore(key(project.id), out);
    setResult(out);
  };

  // A change of filter: compare again with the sources already read, or read them again.
  const setFilter = (name) => {
    const f = { ...filters, [name]: !filters[name] };
    setFilters(f);
    const held = SOURCES.get(project.id);
    const draft = originalityBody(text, { keepReferences: f.references });
    if (held) compareWith(held.sources, held.coverage, f, draft);
    else if (result) setResult({ ...result, stale: true, filters: f });
  };
  const [saved, setSaved] = useState('');
  const saveReport = async () => {
    try { setSaved(await saveToDevice(markdownToDocx(reportMarkdown(result, L), L('Originality report', 'تقرير الأصالة')), `${(project.name || 'paper').slice(0, 60)} originality report.docx`)); } catch (e) { setSaved(e?.message || String(e)); }
  };

  useEffect(() => { if (!result && body.split(/\s+/).length > 50) run(true); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  if (step) return <p className="flex items-center gap-2 text-[14px]"><Loader2 size={16} className="animate-spin" aria-hidden="true" /> {step}</p>;
  if (!result) return (<><UsageMeter id="originality" className="mb-2" /><ErrorNote error={error} /><button type="button" onClick={() => run()} className="mod-solid inline-flex min-h-[44px] items-center gap-2 rounded-full px-4 text-[14px] font-semibold"><RefreshCw size={16} aria-hidden="true" /> {L('Check originality', 'افحص الأصالة')}</button></>);
  const c = result.coverage;
  return (
    <div className="space-y-3">
      <div className="flex items-end gap-3">
        <p className="text-[32px] font-bold leading-none" style={{ color: result.bandColor }}>{result.index}%</p>
        <p className="pb-1 text-[14px] font-semibold">{L(`${result.band} overlap`, `تشابه ${result.band}`)}</p>
      </div>
      <p className="text-[13px] leading-5">
        {L(`Checked against ${c.full + c.abstracts} of your ${c.refs} references (${c.full} full texts, ${c.abstracts} abstracts only) and ${c.similar} similar papers (${c.similarFull} full texts).`,
          `فُحص مقابل ${c.full + c.abstracts} من مراجعك الـ${c.refs} (${c.full} نصوص كاملة، ${c.abstracts} ملخصات فقط) و${c.similar} أوراق مشابهة (${c.similarFull} نصوص كاملة).`)}
        {c.missing > 0 && ` ${L(`${c.missing} references could not be found or read online.`, `تعذّر العثور على ${c.missing} مراجع أو قراءتها.`)}`}
      </p>
      <div className="flex flex-wrap gap-1.5" role="group" aria-label={L('What to leave out', 'ما يُستبعد')}>
        {[
          ['references', L('Leave out the reference list', 'استبعد قائمة المراجع'), true],
          ['quotes', L('Leave out quotations', 'استبعد الاقتباسات'), false],
          ['methods', L('Leave out standard methods wording', 'استبعد الصيغ القياسية للمنهجية'), false],
        ].map(([name, label, inverted]) => {
          const on = inverted ? !filters[name] : filters[name];
          return (
            <button key={name} type="button" aria-pressed={on} onClick={() => setFilter(name)}
              className={`inline-flex min-h-[36px] items-center gap-1.5 rounded-full border px-3 text-[13px] ${on ? 'border-teal-700 bg-teal-700 text-white' : 'border-line'}`}>
              {on && <Check size={13} aria-hidden="true" />} {label}
            </button>
          );
        })}
      </div>
      {result.stale && <p className="text-[12px] font-semibold leading-4 text-amber-700">{L('Check again to apply this change.', 'افحص مجددًا لتطبيق هذا التغيير.')}</p>}
      {(result.filters || filters).methods && result.exemptWords > 0 && <p className="muted text-[12px] leading-4">{L(`${result.exemptWords} words of standard methods and ethics wording (for example "informed consent was obtained from") were not counted.`, `لم تُحسب ${result.exemptWords} كلمة من الصيغ القياسية للمنهجية والأخلاقيات (مثل "تم الحصول على موافقة مستنيرة من").`)}</p>}
      <p className="muted text-[12px] leading-4">{L('Front matter and the appendix are always left out. Paywalled papers and student theses cannot be read here, so a commercial checker may find more.', 'تُستبعد الصفحات الأولى والملاحق دائمًا. لا يمكن قراءة الأوراق المدفوعة ورسائل الطلاب هنا، فقد يجد الفاحص التجاري أكثر.')}</p>
      {result.matches.length === 0
        ? <p className="text-[14px] font-semibold text-emerald-700">{L('No passage of 8 or more words matched these sources.', 'لم يطابق أي مقطع من 8 كلمات أو أكثر هذه المصادر.')}</p>
        : (
          <ol className="space-y-3">
            {result.matches.map((m, i) => (
              <li key={i} className="space-y-2 rounded-[16px] border border-line p-3">
                <p className="text-[13px] leading-5">
                  <span className="font-semibold" style={{ color: result.bandColor }}>{m.percent}%</span>{' '}
                  <a href={m.url} target="_blank" rel="noreferrer" className="font-semibold hover:underline" dir="ltr">{m.title}</a>
                  <span className="muted block text-[12px]">{m.from === 'ref' ? L(`Your reference ${m.number}`, `مرجعك ${m.number}`) : L('Similar paper, not in your list', 'ورقة مشابهة ليست في قائمتك')} · {m.kind === 'full' ? L('full text', 'نص كامل') : L('abstract only', 'ملخص فقط')}</span>
                </p>
                {m.passages.map((p) => <Passage key={p} passage={p} body={body} source={m} text={text} L={L} onApply={onApply} onCite={onCite} />)}
              </li>
            ))}
          </ol>
        )}
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" onClick={() => run()} className="btn-ghost inline-flex min-h-[40px] items-center gap-1.5 px-3 text-[13px]"><RefreshCw size={14} aria-hidden="true" /> {L('Check again', 'افحص مجددًا')}</button>
        <button type="button" onClick={saveReport} className="btn-soft inline-flex min-h-[40px] items-center gap-1.5 px-3 text-[13px]"><FileDown size={14} aria-hidden="true" /> {L('Report by source (Word)', 'التقرير حسب المصدر (Word)')}</button>
        {saved && <span className="muted text-[12px]">{saved}</span>}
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
