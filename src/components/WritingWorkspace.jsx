import { scanCitations } from '../lib/citationEngine.js';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  CheckCircle2, ChevronDown, ChevronRight, CircleDashed, ExternalLink, FileText, Link2, MessageSquareReply,
  MoreHorizontal, PenLine, Plus, Quote, Send, Trash2, X,
} from 'lucide-react';
import { uid } from '../lib/store.js';
import ParagraphCheck from './ParagraphCheck.jsx';
import { atQuery, insertCitation, matchPapers } from '../lib/citeInsert.js';
import { parseReferenceList } from '../lib/thesisWriting.js';
import { libraryMatch } from '../lib/citationHealth.js';
import { quoteIn } from '../lib/cite.js';
import { figureNumber, isFigure } from '../lib/figures.js';
import { boldPieces, isTableRow, isTableRule, rowCells } from '../lib/tables.js';
import { renumberChapters } from '../lib/paperseed.js';
import {
  STATE_LABEL, blocksOf, citeTokens, highlightPieces, manuscriptRows, passageFor, referenceFor, replaceBlock,
} from '../lib/writeTree.js';

// The writing workspace: the whole manuscript on one page, the outline beside it,
// and every citation a chip that opens the sentence of the paper behind it.
// Nothing opens in a window over the page: text is edited where it sits, and the
// source of a chip shows in the outline's own column (docked at the foot of the
// screen on a phone). English only, like the rest of the app (owner, 16 Dec 2026).

const STATE_LOOK = {
  empty: { icon: CircleDashed, dot: 'bg-slate-300', text: 'text-slate-500' },
  progress: { icon: PenLine, dot: 'bg-amber-500', text: 'text-amber-800' },
  awaiting: { icon: Send, dot: 'bg-sky-500', text: 'text-sky-800' },
  returned: { icon: MessageSquareReply, dot: 'bg-rose-500', text: 'text-rose-800' },
  done: { icon: CheckCircle2, dot: 'bg-emerald-600', text: 'text-emerald-800' },
};

const short = (p) => {
  const a = (p?.authors || [])[0];
  const name = !a ? '' : typeof a === 'string' ? a.split(/[\s,]+/)[0] : a.family || a.last || a.name || '';
  return `${name}${name ? ', ' : ''}${p?.year || 'n.d.'}`;
};
const doiUrl = (doi) => `https://doi.org/${String(doi || '').replace(/^https?:\/\/(dx\.)?doi\.org\//, '')}`;

/** The state of a row: a dot, a word, and a button that opens its approval choices in place. */
function StateMark({ state }) {
  const look = STATE_LOOK[state] || STATE_LOOK.empty;
  const Icon = look.icon;
  return <Icon size={13} className={`${look.text} shrink-0`} aria-hidden="true" />;
}

/**
 * One row of the outline. The whole manuscript is readable at a glance: each
 * chapter, the sections under it, and where each one stands.
 */
