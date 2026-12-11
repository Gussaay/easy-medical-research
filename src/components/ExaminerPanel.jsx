// The examiner panel (لجنة المناقشة) on the document's page. The AI plays
// the hardest examiner and asks; the author answers in their own words.
// Nothing is written into the paper. The questions and answers are saved and
// can be downloaded as a record that the thinking is the author's own.
import { createContext, useContext, useEffect, useState } from 'react';
import { BookOpenCheck, CheckCircle2, ChevronRight, CircleDashed, Download, Gavel, History, Loader2, Pause, Play, RefreshCw, Scale, Share2, ShieldQuestion } from 'lucide-react';
import { ErrorNote } from './ui.jsx';
import { getStore, setStore } from '../lib/store.js';
import { hasKey } from '../lib/ai.js';
import { useEntry } from '../lib/manudoc.js';
import { markdownToDocx } from '../lib/docx.js';
import { panelItems, recordMarkdown } from '../lib/panel.js';
import {
  againStage, answerItem, choosePapers, paperChoices, panelTryNow, paperText, pausePanel, pressFurther, setItemState, startPanel, usePanelLive,
} from '../lib/panelrunner.js';
import { saveToDevice, shareFile } from '../lib/saveFile.js';
import WritingHistory from './WritingHistory.jsx';

const Ctx = createContext(null);

const PROBLEM = {
  contradicts: ['Contradicts the paper', 'يناقض الورقة'],
  oversimplifies: ['Oversimplifies it', 'يبسّطها أكثر من اللازم'],
  overstates: ['Says more than it shows', 'يحمّلها أكثر مما تقول'],
  misreads: ['Misreads it', 'يسيء فهمها'],
  'ignores-contrary': ['Leaves out later contrasting findings', 'يغفل نتائج لاحقة معارضة'],
  unclear: ['Worth checking', 'تستحق المراجعة'],
};

