import { useMemo, useState } from 'react';
import { Download, Plus, Trash2 } from 'lucide-react';
import ThesisFormat from '../components/ThesisFormat.jsx';
import { downloadThesisDocx } from '../lib/thesisDocx.js';
import { Page, CopyButton } from '../components/ui.jsx';
import { downloadDocx } from '../lib/docx.js';
import { useStore, uid } from '../lib/store.js';
import { usePaper, useFill } from '../lib/paper.js';
import { FromPaper } from '../components/FromPaper.jsx';
import Journey from '../components/Journey.jsx';
import { ChapterPrompts, LitCoach, RefsReport } from '../components/ThesisAids.jsx';
import EditAssist from '../components/EditAssist.jsx';
import PromptLibrary from '../components/PromptLibrary.jsx';
import { CitationHealthPanel, ChapterSources, CiteTextarea } from '../components/CiteTools.jsx';
import IntegrityGate, { textPrint, useGate } from '../components/IntegrityGate.jsx';
import { citationHealth } from '../lib/citationHealth.js';
import { framePieces, gateHints } from '../lib/integrityGates.js';
import { THESIS_STEPS, THESIS_TEMPLATES, applyThesisTemplate } from '../lib/journeys.js';
import { appliedSummary } from '../lib/thesisDocx.js';

// Thesis formatter: title page, abstract, contents, chapters,
// references → one formatted Word document.
const DEFAULT_CHAPTERS = [
  'Chapter 1: Introduction', 'Chapter 2: Literature Review',
  'Chapter 3: Materials and Methods', 'Chapter 4: Results',
  'Chapter 5: Discussion', 'Chapter 6: Conclusion and Recommendations',
];

const META_DEFAULTS = {
  university: '', faculty: '', degree: 'MSc', title: '', author: '', supervisor: '', year: '2026',
};
// Fixed ids, so two devices that both start from the defaults have the same chapters, not twelve.
const defaultChapters = () => DEFAULT_CHAPTERS.map((title, i) => ({ id: `chapter-${i + 1}`, title, body: '' }));

