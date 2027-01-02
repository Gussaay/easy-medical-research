import { explicitScope } from '../lib/projectscope.js';
import { workflowToolUrl } from '../lib/workflowNavigation.js';
import { useEffect, useMemo, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { BookOpenCheck, ClipboardList, FileDown, LayoutList, FileUp, FolderPlus, HardDrive, ListTree, Loader2, MessagesSquare, MoreHorizontal, Network, Quote, Search, ShieldAlert, SlidersHorizontal, Wand2, Sparkles, Swords, Table2, Trash2, Upload, Users, Scale } from 'lucide-react';
import { Page, PaperCard, CopyButton, AiText, ErrorNote, ListenButton, NeedKeyNote, Sheet, Feature, FeatureList, Info, authorLine } from '../components/ui.jsx';
import { getStore, setStore, useStore, uid } from '../lib/store.js';
import { askLibrary, contradictions, evidenceTable, literatureReview, reviewOutline, verifyAgainstSources, hasKey } from '../lib/ai.js';
import { checkRetractionsAndAccess, citationNetwork } from '../lib/sources.js';
import { CitationStance } from '../components/CitationStance.jsx';
import { backupLibrary, restoreLibrary } from '../lib/idb.js';
import { embedTexts, cosine } from '../lib/embeddings.js';
import { FORMAT_NAMES, importFormat, parseImport } from '../lib/importers.js';
import { copyLinks, copySummary, findOpenCopies } from '../lib/openAccess.js';
import { mapZoteroItems, newPapersOnly, zoteroCollections, zoteroItems, zoteroWhoAmI } from '../lib/zotero.js';
import { bibtex } from '../lib/citations.js';
import { STYLES } from '../lib/citations.js';
import { JournalClubSection } from '../components/round2b.jsx';
import { CITE_FLAG_TEXT, citeCheck, recheckReference } from '../lib/refs.js';
import { VerdictProvenance } from '../components/Provenance.jsx';
import { keptVerdictWords } from '../lib/shared.js';
import { useArabic } from '../lib/lang.js';
import { cleanTags, duplicateGroups, issueText, mergeDuplicates, needsReview, recordIssues, uniqueWorks } from '../lib/recordQuality.js';
import { countPapers } from '../lib/plural.js';
import { flagsFor, listSummary, summaryLine } from '../lib/refFlags.js';
import { deleteProject, updateProject } from '../lib/projects.js';
import SectionBuilder from '../components/SectionBuilder.jsx';

// Records to look at: details that look broken, or not yet matched to their source record.
const flagged = (p) => needsReview(p) || citeCheck(p).flags.length > 0;

// A paper that came from a project's reference list carries the verdict of its last check
// and the day it was made, so the Library can say when it was checked and let it be checked
// again here (developer review, 17 Dec 2026).
const REF_STATE = {
  verified: ['Verified', 'موثّق'], 'partially-verified': ['Partly verified', 'موثّق جزئيًا'],
  mismatch: ['Details differ', 'تفاصيل مختلفة'], 'no-index-record': ['Not found', 'غير موجود'],
  'could-not-check': ['Could not check', 'تعذّر الفحص'],
};
const isReference = (p) => Boolean(p?.refState) || String(p?.id || '').startsWith('ref:');
const refStateName = (p) => (REF_STATE[p?.refState] || ['', '']);
const keptVerdictLine = (p) => keptVerdictWords({ checkedAt: p?.refCheckedAt });

export default function Library() {
  const libArabic = useArabic();
  const LIBL = (en, ar) => (libArabic ? ar : en);
  const navigate = useNavigate();
  const { pathname, search } = useLocation();
  const scope = explicitScope(pathname, search);
  const [library, setLibrary] = useStore('library', []);
  const [projects, setProjects] = useStore('projects', []);
  const [settings] = useStore('settings', {});
  // Each project's papers and references are kept apart (owner, 2026-12-16): the library opens on
  // the project you are working in, or on your own saved papers, never on everything mixed together.
  const [activeProject, setActiveProject] = useState(() => {
    const current = scope ? scope.id : getStore('activeProject', null);
    return getStore('projects', []).some((p) => p.id === current) ? current : 'none';
  });
  const [newProject, setNewProject] = useState('');
  const [selected, setSelected] = useState(new Set());
  const [sureDelete, setSureDelete] = useState(false);
  const [topic, setTopic] = useState('');
  const [output, setOutput] = useState('');
  const [outputTitle, setOutputTitle] = useState('');
  const [busy, setBusy] = useState('');
  const [question, setQuestion] = useState('');
  const [importText, setImportText] = useState('');
  const [importNote, setImportNote] = useState('');
  const [copies, setCopies] = useState(null);
  const [copyProgress, setCopyProgress] = useState('');
  const [tagFilter, setTagFilter] = useState('');
  const [network, setNetwork] = useState(null);
  const [searchText, setSearchText] = useState('');
  const [semanticIds, setSemanticIds] = useState(null);
  const [reviewOnly, setReviewOnly] = useState(false);
  // Sort (testers on 1.0.68): newest saved first, by title, or by year. A search keeps its own order, best match first.
  const [sortBy, setSortBy] = useState('newest');
  const [error, setError] = useState('');
  useEffect(()=>{if(scope){setActiveProject(scope.id||'none');setSelected(new Set());setSemanticIds(null);setOutput('');setNetwork(null);}},[scope?.id]);

  const allTags = useMemo(
    () => cleanTags(library.flatMap((p) => p.tags || [])).sort((a, b) => a.localeCompare(b)),
    [library],
  );
  // Each record is counted in exactly one folder: its project, My saved papers, or (when its project
  // was deleted on another device) From deleted projects, so the folder counts add up to the copies (v1.0.59 report).
  const known = useMemo(() => new Set(projects.map((p) => p.id)), [projects]);
  const folderOf = (p) => (!p.projectId ? null : known.has(p.projectId) ? p.projectId : 'gone');
  const visible = useMemo(() => {
    let list = library.filter((p) =>
      (activeProject === 'all' || folderOf(p) === (activeProject === 'none' ? null : activeProject))
      && (!tagFilter || (p.tags || []).some((t) => String(t).replace(/^#+/, '').trim().toLowerCase() === tagFilter.toLowerCase()))
      && (!reviewOnly || flagged(p)));
    if (semanticIds) {
      const rank = new Map(semanticIds.map((id, i) => [id, i]));
      list = list.filter((p) => rank.has(p.id)).sort((a, b) => rank.get(a.id) - rank.get(b.id));
    } else if (searchText.trim()) {
      const terms = searchText.toLowerCase().split(/\s+/).filter(Boolean);
      list = list
        .map((p) => ({
          p,
          score: terms.reduce((acc, t) => acc
            + (p.title.toLowerCase().includes(t) ? 3 : 0)
            + ((p.abstract || '').toLowerCase().includes(t) ? 1 : 0)
            + ((p.tags || []).join(' ').toLowerCase().includes(t) ? 2 : 0), 0),
        }))
        .filter((x) => x.score > 0)
        .sort((a, b) => b.score - a.score)
        .map((x) => x.p);
    }
    if (!semanticIds && !searchText.trim()) {
      const title = (p) => String(p.title || '').toLowerCase();
      list = [...list].sort(sortBy === 'title' ? (a, b) => title(a).localeCompare(title(b))
        : sortBy === 'year' ? (a, b) => (Number(b.year) || 0) - (Number(a.year) || 0) || title(a).localeCompare(title(b))
          : (a, b) => (b.savedAt || 0) - (a.savedAt || 0));
    }
    return list;
  }, [library, activeProject, tagFilter, searchText, semanticIds, reviewOnly, known, sortBy]);

  const semanticSearch = async () => {
    if (!searchText.trim()) return;
    setBusy('search'); setError('');
    try {
      const pool = library.filter((p) => inFolder(p) && p.abstract).slice(0, 120);
      const [queryVec] = await embedTexts([searchText]);
      const vecs = await embedTexts(pool.map((p) => `${p.title}. ${p.abstract.slice(0, 1200)}`));
      const ranked = pool
        .map((p, i) => ({ id: p.id, score: cosine(queryVec, vecs[i]) }))
        .sort((a, b) => b.score - a.score)
        .slice(0, 20)
        .map((x) => x.id);
      setSemanticIds(ranked);
    } catch (e) { setError(e.message); }
    setBusy('');
  };
  const chosen = visible.filter((p) => selected.has(p.id));
  // Records whose details look broken stay out of drafts and citations (QA 2026-12-15).
  const usable = chosen.filter((p) => citeCheck(p).ok);
  const held = chosen.length - usable.length;
  // Records under review and duplicates are counted in the folder on screen, so the counts match the papers shown.
  const inFolder = (p) => activeProject === 'all' || folderOf(p) === (activeProject === 'none' ? null : activeProject);
  const reviewCount = useMemo(() => library.filter((p) => inFolder(p) && flagged(p)).length, [library, activeProject, known]);
  const dupGroups = useMemo(() => duplicateGroups(library.filter(inFolder)), [library, activeProject, known]);
  const dupCount = dupGroups.reduce((n, g) => n + g.length - 1, 0);
  const styleName = STYLES.find((s) => s.id === (settings.style || 'apa'))?.name || 'APA 7th';

  const addProject = () => {
    if (!newProject.trim()) return;
    const project = { id: uid(), name: newProject.trim(), createdAt: Date.now() };
    setProjects([...projects, project]);
    setNewProject('');
    setActiveProject(project.id);
  };

  const toggle = (id) => setSelected((prev) => {
    const next = new Set(prev);
    if (next.has(id)) next.delete(id); else next.add(id);
    return next;
  });

  const folderProjectId = projects.some(p => p.id === activeProject) ? activeProject : null;
  const fromStage = new URLSearchParams(search).get('fromStage') || 'literature';
  const inFolderUrl = to => workflowToolUrl(to, folderProjectId, fromStage);
  const inPaperUrl = (to,paper) => workflowToolUrl(to, projects.some(p=>p.id===paper?.projectId) ? paper.projectId : null, fromStage);
  const runAi = async (kind) => {
    setBusy(kind); setError(''); setOutput('');
    try {
      if (kind === 'table') {
        setOutputTitle('Synthesis matrix — AI draft from abstracts');
        const warning = '**Unverified AI synthesis based on abstracts only.** The cells are suggestions, not checked quotations or verified full-text findings. Check each cell against the paper before citing or publishing. For a source-linked extraction with quote checking, use Reading → Extraction table.\n\n';
        setOutput(warning + await evidenceTable(usable));
      } else if (kind === 'outline') {
        setOutputTitle('Literature review outline');
        setOutput(await reviewOutline(usable, topic || projects.find((p) => p.id === activeProject)?.name || 'the selected topic', folderProjectId));
      } else if (kind === 'ask') {
        setOutputTitle('Answer from your sources (verified)');
        const sources = (chosen.length ? chosen : visible).filter((p) => citeCheck(p).ok);
        const draft = await askLibrary(sources, question);
        setOutput(await verifyAgainstSources(draft, sources));
      } else if (kind === 'clash') {
        setOutputTitle('Where the papers disagree');
        setOutput(await contradictions(usable));
      } else {
        setOutputTitle('Literature review draft (verified)');
        const draft = await literatureReview(usable, topic || projects.find((p) => p.id === activeProject)?.name || 'the selected topic', styleName, folderProjectId);
        setOutput(await verifyAgainstSources(draft, usable));
      }
    } catch (e) {
      setError(e.message);
    }
    setBusy('');
  };

  const filtered = Boolean(tagFilter);
  const projectName = activeProject === 'all' ? 'All folders'
    : activeProject === 'none' ? 'My saved papers' : activeProject === 'gone' ? 'From deleted projects' : (projects.find((p) => p.id === activeProject)?.name || 'Project');
  const folderCount = (id) => library.filter((x) => folderOf(x) === id).length;
  // The folder's own size, and whether anything is narrowing the list, so the header can say
  // "showing 25 of 70" instead of leaving the filter looking like a deletion.
  const folderTotal = activeProject === 'all' ? library.length : folderCount(activeProject === 'none' ? null : activeProject);
  const narrowed = Boolean(searchText.trim() || tagFilter || reviewOnly || semanticIds);
  // "All" counts each paper once; a paper saved in two folders is two copies (v1.0.59 report).
  const works = useMemo(() => uniqueWorks(library).length, [library]);
  const goneCount = folderCount('gone');
  const allLabel = works === library.length ? `All (${works})` : `All (${works} papers)`;
  // A folder made in the Library (no research pathway) with no papers left in it. Research projects are deleted from Projects.
  const emptyFolder = projects.find((p) => p.id === activeProject && !p.pathway && folderCount(p.id) === 0) || null;
  const allTicked = visible.length > 0 && visible.every((p) => selected.has(p.id));
  const tickAll = () => setSelected(allTicked ? new Set() : new Set(visible.map((p) => p.id)));
  const [sheet, setSheet] = useState(''); // which pop-up is open: filter, actions, result, paper:<id>
  const [rechecking, setRechecking] = useState('');
  const [recheckNote, setRecheckNote] = useState('');
  // Check one reference again from here: the new verdict replaces the kept one in the library
  // and in the project, and the date it was made is shown with it.
  const checkOneAgain = async (paper) => {
    setRechecking(paper.id); setRecheckNote(''); setError('');
    try {
      const kept = await recheckReference(paper);
      setRecheckNote(libArabic
        ? `أُعيد فحص المرجع ${paper.refNumber ? `${paper.refNumber} ` : ''}الآن: ${(REF_STATE[kept.state] || ['', ''])[1]}.`
        : `Reference ${paper.refNumber ? `${paper.refNumber} ` : ''}checked again now: ${(REF_STATE[kept.state] || ['', ''])[0]}.`);
    } catch (e) { setError(e?.message || String(e)); } finally { setRechecking(''); }
  };
  const openPaper = sheet.startsWith('paper:') ? library.find((p) => p.id === sheet.slice(6)) : null;
  const run = async (kind) => { setSheet('result'); await runAi(kind); };
  const moveChosen = (projectId) => {
    const ids = new Set(chosen.map((p) => p.id));
    setLibrary(library.map((p) => (ids.has(p.id) ? { ...p, projectId: projectId || null } : p)));
  };
  const removeChosen = () => {
    const ids = new Set(chosen.map((p) => p.id));
    setLibrary(library.filter((p) => !ids.has(p.id)));
    setSelected(new Set());
    setSheet('');
  };
  const ACTIONS = [
    { id: 'review', icon: Sparkles, title: 'Draft literature review', min: 2 },
    { id: 'table', icon: Table2, title: 'Synthesis matrix (AI draft, abstracts only)', min: 2 },
    { id: 'outline', icon: ListTree, title: 'Review outline', min: 2 },
    { id: 'builder', icon: LayoutList, title: 'Build a review section by section', min: 2 },
    { id: 'clash', icon: Swords, title: 'Find contradictions', min: 2 },
  ];

  return (
    <Page title="Library" subtitle={`Your saved papers. Tick papers to draft a review, a synthesis matrix or an outline from them. Drafts cite only the ticked papers, in ${styleName} style.`}>
      <div className="flex gap-2">
        <label className="relative min-w-0 flex-1">
          <span className="sr-only">Search your library</span>
          <Search size={17} className="pointer-events-none absolute start-3.5 top-1/2 -translate-y-1/2 text-slate-400" aria-hidden="true" />
          <input className="input !ps-10" type="search" value={searchText}
            onChange={(e) => { setSearchText(e.target.value); setSemanticIds(null); }}
            placeholder="Search your papers" />
        </label>
        <button type="button" onClick={() => setSheet('filter')} aria-label="Filter"
          className={`btn-soft relative shrink-0 px-3 ${filtered ? 'ring-2 ring-brand-700' : ''}`}>
          <SlidersHorizontal size={18} />
        </button>
        <button type="button" onClick={() => setSheet('more')} aria-label="More" className="btn-soft shrink-0 px-3">
          <MoreHorizontal size={18} />
        </button>
      </div>
      {library.length > 1 && (
        <label className="flex items-center gap-2 text-[13px] font-semibold">
          <span>Sort</span>
          <select className="input !min-h-[40px] !w-auto !py-1 text-[13px]" value={searchText.trim() || semanticIds ? 'match' : sortBy}
            disabled={Boolean(searchText.trim() || semanticIds)} onChange={(e) => setSortBy(e.target.value)} aria-label="Sort your papers">
            {(searchText.trim() || semanticIds) && <option value="match">Best match first</option>}
            <option value="newest">Newest saved first</option>
            <option value="title">Title, A to Z</option>
            <option value="year">Year, newest first</option>
          </select>
        </label>
      )}
      {library.length > 0 && (
        <div className="flex flex-wrap gap-2 pb-1" role="tablist" aria-label="Folders">
          <button type="button" role="tab" aria-selected={activeProject === 'none'} className={`chip max-w-full !whitespace-normal text-start leading-tight ${activeProject === 'none' ? 'chip-on' : ''}`} onClick={() => { setActiveProject('none'); setSelected(new Set()); }}>
            My saved papers ({folderCount(null)})
          </button>
          {projects.map((p) => (
            <button key={p.id} type="button" role="tab" aria-selected={activeProject === p.id} className={`chip max-w-full !whitespace-normal text-start leading-tight ${activeProject === p.id ? 'chip-on' : ''}`} onClick={() => { setActiveProject(p.id); setSelected(new Set()); }}>
              {p.name} ({folderCount(p.id)})
            </button>
          ))}
          {goneCount > 0 && (
            <button type="button" role="tab" aria-selected={activeProject === 'gone'} className={`chip max-w-full !whitespace-normal text-start leading-tight ${activeProject === 'gone' ? 'chip-on' : ''}`} onClick={() => { setActiveProject('gone'); setSelected(new Set()); }}>
              From deleted projects ({goneCount})
            </button>
          )}
        </div>
      )}
      {searchText.trim() && library.length > 3 && (
        <button className="chip" disabled={Boolean(busy)} onClick={semanticSearch}>
          {busy === 'search' ? <Loader2 size={15} className="animate-spin" /> : <Sparkles size={15} />} Search by meaning instead
        </button>
      )}

      {reviewOnly && (
        <div className="flex items-center gap-2 rounded-2xl bg-amber-50 px-3.5 py-2 text-[13px] font-semibold text-amber-900">
          <span className="flex-1">Showing records with details under review{activeProject === 'all' ? '' : ' in this folder'}</span>
          <button className="btn-ghost min-h-[36px] px-3 text-sm" onClick={() => setReviewOnly(false)}>Show all</button>
        </div>
      )}

      {!library.length ? (
        <p className="card muted text-sm font-semibold">
          Nothing saved yet. Search in <Link to={inFolderUrl('/literature')} className="font-extrabold text-brand-800 underline">Find</Link> and tap Save on the papers that matter.
        </p>
      ) : (
        <div className="overflow-hidden rounded-[18px] border border-line bg-card">
          <div className="flex min-h-[44px] items-center gap-3 border-b border-line bg-surface-wash px-3.5">
            <input type="checkbox" className="h-5 w-5 accent-[#1F4F82]" checked={allTicked} onChange={tickAll}
              aria-label="Tick all shown papers" disabled={!visible.length} />
            <p className="min-w-0 flex-1 truncate text-[13px] font-semibold text-slate-600">
              {/* When a search or a filter is narrowing the folder, the line says how many of how
                  many: "showing 25 of 70" (tester round 61, build 1.0.181). Without a filter the
                  total is the whole story and the line stays as it was. */}
              {projectName}{tagFilter ? ` · #${tagFilter}` : ''} · {narrowed
                ? LIBL(`showing ${visible.length} of ${folderTotal}`, `يُعرض ${visible.length} من ${folderTotal}`)
                : (activeProject === 'all' && !tagFilter && !searchText.trim() && works !== visible.length
                  ? `${works} papers in all your folders` : visible.length)}
            </p>
            {filtered && (
              <button className="text-[13px] font-semibold text-brand-800" onClick={() => setTagFilter('')}>Clear filter</button>
            )}
          </div>
          {!visible.length && (emptyFolder ? (
            // A Library folder left with no papers (after a move or a delete) can be removed here (review 1.0.55).
            <div className="flex flex-wrap items-center gap-2 px-3.5 py-3">
              <p className="muted min-w-0 flex-1 text-sm">This folder is empty.</p>
              <button type="button" className="btn-ghost min-h-[40px] px-3 text-sm text-red-700" onClick={() => { deleteProject(emptyFolder.id, { silent: true }); setActiveProject('none'); setSelected(new Set()); }}>
                <Trash2 size={16} aria-hidden="true" /> Delete folder
              </button>
            </div>
          ) : <p className="muted px-3.5 py-4 text-sm">No papers match.</p>)}
          <ul>
            {visible.map((paper, i) => (
              <li key={paper.id} className={`flex items-start gap-3 px-3.5 py-2.5 ${i ? 'border-t border-line' : ''} ${selected.has(paper.id) ? 'bg-brand-50/60' : ''}`}>
                <input type="checkbox" className="mt-1 h-5 w-5 shrink-0 accent-[#1F4F82]" checked={selected.has(paper.id)}
                  onChange={() => toggle(paper.id)} aria-label={`Tick ${paper.title}`} />
                <button type="button" className="min-w-0 flex-1 text-start" onClick={() => setSheet(`paper:${paper.id}`)}>
                  <span className="line-clamp-2 text-[14px] font-semibold leading-5">
                    {paper.retracted && <span className="me-1 rounded bg-red-100 px-1 text-[11px] font-bold text-red-700">Retracted</span>}
                    {needsReview(paper) && <span className="me-1 rounded bg-amber-100 px-1 text-[11px] font-bold text-amber-800">Details under review</span>}
                    {flagsFor(paper).map((f) => (
                      <span key={f.id} className={`me-1 rounded px-1 text-[11px] font-bold ${f.tone === 'warn' ? 'bg-amber-100 text-amber-800' : 'bg-slate-100 text-slate-700'}`} title="From OpenAlex. Something to look at, not a verdict on the paper.">
                        {libArabic ? f.ar : f.en}
                      </span>
                    ))}
                    {paper.title}
                  </span>
                  <span className="muted mt-0.5 block truncate text-[12px] leading-4">
                    {[authorLine(paper), paper.year, paper.journal].filter(Boolean).join(' · ')}
                  </span>
                  {(paper.tags || []).length > 0 && (
                    <span className="mt-0.5 block truncate text-[11px] font-semibold text-brand-700">{cleanTags(paper.tags).map((t) => `#${t}`).join(' ')}</span>
                  )}
                  {isReference(paper) && paper.refState && paper.refState !== 'unchecked' && (
                    <span className="mt-0.5 block text-[11px] font-semibold text-brand-800" data-provenance="verdict">
                      {LIBL('Reference', 'المرجع')}: {(refStateName(paper))[libArabic ? 1 : 0]}
                      {' · '}{LIBL(keptVerdictLine(paper).en, keptVerdictLine(paper).ar)}
                    </span>
                  )}
                  {citeCheck(paper).flags.length > 0 && (
                    <span className="mt-0.5 block text-[11px] font-semibold text-amber-800">
                      {citeCheck(paper).flags.map((f) => LIBL(...CITE_FLAG_TEXT[f])).join(' ')}
                      {!citeCheck(paper).ok && LIBL(' Not suggested for citing until it matches.', ' لا يُقترح للاستشهاد حتى يطابق.')}
                    </span>
                  )}
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}

      {/* The ticked bar sits where the Document button floats, so the button steps aside while papers are ticked. */}
      {chosen.length > 0 && (sureDelete ? (
        <div className="sticky bottom-[88px] z-20 space-y-2 rounded-[20px] border border-red-200 bg-paper/95 p-3 shadow-card backdrop-blur">
          <p className="text-[14px] font-semibold">{LIBL(`Delete ${countPapers(chosen.length)}?`, `حذف ${chosen.length === 1 ? 'ورقة واحدة' : `${chosen.length} أوراق`}؟`)}</p>
          <p className="muted text-[13px]">{LIBL('They leave this folder and your library, on this device and in your account.', 'تُحذف من هذا المجلد ومن مكتبتك، على هذا الجهاز وفي حسابك.')}</p>
          <div className="flex flex-wrap gap-2">
            <button className="btn-soft min-h-[40px] px-4 text-sm text-red-700" onClick={() => { removeChosen(); setSureDelete(false); }}>
              <Trash2 size={16} aria-hidden="true" /> {LIBL('Delete', 'احذف')}
            </button>
            <button className="btn-ghost min-h-[40px] px-3 text-sm" onClick={() => setSureDelete(false)}>{LIBL('Keep them', 'أبقِها')}</button>
          </div>
        </div>
      ) : (
        <div className="sticky bottom-[88px] z-20 flex items-center gap-2 rounded-full border border-line bg-paper/95 p-1.5 ps-4 shadow-card backdrop-blur">
          <p className="min-w-0 flex-1 truncate text-[14px] font-semibold" title={`${countPapers(chosen.length)} ticked`}>{chosen.length} ticked</p>
          <button className="btn-ghost min-h-[40px] px-2 text-sm" onClick={() => setSelected(new Set())}>Clear</button>
          <button className="btn-ghost min-h-[40px] px-2 text-sm text-red-700" onClick={() => setSureDelete(true)} aria-label={LIBL(`Delete ${countPapers(chosen.length)}`, 'حذف الأوراق المحددة')}>
            <Trash2 size={16} aria-hidden="true" /> {LIBL('Delete', 'حذف')}
          </button>
          <button className="btn-primary min-h-[40px] px-4 text-sm" onClick={() => setSheet('actions')}>Use them</button>
        </div>
      ))}

      <Sheet open={sheet === 'filter'} onClose={() => setSheet('')} title="Show">
        <p className="eyebrow">Project</p>
        <div className="flex flex-wrap gap-2">
          <button className={`chip ${activeProject === 'all' ? 'chip-on' : ''}`} onClick={() => setActiveProject('all')}>{allLabel}</button>
          {projects.map((p) => (
            <button key={p.id} className={`chip ${activeProject === p.id ? 'chip-on' : ''}`} onClick={() => setActiveProject(p.id)}>
              {p.name} ({folderCount(p.id)})
            </button>
          ))}
          <button className={`chip ${activeProject === 'none' ? 'chip-on' : ''}`} onClick={() => setActiveProject('none')}>
            My saved papers ({folderCount(null)})
          </button>
          {goneCount > 0 && (
            <button className={`chip ${activeProject === 'gone' ? 'chip-on' : ''}`} onClick={() => setActiveProject('gone')}>
              From deleted projects ({goneCount})
            </button>
          )}
        </div>
        {allTags.length > 0 && (<>
          <p className="eyebrow">Tag</p>
          <div className="flex flex-wrap gap-2">
            <button className={`chip ${!tagFilter ? 'chip-on' : ''}`} onClick={() => setTagFilter('')}>All tags</button>
            {allTags.map((t) => (
              <button key={t} className={`chip ${tagFilter === t ? 'chip-on' : ''}`} onClick={() => setTagFilter(t)}>#{t}</button>
            ))}
          </div>
        </>)}
        <p className="eyebrow">New folder</p>
        <div className="flex gap-2">
          <input className="input flex-1" value={newProject} onChange={(e) => setNewProject(e.target.value)}
            placeholder="Folder name" onKeyDown={(e) => e.key === 'Enter' && addProject()} />
          <button className="btn-soft shrink-0 px-3" onClick={addProject} disabled={!newProject.trim()}><FolderPlus size={18} /> Add</button>
        </div>
        <button className="btn-primary w-full" onClick={() => setSheet('')}>Show {countPapers(visible.length)}</button>
      </Sheet>

      <Sheet open={sheet === 'actions'} onClose={() => setSheet('')} title={`${countPapers(chosen.length)} ticked`}
        info={`Drafts and tables cite only the ticked papers, in ${styleName} style. You can change the style in Settings.`}>
        {!hasKey() && <NeedKeyNote />}
        {held > 0 && (
          <p className="rounded-2xl bg-amber-50 p-3 text-[13px] font-semibold text-amber-900" role="note">
            {held === 1 ? 'One ticked paper is' : `${held} ticked papers are`} not yet matched to {held === 1 ? 'its' : 'their'} source record, so {held === 1 ? 'it is' : 'they are'} left out of drafts, tables and citations until {held === 1 ? 'it matches' : 'they match'}.
          </p>
        )}
        <input className="input" value={topic} onChange={(e) => setTopic(e.target.value)} placeholder="Review topic (optional)" />
        <div className="overflow-hidden rounded-[18px] border border-line bg-card">
          {ACTIONS.map(({ id, icon: Icon, title, min }, i) => (
            <button key={id} type="button" disabled={usable.length < min || Boolean(busy)} onClick={() => (id === 'builder' ? setSheet('builder') : run(id))}
              className={`flex min-h-[52px] w-full items-center gap-3 px-3.5 text-start hover:bg-surface-wash disabled:opacity-50 ${i ? 'border-t border-line' : ''}`}>
              <Icon size={18} className="shrink-0 text-brand-700" aria-hidden="true" />
              <span className="flex-1 text-[15px] font-semibold">{title}</span>
              {usable.length < min && <span className="muted text-[12px]">Tick {min}+</span>}
            </button>
          ))}
          <button type="button" disabled={Boolean(busy)} className="flex min-h-[52px] w-full items-center gap-3 border-t border-line px-3.5 text-start hover:bg-surface-wash disabled:opacity-50"
            onClick={async () => {
              setSheet('result'); setBusy('network'); setError(''); setNetwork(null); setOutput(''); setOutputTitle('Papers missing from your set');
              try { setNetwork(await citationNetwork(chosen)); } catch (e) { setError(e.message); }
              setBusy('');
            }}>
            <Network size={18} className="shrink-0 text-brand-700" aria-hidden="true" />
            <span className="flex-1 text-[15px] font-semibold">Citation network</span>
          </button>
          <button type="button" className="flex min-h-[52px] w-full items-center gap-3 border-t border-line px-3.5 text-start hover:bg-surface-wash"
            onClick={() => setSheet('stance')}>
            <Quote size={18} className="shrink-0 text-brand-700" aria-hidden="true" />
            <span className="flex-1 text-[15px] font-semibold">How later papers cite them: supporting, contrasting, mentioning</span>
          </button>
          <button type="button" className="flex min-h-[52px] w-full items-center gap-3 border-t border-line px-3.5 text-start hover:bg-surface-wash"
            onClick={() => { setStore('readingPick', chosen.map((p) => p.id)); navigate(inFolderUrl('/read?open=table&selection=1')); }}>
            <BookOpenCheck size={18} className="shrink-0 text-brand-700" aria-hidden="true" />
            <span className="flex-1 text-[15px] font-semibold">Extraction table with quote checks, summaries, compare</span>
          </button>
        </div>
        <div className="flex gap-2">
          <input className="input flex-1" value={question} onChange={(e) => setQuestion(e.target.value)}
            placeholder="Ask these papers a question" onKeyDown={(e) => e.key === 'Enter' && question.trim() && run('ask')} />
          <button className="btn-soft shrink-0 px-3" disabled={!question.trim() || Boolean(busy)} onClick={() => run('ask')}><MessagesSquare size={18} /> Ask</button>
        </div>
        <p className="eyebrow">Organise</p>
        <div className="flex gap-2">
          <select className="input min-w-0 flex-1" defaultValue="" onChange={(e) => { if (e.target.value !== '') { moveChosen(e.target.value === 'none' ? null : e.target.value); e.target.value = ''; } }} aria-label="Move to folder">
            <option value="" disabled>Move to folder…</option>
            <option value="none">My saved papers</option>
            {projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
          <CopyButton text={usable.map(bibtex).join('\n\n')} label="BibTeX" />
        </div>
        <button className="btn-ghost w-full text-red-600" onClick={removeChosen}><Trash2 size={16} /> Remove {chosen.length} from library</button>
      </Sheet>

      <Sheet open={sheet === 'builder'} onClose={() => setSheet('actions')} title="Build a review section by section"
        info="Pick a review type, then the papers for each section. Each section is drafted only from its papers, checked against them, and shown with its citations linked to the paper and the abstract sentence they rest on. Only sections you approve go into the Word file.">
        {!hasKey() && <NeedKeyNote />}
        <SectionBuilder key={folderProjectId || 'none'} papers={usable} topic={topic || projects.find((p) => p.id === activeProject)?.name || ''} styleName={styleName} projectId={folderProjectId} />
      </Sheet>

      <Sheet open={sheet === 'stance'} onClose={() => setSheet('')} title="How later papers cite them"
        info="Each sentence in a later paper that cites your paper, labelled supporting, contrasting or mentioning. The AI suggests the label from the sentence alone; you can change it. No label is shown without its sentence.">
        {chosen.filter((p) => p.doi).length === 0 && <p className="muted text-sm font-semibold">None of the ticked papers has a DOI, so their citing sentences cannot be looked up.</p>}
        {chosen.filter((p) => p.doi).slice(0, 10).map((p) => (
          <div key={p.id} className="space-y-1.5 rounded-[16px] border border-line p-3">
            <p className="text-[14px] font-bold [overflow-wrap:anywhere]" dir="auto">{p.title}{p.year ? ` (${p.year})` : ''}</p>
            <CitationStance doi={p.doi} title={p.title} year={p.year} L={(en) => en} />
          </div>
        ))}
        {chosen.filter((p) => p.doi).length > 10 && <p className="muted text-[12px]">Showing the first 10 ticked papers with a DOI.</p>}
      </Sheet>

      <Sheet open={sheet === 'result'} onClose={() => setSheet('')} title={outputTitle || 'Result'}>
        {busy && <p className="flex items-center gap-2 text-sm font-semibold text-brand-800"><Loader2 size={16} className="animate-spin" /> Working…</p>}
        <ErrorNote error={error} />
        {output && (
          <div className="rounded-2xl bg-brand-50 p-3.5">
            <AiText text={output} save />
            <div className="mt-2 flex flex-wrap gap-2">
              <CopyButton text={output} label="Copy" />
              <ListenButton text={output} label="Listen" />
            </div>
          </div>
        )}
        {network && !network.length && <p className="muted text-sm font-semibold">No connected papers found. Your set may already cover its neighbourhood.</p>}
        {network && network.map(({ paper: np, links }) => (
          <div key={np.id} className="space-y-1">
            <p className="px-1 text-[13px] font-extrabold text-brand-800">Linked to {links} of your paper{links === 1 ? '' : 's'}</p>
            <PaperCard paper={np} targetProjectId={folderProjectId} hideRelated />
            {np.doi && <div className="px-1"><CitationStance doi={np.doi} title={np.title} year={np.year} L={(en) => en} /></div>}
          </div>
        ))}
      </Sheet>

      <Sheet open={sheet === 'more'} onClose={() => setSheet('')} title="Library tools">
        <FeatureList>
          {folderProjectId && (
            <Feature icon={ClipboardList} title="Project instructions" meta={projects.find((p) => p.id === folderProjectId)?.instructions ? 'On' : ''}
              info="Standing instructions for this project: the target journal, citation style, language, words to use or avoid. They are added to every review, outline and proposal draft for this project. They never let the AI invent a reference, number or finding.">
              <textarea className="input min-h-[100px] text-sm leading-relaxed" dir="auto"
                defaultValue={projects.find((p) => p.id === folderProjectId)?.instructions || ''}
                key={folderProjectId}
                onBlur={(e) => updateProject(folderProjectId, { instructions: e.target.value.trim() })}
                placeholder="For example: target journal Sudanese Journal of Paediatrics; British English; say 'under-five children', not 'infants'; Vancouver style." />
              <p className="muted text-[12px]">Saved when you leave the box.</p>
            </Feature>
          )}
          <Feature icon={Upload} title="Import from Zotero">
            <ZoteroImport library={library}
              projectId={activeProject !== 'all' && activeProject !== 'none' ? activeProject : null}
              onImport={(papers) => setLibrary([...papers, ...(getStore('library') || [])])} />
          </Feature>
          <Feature icon={FileUp} title="Import a file, export BibTeX"
            info="Paste an export's text here: BibTeX or RIS from Zotero or Mendeley, a Scopus CSV, a Web of Science export (plain text or tab-delimited) or a PubMed CSV. Scopus and Web of Science citation counts are kept and labelled with their source. Papers go into the folder you are viewing.">
            <textarea className="input min-h-[110px] text-sm leading-relaxed" value={importText}
              onChange={(e) => setImportText(e.target.value)} placeholder="BibTeX, RIS, Scopus CSV, Web of Science or PubMed CSV" />
            {importText.trim() && <p className="muted text-[13px] font-semibold">Recognised as: {FORMAT_NAMES[importFormat(importText)] || 'RIS'}</p>}
            <div className="flex flex-wrap gap-2">
              <button className="btn-primary px-4" disabled={!importText.trim()} onClick={() => {
                const papers = parseImport(importText);
                if (!papers.length) { setImportNote('Nothing recognised. Paste a BibTeX or RIS export.'); return; }
                const projectId = activeProject !== 'all' && activeProject !== 'none' ? activeProject : null;
                setLibrary([...papers.map((x) => ({ ...x, projectId, savedAt: Date.now() })), ...library]);
                setImportText('');
                const review = papers.filter(needsReview).length;
                setImportNote(`Imported ${countPapers(papers.length)} from ${FORMAT_NAMES[importFormat(importText)] || 'the file'}.${review ? ` ${review === 1 ? 'One has' : `${review} have`} details that look broken and ${review === 1 ? 'is' : 'are'} marked “Details under review”.` : ''}`);
              }}>Import papers</button>
              {visible.some((p) => citeCheck(p).ok) && <CopyButton text={visible.filter((p) => citeCheck(p).ok).map(bibtex).join('\n\n')} label="Copy shown as BibTeX" />}
            </div>
            {importNote && <p className="text-sm font-semibold text-brand-800">{importNote}</p>}
          </Feature>
          <Feature icon={ShieldAlert} title="Check retractions and references"
            info="Checks the papers shown against OpenAlex: flags retracted papers, preprints, items that are not research papers and older papers no one has cited, adds free legal PDFs where they exist, and lists any DOI that could not be found.">
            <button className="btn-primary w-full" disabled={!visible.some((p) => p.doi) || Boolean(busy)} onClick={async () => {
              setBusy('retract'); setError('');
              const withDoi = visible.filter((p) => p.doi);
              const found = await checkRetractionsAndAccess(withDoi);
              setLibrary(library.map((p) => {
                const hit = p.doi && found.get(p.doi.toLowerCase());
                return hit ? { ...p, retracted: hit.retracted, oaPdf: hit.oaPdf, workType: hit.workType, citedBy: hit.citedBy, year: p.year || hit.year } : p;
              }));
              const bad = [...found.values()].filter((x) => x.retracted).length;
              const missing = withDoi.filter((p) => !found.has(p.doi.toLowerCase()));
              const after = withDoi.map((p) => { const h = found.get(p.doi.toLowerCase()); return h ? { ...p, workType: h.workType, citedBy: h.citedBy, year: p.year || h.year } : p; });
              setImportNote([
                bad ? `${bad === 1 ? 'One retracted paper was' : `${bad} retracted papers were`} found and marked. Do not cite ${bad === 1 ? 'it' : 'them'}.` : 'No retracted papers among those shown.',
                missing.length ? `${missing.length === 1 ? 'One DOI' : `${missing.length} DOIs`} could not be found; check by hand: ${missing.map((p) => p.doi).join(', ')}` : `All ${withDoi.length} DOIs found.`,
                `Reference flags from OpenAlex: ${summaryLine(listSummary(after))}.`,
              ].join(' '));
              setBusy('');
            }}>
              {busy === 'retract' ? <Loader2 size={16} className="animate-spin" /> : <ShieldAlert size={16} />} Check {countPapers(visible.filter((p) => p.doi).length)}
            </button>
            {importNote && <p className="text-sm font-semibold text-brand-800">{importNote}</p>}
          </Feature>
          <Feature icon={FileDown} title="Find free legal PDFs"
            info="Looks up a free legal copy for each paper shown (up to 60 at a time): a PDF, the Europe PMC full text or an open page, from OpenAlex and Europe PMC, the same sources as each paper's Free PDF button. Papers without a free copy are listed as having none.">
            <button className="btn-primary w-full" disabled={!visible.some((p) => p.doi || p.pmid) || Boolean(busy)} onClick={async () => {
              setBusy('copies'); setCopies(null); setCopyProgress('');
              const { results, skipped } = await findOpenCopies(visible, { onProgress: (d, t) => setCopyProgress(`${d} of ${t}`) });
              const pdfs = new Map(results.filter((r) => r.status === 'pdf').map((r) => [r.id, r.url]));
              setLibrary((getStore('library') || library).map((p) => (pdfs.has(p.id) && !p.oaPdf ? { ...p, oaPdf: pdfs.get(p.id) } : p)));
              setCopies({ results, skipped });
              setBusy(''); setCopyProgress('');
            }}>
              {busy === 'copies' ? <Loader2 size={16} className="animate-spin" /> : <FileDown size={16} />}
              {busy === 'copies' ? `Looking ${copyProgress}` : `Find free copies for ${countPapers(Math.min(60, visible.length))}`}
            </button>
            {copies && (
              <div className="space-y-2">
                <p className="text-sm font-semibold text-brand-800">{copySummary(copies.results, libArabic)}{copies.skipped ? ` ${copies.skipped} more not looked up; narrow the folder and run again.` : ''}</p>
                <ul className="max-h-72 space-y-1.5 overflow-y-auto text-sm">
                  {copies.results.map((r) => (
                    <li key={r.id} className="flex items-start justify-between gap-2 rounded-xl bg-white/70 px-2.5 py-1.5">
                      <span className="min-w-0 flex-1 truncate" title={r.title}>{r.title}</span>
                      {r.url
                        ? <a className="shrink-0 font-bold text-brand-800 underline" href={r.url} target="_blank" rel="noreferrer">{r.status === 'pdf' ? 'PDF' : r.status === 'pmc' ? 'Europe PMC' : 'Open page'}</a>
                        : <span className="muted shrink-0 text-[13px] font-semibold">{r.status === 'skip' ? 'No DOI or PMID' : 'No free copy'}</span>}
                    </li>
                  ))}
                </ul>
                {copies.results.some((r) => r.url) && <CopyButton text={copyLinks(copies.results)} label="Copy all links" />}
              </div>
            )}
          </Feature>
          <Feature icon={Wand2} title="Tidy records" meta={reviewCount + dupCount || ''}
            info="Finds records with broken details (a cut title, a fragment of an author name, page text in the year) and the same paper saved twice. Nothing is changed until you press a button.">
            <p className="text-sm">
              {reviewCount
                ? `${reviewCount === 1 ? 'One record' : `${reviewCount} records`} ${activeProject === 'all' ? 'in your library' : 'in this folder'} ${reviewCount === 1 ? 'has' : 'have'} details under review. Open ${reviewCount === 1 ? 'it' : 'each one'} to see what looks wrong and check ${reviewCount === 1 ? 'it' : 'them'} before citing.`
                : `No records with broken details ${activeProject === 'all' ? 'in your library' : 'in this folder'}.`}
            </p>
            {reviewCount > 0 && (
              <button className="btn-soft" onClick={() => { setReviewOnly(true); setTagFilter(''); setSheet(''); }}>
                Show the {reviewCount === 1 ? 'record' : `${reviewCount} records`}
              </button>
            )}
            <p className="text-sm">
              {dupCount
                ? `${dupCount === 1 ? 'One paper is' : `${dupCount} papers are`} saved twice in ${activeProject === 'all' ? 'the same folder' : 'this folder'} (same DOI, or same title and year). Merging keeps the fullest record and joins the tags and notes. A paper kept in two projects is not a duplicate.`
                : `No paper is saved twice in ${activeProject === 'all' ? 'the same folder' : 'this folder'}.`}
            </p>
            {dupCount > 0 && (
              <button className="btn-soft" onClick={() => {
                const { list, merged } = mergeDuplicates(library.filter(inFolder));
                const kept = new Map(list.map((p) => [p.id, p]));
                setLibrary(library.filter((p) => !inFolder(p) || kept.has(p.id)).map((p) => kept.get(p.id) || p));
                setImportNote(`Merged ${merged === 1 ? 'one duplicate' : `${merged} duplicates`}.`);
              }}>Merge {dupCount === 1 ? 'the duplicate' : `${dupCount} duplicates`}</button>
            )}
          </Feature>
          <Feature icon={HardDrive} title="Back up or restore"
            info="Keeps a copy of your library on this device that survives clearing browser data and works offline.">
            <div className="flex flex-wrap gap-2">
              <button className="btn-soft" onClick={async () => {
                await backupLibrary(library, getStore('account', null)?.uid || '');
                setImportNote(works === library.length ? `Backed up ${works} papers on this device.` : `Backed up ${library.length} saved copies of ${works} different papers on this device.`);
              }}>Back up now</button>
              <button className="btn-soft" onClick={async () => {
                const backup = await restoreLibrary();
                if (!backup?.library?.length) { setImportNote('No backup found on this device yet.'); return; }
                // A backup belongs to the account that made it; another account's is never restored here.
                if (!backup.owner || backup.owner !== (getStore('account', null)?.uid || '')) { setImportNote('The backup on this device was not made by this account, so it was not restored. Back up now to make one for this account.'); return; }
                const known = new Set(library.map((p) => p.id));
                const restored = backup.library.filter((p) => !known.has(p.id));
                setLibrary([...restored, ...library]);
                setImportNote(`Restored ${restored.length} paper(s) from the backup of ${new Date(backup.savedAt).toLocaleDateString()}.`);
              }}>Restore</button>
            </div>
            {importNote && <p className="text-sm font-semibold text-brand-800">{importNote}</p>}
          </Feature>
          <Feature icon={Users} title="Journal club">
            <JournalClubSection />
          </Feature>
        </FeatureList>
      </Sheet>

      <Sheet open={Boolean(openPaper)} onClose={() => setSheet('')} title="Paper">
        {openPaper && (
          <>
            <PaperCard key={openPaper.id} paper={openPaper} saved targetProjectId={openPaper.projectId||null}>
              <select className="input min-h-[40px] w-auto px-2 text-sm" value={openPaper.projectId || ''} aria-label="Folder"
                onChange={(e) => setLibrary(library.map((p) => (p.id === openPaper.id ? { ...p, projectId: e.target.value || null } : p)))}>
                <option value="">My saved papers</option>
                {projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
              </select>
              <button className="btn-ghost min-h-[40px] px-3 text-sm text-red-600"
                onClick={() => { setLibrary(library.filter((p) => p.id !== openPaper.id)); setSheet(''); }}>
                <Trash2 size={16} /> Remove
              </button>
            </PaperCard>
            <div className="flex flex-wrap gap-2">
              <button type="button" className="btn-primary min-h-[44px] px-4 text-sm" onClick={() => { setStore('readingPick', [openPaper.id]); navigate(inPaperUrl(`/read?open=paper&paper=${encodeURIComponent(openPaper.id)}`, openPaper)); }}>
                <BookOpenCheck size={16} aria-hidden="true" /> {LIBL('Read and ask it', 'اقرأها واسألها')}
              </button>
              <button type="button" className="btn-soft min-h-[44px] px-3 text-sm" onClick={() => { setStore('readingPick', [openPaper.id]); navigate(inPaperUrl(`/read?open=appraise&paper=${encodeURIComponent(openPaper.id)}`, openPaper)); }}>
                <Scale size={16} aria-hidden="true" /> {LIBL('Appraise it', 'قيّمها')}
              </button>
              {openPaper.doi && (
                <Link to={inPaperUrl(`/snowball?doi=${encodeURIComponent(openPaper.doi)}`, openPaper)} className="btn-soft min-h-[44px] px-3 text-sm">
                  <Network size={16} aria-hidden="true" /> {LIBL('Papers linked to it', 'أوراق مرتبطة بها')}
                </Link>
              )}
            </div>
            {isReference(openPaper) && (
              <div className="space-y-1.5 rounded-2xl bg-surface-wash p-3" role="note">
                <p className="text-[13px] font-semibold">
                  {LIBL('Reference verdict', 'حكم المرجع')}: {(refStateName(openPaper))[libArabic ? 1 : 0] || LIBL('not checked yet', 'لم يُفحص بعد')}
                </p>
                {openPaper.refState && openPaper.refState !== 'unchecked' && (
                  <VerdictProvenance verdict={{ checkedAt: openPaper.refCheckedAt }} L={LIBL}
                    busy={rechecking === openPaper.id} onAgain={() => checkOneAgain(openPaper)} />
                )}
                {rechecking === openPaper.id && <p className="muted text-[12px]">{LIBL('Checking this one again now…', 'أفحص هذا المرجع مجددًا الآن…')}</p>}
                {recheckNote && rechecking !== openPaper.id && <p className="text-[12px] font-semibold text-emerald-700">{recheckNote}</p>}
              </div>
            )}
            {needsReview(openPaper) && (
              <div className="rounded-2xl bg-amber-50 p-3 text-[13px] text-amber-900" role="note">
                <p className="font-bold">Details under review</p>
                <p>{recordIssues(openPaper).map((c) => issueText(c)).join('. ')}. Check it before citing: re-import it from PubMed or Zotero, or remove it.</p>
              </div>
            )}
            <input key={`t${openPaper.id}`} className="input text-sm" defaultValue={(openPaper.tags || []).join(', ')}
              placeholder="Tags, comma-separated, e.g. RCT, under-five, Sudan"
              onBlur={(e) => setLibrary(library.map((p) => (p.id === openPaper.id
                ? { ...p, tags: cleanTags(e.target.value.split(',')) } : p)))} />
            <textarea key={`n${openPaper.id}`} className="input min-h-[70px] text-sm leading-relaxed" defaultValue={openPaper.note || ''}
              placeholder="Your note on this paper"
              onBlur={(e) => setLibrary(library.map((p) => (p.id === openPaper.id ? { ...p, note: e.target.value } : p)))} />
          </>
        )}
      </Sheet>
    </Page>
  );
}

// Zotero import through the Zotero Web API with the person's own read-only key.
function ZoteroImport({ library, projectId, onImport }) {
  const [settings, setSettings] = useStore('settings', {});
  const [key, setKey] = useState(settings.zoteroKey || '');
  const [account, setAccount] = useState(null);
  const [source, setSource] = useState('');
  const [collections, setCollections] = useState([]);
  const [collection, setCollection] = useState('');
  const [busy, setBusy] = useState('');
  const [note, setNote] = useState('');

  const connect = async () => {
    setBusy('connect'); setNote('');
    try {
      const me = await zoteroWhoAmI(key.trim());
      setSettings({ ...getStore('settings', {}), zoteroKey: key.trim() });
      setAccount(me);
      const lib = { type: 'user', id: me.userID };
      setSource(`user:${me.userID}`);
      setCollections(await zoteroCollections(lib, key.trim()));
    } catch (e) { setNote(e.message); }
    setBusy('');
  };
  const chooseSource = async (value) => {
    setSource(value); setCollection(''); setCollections([]);
    const [type, id] = value.split(':');
    try { setCollections(await zoteroCollections({ type, id }, key.trim())); } catch (e) { setNote(e.message); }
  };
  const bring = async () => {
    setBusy('import'); setNote('');
    try {
      const [type, id] = source.split(':');
      const lib = { type, id };
      const raw = await zoteroItems(lib, key.trim(), collection || null, (n, total) => setNote(`Reading ${n}${total ? ` of ${total}` : ''} items…`));
      const names = Object.fromEntries(collections.map((c) => [c.key, c.name]));
      const fresh = newPapersOnly(mapZoteroItems(raw, names), library);
      onImport(fresh.map((p) => ({ ...p, id: uid(), projectId, savedAt: Date.now() })));
      const skipped = mapZoteroItems(raw, names).length - fresh.length;
      setNote(`Imported ${fresh.length} paper${fresh.length === 1 ? '' : 's'}${skipped ? `; ${skipped} already in your library` : ''}.`);
    } catch (e) { setNote(e.message); }
    setBusy('');
  };
  const forget = () => {
    const next = { ...getStore('settings', {}) };
    delete next.zoteroKey;
    setSettings(next); setKey(''); setAccount(null); setCollections([]); setSource('');
  };

  return (
    <div className="space-y-3">
      <p className="flex items-center gap-1 text-sm font-semibold">
        Connect with a read-only Zotero key
        <Info title="Zotero key">
          Brings in papers with their tags, notes and collections. Make a read-only key at zotero.org:
          Settings, then Security, then Create new private key, with only "Allow library access" ticked.
          The key stays on this device. Nothing is changed in Zotero.
        </Info>
      </p>
      {!account ? (
        <div className="mt-3 flex gap-2">
          <input className="input min-w-0 flex-1" type="password" autoComplete="off" value={key} onChange={(e) => setKey(e.target.value)} placeholder="Zotero API key" aria-label="Zotero API key" />
          <button className="btn-primary px-4" disabled={!key.trim() || Boolean(busy)} onClick={connect}>
            {busy === 'connect' ? <Loader2 size={16} className="animate-spin" /> : null} Connect
          </button>
        </div>
      ) : (
        <div className="mt-3 space-y-2.5">
          <p className="text-sm font-semibold">Connected as <b>{account.username || `user ${account.userID}`}</b>.</p>
          <div className="flex flex-wrap gap-2">
            <select className="input min-w-0 flex-1" value={source} onChange={(e) => chooseSource(e.target.value)} aria-label="Library">
              <option value={`user:${account.userID}`}>My library</option>
              {account.groups.map((g) => <option key={g.id} value={`group:${g.id}`}>Group: {g.name}</option>)}
            </select>
            <select className="input min-w-0 flex-1" value={collection} onChange={(e) => setCollection(e.target.value)} aria-label="Collection">
              <option value="">Whole library</option>
              {collections.map((c) => <option key={c.key} value={c.key}>{c.name}</option>)}
            </select>
          </div>
          <div className="flex flex-wrap gap-2">
            <button className="btn-primary px-4" disabled={Boolean(busy)} onClick={bring}>
              {busy === 'import' ? <Loader2 size={16} className="animate-spin" /> : null} Import papers
            </button>
            <button className="btn-soft px-3 text-sm" onClick={forget}>Forget the key</button>
          </div>
          <p className="muted text-[12px]">Papers go into the project you are viewing. Ones already in your library are skipped.</p>
        </div>
      )}
      {note && <p className="mt-2 text-sm font-semibold text-brand-800">{note}</p>}
    </div>
  );
}
