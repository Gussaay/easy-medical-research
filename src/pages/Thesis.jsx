import { useEffect, useMemo, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { ChevronLeft, Download, FileText, FolderOpen, ListChecks } from 'lucide-react';
import ThesisFormat from '../components/ThesisFormat.jsx';
import { downloadThesisDocx } from '../lib/thesisDocx.js';
import { CopyButton } from '../components/ui.jsx';
import { downloadDocx } from '../lib/docx.js';
import { getStore, useStore } from '../lib/store.js';
import { usePick } from '../lib/pick.js';
import { resolveScope } from '../lib/projectscope.js';
import { useProjectChoice } from '../components/ProjectPick.jsx';
import { originProjectId } from '../lib/projects.js';
import { ThesisScope, copyEarlierInto, declineEarlier, earlierThesis, offerEarlier, useThesisPart } from '../lib/thesisStore.js';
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
import { MIN_TO_CHECK, addKept, chaptersToDocument, documentParts, dropKept, keptChapters, writeAbstract, writeChapters, writeReferences } from '../lib/onedoc.js';
import { ensureDoc, getDoc, saveDoc, useDoc } from '../lib/manudoc.js';
import { changeCount, docText } from '../lib/tracked.js';
import { docFile } from '../lib/figurefiles.js';
import { saveToDevice } from '../lib/saveFile.js';
import { hasKey } from '../lib/ai.js';
import { startReview } from '../lib/reviewrunner.js';
import { isFigure } from '../lib/figures.js';
import { countWords } from '../lib/checkcount.js';
import { useOneCheck } from '../lib/useOneCheck.js';
import WritingWorkspace from '../components/WritingWorkspace.jsx';
import { LAYOUTS, changeLayout, fillEmpty, seedPaper } from '../lib/paperseed.js';
import { papersOf } from '../lib/proposalchain.js';
import { filesFor, openFirst } from '../lib/projectdata.js';
import { normalizeDataset } from '../lib/datacollection.js';
import { useRoles } from '../lib/useRoles.js';

// The project's document, chapter by chapter: one page for the whole text, the outline beside
// it, and a chip on every citation that opens the sentence of the paper behind it. When the
// project has an uploaded paper, this page reads and edits that same paper (lib/onedoc.js).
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
  const [active] = useStore('activeProject', null);
  const selected = resolveScope({ pathname, search, projects, picked: pick, origin: originProjectId(pathname, search), active, first: true });
  const id = selected.project?.id || '';
  return (
    <ThesisScope.Provider value={id}>
      <ThesisPage key={id} project={(projects || []).find((p) => p && p.id === id) || null} projects={projects || []} />
    </ThesisScope.Provider>
  );
}

/** Which project this document belongs to, in plain sight, since each project has its own. */
function WhoseThesis({ project, projects }) {
  const earlier = earlierThesis();
  const choose = useProjectChoice();
  if (!projects.length) return null;
  return (
    <div className="flex flex-wrap items-center gap-2 rounded-[14px] border border-brand-100 bg-brand-50 px-3 py-2 text-[13px]" data-thesis-of={project?.id || ''}>
      <FolderOpen size={16} className="shrink-0 text-brand-700" aria-hidden="true" />
      <label htmlFor="thesis-of" className="shrink-0 font-semibold text-slate-700">Document of</label>
      <select id="thesis-of" className="input min-h-[40px] min-w-0 flex-1 py-1 text-[13px]" value={project?.id || ''} onChange={(e) => choose(e.target.value)}>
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
    <section className="rounded-[18px] border border-amber-300 bg-amber-50 p-3.5 text-[14px] leading-6 text-amber-900 dark:border-amber-700 dark:bg-amber-900/25 dark:text-amber-100" role="note" data-earlier-thesis="true">
      <p><b>You have thesis text that belongs to no project{earlier.title ? `: “${earlier.title}”` : ''} ({earlier.words.toLocaleString()} words).</b> Each project now has its own thesis. Is this text part of “{project.name}”?</p>
      <div className="mt-2 flex flex-wrap gap-2">
        <button type="button" className="btn-primary min-h-[44px] px-4 text-[14px]" onClick={() => copyEarlierInto(project.id)}>Yes, copy it here</button>
        <button type="button" className="btn-ghost min-h-[44px] px-3 text-[14px]" onClick={() => declineEarlier(project.id)}>No, another study</button>
      </div>
    </section>
  );
}

/**
 * Chapters once written on this page for a project whose document is a paper. They are kept,
 * can be added to the document, and are deleted only when the author says so.
 */