export default function ExaminerPanel({ project, L, ar, onShow }) {
  const entry = useEntry(project.id);
  const panel = entry?.panel || null;
  const live = usePanelLive(project.id);
  const [open, setOpen] = useState(() => new Set());
  const [error, setError] = useState('');
  const [msg, setMsg] = useState('');
  const [again, setAgain] = useState(false);
  const [history, setHistory] = useState(false);
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (!live?.wait) return undefined;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [live?.wait]);
  if (!entry?.doc) return null;

  const status = panel?.status;
  const items = panelItems(panel);
  const asked = items.length;
  const answered = items.filter((it) => it.thread.some((t) => t.role === 'a')).length;
  const holds = items.filter((it) => it.state === 'holds').length;
  const toggle = (key) => setOpen((s) => { const n = new Set(s); if (n.has(key)) n.delete(key); else n.add(key); return n; });
  const secs = live?.wait ? Math.max(0, Math.round((live.wait.until - now) / 1000)) : 0;
  const papers = panel?.refs?.papers || [];

  const stepName = (step) => {
    if (step === 'weak') return L('the weakest points', 'أضعف النقاط');
    if (step === 'assume') return L('the assumptions', 'الافتراضات');
    if (step === 'follow') return L('your answer', 'إجابتك');
    if (String(step || '').startsWith('paper:')) return L(`reference ${step.slice(6)}`, `المرجع ${step.slice(6)}`);
    return '';
  };
  const headline = () => {
    if (!panel) return hasKey()
      ? L('The panel reads your paper and asks the questions a hard examiner would. You answer in your own words. Nothing is written into your paper.', 'تقرأ اللجنة بحثك وتطرح أسئلة أقسى ممتحن. تجيب أنت بكلماتك. لا يُكتب شيء في بحثك.')
      : L('Add your Gemini or Groq key in Settings, then come back here to start.', 'أضف مفتاح Gemini أو Groq في الإعدادات، ثم عد إلى هنا لتبدأ.');
    if (live?.wait && status === 'running') return L(`The AI limit was reached while reading ${stepName(live.step)}. I'll try again in ${secs} s.`, `بلغ الذكاء الاصطناعي حدّه أثناء قراءة ${stepName(live.step)}. سأحاول مجددًا بعد ${secs} ث.`);
    if (status === 'running') return L(`The panel is reading ${stepName(live?.step) || 'your paper'}. Questions appear below as each round is ready.`, `تقرأ اللجنة ${stepName(live?.step) || 'بحثك'}. تظهر الأسئلة أدناه مع اكتمال كل جولة.`);
    if (status === 'needs-key') return L(`The panel stopped: ${panel.error || 'the AI key is missing or was refused'}. Fix it in Settings, then carry on here.`, `توقفت اللجنة: ${panel.error || 'مفتاح الذكاء الاصطناعي مفقود أو مرفوض'}. أصلحه في الإعدادات ثم تابع هنا.`);
    if (status === 'paused') return panel.error ? L(panel.error, 'ظل الذكاء الاصطناعي مشغولًا. تابع بعد دقائق.') : L('Paused.', 'متوقفة مؤقتًا.');
    return L(`${asked} questions asked. You have answered ${answered}, and the panel accepted ${holds}.`, `طُرح ${asked} سؤالًا. أجبت عن ${answered}، وقبلت اللجنة ${holds}.`);
  };

  const record = () => {
    const name = (project.manuscript?.name || project.name || 'paper').replace(/\.(pdf|docx|txt|md)$/i, '');
    const md = recordMarkdown(panel, { title: name, ar });
    return [markdownToDocx(md, L('Examiner panel record', 'سجل لجنة المناقشة')), `${name} ${L('examiner panel record', 'سجل لجنة المناقشة')}.docx`, name];
  };
  const act = async (fn) => {
    setError(''); setMsg('');
    try { const out = await fn(); if (typeof out === 'string') setMsg(out); } catch (e) { if (e?.name !== 'AbortError') setError(e.message || String(e)); }
  };

  return (
    <section className="space-y-3 rounded-[20px] border border-brand-200 bg-card p-4 shadow-card">
      <div className="flex items-start gap-3">
        <span className="mod-soft grid h-11 w-11 shrink-0 place-items-center rounded-[14px]">
          {status === 'running' ? <Loader2 size={22} className="animate-spin" aria-hidden="true" /> : <Gavel size={22} aria-hidden="true" />}
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-[16px] font-bold">{L('Examiner panel', 'لجنة المناقشة')}</p>
          <p className="text-[13px] leading-5 [overflow-wrap:anywhere]" aria-live="polite">{headline()}</p>
        </div>
      </div>
      <div className="flex flex-wrap gap-2">
        {!panel && hasKey() && (
          <button type="button" onClick={() => startPanel(project.id)} className="mod-solid inline-flex min-h-[44px] items-center gap-1.5 rounded-full px-4 text-[14px] font-semibold"><Play size={16} aria-hidden="true" /> {L('Face the panel', 'واجه اللجنة')}</button>
        )}
        {status === 'running' && <button type="button" onClick={() => pausePanel(project.id)} className="btn-soft inline-flex min-h-[44px] items-center gap-1.5 px-4 text-[14px]"><Pause size={16} aria-hidden="true" /> {L('Pause', 'إيقاف مؤقت')}</button>}
        {status === 'running' && live?.wait && <button type="button" onClick={() => panelTryNow(project.id)} className="btn-soft inline-flex min-h-[44px] items-center gap-1.5 px-4 text-[14px]"><RefreshCw size={16} aria-hidden="true" /> {L('Try now', 'حاول الآن')}</button>}
        {(status === 'paused' || status === 'needs-key') && hasKey() && (
          <button type="button" onClick={() => startPanel(project.id)} className="mod-solid inline-flex min-h-[44px] items-center gap-1.5 rounded-full px-4 text-[14px] font-semibold"><Play size={16} aria-hidden="true" /> {L('Carry on', 'تابع')}</button>
        )}
        {asked > 0 && (
          <>
            <button type="button" onClick={() => act(() => saveToDevice(...record().slice(0, 2)))} className="btn-soft inline-flex min-h-[44px] items-center gap-1.5 px-4 text-[14px]"><Download size={16} aria-hidden="true" /> {L('Download the record', 'نزّل السجل')}</button>
            <button type="button" onClick={() => act(() => shareFile(...record()))} className="btn-soft inline-flex min-h-[44px] items-center gap-1.5 px-4 text-[14px]"><Share2 size={16} aria-hidden="true" /> {L('Share', 'شارك')}</button>
            <button type="button" onClick={() => setHistory(true)} className="btn-soft inline-flex min-h-[44px] items-center gap-1.5 px-4 text-[14px]"><History size={16} aria-hidden="true" /> {L('With the writing history', 'مع سجل الكتابة')}</button>
            {history && <WritingHistory open={history} onClose={() => setHistory(false)} project={project} L={L} />}
          </>
        )}
        {panel && status !== 'running' && hasKey() && (again ? (
          <span className="flex flex-wrap items-center gap-2 text-[13px]">
            {L('Start a new panel? Download the record first if you want to keep these answers.', 'أبدأ لجنة جديدة؟ نزّل السجل أولًا إن أردت الاحتفاظ بهذه الإجابات.')}
            <button type="button" onClick={() => { setAgain(false); startPanel(project.id, { fresh: true }); }} className="btn-soft min-h-[38px] px-3 text-[13px]">{L('Yes, new panel', 'نعم، لجنة جديدة')}</button>
            <button type="button" onClick={() => setAgain(false)} className="btn-ghost min-h-[38px] px-3 text-[13px]">{L('Cancel', 'إلغاء')}</button>
          </span>
        ) : (
          <button type="button" onClick={() => setAgain(true)} className="btn-ghost inline-flex min-h-[44px] items-center gap-1.5 px-3 text-[13px]"><RefreshCw size={14} aria-hidden="true" /> {L('New panel after changes', 'لجنة جديدة بعد التعديل')}</button>
        ))}
      </div>
      {asked > 0 && (
        <div className="h-2 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800" role="progressbar" aria-label={L('Questions answered', 'الأسئلة المجاب عنها')} aria-valuemin={0} aria-valuemax={asked} aria-valuenow={answered}>
          <div className="h-full rounded-full bg-brand-600 transition-all" style={{ width: `${Math.round((answered / asked) * 100)}%` }} />
        </div>
      )}
      <p className="muted text-[12px] leading-4">{L('Your answers are saved on this device as you type them, and in your account when you are signed in. The record lists each question and your answer with its time.', 'تُحفظ إجاباتك على هذا الجهاز أثناء الكتابة، وفي حسابك عند تسجيل الدخول. يضم السجل كل سؤال وإجابتك عليه مع وقتها.')}</p>
      {msg && <p className="text-[13px] font-semibold text-emerald-700">{msg}</p>}
      <ErrorNote error={error} />

      {panel && (
        <Ctx.Provider value={{ project, L, ar, onShow, open, toggle, live, act }}>
          <div className="space-y-2">
            <Round id="weak" icon={ShieldQuestion} title={L('1. The weakest points', '١. أضعف النقاط')}
              note={L('Where the hardest examiner would attack first.', 'حيث سيبدأ أقسى ممتحن بالهجوم.')}
              state={panel.weak.state} items={panel.weak.items} />
            <PapersRound papers={papers} state={panel.weak.state} />
            <Round id="assume" icon={Scale} title={L('3. Assumptions and the methods critic', '٣. الافتراضات ونقد المنهج')}
              note={L('What you take for granted, and what a methodologist would say.', 'ما تعدّه مسلّمًا به، وما سيقوله ناقد منهجي.')}
              state={panel.assume.state} items={panel.assume.items} />
          </div>
        </Ctx.Provider>
      )}
    </section>
  );
}

