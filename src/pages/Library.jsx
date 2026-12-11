import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { FolderPlus, ListTree, Loader2, MessagesSquare, Network, Search, ShieldAlert, Sparkles, Swords, Table2, Trash2, Upload } from 'lucide-react';
import { Page, PaperCard, CopyButton, AiText, ErrorNote, ListenButton, NeedKeyNote } from '../components/ui.jsx';
import { getStore, useStore, uid } from '../lib/store.js';
import { askLibrary, contradictions, evidenceTable, literatureReview, reviewOutline, verifyAgainstSources, hasKey } from '../lib/ai.js';
import { checkRetractionsAndAccess, citationNetwork } from '../lib/sources.js';
import { backupLibrary, restoreLibrary } from '../lib/idb.js';
import { embedTexts, cosine } from '../lib/embeddings.js';
import { parseImport } from '../lib/importers.js';
import { mapZoteroItems, newPapersOnly, zoteroCollections, zoteroItems, zoteroWhoAmI } from '../lib/zotero.js';
import { bibtex } from '../lib/citations.js';
import { STYLES } from '../lib/citations.js';
import { JournalClubSection } from '../components/round2b.jsx';

export default function Library() {
  const [library, setLibrary] = useStore('library', []);
  const [projects, setProjects] = useStore('projects', []);
  const [settings] = useStore('settings', {});
  // Opens on the project you are working in, when there is one.
  const [activeProject, setActiveProject] = useState(() => {
    const current = getStore('activeProject', null);
    return getStore('projects', []).some((p) => p.id === current) ? current : 'all';
  });
  const [newProject, setNewProject] = useState('');
  const [selected, setSelected] = useState(new Set());
  const [topic, setTopic] = useState('');
  const [output, setOutput] = useState('');
  const [outputTitle, setOutputTitle] = useState('');
  const [busy, setBusy] = useState('');
  const [question, setQuestion] = useState('');
  const [importText, setImportText] = useState('');
  const [importNote, setImportNote] = useState('');
  const [tagFilter, setTagFilter] = useState('');
  const [network, setNetwork] = useState(null);
  const [searchText, setSearchText] = useState('');
  const [semanticIds, setSemanticIds] = useState(null);
  const [error, setError] = useState('');

  const allTags = useMemo(
    () => [...new Set(library.flatMap((p) => p.tags || []))].sort(),
    [library],
  );
  const visible = useMemo(() => {
    let list = library.filter((p) =>
      (activeProject === 'all' || (p.projectId || null) === (activeProject === 'none' ? null : activeProject))
      && (!tagFilter || (p.tags || []).includes(tagFilter)));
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
    return list;
  }, [library, activeProject, tagFilter, searchText, semanticIds]);

  const semanticSearch = async () => {
    if (!searchText.trim()) return;
    setBusy('search'); setError('');
    try {
      const pool = library.filter((p) => p.abstract).slice(0, 120);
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

  const runAi = async (kind) => {
    setBusy(kind); setError(''); setOutput('');
    try {
      if (kind === 'table') {
        setOutputTitle('Synthesis matrix');
        setOutput(await evidenceTable(chosen));
      } else if (kind === 'outline') {
        setOutputTitle('Literature review outline');
        setOutput(await reviewOutline(chosen, topic || projects.find((p) => p.id === activeProject)?.name || 'the selected topic'));
      } else if (kind === 'ask') {
        setOutputTitle('Answer from your sources (verified)');
        const sources = chosen.length ? chosen : visible;
        const draft = await askLibrary(sources, question);
        setOutput(await verifyAgainstSources(draft, sources));
      } else if (kind === 'clash') {
        setOutputTitle('Where the papers disagree');
        setOutput(await contradictions(chosen));
      } else {
        setOutputTitle('Literature review draft (verified)');
        const draft = await literatureReview(chosen, topic || projects.find((p) => p.id === activeProject)?.name || 'the selected topic', styleName);
        setOutput(await verifyAgainstSources(draft, chosen));
      }
    } catch (e) {
      setError(e.message);
    }
    setBusy('');
  };

  return (
    <Page title="Library & review" subtitle="Your saved papers, organised into projects">
      <div className="flex flex-wrap gap-2">
        <button className={`chip ${activeProject === 'all' ? 'chip-on' : ''}`} onClick={() => setActiveProject('all')}>
          All ({library.length})
        </button>
        {projects.map((p) => (
          <button key={p.id} className={`chip ${activeProject === p.id ? 'chip-on' : ''}`} onClick={() => setActiveProject(p.id)}>
            {p.name} ({library.filter((x) => x.projectId === p.id).length})
          </button>
        ))}
        <button className={`chip ${activeProject === 'none' ? 'chip-on' : ''}`} onClick={() => setActiveProject('none')}>
          Unfiled ({library.filter((x) => !x.projectId).length})
        </button>
      </div>

      {allTags.length > 0 && (
        <div className="flex flex-wrap gap-2">
          <button className={`chip ${!tagFilter ? 'chip-on' : ''}`} onClick={() => setTagFilter('')}>All tags</button>
          {allTags.map((t) => (
            <button key={t} className={`chip ${tagFilter === t ? 'chip-on' : ''}`} onClick={() => setTagFilter(t)}>
              #{t}
            </button>
          ))}
        </div>
      )}

      <div className="card flex gap-2">
        <input
          className="input flex-1"
          value={newProject}
          onChange={(e) => setNewProject(e.target.value)}
          placeholder="New project — e.g. Zinc in diarrhoea thesis"
          onKeyDown={(e) => e.key === 'Enter' && addProject()}
        />
        <button className="btn-soft shrink-0 px-3" onClick={addProject} disabled={!newProject.trim()}>
          <FolderPlus size={18} /> Add
        </button>
      </div>

      {!library.length && (
        <p className="card muted text-sm font-semibold">
          Nothing saved yet. Search in <Link to="/literature" className="font-extrabold text-brand-800 underline">Literature</Link> and tap Save on the papers that matter.
        </p>
      )}

      {visible.length > 0 && (
        <section className="card space-y-3">
          <p className="eyebrow">Build from selected papers ({chosen.length} chosen)</p>
          {!hasKey() && <NeedKeyNote />}
          <input
            className="input"
            value={topic}
            onChange={(e) => setTopic(e.target.value)}
            placeholder="Review topic — e.g. zinc supplementation in childhood diarrhoea"
          />
          <div className="flex flex-wrap gap-2">
            <button className="btn-primary px-4" disabled={chosen.length < 2 || Boolean(busy)} onClick={() => runAi('review')}>
              {busy === 'review' ? <Loader2 size={18} className="animate-spin" /> : <Sparkles size={18} />}
              Draft literature review
            </button>
            <button className="btn-soft px-4" disabled={chosen.length < 2 || Boolean(busy)} onClick={() => runAi('table')}>
              {busy === 'table' ? <Loader2 size={18} className="animate-spin" /> : <Table2 size={18} />}
              Synthesis matrix
            </button>
            <button className="btn-soft px-4" disabled={chosen.length < 2 || Boolean(busy)} onClick={() => runAi('outline')}>
              {busy === 'outline' ? <Loader2 size={18} className="animate-spin" /> : <ListTree size={18} />}
              Review outline
            </button>
            <button className="btn-soft px-4" disabled={chosen.length < 2 || Boolean(busy)} onClick={() => runAi('clash')}>
              {busy === 'clash' ? <Loader2 size={18} className="animate-spin" /> : <Swords size={18} />}
              Find contradictions
            </button>
            <button
              className="btn-soft px-4"
              disabled={chosen.length < 1 || Boolean(busy)}
              onClick={async () => {
                setBusy('network'); setError(''); setNetwork(null);
                try { setNetwork(await citationNetwork(chosen)); }
                catch (e) { setError(e.message); }
                setBusy('');
              }}
            >
              {busy === 'network' ? <Loader2 size={18} className="animate-spin" /> : <Network size={18} />}
              Citation network
            </button>
            <button
              className="btn-soft px-4"
              disabled={!visible.some((p) => p.doi) || Boolean(busy)}
              onClick={async () => {
                setBusy('retract'); setError('');
                const found = await checkRetractionsAndAccess(visible);
                setLibrary(library.map((p) => {
                  const hit = p.doi && found.get(p.doi.toLowerCase());
                  return hit ? { ...p, retracted: hit.retracted, oaPdf: hit.oaPdf } : p;
                }));
                const bad = [...found.values()].filter((x) => x.retracted).length;
                setOutputTitle('Retraction check');
                setOutput(bad
                  ? `⚠ ${bad} retracted paper${bad === 1 ? '' : 's'} found among those shown — flagged in red below. Do not cite.`
                  : 'No retracted papers among those shown (checked against OpenAlex). Free legal PDFs, where they exist, now appear on each paper.');
                setBusy('');
              }}
            >
              {busy === 'retract' ? <Loader2 size={18} className="animate-spin" /> : <ShieldAlert size={18} />}
              Check retractions
            </button>
            <button
              className="btn-soft px-4"
              disabled={!visible.some((p) => p.doi) || Boolean(busy)}
              onClick={async () => {
                setBusy('verify'); setError('');
                const withDoi = visible.filter((p) => p.doi);
                const found = await checkRetractionsAndAccess(withDoi);
                const missing = withDoi.filter((p) => !found.has(p.doi.toLowerCase()));
                setOutputTitle('Reference existence check');
                setOutput(missing.length
                  ? `⚠ ${missing.length} reference(s) could not be verified against OpenAlex — check these DOIs by hand before citing: ${missing.map((p) => p.doi).join(', ')}`
                  : `✓ All ${withDoi.length} DOI references verified as real publications.`);
                setBusy('');
              }}
            >
              {busy === 'verify' ? <Loader2 size={18} className="animate-spin" /> : <ShieldAlert size={18} />}
              Verify references exist
            </button>
            <button
              className="btn-soft px-4"
              onClick={async () => {
                await backupLibrary(library);
                setOutputTitle('Offline backup');
                setOutput(`Library backed up on this device (${library.length} papers). It survives browser-data clearing and works offline.`);
              }}
            >
              Back up library offline
            </button>
            <button
              className="btn-soft px-4"
              onClick={async () => {
                const backup = await restoreLibrary();
                if (!backup?.library?.length) {
                  setOutputTitle('Offline backup');
                  setOutput('No offline backup found on this device yet.');
                  return;
                }
                const known = new Set(library.map((p) => p.id));
                const restored = backup.library.filter((p) => !known.has(p.id));
                setLibrary([...restored, ...library]);
                setOutputTitle('Offline backup');
                setOutput(`Restored ${restored.length} paper(s) from the offline backup of ${new Date(backup.savedAt).toLocaleDateString()}.`);
              }}
            >
              Restore from backup
            </button>
          </div>
          {network && (
            <div className="space-y-3 rounded-2xl bg-brand-50/60 p-3">
              <p className="eyebrow">Missing from your set — ranked by links to your papers</p>
              {!network.length && <p className="muted text-sm font-semibold">No connected papers traced — your set may already cover its neighbourhood.</p>}
              {network.map(({ paper: np, links }) => (
                <div key={np.id} className="space-y-1">
                  <p className="px-1 text-[13px] font-extrabold text-brand-800">Connects to {links} of your paper{links === 1 ? '' : 's'}</p>
                  <PaperCard paper={np} saved={library.some((p) => p.id === np.id)} hideRelated />
                </div>
              ))}
            </div>
          )}
          <div className="flex gap-2">
            <input
              className="input flex-1"
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
              placeholder="Ask your sources — e.g. Where do the findings disagree?"
              onKeyDown={(e) => e.key === 'Enter' && question.trim() && runAi('ask')}
            />
            <button className="btn-soft shrink-0 px-4" disabled={!question.trim() || Boolean(busy)} onClick={() => runAi('ask')}>
              {busy === 'ask' ? <Loader2 size={18} className="animate-spin" /> : <MessagesSquare size={18} />}
              Ask
            </button>
          </div>
          <p className="muted text-[13px]">
            Answers come only from {chosen.length ? 'the ticked papers' : 'the papers shown'}, each claim cited (Author, Year) so you can verify it — the NotebookLM discipline, on your own library.
          </p>
          <p className="muted text-[13px]">
            Tick papers below first. Drafts cite only the papers you selected, in {styleName} style — change it in Settings.
          </p>
          <ErrorNote error={error} />
          {output && (
            <div className="rounded-2xl bg-brand-50 p-3.5">
              <p className="eyebrow mb-1.5">{outputTitle}</p>
              <AiText text={output} />
              <div className="mt-2 flex flex-wrap gap-2">
                <CopyButton text={output} label="Copy" />
                <ListenButton text={output} label="Listen" />
              </div>
            </div>
          )}
        </section>
      )}

      {library.length > 3 && (
        <div className="card flex gap-2">
          <input
            className="input flex-1"
            value={searchText}
            onChange={(e) => { setSearchText(e.target.value); setSemanticIds(null); }}
            placeholder="Search your library — keywords filter instantly"
          />
          <button className="btn-soft shrink-0 px-3" disabled={!searchText.trim() || Boolean(busy)} onClick={semanticSearch}>
            {busy === 'search' ? <Loader2 size={17} className="animate-spin" /> : <Search size={17} />}
            By meaning
          </button>
        </div>
      )}

      <ZoteroImport
        library={library}
        projectId={activeProject !== 'all' && activeProject !== 'none' ? activeProject : null}
        onImport={(papers) => setLibrary([...papers, ...(getStore('library') || [])])}
      />

      <details className="card">
        <summary className="flex cursor-pointer items-center gap-2 text-[15px] font-extrabold">
          <Upload size={18} className="text-brand-700" /> Import a file (Zotero, Mendeley) · Export BibTeX
        </summary>
        <p className="muted mt-2 text-sm leading-relaxed">
          In Zotero: select a collection → right-click → Export Collection → BibTeX or RIS.
          Paste the file's text here; papers land in the project you are viewing.
          Organise projects by review theme, not by author.
        </p>
        <textarea
          className="input mt-3 min-h-[110px] text-sm leading-relaxed"
          value={importText}
          onChange={(e) => setImportText(e.target.value)}
          placeholder="@article{...}  or  TY  - JOUR ..."
        />
        <div className="mt-2.5 flex flex-wrap gap-2">
          <button
            className="btn-primary px-4"
            disabled={!importText.trim()}
            onClick={() => {
              const papers = parseImport(importText);
              if (!papers.length) { setImportNote('Nothing recognised — paste a BibTeX or RIS export.'); return; }
              const projectId = activeProject !== 'all' && activeProject !== 'none' ? activeProject : null;
              setLibrary([...papers.map((p) => ({ ...p, projectId, savedAt: Date.now() })), ...library]);
              setImportText('');
              setImportNote(`Imported ${papers.length} paper${papers.length === 1 ? '' : 's'}.`);
            }}
          >
            Import papers
          </button>
          {visible.length > 0 && (
            <CopyButton text={visible.map(bibtex).join('\n\n')} label="Copy shown papers as BibTeX" />
          )}
        </div>
        {importNote && <p className="mt-2 text-sm font-semibold text-brand-800">{importNote}</p>}
      </details>

      {visible.map((paper) => (
        <div key={paper.id} className="space-y-2">
          <label className="flex cursor-pointer items-center gap-2 px-1 text-sm font-bold text-slate-600">
            <input
              type="checkbox"
              className="h-5 w-5 accent-[#233A8C]"
              checked={selected.has(paper.id)}
              onChange={() => toggle(paper.id)}
            />
            Use in review / table
          </label>
          <PaperCard paper={paper} saved>
            <select
              className="input min-h-[40px] w-auto px-2 text-sm"
              value={paper.projectId || ''}
              onChange={(e) => setLibrary(library.map((p) => (p.id === paper.id ? { ...p, projectId: e.target.value || null } : p)))}
              aria-label="Project"
            >
              <option value="">Unfiled</option>
              {projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
            <button
              className="btn-ghost min-h-[40px] px-3 text-sm text-red-600"
              onClick={() => setLibrary(library.filter((p) => p.id !== paper.id))}
            >
              <Trash2 size={16} /> Remove
            </button>
          </PaperCard>
          <details className="card !p-3.5">
            <summary className="cursor-pointer text-sm font-extrabold text-slate-600">
              Tags & note{(paper.tags || []).length ? ` — ${(paper.tags || []).map((t) => `#${t}`).join(' ')}` : ''}
            </summary>
            <input
              className="input mt-2.5 text-sm"
              defaultValue={(paper.tags || []).join(', ')}
              placeholder="Tags, comma-separated — e.g. RCT, under-five, Sudan"
              onBlur={(e) => setLibrary(library.map((p) => (p.id === paper.id
                ? { ...p, tags: e.target.value.split(',').map((t) => t.trim().replace(/^#/, '')).filter(Boolean) }
                : p)))}
            />
            <textarea
              className="input mt-2.5 min-h-[70px] text-sm leading-relaxed"
              defaultValue={paper.note || ''}
              placeholder="Your note — why this paper matters, what to check in the full text…"
              onBlur={(e) => setLibrary(library.map((p) => (p.id === paper.id ? { ...p, note: e.target.value } : p)))}
            />
          </details>
        </div>
      ))}
          <JournalClubSection />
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
    <details className="card">
      <summary className="flex cursor-pointer items-center gap-2 text-[15px] font-extrabold">
        <Upload size={18} className="text-brand-700" /> Import from your Zotero library
      </summary>
      <p className="muted mt-2 text-sm leading-relaxed">
        Brings in papers with their tags, notes and collections. Make a read-only key at
        zotero.org: Settings, then Security, then Create new private key, with only
        "Allow library access" ticked. The key stays on this device. Nothing is changed in Zotero.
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
    </details>
  );
}
