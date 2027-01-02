import { workflowToolUrl } from '../lib/workflowNavigation.js';
import { useMemo, useState } from 'react';
import { Link, useLocation, useSearchParams } from 'react-router-dom';
import {
  BookOpenCheck, Copy, Download, ExternalLink, FileSpreadsheet, FileText, FileUp, GitCompareArrows, GraduationCap, Loader2, MessagesSquare,
  Plus, Table2, Trash2, X, Languages, Scale,
} from 'lucide-react';
import { Page, ErrorNote, NeedKeyNote } from '../components/ui.jsx';
import { Cell, CitedAnswer, Fold, RunPlan } from '../components/ReadingParts.jsx';
import { ReadingProvenance } from '../components/Provenance.jsx';
import GuidedReading from '../components/GuidedReading.jsx';
import { runTableReview, stopTableReview } from '../lib/pipelinerunner.js';
import { markdownToDocx } from '../lib/docx.js';
import { useStore } from '../lib/store.js';
import Appraise from '../components/Appraise.jsx';
import ExplainInArabic from '../components/ExplainInArabic.jsx';
import { explicitScope } from '../lib/projectscope.js';
import { projectForPath } from '../lib/projects.js';
import { scopedEvidencePapers, readingArtifactsFor } from '../lib/evidenceWorkspace.js';
import { hasKey } from '../lib/ai.js';
import { useArabic } from '../lib/lang.js';
import { countPapers } from '../lib/plural.js';
import { saveToDevice } from '../lib/saveFile.js';
import { COLUMNS, DEFAULT_COLUMNS, SUMMARY_PARTS, columnOf, fileNameFor, metaRows, rankForQuestion, tableMarkdown, tableRows, toCsv } from '../lib/reading.js';
import {
  addPdf, fetchRefTexts, newTable, pauseItem, projectRefs, removeDoc, removeItem, resolve, runCited, runCompare,
  runSummary, runTable, sortedRows, useReadingLive,
} from '../lib/readingrunner.js';

const ASPECTS = ['design', 'participants', 'intervention', 'outcomes', 'duration', 'limitations', 'region'];