function StateIcon({ state, count = 0 }) {
  if (state === 'working' || state === 'fetching') return <Loader2 size={16} className="shrink-0 animate-spin text-brand-600" aria-hidden="true" />;
  if (state === 'done') return count ? <span className="grid h-6 min-w-6 shrink-0 place-items-center rounded-full bg-amber-100 px-1.5 text-[12px] font-bold text-amber-800">{count}</span> : <CheckCircle2 size={16} className="shrink-0 text-emerald-600" aria-hidden="true" />;
  return <CircleDashed size={16} className="muted shrink-0" aria-hidden="true" />;
}

const openCount = (items) => (items || []).filter((it) => it.state === 'open').length;

function Round({ id, icon: Icon, title, note, state, items }) {
  const { L, open, toggle, act, project } = useContext(Ctx);
  const isOpen = open.has(id);
  return (
    <div className="rounded-[16px] border border-line">
      <button type="button" onClick={() => toggle(id)} aria-expanded={isOpen} className="flex min-h-[52px] w-full items-center gap-2 px-3 text-start">
        <ChevronRight size={16} className={`shrink-0 transition-transform ${isOpen ? 'rotate-90' : 'rtl:rotate-180'}`} aria-hidden="true" />
        <Icon size={17} className="shrink-0 text-brand-700" aria-hidden="true" />
        <span className="min-w-0 flex-1">
          <span className="block text-[14px] font-semibold [overflow-wrap:anywhere]">{title}</span>
          <span className="muted block text-[12px] leading-4 [overflow-wrap:anywhere]">{state === 'done' ? note : state === 'working' ? L('The panel is reading…', 'اللجنة تقرأ…') : L('Waiting its turn.', 'ينتظر دوره.')}</span>
        </span>
        <StateIcon state={state} count={openCount(items)} />
      </button>
      {isOpen && (
        <div className="space-y-2 border-t border-line p-3">
          {state === 'done' && !items.length && <p className="text-[13px]">{L('The panel found nothing to ask here.', 'لم تجد اللجنة ما تسأل عنه هنا.')}</p>}
          {state !== 'done' && <p className="muted text-[13px]">{L('The questions appear here when this round is read.', 'تظهر الأسئلة هنا عند قراءة هذه الجولة.')}</p>}
          <ol className="space-y-2">{items.map((it) => <Point key={it.id} item={it} />)}</ol>
          {state === 'done' && hasKey() && (
            <button type="button" onClick={() => act(() => againStage(project.id, id))} className="btn-ghost inline-flex min-h-[40px] items-center gap-1.5 px-3 text-[13px]"><RefreshCw size={14} aria-hidden="true" /> {L('Ask this round again', 'أعد هذه الجولة')}</button>
          )}
        </div>
      )}
    </div>
  );
}