function TreeRow({ row, depth = 0, selected, onGo, onApprove, openMenu, setOpenMenu, approvals }) {
  const [open, setOpen] = useState(true);
  const look = STATE_LOOK[row.state] || STATE_LOOK.empty;
  const hasKids = (row.sections || []).length > 0;
  return (
    <div>
      <div className={`group flex items-center gap-1 rounded-[8px] px-1 py-[3px] ${selected === row.id ? 'bg-brand-100' : 'hover:bg-slate-100'}`}>
        {hasKids ? (
          <button type="button" onClick={() => setOpen(!open)} aria-label={open ? 'Hide the sections' : 'Show the sections'} className="shrink-0 rounded p-0.5 text-slate-500">
            {open ? <ChevronDown size={13} aria-hidden="true" /> : <ChevronRight size={13} aria-hidden="true" />}
          </button>
        ) : <span className="w-[18px] shrink-0" />}
        <button type="button" onClick={() => onGo(row)} className="flex min-w-0 flex-1 items-center gap-1.5 text-start">
          <StateMark state={row.state} />
          <span className={`min-w-0 flex-1 truncate text-[13px] ${depth ? 'text-slate-700' : 'font-semibold'}`} dir="auto">{row.title || 'Opening'}</span>
        </button>
        <span className="shrink-0 text-[11px] tabular-nums text-slate-500"
          title={row.kind === 'references' ? `${row.entries || 0} entries` : `${row.words} words, ${row.citations} citations`}>
          {row.kind === 'references' ? (row.entries || 0) : (row.words || 0)}
        </span>
        {row.kind !== 'references' && (
          <button type="button" onClick={() => setOpenMenu(openMenu === row.id ? '' : row.id)}
            aria-label={`Where ${row.title || 'this part'} stands with the supervisor`} title={STATE_LABEL[row.state]}
            className="shrink-0 rounded p-0.5 text-slate-400 hover:text-slate-700">
            <MoreHorizontal size={14} aria-hidden="true" />
          </button>
        )}
      </div>
      {openMenu === row.id && (
        <div className="mb-1 ms-5 flex flex-wrap gap-1 rounded-[8px] bg-slate-50 p-1.5">
          {[['awaiting', 'Sent to supervisor'], ['returned', 'Back with comments'], ['approved', 'Supervisor approved'], ['', 'No approval']].map(([state, label]) => (
            <button key={label} type="button" onClick={() => { onApprove(row, state); setOpenMenu(''); }}
              className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${(approvals?.[row.id]?.state || '') === state ? 'bg-brand-700 text-white' : 'bg-white text-slate-700 ring-1 ring-slate-200'}`}>
              {label}
            </button>
          ))}
        </div>
      )}
      {hasKids && open && (
        <div className="ms-3 border-s border-slate-200 ps-1">
          {row.sections.map((s) => (
            <TreeRow key={s.id} row={{ ...s, title: s.title || 'Opening', kind: 'section' }} depth={depth + 1}
              selected={selected} onGo={onGo} onApprove={onApprove} openMenu={openMenu} setOpenMenu={setOpenMenu} approvals={approvals} />
          ))}
        </div>
      )}
    </div>
  );
}

/** The passage a chip opens: the paper, the sentence citing it, and what the paper says. */
function SourcePanel({ chip, onClose }) {
  if (!chip) return null;
  const { paper, reference, claim, passage } = chip;
  const verbatim = paper?.abstract && passage.passages[0] ? Boolean(quoteIn(paper.abstract, passage.passages[0])) : false;
  return (
    <section className="card space-y-2 p-3" aria-live="polite">
      <div className="flex items-start justify-between gap-2">
        <p className="text-[11px] font-bold uppercase tracking-wide text-slate-500">
          {paper ? 'The paper says' : 'No paper behind this citation'}
        </p>
        <button type="button" onClick={onClose} aria-label="Close the source" className="-me-1 -mt-1 rounded p-1 text-slate-400 hover:text-slate-700"><X size={14} aria-hidden="true" /></button>
      </div>
      <p className="text-[13px] font-semibold leading-5" dir="auto">{paper?.title || reference?.raw || chip.marker}</p>
      {paper && <p className="text-[12px] text-slate-600" dir="auto">{short(paper)}{paper.journal ? ` · ${paper.journal}` : ''}{paper.doi ? '' : ''}</p>}
      {paper?.doi && (
        <a href={doiUrl(paper.doi)} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-[12px] font-semibold text-brand-800 underline">
          <ExternalLink size={12} aria-hidden="true" /> doi.org/{String(paper.doi).replace(/^https?:\/\/(dx\.)?doi\.org\//, '')}
        </a>
      )}
      {claim && (
        <p className="rounded-[8px] bg-slate-50 p-2 text-[12px] italic leading-5" dir="auto">“{claim}”</p>
      )}
      {passage.passages.length > 0 ? (
        <>
          {passage.passages.map((p, i) => (
            <p key={i} className="text-[13px] leading-6" dir="auto">
              <Quote size={11} className="me-1 inline text-brand-700" aria-hidden="true" />
              {highlightPieces(p, passage.claim || claim).map((piece, k) => (piece.hit
                ? <mark key={k} className="rounded-[2px] bg-amber-200 text-inherit">{piece.text}</mark>
                : <span key={k}>{piece.text}</span>))}
            </p>
          ))}
          <p className="text-[11px] font-semibold text-emerald-800">
            {verbatim ? 'Word for word from the abstract' : 'From the paper, wording checked against the abstract'}
            {passage.from === 'saved' ? ' · kept when you inserted the citation' : ''}
          </p>
        </>
      ) : (
        <p className="text-[12px] leading-5 text-amber-900">{passage.note || 'No passage found.'}</p>
      )}
      {paper && passage.passages.length > 0 && (
        <p className="text-[11px] leading-4 text-slate-500">The marked words are the ones the sentence and the paper share. Read them: you decide whether the paper supports the sentence.</p>
      )}
      {!paper && reference && (
        <p className="text-[12px] leading-5 text-slate-600" dir="auto">The reference list has: {reference.raw}</p>
      )}
    </section>
  );
}

/**
 * The manuscript on one page. Every paragraph is edited where it stands; the
 * outline beside it moves the page to a section and shows the state of each.
 */
export default function WritingWorkspace({
  abstract, setAbstract, chapters, setChapters, references, setReferences,
  library = [], approvals = {}, setApprovals, support = {}, setSupport, article = false,
}) {
  const [selected, setSelected] = useState('');
  const [chip, setChip] = useState(null);
  const [editing, setEditing] = useState('');
  const [draft, setDraft] = useState('');
  const [caret, setCaret] = useState({ start: 0, end: 0 });
  const [openMenu, setOpenMenu] = useState('');
  const [treeOpen, setTreeOpen] = useState(false);
  const [titleDraft, setTitleDraft] = useState(null);
  const [onlyState, setOnlyState] = useState('');
  const page = useRef(null);

  const refs = useMemo(() => parseReferenceList(references || ''), [references]);
  const parenMode = scanCitations([abstract, ...chapters.map((c) => c.body || '')].join('\n'), { maxListed: Math.max(0, ...refs.map((r) => r.number)) }).paren;
  const tree = useMemo(() => manuscriptRows({ abstract, chapters, references: refs, approvals }), [abstract, chapters, refs, approvals]);

  // A chip is answered from what was kept with the citation first, then from the paper itself.
  const openChip = (marker, claim, chapterId) => {
    const reference = referenceFor(marker, refs);
    const paper = reference ? libraryMatch(reference, library) : null;
    const saved = (support[chapterId] || []).filter((s) => s.marker === marker.marker).slice(-1)[0] || null;
    setChip({ marker, reference, paper, claim, chapterId, passage: passageFor({ claim, paper, saved }) });
  };

  const goTo = (row) => {
    setSelected(row.id);
    const el = page.current?.querySelector(`[data-sec="${row.anchor || row.id}"]`);
    el?.scrollIntoView({ block: 'start', behavior: 'smooth' });
    el?.animate?.([{ backgroundColor: 'rgb(254 243 199)' }, { backgroundColor: 'rgba(254,243,199,0)' }], { duration: 1200 });
  };

  const approve = (row, state) => {
    const next = { ...(approvals || {}) };
    if (!state) delete next[row.id];
    else next[row.id] = { state, at: Date.now() };
    setApprovals(next);
  };

  const saveChapter = (chapter, body) => setChapters(chapters.map((c) => (c.id === chapter.id ? { ...c, body } : c)));

  const startBlock = (block) => { setEditing(block.id); setDraft(block.text); setCaret({ start: 0, end: 0 }); };
  const startChapterText = (chapter) => { setEditing(`${chapter.id}:body`); setDraft(chapter.body || ''); setCaret({ start: 0, end: 0 }); };
  const stop = () => { setEditing(''); setDraft(''); };

  // The words just before the caret, when the writer types @: the Library's papers, inline.
  const at = editing && caret.start === caret.end ? atQuery(draft, caret.start) : null;
  const options = at ? matchPapers(library, at.query, 5) : [];
  const citeHere = (chapterId, paper, apply) => {
    const r = insertCitation({ body: draft, start: caret.start, end: caret.end, at, paper, references, styleFrom: [abstract, ...chapters.filter((c) => c.id !== chapterId).map((c) => c.body || '')].join('\n') });
    apply(r.body);
    setDraft(r.body);
    if (r.added) setReferences(r.references);
    const list = Array.isArray(support[chapterId]) ? support[chapterId] : [];
    setSupport({
      ...support,
      [chapterId]: [...list, { at: Date.now(), marker: r.marker, claim: r.support.claim, paperId: paper.id || '', title: paper.title, passages: r.support.passages, note: r.support.note, page: '' }].slice(-60),
    });
    setCaret({ start: 0, end: 0 });
  };

  useEffect(() => {
    // The outline's own selection follows the page when a chip is opened from a paragraph.
    if (chip?.chapterId) setSelected(chip.chapterId);
  }, [chip]);

  const chips = (text, chapterId) => citeTokens(text, { parenMode }).map((t, i) => {
    if (t.type === 'text') return <span key={i}>{boldPieces(t.text).map((p, k) => (p.bold ? <strong key={k}>{p.text}</strong> : p.text))}</span>;
    const reference = referenceFor(t, refs);
    const paper = reference ? libraryMatch(reference, library) : null;
    const tone = !reference ? 'bg-red-50 text-red-700 ring-red-200' : paper ? 'bg-brand-50 text-brand-900 ring-brand-200' : 'bg-amber-50 text-amber-900 ring-amber-200';
    return (
      <button key={i} type="button" onClick={(e) => { e.stopPropagation(); openChip(t, claimAt(text, t.start), chapterId); }}
        title={!reference ? 'No reference in the list for this citation' : paper ? `Open what ${paper.title} says` : 'In the reference list, not in your Library'}
        className={`inline-flex items-center rounded-full px-0.5 align-baseline text-[12px] font-semibold ring-1 ${tone}`}>
        {t.marker}
      </button>
    );
  });

  const editor = (chapterId, onApply) => (
    <div className="my-1 space-y-1">
      <textarea autoFocus value={draft} dir="auto" onChange={(e) => { setDraft(e.target.value); setCaret({ start: e.target.selectionStart, end: e.target.selectionEnd }); }}
        onSelect={(e) => setCaret({ start: e.target.selectionStart, end: e.target.selectionEnd })}
        onKeyDown={(e) => {
          if (e.key === 'Escape') { e.preventDefault(); stop(); }
          if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); onApply(draft); stop(); }
        }}
        rows={Math.min(16, Math.max(3, Math.ceil((draft.length || 1) / 90)))}
        className="w-full rounded-[6px] border border-brand-600 bg-white p-2 text-[15px] leading-7 text-[#1b1b1b] outline-none"
        placeholder="Write here. ## makes a section heading, - makes a list, @ cites a paper from your Library." />
      {at && (
        <div className="rounded-[8px] border border-line bg-white p-1">
          {!library.length ? <p className="p-1.5 text-[12px] text-slate-600">Your Library is empty. Only papers saved there can be cited.</p>
            : !options.length ? <p className="p-1.5 text-[12px] text-slate-600">No paper in your Library fits “{at.query}”.</p>
              : options.map((p) => (
                <button key={p.id || p.title} type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => citeHere(chapterId, p, onApply)}
                  className="block w-full rounded px-2 py-1 text-start text-[12px] hover:bg-slate-50">
                  <span className="font-semibold" dir="auto">{p.title}</span> <span className="text-slate-500">({short(p)})</span>
                </button>
              ))}
        </div>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" onClick={() => { onApply(draft); stop(); }} className="btn-primary min-h-[34px] px-3 text-[13px]">Done</button>
        <button type="button" onClick={stop} className="min-h-[34px] rounded-full px-3 text-[13px] text-slate-700 hover:bg-slate-100">Cancel</button>
        <span className="text-[11px] text-slate-500">Ctrl+Enter saves · Esc cancels · @ cites</span>
      </div>
      {editing !== 'references' && <ParagraphCheck key={editing} text={draft} section={chapters.find((c) => c.id === chapterId)?.title || (chapterId === 'abstract' ? 'Abstract' : '')} onUse={setDraft} />}
    </div>
  );

  const paragraph = (block, chapterId, onApply) => {
    if (editing === block.id) return <div key={block.id} data-sec={block.id}>{editor(chapterId, onApply)}</div>;
    if (block.kind === 'heading') {
      return (
        <h3 key={block.id} data-sec={block.id}
          onClick={() => startBlock(block)} role="presentation" title="Click to edit"
          className="mb-2 mt-5 cursor-text text-[16px] font-bold text-brand-900 hover:bg-slate-50" dir="auto">
          {chips(block.text.replace(/^#{1,3}\s+/, ''), chapterId)}
        </h3>
      );
    }
    // A figure of the uploaded file: it stays where it is; the pages view edits it.
    if (isFigure(block.text.trim())) {
      return <p key={block.id} data-sec={block.id} className="mb-3 rounded-[8px] border border-dashed border-slate-300 bg-slate-50 p-3 text-center text-[13px] text-slate-600">Figure {figureNumber(block.text.trim())}, kept as in your file. Open the pages view to see it.</p>;
    }
    if (block.kind === 'table' && block.text.split('\n').every(isTableRow)) {
      return (
        <div key={block.id} data-sec={block.id} onClick={() => startBlock(block)} role="presentation" title="Click to edit" className="mb-3 cursor-text overflow-x-auto">
          <table className="w-full border-collapse text-[13px] leading-5"><tbody>
            {block.text.split('\n').filter((r) => !isTableRule(r)).map((r, i) => <tr key={i} className={i ? '' : 'font-semibold'}>{rowCells(r).map((c, k) => <td key={k} dir="auto" className="border border-slate-300 px-2 py-1 align-top [overflow-wrap:break-word] [word-break:normal]">{chips(c, chapterId)}</td>)}</tr>)}
          </tbody></table>
        </div>
      );
    }
    if (block.kind === 'list') {
      return (
        <ul key={block.id} data-sec={block.id} onClick={() => startBlock(block)} role="presentation" title="Click to edit" className="mb-3 cursor-text space-y-1 ps-5 hover:bg-slate-50">
          {block.text.split('\n').map((line, i) => (
            <li key={i} className="list-disc text-[15px] leading-7" dir="auto">{chips(line.replace(/^\s*(?:[-*•]|\d{1,2}[.)])\s+/, ''), chapterId)}</li>
          ))}
        </ul>
      );
    }
    return (
      <p key={block.id} data-sec={block.id} onClick={() => startBlock(block)} role="presentation" title="Click to edit" dir="auto"
        className="mb-3 cursor-text whitespace-pre-wrap text-start text-[15px] leading-7 hover:bg-slate-50 sm:text-justify">
        {chips(block.text, chapterId)}
      </p>
    );
  };

  const visible = (state) => !onlyState || state === onlyState;
  const counts = { empty: 0, progress: 0, awaiting: 0, returned: 0, done: 0 };
  tree.rows.forEach((r) => { counts[r.state] = (counts[r.state] || 0) + 1; });

  return (
    <div className="lg:grid lg:grid-cols-[292px_minmax(0,1fr)] lg:items-start lg:gap-5">
      {/* The outline, beside the page, not above it */}
      <aside className="mb-3 space-y-2 lg:sticky lg:top-[68px] lg:mb-0 lg:max-h-[calc(100vh-5rem)] lg:overflow-y-auto lg:pe-1">
        <div className="hidden lg:block"><SourcePanel chip={chip} onClose={() => setChip(null)} /></div>
        {!chip && (
          <p className="card hidden p-2.5 text-[12px] leading-5 text-slate-600 lg:block">
            A citation in the text is a chip. Click it and the sentence of the paper behind it opens here, with the words the two share marked.
          </p>
        )}
        <div className="card p-2.5">
          <button type="button" onClick={() => setTreeOpen(!treeOpen)} className="mb-1.5 flex w-full items-baseline justify-between gap-2 text-start lg:pointer-events-none">
            <span className="text-[11px] font-bold uppercase tracking-wide text-slate-500">Manuscript</span>
            <span className="text-[11px] tabular-nums text-slate-500">{tree.done} of {tree.total} done<span className="lg:hidden">{treeOpen ? ' · hide' : ' · show'}</span></span>
          </button>
          <div className={treeOpen ? 'block' : 'hidden lg:block'}>
          <div className="mb-2 flex flex-wrap gap-1">
            <button type="button" onClick={() => setOnlyState('')} className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${onlyState ? 'bg-white text-slate-600 ring-1 ring-slate-200' : 'bg-brand-700 text-white'}`}>All</button>
            {Object.entries(counts).filter(([, n]) => n > 0).map(([state, n]) => (
              <button key={state} type="button" onClick={() => setOnlyState(onlyState === state ? '' : state)}
                className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold ${onlyState === state ? 'bg-brand-700 text-white' : 'bg-white text-slate-600 ring-1 ring-slate-200'}`}>
                <span className={`h-1.5 w-1.5 rounded-full ${STATE_LOOK[state].dot}`} aria-hidden="true" /> {STATE_LABEL[state]} {n}
              </button>
            ))}
          </div>
          {tree.rows.filter((r) => visible(r.state)).map((row) => (
            <TreeRow key={row.id} row={row} selected={selected} onGo={goTo} onApprove={approve}
              openMenu={openMenu} setOpenMenu={setOpenMenu} approvals={approvals} />
          ))}
          <button type="button" onClick={() => setChapters(renumberChapters([...chapters, { id: uid(), title: article ? 'New section' : `Chapter ${chapters.length + 1}`, body: '' }]))}
            className="mt-1.5 inline-flex items-center gap-1 rounded px-1.5 py-1 text-[12px] font-semibold text-brand-800 hover:bg-brand-50">
            <Plus size={13} aria-hidden="true" /> {article ? 'Add a part' : 'Add a chapter'}
          </button>
          </div>
        </div>
      </aside>

      {/* The manuscript, one scrolling page */}
      <div ref={page} className="card min-w-0 px-4 py-5 sm:px-8 sm:py-7">
        {/* On a phone the source pins under the header: no window over the page, nothing to dismiss */}
        {chip && <div className="sticky top-[64px] z-30 mb-3 lg:hidden"><SourcePanel chip={chip} onClose={() => setChip(null)} /></div>}
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2 border-b border-line pb-2">
          <p className="text-[12px] font-semibold text-slate-600">{tree.words.toLocaleString()} words · {refs.length} references</p>
          <p className="text-[11px] text-slate-500">Click any paragraph to edit it where it stands.</p>
        </div>

        {/* Abstract */}
        <section data-sec="abstract" id="sec-abstract" className="mb-8">
          <div className="mb-1 flex items-baseline justify-between gap-2">
            <h2 className="text-[20px] font-bold" id="abstract">Abstract</h2>
            <StateMark state={tree.rows[0].state} />
          </div>
          {editing === 'abstract' ? editor('abstract', setAbstract) : (
            abstract.trim()
              ? <p onClick={() => { setEditing('abstract'); setDraft(abstract); }} role="presentation" title="Click to edit"
                  className="cursor-text whitespace-pre-wrap text-justify text-[15px] leading-7 hover:bg-slate-50" dir="auto">{chips(abstract, 'abstract')}</p>
              : <button type="button" onClick={() => { setEditing('abstract'); setDraft(''); }} className="w-full rounded-[8px] border border-dashed border-slate-300 p-3 text-start text-[13px] text-slate-500">No abstract yet. Click to write it.</button>
          )}
        </section>

        {chapters.map((chapter) => {
          const row = tree.rows.find((r) => r.id === chapter.id);
          const sections = blocksOf(chapter.body, `${chapter.id}-`);
          return (
            <section key={chapter.id} data-sec={chapter.id} id={`sec-${chapter.id}`} className="mb-9">
              <div className="mb-1 flex items-start justify-between gap-2">
                {titleDraft?.id === chapter.id ? (
                  <input autoFocus value={titleDraft.title} dir="auto" aria-label="Chapter title"
                    onChange={(e) => setTitleDraft({ id: chapter.id, title: e.target.value })}
                    onBlur={() => { const t = titleDraft.title.trim(); if (t && t !== chapter.title) setChapters(chapters.map((c) => (c.id === chapter.id ? { ...c, title: t } : c))); setTitleDraft(null); }}
                    onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); if (e.key === 'Escape') setTitleDraft(null); }}
                    className="min-w-0 flex-1 rounded-[6px] border border-brand-600 bg-white px-1 text-[20px] font-bold leading-7 outline-none" />
                ) : (
                  <h2 onClick={() => setTitleDraft({ id: chapter.id, title: chapter.title || '' })} role="presentation" title="Click to rename"
                    className="min-w-0 flex-1 cursor-text text-[20px] font-bold leading-7 hover:bg-slate-50" dir="auto">{chapter.title || 'Untitled chapter'}</h2>
                )}
                <div className="flex shrink-0 items-center gap-1.5 pt-1">
                  <StateMark state={row.state} />
                  <span className="text-[11px] text-slate-500">{STATE_LABEL[row.state]}</span>
                  <button type="button" onClick={() => setChapters(renumberChapters(chapters.filter((c) => c.id !== chapter.id)))} aria-label={`Remove ${chapter.title}`} className="rounded p-0.5 text-slate-300 hover:text-red-600">
                    <Trash2 size={13} aria-hidden="true" />
                  </button>
                </div>
              </div>
              {editing === `${chapter.id}:body` ? editor(chapter.id, (text) => saveChapter(chapter, text)) : (
                <>
                  {sections.length === 0 && (
                    <button type="button" onClick={() => startChapterText(chapter)} className="w-full rounded-[8px] border border-dashed border-slate-300 p-3 text-start text-[13px] text-slate-500">
                      Nothing written here yet. Click to start this chapter.
                    </button>
                  )}
                  {sections.map((block) => (editing === block.id
                    ? <div key={block.id}>{editor(chapter.id, (text) => saveChapter(chapter, replaceBlock(chapter.body, block, text)))}</div>
                    : <div key={block.id}>{paragraph(block, chapter.id, (text) => saveChapter(chapter, replaceBlock(chapter.body, block, text)))}</div>))}
                  {sections.length > 0 && (
                    <div className="flex flex-wrap gap-2">
                      <button type="button" onClick={() => startChapterText(chapter)} className="inline-flex items-center gap-1 rounded-full px-2 py-1 text-[12px] font-semibold text-brand-800 hover:bg-brand-50">
                        <FileText size={13} aria-hidden="true" /> Edit this chapter's text
                      </button>
                      <button type="button" onClick={() => saveChapter(chapter, `${chapter.body || ''}\n\n## New section\n\n`)}
                        className="inline-flex items-center gap-1 rounded-full px-2 py-1 text-[12px] font-semibold text-brand-800 hover:bg-brand-50">
                        <Plus size={13} aria-hidden="true" /> Add a section
                      </button>
                    </div>
                  )}
                </>
              )}
            </section>
          );
        })}

        {/* References */}
        <section data-sec="references" id="sec-references">
          <div className="mb-1 flex items-baseline justify-between gap-2">
            <h2 className="text-[20px] font-bold">References</h2>
            <span className="text-[11px] text-slate-500">{refs.length} entries</span>
          </div>
          {editing === 'references' ? editor('references', setReferences) : (
            refs.length ? (
              <ol className="space-y-1">
                {refs.map((r) => {
                  const paper = libraryMatch(r, library);
                  return (
                    <li key={r.index} className="flex items-start gap-2 text-[13px] leading-5">
                      <span className="w-6 shrink-0 text-end tabular-nums text-slate-500">{r.number ?? r.index}.</span>
                      <button type="button" onClick={() => openChip({ marker: `[${r.number ?? r.index}]`, numbers: [r.number ?? r.index], keys: [] }, '', 'references')}
                        className="min-w-0 flex-1 text-start hover:bg-slate-50" dir="auto" title={paper ? 'Open this paper' : 'Not in your Library'}>
                        {r.raw}
                        {paper && <Link2 size={11} className="ms-1 inline text-brand-700" aria-hidden="true" />}
                      </button>
                    </li>
                  );
                })}
              </ol>
            ) : <button type="button" onClick={() => { setEditing('references'); setDraft(''); }} className="w-full rounded-[8px] border border-dashed border-slate-300 p-3 text-start text-[13px] text-slate-500">No references yet. Click to paste the list.</button>
          )}
          {editing !== 'references' && refs.length > 0 && (
            <button type="button" onClick={() => { setEditing('references'); setDraft(references || ''); }} className="mt-2 rounded-full px-2 py-1 text-[12px] font-semibold text-brand-800 hover:bg-brand-50">Edit the list</button>
          )}
        </section>
      </div>

    </div>
  );
}

/** The sentence of the text that holds a citation, so the chip can show what it is meant to support. */
function claimAt(text, start) {
  const whole = String(text || '');
  const before = whole.slice(0, start);
  const from = Math.max(before.lastIndexOf('. '), before.lastIndexOf('.\n'), before.lastIndexOf('\n\n')) + 1;
  const after = whole.slice(start);
  const stop = ['. ', '.\n', '? ', '! '].map((s) => after.indexOf(s)).filter((i) => i >= 0);
  const to = stop.length ? start + Math.min(...stop) + 1 : whole.length;
  return whole.slice(from, to).trim();
}
