import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ArrowRight, Bell, Clock, Lightbulb, Loader2, MessageCircle, PartyPopper, Send, Trash2, X } from 'lucide-react';
import { Sheet } from './ui.jsx';
import { getStore, setStore, useStore } from '../lib/store.js';
import { ask, hasKey } from '../lib/ai.js';
import { AiUseNote } from './AiLocked.jsx';
import ProjectMemory, { AnswerMemoryTrace } from './ProjectMemory.jsx';
import { projectMemoryForAsk } from '../lib/projectMemoryStore.js';
import { MEMORY_ENABLED } from '../lib/projectMemory.js';
import { getManuscriptText, useEntry } from '../lib/manudoc.js';
import { dataFacts, projectDataset } from '../lib/projectdata.js';
import { STAGES } from '../lib/pathways.js';
import { planFor } from '../lib/pathlist.js';
import {
  assistantContext, assistantCounts, assistantPrompt, referenceCountAnswer, repairCounts,
} from '../lib/assistant.js';
import { projectDigest } from '../lib/digest.js';
import { savedCount } from '../lib/checkcount.js';
import { openPanel, usePanelOpen } from '../lib/panels.js';
import { STALL_DAYS, daysOn, isStalled, progressNudge } from '../lib/nudge.js';
import { allowReminders, canRemind } from '../lib/reminders.js';

const DAY = 24 * 3600 * 1000;

const KEY = 'assistantChat';
const KEEP = 30;

/**
 * The project assistant: one button at the top of the project page, or a row of its menu (inMenu). It opens with where
 * the researcher is and what to do next, worked out on the device from the
 * checks (each line opens the panel that holds the tools), the tips for the
 * current step, and a chat about the route, the results and the paper.
 * The chat is kept per project on the device.
 */