function PapersRound({ papers, state: weakState }) {
  const { L, open, toggle, project, act } = useContext(Ctx);
  const [choosing, setChoosing] = useState(false);
  const [picked, setPicked] = useState(() => papers.map((p) => p.number));
  const isOpen = open.has('refs');
  const busy = papers.some((p) => ['fetching', 'working'].includes(p.state));
  const done = papers.length && papers.every((p) => ['done', 'no-text'].includes(p.state));
  const count = papers.reduce((s, p) => s + openCount(p.items), 0);
  const choices = choosing ? paperChoices(project.id) : [];
  return (
    <div className="rounded-[16px] border border-line">
      <button type="button" onClick={() => toggle('refs')} aria-expanded={isOpen} className="flex min-h-[52px] w-full items-center gap-2 px-3 text-start">
        <ChevronRight size={16} className={`shrink-0 transition-transform ${isOpen ? 'rotate-90' : 'rtl:rotate-180'}`} aria-hidden="true" />
        <BookOpenCheck size={17} className="shrink-0 text-brand-700" aria-hidden="true" />
        <span className="min-w-0 flex-1">
          <span className="block text-[14px] font-semibold [overflow-wrap:anywhere]">{L('2. Against the key papers', '٢. مقابلة المراجع الرئيسة')}</span>
          <span className="muted block text-[12px] leading-4 [overflow-wrap:anywhere]">
            {!papers.length ? L('No cited papers found in your reference list yet.', 'لم تُعثر على مراجع مستشهد بها في قائمتك بعد.')
              : L(`Where your draft contradicts, oversimplifies or misreads the ${papers.length} papers it cites most.`, `حيث تناقض مسودتك أو تبسّط أو تسيء فهم ${papers.length} أوراق تستشهد بها أكثر.`)}
          </span>
        </span>
        <StateIcon state={busy ? 'working' : done ? 'done' : weakState === 'done' ? 'waiting' : 'waiting'} count={count} />
      </button>
      {isOpen && (
        <div className="space-y-2 border-t border-line p-3">
          {papers.map((p) => <PaperCard key={p.number} paper={p} />)}
          {choosing ? (
            <div className="space-y-2 rounded-[12px] border border-line p-2.5">
              <p className="text-[13px] font-semibold">{L('Choose up to five papers, the ones your argument leans on.', 'اختر حتى خمس أوراق، تلك التي تستند إليها حجتك.')}</p>
              <ul className="max-h-[360px] space-y-1 overflow-y-auto">
                {choices.map((c) => (
                  <li key={c.number}>
                    <label className="flex min-h-[40px] items-start gap-2 text-[13px] leading-5">
                      <input type="checkbox" className="mt-1 h-4 w-4 shrink-0" checked={picked.includes(c.number)} disabled={!picked.includes(c.number) && picked.length >= 5}
                        onChange={(e) => setPicked((s) => (e.target.checked ? [...s, c.number] : s.filter((n) => n !== c.number)))} />
                      <span className="min-w-0 [overflow-wrap:anywhere]">[{c.number}] {String(c.raw).slice(0, 160)}{c.count ? <span className="muted"> · {L(`cited in ${c.count} sentences`, `مستشهد به في ${c.count} جمل`)}</span> : null}</span>
                    </label>
                  </li>
                ))}
              </ul>
              <div className="flex flex-wrap gap-2">
                <button type="button" disabled={!picked.length} onClick={() => { setChoosing(false); act(() => choosePapers(project.id, picked)); }} className="mod-solid min-h-[40px] rounded-full px-4 text-[13px] font-semibold">{L(`Use these ${picked.length}`, `استخدم هذه الـ${picked.length}`)}</button>
                <button type="button" onClick={() => setChoosing(false)} className="btn-ghost min-h-[40px] px-3 text-[13px]">{L('Cancel', 'إلغاء')}</button>
              </div>
            </div>
          ) : (
            <button type="button" onClick={() => { setPicked(papers.map((p) => p.number)); setChoosing(true); }} className="btn-ghost inline-flex min-h-[40px] items-center gap-1.5 px-3 text-[13px]">{L('Choose other papers', 'اختر أوراقًا أخرى')}</button>
          )}
        </div>
      )}
    </div>
  );
}

