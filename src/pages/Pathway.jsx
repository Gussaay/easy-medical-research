import { useEffect, useRef, useState } from 'react';
import { Link, Navigate, useNavigate, useParams } from 'react-router-dom';
import { ArrowRight, Check, HelpCircle, Loader2, RotateCcw, Send, SkipForward } from 'lucide-react';
import { Page } from '../components/ui.jsx';
import Logo from '../components/Logo.jsx';
import { pathwayById, routeFor } from '../lib/pathways.js';
import { useStore } from '../lib/store.js';
import { useArabic } from '../lib/lang.js';
import { ask, hasKey } from '../lib/ai.js';

const EMPTY = { start: null, index: 0, log: [], help: [] };

// A guided pathway as a conversation: the guide asks where you are, then
// takes you through one step at a time. Progress is kept on the device.
export default function Pathway() {
  const { id } = useParams();
  const path = pathwayById(id);
  const arabic = useArabic();
  const navigate = useNavigate();
  const [all, setAll] = useStore('pathways', {});
  const state = { ...EMPTY, ...(all[id] || {}) };
  const returning = useRef(Boolean(all[id]?.start && (all[id]?.log || []).length)).current;
  const [chat, setChat] = useState([]); // free questions to the assistant, this visit only
  const [question, setQuestion] = useState('');
  const [thinking, setThinking] = useState(false);
  const end = useRef(null);
  const L = (en, ar) => (arabic ? ar : en);

  useEffect(() => {
    try { sessionStorage.setItem('era:from', `path:${id}`); } catch { /* storage blocked */ }
  }, [id]);
  useEffect(() => { end.current?.scrollIntoView?.({ block: 'end', behavior: 'smooth' }); }, [state.index, state.log.length, state.help.length, chat.length]);

  if (!path) return <Navigate to="/" replace />;

  const save = (next) => setAll({ ...all, [id]: { ...state, ...next, updated: Date.now() } });
  const route = state.start ? routeFor(path, state.start) : [];
  const step = route[state.index];
  const finished = Boolean(state.start) && !step;
  const start = path.starts.find((s) => s.id === state.start);
  const nextPath = pathwayById(path.next);
  const Icon = path.icon;

  const answer = (kind) => {
    if (!step) return;
    save({ index: state.index + 1, log: [...state.log, { step: step.id, kind }] });
    setChat([]);
  };
  const toggleHelp = () => step && save({ help: state.help.includes(step.id) ? state.help : [...state.help, step.id] });
  const restart = () => { save({ ...EMPTY }); setChat([]); };
  const open = (to) => {
    try { sessionStorage.setItem('era:from', `path:${id}`); } catch { /* storage blocked */ }
    navigate(to);
  };

  const askGuide = async (e) => {
    e.preventDefault();
    const q = question.trim();
    if (!q || thinking) return;
    setQuestion('');
    setChat((c) => [...c, { who: 'me', text: q }]);
    setThinking(true);
    try {
      const where = step ? `They are on the step "${step.en}": ${step.say}` : 'They have finished the pathway.';
      const reply = await ask(
        `You are a friendly research guide inside a research assistant app for doctors. The user is following the pathway "${path.title}". ${where}\n` +
        `Answer their question in ${arabic ? 'Arabic' : 'English'}, in at most five short sentences, practical and specific. ` +
        `Do not invent references.\n\nQuestion: ${q}`,
      );
      setChat((c) => [...c, { who: 'guide', text: String(reply).trim() }]);
    } catch (err) {
      setChat((c) => [...c, { who: 'guide', text: err.message || L('I could not answer just now.', 'لم أستطع الإجابة الآن.') }]);
    } finally {
      setThinking(false);
    }
  };

  const done = state.log.filter((l) => l.kind === 'done').length;
  const progress = route.length ? Math.round((state.index / route.length) * 100) : 0;

  return (
    <div className={`mod-${path.tone}`}>
      <Page title={L(path.title, path.ar)} back="/" action={state.start && (
        <button onClick={restart} className="btn-soft min-h-[40px] px-3 text-sm" aria-label={L('Start again', 'ابدأ من جديد')}>
          <RotateCcw size={16} aria-hidden="true" /> <span className="hidden sm:inline">{L('Start again', 'ابدأ من جديد')}</span>
        </button>
      )}>
        <section className="mod-soft flex items-center gap-4 rounded-[20px] p-4">
          <span className="mod-solid grid h-12 w-12 shrink-0 place-items-center rounded-[14px]">
            <Icon size={24} aria-hidden="true" />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block text-[15px] font-semibold leading-6">{L(path.tag, path.tagAr)}</span>
            {state.start ? (
              <>
                <span className="block text-[13px] leading-5 opacity-80">
                  {finished
                    ? L(`All ${route.length} steps covered`, `اكتملت الخطوات الـ${route.length}`)
                    : L(`Step ${state.index + 1} of ${route.length}`, `الخطوة ${state.index + 1} من ${route.length}`)}
                </span>
                <span className="mt-2 block h-1.5 overflow-hidden rounded-full bg-[rgb(var(--mod-solid)/0.18)]" role="progressbar" aria-valuenow={finished ? 100 : progress} aria-valuemin={0} aria-valuemax={100}>
                  <span className="mod-rule block h-full rounded-full transition-all" style={{ width: `${finished ? 100 : progress}%` }} />
                </span>
              </>
            ) : (
              <span className="block text-[13px] leading-5 opacity-80">{L('Tell the guide where you are, and it takes you step by step', 'أخبر المرشد أين أنت، وسيأخذك خطوة بخطوة')}</span>
            )}
          </span>
        </section>

        <div className="space-y-3" aria-live="polite">
          <Guide>{L(path.hello, path.helloAr)}</Guide>

          {!state.start && (
            <div className="flex flex-wrap justify-end gap-2">
              {path.starts.map((s) => (
                <button key={s.id} onClick={() => save({ start: s.id, index: 0, log: [], help: [] })} className="mod-soft min-h-[44px] rounded-full px-4 text-[15px] font-medium">
                  {L(s.en, s.ar)}
                </button>
              ))}
            </div>
          )}

          {start && (
            <>
              <Me>{L(start.en, start.ar)}</Me>
              <Guide>
                <p>{L(`Good. Here is your route, ${route.length} steps:`, `حسنًا. هذا مسارك، ${route.length} خطوات:`)}</p>
                <ol className="mt-2 space-y-1">
                  {route.map((s, i) => (
                    <li key={s.id} className="flex items-center gap-2 text-[14px] leading-5">
                      <span className={`grid h-5 w-5 shrink-0 place-items-center rounded-full text-[11px] font-semibold ${i < state.index ? 'mod-solid' : 'mod-soft'}`}>
                        {i < state.index ? <Check size={12} aria-hidden="true" /> : i + 1}
                      </span>
                      <span className={i === state.index ? 'font-semibold' : 'muted'}>{L(s.en, s.ar)}</span>
                    </li>
                  ))}
                </ol>
              </Guide>
            </>
          )}

          {state.log.map((l, i) => {
            const s = route[i];
            if (!s) return null;
            return (
              <div key={`${l.step}-${i}`} className="space-y-3">
                <Guide muted>{L(`Step ${i + 1}: ${s.en}`, `الخطوة ${i + 1}: ${s.ar}`)}</Guide>
                <Me>{l.kind === 'done' ? L('Done', 'تم') : L('Skipped for now', 'تخطيت مؤقتًا')}</Me>
              </div>
            );
          })}

          {step && (
            <>
              {returning && state.log.length > 0 && chat.length === 0 && (
                <Guide>{L(`Welcome back. Last time you reached "${step.en}". Shall we carry on?`, `مرحبًا بعودتك. وصلت في المرة السابقة إلى "${step.ar}". هل نكمل؟`)}</Guide>
              )}
              <div className="flex gap-2">
                <Avatar />
                <div className="min-w-0 flex-1 rounded-[20px] rounded-ss-md border border-line bg-card p-4 shadow-card">
                  <p className="mod-ink text-[13px] font-medium leading-5">
                    {L(`Step ${state.index + 1} of ${route.length}`, `الخطوة ${state.index + 1} من ${route.length}`)}
                  </p>
                  <p className="text-[17px] font-semibold leading-7">{L(step.en, step.ar)}</p>
                  <p className="mt-1 text-[15px] leading-6">{L(step.say, step.sayAr)}</p>
                  <div className="mt-3 flex flex-wrap gap-2">
                    {step.tools.map((t) => (
                      <button key={t.to + t.en} onClick={() => open(t.to)} className="mod-solid inline-flex min-h-[44px] items-center gap-2 rounded-full px-4 text-[14px] font-medium">
                        {L(`Open ${t.en}`, `افتح ${t.ar}`)} <ArrowRight size={16} className="flip-rtl" aria-hidden="true" />
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {state.help.includes(step.id) && (
                <>
                  <Me>{L('Help me with this step', 'ساعدني في هذه الخطوة')}</Me>
                  <Guide>
                    <ul className="space-y-1.5">
                      {(arabic ? step.tipsAr : step.tips).map((tip) => (
                        <li key={tip} className="flex gap-2 text-[15px] leading-6">
                          <span className="mod-ink" aria-hidden="true">•</span><span>{tip}</span>
                        </li>
                      ))}
                    </ul>
                  </Guide>
                </>
              )}
            </>
          )}

          {chat.map((m, i) => (m.who === 'me' ? <Me key={i}>{m.text}</Me> : <Guide key={i}><p className="whitespace-pre-line">{m.text}</p></Guide>))}
          {thinking && <Guide><Loader2 size={18} className="animate-spin" aria-label={L('Thinking', 'أفكر')} /></Guide>}

          {finished && (
            <>
              <Guide>
                {L(
                  `That's the whole route: you finished ${done} of ${route.length} steps. ${nextPath ? 'When you are ready, the next pathway takes you to publication.' : 'Well done.'}`,
                  `هذا هو المسار كاملًا: أنجزت ${done} من ${route.length} خطوات. ${nextPath ? 'عندما تكون جاهزًا، يأخذك المسار التالي إلى النشر.' : 'أحسنت.'}`,
                )}
              </Guide>
              <div className="flex flex-wrap justify-end gap-2">
                {nextPath && (
                  <Link to={`/path/${nextPath.id}`} className={`mod-${nextPath.tone} mod-solid inline-flex min-h-[44px] items-center gap-2 rounded-full px-4 text-[15px] font-medium`}>
                    {L(nextPath.title, nextPath.ar)} <ArrowRight size={16} className="flip-rtl" aria-hidden="true" />
                  </Link>
                )}
                <button onClick={restart} className="btn-soft min-h-[44px] px-4 text-[15px]">
                  <RotateCcw size={16} aria-hidden="true" /> {L('Start again', 'ابدأ من جديد')}
                </button>
              </div>
            </>
          )}
          <div ref={end} />
        </div>

        {step && (
          <div className="sticky bottom-24 z-10 space-y-2 rounded-[20px] border border-line bg-paper/95 p-3 shadow-card backdrop-blur">
            <div className="flex flex-wrap gap-2">
              <button onClick={() => answer('done')} className="mod-solid inline-flex min-h-[44px] flex-1 items-center justify-center gap-2 rounded-full px-4 text-[15px] font-semibold">
                <Check size={18} aria-hidden="true" /> {state.index + 1 < route.length ? L('Done, next step', 'تم، الخطوة التالية') : L('Done, finish', 'تم، إنهاء')}
              </button>
              {!state.help.includes(step.id) && (
                <button onClick={toggleHelp} className="btn-soft min-h-[44px] px-4 text-[15px]">
                  <HelpCircle size={18} aria-hidden="true" /> {L('Help', 'مساعدة')}
                </button>
              )}
              <button onClick={() => answer('skip')} className="btn-soft min-h-[44px] px-4 text-[15px]">
                <SkipForward size={18} className="flip-rtl" aria-hidden="true" /> {L('Skip', 'تخطَّ')}
              </button>
            </div>
            {hasKey() && (
              <form onSubmit={askGuide} className="flex gap-2">
                <input
                  value={question}
                  onChange={(e) => setQuestion(e.target.value)}
                  placeholder={L('Ask the guide about this step', 'اسأل المرشد عن هذه الخطوة')}
                  className="input min-h-[44px] flex-1"
                  dir="auto"
                />
                <button type="submit" disabled={!question.trim() || thinking} className="btn-soft min-h-[44px] px-3" aria-label={L('Send', 'إرسال')}>
                  <Send size={18} className="flip-rtl" aria-hidden="true" />
                </button>
              </form>
            )}
          </div>
        )}

        {!state.start && (
          <p className="muted text-center text-[13px] leading-5">
            {L('Your progress stays on this device, so you can leave and come back.', 'يُحفظ تقدمك على هذا الجهاز، فيمكنك المغادرة والعودة.')}
          </p>
        )}
      </Page>
    </div>
  );
}

function Avatar() {
  return (
    <span className="mt-0.5 grid h-9 w-9 shrink-0 place-items-center overflow-hidden rounded-full border border-line bg-card">
      <Logo size={28} />
    </span>
  );
}

function Guide({ children, muted }) {
  return (
    <div className="flex gap-2">
      <Avatar />
      <div className={`min-w-0 max-w-[85%] rounded-[20px] rounded-ss-md border border-line bg-card px-4 py-3 text-[15px] leading-6 shadow-card ${muted ? 'muted' : ''}`}>
        {children}
      </div>
    </div>
  );
}

function Me({ children }) {
  return (
    <div className="flex justify-end">
      <div className="mod-soft max-w-[80%] rounded-[20px] rounded-se-md px-4 py-2.5 text-[15px] font-medium leading-6">{children}</div>
    </div>
  );
}

