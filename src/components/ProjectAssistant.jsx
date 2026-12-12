import { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowRight, Lightbulb, Loader2, MessageCircle, Send, Trash2 } from 'lucide-react';
import { Sheet } from './ui.jsx';
import { getStore, setStore, useStore } from '../lib/store.js';
import { ask, hasKey } from '../lib/ai.js';
import { getManuscriptText, useEntry } from '../lib/manudoc.js';
import { dataFacts, projectDataset } from '../lib/projectdata.js';
import { STAGES } from '../lib/pathways.js';
import { planFor } from '../lib/pathlist.js';
import { assistantContext, assistantPrompt } from '../lib/assistant.js';
import { projectDigest } from '../lib/digest.js';
import { openPanel, usePanelOpen } from '../lib/panels.js';

const KEY = 'assistantChat';
const KEEP = 30;

/**
 * The project assistant: one button on the project page. It opens with where
 * the researcher is and what to do next, worked out on the device from the
 * checks (each line opens the panel that holds the tools), the tips for the
 * current step, and a chat about the route, the results and the paper.
 * The chat is kept per project on the device.
 */
export default function ProjectAssistant({ project, path, start, route, index, log, refJob, L, arabic, onOpen }) {
  const [open, setOpen] = useState(false);
  usePanelOpen('assistant', () => setOpen(true));
  const [all] = useStore(KEY, {});
  const chat = (all || {})[project.id] || [];
  const [question, setQuestion] = useState('');
  const [thinking, setThinking] = useState(false);
  const end = useRef(null);
  const entry = useEntry(project.id);
  useEffect(() => { if (open && chat.length) end.current?.scrollIntoView?.({ block: 'end' }); }, [open, chat.length, thinking]);

  const put = (list) => setStore(KEY, { ...(getStore(KEY, {}) || {}), [project.id]: list.slice(-KEEP) });
  const step = route[index];
  const ms = project.manuscript;
  const gaps = useMemo(() => (ms?.analysis ? planFor(project.pathway, ms.analysis.gaps || []).main : []), [project.pathway, ms?.analysis]);
  const digest = projectDigest({ project, review: entry?.review || null, refJob, step, gaps });
  const bad = digest.find((d) => d.id === 'refs-bad');
  const chips = [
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
    setQuestion('');
    const before = (getStore(KEY, {}) || {})[project.id] || [];
    put([...before, { who: 'me', text: q, at: Date.now() }]);
    setThinking(true);
    try {
      const context = assistantContext({
        project, path, start, route, index, log, stages: STAGES, question: q, review: entry?.review || null,
        paperText: ms?.analysis ? getManuscriptText(project.id) : '',
        data: dataFacts(projectDataset(project), 800),
      });
      const reply = await ask(assistantPrompt({ context, history: before, question: q, arabic }));
      const now = (getStore(KEY, {}) || {})[project.id] || [];
      put([...now, { who: 'ai', text: String(reply).trim(), at: Date.now() }]);
    } catch (e) {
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
      {!ms?.analysis && <div className="h-20" aria-hidden="true" />}
      <button type="button" onClick={() => setOpen(true)}
        className="fixed start-4 z-30 inline-flex min-h-[52px] items-center gap-2 rounded-full border border-line bg-card px-4 text-[14px] font-semibold text-ink shadow-lg bottom-[calc(1rem+env(safe-area-inset-bottom))]"
        aria-label={L('Open the assistant', 'افتح المساعد')}>
        <MessageCircle size={20} className="mod-ink" aria-hidden="true" /> {L('Assistant', 'المساعد')}
        {waiting > 0 && <span className="grid h-5 min-w-5 place-items-center rounded-full bg-red-600 px-1 text-[11px] font-bold text-white">{waiting}</span>}
      </button>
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
                  ? L(`Step ${index + 1} of ${route.length}, ${done} done. Stage ${STAGES.find((s) => s.id === step.stage)?.n}: ${STAGES.find((s) => s.id === step.stage)?.en}.`, `الخطوة ${index + 1} من ${route.length}، أنجزت ${done}. المرحلة ${STAGES.find((s) => s.id === step.stage)?.n}: ${STAGES.find((s) => s.id === step.stage)?.ar}.`)
                  : L(`You covered all ${route.length} steps.`, `أنهيت الخطوات الـ${route.length} كلها.`)
                : L('Pick where to start, and I can help from there.', 'اختر من أين تبدأ، وسأساعدك من هناك.')}
            </p>
            {route.length > 0 && (
              <span className="mt-2 block h-1.5 overflow-hidden rounded-full bg-[rgb(var(--mod-solid)/0.18)]" aria-hidden="true">
                <span className="mod-rule block h-full rounded-full" style={{ width: `${Math.round(((step ? index : route.length) / route.length) * 100)}%` }} />
              </span>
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

          <div className="space-y-3 border-t border-line pt-3">
            <p className="text-[14px] font-semibold">{L('Ask me', 'اسألني')}</p>
            {!hasKey() && <p className="rounded-[14px] bg-amber-50 p-3 text-[14px] leading-5 text-amber-950 dark:bg-amber-900/30 dark:text-amber-100">{L('Add your Gemini or Groq key in Settings to ask questions here. The list above works without it.', 'أضف مفتاح Gemini أو Groq في الإعدادات لتسأل هنا. القائمة أعلاه تعمل دونه.')}</p>}
            {hasKey() && chat.length === 0 && <p className="muted text-[13px] leading-5">{L('I know your route, what the checks found and your paper, so ask in your own words.', 'أعرف مسارك وما وجدته الفحوص وورقتك، فاسأل بكلماتك.')}</p>}
            {chat.map((m, i) => (m.who === 'me' ? (
              <div key={i} className="flex justify-end">
                <p dir="auto" className="mod-soft max-w-[85%] whitespace-pre-line rounded-[16px] px-3.5 py-2 text-[15px] leading-6">{m.text}</p>
              </div>
            ) : (
              <p key={i} dir="auto" className={`whitespace-pre-line rounded-[16px] bg-surface-wash px-3.5 py-2.5 text-[15px] leading-6 ${m.error ? 'text-red-700' : ''}`}>{m.text}</p>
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
