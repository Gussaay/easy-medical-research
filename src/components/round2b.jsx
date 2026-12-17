import { useRef, useState } from 'react';
import { FileUp, Loader2, Presentation } from 'lucide-react';
import { AiText, CopyButton, Info } from './ui.jsx';
import { conferenceAbstract, extractStudy, hasKey, journalClubOutline } from '../lib/ai.js';
import { fundingFinder, preprintStatus } from '../lib/sources.js';
import { arabicReference } from '../lib/round2.js';
import { saveToDevice } from '../lib/saveFile.js';
import { useStore } from '../lib/store.js';
import { useArabic } from '../lib/lang.js';

/** Funding + collaborator finder and preprint status (Literature). */
export function FundingPreprintSection() {
  const [topic, setTopic] = useState('');
  const [doi, setDoi] = useState('');
  const [result, setResult] = useState(null);
  const [preprint, setPreprint] = useState(null);
  const [busy, setBusy] = useState('');
  const arabic = useArabic();
  const L = (en, ar) => (arabic ? ar : en);

  return (
    <section className="card space-y-3">
      <h3 className="flex items-center gap-1 font-extrabold">{L('Funding and collaborators', 'التمويل والمتعاونون')}<Info title={L('Funding and collaborators', 'التمويل والمتعاونون')}>{L('Who funds this topic, and who publishes on it (OpenAlex, CC0).', 'من يموّل هذا الموضوع، ومن ينشر فيه (OpenAlex، CC0).')}</Info></h3>
      <div className="flex gap-2">
        <input className="input flex-1" placeholder={L('Topic', 'الموضوع')} value={topic}
          onChange={(e) => setTopic(e.target.value)} />
        <button className="btn-primary" disabled={!topic.trim() || busy === 'funding'}
          onClick={async () => {
            setBusy('funding');
            try { setResult(await fundingFinder(topic.trim())); } catch { setResult(null); }
            setBusy('');
          }}>
          {busy === 'funding' ? <Loader2 size={17} className="animate-spin" /> : L('Find', 'ابحث')}
        </button>
      </div>
      {result && (
        <div className="space-y-2 text-sm font-semibold">
          {result.awards.length ? result.awards.map((award, i) => (
            <p key={i}>{award.title} <span className="muted">· {award.funder}
              {award.amount ? ` · ${award.amount}` : ''}{award.years ? ` · ${award.years}` : ''}</span></p>
          )) : <p className="muted">{L('No awards found for that topic.', 'لم نجد منحًا لهذا الموضوع.')}</p>}
          {result.collaborators.length > 0 && (
            <p className="muted">{L('Active researchers: ', 'باحثون نشطون: ')}{result.collaborators
              .map((c) => `${c.name}${c.country ? ` (${c.country})` : ''}`).join(' · ')}</p>
          )}
        </div>
      )}
      <div className="border-t border-slate-100 pt-3">
        <p className="text-sm font-extrabold">{L('Preprint status and peer reviews', 'حالة المسودة الأولية ومراجعات الأقران')}</p>
        <div className="mt-2 flex gap-2">
          <input className="input flex-1" placeholder={L('Preprint DOI', 'DOI المسودة الأولية')} value={doi}
            onChange={(e) => setDoi(e.target.value)} />
          <button className="btn-soft" disabled={!doi.trim() || busy === 'preprint'}
            onClick={async () => {
              setBusy('preprint');
              try { setPreprint(await preprintStatus(doi.trim())); } catch { setPreprint(null); }
              setBusy('');
            }}>
            {busy === 'preprint' ? <Loader2 size={17} className="animate-spin" /> : L('Check', 'افحص')}
          </button>
        </div>
        {preprint && (
          <p className="mt-2 text-sm font-semibold">
            {preprint.isPreprint ? L('Preprint', 'مسودة أولية') : L('Published', 'منشورة')}
            {preprint.journal ? ` · ${preprint.journal}` : ''}
            {preprint.reviews ? L(' · public peer reviews available', ' · توجد مراجعات أقران علنية') : L(' · no public reviews found', ' · لا توجد مراجعات علنية')}
            {' '}<a className="text-brand-700 underline" href={preprint.europePmcUrl}
              target="_blank" rel="noreferrer">Europe PMC</a>
          </p>
        )}
      </div>
    </section>
  );
}