// Reading papers with AI, in one page: pick the papers (Library, your
// paper's reference list, or PDFs you upload), then build an extraction
// table from a research question, summarise one paper with suggested
// questions, compare papers side by side, and ask questions whose every
// statement names the paper and page. Everything checks the AI's quoted
// words against the paper itself.
export default function Read(){
  const {pathname,search}=useLocation();
  const [account]=useStore('account',null);
  const explicit=explicitScope(pathname,search);
  const scope=explicit?explicit.id:projectForPath(pathname,search)?.project?.id||null;
  // Parameter/project switches reset selection so old text cannot be sent from
  // a different project's screen.
  return <ReadingWorkspace key={JSON.stringify([account?.uid,scope,new URLSearchParams(search).get('paper')])} projectId={scope}/>;
}
function ReadingWorkspace({projectId}) {
  const arabic = useArabic();
  const L = (en, ar) => (arabic ? ar : en);
  const [params] = useSearchParams();
  const [library] = useStore('library', []);
  const [projects] = useStore('projects', []);
  const [allDocs] = useStore('readingDocs', []);
  const [pipelines] = useStore('pipelines', []);
  const [readingText] = useStore('readingText', {});
  const [allSaved] = useStore('reading', []);
  const [proposals] = useStore('proposals',[]);
  const [pick, setPick] = useStore('readingPick', []);
  const projectLibrary=scopedEvidencePapers(library,projectId,proposals);
  const projectPick=pick.filter(id=>projectLibrary.some(p=>p.id===id));
  const readingDocs=allDocs.filter(d=>(d.pipeline ? pipelines.find(p=>p.id===d.pipeline)?.projectId||d.projectId||null : d.projectId||null)===(projectId||null));
  const saved=readingArtifactsFor(allSaved,projectId,projectLibrary,readingDocs);
  const deliberatePick = params.get('selection') === '1' || (!projectId && params.get('text') !== '1');
  const requestedPaper = params.get('paper') || '';
  const scopedPaper = projectLibrary.some(p=>p.id===requestedPaper) ? requestedPaper : '';
  const fromStage = params.get('fromStage') || 'literature';
  const [open, setOpen] = useState(() => new Set((params.get('open') || 'papers').split(',')));
  const toggle = (k) => setOpen((s) => { const n = new Set(s); if (n.has(k)) n.delete(k); else n.add(k); return n; });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState('');
  const [note, setNote] = useState('');
  // A reading made after this page opened is read now; anything older is a replay, and
  // says so with its date and its model (developer review, 17 Dec 2026).
  const [shownAt] = useState(() => Date.now());

  // ---------- which papers ----------
  const refProjects = projects.filter((p) => (!projectId||p.id===projectId)&&(p.manuscript?.analysis?.references || []).length);
  const [from, setFrom] = useState(() => (deliberatePick && projectPick.length ? 'picked' : 'library'));
  const [folder, setFolder] = useState(projectId || 'none');
  const [refProject, setRefProject] = useState(() => projectId ? refProjects.find(p => p.id === projectId)?.id || '' : refProjects[0]?.id || '');

  const pool = useMemo(() => {
    const out = [];
    if (from === 'picked') for (const id of projectPick) out.push(`lib:${id}`);
    if (from === 'library') for (const p of (projectId?projectLibrary:library)) if (projectId || folder === 'all' || (p.projectId || 'none') === folder) out.push(`lib:${p.id}`);
    if (from === 'refs' && refProject) for (const r of projectRefs(refProject)) out.push(r.key);
    if (from === 'pdfs' || !projectId) {
      // In a project, unrelated global PDFs are offered only when selected explicitly.
      for (const d of readingDocs) out.push(`doc:${d.id}`);
    }
    return [...new Set(out)].map(resolve).filter(Boolean);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [from, folder, refProject, library, readingDocs, readingText, pick, projects, projectId, proposals, pipelines]);

  const withText = pool.filter((s) => s.kind !== 'none');
  const counts = {
    pdf: pool.filter((s) => s.kind === 'pdf').length,
    text: pool.filter((s) => s.kind === 'abstract' || s.kind === 'full').length,
    none: pool.filter((s) => s.kind === 'none').length,
  };

  const act = async (name, fn) => {
    setBusy(name); setError(''); setNote('');
    try { await fn(); } catch (e) { setError(e?.message === 'scanned' ? L('This PDF has almost no text. It may be a scan (pictures of pages), which cannot be read here.', 'هذا الملف يكاد يخلو من النص. قد يكون صورًا ممسوحة ضوئيًا لا يمكن قراءتها هنا.') : (e?.message || String(e))); }
    setBusy('');
  };

  const upload = (files) => act('upload', async () => {
    let n = 0;
    for (const f of [...(files || [])]) { await addPdf(f,{projectId:projectId||null}); n += 1; }
    if (n) setNote(L(`${n} PDF${n === 1 ? '' : 's'} added. The text stays on this device.`, `أُضيف ${n} ملف. يبقى النص على هذا الجهاز.`));
  });

  // ---------- extraction table ----------
  const [question, setQuestion] = useState(()=>projectId?proposals.find(p=>p.projectId===projectId)?.chain?.f?.question||'':'');
  const [cols, setCols] = useState(DEFAULT_COLUMNS);
  const [custom, setCustom] = useState([]);
  const [customText, setCustomText] = useState('');
  const [howMany, setHowMany] = useState('20');
  const [fullText, setFullText] = useState(false);
  const columns = [...cols.map(columnOf), ...custom.map(columnOf)];
  const ranked = useMemo(() => rankForQuestion(question, withText), [question, withText]);
  const chosenForTable = (howMany === 'all' ? ranked : ranked.slice(0, Number(howMany))).map((r) => r.source.key);

  const build = () => act('table', async () => {
    const t = newTable({ question: question.trim(), columns, keys: chosenForTable, fullText, projectId });
    setOpen((s) => new Set([...s, `t:${t.id}`]));
    runTable(t.id);
  });
  const tables = saved.filter((x) => x.kind === 'table');

  // ---------- one paper ----------
  // Opened from one paper in the Library: that paper is chosen already.
  const [paperKey, setPaperKey] = useState(() => (scopedPaper ? `lib:${scopedPaper}` : ''));
  const current = paperKey ? saved.find((x) => x.kind === 'summary' && x.key === paperKey) : null;
  const currentSource = paperKey && pool.some(s=>s.key===paperKey) ? resolve(paperKey) : null;
  const [paperQ, setPaperQ] = useState('');
  const askPaper = (q) => act(`ask:${q}`, async () => {
    if(!currentSource||currentSource.kind==='none')throw Error('Choose a paper with readable text in this evidence selection.');
    let sum = current;
    if (!sum) sum = await runSummary(paperKey,projectId);
    await runCited({ question: q, keys: [paperKey], attachTo: sum.id, projectId });
    setPaperQ('');
  });

  // ---------- compare ----------
  const [cmpKeys, setCmpKeys] = useState([]);
  const [aspects, setAspects] = useState(['design', 'participants', 'outcomes', 'limitations']);
  const compares = saved.filter((x) => x.kind === 'compare');

  // ---------- cited answers ----------
  const [scope, setScope] = useState('pdfs');
  const [askText, setAskText] = useState('');
  const askKeys = scope === 'pdfs' ? readingDocs.map((d) => `doc:${d.id}`) : withText.slice(0, 8).map((s) => s.key);
  const answers = saved.filter((x) => x.kind === 'answer');

  const select = 'input min-h-[44px] min-w-0 flex-1 text-[14px]';
  const chip = (on) => `chip ${on ? 'chip-on' : ''}`;

  return (
    <Page title={L('Read and ask papers', 'اقرأ الأوراق واسألها')}
      subtitle={L('Build an extraction table from a research question, summarise and compare papers, and ask questions whose answers name the paper and page. Every value is checked against the paper’s own words.', 'ابنِ جدول استخلاص من سؤال بحثي، ولخّص الأوراق وقارن بينها، واسأل أسئلة تذكر إجاباتها الورقة والصفحة. كل قيمة تُطابق مع كلمات الورقة نفسها.')}>
      {!hasKey() && <NeedKeyNote />}
      <ErrorNote error={error} />
      {note && <p className="text-[13px] font-semibold text-emerald-700" aria-live="polite">{note}</p>}

      <div className="space-y-2.5">
        {/* 1. Papers */}
        <Fold icon={BookOpenCheck} title={L('1. The papers to read', '١. الأوراق المراد قراءتها')}
          note={L(`${countPapers(pool.length)}: ${counts.pdf} PDFs, ${counts.text} with abstract or text${counts.none ? `, ${counts.none} with nothing to read yet` : ''}`, `${countPapers(pool.length, true)}: ${counts.pdf} ملف PDF، و${counts.text} بملخص أو نص${counts.none ? `، و${counts.none} بلا نص بعد` : ''}`)}
          open={open.has('papers')} onToggle={() => toggle('papers')}>
          <div className="flex flex-wrap gap-2">
            {projectPick.length > 0 && <button type="button" className={chip(from === 'picked')} onClick={() => setFrom('picked')}>{L(`Ticked in Library (${projectPick.length})`, `المحدّدة في المكتبة (${projectPick.length})`)}</button>}
            <button type="button" className={chip(from === 'library')} onClick={() => setFrom('library')}>{L('Library', 'المكتبة')}</button>
            <button type="button" className={chip(from === 'refs')} onClick={() => setFrom('refs')}>{L('My paper’s references', 'مراجع ورقتي')}</button>
            <button type="button" className={chip(from === 'pdfs')} onClick={() => setFrom('pdfs')}>{L('Only my PDFs', 'ملفاتي فقط')}</button>
          </div>
          {from === 'picked' && (
            <button type="button" className="btn-ghost min-h-[38px] px-3 text-[13px]" onClick={() => { setPick(projectId ? pick.filter(id=>!projectPick.includes(id)) : []); setFrom('library'); }}>{L('Use the selected library folder instead', 'استخدم مجلد المكتبة المحدد بدلًا من ذلك')}</button>
          )}
          {from === 'library' && projectId && <p className="muted text-[13px]">{L('Only this project’s saved and selected evidence is shown.','تظهر فقط أدلة هذا المشروع المحفوظة والمحددة.')}</p>}
          {from === 'library' && !projectId && (
            <label className="flex items-center gap-2 text-[13px]">
              <span className="shrink-0 font-semibold">{L('Folder', 'المجلد')}</span>
              <select className={select} value={folder} onChange={(e) => setFolder(e.target.value)}>
                <option value="all">{L(`All papers (${library.length})`, `كل الأوراق (${library.length})`)}</option>
                {projects.map((p) => <option key={p.id} value={p.id}>{p.name} ({library.filter((x) => x.projectId === p.id).length})</option>)}
                <option value="none">{L('Unfiled', 'غير مصنّفة')}</option>
              </select>
            </label>
          )}
          {from === 'library' && !pool.length && (
            <p className="muted text-[13px]">{L('Your library is empty. Save papers from ', 'مكتبتك فارغة. احفظ أوراقًا من ')}<Link to={workflowToolUrl('/literature',projectId,fromStage)} className="font-semibold text-brand-800 underline">{L('Find', 'البحث في الأدبيات')}</Link>{L(', or upload PDFs below.', '، أو ارفع ملفات PDF أدناه.')}</p>
          )}
          {from === 'refs' && (refProjects.length ? (
            <div className="space-y-2">
              <select className={`${select} w-full`} value={refProject} onChange={(e) => setRefProject(e.target.value)}>
                {refProjects.map((p) => <option key={p.id} value={p.id}>{p.name} ({p.manuscript.analysis.references.length})</option>)}
              </select>
              <button type="button" className="btn-soft min-h-[44px] w-full" disabled={busy === 'refs'}
                onClick={() => act('refs', async () => {
                  const n = await fetchRefTexts(refProject, (step) => setNote(step));
                  setNote(L(`Found the text of ${n} references. They stay on this device.`, `عُثر على نص ${n} مرجعًا. يبقى على هذا الجهاز.`));
                })}>
                {busy === 'refs' ? <Loader2 size={16} className="animate-spin" /> : <Download size={16} />} {L('Fetch their abstracts and free full texts', 'اجلب ملخصاتها ونصوصها الكاملة المجانية')}
              </button>
            </div>
          ) : (
            <p className="muted text-[13px]">{L('None of your projects has a checked reference list yet. Open your paper in a project and check its references first.', 'لا يوجد في مشاريعك قائمة مراجع مفحوصة بعد. افتح ورقتك في مشروع وافحص مراجعها أولًا.')}</p>
          ))}
          <label className="btn-soft min-h-[44px] w-full cursor-pointer">
            {busy === 'upload' ? <Loader2 size={16} className="animate-spin" /> : <FileUp size={16} />} {L('Upload PDFs', 'ارفع ملفات PDF')}
            <input type="file" accept="application/pdf" multiple className="hidden" onChange={(e) => { upload(e.target.files); e.target.value = ''; }} />
          </label>
          {readingDocs.length > 0 && (
            <ul className="space-y-1.5">
              {readingDocs.map((d) => (
                <li key={d.id} className="flex items-center gap-2 rounded-[12px] bg-surface-wash px-2.5 py-1.5">
                  <FileText size={15} className="shrink-0 text-brand-700" aria-hidden="true" />
                  <span className="min-w-0 flex-1 truncate text-[13px] font-semibold">{d.name}</span>
                  <span className="muted shrink-0 text-[12px]">{L(`${d.pages.length} pages`, `${d.pages.length} صفحة`)}</span>
                  <button type="button" onClick={() => removeDoc(d.id)} aria-label={L(`Remove ${d.name}`, `احذف ${d.name}`)} className="grid h-9 w-9 shrink-0 place-items-center rounded-full hover:bg-white"><X size={15} /></button>
                </li>
              ))}
            </ul>
          )}
          <p className="muted text-[12px] leading-4">{L('PDFs are read on this device. Their text, tables, summaries and answers are saved here and, when you are signed in, in your account, so your other devices can read them too. The PDF file itself is not uploaded.', 'تُقرأ الملفات على هذا الجهاز. يُحفظ نصها والجداول والملخصات والإجابات هنا، وفي حسابك عند تسجيل الدخول، لتقرأها أجهزتك الأخرى أيضًا. ملف PDF نفسه لا يُرفع.')}</p>
        </Fold>

        {/* 2. Extraction table */}
        <Fold icon={Table2} title={L('2. Extraction table from a research question', '٢. جدول استخلاص من سؤال بحثي')}
          note={L('Each matching paper becomes a row, with the columns you pick. Download it as Excel or CSV.', 'كل ورقة مطابقة تصبح صفًا بالأعمدة التي تختارها. نزّله Excel أو CSV.')}
          open={open.has('table')} onToggle={() => toggle('table')}
          badge={tables.length ? <span className="muted shrink-0 text-[12px]">{tables.length}</span> : null}>
          <textarea className="input min-h-[72px] text-[14px]" dir="auto" value={question} onChange={(e) => setQuestion(e.target.value)}
            placeholder={L('Your research question, e.g. Does zinc shorten acute diarrhoea in children under five?', 'سؤالك البحثي، مثل: هل يقصّر الزنك مدة الإسهال الحاد عند الأطفال دون الخامسة؟')} />
          <p className="eyebrow">{L('Columns', 'الأعمدة')}</p>
          <div className="flex flex-wrap gap-2">
            {COLUMNS.map((c) => (
              <button key={c.id} type="button" aria-pressed={cols.includes(c.id)} className={chip(cols.includes(c.id))}
                onClick={() => setCols(cols.includes(c.id) ? cols.filter((x) => x !== c.id) : [...cols, c.id])}>{L(c.en, c.ar)}</button>
            ))}
            {custom.map((c) => (
              <button key={c} type="button" className="chip chip-on" onClick={() => setCustom(custom.filter((x) => x !== c))} aria-label={L(`Remove column ${c}`, `احذف العمود ${c}`)}>{c} <X size={13} aria-hidden="true" /></button>
            ))}
          </div>
          <div className="flex gap-2">
            <input className="input min-w-0 flex-1 text-[14px]" dir="auto" value={customText} onChange={(e) => setCustomText(e.target.value)}
              placeholder={L('Add your own column, e.g. Dose', 'أضف عمودًا خاصًا، مثل: الجرعة')}
              onKeyDown={(e) => { if (e.key === 'Enter' && customText.trim()) { setCustom([...new Set([...custom, customText.trim()])]); setCustomText(''); } }} />
            <button type="button" className="btn-soft shrink-0 px-3" disabled={!customText.trim()} onClick={() => { setCustom([...new Set([...custom, customText.trim()])]); setCustomText(''); }}><Plus size={16} /> {L('Add', 'أضف')}</button>
          </div>
          <label className="flex items-center gap-2 text-[13px]">
            <span className="shrink-0 font-semibold">{L('Papers', 'الأوراق')}</span>
            <select className={select} value={howMany} onChange={(e) => setHowMany(e.target.value)}>
              <option value="10">{L('The 10 that best match the question', 'أفضل ١٠ تطابق السؤال')}</option>
              <option value="20">{L('The 20 that best match the question', 'أفضل ٢٠ تطابق السؤال')}</option>
              <option value="all">{L(`All ${withText.length} with text`, `كل الـ${withText.length} ذات النص`)}</option>
            </select>
          </label>
          <label className="flex items-start gap-2 text-[13px]">
            <input type="checkbox" className="mt-0.5 h-5 w-5 shrink-0 accent-[#1F4F82]" checked={fullText} onChange={(e) => setFullText(e.target.checked)} />
            <span>{L('Also read the free full text where Europe PMC has it (slower, finds more numbers)', 'اقرأ أيضًا النص الكامل المجاني حيث يتوفر في Europe PMC (أبطأ، ويجد أرقامًا أكثر)')}</span>
          </label>
          <button type="button" className="btn-primary min-h-[48px] w-full"
            disabled={!hasKey() || !question.trim() || !columns.length || !chosenForTable.length || busy === 'table'} onClick={build}>
            <Table2 size={17} /> {L(`Build the table from ${countPapers(chosenForTable.length)}`, `ابنِ الجدول من ${countPapers(chosenForTable.length, true)}`)}
          </button>
          {!withText.length && <p className="muted text-[12px]">{L('Pick papers with text in section 1 first.', 'اختر أوراقًا ذات نص في القسم ١ أولًا.')}</p>}
          <div className="space-y-2">
            {tables.map((t) => <TableCard key={t.id} t={t} L={L} arabic={arabic} open={open.has(`t:${t.id}`)} onToggle={() => toggle(`t:${t.id}`)} />)}
          </div>
        </Fold>

        {/* 3. One paper */}
        <Fold icon={FileText} title={L('3. Summary and questions for one paper', '٣. ملخص وأسئلة لورقة واحدة')}
          note={L('A short summary with the page of each point, and questions worth asking it.', 'ملخص قصير مع صفحة كل نقطة، وأسئلة تستحق أن تُطرح عليها.')}
          open={open.has('paper')} onToggle={() => toggle('paper')}>
          <select className={`${select} w-full`} value={paperKey} onChange={(e) => setPaperKey(e.target.value)}>
            <option value="">{L('Choose a paper…', 'اختر ورقة…')}</option>
            {withText.map((s) => <option key={s.key} value={s.key}>{s.kind === 'pdf' ? '📄 ' : ''}{s.cite}: {String(s.title).slice(0, 70)}</option>)}
          </select>
          {currentSource && currentSource.kind!=='none' && (
            <button type="button" className="btn-primary min-h-[46px] w-full" disabled={!hasKey() || busy === 'summary'}
              onClick={() => act('summary', () => runSummary(paperKey,projectId))}>
              {busy === 'summary' ? <Loader2 size={16} className="animate-spin" /> : <BookOpenCheck size={16} />} {current ? L('Summarise again', 'لخّص مجددًا') : L('Summarise this paper', 'لخّص هذه الورقة')}
            </button>
          )}
          {current && (
            <div className="space-y-2.5 rounded-[14px] bg-brand-50/60 p-3 dark:bg-slate-800">
              {/* The "Summarise again" button is right above: this line only says when and by
                  which model the summary was made, and that it is a replay. */}
              <ReadingProvenance record={current} L={L} fresh={Boolean(current.at && current.at >= shownAt)} />
              <p className="text-[14px] font-bold [overflow-wrap:anywhere]" dir="auto">{current.title}</p>
              {SUMMARY_PARTS.map((part) => <Cell key={part.id} label={L(part.en, part.ar)} cell={current.parts?.[part.id]} kind={current.sourceKind} L={L} />)}
            </div>
          )}
          {current?.questions?.length > 0 && (<>
            <p className="eyebrow">{L('Questions to ask it', 'أسئلة تطرحها عليها')}</p>
            <div className="flex flex-wrap gap-2">
              {current.questions.map((q) => (
                <button key={q} type="button" className="chip h-auto max-w-full whitespace-normal rounded-[14px] text-start leading-snug [overflow-wrap:anywhere]" dir="auto" disabled={!hasKey() || Boolean(busy)} onClick={() => askPaper(q)}>
                  {busy === `ask:${q}` ? <Loader2 size={13} className="shrink-0 animate-spin" /> : <MessagesSquare size={13} className="shrink-0" />} <span>{q}</span>
                </button>
              ))}
            </div>
          </>)}
          {currentSource && currentSource.kind!=='none' && (
            <div className="flex gap-2">
              <input className="input min-w-0 flex-1 text-[14px]" dir="auto" value={paperQ} onChange={(e) => setPaperQ(e.target.value)}
                placeholder={L('Ask this paper anything', 'اسأل هذه الورقة أي شيء')}
                onKeyDown={(e) => e.key === 'Enter' && paperQ.trim() && askPaper(paperQ.trim())} />
              <button type="button" className="btn-soft shrink-0 px-3" disabled={!hasKey() || !paperQ.trim() || Boolean(busy)} onClick={() => askPaper(paperQ.trim())}>
                {busy === `ask:${paperQ.trim()}` ? <Loader2 size={16} className="animate-spin" /> : <MessagesSquare size={16} />} {L('Ask', 'اسأل')}
              </button>
            </div>
          )}
          {currentSource && currentSource.kind!=='none' && <details className="rounded-xl border border-line p-3"><summary className="cursor-pointer font-semibold">{L('Read the available source text','اقرأ نص المصدر المتاح')}</summary><p className="mt-2 max-h-96 overflow-auto whitespace-pre-wrap text-sm leading-relaxed">{currentSource.pages.join('\n\n')}</p></details>}
          {currentSource && currentSource.kind !== 'pdf' && paperKey && (
            <p className="muted text-[12px] leading-4">{currentSource.kind==='full'?L('Saved open full text is available; it has no verified page numbering.','يتوفر النص الكامل المفتوح المحفوظ دون ترقيم صفحات موثّق.'):currentSource.kind==='none'?L('Metadata only; no text available to support claims.','بيانات مرجعية فقط؛ لا يتوفر نص لدعم الادعاءات.'):L('Only the abstract is available; abstract checks are not full-text appraisal. Upload a PDF for page numbers.','الملخص فقط متاح؛ لا يعد فحص الملخص تقييمًا للنص الكامل. ارفع PDF لأرقام الصفحات.')}</p>
          )}
          {(current?.answers || []).map((a) => <div key={a.id} className="rounded-[14px] border border-line p-3"><CitedAnswer answer={a} L={L} /></div>)}
          {!paperKey && saved.some((x) => x.kind === 'summary') && (<>
            <p className="eyebrow">{L('Summarised before', 'لُخّصت من قبل')}</p>
            <div className="flex flex-wrap gap-2">
              {saved.filter((x) => x.kind === 'summary').slice(0, 12).map((x) => (
                <button key={x.id} type="button" className="chip max-w-full" onClick={() => setPaperKey(x.key)}><span className="truncate">{x.cite}</span></button>
              ))}
            </div>
          </>)}
        </Fold>

        {/* 4. Compare */}
        <Fold icon={GitCompareArrows} title={L('4. Compare papers side by side', '٤. قارن الأوراق جنبًا إلى جنب')}
          note={L('Pick two to four papers. Each point shows every paper’s answer, one under the other.', 'اختر من ورقتين إلى أربع. تعرض كل نقطة إجابة كل ورقة، واحدة تحت الأخرى.')}
          open={open.has('compare')} onToggle={() => toggle('compare')}>
          <ul className="max-h-[260px] space-y-1 overflow-y-auto rounded-[12px] border border-line p-1.5">
            {withText.map((s) => {
              const on = cmpKeys.includes(s.key);
              return (
                <li key={s.key}>
                  <label className={`flex items-start gap-2 rounded-[10px] px-2 py-1.5 ${on ? 'bg-brand-50 dark:bg-slate-800' : ''}`}>
                    <input type="checkbox" className="mt-0.5 h-5 w-5 shrink-0 accent-[#1F4F82]" checked={on} disabled={!on && cmpKeys.length >= 4}
                      onChange={() => setCmpKeys(on ? cmpKeys.filter((k) => k !== s.key) : [...cmpKeys, s.key])} />
                    <span className="min-w-0 flex-1 text-[13px] leading-5 [overflow-wrap:anywhere]"><b>{s.cite}</b> {String(s.title).slice(0, 90)}</span>
                  </label>
                </li>
              );
            })}
            {!withText.length && <li className="muted p-2 text-[13px]">{L('Pick papers with text in section 1 first.', 'اختر أوراقًا ذات نص في القسم ١ أولًا.')}</li>}
          </ul>
          <div className="flex flex-wrap gap-2">
            {ASPECTS.map((id) => {
              const c = columnOf(id);
              return <button key={id} type="button" aria-pressed={aspects.includes(id)} className={chip(aspects.includes(id))} onClick={() => setAspects(aspects.includes(id) ? aspects.filter((x) => x !== id) : [...aspects, id])}>{L(c.en, c.ar)}</button>;
            })}
          </div>
          <button type="button" className="btn-primary min-h-[46px] w-full" disabled={!hasKey() || cmpKeys.length < 2 || !aspects.length || busy === 'compare'}
            onClick={() => act('compare', async () => { const c = await runCompare({ keys:cmpKeys.filter(k=>withText.some(s=>s.key===k)), aspects: aspects.map(columnOf), projectId }); setOpen((s) => new Set([...s, `c:${c.id}`])); })}>
            {busy === 'compare' ? <Loader2 size={16} className="animate-spin" /> : <GitCompareArrows size={16} />} {L(`Compare ${countPapers(cmpKeys.length)}`, `قارن ${countPapers(cmpKeys.length, true)}`)}
          </button>
          {compares.map((c) => <CompareCard key={c.id} c={c} L={L} open={open.has(`c:${c.id}`)} onToggle={() => toggle(`c:${c.id}`)} />)}
        </Fold>

        {/* 5. Ask */}
        <Fold icon={MessagesSquare} title={L('5. Ask your papers, with the page', '٥. اسأل أوراقك، مع الصفحة')}
          note={L('Every sentence of the answer names the paper and page, and the app checks the words are there.', 'كل جملة في الإجابة تذكر الورقة والصفحة، ويتحقق التطبيق من وجود الكلمات فيها.')}
          open={open.has('ask')} onToggle={() => toggle('ask')}
          badge={answers.length ? <span className="muted shrink-0 text-[12px]">{answers.length}</span> : null}>
          <div className="flex flex-wrap gap-2">
            <button type="button" className={chip(scope === 'pdfs')} onClick={() => setScope('pdfs')}>{L(`My PDFs (${readingDocs.length})`, `ملفاتي (${readingDocs.length})`)}</button>
            <button type="button" className={chip(scope === 'pool')} onClick={() => setScope('pool')}>{L(`Papers in section 1 (up to 8)`, 'أوراق القسم ١ (حتى ٨)')}</button>
          </div>
          {scope === 'pdfs' && !readingDocs.length && <p className="muted text-[13px]">{L('Upload PDFs in section 1 first.', 'ارفع ملفات PDF في القسم ١ أولًا.')}</p>}
          <div className="flex gap-2">
            <input className="input min-w-0 flex-1 text-[14px]" dir="auto" value={askText} onChange={(e) => setAskText(e.target.value)}
              placeholder={L('e.g. What dose of zinc did they use, and for how long?', 'مثل: ما جرعة الزنك التي استخدموها ولكم من الوقت؟')}
              onKeyDown={(e) => { if (e.key === 'Enter' && askText.trim() && askKeys.length) act('cited', async () => { await runCited({ question: askText.trim(), keys: askKeys, projectId }); setAskText(''); }); }} />
            <button type="button" className="btn-primary shrink-0 px-4" disabled={!hasKey() || !askText.trim() || !askKeys.length || busy === 'cited'}
              onClick={() => act('cited', async () => { await runCited({ question: askText.trim(), keys: askKeys, projectId }); setAskText(''); })}>
              {busy === 'cited' ? <Loader2 size={16} className="animate-spin" /> : <MessagesSquare size={16} />} {L('Ask', 'اسأل')}
            </button>
          </div>
          {answers.map((a) => (
            <div key={a.id} className="relative rounded-[14px] border border-line p-3 pe-10">
              <ReadingProvenance record={a} L={L} fresh={Boolean(a.at && a.at >= shownAt)} className="mb-1.5" />
              <CitedAnswer answer={a} L={L} />
              <button type="button" onClick={() => removeItem(a.id)} aria-label={L('Delete this answer', 'احذف هذه الإجابة')} className="absolute end-1.5 top-1.5 grid h-9 w-9 place-items-center rounded-full text-slate-500 hover:bg-surface-wash"><Trash2 size={15} /></button>
            </div>
          ))}
        </Fold>

        {/* 6. Guided reading */}
        <Fold icon={GraduationCap} title={L('6. Guided reading: three passes, a self-check and flashcards', '٦. قراءة موجّهة: ثلاث قراءات واختبار ذاتي وبطاقات')}
          note={L('Works without the AI. Questions and cards are the paper’s own sentences.', 'تعمل دون الذكاء الاصطناعي. الأسئلة والبطاقات جمل الورقة نفسها.')}
          open={open.has('guided')} onToggle={() => toggle('guided')}>
          <GuidedReading sources={withText} L={L} />
        </Fold>

        {/* 7. Critical appraisal (it was in the Writing studio until 23 Dec 2026) */}
        <Fold icon={Scale} title={L('7. Critical appraisal', '٧. التقييم النقدي')}
          note={L('Study-appropriate question framework, risks of bias, how far to trust it, and applicability to your setting.', 'صياغة PICO ومخاطر التحيز ومدى الثقة وكيف ينطبق على عيادة في مصر أو السودان.')}
          open={open.has('appraise')} onToggle={() => toggle('appraise')}>
          <Appraise start={scopedPaper} />
        </Fold>

        {/* 8. In Arabic (it was on the Chat with PDF page until 23 Dec 2026) */}
        <Fold icon={Languages} title={L('8. Explain a passage in Arabic', '٨. شرح فقرة بالعربية')}
          note={L('Paste a sentence or a table from any paper, and read what it means in plain Arabic.', 'الصق جملة أو جدولًا من أي ورقة واقرأ معناه بعربية بسيطة.')}
          open={open.has('arabic')} onToggle={() => toggle('arabic')}>
          <ExplainInArabic />
        </Fold>
      </div>
    </Page>
  );
}

function TableCard({ t, L, arabic, open, onToggle }) {
  const [shownAt] = useState(() => Date.now());
  const live = useReadingLive(t.id);
  const reviewLive = useReadingLive(`${t.id}:review`);
  const [words, setWords] = useState('900');
  const [msg, setMsg] = useState('');
  const rows = sortedRows(t);
  const total = t.keys?.length || 0;
  const done = rows.length;
  const state = live ? 'working' : t.state;
  const download = async (kind) => {
    const data = tableRows({ ...t, rows }, { arabic });
    const name = fileNameFor(t.question, kind);
    try {
      if (kind === 'csv') {
        setMsg(await saveToDevice(new Blob([toCsv(data)], { type: 'text/csv;charset=utf-8' }), name));
      } else if (kind === 'docx') {
        setMsg(await saveToDevice(markdownToDocx(tableMarkdown({ ...t, rows }, { arabic }), t.question), name));
      } else {
        const XLSX = await import('xlsx');
        const wb = XLSX.utils.book_new();
        const ws = XLSX.utils.aoa_to_sheet(data);
        ws['!cols'] = data[0].map((h, i) => ({ wch: i < 2 ? 34 : /words|النص/.test(h) ? 40 : 26 }));
        XLSX.utils.book_append_sheet(wb, ws, arabic ? 'الاستخلاص' : 'Extraction');
        const q = XLSX.utils.aoa_to_sheet([[arabic ? 'السؤال البحثي' : 'Research question', t.question], [arabic ? 'التاريخ' : 'Date', new Date(t.createdAt || Date.now()).toISOString().slice(0, 10)]]);
        XLSX.utils.book_append_sheet(wb, q, arabic ? 'السؤال' : 'Question');
        if (arabic) wb.Workbook = { Views: [{ RTL: true }] };
        const buf = XLSX.write(wb, { type: 'array', bookType: 'xlsx' });
        setMsg(await saveToDevice(new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), name));
      }
    } catch (e) { setMsg(e?.message || String(e)); }
  };
  const reviewing = reviewLive ? 'working' : t.reviewing;
  const hasEffect = (t.columns || []).some((c) => c.id === 'effect');
  const current = state === 'working' || state === 'paused' || state === 'error' ? t.keys.find((k) => !rows.some((r) => r.key === k)) : null;
  const plan = [
    ...(t.fullText ? [{ id: 'full', label: L('Look for free full texts', 'ابحث عن النصوص الكاملة المجانية'), state: done > 0 || state === 'done' ? 'done' : String(live?.step || '').startsWith('full') ? 'working' : state === 'working' ? 'done' : 'waiting' }] : []),
    ...t.keys.map((k, i) => {
      const row = rows.find((r) => r.key === k);
      const st = row ? 'done' : k === current ? state : 'waiting';
      return {
        id: k,
        label: L(`Read paper ${i + 1}: ${row?.cite || resolve(k)?.cite || ''}`, `اقرأ الورقة ${i + 1}: ${row?.cite || resolve(k)?.cite || ''}`),
        state: st === 'done' && row?.read === false ? 'skipped' : st,
        detail: row ? (row.read === false ? L('Nothing to read', 'لا يوجد ما يُقرأ') : L(`${Object.values(row.cells || {}).filter((c) => c?.check === 'found').length} values found in the paper`, `${Object.values(row.cells || {}).filter((c) => c?.check === 'found').length} قيمة وُجدت في الورقة`)) : '',
      };
    }),
    { id: 'review', label: L('Write the review chapter from this table (when you ask)', 'اكتب فصل الدراسات السابقة من هذا الجدول (عندما تطلب)'), state: reviewing || 'waiting', detail: t.reviewError || '' },
  ];
  const downloadMeta = async () => {
    try { setMsg(await saveToDevice(new Blob([toCsv(metaRows({ ...t, rows }))], { type: 'text/csv;charset=utf-8' }), fileNameFor(`${t.question}-meta`, 'csv'))); }
    catch (e) { setMsg(e?.message || String(e)); }
  };
  const reviewMd = () => (t.review ? `# ${L('Literature review', 'الدراسات السابقة')}: ${t.question}\n\n${t.review.text}\n\n## ${L('References', 'المراجع')}\n\n${t.review.refLines.join('\n')}` : '');
  const statusText = state === 'working' ? L(`Reading: ${done} of ${countPapers(total)}`, `جارٍ القراءة: ${done} من ${countPapers(total, true)}`)
    : state === 'paused' ? L(`Paused at ${done} of ${total}`, `متوقف عند ${done} من ${total}`)
      : state === 'error' ? L(`Stopped at ${done} of ${total}`, `توقف عند ${done} من ${total}`)
        : L(`${countPapers(done)}, ${rows.filter((r) => r.rel === 'yes').length} answer the question`, `${countPapers(done, true)}، ${rows.filter((r) => r.rel === 'yes').length} تجيب عن السؤال`);
  return (
    <Fold icon={FileSpreadsheet} title={t.question} note={statusText} open={open} onToggle={onToggle}
      badge={state === 'working' ? <Loader2 size={16} className="shrink-0 animate-spin text-brand-600" aria-hidden="true" /> : null}>
      {done > 0 && (
        <ReadingProvenance record={t} L={L} fresh={Boolean(t.at && t.at >= shownAt)} busy={state === 'working'}
          onAgain={done < total ? () => runTable(t.id) : null}
          againLabel={{ en: 'Read the rest again', ar: 'اقرأ الباقي مجددًا' }} />
      )}
      <RunPlan
        title={L('The plan, step by step', 'الخطة خطوة بخطوة')}
        steps={plan} L={L} live={live || reviewLive} liveId={reviewing === 'working' ? `${t.id}:review` : t.id}
        onStop={state === 'working' ? () => pauseItem(t.id) : reviewing === 'working' ? () => stopTableReview(t.id) : null}
        onCarryOn={!hasKey() ? null : done < total ? () => runTable(t.id) : (reviewing === 'paused' || reviewing === 'error') ? () => runTableReview(t.id, { words: Number(words) }) : null}
      />
      {t.error && <ErrorNote error={t.error} />}
      <div className="flex flex-wrap gap-2">
        {done > 0 && <button type="button" className="btn-soft min-h-[40px] px-3 text-[13px]" onClick={() => download('xlsx')}><FileSpreadsheet size={14} /> Excel</button>}
        {done > 0 && <button type="button" className="btn-soft min-h-[40px] px-3 text-[13px]" onClick={() => download('csv')}><Download size={14} /> CSV</button>}
        {done > 0 && <button type="button" className="btn-soft min-h-[40px] px-3 text-[13px]" onClick={() => download('docx')}><FileText size={14} /> Word</button>}
        {done > 0 && <button type="button" className="btn-soft min-h-[40px] px-3 text-[13px]" onClick={downloadMeta}><Download size={14} /> {L('Meta-analysis file', 'ملف التحليل التلوي')}</button>}
        <button type="button" className="btn-ghost min-h-[40px] px-3 text-[13px] text-red-600" onClick={() => removeItem(t.id)}><Trash2 size={14} /> {L('Delete', 'احذف')}</button>
      </div>
      {done > 0 && !hasEffect && <p className="muted text-[12px] leading-4">{L('For the meta-analysis file, build a table that includes the “Effect size (95% CI)” and “Numbers in each group” columns.', 'لملف التحليل التلوي، ابنِ جدولًا فيه عمودا «حجم الأثر (فاصل الثقة 95%)» و«الأعداد في كل مجموعة».')}</p>}
      {done > 0 && hasEffect && <p className="muted text-[12px] leading-4">{L('The meta-analysis file holds only the numbers written in each cell, with the words and page they came from. The log estimate and its standard error are worked out from the CI. Check each row against the paper before you pool.', 'يحوي ملف التحليل التلوي الأرقام المكتوبة في كل خلية فقط، مع الكلمات والصفحة التي أُخذت منها. اللوغاريتم والخطأ المعياري محسوبان من فاصل الثقة. راجع كل صف مقابل الورقة قبل الدمج.')}</p>}
      {msg && <p className="text-[12px] font-semibold text-emerald-700">{msg}</p>}
      {t.missing?.length > 0 && <p className="muted text-[12px]">{L(`${countPapers(t.missing.length)} ${t.missing.length === 1 ? 'is' : 'are'} not on this device (an uploaded PDF from another device), so ${t.missing.length === 1 ? 'it was' : 'they were'} skipped.`, `${countPapers(t.missing.length, true)} غير موجودة على هذا الجهاز (ملف مرفوع من جهاز آخر)، فتم تخطيها.`)}</p>}
      <ol className="space-y-2">
        {rows.map((r) => (
          <li key={r.key} className="rounded-[14px] border border-line p-3">
            <div className="flex items-start gap-2">
              <span className="min-w-0 flex-1">
                <span className="block text-[14px] font-bold [overflow-wrap:anywhere]">{r.cite}</span>
                <span className="muted block text-[12px] leading-4 [overflow-wrap:anywhere]" dir="auto">{r.title}</span>
              </span>
              <span className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-bold ${r.rel === 'yes' ? 'bg-emerald-100 text-emerald-800' : r.rel === 'no' ? 'bg-slate-100 text-slate-600' : 'bg-amber-100 text-amber-800'}`}>
                {r.rel === 'yes' ? L('Answers it', 'تجيب') : r.rel === 'no' ? L('Off the question', 'خارج السؤال') : L('In part', 'جزئيًا')}
              </span>
            </div>
            {r.why && <p className="muted mt-0.5 text-[12px] leading-4 [overflow-wrap:anywhere]" dir="auto">{r.why}</p>}
            <div className="mt-2 grid gap-2 sm:grid-cols-2">
              {t.columns.map((c) => <Cell key={c.id} label={L(c.en, c.ar)} cell={r.cells?.[c.id]} kind={r.kind} L={L} />)}
            </div>
            {r.doi && <a className="mt-2 inline-flex items-center gap-1 text-[12px] font-semibold text-brand-800 underline" href={`https://doi.org/${r.doi}`} target="_blank" rel="noreferrer"><ExternalLink size={12} aria-hidden="true" /> {L('Open the paper to check', 'افتح الورقة للتحقق')}</a>}
          </li>
        ))}
      </ol>
      {done > 0 && (
        <div className="space-y-2 rounded-[14px] border border-line p-3">
          <p className="text-[14px] font-extrabold">{L('Review chapter from this table', 'فصل الدراسات السابقة من هذا الجدول')}</p>
          <p className="muted text-[12px] leading-4">{L('Written only from the papers that answer the question. Every sentence must quote its paper; a sentence whose words are not found in the paper is left out.', 'يُكتب فقط من الأوراق التي تجيب عن السؤال. كل جملة يجب أن تقتبس من ورقتها، والجملة التي لا توجد كلماتها في الورقة تُحذف.')}</p>
          <div className="flex flex-wrap items-center gap-2 text-[13px]">
            {['600', '900', '1500'].map((n) => <button key={n} type="button" className={`chip ${words === n ? 'chip-on' : ''}`} onClick={() => setWords(n)}>{L(`${n} words`, `${n} كلمة`)}</button>)}
            <button type="button" className="mod-solid inline-flex min-h-[40px] items-center gap-1.5 rounded-full px-3 text-[13px] font-semibold" disabled={!hasKey() || reviewing === 'working' || state === 'working'} onClick={() => runTableReview(t.id, { words: Number(words) })}>
              {reviewing === 'working' ? <Loader2 size={14} className="animate-spin" aria-hidden="true" /> : <FileText size={14} aria-hidden="true" />} {t.review ? L('Write it again', 'اكتبه من جديد') : L('Write the chapter', 'اكتب الفصل')}
            </button>
          </div>
          {t.reviewError === 'nothing-kept' && <p className="text-[12px] text-amber-800">{L('No paper in this table answers the question with text to quote.', 'لا توجد ورقة في هذا الجدول تجيب عن السؤال ولها نص يُقتبس.')}</p>}
          {t.review && (
            <>
              <p className="muted text-[12px]">{L(`${countPapers(t.review.papers)} used, ${t.review.checked} sentences checked against their paper, ${t.review.dropped} left out because their words were not found.`, `استُخدمت ${countPapers(t.review.papers, true)}، وطوبقت ${t.review.checked} جملة مع ورقتها، وحُذفت ${t.review.dropped} لأن كلماتها لم توجد.`)}</p>
              <div className="max-h-80 space-y-2 overflow-y-auto whitespace-pre-wrap rounded-[12px] bg-surface-wash p-3 text-[13px] leading-6" dir="auto">{t.review.text}</div>
              <ol className="space-y-0.5 text-[12px] leading-4" dir="ltr">{t.review.refLines.map((x) => <li key={x}>{x}</li>)}</ol>
              <div className="flex flex-wrap gap-2">
                <button type="button" className="btn-soft min-h-[40px] px-3 text-[13px]" onClick={async () => { try { setMsg(await saveToDevice(markdownToDocx(reviewMd(), t.question), fileNameFor(t.question, 'docx'))); } catch (e) { setMsg(e?.message || String(e)); } }}><FileText size={14} /> Word</button>
                <button type="button" className="btn-soft min-h-[40px] px-3 text-[13px]" onClick={async () => { try { await navigator.clipboard.writeText(reviewMd()); setMsg(L('Copied', 'نُسخ')); } catch { /* clipboard blocked */ } }}><Copy size={14} /> {L('Copy', 'انسخ')}</button>
              </div>
            </>
          )}
        </div>
      )}
    </Fold>
  );
}

