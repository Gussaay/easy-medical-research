import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { BookOpen, Flag, Loader2, Quote, Search, ShieldCheck, Square, ThumbsDown, ThumbsUp } from 'lucide-react';
import { CopyButton, ErrorNote, Info, Sheet } from './ui.jsx';
import { aiState } from '../lib/ai.js';
import { usableOrder } from '../lib/aiorder.js';
import { aiLabel, allFailedText, askLibraryInOrder, flagCitation, giveConsent, LIBRARY_LABEL, libraryMissNote, reasonText, searchLibrary, withinTime } from '../lib/agent.js';
import { LIBRARY_ANSWERS_ON, sourcesText } from '../lib/librarysearch.js';
import { useStore } from '../lib/store.js';
import { unsupportedNumber } from './libraryUnsupported.js';
import { NoSuitableResults, SearchOnlyBanner, SearchOnlyCard, SearchOnlyFooter } from './SearchOnly.jsx';

// "Child health library (v1)": answers only from the app's own library of
// open-access papers on childhood pneumonia and respiratory infection,
// malnutrition, growth and failure to thrive, and IMNCI.
// Every sentence carries a citation and a short quote that was checked
// against the paper; references come from the library, never from the model.

// The kind of source and its date on every citation card (honesty plan, 2026-12-13)
const KIND = {
  GUIDELINE: ['Guideline', 'دليل إرشادي'], POLICY: ['Official policy', 'سياسة رسمية'], SYSTEMATIC_REVIEW: ['Systematic review', 'مراجعة منهجية'],
  PRIMARY_STUDY: ['Original study', 'دراسة أصلية'], OTHER: ['Other paper', 'ورقة أخرى'],
};
function sourceLabel(r, L) {
  const [en, ar] = KIND[r.sourceClass] || KIND.OTHER;
  const date = r.dateSource === 'version' ? L(`version ${String(r.effectiveDate).slice(0, 7)}`, `إصدار ${String(r.effectiveDate).slice(0, 7)}`)
    : r.effectiveDate && r.dateSource !== 'ingest' ? String(r.effectiveDate).slice(0, r.dateSource === 'publication' ? 7 : 4) : L('date unknown', 'التاريخ غير معروف');
  return `${L(en, ar)}${r.register ? L(' (programme summary)', ' (ملخص البرنامج)') : ''} · ${date}`;
}

const CONSENT = {
  en: {
    title: 'Before you use the app’s free AI',
    points: [
      'Your question is sent to an outside AI service (Google Gemini, or Groq when Gemini is busy) to write the answer. Free AI services may use what they receive to improve their products.',
      'Only an authorised, de-identified library question is sent on this route; draft review belongs to the separate writing tools. Approval is required for each search/answer.',
      'Never type patient names, file numbers, phone numbers or dates of birth.',
      'Answers come from the papers in the library, with their quotes. They are for research and learning and do not replace clinical judgement.',
      'You can withdraw this consent at any time in Settings.',
    ],
    adult: 'I am 18 or older and I agree.',
    accept: 'Accept and continue',
  },
  ar: {
    title: 'قبل استخدام الذكاء الاصطناعي المجاني في التطبيق',
    points: [
      'يُرسل سؤالك إلى خدمة ذكاء اصطناعي خارجية (Google Gemini، أو Groq عند انشغال Gemini) لكتابة الإجابة. قد تستخدم الخدمات المجانية ما تستلمه لتحسين منتجاتها.',
      'يُرسل سؤالك للمكتبة فقط. لا تُرسل المسودات أو الرسائل أو الملفات عبر الذكاء المجاني.',
      'لا تكتب أبدًا أسماء المرضى أو أرقام الملفات أو الهواتف أو تواريخ الميلاد.',
      'الإجابات من أوراق المكتبة مع اقتباساتها، وهي للبحث والتعلم ولا تغني عن الحكم السريري.',
      'يمكنك سحب هذه الموافقة في أي وقت من الإعدادات.',
    ],
    adult: 'عمري 18 سنة أو أكثر وأوافق.',
    accept: 'أوافق وأتابع',
  },
};

