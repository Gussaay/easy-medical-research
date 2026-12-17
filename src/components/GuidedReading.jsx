import { useMemo, useState } from 'react';
import { Check, ChevronLeft, ChevronRight, Highlighter, RotateCcw, X } from 'lucide-react';
import { CopyButton } from './ui.jsx';
import { useStore } from '../lib/store.js';
import { plainText } from '../lib/plainText.js';
import { PASSES, checkQuestions, flashcards, isRightAnswer, passesDone, sentencesOf } from '../lib/guidedReading.js';

const SECTION = {
  background: ['Background', 'الخلفية'], objective: ['Objective', 'الهدف'], methods: ['Methods', 'الطريقة'],
  results: ['Results', 'النتائج'], conclusions: ['Conclusions', 'الخلاصة'], text: ['Text', 'النص'],
};

/**
 * Guided three-pass reading of one paper, with a check-yourself quiz and
 * flashcards. Nothing here is written by the AI: the questions and the cards
 * are the paper's own sentences, and each one jumps back to its place.
 */
export default function GuidedReading({ sources = [], L, defaultKey = '' }) {
  const [all, setAll] = useStore('guidedReading', {});
  const [account] = useStore('account', null);
  const [key, setKey] = useState(defaultKey);
  const [pass, setPass] = useState(1);
  const [typed, setTyped] = useState({});
  const [checked, setChecked] = useState({});
  const [card, setCard] = useState(0);
  const [flipped, setFlipped] = useState(false);
  const [flash, setFlash] = useState(null);

  const source = sources.find((s) => s.key === key);
  const entry = all[key] || {};
  const sentences = useMemo(() => (source ? sentencesOf(source.pages) : []), [source]);
  const questions = useMemo(() => checkQuestions(sentences, 5), [sentences]);
  const highlights = entry.highlights || [];
  const cards = useMemo(() => flashcards(sentences, highlights), [sentences, highlights]);
  const section = (id) => L(...(SECTION[id] || SECTION.text));
  const where = (s) => [source?.kind === 'pdf' ? L(`page ${s.page + 1}`, `صفحة ${s.page + 1}`) : '', s.section ? section(s.section) : ''].filter(Boolean).join(' · ');

  const save = (patch) => setAll({ ...all, [key]: { ...entry, ...patch, at: Date.now() } });
  const answer = (id, value) => save({ answers: { ...(entry.answers || {}), [id]: value } });
  const toggleHighlight = (i) => save({ highlights: highlights.includes(i) ? highlights.filter((x) => x !== i) : [...highlights, i].sort((a, b) => a - b) });

  const jump = (i) => {
    const el = document.getElementById(`gr-s-${i}`);
    if (!el) return;
    el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    setFlash(i);
    setTimeout(() => setFlash(null), 1800);
  };

  const choose = (k) => { setKey(k); setPass(1); setTyped({}); setChecked({}); setCard(0); setFlipped(false); };
  const done = passesDone(entry);
  const current = PASSES.find((p) => p.id === pass);
  const score = questions.filter((q) => checked[q.id] && isRightAnswer(typed[q.id], q.answer)).length;
  const shown = cards[Math.min(card, Math.max(cards.length - 1, 0))];

  return (
    <div className="space-y-3">
      <select className="input w-full text-[14px]" value={key} onChange={(e) => choose(e.target.value)}>
        <option value="">{L('Choose a paper to read…', 'اختر ورقة لتقرأها…')}</option>
        {sources.map((s) => (
          <option key={s.key} value={s.key}>{all[s.key] ? `${passesDone(all[s.key])}/3 · ` : ''}{plainText(s.cite)}: {plainText(s.title).slice(0, 70)}</option>
        ))}
      </select>
      {!sources.length && <p className="muted text-[13px]">{L('Choose papers with an abstract or text in step 1 first, or upload a PDF.', 'اختر أولًا في الخطوة ١ أوراقًا لها ملخص أو نص، أو ارفع ملف PDF.')}</p>}

      {source && (<>
        {/* The three passes */}
        <div className="flex flex-wrap gap-2" role="tablist">
          {PASSES.map((p) => {
            const ok = p.prompts.every(([id]) => String(entry.answers?.[id] || '').trim().length >= 2);
            return (
              <button key={p.id} type="button" role="tab" aria-selected={pass === p.id}
                className={`chip ${pass === p.id ? 'bg-brand-700 text-white' : ''}`} onClick={() => setPass(p.id)}>
                {ok && <Check size={13} aria-hidden="true" />} {L(`Pass ${p.id}`, `القراءة ${p.id}`)}
              </button>
            );
          })}
          <span className="muted self-center text-[12px]">{L(`${done} of 3 passes done`, `أنجزت ${done} من 3 قراءات`)}</span>
        </div>
        <div className="space-y-2 rounded-[14px] bg-brand-50/60 p-3 dark:bg-slate-800">
          <p className="text-[14px] font-bold">{L(current.en, current.ar)}</p>
          <p className="muted text-[13px] leading-5">{L(current.howEn, current.howAr)}</p>
          {current.prompts.map(([id, en, ar]) => (
            <label key={id} className="block space-y-1">
              <span className="text-[13px] font-semibold">{L(en, ar)}</span>
              <textarea className="input min-h-[60px] w-full text-[14px]" dir="auto" value={entry.answers?.[id] || ''}
                onChange={(e) => answer(id, e.target.value)} />
            </label>
          ))}
          <p className="muted text-[12px]">{L('Your answers are your own notes. They are saved with this paper on this device.', 'إجاباتك ملاحظاتك أنت، وتُحفظ مع هذه الورقة على هذا الجهاز.')}</p>
        </div>

        {/* The paper itself, sentence by sentence */}
        <div>
          <p className="eyebrow flex items-center gap-1"><Highlighter size={13} aria-hidden="true" /> {L(`The paper (${source.kind === 'pdf' ? 'your PDF' : source.kind === 'full' ? 'free full text' : 'abstract only'}) · tap a sentence to keep it`, `الورقة (${source.kind === 'pdf' ? 'ملفك' : source.kind === 'full' ? 'النص الكامل المجاني' : 'الملخص فقط'}) · اضغط على جملة لتحفظها`)}</p>
          {sentences.length > 0 && <div className="mt-1.5 max-h-80 space-y-1 overflow-y-auto rounded-[14px] border border-line p-3 text-[14px] leading-6" dir="auto">
            {sentences.map((s, n) => (
              <span key={s.i}>
                {(n === 0 || sentences[n - 1].section !== s.section) && s.section && (
                  <span className="mt-2 block text-[12px] font-extrabold uppercase tracking-wide text-brand-800">{section(s.section)}</span>
                )}
                <button type="button" id={`gr-s-${s.i}`} onClick={() => toggleHighlight(s.i)} aria-pressed={highlights.includes(s.i)}
                  className={`inline rounded px-0.5 text-start transition-colors ${highlights.includes(s.i) ? 'bg-amber-200/80 dark:bg-amber-700/50' : 'hover:bg-surface-wash'} ${flash === s.i ? 'ring-2 ring-brand-500' : ''}`}>
                  {s.text}
                </button>{' '}
              </span>
            ))}
          </div>}
          {!sentences.length && (
            <p className="mt-1 rounded-[12px] bg-amber-50 p-2.5 text-[13px] font-semibold text-amber-900">
              {account
                ? L('This paper\'s text has not reached this device yet. PDFs you upload are kept in your account: open the app once on the device where you uploaded this one, and it comes here within a minute. You can also upload the PDF again in step 1.',
                  'نص هذه الورقة لم يصل إلى هذا الجهاز بعد. تُحفظ ملفات PDF التي ترفعها في حسابك: افتح التطبيق مرة على الجهاز الذي رفعتها منه، وستصل هنا خلال دقيقة. ويمكنك أيضًا رفع الملف مرة أخرى في الخطوة ١.')
                : L('This paper\'s text is not on this device. Sign in to keep your PDFs in your account and read them on your other devices, or upload the PDF again in step 1.',
                  'نص هذه الورقة غير موجود على هذا الجهاز. سجّل الدخول لتحفظ ملفات PDF في حسابك وتقرأها على أجهزتك الأخرى، أو ارفع الملف مرة أخرى في الخطوة ١.')}
            </p>
          )}
          {source.kind === 'abstract' && <p className="muted mt-1 text-[12px]">{L('Only the abstract is here. Upload the PDF in step 1 to read the whole paper this way.', 'الملخص فقط متاح هنا. ارفع ملف PDF في الخطوة ١ لتقرأ الورقة كاملة بهذه الطريقة.')}</p>}
        </div>

        {/* Check yourself */}
        <div className="space-y-2">
          <p className="eyebrow">{L('Check yourself: fill in the number the paper reports', 'اختبر نفسك: أكمل الرقم الذي تذكره الورقة')}</p>
          {!questions.length && <p className="muted text-[13px]">{L('This text has no numbers to ask about.', 'لا توجد في هذا النص أرقام يمكن السؤال عنها.')}</p>}
          {questions.map((q, n) => {
            const isChecked = checked[q.id];
            const right = isChecked && isRightAnswer(typed[q.id], q.answer);
            return (
              <div key={q.id} className="space-y-1.5 rounded-[14px] border border-line p-3">
                <p className="text-[14px] leading-6" dir="auto">
                  <span className="font-bold">{n + 1}. </span>{q.before}
                  <input aria-label={L(`Answer ${n + 1}`, `الإجابة ${n + 1}`)} dir="ltr"
                    className="mx-1 inline-block w-24 rounded-md border border-line bg-white px-1.5 py-0.5 text-center text-[14px] dark:bg-slate-900"
                    value={typed[q.id] || ''} onChange={(e) => { setTyped({ ...typed, [q.id]: e.target.value }); setChecked({ ...checked, [q.id]: false }); }}
                    onKeyDown={(e) => e.key === 'Enter' && setChecked({ ...checked, [q.id]: true })} />
                  {q.after}
                </p>
                <div className="flex flex-wrap items-center gap-2">
                  <button type="button" className="btn-soft min-h-[36px] px-3 text-[13px]" disabled={!String(typed[q.id] || '').trim()} onClick={() => setChecked({ ...checked, [q.id]: true })}>{L('Check', 'تحقق')}</button>
                  {isChecked && (right
                    ? <span className="text-[13px] font-bold text-emerald-700">{L('Right', 'صحيح')}</span>
                    : <span className="text-[13px] font-bold text-amber-800">{L(`The paper says ${q.answer}`, `تقول الورقة ${q.answer}`)}</span>)}
                  <button type="button" className="text-[13px] font-semibold text-brand-700 underline" onClick={() => jump(q.sentence)}>{L('Show in the paper', 'اعرضها في الورقة')}</button>
                </div>
              </div>
            );
          })}
          {questions.length > 0 && Object.values(checked).some(Boolean) && (
            <p className="text-[13px] font-semibold">{L(`${score} of ${questions.length} right`, `${score} من ${questions.length} صحيحة`)}</p>
          )}
        </div>

        {/* Flashcards */}
        <div className="space-y-2">
          <p className="eyebrow">{L('Flashcards: the paper’s own words', 'بطاقات المراجعة: كلمات الورقة نفسها')}</p>
          {!cards.length && <p className="muted text-[13px]">{L('Tap sentences in the paper above to make flashcards.', 'اضغط على جمل في الورقة أعلاه لتصنع بطاقات.')}</p>}
          {shown && (<>
            {shown.starter && <p className="muted text-[12px]">{L('Starting cards from the abstract’s results and conclusions. Tap sentences above to make your own.', 'بطاقات أولى من نتائج الملخص وخلاصته. اضغط على جمل أعلاه لتصنع بطاقاتك.')}</p>}
            <button type="button" onClick={() => setFlipped(!flipped)} aria-label={L('Turn the card over', 'اقلب البطاقة')}
              className="block min-h-[120px] w-full rounded-[16px] border-2 border-brand-200 bg-white p-4 text-start dark:bg-slate-900">
              {flipped ? (
                <>
                  <span className="block text-[15px] leading-6" dir="auto">“{shown.quote}”</span>
                  <span className="muted mt-2 block text-[12px]">{source.cite} · {where(sentences[shown.sentence])}</span>
                </>
              ) : (
                <>
                  <span className="eyebrow block">{source.cite} · {section(shown.section)}</span>
                  <span className="mt-1 block text-[15px] font-bold">{L(`What does the paper say in its ${section(shown.section).toLowerCase()} here?`, `ماذا تقول الورقة في ${section(shown.section)} هنا؟`)}</span>
                  <span className="muted mt-2 block text-[12px]">{L('Say it to yourself, then tap to see the exact words.', 'قلها لنفسك، ثم اضغط لترى الكلمات بالضبط.')}</span>
                </>
              )}
            </button>
            <div className="flex flex-wrap items-center gap-2">
              <button type="button" className="btn-soft min-h-[38px] px-2.5" disabled={card === 0} onClick={() => { setCard(card - 1); setFlipped(false); }} aria-label={L('Previous card', 'البطاقة السابقة')}><ChevronLeft size={16} className="rtl:rotate-180" /></button>
              <span className="text-[13px] font-semibold">{Math.min(card, cards.length - 1) + 1} / {cards.length}</span>
              <button type="button" className="btn-soft min-h-[38px] px-2.5" disabled={card >= cards.length - 1} onClick={() => { setCard(card + 1); setFlipped(false); }} aria-label={L('Next card', 'البطاقة التالية')}><ChevronRight size={16} className="rtl:rotate-180" /></button>
              <button type="button" className="text-[13px] font-semibold text-brand-700 underline" onClick={() => jump(shown.sentence)}>{L('Show in the paper', 'اعرضها في الورقة')}</button>
              {!shown.starter && (
                <button type="button" className="btn-ghost min-h-[38px] px-2.5 text-[13px]" onClick={() => { toggleHighlight(shown.sentence); setCard(0); setFlipped(false); }}>
                  <X size={14} /> {L('Remove card', 'احذف البطاقة')}
                </button>
              )}
              <CopyButton text={cards.map((c) => `“${c.quote}” (${source.cite}, ${where(sentences[c.sentence])})`).join('\n\n')} label={L('Copy all cards', 'انسخ كل البطاقات')} />
            </div>
          </>)}
          {(entry.answers || highlights.length > 0) && (
            <button type="button" className="btn-ghost min-h-[36px] px-2.5 text-[12px]" onClick={() => { if (!window.confirm(L('Clear your notes and cards for this paper?', 'هل تمسح ملاحظاتك وبطاقاتك لهذه الورقة؟'))) return; const next = { ...all }; delete next[key]; setAll(next); setCard(0); }}>
              <RotateCcw size={13} /> {L('Clear my notes and cards for this paper', 'امسح ملاحظاتي وبطاقاتي لهذه الورقة')}
            </button>
          )}
        </div>
      </>)}
    </div>
  );
}