function PaperCard({ paper }) {
  const { L, open, toggle, project, act } = useContext(Ctx);
  const key = `paper:${paper.number}`;
  const isOpen = open.has(key);
  const [text, setText] = useState('');
  const verdict = paper.state === 'no-text'
    ? L('No open abstract was found. Paste its abstract or your notes on what it found.', 'لم يُعثر على ملخص متاح. الصق ملخصها أو ملاحظاتك على نتائجها.')
    : paper.state === 'fetching' ? L('Looking for what this paper reports…', 'أبحث عمّا تقوله هذه الورقة…')
      : paper.state === 'working' ? L('The panel is comparing…', 'اللجنة تقارن…')
        : paper.state === 'done'
          ? (paper.verdict === 'faithful' ? L('Your draft reports this paper fairly.', 'تنقل مسودتك هذه الورقة بأمانة.')
            : paper.verdict === 'cannot-tell' ? L('Too little of the paper was available to judge.', 'لم يتوفر من الورقة ما يكفي للحكم.')
              : L(`${paper.items.length} ${paper.items.length === 1 ? 'point' : 'points'} to answer.`, `${paper.items.length} نقاط للإجابة.`))
          : L('Waiting its turn.', 'ينتظر دوره.');
  return (
    <div className="rounded-[12px] border border-line">
      <button type="button" onClick={() => toggle(key)} aria-expanded={isOpen} className="flex min-h-[48px] w-full items-center gap-2 px-2.5 text-start">
        <ChevronRight size={15} className={`shrink-0 transition-transform ${isOpen ? 'rotate-90' : 'rtl:rotate-180'}`} aria-hidden="true" />
        <span className="min-w-0 flex-1">
          <span className="block text-[13px] font-semibold leading-5 [overflow-wrap:anywhere]">[{paper.number}] {paper.title || paper.raw}{paper.year ? ` (${paper.year})` : ''}</span>
          <span className="muted block text-[12px] leading-4 [overflow-wrap:anywhere]">{verdict}</span>
        </span>
        <StateIcon state={paper.state === 'no-text' ? 'waiting' : paper.state} count={openCount(paper.items)} />
      </button>
      {isOpen && (
        <div className="space-y-2 border-t border-line p-2.5">
          {paper.count > 0 && <p className="muted text-[12px]">{L(`Your draft cites it in ${paper.count} ${paper.count === 1 ? 'sentence' : 'sentences'}.`, `تستشهد به مسودتك في ${paper.count} جمل.`)}{paper.source && paper.source !== 'you' ? ` ${L(`Its abstract came from ${paper.source}.`, `جاء ملخصها من ${paper.source}.`)}` : ''}</p>}
          {paper.summary && <p className="text-[13px] leading-5 [overflow-wrap:anywhere]">{paper.summary}</p>}
          {paper.contrasting > 0 && <p className="muted text-[12px] leading-4">{L(`${paper.contrasting} later papers that report contrasting findings were weighed too. See them in Library, How later papers cite them.`, `وُزنت أيضًا ${paper.contrasting} أوراق لاحقة تعرض نتائج معارضة. تجدها في المكتبة، كيف تستشهد بها الأوراق اللاحقة.`)}</p>}
          {(paper.state === 'no-text' || paper.state === 'done') && (
            <div className="space-y-1.5">
              <label className="block text-[12px] font-semibold" htmlFor={`pt-${paper.number}`}>
                {paper.state === 'no-text' ? L('Its abstract or main findings', 'ملخصها أو نتائجها الرئيسة') : L('Add the paper\'s full findings to check again', 'أضف نتائج الورقة كاملة لتفحصها مجددًا')}
              </label>
              <textarea id={`pt-${paper.number}`} value={text} onChange={(e) => setText(e.target.value)} rows={3} dir="auto" className="input w-full text-[13px]" />
              <button type="button" disabled={text.trim().length < 80} onClick={() => { act(() => paperText(project.id, paper.number, text)); setText(''); }} className="btn-soft min-h-[40px] px-3 text-[13px]">{L('Check my draft against it', 'افحص مسودتي مقابلها')}</button>
            </div>
          )}
          <ol className="space-y-2">{paper.items.map((it) => <Point key={it.id} item={it} problem={PROBLEM[it.kind]} />)}</ol>
        </div>
      )}
    </div>
  );
}

