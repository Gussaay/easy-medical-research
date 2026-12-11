import { useState } from 'react';
import { BookOpenCheck, Check, FolderPlus, KeyRound, Languages, SunMoon } from 'lucide-react';
import { Link } from 'react-router-dom';
import { Page } from '../components/ui.jsx';
import { useStore } from '../lib/store.js';
import { STYLES } from '../lib/citations.js';
import { ask, hasKey } from '../lib/ai.js';

const EXAMPLE = [
  { id: 'demo-1', title: 'Oral zinc for treating diarrhoea in children (example)', authors: [{ family: 'Lazzerini', given: 'M' }, { family: 'Wanzira', given: 'H' }], year: 2016, journal: 'Cochrane Database of Systematic Reviews', abstract: 'Example entry: zinc supplementation may shorten diarrhoea duration in children over six months. Replace with your own saved papers.', doi: '', tags: ['example'], note: 'Demo project — delete anytime.' },
  { id: 'demo-2', title: 'Zinc supplementation in acute diarrhoea: a trial (example)', authors: [{ family: 'Example', given: 'A' }], year: 2021, journal: 'Example Journal of Paediatrics', abstract: 'Example entry showing how a saved paper looks in your library.', doi: '', tags: ['example'], note: '' },
];

// Everything that is set once and then left alone lives here, not on Home:
// language, theme, the AI key, citation style, plans and the example data.
export default function Settings() {
  const [settings, setSettings] = useStore('settings', {});
  const [library, setLibrary] = useStore('library', []);
  const [key, setKey] = useState(settings.geminiKey || '');
  const [test, setTest] = useState('');
  const [busy, setBusy] = useState(false);
  const arabic = settings.lang === 'ar';
  const L = (en, ar) => (arabic ? ar : en);
  const theme = settings.theme || 'system';
  const set = (change) => setSettings({ ...settings, ...change });

  const saveAndTest = async () => {
    setSettings({ ...settings, geminiKey: key.trim() });
    setBusy(true); setTest('');
    try {
      const reply = await ask('Reply with exactly: Ready.');
      setTest(reply.includes('Ready') ? L('The key works. AI tools are on.', 'المفتاح يعمل. أدوات الذكاء الاصطناعي مفعّلة.') : L(`The key works (it replied: ${reply.slice(0, 40)}).`, 'المفتاح يعمل.'));
    } catch (e) {
      setTest(e.message);
    }
    setBusy(false);
  };

  const hasExample = library.some((p) => String(p.id).startsWith('demo-'));
  const toggleExample = () => {
    if (hasExample) setLibrary(library.filter((p) => !String(p.id).startsWith('demo-')));
    else setLibrary([...EXAMPLE.map((p) => ({ ...p, savedAt: Date.now() })), ...library]);
  };

  const Choice = ({ on, onClick, children }) => (
    <button type="button" className={`chip ${on ? 'chip-on' : ''}`} aria-pressed={on} onClick={onClick}>
      {on && <Check size={15} aria-hidden="true" />} {children}
    </button>
  );

  return (
    <Page title={L('Settings', 'الإعدادات')}>
      <section className="card space-y-3">
        <h2 className="flex items-center gap-2 text-[17px] font-semibold">
          <Languages size={20} className="text-brand-700" aria-hidden="true" /> {L('Language', 'اللغة')}
        </h2>
        <div className="flex flex-wrap gap-2">
          <Choice on={!arabic} onClick={() => set({ lang: 'en' })}>English</Choice>
          <Choice on={arabic} onClick={() => set({ lang: 'ar' })}>العربية</Choice>
        </div>
      </section>

      <section className="card space-y-3">
        <h2 className="flex items-center gap-2 text-[17px] font-semibold">
          <SunMoon size={20} className="text-brand-700" aria-hidden="true" /> {L('Theme', 'المظهر')}
        </h2>
        <div className="flex flex-wrap gap-2">
          <Choice on={theme === 'system'} onClick={() => set({ theme: 'system' })}>{L('Follow phone', 'حسب الجهاز')}</Choice>
          <Choice on={theme === 'light'} onClick={() => set({ theme: 'light' })}>{L('Light', 'فاتح')}</Choice>
          <Choice on={theme === 'dark'} onClick={() => set({ theme: 'dark' })}>{L('Dark', 'داكن')}</Choice>
        </div>
      </section>

      <section className="card space-y-3">
        <h2 className="flex items-center gap-2 text-[17px] font-semibold">
          <KeyRound size={20} className="text-brand-700" aria-hidden="true" /> {L('AI tools (Gemini key)', 'أدوات الذكاء الاصطناعي (مفتاح Gemini)')}
        </h2>
        <p className="muted text-sm leading-relaxed">
          {hasKey()
            ? L('Your key is saved on this device only. AI tools are on.', 'مفتاحك محفوظ على هذا الجهاز فقط. أدوات الذكاء الاصطناعي مفعّلة.')
            : L('Add your own free key to switch on the AI tools. Get one at aistudio.google.com, then Get API key. It stays on this device. Search and citations work without it.',
              'أضف مفتاحك المجاني لتشغيل أدوات الذكاء الاصطناعي. احصل عليه من aistudio.google.com ثم Get API key. يبقى على هذا الجهاز. البحث والاستشهاد يعملان بدونه.')}
        </p>
        <input
          className="input"
          type="password"
          autoComplete="off"
          dir="ltr"
          value={key}
          onChange={(e) => setKey(e.target.value)}
          placeholder="AIza…"
          aria-label={L('Gemini key', 'مفتاح Gemini')}
        />
        <button className="btn-primary w-full" disabled={!key.trim() || busy} onClick={saveAndTest}>
          <Check size={18} aria-hidden="true" /> {busy ? L('Testing…', 'جارٍ الاختبار…') : L('Save and test key', 'احفظ المفتاح واختبره')}
        </button>
        {test && <p className="rounded-2xl bg-brand-50 p-3.5 text-sm font-semibold text-brand-900">{test}</p>}
      </section>

      <section className="card space-y-3">
        <h2 className="text-[17px] font-semibold">{L('Default citation style', 'نمط الاستشهاد الافتراضي')}</h2>
        <div className="flex flex-wrap gap-2">
          {STYLES.map((s) => (
            <Choice key={s.id} on={(settings.style || 'apa') === s.id} onClick={() => set({ style: s.id })}>{s.name}</Choice>
          ))}
        </div>
      </section>

      <section className="card space-y-2">
        <h2 className="text-[17px] font-semibold">{L('Plans and licences', 'الخطط والتراخيص')}</h2>
        <p className="muted text-sm">{L('See the plans, join with a seat code from your institution, or set up seats for your faculty.', 'اطّلع على الخطط، أو انضم برمز مقعد من مؤسستك، أو جهّز مقاعد لكليتك.')}</p>
        <Link to="/plans" className="btn-soft w-full justify-center">{L('Open plans and licences', 'افتح الخطط والتراخيص')}</Link>
      </section>

      <section className="card space-y-2">
        <h2 className="text-[17px] font-semibold">{L('Example papers', 'أوراق تجريبية')}</h2>
        <p className="muted text-sm">{L('Two example papers in your library, to try the tools before you have your own.', 'ورقتان تجريبيتان في مكتبتك، لتجرّب الأدوات قبل أن تضيف أوراقك.')}</p>
        <button type="button" className="btn-soft w-full justify-center" onClick={toggleExample}>
          <FolderPlus size={18} aria-hidden="true" /> {hasExample ? L('Remove the example papers', 'احذف الأوراق التجريبية') : L('Add the example papers', 'أضف الأوراق التجريبية')}
        </button>
      </section>

      <section className="card space-y-2">
        <h2 className="flex items-center gap-2 text-[17px] font-semibold">
          <BookOpenCheck size={20} className="text-brand-700" aria-hidden="true" /> {L('About', 'حول التطبيق')}
        </h2>
        <p className="muted text-sm leading-relaxed">
          {L('It cites only real papers it fetched from PubMed, Semantic Scholar and Crossref, and only what their abstracts state. Your library and projects stay on this device.',
            'لا يستشهد إلا بأوراق حقيقية جلبها من PubMed وSemantic Scholar وCrossref، ولا يذكر إلا ما في ملخصاتها. مكتبتك ومشاريعك تبقى على هذا الجهاز.')}
        </p>
      </section>
    </Page>
  );
}