function KeptChapters({ project, doc }) {
  const [gone, setGone] = useState(false);
  const [sure, setSure] = useState(false);
  const kept = useMemo(() => (gone ? null : keptChapters(project.id, doc)), [gone, project.id, doc]);
  if (!kept) return null;
  const more = kept.missing.length;
  return (
    <section className="rounded-[18px] border border-amber-300 bg-amber-50 p-3.5 text-[14px] leading-6 text-amber-900 dark:border-amber-700 dark:bg-amber-900/25 dark:text-amber-100" role="note" data-kept-chapters={kept.missingWords}>
      {more
        ? <p><b>This project had two texts.</b> {project.manuscript.inApp ? 'The text that was checked is now the document.' : 'The uploaded file is now the document.'} You also wrote {kept.missingWords.toLocaleString()} words here that are not in it, in: {kept.missing.map((m) => m.title || 'Untitled chapter').join('; ')}.</p>
        : <p>All the text you wrote here before is in the document. An older copy ({kept.words.toLocaleString()} words) is still kept.</p>}
      <div className="mt-2 flex flex-wrap gap-2">
        {more > 0 && <button type="button" className="btn-primary min-h-[44px] px-4 text-[14px]" onClick={() => saveDoc(project.id, addKept(getDoc(project.id, project.manuscript.name), kept.missing), { label: 'Added the chapters written in the app' })}>Add it to the document</button>}
        <button type="button" className="btn-ghost min-h-[44px] px-3 text-[14px]" onClick={() => { if (!sure) { setSure(true); return; } dropKept(project.id); setGone(true); }}>
          {sure ? 'Yes, delete it for good' : more ? 'Delete that text' : 'Delete the old copy'}
        </button>
        {sure && <button type="button" className="btn-ghost min-h-[44px] px-3 text-[14px]" onClick={() => setSure(false)}>Keep it</button>}
      </div>
    </section>
  );
}

/**
 * A document with nothing in it yet, in a project that has a proposal or data: the draft is made from
 * them in one tap. Only empty parts are filled, and what only the author knows is left in [brackets].
 */
function StartFrom({ project, layout, setLayout, now, onFill }) {
  const [proposals] = useStore('proposals', []);
  const [datasets] = useStore('datasets', []);
  const [projects] = useStore('projects', []);
  const [library] = useStore('library', []);
  const proposal = useMemo(() => (proposals || []).find((p) => p && p.projectId === project.id && (p.chain || Object.values(p.sections || {}).some((x) => String(x || '').trim()))) || null, [proposals, project.id]);
  const dataset = useMemo(() => {
    const mine = filesFor(project.id, datasets, projects).mine.filter((d) => d.id === project.dataId || d.projectId === project.id);
    const d = openFirst(mine, project.dataId || '');
    return d?.records?.length ? normalizeDataset(d) : null;
  }, [datasets, projects, project.id, project.dataId]);
  const [roles] = useRoles(dataset);
  const [done, setDone] = useState(null);
  const empty = now.chapters.filter((c) => !String(c.body || '').trim()).length;
  if (done) {
    return (
      <section className="card space-y-1.5" role="status" data-seeded="true">
        <p className="text-[14px] font-bold">Your first draft is below: {done.join(', ')}.</p>
        <p className="muted text-[13px] leading-5">{dataset ? 'The background and methods come from your proposal, told as done because your data are in. Change anything that was done in another way. The results are written from your data.' : 'The background and methods are your proposal\'s own words, so they still say what “will be” done. Change them to what you did.'} Fill what is in [brackets].</p>
      </section>
    );
  }
  if ((!proposal && !(dataset && roles.outcome)) || !empty) return null;
  const has = [proposal && 'the background, methods and references of your proposal', dataset && roles.outcome && `the results of your data (${dataset.records.length} records)`].filter(Boolean);
  return (
    <section className="card space-y-3" data-start-from="true">
      <h2 className="text-[16px] font-bold">Start from what this project has</h2>
      <p className="text-[14px] leading-6">The {empty === now.chapters.length ? 'empty document' : `${empty} empty ${empty === 1 ? 'part' : 'parts'}`} can be filled with {has.join(' and ')}. Nothing you wrote is changed, and no AI is used.</p>
      <div className="flex flex-wrap gap-2" role="group" aria-label="Shape of the document">
        {Object.entries(LAYOUTS).map(([id, l]) => (
          <button key={id} type="button" aria-pressed={layout === id} onClick={() => setLayout(id)} className={`chip min-h-[40px] ${layout === id ? 'bg-brand-700 text-white' : 'bg-slate-100 text-slate-600'}`}>{l.name}</button>
        ))}
      </div>
      <button type="button" className="btn-primary min-h-[48px] w-full" onClick={() => {
        const seed = seedPaper({ proposal, dataset, roles, papers: proposal ? papersOf(proposal, library) : [], layout });
        setDone(onFill(seed));
      }}>Make the first draft</button>
    </section>
  );
}