function CompareCard({ c, L, open, onToggle }) {
  const [shownAt] = useState(() => Date.now());
  return (
    <Fold icon={GitCompareArrows} title={c.cites.join(' · ')} note={c.aspects.map((a) => L(a.en, a.ar)).join(', ')} open={open} onToggle={onToggle}
      badge={<button type="button" onClick={(e) => { e.stopPropagation(); removeItem(c.id); }} aria-label={L('Delete this comparison', 'احذف هذه المقارنة')} className="grid h-9 w-9 shrink-0 place-items-center rounded-full text-slate-500 hover:bg-surface-wash"><Trash2 size={15} /></button>}>
      <ReadingProvenance record={c} L={L} fresh={Boolean(c.at && c.at >= shownAt)} />
      {c.rows.map((row) => (
        <div key={row.id} className="space-y-1.5">
          <p className="text-[13px] font-extrabold text-brand-800">{L(row.en, row.ar)}</p>
          {row.cells.map((cell) => (
            <div key={cell.key} className="rounded-[12px] bg-surface-wash p-2.5">
              <Cell label={cell.cite} cell={cell} kind={resolve(cell.key)?.kind || (cell.key.startsWith('doc:') ? 'pdf' : 'abstract')} L={L} />
            </div>
          ))}
        </div>
      ))}
      {c.agree && <p className="text-[13px] leading-5 [overflow-wrap:anywhere]" dir="auto"><b>{L('Where they agree: ', 'أين تتفق: ')}</b>{c.agree}</p>}
      {c.differ && <p className="text-[13px] leading-5 [overflow-wrap:anywhere]" dir="auto"><b>{L('Where they differ: ', 'أين تختلف: ')}</b>{c.differ}</p>}
      {c.stronger && <p className="text-[13px] leading-5 [overflow-wrap:anywhere]" dir="auto"><b>{L('Stronger evidence: ', 'الدليل الأقوى: ')}</b>{c.stronger}</p>}
      <p className="muted text-[12px] leading-4">{L('The agreement, difference and stronger-evidence lines are the AI’s reading, not quoted from the papers.', 'سطور الاتفاق والاختلاف والدليل الأقوى قراءة الذكاء الاصطناعي، وليست منقولة من الأوراق.')}</p>
    </Fold>
  );
}