const draftKey = (projectId, id) => `panelDraft:${projectId}:${id}`;

function Point({ item, problem }) {
  const { L, project, onShow, live, act } = useContext(Ctx);
  const last = item.thread[item.thread.length - 1];
  const waitingAnswer = last?.role === 'q' && item.state !== 'left';
  const [editing, setEditing] = useState(false);
  const [words, setWords] = useState(() => getStore(draftKey(project.id, item.id), '') || '');
  // What you are typing is kept on this device, so a closed app loses none of it.
  useEffect(() => {
    const t = setTimeout(() => setStore(draftKey(project.id, item.id), words), 400);
    return () => clearTimeout(t);
  }, [words, project.id, item.id]);
  const asking = live?.asking === item.id;
  const save = () => {
    answerItem(project.id, item.id, words);
    setStore(draftKey(project.id, item.id), '');
    setWords('');
    setEditing(false);
  };
  const tone = item.state === 'holds' ? 'border-emerald-300' : item.state === 'open' ? 'border-amber-200 bg-amber-50/40 dark:bg-amber-900/10' : 'border-line';
  return (
    <li className={`space-y-2 rounded-[12px] border p-2.5 text-[13px] leading-5 ${tone}`}>
      {problem && <span className="inline-block rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-semibold dark:bg-slate-800">{L(problem[0], problem[1])}</span>}
      <p className="font-semibold [overflow-wrap:anywhere]">{item.head}</p>
      {item.detail && <p className="[overflow-wrap:anywhere]">{item.detail}</p>}
      {item.quote && (
        <p className="muted [overflow-wrap:anywhere]">
          “{item.quote}”
          {item.paraId && <button type="button" onClick={() => onShow(item.paraId)} className="ms-1 font-semibold text-brand-700 underline">{L('See it in my document', 'اعرضه في مستندي')}</button>}
        </p>
      )}
      <ul className="space-y-1.5">
        {item.thread.map((t, i) => (
          <li key={i} className={`rounded-[10px] px-2.5 py-1.5 [overflow-wrap:anywhere] ${t.role === 'q' ? 'bg-brand-50 font-semibold dark:bg-brand-900/20' : t.role === 'a' ? 'border border-line' : 'muted italic'}`}>
            <span className="block text-[11px] font-semibold uppercase tracking-wide opacity-70">{t.role === 'q' ? L('The panel asks', 'تسأل اللجنة') : t.role === 'a' ? L('Your answer', 'إجابتك') : L('The panel notes', 'ملاحظة اللجنة')}</span>
            {t.text}
          </li>
        ))}
      </ul>
      {item.state === 'holds' && <p className="flex items-center gap-1.5 font-semibold text-emerald-700"><CheckCircle2 size={15} aria-hidden="true" /> {L('The panel accepts this answer.', 'تقبل اللجنة هذه الإجابة.')}</p>}
      {(waitingAnswer || editing) && (
        <div className="space-y-1.5">
          <label className="sr-only" htmlFor={`ans-${item.id}`}>{L('Your answer', 'إجابتك')}</label>
          <textarea id={`ans-${item.id}`} value={words} onChange={(e) => setWords(e.target.value)} rows={4} dir="auto" className="input w-full text-[13px]"
            placeholder={L('Answer in your own words, as you would to the committee.', 'أجب بكلماتك، كما ستجيب أمام اللجنة.')} />
          <div className="flex flex-wrap gap-2">
            <button type="button" disabled={!words.trim()} onClick={save} className="mod-solid min-h-[40px] rounded-full px-4 text-[13px] font-semibold">{L('Save my answer', 'احفظ إجابتي')}</button>
            {editing && <button type="button" onClick={() => setEditing(false)} className="btn-ghost min-h-[40px] px-3 text-[13px]">{L('Cancel', 'إلغاء')}</button>}
            {!editing && <button type="button" onClick={() => setItemState(project.id, item.id, 'left')} className="btn-ghost min-h-[40px] px-3 text-[13px]">{L('Leave it for now', 'اتركه الآن')}</button>}
          </div>
        </div>
      )}
      {last?.role === 'a' && !editing && (
        <div className="flex flex-wrap gap-2">
          {hasKey() && (
            <button type="button" disabled={asking} onClick={() => act(async () => { const out = await pressFurther(project.id, item.id); return out ? (out.holds ? L('The panel accepts this answer.', 'تقبل اللجنة هذه الإجابة.') : L('The panel asks a sharper question.', 'تطرح اللجنة سؤالًا أدق.')) : ''; })}
              className="btn-soft inline-flex min-h-[40px] items-center gap-1.5 px-3 text-[13px]">
              {asking ? <Loader2 size={14} className="animate-spin" aria-hidden="true" /> : <Gavel size={14} aria-hidden="true" />}
              {asking ? L('The panel is reading your answer…', 'اللجنة تقرأ إجابتك…') : L('Ask the panel to press further', 'اطلب من اللجنة أن تضغط أكثر')}
            </button>
          )}
          <button type="button" onClick={() => { setWords(last.text); setEditing(true); }} className="btn-ghost min-h-[40px] px-3 text-[13px]">{L('Change my answer', 'غيّر إجابتي')}</button>
        </div>
      )}
      {item.state === 'left' && (
        <button type="button" onClick={() => setItemState(project.id, item.id, 'open')} className="btn-ghost min-h-[40px] px-3 text-[13px]">{L('Answer it now', 'أجب عنه الآن')}</button>
      )}
    </li>
  );
}