function ThesisPage({ project, projects }) {
  const navigate = useNavigate();
  const [savedMeta, setMeta] = useThesisPart('thesisMeta', META_DEFAULTS);
  const [savedAbstract, setOwnAbstract] = useThesisPart('thesisAbstract', '');
  // A paper or a thesis: as chosen here; until then the chapters of a thesis, as before.
  const layout = LAYOUTS[savedMeta?.layout] ? savedMeta.layout : 'thesis';
  const article = layout === 'article';
  const [savedChapters, setOwnChapters] = useThesisPart('thesisChapters', defaultChapters());
  const [savedReferences, setOwnReferences] = useThesisPart('thesisReferences', '');
  // One document per project: with a paper in the project, that paper is what this page shows and edits.
  const uploaded = Boolean(project?.manuscript?.analysis);
  const doc = useDoc(uploaded ? project.id : '');
  useEffect(() => { if (uploaded && !doc) ensureDoc(project.id, project.manuscript.name || ''); }, [uploaded, Boolean(doc)]); // eslint-disable-line react-hooks/exhaustive-deps
  const fromDoc = uploaded && Boolean(doc);
  const read = useMemo(() => (fromDoc ? documentParts(doc) : null), [fromDoc, doc]);
  const edit = (write, label) => (value) => saveDoc(project.id, write(getDoc(project.id, project.manuscript.name), value), { label });
  const setAbstract = fromDoc ? edit(writeAbstract, 'Abstract edited') : setOwnAbstract;
  const setChapters = fromDoc ? edit(writeChapters, 'Chapter edited') : setOwnChapters;
  const setReferences = fromDoc ? edit(writeReferences, 'Reference list edited') : setOwnReferences;
  // The university rules or uploaded template the person chose, or null for the app default.
  const [thesisFormat, setThesisFormat] = useThesisPart('thesisFormat', null);
  // A new device can receive an empty (null) value from the account; the page then starts
  // from the defaults instead of stopping with an error.
  const meta = savedMeta && typeof savedMeta === 'object' ? { ...META_DEFAULTS, ...savedMeta } : META_DEFAULTS;
  const abstract = read ? read.abstract : typeof savedAbstract === 'string' ? savedAbstract : '';
  const chapters = read ? read.chapters : Array.isArray(savedChapters) ? savedChapters.filter((c) => c && typeof c === 'object') : defaultChapters();
  const references = read ? read.references : typeof savedReferences === 'string' ? savedReferences : '';
  // Where each chapter stands with a supervisor, and the passage kept with each citation.
  const [savedApprovals, setApprovals] = useThesisPart('thesisApprovals', {});
  const approvals = savedApprovals && typeof savedApprovals === 'object' && !Array.isArray(savedApprovals) ? savedApprovals : {};
  const [savedSupport, setSupport] = useThesisPart('thesisCiteSupport', {});
  const support = savedSupport && typeof savedSupport === 'object' && !Array.isArray(savedSupport) ? savedSupport : {};
  const [preview, setPreview] = useState(false);
  const [savedLibrary] = useStore('library', []);
  const library = Array.isArray(savedLibrary) ? savedLibrary.filter((p) => p && typeof p === 'object') : [];
  const [chapterSources] = useThesisPart('thesisChapterSources', {});
  const [showGate, setShowGate] = useState(false);

  // The title the paper itself has, until one is typed for the title page.
  const title = meta.title || (fromDoc ? project.manuscript.analysis?.facts?.title || '' : '');
  const figureCount = chapters.reduce((n, c) => n + String(c.body || '').split('\n').filter((l) => isFigure(l.trim())).length, 0);
  const noFigures = figureCount ? chapters.map((c) => ({ ...c, body: String(c.body || '').split('\n').filter((l) => !isFigure(l.trim())).join('\n') })) : chapters;
  const waiting = fromDoc ? changeCount(doc) : 0;
  const words = useMemo(() => [abstract, ...chapters.map((c) => c.body || '')].join(' ').split(/\s+/).filter(Boolean).length, [abstract, chapters]);
  // The same count as the check itself, kept up to date while the text is edited here.
  const check = useOneCheck(fromDoc ? project : null);
  const [checkError, setCheckError] = useState('');
  const checkIt = () => {
    try {
      chaptersToDocument(project);
      if (hasKey()) startReview(project.id, { fresh: true, name: project.manuscript?.name || '' });
      navigate(`/project/${project.id}?stage=write`);
    } catch (e) { setCheckError(e.message || String(e)); }
  };

  const setLayout = (id) => {
    if (id === layout) return;
    setMeta({ ...meta, layout: id });
    // The document of an uploaded paper keeps its own parts; only its title page and rules follow.
    if (!fromDoc) setOwnChapters(changeLayout(id, chapters));
  };
  const fill = (seed) => {
    const next = fillEmpty({ abstract, chapters, references, title: meta.title }, seed);
    setOwnAbstract(next.abstract); setOwnChapters(next.chapters); setOwnReferences(next.references);
    if (next.title && !meta.title) setMeta({ ...meta, layout, title: next.title });
    return next.filled;
  };

  const documentText = useMemo(() => {
    if (fromDoc) return docText(doc);
    if (article) {
      return [`# ${title || '[Title of the paper]'}`, '', meta.author || '[Authors]', meta.faculty || meta.university ? [meta.faculty, meta.university].filter(Boolean).join(', ') : '[Where the authors work]', '',
        '# Abstract', '', abstract || '[Abstract]', '', ...chapters.flatMap((c) => [`# ${c.title}`, '', c.body || '[Text]', '']), '# References', '', references || '[Reference list]'].join('\n');
    }
    const parts = [
      `# ${meta.university || '[University]'}`,
      `## ${meta.faculty || '[Faculty]'}`,
      '',
      `# ${title || '[Thesis title]'}`,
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
  }, [meta, title, abstract, chapters, references, fromDoc, doc, article]);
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
    // Without them, an uploaded Word file goes out in its own layout.
    if (fromDoc && !thesisFormat) {
      const name = String(project.manuscript.name || project.name || 'document').replace(/\.(pdf|docx|txt|md)$/i, '');
      docFile(project.id, doc, { clean: true, title: name }).then((blob) => saveToDevice(blob, `${name} clean.docx`));
    } else if (thesisFormat && !(article && !fromDoc)) {
      downloadThesisDocx({ meta: title === meta.title ? meta : { ...meta, title }, abstract, chapters: noFigures, references, format: thesisFormat, title: title || 'Thesis' }, 'thesis');
    } else {
      downloadDocx(documentText, article ? 'paper' : 'thesis', meta.title || (article ? 'Paper' : 'Thesis'));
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
            <h1 className="truncate text-[19px] font-semibold leading-[26px]">My document</h1>
            <p className="truncate text-[12px] leading-4 text-slate-500">{title || project?.name || 'Your thesis or paper'} · every chapter on one page</p>
          </div>
          <button type="button" onClick={exportWord} className="btn-primary inline-flex min-h-[40px] items-center gap-1.5 px-3 text-[13px]">
            <Download size={15} aria-hidden="true" /> Word
          </button>
        </div>
      </header>

      <main className="space-y-3 px-3 pt-3">
        <WhoseThesis project={project} projects={projects} />
        <EarlierThesis project={project} />
        {fromDoc && <KeptChapters key={project.id} project={project} doc={doc} />}
        {fromDoc && (
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 px-1 text-[13px] leading-5 text-slate-600" data-one-document="true">
            <span className="min-w-0 flex-1">{project.manuscript.inApp ? 'This is the project’s one document. The checks read this same text.' : <>This is the document you uploaded, <b dir="auto">{project.manuscript.name}</b>.</>}{waiting ? ` ${waiting} tracked ${waiting === 1 ? 'change waits' : 'changes wait'} for you.` : ' Your edits are tracked.'}{read.hidden.length ? ' Its cover and contents pages are kept as they are.' : ''}</span>
            <Link to={`/project/${project.id}?stage=write&open=readiness`} data-check-count={check?.open} className="inline-flex min-h-[44px] items-center font-semibold text-brand-800 underline">Check my document{check ? `: ${countWords(check).en}` : ''}</Link>
          </div>
        )}

        {project && !fromDoc && <StartFrom key={`from-${project.id}`} project={project} layout={layout} setLayout={setLayout} now={{ chapters }} onFill={fill} />}

        <WritingWorkspace
          article={article}
          abstract={abstract} setAbstract={setAbstract}
          chapters={chapters} setChapters={setChapters}
          references={references} setReferences={setReferences}
          library={library}
          approvals={approvals} setApprovals={setApprovals}
          support={support} setSupport={setSupport}
        />

        {project && !uploaded && words > 0 && (
          <section className="card space-y-2" data-check-document="true">
            <h2 className="flex items-center gap-2 text-[16px] font-bold"><ListChecks size={18} className="text-brand-800" aria-hidden="true" /> Check my document</h2>
            <p className="text-[14px] leading-6">References, language and results, chapter by chapter. You keep writing in this same document, and every fix is shown before it goes in.</p>
            <button type="button" onClick={checkIt} disabled={words < MIN_TO_CHECK} className="btn-primary min-h-[48px] w-full disabled:opacity-50">
              {words < MIN_TO_CHECK ? `Write ${MIN_TO_CHECK - words} more words to check it` : 'Check my document'}
            </button>
            {checkError && <p className="text-[13px] text-red-700" role="alert">{checkError}</p>}
          </section>
        )}

        <Fold title="Title page and format" summary={article && !fromDoc ? 'journal article' : thesisFormat ? (thesisFormat.kind === 'uploaded' ? `format from ${thesisFormat.en}` : `${thesisFormat.en} rules`) : fromDoc ? 'as in your file' : 'A4, default format'}>
          <div className="flex flex-wrap gap-2" role="group" aria-label="Paper or thesis">
            {Object.entries(LAYOUTS).map(([id, l]) => (
              <button key={id} type="button" aria-pressed={layout === id} onClick={() => setLayout(id)} className={`chip min-h-[40px] ${layout === id ? 'bg-brand-700 text-white' : 'bg-slate-100 text-slate-600'}`}>{l.name}</button>
            ))}
          </div>
          {article && <p className="muted text-[13px] leading-5">A journal has its own rules. Choose the journal in Publish, and its limits and headings are checked there.</p>}
          {!article && <ThesisFormat format={thesisFormat} setFormat={(f) => {
            setThesisFormat(f);
            // The university the rules came from fills the cover, unless the person already named one.
            if (f?.kind === 'university' && !meta.university) setMeta({ ...meta, university: f.en });
          }} />}
          {!article && <Journey id={project ? `thesis:${project.id}` : 'thesis'} title="Thesis journey: step by step" titleAr="رحلة الرسالة خطوة بخطوة" steps={THESIS_STEPS}
            templates={THESIS_TEMPLATES} onTemplate={(t) => setChapters(applyThesisTemplate(t, chapters))} />}
          <div className="grid grid-cols-2 gap-3">
            {field('University', 'university')}
            {field('Faculty / institute', 'faculty')}
            {!article && field('Degree (MSc, MD, PhD…)', 'degree')}
            {!article && field('Year', 'year')}
            <div className="col-span-2">{field(article ? 'Title of the paper' : 'Thesis title', 'title')}</div>
            {field(article ? 'Authors, in order' : 'Author', 'author')}
            {!article && field('Supervisor', 'supervisor')}
          </div>
        </Fold>

        <Fold title="Citations and writing help" summary="citations, chapter by chapter, and writing help">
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
          <EditAssist key={project?.id || 'standalone'} projectId={project?.id || ''} chapters={chapters} setChapters={setChapters} />
          <LitCoach chapters={chapters} />
          <PromptLibrary topic={meta.title || ''} />
        </Fold>

        <Fold title="Export" summary={gate.open ? `checklist ${gate.done} of ${gate.total}` : 'ready'}>
          {(showGate || !gate.open) && <IntegrityGate stage="export" gate={gate} hints={hints} />}
          <button type="button" onClick={exportWord} className="btn-primary w-full">
            <Download size={18} aria-hidden="true" /> {gate.open ? `Confirm the integrity checklist first (${gate.done} of ${gate.total})` : 'Download as Word (.docx)'}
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
            {article && !fromDoc ? 'Formatting: A4, styled headings, real tables, the reference list at the end.' : thesisFormat
              ? `Formatting: ${thesisFormat.kind === 'uploaded' ? `the format read from ${thesisFormat.en}` : `${thesisFormat.en} rules`} — ${appliedSummary(thesisFormat).join('; ')}.`
              : fromDoc ? 'Formatting: as in the file you uploaded. Choose your university above to put its rules on the text instead.' : 'Formatting: A4, justified text, styled headings, contents page. Choose your university above to apply its own rules, or upload an accepted thesis to copy its format.'}
          </p>
          {thesisFormat && figureCount > 0 && <p className="text-[13px] font-semibold text-amber-800">{figureCount} {figureCount === 1 ? 'figure is' : 'figures are'} not carried into this format yet. {figureCount === 1 ? 'It is' : 'They are'} in the download with your own layout.</p>}
        </Fold>
      </main>
    </div>
  );
}