const aiName = (id, L) => ({
  shared: L('the app’s free AI', 'ذكاء التطبيق المجاني'),
  gemini: L('Gemini with your key', 'Gemini بمفتاحك'),
  groq: L('Groq with your key', 'Groq بمفتاحك'),
  paid: L('the app’s paid AI', 'ذكاء التطبيق المدفوع'),
  claude: 'Claude',
}[id] || id);

export default function LibraryAsk({ question, asked = null, arabic, onLiveSearch }) {
  const L = (en, ar) => (arabic ? ar : en);
  const [answer, setAnswer] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [consentOpen, setConsentOpen] = useState(false);
  const [adult, setAdult] = useState(false);
  const [flagged, setFlagged] = useState({});
  const [quoteOpen, setQuoteOpen] = useState(null);
  const [account] = useStore('account', null);
  // The AI chosen in Settings writes the answer; the page does not ask (owner, 2026-12-16).
  const [settings] = useStore('settings', {});
  const order = usableOrder(settings.aiProvider, aiState(settings, account));
  const aiId = order[0] || 'shared';
  const [switched, setSwitched] = useState([]);
  const [stage, setStage] = useState('');
  const [startedAt, setStartedAt] = useState(0);
  const [, tick] = useState(0);
  const abortRun = useRef(null);
  useEffect(() => () => abortRun.current?.abort(), []);
  const runId = useRef(0);
  // While a question is out, the seconds move, so the screen never looks stuck.
  useEffect(() => {
    if (!busy) return undefined;
    const t = setInterval(() => tick((x) => x + 1), 1000);
    return () => clearInterval(t);
  }, [busy]);

  // Every question gets an answer, a refusal or an error: never a silent empty box
  // (owner's test, 2026-12-16). A question that takes too long is stopped and said so.
  const run = async (q = question) => {
    const text = String(q || '').trim();
    if (!text) return;
    const id = runId.current + 1;
    runId.current = id;
    abortRun.current?.abort();
    const controller = new AbortController();
    abortRun.current = controller;
    const mine = () => runId.current === id;
    setBusy(true); setError(''); setAnswer(null); setFlagged({}); setStage('search'); setStartedAt(Date.now()); setSwitched([]);
    try {
      // Each AI chosen in Settings, in its order; a failed one hands on to the next, and the screen says so.
      const res = LIBRARY_ANSWERS_ON
        ? await askLibraryInOrder(text, {
          order,
          onStage: (st) => mine() && setStage(st),
          onSwitch: (sw) => mine() && setSwitched((x) => [...x, sw]),
          signal: controller.signal,
          each: (p) => withinTime(p),
        })
        : await withinTime(searchLibrary(text, { signal: controller.signal }));
      if (mine()) setAnswer({ ...res, question: text });
    } catch (e) {
      controller.abort();
      if (!mine()) return;
      if (e.reason === 'consent-needed') setConsentOpen(true);
      // When every AI failed, one message names each and why; other reasons have fixed words.
      setError(e.reason === 'all-failed' ? allFailedText(e.tried || [], arabic)
        : e.reason === 'own-key-failed' ? `${reasonText(e.reason, arabic)} ${e.detail || ''}`.trim() : reasonText(e.reason, arabic));
    }
    if (mine()) { setBusy(false); setStage(''); }
  };

  const stop = () => {
    abortRun.current?.abort();
    runId.current += 1;
    setBusy(false); setStage('');
    setError(L('Stopped. Nothing was lost; you can ask again.', 'توقف. لم يضع شيء، ويمكنك السؤال مرة أخرى.'));
  };

  // The Ask button and Enter at the top of the page ask the library too.
  useEffect(() => { if (asked?.n) run(asked.q); }, [asked?.n]); // eslint-disable-line react-hooks/exhaustive-deps

  const accept = async () => {
    try { await giveConsent(arabic ? 'ar' : 'en'); setConsentOpen(false); run(); } catch (e) { setError(reasonText(e.reason, arabic)); }
  };

  const flag = async (key, payload) => {
    setFlagged((f) => ({ ...f, [key]: true }));
    try { await flagCitation(payload); } catch { /* counted next time */ }
  };

  const plain = answer?.sentences?.map((s) => (s.anchor?.passageId ? `${s.text} [${s.anchor.passageId}]` : s.text)).join(' ') || '';
  const C = CONSENT[arabic ? 'ar' : 'en'];

  return (
    <>
      <section className="card space-y-2.5">
        <p className="eyebrow flex items-center gap-1.5"><BookOpen size={14} aria-hidden="true" /> {L(LIBRARY_LABEL.en, LIBRARY_LABEL.ar)}
          <Info title={L(LIBRARY_LABEL.en, LIBRARY_LABEL.ar)}>
            {!LIBRARY_ANSWERS_ON ? L('Open-access papers on child health: pneumonia and respiratory infection, malnutrition, growth and failure to thrive, and IMNCI. A search shows up to 8 passages from these papers, each with its paper, the kind of source and its date. It does not write an answer.', 'أوراق مفتوحة الوصول عن صحة الطفل: الالتهاب الرئوي والتهابات الجهاز التنفسي، وسوء التغذية والنمو وتأخر النمو، والمعالجة المتكاملة لأمراض الطفولة. يعرض البحث حتى 8 مقاطع من هذه الأوراق، لكل مقطع ورقته ونوع المصدر وتاريخه. لا يكتب إجابة.') : L('Open-access papers on child health: pneumonia and respiratory infection, malnutrition, growth and failure to thrive, and IMNCI. Answers use only these papers: every sentence has a citation and a quote checked against the paper. If the library has nothing on your question, it says so and offers a live search.',
              'أوراق مفتوحة الوصول عن صحة الطفل: الالتهاب الرئوي والتهابات الجهاز التنفسي، وسوء التغذية والنمو وتأخر النمو، والمعالجة المتكاملة لأمراض الطفولة وحديثي الولادة. تعتمد الإجابات على هذه الأوراق فقط: لكل جملة مرجع واقتباس متحقَّق منه. إن لم تجد المكتبة شيئًا عن سؤالك تقول ذلك وتعرض البحث المباشر.')}
          </Info>
        </p>
        {LIBRARY_ANSWERS_ON ? (
          <p className="muted text-[13px] leading-5">
            {/* After a fallback, name the AI that actually wrote the answer, not the first in Settings (review 1.0.55). */}
            {answer?.writtenBy && answer.writtenBy !== aiId
              ? L(`Written by ${aiName(answer.writtenBy, L)}, next in Settings after ${aiName(aiId, L)} did not answer.`, `كتب الإجابة ${aiName(answer.writtenBy, L)}، التالي في الإعدادات بعد أن لم يُجب ${aiName(aiId, L)}.`)
              : L(`Written by ${aiName(answer?.writtenBy || aiId, L)}, the AI chosen in Settings.`, `يكتب الإجابة ${aiName(answer?.writtenBy || aiId, L)}، الذكاء المختار في الإعدادات.`)}{' '}
            <Link to="/settings" className="font-semibold text-brand-800 underline">{L('Change', 'غيّر')}</Link>
          </p>
        ) : (
          <p className="muted text-[13px]">{L('Shows the papers and passages in the library that match your question, with the kind of source and its date. It does not write an answer. Your question is sent to Google to find matching passages, so never type patient details.', 'يعرض الأوراق والمقاطع في المكتبة التي تطابق سؤالك، مع نوع المصدر وتاريخه. لا يكتب إجابة. يُرسل سؤالك إلى Google لإيجاد المقاطع المطابقة، فلا تكتب بيانات مرضى أبدًا.')}</p>
        )}
        {switched.length > 0 && (
          <div className="space-y-1 rounded-xl bg-amber-50 p-2.5 text-[13px] leading-5 text-amber-900" role="status">
            {switched.map((sw, i) => { const why = (ar) => (sw.reason === 'own-key-failed' || !sw.reason ? String(sw.detail || '') : reasonText(sw.reason, ar)).replace(/\.$/, ''); return (
              <p key={i}>{L(`${aiLabel(sw.from, false)} did not answer${why(false) ? ` (${why(false)})` : ''}, so I moved on to ${aiLabel(sw.to, false)}, next in Settings.`,
                `${aiLabel(sw.from, true)} لم يُجب${why(true) ? ` (${why(true)})` : ''}، فانتقلت إلى ${aiLabel(sw.to, true)}، التالي في الإعدادات.`)}</p>
            ); })}
          </div>
        )}
        {busy ? (
          <div className="flex items-center gap-2 rounded-2xl bg-brand-50 p-3 text-[14px] text-brand-900" role="status" aria-live="polite">
            <Loader2 size={18} className="shrink-0 animate-spin" aria-hidden="true" />
            <span className="min-w-0 flex-1">
              {stage === 'write'
                ? L(`Writing the answer with ${aiLabel(switched.length ? switched[switched.length - 1].to : aiId, false)}…`, `أكتب الإجابة بـ${aiLabel(switched.length ? switched[switched.length - 1].to : aiId, true)}…`)
                : L('Finding passages in the library…', 'أبحث عن المقاطع في المكتبة…')}
              {' '}<span className="tabular text-brand-700">{Math.round((Date.now() - startedAt) / 1000)} {L('s', 'ث')}</span>
            </span>
            <button type="button" className="btn-soft min-h-[40px] shrink-0 px-3 text-[14px]" onClick={stop}><Square size={14} aria-hidden="true" /> {L('Stop', 'أوقف')}</button>
          </div>
        ) : (
          <>
            <button type="button" className="btn-primary w-full" disabled={!String(question || '').trim()} onClick={() => run()}>
              <Search size={18} aria-hidden="true" /> {LIBRARY_ANSWERS_ON ? L('Ask the library', 'اسأل المكتبة') : L('Search the library', 'ابحث في المكتبة')}
            </button>
            {!String(question || '').trim() && <p className="muted text-[13px]">{L('Type your question in the box above, then tap Ask the library.', 'اكتب سؤالك في المربع أعلاه، ثم اضغط اسأل المكتبة.')}</p>}
          </>
        )}
      </section>

      <ErrorNote error={error} />

      {!LIBRARY_ANSWERS_ON && answer?.noEvidence && (
        <>
          <SearchOnlyBanner arabic={arabic} />
          <NoSuitableResults arabic={arabic} reason={answer.noSuitable}>
            {answer.noSuitable !== 'outOfScope' && <button type="button" className="btn-soft" onClick={onLiveSearch}><Search size={16} /> {L('Search live databases', 'ابحث في القواعد المباشرة')}</button>}
          </NoSuitableResults>
          <SearchOnlyFooter arabic={arabic} />
        </>
      )}

      {LIBRARY_ANSWERS_ON && answer?.noEvidence && (
        <section className="card space-y-2">
          {answer.refusal ? (
            <p className="text-[15px] font-semibold" dir="auto">{answer.refusal.text}</p>
          ) : (
            <p className="text-[15px] font-semibold">{LIBRARY_ANSWERS_ON ? (libraryMissNote(answer.question, answer.hidden, arabic) ? L('The library has no answer to this exact question.', 'لا توجد في المكتبة إجابة عن هذا السؤال بعينه.') : L('The library has no evidence on this question.', 'لا توجد في المكتبة أدلة عن هذا السؤال.')) : L('No suitable results in the library for this question.', 'لا توجد نتائج مناسبة في المكتبة لهذا السؤال.')}</p>
          )}
          {unsupportedNumber(answer) > 0 && <UnsupportedCount answer={answer} L={L} />}
          {LIBRARY_ANSWERS_ON && !answer.refusal && libraryMissNote(answer.question, answer.hidden, arabic) && (
            <p className="text-[14px]" dir="auto">{libraryMissNote(answer.question, answer.hidden, arabic)}</p>
          )}
          {answer.hidden && (answer.hidden.condition + answer.hidden.age + answer.hidden.floor) > 0 && (
            <p className="muted text-[13px]">{L(
              `The library found ${answer.hidden.condition + answer.hidden.age + answer.hidden.floor} passages but hid them: ${answer.hidden.condition} about another condition, ${answer.hidden.age} about another age group, ${answer.hidden.floor} not close enough to the question.`,
              `وجدت المكتبة ${answer.hidden.condition + answer.hidden.age + answer.hidden.floor} مقطعًا لكنها أخفتها: ${answer.hidden.condition} عن حالة أخرى، و${answer.hidden.age} عن فئة عمرية أخرى، و${answer.hidden.floor} غير قريبة كفاية من السؤال.`)}</p>
          )}
          {answer.refusal?.learn && <Link className="btn-soft" to="/learn"><BookOpen size={16} /> {L('Open Learn', 'افتح قسم التعلم')}</Link>}
          <p className="muted text-[14px]">{L('The library covers pneumonia and respiratory infection, malnutrition and growth, and IMNCI in children. You can search the live databases instead.', 'تغطي المكتبة الالتهاب الرئوي والتهابات الجهاز التنفسي، وسوء التغذية والنمو، والمعالجة المتكاملة لأمراض الطفولة. يمكنك البحث في قواعد البيانات المباشرة بدلًا من ذلك.')}</p>
          <button type="button" className="btn-soft" onClick={onLiveSearch}><Search size={16} /> {L('Search live databases', 'ابحث في القواعد المباشرة')}</button>
        </section>
      )}

      {!LIBRARY_ANSWERS_ON && answer && !answer.noEvidence && (
        <section className="space-y-3">
          <SearchOnlyBanner arabic={arabic} />
          <ol className="space-y-2.5">
            {answer.sources.map((r, i) => (
              <SearchOnlyCard key={r.paperId} arabic={arabic} index={i + 1} title={r.title} year={r.year} journal={r.journal} kind={sourceLabel(r, L)}
                passages={r.passages} doi={r.doi} url={r.url}
                footer={(
                  <div className="flex flex-wrap gap-3">
                    {r.passages.map((p, j) => (
                      <button key={p.id} type="button" className="text-[12px] text-slate-500 underline" disabled={flagged[p.id]} onClick={() => flag(p.id, { kind: 'wrong-passage', passageId: p.id, paperId: r.paperId })}>
                        {flagged[p.id] ? L('Thanks, we will check it', 'شكرًا، سنراجعه') : r.passages.length > 1 ? L(`Passage ${j + 1} off the point?`, `المقطع ${j + 1} خارج الموضوع؟`) : L('Off the point?', 'خارج الموضوع؟')}
                      </button>
                    ))}
                  </div>
                )} />
            ))}
          </ol>
          <div className="flex flex-wrap gap-2">
            <CopyButton text={sourcesText(answer)} label={L('Copy papers and passages', 'انسخ الأوراق والمقاطع')} />
          </div>
          <p className="text-[12px] text-slate-500">{L('Library version', 'إصدار المكتبة')} {answer.library}</p>
          <SearchOnlyFooter arabic={arabic} />
        </section>
      )}

      {LIBRARY_ANSWERS_ON && answer && !answer.noEvidence && (
        <section className="card space-y-3">
          <p className="eyebrow">{L('Answer from the library', 'الإجابة من المكتبة')}</p>
          <UnsupportedCount answer={answer} L={L} />
          <p className="muted flex items-center gap-1.5 text-[13px]"><Quote size={13} aria-hidden="true" /> {L('Every sentence below is linked to one passage. Tap its passage tag to read the passage and open the paper’s page.', 'كل جملة أدناه مرتبطة بمقطع واحد. اضغط على وسم المقطع لتقرأه وتفتح صفحة الورقة.')}</p>
          <div className="space-y-2 text-[15px] leading-relaxed" dir="auto">
            {answer.sentences.map((s, i) => (
              <p key={i}>
                {s.text}{' '}
                {s.refs.map((n) => (
                  <button key={n} type="button" className="mx-0.5 inline-flex min-h-[28px] min-w-[32px] items-center justify-center rounded-full border border-brand-300 bg-brand-100 px-2 align-middle text-[13px] font-bold text-brand-800 underline decoration-dotted underline-offset-2 hover:bg-brand-200 active:bg-brand-200" onClick={() => setQuoteOpen({ s, n, i })} aria-label={L(`Show the quote from reference ${n}`, `اعرض الاقتباس من المرجع ${n}`)}>[{n}]</button>
                ))}
                {s.anchor?.passageId && (
                  <button type="button" className="mx-0.5 inline-flex min-h-[28px] items-center rounded-md border border-line bg-surface-wash px-1.5 align-middle font-mono text-[11px] text-slate-600 hover:bg-slate-100" dir="ltr" onClick={() => setQuoteOpen({ s, n: s.refs[0], i })} aria-label={L(`Open passage ${s.anchor.passageId}`, `افتح المقطع ${s.anchor.passageId}`)}>{s.anchor.passageId}</button>
                )}
              </p>
            ))}
          </div>
          <UnsupportedList answer={answer} L={L} />
          <div className="flex flex-wrap gap-2">
            <CopyButton text={`${plain}\n\n${answer.references.map((r) => `${r.n}. ${r.title}. ${r.journal || ''} ${r.year || ''}. ${r.doi ? `https://doi.org/${r.doi}` : r.url || ''}`).join('\n')}`} label={L('Copy answer', 'انسخ الإجابة')} />
            <button type="button" className="btn-soft" disabled={flagged.good} onClick={() => flag('good', { kind: 'good' })} aria-label={L('Helpful', 'مفيدة')}><ThumbsUp size={16} /></button>
            <button type="button" className="btn-soft" disabled={flagged.bad} onClick={() => flag('bad', { kind: 'bad' })} aria-label={L('Not helpful', 'غير مفيدة')}><ThumbsDown size={16} /></button>
          </div>
          <p className="flex items-center gap-1.5 text-[12px] text-slate-500"><ShieldCheck size={13} aria-hidden="true" /> {L('Each quote was checked word by word against its paper before it was shown.', 'تم التحقق من كل اقتباس كلمةً بكلمة مقابل ورقته قبل عرضه.')}</p>
          <ol className="space-y-2 border-t border-line pt-2" data-numerals="latin">
            {answer.references.map((r) => (
              <li key={r.n} className="text-[13px] leading-snug">
                <span className="font-semibold">{r.n}.</span> {r.title}. <span className="muted">{[r.journal, r.year].filter(Boolean).join(', ')}</span>{' '}
                {r.sourceClass && <span className="mx-1 rounded bg-slate-100 px-1.5 text-[11px] font-semibold text-slate-700">{sourceLabel(r, L)}</span>}
                {(r.doi || r.url) && <a className="text-brand-700 underline" target="_blank" rel="noreferrer" href={r.doi ? `https://doi.org/${r.doi}` : r.url}>{r.doi ? `doi:${r.doi}` : L('Open', 'افتح')}</a>}
              </li>
            ))}
          </ol>
          {answer.newest && (
            <p className="text-[12px] text-slate-500">
              {L('Library version', 'إصدار المكتبة')} {answer.library} · {L('newest guideline', 'أحدث دليل')}: {answer.newest.GUIDELINE ? String(answer.newest.GUIDELINE).slice(0, 7) : L('none', 'لا يوجد')} · {L('newest study', 'أحدث دراسة')}: {answer.newest.PRIMARY_STUDY ? String(answer.newest.PRIMARY_STUDY).slice(0, 7) : L('none', 'لا يوجد')}
            </p>
          )}
          <p className="rounded-2xl bg-amber-50 p-3 text-[13px] font-semibold text-amber-900">{L('For research and learning. It does not replace clinical judgement or your national guidelines.', 'للبحث والتعلم. لا يغني عن الحكم السريري أو الأدلة الوطنية.')}</p>
        </section>
      )}

      <Sheet open={Boolean(quoteOpen)} onClose={() => setQuoteOpen(null)} title={L('What the paper says', 'ماذا تقول الورقة')}>
        {quoteOpen && (() => {
          const { s, n, i } = quoteOpen;
          const ref = answer.references.find((r) => r.n === n) || {};
          const q = s.quote;
          return (
            <div className="space-y-3">
              {q?.text && (
                <blockquote className="rounded-2xl bg-surface-wash p-3 text-[15px]" dir="ltr"><Quote size={14} className="mb-1 inline" aria-hidden="true" /> {q.text}</blockquote>
              )}
              {s.anchor?.text && (
                <details className="rounded-2xl border border-line p-3" open={!q?.text}>
                  <summary className="cursor-pointer text-[13px] font-semibold"><span dir="ltr" className="font-mono">{s.anchor.passageId}</span>{s.anchor.section ? ` · ${s.anchor.section}` : ''} · {L('the whole passage', 'المقطع كاملًا')}</summary>
                  <p className="mt-2 whitespace-pre-line text-[14px] leading-relaxed" dir="ltr">{s.anchor.text}</p>
                </details>
              )}
              {q?.translation
                ? <div><p className="eyebrow">{L('Arabic translation (by AI)', 'ترجمة عربية (بالذكاء الاصطناعي)')}</p><p dir="rtl" className="text-[15px]">{q.translation}</p></div>
                : q?.text && <p className="muted text-[13px]">{L('Shown in English only: this paper’s licence does not allow translations.', 'يُعرض بالإنجليزية فقط: رخصة هذه الورقة لا تسمح بالترجمة.')}</p>}
              <p className="text-[14px]"><span className="font-semibold">{n}.</span> {ref.title} <span className="muted">{[ref.journal, ref.year].filter(Boolean).join(', ')}</span></p>
              {(s.anchor?.page || ref.doi || ref.url) && <a className="btn-soft" target="_blank" rel="noreferrer" href={s.anchor?.page || (ref.doi ? `https://doi.org/${ref.doi}` : ref.url)}>{s.anchor?.section ? L(`Open the paper’s page (${s.anchor.section})`, `افتح صفحة الورقة (${s.anchor.section})`) : L('Open the paper’s page', 'افتح صفحة الورقة')}</a>}
              <button type="button" className="btn-soft" disabled={flagged[`c${i}-${n}`]} onClick={() => flag(`c${i}-${n}`, { kind: 'wrong-citation', passageId: q?.passageId || '', paperId: ref.paperId || '', sentence: s.text })}>
                <Flag size={16} /> {flagged[`c${i}-${n}`] ? L('Thanks, we will check it', 'شكرًا، سنراجعه') : L('Wrong citation?', 'مرجع خاطئ؟')}
              </button>
            </div>
          );
        })()}
      </Sheet>

      <Sheet open={consentOpen} onClose={() => setConsentOpen(false)} title={C.title}>
        <div className="space-y-3" dir={arabic ? 'rtl' : 'ltr'}>
          <ul className="list-disc space-y-1.5 ps-5 text-[14px]">{C.points.map((p) => <li key={p}>{p}</li>)}</ul>
          <label className="flex items-center gap-2 text-[14px] font-semibold"><input type="checkbox" checked={adult} onChange={(e) => setAdult(e.target.checked)} /> {C.adult}</label>
          <button type="button" className="btn-primary w-full" disabled={!adult} onClick={accept}>{C.accept}</button>
        </div>
      </Sheet>
    </>
  );
}