export default function ProjectAssistant({ project, path, start, route, index, pct, log, refJob, L, arabic, onOpen, inMenu = false }) {
  const [open, setOpen] = useState(false);
  usePanelOpen('assistant', () => setOpen(true));
  const [all] = useStore(KEY, {});
  const chat = (all || {})[project.id] || [];
  const [question, setQuestion] = useState('');
  const [thinking, setThinking] = useState(false);
  const end = useRef(null);
  // Its button stands in the page's header, which is there once the page is.
  const [slot, setSlot] = useState(null);
  useEffect(() => { setSlot(document.getElementById('page-tools')); }, []);
  const entry = useEntry(project.id);
  useEffect(() => { if (open && chat.length) end.current?.scrollIntoView?.({ block: 'end' }); }, [open, chat.length, thinking]);

  // The guide part: how far along, what is next, and a nudge when the project stalls.
  const nudge = progressNudge({ route, index, pct });
  const [seen] = useStore('stepSeen', {});
  const [snooze] = useStore('stallSnooze', {});
  const [settings] = useStore('settings', {});
  const record = (seen || {})[project.id];
  const days = route[index] ? daysOn(record, route[index].id) : 0;
  const stalled = Boolean(route[index]) && isStalled(record, route[index].id, Date.now(), (snooze || {})[project.id]);
  const seenKey = `era:stall:${project.id}:${route[index]?.id || ''}`;
  const [bubble, setBubble] = useState(''); // '', 'stall' or 'moved'
  useEffect(() => {
    let shown = false;
    try { shown = Boolean(sessionStorage.getItem(seenKey)); } catch { /* storage blocked */ }
    if (stalled && !shown) setBubble('stall');
  }, [stalled, seenKey]);
  // A step marked done or skipped: say how far along, and what comes next, for a few seconds.
  const last = useRef(index);
  useEffect(() => {
    if (index > last.current && route.length) {
      setBubble('moved');
      const t = setTimeout(() => setBubble((b) => (b === 'moved' ? '' : b)), 7000);
      last.current = index;
      return () => clearTimeout(t);
    }
    last.current = index;
    return undefined;
  }, [index]); // eslint-disable-line react-hooks/exhaustive-deps
  const dismiss = (days = 0) => {
    try { sessionStorage.setItem(seenKey, '1'); } catch { /* storage blocked */ }
    if (days) setStore('stallSnooze', { ...(getStore('stallSnooze', {}) || {}), [project.id]: Date.now() + days * DAY });
    setBubble('');
  };
  const [native, setNative] = useState(false);
  useEffect(() => { canRemind().then(setNative); }, []);
  const toggleRemind = async () => {
    const on = !settings.reminders;
    if (on && !(await allowReminders())) return;
    setStore('settings', { ...(getStore('settings', {}) || {}), reminders: on });
  };

  const put = (list) => setStore(KEY, { ...(getStore(KEY, {}) || {}), [project.id]: list.slice(-KEEP) });
  const step = route[index];
  // The stage page and the assistant count the same steps: this stage's own.
  const inStage = step ? route.filter((s) => s.stage === step.stage) : [];
  const ms = project.manuscript;
  const gaps = useMemo(() => (ms?.analysis ? planFor(project.pathway, ms.analysis.gaps || []).main : []), [project.pathway, ms?.analysis]);
  const [counts] = useStore('checkCounts', {});
  const digest = projectDigest({ project, review: entry?.review || null, refJob, step, gaps, count: savedCount(counts, project) });
  const bad = digest.find((d) => d.id === 'refs-bad');
  const chips = [
    days >= STALL_DAYS && step && L('I am stuck on this step. Where do I start?', 'توقفت عند هذه الخطوة. من أين أبدأ؟'),
    L('What should I do next?', 'ماذا أفعل الآن؟'),
    step && L(`Explain "${step.en}"`, `اشرح "${step.ar}"`),
    ms?.analysis && L('Sum up my paper in five lines', 'لخّص ورقتي في خمسة أسطر'),
    ms?.analysis && L('What are its weakest points?', 'ما أضعف نقاطها؟'),
    ms?.analysis && L('Which analysis suits my results?', 'أي تحليل يناسب نتائجي؟'),
    bad && L('How do I fix the references that need a look?', 'كيف أصلح المراجع التي تحتاج مراجعة؟'),
  ].filter(Boolean);

  const send = async (text) => {
    const q = String(text || '').trim();
    if (!q || thinking) return;
    // Scope this asynchronous turn to the project and signed-in account that
    // initiated it. Never reattach a late answer to another project/account.
    const owner=getStore('account',null)?.uid||null;
    const dataOwner=getStore('dataOwner',null);
    const live=()=> (getStore('account',null)?.uid||null)===owner && getStore('dataOwner',null)===dataOwner && (getStore('projects',[])||[]).some(p=>p?.id===project.id);
    if(!live())return;
    setQuestion('');
    const before = (getStore(KEY, {}) || {})[project.id] || [];
    put([...before, { who: 'me', text: q, at: Date.now() }]);
    setThinking(true);
    try {
      const context = assistantContext({
        project, path, start, route, index, log, stages: STAGES, question: q, review: entry?.review || null, days,
        paperText: ms?.analysis ? getManuscriptText(project.id) : '',
        data: dataFacts(projectDataset(project), 800),
      });
      // A count is never the model's to restate: a question about the references
      // that need a look is answered from the project's own numbers, and any
      // count the model writes that the app did not compute is replaced.
      const counts = assistantCounts(project);
      const direct = referenceCountAnswer(q, counts, { arabic });
      const memory = !direct&&MEMORY_ENABLED ? projectMemoryForAsk(project.id,q,step?.stage) : {text:'',trace:[]};
      const reply = direct || String(await ask(assistantPrompt({ context, history: before, question: q, arabic, memory:memory.text }))).trim();
      if(!live())return;
      const safe = direct ? { text: reply } : repairCounts(reply, counts, { arabic });
      const now = (getStore(KEY, {}) || {})[project.id] || [];
      put([...now, { who: 'ai', text: String(safe.text).trim(), at: Date.now(), ...(memory.trace.length?{memoryTrace:memory.trace}:{}) }]);
    } catch (e) {
      if(!live())return;
      const now = (getStore(KEY, {}) || {})[project.id] || [];
      put([...now, { who: 'ai', text: e.message || L('I could not answer just now.', 'لم أستطع الإجابة الآن.'), error: true, at: Date.now() }]);
    } finally { setThinking(false); }
  };

  const go = (d) => {
    setOpen(false);
    if (d.panel) setTimeout(() => openPanel(d.panel), 80);
    else if (d.step && step?.tools?.[0]) onOpen(step.tools[0].to);
  };
  const dot = { bad: 'bg-red-500', warn: 'bg-amber-500', info: 'bg-[rgb(var(--mod-solid))]' };
  const waiting = digest.filter((d) => d.tone !== 'info').length;
  const done = log.filter((l) => l.kind === 'done').length;

  return (
    <>
      {bubble && nudge && (
        <div role="status" className={`mod-${path.tone} fixed start-4 z-30 w-[min(22rem,calc(100vw-2rem))] rounded-[18px] border border-line bg-card p-3.5 shadow-lg bottom-[calc(4.75rem+env(safe-area-inset-bottom))]`}>
          <button type="button" onClick={() => dismiss()} className="absolute end-1.5 top-1.5 grid h-9 w-9 place-items-center rounded-full text-slate-500" aria-label={L('Close', 'إغلاق')}>
            <X size={16} aria-hidden="true" />
          </button>
          {bubble === 'moved' ? (
            <p className="flex items-start gap-2 pe-8 text-[14px] leading-5">
              <PartyPopper size={18} className="mod-ink mt-0.5 shrink-0" aria-hidden="true" />
              <span><span className="font-semibold">{L('Well done.', 'أحسنت.')}</span> {L(nudge.en, nudge.ar)}.</span>
            </p>
          ) : (
            <>
              <p className="flex items-center gap-2 pe-8 text-[13px] font-semibold text-amber-800 dark:text-amber-200">
                <Clock size={16} aria-hidden="true" /> {L(`${days} days on this step`, `${days} أيام على هذه الخطوة`)}
              </p>
              <p className="mt-1 text-[15px] font-semibold leading-6">{L(`Now: ${step?.en}`, `الآن: ${step?.ar}`)}</p>
              {((arabic ? step?.tipsAr : step?.tips) || [])[0] && (
                <p className="mt-1 text-[14px] leading-5">{L('A small first move: ', 'خطوة أولى صغيرة: ')}{(arabic ? step.tipsAr : step.tips)[0]}</p>
              )}
              <div className="mt-2.5 flex flex-wrap gap-2">
                <button type="button" onClick={() => { dismiss(); setOpen(true); }} className="mod-solid inline-flex min-h-[44px] items-center gap-1.5 rounded-full px-4 text-[14px] font-semibold">
                  {L('Help me start', 'ساعدني أبدأ')} <ArrowRight size={16} className="flip-rtl" aria-hidden="true" />
                </button>
                <button type="button" onClick={() => dismiss(1)} className="btn-ghost min-h-[44px] px-3 text-[14px]">{L('Tomorrow', 'غدًا')}</button>
              </div>
            </>
          )}
        </div>
      )}
      {slot && !inMenu && createPortal(
        <button type="button" data-open-assistant onClick={() => { setOpen(true); if (bubble) dismiss(); }} title={L('Assistant', 'المساعد')}
          className={`mod-${path.tone} mod-soft relative grid h-11 w-11 shrink-0 place-items-center rounded-full`}
          aria-label={L('Open the assistant', 'افتح المساعد')}>
          <MessageCircle size={20} aria-hidden="true" />
          {waiting > 0 && <span className="absolute -end-1 -top-1 grid h-5 min-w-5 place-items-center rounded-full bg-red-600 px-1 text-[11px] font-bold leading-none text-white">{waiting}</span>}
        </button>, slot)}
      <Sheet open={open} onClose={() => setOpen(false)} title={L('Your research assistant', 'مساعدك البحثي')}
        footer={hasKey() ? (
          <form onSubmit={(e) => { e.preventDefault(); send(question); }} className="flex gap-2">
            <input value={question} onChange={(e) => setQuestion(e.target.value)} dir="auto" className="input min-h-[44px] flex-1"
              placeholder={L('Ask about a step, a result or your paper', 'اسأل عن خطوة أو نتيجة أو ورقتك')} />
            <button type="submit" disabled={!question.trim() || thinking} className="mod-solid grid min-h-[44px] min-w-[44px] place-items-center rounded-full" aria-label={L('Send', 'إرسال')}>
              <Send size={18} className="flip-rtl" aria-hidden="true" />
            </button>
          </form>
        ) : null}>
        <div className={`mod-${path.tone} space-y-4`}>
          <div className="mod-soft rounded-[16px] p-3">
            <p className="text-[13px] font-semibold">{L('Your progress', 'تقدمك')}</p>
            <p className="text-[14px] leading-5">
              {route.length
                ? step
                  ? L(`Stage ${STAGES.find((s) => s.id === step.stage)?.n}: ${STAGES.find((s) => s.id === step.stage)?.en}, step ${inStage.indexOf(step) + 1} of ${inStage.length}. ${done} of all ${route.length} steps done.`, `المرحلة ${STAGES.find((s) => s.id === step.stage)?.n}: ${STAGES.find((s) => s.id === step.stage)?.ar}، الخطوة ${inStage.indexOf(step) + 1} من ${inStage.length}. أنجزت ${done} من كل الخطوات الـ${route.length}.`)
                  : L(`You covered all ${route.length} steps.`, `أنهيت الخطوات الـ${route.length} كلها.`)
                : L('Pick where to start, and I can help from there.', 'اختر من أين تبدأ، وسأساعدك من هناك.')}
            </p>
            {route.length > 0 && (
              <span className="mt-2 block h-1.5 overflow-hidden rounded-full bg-[rgb(var(--mod-solid)/0.18)]" aria-hidden="true">
                <span className="mod-rule block h-full rounded-full" style={{ width: `${Math.round(((step ? index : route.length) / route.length) * 100)}%` }} />
              </span>
            )}
            {nudge?.step && <p className="mt-2 text-[14px] font-semibold leading-5">{L(nudge.en, nudge.ar)}</p>}
            {days >= STALL_DAYS && <p className="mt-1 flex items-center gap-1.5 text-[13px] text-amber-800 dark:text-amber-200"><Clock size={14} aria-hidden="true" /> {L(`You have been on this step for ${days} days. Start with the first tip below, or ask me.`, `أنت على هذه الخطوة منذ ${days} أيام. ابدأ بأول نصيحة أدناه، أو اسألني.`)}</p>}
            {native && route.length > 0 && (
              <button type="button" onClick={toggleRemind} role="switch" aria-checked={Boolean(settings.reminders)}
                className="mt-2 flex min-h-[44px] w-full items-center gap-2 border-t border-[rgb(var(--mod-solid)/0.2)] pt-2 text-start text-[13px]">
                <Bell size={16} className="mod-ink shrink-0" aria-hidden="true" />
                <span className="min-w-0 flex-1">{L(`Remind me if I stop for ${STALL_DAYS} days`, `ذكّرني إذا توقفت ${STALL_DAYS} أيام`)}</span>
                <span className={`relative h-6 w-10 shrink-0 rounded-full transition-colors ${settings.reminders ? 'mod-solid' : 'bg-slate-300 dark:bg-slate-600'}`} aria-hidden="true">
                  <span className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-all ${settings.reminders ? 'start-[1.125rem]' : 'start-0.5'}`} />
                </span>
              </button>
            )}
          </div>

          {digest.length > 0 && (
            <div className="space-y-2">
              <p className="text-[14px] font-semibold">{L('What to do next', 'ماذا تفعل الآن')}</p>
              <ul className="divide-y divide-line rounded-[16px] border border-line">
                {digest.map((d) => (
                  <li key={d.id}>
                    <button type="button" onClick={() => go(d)} disabled={!d.panel && !(d.step && step?.tools?.length)}
                      className="flex min-h-[52px] w-full items-start gap-3 px-3 py-2.5 text-start disabled:cursor-default">
                      <span className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${dot[d.tone] || dot.info}`} aria-hidden="true" />
                      <span className="min-w-0 flex-1 text-[14px] leading-5">{L(d.en, d.ar)}</span>
                      {(d.panel || (d.step && step?.tools?.length)) && <ArrowRight size={16} className="mt-0.5 shrink-0 text-slate-400 flip-rtl" aria-hidden="true" />}
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {step && (step.tips || []).length > 0 && (
            <div className="space-y-1.5">
              <p className="flex items-center gap-1.5 text-[14px] font-semibold"><Lightbulb size={16} className="mod-ink" aria-hidden="true" /> {L(`Tips for "${step.en}"`, `نصائح لـ"${step.ar}"`)}</p>
              <ul className="space-y-1">
                {(arabic ? step.tipsAr : step.tips).map((tip) => (
                  <li key={tip} className="flex gap-2 text-[14px] leading-5"><span className="mod-ink" aria-hidden="true">•</span><span>{tip}</span></li>
                ))}
              </ul>
            </div>
          )}

          {MEMORY_ENABLED && <ProjectMemory key={project.id} projectId={project.id}/>}
          <div className="space-y-3 border-t border-line pt-3">
            <p className="text-[14px] font-semibold">{L('Ask me', 'اسألني')}</p>
            {!hasKey() && <p className="rounded-[14px] bg-amber-50 p-3 text-[14px] leading-5 text-amber-900 dark:bg-amber-900/30 dark:text-amber-100">{L('Add your Gemini or Groq key in Settings to ask questions here. The list above works without it.', 'أضف مفتاح Gemini أو Groq في الإعدادات لتسأل هنا. القائمة أعلاه تعمل دونه.')}</p>}
            {hasKey() && chat.length === 0 && <p className="muted text-[13px] leading-5">{L('I know your route, what the checks found and your paper, so ask in your own words.', 'أعرف مسارك وما وجدته الفحوص وورقتك، فاسأل بكلماتك.')}</p>}
            {hasKey() && <AiUseNote />}
            {chat.map((m, i) => (m.who === 'me' ? (
              <div key={i} className="flex justify-end">
                <p dir="auto" className="mod-soft max-w-[85%] whitespace-pre-line rounded-[16px] px-3.5 py-2 text-[15px] leading-6">{m.text}</p>
              </div>
            ) : (
              <div key={i}><p dir="auto" className={`whitespace-pre-line rounded-[16px] bg-surface-wash px-3.5 py-2.5 text-[15px] leading-6 ${m.error ? 'text-red-700' : ''}`}>{m.text}</p><AnswerMemoryTrace trace={m.memoryTrace}/></div>
            )))}
            {thinking && <p className="muted flex items-center gap-2 text-[14px]"><Loader2 size={16} className="animate-spin" aria-hidden="true" /> {L('Thinking…', 'أفكر…')}</p>}
            {hasKey() && !thinking && (
              <div className="flex flex-wrap gap-2">
                {chips.map((c) => (
                  <button key={c} type="button" onClick={() => send(c)} className="btn-soft min-h-[38px] px-3 text-start text-[13px]">{c}</button>
                ))}
              </div>
            )}
            {chat.length > 0 && !thinking && (
              <button type="button" onClick={() => put([])} className="btn-ghost inline-flex min-h-[36px] items-center gap-1.5 px-2 text-[13px]">
                <Trash2 size={14} aria-hidden="true" /> {L('Clear this chat', 'امسح هذه المحادثة')}
              </button>
            )}
            <div ref={end} />
          </div>
        </div>
      </Sheet>
    </>
  );
}