/** Arabic reference formatter (Citation studio). */
export function ArabicReferenceSection() {
  const [fields, setFields] = useState({ author: '', year: '', title: '', translation: '', source: '' });
  const set = (key) => (e) => setFields({ ...fields, [key]: e.target.value });
  const reference = fields.author && fields.title ? arabicReference(fields) : '';
  return (
    <section className="card space-y-3">
      <h3 className="flex items-center gap-1 font-extrabold">Arabic reference (APA style)<Info title="Arabic reference (APA style)">Transliterated author and title, English translation in square brackets —
        how APA wants Arabic sources cited.</Info></h3>
      <input className="input" dir="rtl" placeholder="Author, in Arabic" value={fields.author} onChange={set('author')} />
      <div className="grid grid-cols-[90px_1fr] gap-2">
        <input className="input" placeholder="Year" value={fields.year} onChange={set('year')} />
        <input className="input" dir="rtl" placeholder="Title, in Arabic" value={fields.title} onChange={set('title')} />
      </div>
      <input className="input" placeholder="English translation of title"
        value={fields.translation} onChange={set('translation')} />
      <input className="input" dir="rtl" placeholder="Journal or source, in Arabic" value={fields.source} onChange={set('source')} />
      {reference && (
        <div className="rounded-2xl bg-slate-50 p-3">
          <p className="text-sm font-semibold">{reference}</p>
          <div className="mt-2"><CopyButton text={reference} label="Copy reference" /></div>
        </div>
      )}
    </section>
  );
}

/** Journal club deck from a library paper (Library). */
export function JournalClubSection() {
  const [library] = useStore('library', []);
  const [selectedId, setSelectedId] = useState('');
  const [outline, setOutline] = useState('');
  const [busy, setBusy] = useState(false);
  const paper = library.find((p) => String(p.id) === selectedId);

  const build = async () => {
    if (!paper) return;
    setBusy(true);
    try {
      const text = await journalClubOutline(paper, paper.note || '');
      setOutline(text);
      const PptxGenJS = (await import('pptxgenjs')).default;
      const deck = new PptxGenJS();
      deck.defineLayout({ name: 'WIDE', width: 13.33, height: 7.5 });
      deck.layout = 'WIDE';
      for (const line of text.split('\n').filter((l) => l.includes('|'))) {
        const [title, ...bullets] = line.split('|').map((s) => s.trim());
        const slide = deck.addSlide();
        slide.background = { color: '10243E' };
        slide.addText(title.replace(/\*\*/g, ''), {
          x: 0.6, y: 0.4, w: 12, h: 1, fontSize: 32, bold: true, color: 'C9A227',
        });
        slide.addText(bullets.map((b) => ({ text: b.replace(/\*\*/g, ''), options: { bullet: true, breakLine: true } })), {
          x: 0.6, y: 1.7, w: 12, h: 5.2, fontSize: 22, color: 'FFFFFF',
        });
      }
      const blob = await deck.write({ outputType: 'blob' });
      await saveToDevice(blob, 'journal-club.pptx');
    } catch (e) {
      setOutline(e.message);
    }
    setBusy(false);
  };

  return (
    <section className="card space-y-3">
      <h3 className="flex items-center gap-2 font-extrabold">
        <Presentation size={18} /> Journal club deck
      </h3>
      <p className="muted text-sm">
        Turn a library paper into a PowerPoint: question, methods, results,
        appraisal, discussion questions. Numbers only from the paper.
      </p>
      <select className="input" value={selectedId} onChange={(e) => setSelectedId(e.target.value)}>
        <option value="">Choose a library paper</option>
        {library.map((p) => <option key={p.id} value={p.id}>{p.title}</option>)}
      </select>
      <button className="btn-primary w-full" disabled={!paper || busy || !hasKey()} onClick={build}>
        {busy ? <Loader2 size={18} className="animate-spin" /> : null} Build PowerPoint
      </button>
      {outline && <AiText text={outline} save label="Outline" />}
    </section>
  );
}

