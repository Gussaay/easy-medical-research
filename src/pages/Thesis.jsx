import { useMemo, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { ChevronLeft, Download, FileText, FolderOpen } from 'lucide-react';
import ThesisFormat from '../components/ThesisFormat.jsx';
import { downloadThesisDocx } from '../lib/thesisDocx.js';
import { CopyButton } from '../components/ui.jsx';
import { downloadDocx } from '../lib/docx.js';
import { getStore, useStore } from '../lib/store.js';
import { paperOf, useFill } from '../lib/paper.js';
import { pickProject, usePick } from '../lib/pick.js';
import { projectForPath } from '../lib/projects.js';
import { ThesisScope, copyEarlierInto, declineEarlier, earlierThesis, offerEarlier, useThesisPart } from '../lib/thesisStore.js';
import { FromPaper } from '../components/FromPaper.jsx';
import Journey from '../components/Journey.jsx';
import { ChapterPrompts, LitCoach, RefsReport } from '../components/ThesisAids.jsx';
import EditAssist from '../components/EditAssist.jsx';
import PromptLibrary from '../components/PromptLibrary.jsx';
import { CitationHealthPanel, ChapterSources } from '../components/CiteTools.jsx';
import IntegrityGate, { textPrint, useGate } from '../components/IntegrityGate.jsx';
import { citationHealth } from '../lib/citationHealth.js';
import { framePieces, gateHints } from '../lib/integrityGates.js';
import { THESIS_STEPS, THESIS_TEMPLATES, applyThesisTemplate } from '../lib/journeys.js';
import { appliedSummary } from '../lib/thesisDocx.js';
import WritingWorkspace from '../components/WritingWorkspace.jsx';

// Writing the thesis: one page for the whole manuscript, the outline beside it,
// and a chip on every citation that opens the sentence of the paper behind it.
// The title page, the checks and the export sit under the page, folded away, so
// the writing is what the screen is for.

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

/** A folded section of the page: its heading, and what it holds. */
function Fold({ title, summary, children, open = false }) {
  return (
    <details open={open} className="card">
      <summary className="flex cursor-pointer list-none items-baseline justify-between gap-2">
        <span className="text-[15px] font-bold">{title}</span>
        {summary && <span className="text-[12px] text-slate-500">{summary}</span>}
      </summary>
      <div className="mt-3 space-y-3">{children}</div>
    </details>
  );
}

/**
 * The thesis of one project. The project is the one picked here, else the one the page was
 * opened from, else the one worked on last; with no project at all, the thesis stands alone.
 * Everything under it is drawn afresh when the project changes, so nothing carries over.
 */
export default function Thesis() {
  const { pathname, search } = useLocation();
  const [projects] = useStore('projects', []);
  const pick = usePick();
  const has = (id) => (projects || []).some((p) => p && p.id === id);
  const active = getStore('activeProject', null);
  const id = pick === '' ? ''
    : has(pick) ? pick
      : projectForPath(pathname, search)?.project.id || (has(active) ? active : projects[0]?.id || '');
  return (
    <ThesisScope.Provider value={id}>
      <ThesisPage key={id} project={(projects || []).find((p) => p && p.id === id) || null} projects={projects || []} />
    </ThesisScope.Provider>
  );
}

/** Which project this thesis belongs to, in plain sight, since each project has its own. */
function WhoseThesis({ project, projects }) {
  const earlier = earlierThesis();
  if (!projects.length) return null;
  return (
    <div className="flex flex-wrap items-center gap-2 rounded-[14px] border border-brand-100 bg-brand-50 px-3 py-2 text-[13px]" data-thesis-of={project?.id || ''}>
      <FolderOpen size={16} className="shrink-0 text-brand-700" aria-hidden="true" />
      <label htmlFor="thesis-of" className="shrink-0 font-semibold text-slate-700">Thesis of</label>
      <select id="thesis-of" className="input min-h-[40px] min-w-0 flex-1 py-1 text-[13px]" value={project?.id || ''} onChange={(e) => pickProject(e.target.value)}>
        {projects.map((p) => <option key={p.id} value={p.id}>{p.name || 'Untitled project'}</option>)}
        {(earlier || !project) && <option value="">{earlier ? 'Earlier text, in no project' : 'No project'}</option>}
      </select>
    </div>
  );
}

/** The thesis written before each project had its own: offered once, copied, never deleted. */
function EarlierThesis({ project }) {
  useStore('thesisEarlier', {}); // drawn again once it is copied or declined
  const earlier = offerEarlier(project?.id);
  if (!earlier) return null;
  return (
    <section className="rounded-[18px] border border-amber-300 bg-amber-50 p-3.5 text-[14px] leading-6 text-amber-950 dark:border-amber-700 dark:bg-amber-900/25 dark:text-amber-100" role="note" data-earlier-thesis="true">
      <p><b>You have thesis text that belongs to no project{earlier.title ? `: “${earlier.title}”` : ''} ({earlier.words.toLocaleString()} words).</b> Each project now has its own thesis. Is this text part of “{project.name}”?</p>
      <div className="mt-2 flex flex-wrap gap-2">
        <button type="button" className="btn-primary min-h-[44px] px-4 text-[14px]" onClick={() => copyEarlierInto(project.id)}>Yes, copy it here</button>
        <button type="button" className="btn-ghost min-h-[44px] px-3 text-[14px]" onClick={() => declineEarlier(project.id)}>No, another study</button>
      </div>
    </section>
  );
}

function ThesisPage({ project, projects }) {
  const navigate = useNavigate();
  const [savedMeta, setMeta] = useThesisPart('thesisMeta', META_DEFAULTS);
  const [savedAbstract, setAbstract] = useThesisPart('thesisAbstract', '');
  const [savedChapters, setChapters] = useThesisPart('thesisChapters', defaultChapters());
  const [savedReferences, setReferences] = useThesisPart('thesisReferences', '');
  // The university rules or uploaded template the person chose, or null for the app default.
  const [thesisFormat, setThesisFormat] = useThesisPart('thesisFormat', null);
  // A new device can receive an empty (null) value from the account; the page then starts
  // from the defaults instead of stopping with an error.
  const meta = savedMeta && typeof savedMeta === 'object' ? { ...META_DEFAULTS, ...savedMeta } : META_DEFAULTS;
  const abstract = typeof savedAbstract === 'string' ? savedAbstract : '';
  const chapters = Array.isArray(savedChapters) ? savedChapters.filter((c) => c && typeof c === 'object') : defaultChapters();
  const references = typeof savedReferences === 'string' ? savedReferences : '';
  // Where each chapter stands with a supervisor, and the passage kept with each citation.
  const [savedApprovals, setApprovals] = useThesisPart('thesisApprovals', {});
  const approvals = savedApprovals && typeof savedApprovals === 'object' && !Array.isArray(savedApprovals) ? savedApprovals : {};
  const [savedSupport, setSupport] = useThesisPart('thesisCiteSupport', {});
  const support = savedSupport && typeof savedSupport === 'object' && !Array.isArray(savedSupport) ? savedSupport : {};
  // The paper of this same project fills the abstract and the references while they are empty.
  const [docs] = useStore('manuscripts', []);
  const paper = useMemo(() => paperOf(project), [project, docs]); // eslint-disable-line react-hooks/exhaustive-deps
  useFill(paper, abstract, setAbstract, 'abstract');
  useFill(paper, references, setReferences, 'references');
  const [preview, setPreview] = useState(false);
  const [savedLibrary] = useStore('library', []);
  const library = Array.isArray(savedLibrary) ? savedLibrary.filter((p) => p && typeof p === 'object') : [];
  const [chapterSources] = useThesisPart('thesisChapterSources', {});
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
  const gate = useGate('export', project ? `thesis:${project.id}` : 'thesis', textPrint(`${fullText}\n${references}`));
  const hints = useMemo(() => gateHints({ health: citationHealth(chapters, references, library), fullText, ...framePieces(fullText) }), [chapters, references, library, fullText]);

  const field = (label, key) => (
    <label className="block">
      <span className="muted text-[12px] font-bold">{label}</span>
      <input className="input mt-0.5" value={meta[key]}
        onChange={(e) => setMeta({ ...meta, [key]: e.target.value })} />
    </label>
  );

  const exportWord = () => {
    if (gate.open) { setShowGate(true); return; }
    // With rules chosen, the file carries them: page setup, styles, numbering, page numbers.
    if (thesisFormat) {
      downloadThesisDocx({ meta, abstract, chapters, references, format: thesisFormat, title: meta.title || 'Thesis' }, 'thesis');
    } else {
      downloadDocx(documentText, 'thesis', meta.title || 'Thesis');
    }
  };

  return (
    <div className="mx-auto min-h-screen max-w-6xl pb-28">
      <header className="pt-safe sticky top-0 z-20 border-b border-line/70 bg-paper/95 backdrop-blur">
        <div className="flex min-h-[60px] items-center gap-2 px-3">
          <button type="button" onClick={() => navigate(project ? `/project/${project.id}` : '/tools')} aria-label={project ? `Back to ${project.name}` : 'Back to Tools'} className="-ms-1 flex h-11 w-11 items-center justify-center rounded-full text-brand-800 hover:bg-brand-100">
            <ChevronLeft size={20} aria-hidden="true" />
          </button>
          <div className="min-w-0 flex-1">
            <h1 className="truncate text-[19px] font-semibold leading-[26px]">Thesis formatter</h1>
            <p className="truncate text-[12px] leading-4 text-slate-500">{meta.title || project?.name || 'Your thesis'} · the whole manuscript on one page</p>
          </div>
          <button type="button" onClick={exportWord} className="btn-primary inline-flex min-h-[40px] items-center gap-1.5 px-3 text-[13px]">
            <Download size={15} aria-hidden="true" /> Word
          </button>
        </div>
      </header>

      <main className="space-y-3 px-3 pt-3">
        <WhoseThesis project={project} projects={projects} />
        <EarlierThesis project={project} />

        <WritingWorkspace
          abstract={abstract} setAbstract={setAbstract}
          chapters={chapters} setChapters={setChapters}
          references={references} setReferences={setReferences}
          library={library}
          approvals={approvals} setApprovals={setApprovals}
          support={support} setSupport={setSupport}
        />

        <Fold title="Thesis details and format" summary={thesisFormat ? (thesisFormat.kind === 'uploaded' ? `format from ${thesisFormat.en}` : `${thesisFormat.en} rules`) : 'A4, default format'}>
          <ThesisFormat format={thesisFormat} setFormat={(f) => {
            setThesisFormat(f);
            // The university the rules came from fills the cover, unless the person already named one.
            if (f?.kind === 'university' && !meta.university) setMeta({ ...meta, university: f.en });
          }} />
          <Journey id={project ? `thesis:${project.id}` : 'thesis'} title="Thesis journey: step by step" titleAr="رحلة الرسالة خطوة بخطوة" steps={THESIS_STEPS}
            templates={THESIS_TEMPLATES} onTemplate={(t) => setChapters(applyThesisTemplate(t, chapters))} />
          <div className="grid grid-cols-2 gap-3">
            {field('University', 'university')}
            {field('Faculty / institute', 'faculty')}
            {field('Degree (MSc, MD, PhD…)', 'degree')}
            {field('Year', 'year')}
            <div className="col-span-2">{field('Thesis title', 'title')}</div>
            {field('Author', 'author')}
            {field('Supervisor', 'supervisor')}
          </div>
          <FromPaper paper={paper} value={references} set={setReferences} pick="references" what="reference list" whatAr="قائمة المراجع" />
        </Fold>

        <Fold title="Checks and help" summary={`${citationHealth(chapters, references, library).fix} to fix · ${citationHealth(chapters, references, library).look} to look at`}>
          <RefsReport chapters={chapters} references={references} />
          <CitationHealthPanel chapters={chapters} references={references} setReferences={setReferences} library={library} />
          {chapters.map((chapter) => (
            <details key={chapter.id} className="rounded-xl border border-line p-2.5">
              <summary className="cursor-pointer text-[13px] font-bold" dir="auto">{chapter.title || 'Untitled chapter'}</summary>
              <div className="mt-2 space-y-2">
                <ChapterPrompts chapter={chapter} />
                <ChapterSources chapter={chapter} library={library} collection={(chapterSources || {})[chapter.id] || ''} />
              </div>
            </details>
          ))}
          <EditAssist chapters={chapters} setChapters={setChapters} />
          <LitCoach chapters={chapters} />
          <PromptLibrary topic={meta.title || ''} />
        </Fold>

        <Fold title="Export" summary={gate.open ? `checklist ${gate.done} of ${gate.total}` : 'ready'}>
          {(showGate || !gate.open) && <IntegrityGate stage="export" gate={gate} hints={hints} />}
          <button type="button" onClick={exportWord} className="btn-primary w-full">
            <Download size={18} aria-hidden="true" /> {gate.open ? `Confirm the integrity checklist first (${gate.done} of ${gate.total})` : 'Download thesis as Word (.docx)'}
          </button>
          {showGate && gate.open && <p className="muted text-[13px]">Confirm each line of the integrity checklist above, and the download opens.</p>}
          <div className="flex gap-2">
            <CopyButton text={documentText} label="Copy full text" />
            <button type="button" className="btn-soft min-h-[38px] px-3 text-sm" onClick={() => setPreview(!preview)}>
              <FileText size={15} className="me-1 inline" aria-hidden="true" /> {preview ? 'Hide' : 'Show'} structure preview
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
              : 'Formatting: A4, justified text, styled headings, contents page. Choose your university above to apply its own rules, or upload an accepted thesis to copy its format.'}
          </p>
        </Fold>
      </main>
    </div>
  );
}
