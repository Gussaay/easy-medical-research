import { ErrorReport } from '../components/ui.jsx';
import { useDraft } from '../lib/toolwork.js';
import { useSaveResult } from '../components/SavedWork.jsx';
import { FromPaper } from '../components/FromPaper.jsx';
import { usePaper } from '../lib/paper.js';
import { useMemo, useState } from 'react';
import { Languages, Loader2, SpellCheck2 } from 'lucide-react';
import { Link } from 'react-router-dom';
import { Page, CopyButton } from '../components/ui.jsx';
import { tabFromUrl } from '../lib/modules.js';
import { useArabic } from '../lib/lang.js';
import { ask, hasKey } from '../lib/ai.js';
import { AiUseNote } from '../components/AiLocked.jsx';
import { PHRASE_SECTIONS, arabicAbstractPrompt, arabicShare, arabicToEnglishPrompt, findSlips, searchPhrases } from '../lib/arabicWriting.js';

// For researchers who think in Arabic and publish in English: a phrase bank and
// an English slip check that work offline, and AI help on the person's own key.
export default function ArabicWriting() {
  const arabic = useArabic();
  const L = (en, ar) => (arabic ? ar : en);
  const [tab, setTab] = useState(() => tabFromUrl(['phrases', 'check', 'translate', 'abstract'], 'phrases'));
  const tabs = [
    ['phrases', L('Phrase bank', 'بنك العبارات')],
    ['check', L('English check', 'تدقيق الإنجليزية')],
    ['translate', L('Arabic to English', 'من العربية إلى الإنجليزية')],
    ['abstract', L('Arabic abstract', 'الملخص العربي')],
  ];
  return (
    <Page pick="paper" title={L('Arabic writing assistant', 'مساعد الكتابة بالعربية')} subtitle={L('Think in Arabic, write in academic English', 'فكّر بالعربية واكتب بإنجليزية أكاديمية')}>
      <div className="flex flex-wrap gap-2" role="tablist">
        {tabs.map(([id, label]) => (
          <button key={id} role="tab" aria-selected={tab === id}
            className={`chip ${tab === id ? 'bg-brand-700 text-white' : 'bg-slate-100 text-slate-600'}`}
            onClick={() => setTab(id)}>{label}</button>
        ))}
      </div>
      {tab === 'phrases' && <Phrases L={L} />}
      {tab === 'check' && <SlipCheck L={L} />}
      {tab === 'translate' && <AiHelp L={L} mode="translate" />}
      {tab === 'abstract' && <AiHelp L={L} mode="abstract" />}
    </Page>
  );
}

function Phrases({ L }) {
  const [query, setQuery] = useState('');
  const [section, setSection] = useState('');
  const found = useMemo(() => searchPhrases(query, section), [query, section]);
  return (
    <section className="card space-y-3">
      <p className="muted text-sm leading-relaxed">
        {L('Look up the Arabic idea and get the phrase English medical papers use. Works offline.',
          'ابحث عن الفكرة بالعربية واحصل على العبارة التي تستخدمها الأوراق الطبية الإنجليزية. يعمل دون إنترنت.')}
      </p>
      <input className="input" dir="auto" value={query} onChange={(e) => setQuery(e.target.value)}
        placeholder={L('Type in Arabic or English, e.g. دراسة مقطعية', 'اكتب بالعربية أو الإنجليزية، مثل: دراسة مقطعية')} />
      <div className="flex flex-wrap gap-1.5">
        {[{ id: '', en: 'All', ar: 'الكل' }, ...PHRASE_SECTIONS].map((s) => (
          <button key={s.id || 'all'} className={`chip ${section === s.id ? 'bg-brand-700 text-white' : 'bg-slate-100 text-slate-600'}`}
            onClick={() => setSection(s.id)}>{L(s.en, s.ar)}</button>
        ))}
      </div>
      <ul className="space-y-2">
        {found.map((p) => (
          <li key={p.id} className="flex items-center justify-between gap-2 rounded-2xl border border-line p-3">
            <div className="min-w-0 space-y-0.5">
              <p className="text-[15px] font-semibold" dir="ltr" lang="en">{p.en}</p>
              <p className="muted text-sm" dir="rtl" lang="ar">{p.ar}</p>
            </div>
            <CopyButton text={p.en} label={L('Copy', 'نسخ')} className="btn-soft px-3" />
          </li>
        ))}
        {!found.length && <li className="muted text-sm">{L('No phrase matches yet. Try fewer words.', 'لا توجد عبارة مطابقة. جرّب كلمات أقل.')}</li>}
      </ul>
    </section>
  );
}

