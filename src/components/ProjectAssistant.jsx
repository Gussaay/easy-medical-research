import { useEffect, useRef, useState } from 'react';
import { Loader2, Send, Sparkles, Trash2 } from 'lucide-react';
import { Sheet } from './ui.jsx';
import { getStore, setStore, useStore } from '../lib/store.js';
import { ask, hasKey } from '../lib/ai.js';
import { getManuscriptText, useEntry } from '../lib/manudoc.js';
import { dataFacts, projectDataset } from '../lib/projectdata.js';
import { STAGES } from '../lib/pathways.js';
import { assistantContext, assistantPrompt } from '../lib/assistant.js';

const KEY = 'assistantChat';
const KEEP = 30;

/**
 * The project assistant: one button on the project page that opens a chat
 * about where the researcher is, what to do next, and their paper. The chat
 * is kept per project on the device.
 */
export default function ProjectAssistant({ project, path, start, route, index, log, L, arabic }) {
  const [open, setOpen] = useState(false);
  const [all] = useStore(KEY, {});
  const chat = (all || {})[project.id] || [];
  const [question, setQuestion] = useState('');
  const [thinking, setThinking] = useState(false);
  const end = useRef(null);
  const entry = useEntry(project.id);
  useEffect(() => { if (open) end.current?.scrollIntoView?.({ block: 'end' }); }, [open, chat.length, thinking]);

  const put = (list) => setStore(KEY, { ...(getStore(KEY, {}) || {}), [project.id]: list.slice(-KEEP) });
  const step = route[index];
  const ms = project.manuscript;
  const refs = ms?.analysis?.references || [];
  const bad = refs.filter((_, i) => ms?.checks?.[i]?.state && ms.checks[i].state !== 'verified').length;
  const chips = [
    L('What should I do next?', 'ماذا أفعل الآن؟'),
    step && L(`Explain "${step.en}"`, `اشرح "${step.ar}"`),
    ms?.analysis && L('Sum up my paper in five lines', 'لخّص ورقتي في خمسة أسطر'),
    ms?.analysis && L('What are its weakest points?', 'ما أضعف نقاطها؟'),
    bad > 0 && L(`How do I fix the ${bad} references that need a look?`, `كيف أصلح المراجع الـ${bad} التي تحتاج مراجعة؟`),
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

  const where = step
    ? L(`You are on step ${index + 1} of ${route.length}: ${step.en}.`, `أنت في الخطوة ${index + 1} من ${route.length}: ${step.ar}.`)
    : route.length ? L('You have covered the whole route.', 'أنهيت المسار كله.') : L('Pick where to start, and I can help from there.', 'اختر من أين تبدأ، وسأساعدك من هناك.');

  return (
    <>
      {!ms?.analysis && <div className="h-20" aria-hidden="true" />}
      <button type="button" onClick={() => setOpen(true)}
        className="btn-soft fixed start-4 z-30 inline-flex min-h-[52px] items-center gap-2 rounded-full px-4 text-[14px] font-semibold shadow-lg bottom-[calc(1rem+env(safe-area-inset-bottom))]"
        aria-label={L('Ask the assistant', 'اسأل المساعد')}>
        <Sparkles size={18} aria-hidden="true" /> {L('Ask', 'اسأل')}
      </button>
      <Sheet open={open} onClose={() => setOpen(false)} title={L('Ask about your project', 'اسأل عن مشروعك')}
        footer={hasKey() ? (
          <form onSubmit={(e) => { e.preventDefault(); send(question); }} className="flex gap-2">
            <input value={question} onChange={(e) => setQuestion(e.target.value)} dir="auto" className="input min-h-[44px] flex-1"
              placeholder={L('Ask about a step, a result or your paper', 'اسأل عن خطوة أو نتيجة أو ورقتك')} />
            <button type="submit" disabled={!question.trim() || thinking} className="mod-solid grid min-h-[44px] min-w-[44px] place-items-center rounded-full" aria-label={L('Send', 'إرسال')}>
              <Send size={18} className="flip-rtl" aria-hidden="true" />
            </button>
          </form>
        ) : null}>
        <div className="space-y-3">
          <p className="muted text-[13px] leading-5">{where} {L('I know your route, what the checks found and your paper\'s abstract, so ask in your own words.', 'أعرف مسارك وما وجدته الفحوص وملخص ورقتك، فاسأل بكلماتك.')}</p>
          {!hasKey() && <p className="rounded-[14px] bg-amber-50 p-3 text-[14px] leading-5 text-amber-950">{L('Add your Gemini or Groq key in Settings to ask questions here.', 'أضف مفتاح Gemini أو Groq في الإعدادات لتسأل هنا.')}</p>}
          {chat.map((m, i) => (m.who === 'me' ? (
            <div key={i} className="flex justify-end">
              <p dir="auto" className="mod-soft max-w-[85%] whitespace-pre-line rounded-[16px] px-3.5 py-2 text-[15px] leading-6">{m.text}</p>
            </div>
          ) : (
            <p key={i} dir="auto" className={`whitespace-pre-line rounded-[16px] border border-line px-3.5 py-2.5 text-[15px] leading-6 ${m.error ? 'text-red-700' : ''}`}>{m.text}</p>
          )))}
          {thinking && <p className="muted flex items-center gap-2 text-[14px]"><Loader2 size={16} className="animate-spin" aria-hidden="true" /> {L('Thinking…', 'أفكر…')}</p>}
          {hasKey() && !thinking && (
            <div className="flex flex-wrap gap-2">
              {chips.map((c) => (
                <button key={c} type="button" onClick={() => send(c)} className="btn-soft min-h-[40px] px-3 text-start text-[13px]">{c}</button>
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
      </Sheet>
    </>
  );
}