/** Conference abstract within a word limit (Publishing). */
export function ConferenceAbstractSection() {
  const [text, setText] = useState('');
  const [limit, setLimit] = useState(300);
  const [out, setOut] = useState('');
  const [busy, setBusy] = useState(false);
  return (
    <section className="card space-y-3">
      <h3 className="font-extrabold">Conference abstract</h3>
      <textarea className="input min-h-28" placeholder="Paste your results / draft abstract"
        value={text} onChange={(e) => setText(e.target.value)} />
      <div className="flex items-center gap-2">
        <input type="number" className="input w-28" value={limit}
          onChange={(e) => setLimit(Number(e.target.value))} />
        <span className="muted text-sm font-semibold">word limit</span>
        <button className="btn-primary flex-1" disabled={!text.trim() || busy || !hasKey()}
          onClick={async () => {
            setBusy(true);
            try { setOut(await conferenceAbstract(text, limit)); } catch (e) { setOut(e.message); }
            setBusy(false);
          }}>
          {busy ? <Loader2 size={17} className="animate-spin" /> : null} Write abstract
        </button>
      </div>
      {out && (
        <>
          <AiText text={out} save />
          <p className="muted text-[13px]">{out.split(/\s+/).length} words</p>
          <CopyButton text={out} label="Copy abstract" />
        </>
      )}
    </section>
  );
}

/** Extraction from PDF with page-linked quotes (Meta). */
export function PdfExtractionSection() {
  const [result, setResult] = useState('');
  const [busy, setBusy] = useState(false);
  const fileRef = useRef(null);

  const handle = async (file) => {
    if (!file) return;
    setBusy(true); setResult('');
    try {
      const pdfjs = await import('pdfjs-dist/legacy/build/pdf.min.mjs');
      const worker = await import('pdfjs-dist/legacy/build/pdf.worker.min.mjs?url');
      pdfjs.GlobalWorkerOptions.workerSrc = worker.default;
      const pdf = await pdfjs.getDocument({ data: await file.arrayBuffer() }).promise;
      const pages = [];
      for (let i = 1; i <= pdf.numPages; i += 1) {
        const page = await pdf.getPage(i);
        const content = await page.getTextContent();
        pages.push(`[Page ${i}] ${content.items.map((item) => item.str).join(' ')}`);
      }
      const out = await extractStudy(pages.join('\n\n').slice(0, 60000), [
        'Design', 'Population', 'Sample size (quote + page)', 'Arms',
        'Events per arm (quote + page)', 'Primary outcome (quote + page)',
        'Effect estimate with CI (quote + page)', 'Follow-up',
      ]);
      setResult(`${out}\n\nConfirm every value against its quoted page before pooling.`);
    } catch (e) {
      setResult(e.message);
    }
    setBusy(false);
  };

  return (
    <section className="card space-y-3">
      <h3 className="flex items-center gap-1 font-extrabold">Extract from PDF (page-linked quotes)<Info title="Extract from PDF (page-linked quotes)">Sample sizes, arms, events and outcomes pulled from the PDF, each with
        its quote and page number for you to confirm.</Info></h3>
      <input ref={fileRef} type="file" accept="application/pdf" className="hidden"
        onChange={(e) => handle(e.target.files[0])} />
      <button className="btn-primary w-full" disabled={busy || !hasKey()}
        onClick={() => fileRef.current.click()}>
        {busy ? <Loader2 size={18} className="animate-spin" /> : <FileUp size={18} />}
        Choose PDF and extract
      </button>
      {result && <AiText text={result} save />}
    </section>
  );
}

/** Living review explainer + shortcut (Screening). */
export function LivingReviewSection() {
  return (
    <section className="card space-y-2">
      <h3 className="flex items-center gap-1 font-extrabold">Living review mode<Info title="Living review mode">Watch a search in Literature — new records appear as Home alerts.
        Load them here for ranked screening; when you include a new study,
        add it in Meta-analysis and compare the pooled result with the
        previous one (leave-one-out shows its influence). This keeps a
        review or guideline evidence base current with little extra work.</Info></h3>
    </section>
  );
}
