import { useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { Loader2, ShieldCheck } from 'lucide-react';
import { ErrorNote, Page } from '../components/ui.jsx';
import DocumentCheck from '../components/DocumentCheck.jsx';
import DeepChecks from '../components/DeepChecks.jsx';
import GapFix from '../components/GapFix.jsx';
import SubmitPapers from '../components/SubmitPapers.jsx';
import JournalTest from '../components/JournalTest.jsx';
import { AiStatementAdd } from '../components/AiStatement.jsx';
import { ManuscriptReview } from '../components/ManuscriptStart.jsx';
import { resolveScope } from '../lib/projectscope.js';
import { usePick } from '../lib/pick.js';
import { originProjectId } from '../lib/projects.js';
import { useArabic } from '../lib/lang.js';
import { getStore, useStore } from '../lib/store.js';
import { dataTests, projectDataset, readyDataset } from '../lib/projectdata.js';
import { suggestPlan } from '../lib/quality.js';
import { addInOne, checkNow, useCorrections, useTextCheck } from '../lib/useOneCheck.js';
import { applyFix, docText, newDoc } from '../lib/tracked.js';
import { addOne } from '../lib/addfinding.js';
import { flatText, recheck, reword, rowOf, takeBack, withRows } from '../lib/handled.js';
import { renumberDoc } from '../lib/renumber.js';
import { verifyNewBatch } from '../lib/verifyrunner.js';
import { checkRetractionsAndAccess } from '../lib/sources.js';
import { extractDois } from '../lib/readiness.js';
import { thesisKey, thesisWords } from '../lib/thesisStore.js';

/** Check my document: the project's own paper, or any text pasted here, with the same list and the same count. */
export default function Check() {
  const arabic = useArabic();
  const L = (en, ar) => (arabic ? ar : en);
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const [projects] = useStore('projects', []);
  // Every project with something to read: a paper read already, or chapters written here (report on 1.0.224, B3).
  const withPaper = (projects || []).filter((p) => p?.manuscript?.analysis || (p?.id && thesisWords(p.id) >= 30));
  const { pathname, search } = useLocation();
  const picked = usePick();
  const [active] = useStore('activeProject', null);
  const scope = resolveScope({ pathname, search, projects, picked, origin: originProjectId(pathname, search), active });
  const here = scope.project || (scope.source === 'default' ? withPaper[0] : null);
  const project = here && withPaper.find(p => p.id === here.id);
  const want = here?.id || null;
  const pick = (id) => setParams(id ? { project: id } : { text: '1' });
  return (
    <div className="mod-writing"><Page title={L('Check my document', 'افحص مستندي')} subtitle={L('References, writing, results and methods, as one list with one count', 'المراجع والكتابة والنتائج والمنهجية في قائمة واحدة وعدد واحد')}>
      {withPaper.length > 0 && (
        <label className="block text-[14px] font-semibold">{L('What to check', 'ماذا أفحص')}
          <select className="input mt-1" value={here?.id || ''} onChange={(e) => pick(e.target.value)}>
            {(here && !withPaper.some(p => p.id === here.id) ? [here, ...withPaper] : withPaper).map((p) => <option key={p.id} value={p.id}>{p.name || L('Untitled project', 'مشروع بلا اسم')}</option>)}
            <option value="">{L('Another text', 'نص آخر')}</option>
          </select>
        </label>
      )}
      {project?.manuscript?.analysis
        ? <ManuscriptReview key={`${project.id}:${project.manuscript.at}`} project={project} L={L} arabic={arabic} onOpen={(to) => navigate(to)} page="check" send={params.get('open') === 'send'} />
        : <TextCheck key={(project || here)?.id || 'text'} project={project || here} L={L} active={want} open={params.get('open')} onOpen={(to) => navigate(to)} />}
    </Page></div>
  );
}

/** The chapters written in the app for a project with no paper yet, or in no project, as one text. */
function chaptersText(projectId) {
  const of = projectId || '';
  if (!thesisWords(of)) return '';
  const chapters = getStore(thesisKey('thesisChapters', of), []);
  const refs = getStore(thesisKey('thesisReferences', of), '');
  const abstract = getStore(thesisKey('thesisAbstract', of), '');
  return [abstract && `Abstract\n${abstract}`, ...(Array.isArray(chapters) ? chapters : []).filter((c) => c && typeof c === 'object').map((c) => `${c.title || ''}\n${c.body || ''}`), refs && `References\n${refs}`].filter(Boolean).join('\n\n');
}

const NO_DATA = {};
function TextCheck({ L, active, project = null, open, onOpen }) {
  const [text, setText] = useState(() => (project ? chaptersText(project.id) : ''));
  const [checks, setChecks] = useState(null);
  const [retracted, setRetracted] = useState([]);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [left, setLeft] = useState({});
  const [rows, setRows] = useState([]); // what was added on this page, as folded rows with their badge
  const [layers, saveLayers] = useState(null);
  const [trust] = useStore('trust', {});
  const own = useMemo(() => chaptersText(project?.id || active) || (project ? '' : chaptersText('')), [project, active]);
  // The project's own data file is what its results are compared with.
  const [datasets] = useStore('datasets', []);
  const dataset = useMemo(() => readyDataset(projectDataset(project, datasets)), [project, datasets]);
  const corrections = useCorrections(project, project ? text : '');
  const ofData = useMemo(() => (dataset?.records?.length ? { dataset, plan: suggestPlan(dataset.fields, dataset.records), corrections, tests: dataTests(project) } : NO_DATA), [dataset, corrections, project]);
  const doc = useMemo(() => (text.trim() ? newDoc(text) : null), [text]);
  const more = useMemo(() => ({ projectId: project?.id || "", checks, left, layers, papers: retracted, aiUses: trust?.all?.aiUses ?? null, refsRunning: Boolean(busy), handled: rows.filter((r) => r.words), ...ofData }), [project?.id, checks, left, layers, retracted, trust, busy, rows, ofData]);
  const check = useTextCheck(text, more);
  const refs = check?.analysis.references || [];

  const change = setText;
  const typed = (next) => { setText(next); setChecks(null); setRetracted([]); clear(); };
  const clear = () => { saveLayers(null); setLeft({}); setRows([]); };
  const apply = (list) => {
    let d = doc;
    let ok = 0;
    let failed = 0;
    let last = null;
    for (const c of list) { try { const out = applyFix(d, c); d = out.doc; last = out; ok += 1; } catch { failed += 1; } }
    if (!ok) throw new Error(L('Your text here has changed, so this no longer fits.', 'تغيّر نصك هنا، فلم يعد هذا يناسبه.'));
    change(docText(d));
    return { ok, failed, placed: list.map((_, k) => k), steps: [], where: last.where };
  };
  const checkRefs = async () => {
    setError('');
    try {
      await verifyNewBatch(refs, { arabic: L(false, true),
        onProgress: (done, total, results) => {
          setBusy(`${Math.min(done + 1, total)} / ${total}`);
          if (done) setChecks(results);
        } });
      const dois = extractDois(check.refText || text);
      if (dois.length) {
        const found = await checkRetractionsAndAccess(dois.map((doi) => ({ doi })));
        setRetracted(dois.filter((d) => found.get(d)?.retracted).map((doi) => ({ doi, title: refs.find((r) => String(r.raw).toLowerCase().includes(doi.toLowerCase()))?.raw || doi, retracted: true })));
      }
    } catch (e) { setError(e.message || String(e)); }
    setBusy('');
  };
  const settle = (d) => change(docText(d));
  // Each Undo puts back the text as it was before that one thing, while nothing has been changed since.
  const now = useRef('');
  now.current = text;
  const undoTo = (was, is) => () => { if (now.current !== is) throw new Error(L('Your text has changed since. Edit it above.', 'تغيّر نصك منذ ذلك. عدّله أعلاه.')); setText(was); };
  const back = useRef(new Map()); // row key -> its own undo, while nothing was changed after it
  const note = (list, was, is) => {
    list.forEach((r) => back.current.set(r.k, undoTo(was, is)));
    setRows((x) => withRows(x, list));
  };
  const drop = (keys) => setRows((x) => x.filter((r) => !keys.includes(r.k)));
  const putFinding = (f, how = {}) => {
    const out = addOne(doc, f, how);
    const is = docText(out.doc);
    const row = rowOf(f, { words: out.words || '', fix: how.fix, steps: ['text'] });
    settle(out.doc); note([row], text, is);
    return { at: out.where, undo: () => { undoTo(text, is)(); drop([row.k]); } };
  };
  const flatNow = useMemo(() => flatText(text), [text]);
  const record = {
    rows, text: flatNow,
    undo: (row) => { try { back.current.get(row.k)(); } catch { settle(takeBack(newDoc(now.current), row)); } drop([row.k]); },
    change: (row, words) => { settle(reword(newDoc(now.current), row, words)); back.current.delete(row.k); setRows((x) => x.map((r) => (r.k === row.k ? { ...r, words } : r))); },
    recheck: async (row) => recheck(row, await checkNow('paste'), flatText(now.current)),
  };
  const putFindings = async (list, { whole = false, look = false } = {}) => {
    const out = await addInOne('paste', doc, list, { whole, look });
    if (now.current !== text) throw new Error(L('Your text changed while they were being added. Press it again.', 'تغيّر نصك أثناء الإضافة. اضغط مجددًا.'));
    const is = docText(out.doc);
    const list2 = out.done.map((r) => rowOf(r.f, { words: r.words || '', steps: ['text'] }));
    // One undo for all of them; each alone is taken back by its words.
    if (out.done.length) { settle(out.doc); setRows((x) => withRows(x, list2)); }
    return { ok: out.done.length, failed: out.failed.length, ids: out.done.map((r) => r.f.id), undo: out.done.length ? () => { undoTo(text, is)(); drop(list2.map((r) => r.k)); } : null };
  };
  const order = () => {
    const out = renumberDoc(doc);
    if (!out.ok) throw new Error(L('I could not read a numbered list in your text, so the numbers stay as they are.', 'لم أتمكن من قراءة قائمة مرقمة في نصك، فتبقى الأرقام كما هي.'));
    settle(out.doc);
    return { said: L('Every reference number is in order now.', 'كل أرقام المراجع مرتبة الآن.'), undo: undoTo(text, docText(out.doc)) };
  };
  const toolFor = (f) => {
    if (f.kind === 'ai-statement') return { en: 'Write it here', ar: 'اكتبه هنا', body: () => <AiStatementAdd L={L} onAdd={(words) => apply([{ kind: 'statement', heading: 'Use of artificial intelligence', text: words, why: 'AI-use statement' }])} /> };
    if (!f.gap) return null;
    return { en: 'Fix it here', ar: 'أصلحه هنا', body: () => <GapFix bare gap={f.as ? { ...f.gap, id: f.as } : f.gap} analysis={check.analysis} text={text} L={L} project={null} onApply={(c) => apply([c]).where} onApplyMany={apply} onOpen={onOpen} /> };
  };
  const verify = refs.length > 0 && (
    <div className="space-y-2">
      <button type="button" disabled={Boolean(busy)} onClick={checkRefs} className="btn-soft inline-flex min-h-[44px] items-center gap-1.5 px-4 text-[14px]">
        {busy ? <Loader2 size={16} className="animate-spin" aria-hidden="true" /> : <ShieldCheck size={16} aria-hidden="true" />}
        {busy ? L(`Checking ${busy}`, `أفحص ${busy}`) : L(`Check all ${refs.length} references`, `افحص كل المراجع (${refs.length})`)}
      </button>
      <ErrorNote error={error} />
    </div>
  );
  return (
    <>
      <section className="card space-y-3">
        <label className="block text-[14px] font-semibold">{L('Your text, with its reference list', 'نصك مع قائمة مراجعه')}
          <textarea className="input mt-1 min-h-[180px]" dir="auto" value={text} onChange={(e) => typed(e.target.value)}
            placeholder={L('Paste the paper or chapter. Put the word References on its own line above the list.', 'الصق الورقة أو الفصل. ضع كلمة References في سطر وحدها فوق القائمة.')} />
        </label>
        <div className="flex flex-wrap items-center gap-2">
          {own && text !== own && <button type="button" className="btn-soft min-h-[44px] px-4 text-[14px]" onClick={() => typed(own)}>{L('Use the chapters I wrote here', 'استخدم الفصول التي كتبتها هنا')}</button>}
          {text.trim() && <span className="muted text-[13px]">{L(`${text.trim().split(/\s+/).length.toLocaleString()} words`, `${text.trim().split(/\s+/).length.toLocaleString()} كلمة`)}</span>}
        </div>
      </section>
      {text.trim().split(/\s+/).length >= 30 && (
        <DocumentCheck check={check} L={L} doc={doc} scope="paste" put={putFinding} putAll={putFindings} order={order} tool={toolFor} record={record}
          leave={(f, on) => setLeft((x) => { const n = { ...x }; if (on) n[f.id] = Date.now(); else delete n[f.id]; return n; })}
          layers={layers} saveLayers={saveLayers} onOpen={onOpen} lineExtra={{ references: verify, front: <JournalTest body={check?.body || ''} L={L} /> }} />
      )}
      {text.trim() && <DeepChecks text={text} guideline={check?.analysis.design?.guideline} L={L} />}
      <SubmitPapers reportText={text} body={check?.body || ''} refText={check?.refText || ''} scope="paste" L={L} startOpen={open === 'send'} />
      {text.trim() && (
        <button type="button" onClick={() => onOpen('/studio?tab=originality')} className="btn-soft min-h-[46px] w-full px-4 text-[14px]">{L('Before you submit: see if your wording matches other papers', 'قبل الإرسال: انظر هل تطابق صياغتك أوراقًا أخرى')}</button>
      )}
    </>
  );
}