function UnsupportedCount({ answer, L }) {
  const n = unsupportedNumber(answer);
  if (!n) return <p className="rounded-2xl bg-brand-50 p-2.5 text-[13px] font-semibold text-brand-900">{L('Every sentence in this answer is linked to a passage.', 'كل جملة في هذه الإجابة مرتبطة بمقطع.')}</p>;
  return (
    <p className="rounded-2xl bg-amber-50 p-2.5 text-[13px] font-semibold text-amber-900" role="status">
      {L(`${n} sentence${n === 1 ? ' is' : 's are'} not supported by a passage, so ${n === 1 ? 'it is' : 'they are'} not shown as evidence.`, `${n} من الجمل لا يسندها أي مقطع، لذلك لا تُعرض كدليل.`)}
    </p>
  );
}

function UnsupportedList({ answer, L }) {
  const list = answer?.unsupported || [];
  if (!list.length) return null;
  return (
    <details className="rounded-2xl border border-dashed border-amber-300 p-3">
      <summary className="cursor-pointer text-[13px] font-semibold text-amber-900">{L(`See the ${list.length} unsupported sentence${list.length === 1 ? '' : 's'} (not evidence)`, `اعرض الجمل غير المسندة (${list.length}) — ليست دليلًا`)}</summary>
      <ul className="mt-2 space-y-2">
        {list.map((u, k) => (
          <li key={k} className="text-[13px]">
            <span className="me-1 rounded bg-amber-100 px-1.5 text-[11px] font-bold text-amber-900">{L('Unsupported', 'غير مسندة')}</span>
            <span className="text-slate-500 line-through decoration-amber-400" dir="auto">{u.text}</span>
            <span className="block text-[12px] text-slate-500">{L(`Not shown as evidence: ${u.why}.`, 'لم تُعرض كدليل.')}</span>
          </li>
        ))}
      </ul>
    </details>
  );
}