function SlipCheck({ L }) {
  const [text, setText] = useDraft('arabic:check');
  const paper = usePaper();
  const slips = useMemo(() => findSlips(text), [text]);
  return (
    <section className="card space-y-3">
      <p className="muted text-sm leading-relaxed">
        {L('Paste your English draft. This finds slips common in English written by Arabic speakers, such as “discuss about” or “evidences”. Works offline.',
          'الصق مسودتك الإنجليزية. تكشف الأداة أخطاء شائعة لدى المتحدثين بالعربية مثل “discuss about” أو “evidences”. تعمل دون إنترنت.')}
      </p>
      <FromPaper paper={paper} value={text} set={setText} pick="body" what="text" whatAr="النص" />
      <textarea className="input min-h-[160px]" dir="ltr" lang="en" value={text} onChange={(e) => setText(e.target.value)} />
      {text.trim() && (
        <p className="flex items-center gap-2 text-sm font-semibold">
          <SpellCheck2 size={16} className="text-brand-700" />
          {slips.length ? L(`${slips.length} to look at`, `${slips.length} للمراجعة`) : L('Nothing found. A clean check is not a full proofread.', 'لم يُعثر على شيء. خلو الفحص لا يعني تدقيقًا كاملًا.')}
        </p>
      )}
      <ul className="space-y-2">
        {slips.map((s) => (
          <li key={`${s.at}${s.found}`} className="rounded-2xl bg-amber-50 p-3 text-sm" dir="ltr" lang="en">
            <span className="font-semibold line-through decoration-red-500">{s.found}</span> → <b>{s.fix}</b>
            <span className="block text-[13px] text-amber-900">{s.why}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

function AiHelp({ L, mode }) {
  const [text, setText] = useDraft(`arabic:${mode}`);
  const [section, setSection] = useState('discussion');
  const [out, setOut] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const paper = usePaper();
  useSaveResult(out, { label: mode === 'translate' ? 'Arabic to English' : 'Arabic abstract' });
  const keyed = hasKey();
  const wrongLanguage = text.trim().length > 20 && (mode === 'translate' ? arabicShare(text) < 0.3 : arabicShare(text) > 0.5);

  const run = async () => {
    setBusy(true); setError(''); setOut('');
    try {
      const name = PHRASE_SECTIONS.find((s) => s.id === section)?.en.toLowerCase();
      setOut(await ask(mode === 'translate' ? arabicToEnglishPrompt(text, name) : arabicAbstractPrompt(text)));
    } catch (e) { setError(e.message); }
    setBusy(false);
  };

  return (
    <section className="card space-y-3">
      <p className="muted text-sm leading-relaxed">
        {mode === 'translate'
          ? L('Write your idea in Arabic and get clear academic English. Every number and finding stays as you wrote it; nothing is added.',
            'اكتب فكرتك بالعربية واحصل على إنجليزية أكاديمية واضحة. تبقى كل الأرقام والنتائج كما كتبتها ولا يُضاف شيء.')
          : L('Paste your English abstract and get an Arabic abstract, as many Arab journals ask for, with the same numbers and headings.',
            'الصق ملخصك الإنجليزي واحصل على ملخص عربي كما تطلب كثير من المجلات العربية، بالأرقام والعناوين نفسها.')}
      </p>
      {!keyed && (
        <p className="rounded-2xl bg-amber-50 p-3 text-sm text-amber-900">
          {L('This part uses AI on your own Gemini key. Add it in ', 'يستخدم هذا الجزء الذكاء الاصطناعي بمفتاح Gemini الخاص بك. أضفه في ')}
          <Link to="/settings" className="font-bold underline">{L('Settings', 'الإعدادات')}</Link>
          {L('. The phrase bank and English check work without it.', '. بنك العبارات وتدقيق الإنجليزية يعملان دونه.')}
        </p>
      )}
      {mode === 'translate' && (
        <select className="input" value={section} onChange={(e) => setSection(e.target.value)}>
          {PHRASE_SECTIONS.map((s) => <option key={s.id} value={s.id}>{L(s.en, s.ar)}</option>)}
        </select>
      )}
      {mode === 'abstract' && <FromPaper paper={paper} value={text} set={setText} pick="abstract" what="abstract" whatAr="الملخص" />}
      <textarea className="input min-h-[160px]" dir={mode === 'translate' ? 'rtl' : 'ltr'} lang={mode === 'translate' ? 'ar' : 'en'}
        value={text} onChange={(e) => setText(e.target.value)} />
      {wrongLanguage && (
        <p className="text-sm font-semibold text-amber-800">
          {mode === 'translate' ? L('This text looks mostly English.', 'يبدو هذا النص إنجليزيًا في معظمه.') : L('This text looks mostly Arabic.', 'يبدو هذا النص عربيًا في معظمه.')}
        </p>
      )}
      {keyed && <AiUseNote />}
      <button className="btn-primary w-full" disabled={!keyed || !text.trim() || busy} onClick={run}>
        {busy ? <Loader2 size={18} className="animate-spin" /> : <Languages size={18} />}
        {mode === 'translate' ? L('Write it in English', 'اكتبه بالإنجليزية') : L('Write the Arabic abstract', 'اكتب الملخص العربي')}
      </button>
      <ErrorReport error={error} />
      {error && <p className="rounded-2xl bg-red-50 p-3 text-sm font-semibold text-red-700">{error}</p>}
      {out && (
        <div className="space-y-2">
          <p className="whitespace-pre-wrap rounded-2xl bg-slate-50 p-3 text-[15px] leading-relaxed" dir={mode === 'translate' ? 'ltr' : 'rtl'}>{out}</p>
          <CopyButton text={out} label={L('Copy', 'نسخ')} />
          <p className="muted text-[13px]">{L('Read it against your Arabic before you use it: AI can still slip.', 'راجعه مقابل نصك العربي قبل استخدامه، فقد يخطئ الذكاء الاصطناعي.')}</p>
        </div>
      )}
    </section>
  );
}
