import { useState } from 'react';
import { BookPlus, Loader2, Quote, Trash2 } from 'lucide-react';
import { Page, CopyButton, ErrorNote, Spinner, authorLine, Info } from '../components/ui.jsx';
import { lookupIdentifier } from '../lib/sources.js';
import { STYLES, formatReference, inText, bibtex, bibliography } from '../lib/citations.js';
import { useStore, uid } from '../lib/store.js';
import { JOURNAL_STYLES, cslBibliography } from '../lib/csl.js';
import { ArabicReferenceSection } from '../components/round2b.jsx';
import { citeCheck } from '../lib/refs.js';
import { uniqueWorks } from '../lib/recordQuality.js';
import { useArabic } from '../lib/lang.js';
import RestyleText from '../components/RestyleText.jsx';

export default function Citation() {
  const [identifier, setIdentifier] = useState('');
  const [paper, setPaper] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [refs, setRefs] = useStore('refs', []);
  const [library] = useStore('library', []);
  const [settings, setSettings] = useStore('settings', {});
  const style = settings.style || 'apa';
  const arabic = useArabic();
  const L = (en, ar) => (arabic ? ar : en);

  const [journalStyle, setJournalStyle] = useState('the-lancet');
  // The library counted once per paper, not once per folder copy (v1.0.59 report: 179 against Bibliography 0).
  const libWorks = uniqueWorks([...library].sort((a, b) => Number(citeCheck(b).ok) - Number(citeCheck(a).ok)));
  const libReady = libWorks.filter((p) => citeCheck(p).ok).length;
  const [cslOut, setCslOut] = useState('');
  const [cslBusy, setCslBusy] = useState(false);
  const [manual, setManual] = useState({ title: '', authors: '', year: '', journal: '', volume: '', issue: '', pages: '', doi: '' });

  const lookup = async (e) => {
    e?.preventDefault();
    if (!identifier.trim()) return;
    setBusy(true); setError(''); setPaper(null);
    try { setPaper(await lookupIdentifier(identifier)); }
    catch (err) { setError(err.message); }
    setBusy(false);
  };

  const addRef = (p) => {
    if (refs.some((r) => r.id === p.id)) return;
    setRefs([...refs, p]);
  };

  const manualPaper = () => ({
    id: `manual-${uid()}`,
    title: manual.title.trim(),
    authors: manual.authors.split(';').map((name) => {
      const parts = name.trim().split(/\s+/);
      return parts.length > 1
        ? { family: parts[parts.length - 1], given: parts.slice(0, -1).join(' ') }
        : { family: parts[0] || '', given: '' };
    }).filter((a) => a.family),
    year: Number(manual.year) || null,
    journal: manual.journal.trim(),
    volume: manual.volume.trim(),
    issue: manual.issue.trim(),
    pages: manual.pages.trim(),
    doi: manual.doi.trim(),
    pmid: '', abstract: '', citations: null, types: [], url: '', source: 'Manual',
  });

  return (
    <Page title="Citation studio" subtitle="Paste a DOI or PubMed ID — get every style">
      <form onSubmit={lookup} className="card space-y-3">
        <div className="flex gap-2">
          <input
            className="input flex-1"
            value={identifier}
            onChange={(e) => setIdentifier(e.target.value)}
            placeholder="10.1016/j.jped.2024.01.001  or  38291047"
            enterKeyHint="search"
          />
          <button className="btn-primary shrink-0 px-4" disabled={busy || !identifier.trim()}>
            {busy ? <Loader2 size={18} className="animate-spin" /> : <Quote size={18} />} Look up
          </button>
        </div>
        <ErrorNote error={error} />
        {busy && <Spinner label="Fetching from Crossref / PubMed…" />}
      </form>

      <div className="flex flex-wrap gap-2">
        {STYLES.map((s) => (
          <button
            key={s.id}
            className={`chip ${style === s.id ? 'chip-on' : ''}`}
            onClick={() => setSettings({ ...settings, style: s.id })}
            title={s.note}
          >
            {s.name}
          </button>
        ))}
      </div>
      <p className="muted -mt-2 px-1 text-[13px]">{STYLES.find((s) => s.id === style)?.note}. This becomes your default style everywhere.</p>

      {paper && (
        <section className="card animate-rise space-y-3">
          <div>
            <h3 className="text-[17px] font-extrabold leading-snug">{paper.title}</h3>
            <p className="muted text-sm">{authorLine(paper)}{paper.journal ? ` · ${paper.journal}` : ''}{paper.year ? ` · ${paper.year}` : ''}</p>
          </div>
          {STYLES.map((s) => (
            <div key={s.id} className={`rounded-2xl p-3.5 ${s.id === style ? 'bg-brand-50 ring-1 ring-brand-200' : 'bg-slate-50'}`}>
              <p className="eyebrow">{s.name}</p>
              <p className="mt-1 text-[15px] leading-relaxed">{formatReference(paper, s.id)}</p>
              <p className="muted mt-1 text-sm">In text: <b>{inText(paper, s.id, refs.length + 1)}</b></p>
              <div className="mt-2 flex gap-2">
                <CopyButton text={formatReference(paper, s.id)} label="Copy reference" />
                <CopyButton text={inText(paper, s.id, refs.length + 1)} label="Copy in-text" />
              </div>
            </div>
          ))}
          <div className="rounded-2xl bg-slate-50 p-3.5">
            <p className="eyebrow">BibTeX (LaTeX / Zotero)</p>
            <pre className="mt-1 whitespace-pre-wrap [overflow-wrap:anywhere] text-[13px] leading-relaxed">{bibtex(paper)}</pre>
            <div className="mt-2"><CopyButton text={bibtex(paper)} label="Copy BibTeX" /></div>
          </div>
          <button className="btn-primary w-full" onClick={() => addRef(paper)} disabled={refs.some((r) => r.id === paper.id)}>
            <BookPlus size={18} /> {refs.some((r) => r.id === paper.id) ? 'Already in bibliography' : 'Add to bibliography'}
          </button>
        </section>
      )}

      <details className="card">
        <summary className="cursor-pointer text-[15px] font-extrabold">No DOI? Enter it manually</summary>
        <div className="mt-3 space-y-2.5">
          <input className="input" placeholder="Article title" value={manual.title} onChange={(e) => setManual({ ...manual, title: e.target.value })} />
          <input className="input" placeholder="Authors, separated by ; — e.g. Qusay Eltayeb; Sara Ahmed" value={manual.authors} onChange={(e) => setManual({ ...manual, authors: e.target.value })} />
          <div className="grid grid-cols-2 gap-2.5">
            <input className="input" placeholder="Journal" value={manual.journal} onChange={(e) => setManual({ ...manual, journal: e.target.value })} />
            <input className="input" placeholder="Year" inputMode="numeric" value={manual.year} onChange={(e) => setManual({ ...manual, year: e.target.value })} />
            <input className="input" placeholder="Volume" value={manual.volume} onChange={(e) => setManual({ ...manual, volume: e.target.value })} />
            <input className="input" placeholder="Issue" value={manual.issue} onChange={(e) => setManual({ ...manual, issue: e.target.value })} />
            <input className="input" placeholder="Pages — e.g. 112-120" value={manual.pages} onChange={(e) => setManual({ ...manual, pages: e.target.value })} />
            <input className="input" placeholder="DOI (optional)" value={manual.doi} onChange={(e) => setManual({ ...manual, doi: e.target.value })} />
          </div>
          <button
            className="btn-soft w-full"
            disabled={!manual.title.trim() || !manual.authors.trim()}
            onClick={() => setPaper(manualPaper())}
          >
            Format this reference
          </button>
        </div>
      </details>

      <section className="card space-y-3">
        <div className="flex items-baseline justify-between">
          <h2 className="text-lg font-extrabold">{L(`Your bibliography list (${refs.length})`, `قائمة مراجعك هنا (${refs.length})`)}</h2>
          {library.length > 0 && (
            <button
              className="text-sm font-bold text-brand-700"
              // Each paper once, even when it is saved in several folders (v1.0.59 report).
              onClick={() => setRefs(uniqueWorks([...refs, ...library.filter((p) => citeCheck(p).ok)]))}
            >
              {L('Add all from library', 'أضف الكل من المكتبة')}
            </button>
          )}
        </div>
        <p className="muted text-[13px] leading-5">{L(`This list holds only the papers you add here. Your library has ${libWorks.length} different papers (${libReady} ready to add, ${libWorks.length - libReady} waiting for their details to be checked).`, `هذه القائمة فيها الأوراق التي تضيفها هنا فقط. في مكتبتك ${libWorks.length} ورقة مختلفة (${libReady} جاهزة للإضافة، و${libWorks.length - libReady} تنتظر فحص بياناتها).`)}</p>
        {libWorks.length - libReady > 0 && (
          <p className="rounded-2xl bg-amber-50 p-3 text-[13px] font-semibold text-amber-900">
            {L(`${libWorks.length - libReady} papers in your library are not added until their title and details match the source record. Check them in My library.`, `${libWorks.length - libReady} ورقة في مكتبتك لا تُضاف حتى يطابق عنوانها وبياناتها سجل المصدر. راجعها في مكتبتي.`)}
          </p>
        )}
        {!refs.length && <p className="muted text-sm font-semibold">Empty for now. Look a paper up above and add it, or pull your whole library in.</p>}
        {refs.map((r, i) => (
          <div key={r.id} className="flex items-start gap-2 rounded-2xl bg-slate-50 p-3.5">
            <p className="flex-1 text-[14px] leading-relaxed">
              {(style === 'vancouver' || style === 'ama') && <b>{i + 1}. </b>}
              {formatReference(r, style)}
            </p>
            <button aria-label="Remove" className="shrink-0 p-1 text-red-500" onClick={() => setRefs(refs.filter((x) => x.id !== r.id))}>
              <Trash2 size={17} />
            </button>
          </div>
        ))}
        {refs.length > 0 && (
          <div className="flex flex-wrap gap-2">
            <CopyButton text={bibliography(refs, style)} label={`Copy all (${STYLES.find((s) => s.id === style)?.name})`} className="btn-primary" />
            <CopyButton text={refs.map(bibtex).join('\n\n')} label="Copy all BibTeX" />
          </div>
        )}
      </section>

      <RestyleText refs={refs} style={style} arabic={arabic} />

      <section className="card space-y-3">
        <h2 className="flex items-center gap-1 text-lg font-extrabold">Journal styles (CSL)<Info title="Journal styles (CSL)">The exact house style of your target journal, from the CSL repository Zotero uses —
          thousands exist; these are the medical essentials. Applies to the paper above, or your
          whole bibliography.</Info></h2>
        <div className="flex gap-2">
          <select className="input flex-1" value={journalStyle} onChange={(e) => setJournalStyle(e.target.value)}>
            {JOURNAL_STYLES.map((j) => <option key={j.id} value={j.id}>{j.name}</option>)}
          </select>
          <button
            className="btn-primary shrink-0 px-4"
            disabled={cslBusy || (!paper && !refs.length)}
            onClick={async () => {
              setCslBusy(true); setError(''); setCslOut('');
              try { setCslOut(await cslBibliography(refs.length ? refs : [paper], journalStyle)); }
              catch (e) { setError(e.message); }
              setCslBusy(false);
            }}
          >
            {cslBusy ? <Loader2 size={18} className="animate-spin" /> : <Quote size={18} />}
            Format {refs.length ? `bibliography (${refs.length})` : 'paper'}
          </button>
        </div>
        {cslOut && (
          <div className="rounded-2xl bg-brand-50 p-3.5">
            <p className="whitespace-pre-wrap text-[15px] leading-relaxed">{cslOut}</p>
            <div className="mt-2"><CopyButton text={cslOut} label="Copy" /></div>
          </div>
        )}
      </section>
          <ArabicReferenceSection />
    </Page>
  );
}