export default function Thesis() {
  const [savedMeta, setMeta] = useStore('thesisMeta', META_DEFAULTS);
  const [savedAbstract, setAbstract] = useStore('thesisAbstract', '');
  const [savedChapters, setChapters] = useStore('thesisChapters', defaultChapters());
  const [savedReferences, setReferences] = useStore('thesisReferences', '');
  // The university rules or uploaded template the person chose, or null for the app default.
  const [thesisFormat, setThesisFormat] = useStore('thesisFormat', null);
  // A new device can receive an empty (null) value from the account; the page then starts
  // from the defaults instead of stopping with an error.
  const meta = savedMeta && typeof savedMeta === 'object' ? { ...META_DEFAULTS, ...savedMeta } : META_DEFAULTS;
  const abstract = typeof savedAbstract === 'string' ? savedAbstract : '';
  const chapters = Array.isArray(savedChapters) ? savedChapters.filter((c) => c && typeof c === 'object') : defaultChapters();
  const references = typeof savedReferences === 'string' ? savedReferences : '';
  const paper = usePaper();
  useFill(paper, abstract, setAbstract, 'abstract');
  useFill(paper, references, setReferences, 'references');
  const [preview, setPreview] = useState(false);
  const [savedLibrary] = useStore('library', []);
  const library = Array.isArray(savedLibrary) ? savedLibrary.filter((p) => p && typeof p === 'object') : [];
  const [chapterSources] = useStore('thesisChapterSources', {});
  const [showGate, setShowGate] = useState(false);

  const documentText = useMemo(() => {
    const parts = [
      `# ${meta.university || '[University]'}`,
      `## ${meta.faculty || '[Faculty]'}`,
      '',
      `# ${meta.title || '[Thesis title]'}`,
      '',
      `A thesis submitted in partial fulfilment of the requirements for the degree of ${meta.degree}`,
      '',
      `By: ${meta.author || '[Author name]'}`,
      `Supervisor: ${meta.supervisor || '[Supervisor name]'}`,
      '',
      meta.year,
      '[pagebreak]',
      '# Abstract',
      abstract || '[Abstract]',
      '[pagebreak]',
      '# Table of Contents',
      ...chapters.map((c) => `- ${c.title}`),
      '- References',
    ];
    for (const chapter of chapters) {
      parts.push('[pagebreak]', `# ${chapter.title}`, chapter.body || '[Chapter text]');
    }
    parts.push('[pagebreak]', '# References', references || '[Reference list]');
    return parts.join('\n');
  }, [meta, abstract, chapters, references]);
  const fullText = useMemo(() => chapters.map((c) => `# ${c.title}\n${c.body || ''}`).join('\n\n'), [chapters]);
  const gate = useGate('export', 'thesis', textPrint(`${fullText}\n${references}`));
  const hints = useMemo(() => gateHints({ health: citationHealth(chapters, references, library), fullText, ...framePieces(fullText) }), [chapters, references, library, fullText]);

  const field = (label, key) => (
    <label className="block">
      <span className="muted text-[12px] font-bold">{label}</span>
      <input className="input mt-0.5" value={meta[key]}
        onChange={(e) => setMeta({ ...meta, [key]: e.target.value })} />
    </label>
  );

  return (
    <Page pick="paper" title="Thesis formatter" subtitle="Title page to references, out as Word">
      <Journey id="thesis" title="Thesis journey: step by step" titleAr="رحلة الرسالة خطوة بخطوة" steps={THESIS_STEPS}
        templates={THESIS_TEMPLATES} onTemplate={(t) => setChapters(applyThesisTemplate(t, chapters))} />
      <ThesisFormat format={thesisFormat} setFormat={(f) => {
        setThesisFormat(f);
        // The university the rules came from fills the cover, unless the person already named one.
        if (f?.kind === 'university' && !meta.university) setMeta({ ...meta, university: f.en });
      }} />
      <section className="card grid grid-cols-2 gap-3">
        {field('University', 'university')}
        {field('Faculty / institute', 'faculty')}
        {field('Degree (MSc, MD, PhD…)', 'degree')}
        {field('Year', 'year')}
        <div className="col-span-2">{field('Thesis title', 'title')}</div>
        {field('Author', 'author')}
        {field('Supervisor', 'supervisor')}
      </section>
      <section className="card space-y-3">
        <label className="block">
          <span className="text-sm font-bold">Abstract</span>
          <FromPaper paper={paper} value={abstract} set={setAbstract} pick="abstract" what="abstract" whatAr="الملخص" />
          <textarea className="input mt-1 min-h-[110px]" value={abstract}
            onChange={(e) => setAbstract(e.target.value)}
            placeholder="Background, objectives, methods, results, conclusion…" />
        </label>
        {chapters.map((chapter) => (
          <div key={chapter.id} className="rounded-2xl bg-slate-50 p-3">
            <div className="flex gap-2">
              <input className="input flex-1 font-bold" value={chapter.title}
                onChange={(e) => setChapters(chapters.map((c) => (c.id === chapter.id ? { ...c, title: e.target.value } : c)))} />
              <button className="btn-ghost px-2 text-red-500" aria-label="Remove chapter"
                onClick={() => setChapters(chapters.filter((c) => c.id !== chapter.id))}><Trash2 size={17} /></button>
            </div>
            <CiteTextarea
              chapter={chapter} library={library} references={references} setReferences={setReferences}
              collection={(chapterSources || {})[chapter.id] || ''}
              onBody={(body) => setChapters(chapters.map((c) => (c.id === chapter.id ? { ...c, body } : c)))}
            />
            <p className="muted mt-1 text-[12px] font-semibold">
              {chapter.body.trim() ? `${chapter.body.trim().split(/\s+/).length.toLocaleString()} words` : 'Empty'}
            </p>
            <ChapterPrompts chapter={chapter} />
            <ChapterSources chapter={chapter} library={library} />
          </div>
        ))}
        <button className="btn-soft w-full"
          onClick={() => setChapters([...chapters, { id: uid(), title: `Chapter ${chapters.length + 1}: `, body: '' }])}>
          <Plus size={17} /> Add chapter
        </button>
        <label className="block">
          <span className="text-sm font-bold">References</span>
          <FromPaper paper={paper} value={references} set={setReferences} pick="references" what="reference list" whatAr="قائمة المراجع" />
          <textarea className="input mt-1 min-h-[110px]" value={references}
            onChange={(e) => setReferences(e.target.value)}
            placeholder="One reference per line, in your university's style (build them in Citation studio)" />
        </label>
      </section>
      <EditAssist chapters={chapters} setChapters={setChapters} />
      <LitCoach chapters={chapters} />
      <PromptLibrary topic={meta.title || ''} />
      <RefsReport chapters={chapters} references={references} />
      <CitationHealthPanel chapters={chapters} references={references} setReferences={setReferences} library={library} />
      {(showGate || !gate.open) && <IntegrityGate stage="export" gate={gate} hints={hints} />}
      <section className="card space-y-2">
        <button className="btn-primary w-full"
          onClick={() => {
            if (gate.open) { setShowGate(true); return; }
            // With rules chosen, the file carries them: page setup, styles, numbering, page numbers.
            if (thesisFormat) {
              downloadThesisDocx({ meta, abstract, chapters, references, format: thesisFormat, title: meta.title || 'Thesis' }, 'thesis');
            } else {
              downloadDocx(documentText, 'thesis', meta.title || 'Thesis');
            }
          }}>
          <Download size={18} /> {gate.open ? `Confirm the integrity checklist first (${gate.done} of ${gate.total})` : 'Download thesis as Word (.docx)'}
        </button>
        {showGate && gate.open && <p className="muted text-[13px]">Confirm each line of the integrity checklist above, and the download opens.</p>}
        <div className="flex gap-2">
          <CopyButton text={documentText} label="Copy full text" />
          <button className="btn-soft min-h-[38px] px-3 text-sm" onClick={() => setPreview(!preview)}>
            {preview ? 'Hide' : 'Show'} structure preview
          </button>
        </div>
        {preview && (
          <pre className="max-h-96 overflow-auto whitespace-pre-wrap rounded-2xl bg-slate-50 p-3 text-[13px]">
            {documentText.slice(0, 4000)}
          </pre>
        )}
        <p className="muted text-[13px] leading-relaxed">
          {thesisFormat
            ? `Formatting: ${thesisFormat.kind === 'uploaded' ? `the format read from ${thesisFormat.en}` : `${thesisFormat.en} rules`} — ${appliedSummary(thesisFormat).join('; ')}.`
            : "Formatting: A4, justified text, styled headings, contents page. Choose your university above to apply its own rules, or upload an accepted thesis to copy its format."}
        </p>
      </section>
    </Page>
  );
}
