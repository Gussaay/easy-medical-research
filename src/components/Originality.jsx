import { useContext, useEffect, useMemo, useState } from 'react';
import { ChangePreview, PreviewContext } from './FixKit.jsx';
import { Check, FilePenLine, Loader2, Quote, RefreshCw, Sparkles } from 'lucide-react';
import { ErrorNote } from './ui.jsx';
import { ask, hasKey } from '../lib/ai.js';
import { europePmcFullText, referenceTexts, searchRecent } from '../lib/sources.js';
import { guessTitle, splitSections } from '../lib/manuscript.js';
import { bodyForChecklist, topicQuery } from '../lib/fixes.js';
import { similarityReport } from '../lib/similarityReport.js';
import { locatePassage } from '../lib/originality.js';
import { citeMarker, citeStyle, withCitation } from '../lib/cite.js';
import { getStore, setStore } from '../lib/store.js';

const SKIP = new Set(['front', 'keywords', 'acknowledgements', 'references', 'appendix']);

/** The paper without its front matter, contents, abbreviations, acknowledgements and references. */
export function originalityBody(text) {
  const sections = splitSections(bodyForChecklist(text));
  return Object.entries(sections).filter(([id]) => !SKIP.has(id)).map(([, v]) => v).join('\n');
}

const key = (id) => `originality:${id}`;

/**
 * Checks the paper, on its own, first against the papers in its reference
 * list, then against similar papers found by topic, and offers a rewrite
 * with a citation for each passage that matches.
 */
export default function Originality({ project, analysis, text, L, onApply, onCite }) {
  const body = useMemo(() => originalityBody(text), [text]);
  const [result, setResult] = useState(() => {
    const saved = getStore(key(project.id), null);
    return saved && saved.at === project.manuscript?.at ? saved : null;
  });
  const [step, setStep] = useState('');
  const [error, setError] = useState('');

  const run = async () => {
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
      const report = similarityReport(body, sources, { minMatchWords: 8 });
      const out = {
        at: project.manuscript?.at,
        when: Date.now(),
        index: report.index,
        band: report.band,
        bandColor: report.bandColor,
        totalWords: report.totalWords,
        coverage: {
          refs: own.total,
          looked: own.looked,
          full: own.sources.filter((s) => s.kind === 'full').length,
          abstracts: own.sources.filter((s) => s.kind === 'abstract').length,
          missing: own.missing.length,
          similar: similar.length,
          similarFull: similar.filter((s) => s.kind === 'full').length,
        },
        matches: report.perSource.slice(0, 12).map((s) => ({
          title: s.title, url: s.url, kind: s.kind, number: s.number || null, from: s.from, percent: s.percent,
          paper: s.paper ? { title: s.paper.title, authors: (s.paper.authors || []).slice(0, 6), year: s.paper.year, journal: s.paper.journal, volume: s.paper.volume, issue: s.paper.issue, pages: s.paper.pages, doi: s.paper.doi, url: s.paper.url } : null,
          passages: s.passages.slice(0, 5),
        })),
      };
      setStore(key(project.id), out);
      setResult(out);
    } catch (e) { setError(e.message || String(e)); } finally { setStep(''); }
  };

  useEffect(() => { if (!result && body.split(/\s+/).length > 50) run(); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  if (step) return <p className="flex items-center gap-2 text-[14px]"><Loader2 size={16} className="animate-spin" aria-hidden="true" /> {step}</p>;
  if (!result) return (<><ErrorNote error={error} /><button type="button" onClick={run} className="mod-solid inline-flex min-h-[44px] items-center gap-2 rounded-full px-4 text-[14px] font-semibold"><RefreshCw size={16} aria-hidden="true" /> {L('Check originality', 'افحص الأصالة')}</button></>);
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
      <p className="muted text-[12px] leading-4">{L('Front matter, the reference list and the appendix are left out. Paywalled papers and student theses cannot be read here, so a commercial checker may find more.', 'استُبعدت الصفحات الأولى وقائمة المراجع والملاحق. لا يمكن قراءة الأوراق المدفوعة ورسائل الطلاب هنا، فقد يجد الفاحص التجاري أكثر.')}</p>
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
      <button type="button" onClick={run} className="btn-ghost inline-flex min-h-[40px] items-center gap-1.5 px-3 text-[13px]"><RefreshCw size={14} aria-hidden="true" /> {L('Check again', 'افحص مجددًا')}</button>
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
      const out = (await ask(`Rewrite this sentence from a medical paper in new words and a new structure, so that it no longer copies the source, keeping every fact, number and name. Do not add citation markers. Reply with the sentence only.\n\n${sentence}`)).trim().replace(/^"|"$/g, '');
      setDraft(out);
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
          <div className="flex flex-wrap gap-2">
            {draft ? (
              <button type="button" onClick={() => put(draft)} className="mod-solid inline-flex min-h-[36px] items-center gap-1.5 rounded-full px-3 text-[13px] font-semibold"><FilePenLine size={14} aria-hidden="true" /> {L('Use this and cite the source', 'استخدمه واستشهد بالمصدر')}</button>
            ) : hasKey() && (
              <button type="button" disabled={busy} onClick={rewrite} className="mod-solid inline-flex min-h-[36px] items-center gap-1.5 rounded-full px-3 text-[13px] font-semibold">
                {busy ? <Loader2 size={14} className="animate-spin" aria-hidden="true" /> : <Sparkles size={14} aria-hidden="true" />} {L('Rewrite it with a citation', 'أعد صياغته مع استشهاد')}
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
