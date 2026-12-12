import { useEffect, useState } from 'react';
import { BookOpenCheck, Check, CloudUpload, Download, FolderPlus, KeyRound, Languages, LogOut, RefreshCw, ShieldCheck, SunMoon, Upload, UserRound } from 'lucide-react';
import { Link } from 'react-router-dom';
import { Info, Page } from '../components/ui.jsx';
import { getStore, setStore, useStore } from '../lib/store.js';
import { STYLES } from '../lib/citations.js';
import { ask, hasKey, pickGroqModel } from '../lib/ai.js';
import { permissionsFor, roleLabel } from '../lib/permissions.js';
import { KEY_FIELDS } from '../lib/syncmerge.js';
import { saveToDevice } from '../lib/saveFile.js';
import { APP_VERSION, IS_NATIVE } from '../lib/appVersion.js';
import { APK_DOWNLOAD_URL, checkForUpdates, downloadApk, restartNow } from '../lib/appUpdate.js';
import { useAppUpdate } from '../components/AppUpdate.jsx';

const EXAMPLE = [
  { id: 'demo-1', title: 'Oral zinc for treating diarrhoea in children (example)', authors: [{ family: 'Lazzerini', given: 'M' }, { family: 'Wanzira', given: 'H' }], year: 2016, journal: 'Cochrane Database of Systematic Reviews', abstract: 'Example entry: zinc supplementation may shorten diarrhoea duration in children over six months. Replace with your own saved papers.', doi: '', tags: ['example'], note: 'Demo project — delete anytime.' },
  { id: 'demo-2', title: 'Zinc supplementation in acute diarrhoea: a trial (example)', authors: [{ family: 'Example', given: 'A' }], year: 2021, journal: 'Example Journal of Paediatrics', abstract: 'Example entry showing how a saved paper looks in your library.', doi: '', tags: ['example'], note: '' },
];

// Everything that is set once and then left alone lives here, not on Home:
// language, theme, the AI key, citation style, plans and the example data.
export default function Settings() {
  const [settings, setSettings] = useStore('settings', {});
  const [library, setLibrary] = useStore('library', []);
  const arabic = settings.lang === 'ar';
  const L = (en, ar) => (arabic ? ar : en);
  const theme = settings.theme || 'system';
  const set = (change) => setSettings({ ...settings, ...change });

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
      <AccountCard L={L} />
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

      <AiKeys L={L} />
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

      <YourData L={L} />

      <AppVersionCard L={L} />

      <section className="card space-y-2">
        <h2 className="flex items-center gap-2 text-[17px] font-semibold">
          <BookOpenCheck size={20} className="text-brand-700" aria-hidden="true" /> {L('About', 'حول التطبيق')}
        </h2>
        <p className="muted text-sm leading-relaxed">
          {L('It cites only real papers it fetched from PubMed, Semantic Scholar, OpenAlex and Crossref, and only what their abstracts state. Your library and projects stay on this device, and in your account when you sign in.',
            'لا يستشهد إلا بأوراق حقيقية جلبها من PubMed وSemantic Scholar وOpenAlex وCrossref، ولا يذكر إلا ما في ملخصاتها. مكتبتك ومشاريعك تبقى على هذا الجهاز، وفي حسابك عند تسجيل الدخول.')}
        </p>
      </section>
    </Page>
  );
}

const ago = (t, L) => {
  if (!t) return '';
  const m = Math.round((Date.now() - t) / 60000);
  if (m < 1) return L('just now', 'الآن');
  if (m < 60) return L(`${m} min ago`, `قبل ${m} دقيقة`);
  return new Date(t).toLocaleString();
};

// Who is signed in, their role, and whether the account copy is up to date.
function AccountCard({ L }) {
  const [account] = useStore('account', null);
  const [cloud] = useStore('cloud', {});
  const [permTable] = useStore('permTable', null);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const arabic = L('en', 'ar') === 'ar';
  useEffect(() => { if (account) import('../lib/cloud.js').then((m) => m.startCloud()); }, [account?.uid]);
  const perms = permissionsFor(account, permTable);
  // No owner yet: the first person signed in can make themselves the super user.
  const [noOwner, setNoOwner] = useState(false);
  useEffect(() => {
    if (!account?.uid || account.role === 'super_user') { setNoOwner(false); return; }
    import('../lib/cloud.js').then((m) => m.ownerExists()).then((x) => setNoOwner(x === false));
  }, [account?.uid, account?.role]);

  const run = async (what, fn) => {
    setBusy(what); setError('');
    try { await fn(); } catch (e) { setError(e.message); }
    setBusy('');
  };

  if (!account) {
    return (
      <section className="card space-y-3">
        <h2 className="flex items-center gap-2 text-[17px] font-semibold">
          <UserRound size={20} className="text-brand-700" aria-hidden="true" /> {L('Your account', 'حسابك')}
        </h2>
        <p className="muted text-sm leading-relaxed">
          {L('Sign in to keep your AI keys, projects and library on every phone and computer you use.', 'سجّل الدخول لتبقى مفاتيح الذكاء الاصطناعي ومشاريعك ومكتبتك معك على كل هاتف وحاسوب تستخدمه.')}
        </p>
        <Link to="/signin" className="btn-primary w-full justify-center">{L('Sign in or create an account', 'سجّل الدخول أو أنشئ حسابًا')}</Link>
      </section>
    );
  }

  return (
    <section className="card space-y-3">
      <h2 className="flex items-center gap-2 text-[17px] font-semibold">
        <UserRound size={20} className="text-brand-700" aria-hidden="true" />
        <span className="min-w-0 flex-1 truncate">{account.name || account.email}</span>
        <span className="chip shrink-0 !min-h-[30px] !px-2.5 text-[12px]">{roleLabel(account.role, arabic)}</span>
      </h2>
      <p className="muted truncate text-sm" dir="ltr">{account.email}</p>
      {account.status === 'blocked' && (
        <p className="rounded-2xl bg-red-50 p-3 text-sm font-semibold text-red-700">{L('This account is paused. Your work stays on this device.', 'هذا الحساب موقوف. عملك باقٍ على هذا الجهاز.')}</p>
      )}
      <p className="flex items-center gap-2 text-sm">
        <CloudUpload size={17} className="shrink-0 text-brand-700" aria-hidden="true" />
        {cloud.state === 'loading' ? L('Connecting…', 'جارٍ الاتصال…')
          : cloud.lastSync ? L(`Saved to your account ${ago(cloud.lastSync, L)}`, `محفوظ في حسابك ${ago(cloud.lastSync, L)}`)
            : L('Not saved to your account yet', 'لم يُحفظ في حسابك بعد')}
      </p>
      {(cloud.error || error) && <p className="rounded-2xl bg-amber-50 p-3 text-[13px] font-semibold text-amber-900">{error || cloud.error}</p>}
      <div className="grid grid-cols-2 gap-2">
        <button type="button" className="btn-soft justify-center" disabled={Boolean(busy)} onClick={() => run('sync', async () => (await import('../lib/cloud.js')).syncNow())}>
          <RefreshCw size={17} className={busy === 'sync' ? 'animate-spin' : ''} aria-hidden="true" /> {L('Sync now', 'زامن الآن')}
        </button>
        <button type="button" className="btn-soft justify-center" disabled={Boolean(busy)} onClick={() => run('out', async () => (await import('../lib/cloud.js')).signOutHere())}>
          <LogOut size={17} aria-hidden="true" /> {L('Sign out', 'خروج')}
        </button>
      </div>
      <p className="muted text-[12px]">{L('Signing out also removes your AI keys from this device. They stay in your account.', 'تسجيل الخروج يحذف مفاتيحك من هذا الجهاز، وتبقى في حسابك.')}</p>
      {noOwner && (
        <div className="space-y-2 rounded-2xl border border-line p-3">
          <p className="text-sm leading-relaxed">{L('This app has no owner yet. The owner is the super user, who runs the admin page.', 'لا مالك لهذا التطبيق بعد. المالك هو المشرف العام الذي يدير صفحة الإدارة.')}</p>
          <button type="button" className="btn-primary w-full justify-center" disabled={Boolean(busy)} onClick={() => run('own', async () => { await (await import('../lib/cloud.js')).claimOwner(); setNoOwner(false); })}>
            <ShieldCheck size={18} aria-hidden="true" /> {busy === 'own' ? L('Saving…', 'جارٍ الحفظ…') : L('Make me the owner', 'اجعلني المالك')}
          </button>
        </div>
      )}
      {perms.viewAdmin && (
        <Link to="/admin" className="btn-primary w-full justify-center"><ShieldCheck size={18} aria-hidden="true" /> {L('Open admin', 'افتح الإدارة')}</Link>
      )}
    </section>
  );
}

// Gemini and Groq keys, and which one to use first.
function AiKeys({ L }) {
  const [settings, setSettings] = useStore('settings', {});
  const [account] = useStore('account', null);
  const [gemini, setGemini] = useState(settings.geminiKey || '');
  const [groq, setGroq] = useState(settings.groqKey || '');
  const [test, setTest] = useState('');
  const [busy, setBusy] = useState('');
  const provider = settings.aiProvider || 'auto';
  useEffect(() => { setGemini(settings.geminiKey || ''); setGroq(settings.groqKey || ''); }, [settings.geminiKey, settings.groqKey]);

  const where = account
    ? L('Saved in your account, so it works on any device you sign in on.', 'محفوظ في حسابك، فيعمل على أي جهاز تسجّل الدخول منه.')
    : L('Saved on this device. Sign in to have it on every device.', 'محفوظ على هذا الجهاز. سجّل الدخول ليكون معك على كل جهاز.');

  const save = async (which) => {
    setBusy(which); setTest('');
    const next = { ...getStore('settings', {}) };
    if (which === 'gemini') next.geminiKey = gemini.trim();
    if (which === 'groq') {
      next.groqKey = groq.trim();
      try {
        const model = await pickGroqModel(groq.trim());
        if (model) next.groqModel = model;
      } catch (e) { setTest(e.message); setBusy(''); return; }
    }
    setSettings(next);
    try {
      const reply = await ask('Reply with exactly: Ready.', { provider: which });
      setTest(reply.includes('Ready')
        ? L(`The ${which === 'groq' ? 'Groq' : 'Gemini'} key works. ${where}`, `مفتاح ${which === 'groq' ? 'Groq' : 'Gemini'} يعمل. ${where}`)
        : L('The key works.', 'المفتاح يعمل.'));
    } catch (e) { setTest(e.message); }
    setBusy('');
  };

  const remove = (which) => {
    const next = { ...getStore('settings', {}) };
    if (which === 'gemini') { delete next.geminiKey; setGemini(''); } else { delete next.groqKey; delete next.groqModel; setGroq(''); }
    setSettings(next);
    setTest('');
  };

  const Choice = ({ id, children }) => (
    <button type="button" className={`chip ${provider === id ? 'chip-on' : ''}`} aria-pressed={provider === id} onClick={() => setSettings({ ...settings, aiProvider: id })}>
      {provider === id && <Check size={15} aria-hidden="true" />} {children}
    </button>
  );

  const KeyRow = ({ which, label, value, onChange, placeholder }) => (
    <div className="space-y-2">
      <p className="flex items-center gap-2 text-[15px] font-semibold">
        <span className="min-w-0 flex-1">{label}</span>
        {settings[`${which}Key`] && <span className="chip chip-on shrink-0 !min-h-[28px] !px-2 text-[12px]"><Check size={13} aria-hidden="true" /> {L('Saved', 'محفوظ')}</span>}
      </p>
      <input className="input" type="password" autoComplete="off" dir="ltr" value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} aria-label={label} />
      <div className="flex gap-2">
        <button type="button" className="btn-primary flex-1 justify-center" disabled={!value.trim() || Boolean(busy)} onClick={() => save(which)}>
          <Check size={17} aria-hidden="true" /> {busy === which ? L('Testing…', 'جارٍ الاختبار…') : L('Save and test', 'احفظ واختبر')}
        </button>
        {settings[`${which}Key`] && <button type="button" className="btn-soft" onClick={() => remove(which)}>{L('Remove', 'احذف')}</button>}
      </div>
    </div>
  );

  return (
    <section className="card space-y-4">
      <h2 className="flex items-center gap-2 text-[17px] font-semibold">
        <KeyRound size={20} className="text-brand-700" aria-hidden="true" />
        <span className="min-w-0 flex-1">{L('AI keys', 'مفاتيح الذكاء الاصطناعي')}</span>
        <Info title={L('AI keys', 'مفاتيح الذكاء الاصطناعي')}>
          {L('The AI tools use your own free key. Gemini: aistudio.google.com, then Get API key. Groq: console.groq.com, then API Keys. With both saved, Auto uses Gemini and moves to Groq when Gemini is busy. Search and citations work without any key.',
            'أدوات الذكاء الاصطناعي تستخدم مفتاحك المجاني. Gemini: من aistudio.google.com ثم Get API key. Groq: من console.groq.com ثم API Keys. عند حفظ الاثنين يستخدم الوضع التلقائي Gemini وينتقل إلى Groq عند انشغاله. البحث والاستشهاد يعملان بدون مفتاح.')}
        </Info>
      </h2>
      <p className="muted text-sm leading-relaxed">{hasKey() ? where : L('Add a Gemini or Groq key to switch on the AI tools.', 'أضف مفتاح Gemini أو Groq لتشغيل أدوات الذكاء الاصطناعي.')}</p>
      {KeyRow({ which: 'gemini', label: 'Gemini', value: gemini, onChange: setGemini, placeholder: 'AIza…' })}
      {KeyRow({ which: 'groq', label: 'Groq', value: groq, onChange: setGroq, placeholder: 'gsk_…' })}
      {settings.geminiKey && settings.groqKey && (
        <div className="space-y-2">
          <p className="text-[15px] font-semibold">{L('Use first', 'استخدم أولًا')}</p>
          <div className="flex flex-wrap gap-2">
            <Choice id="auto">{L('Auto', 'تلقائي')}</Choice>
            <Choice id="gemini">Gemini</Choice>
            <Choice id="groq">Groq</Choice>
          </div>
        </div>
      )}
      {test && <p className="rounded-2xl bg-brand-50 p-3.5 text-sm font-semibold text-brand-900">{test}</p>}
    </section>
  );
}

// A backup file of everything on this device, without the AI keys.
function YourData({ L }) {
  const [account] = useStore('account', null);
  const [msg, setMsg] = useState('');
  const [sure, setSure] = useState(false);

  const backup = async () => {
    const data = {};
    for (let i = 0; i < localStorage.length; i += 1) {
      const k = localStorage.key(i);
      if (!k?.startsWith('era:') || ['era:account', 'era:cloud', 'era:permTable', 'era:syncAt', 'era:keysAt'].includes(k)) continue;
      try { data[k.slice(4)] = JSON.parse(localStorage.getItem(k)); } catch { /* skip */ }
    }
    if (data.settings) for (const f of KEY_FIELDS) delete data.settings[f];
    const name = `easy-research-backup-${new Date().toISOString().slice(0, 10)}.json`;
    await saveToDevice(new Blob([JSON.stringify({ app: 'easy-research', at: Date.now(), data }, null, 1)], { type: 'application/json' }), name);
    setMsg(L(`Saved ${name}. It has no AI keys in it.`, `حُفظ ${name}، وليس فيه أي مفتاح.`));
  };

  const restore = async (file) => {
    try {
      const json = JSON.parse(await file.text());
      if (json.app !== 'easy-research' || !json.data) throw new Error('bad');
      const keep = keyOnly(getStore('settings', {}));
      for (const [k, v] of Object.entries(json.data)) setStore(k, k === 'settings' ? { ...v, ...keep } : v);
      setMsg(L('Backup restored.', 'استُعيدت النسخة الاحتياطية.'));
    } catch { setMsg(L('That file is not a backup from this app.', 'هذا الملف ليس نسخة احتياطية من هذا التطبيق.')); }
  };

  const keyOnly = (s) => Object.fromEntries(KEY_FIELDS.filter((f) => s[f]).map((f) => [f, s[f]]));

  return (
    <section className="card space-y-3">
      <h2 className="text-[17px] font-semibold">{L('Your data', 'بياناتك')}</h2>
      <div className="grid grid-cols-2 gap-2">
        <button type="button" className="btn-soft justify-center" onClick={backup}><Download size={17} aria-hidden="true" /> {L('Download backup', 'نزّل نسخة')}</button>
        <label className="btn-soft cursor-pointer justify-center">
          <Upload size={17} aria-hidden="true" /> {L('Restore', 'استعادة')}
          <input type="file" accept="application/json,.json" className="sr-only" onChange={(e) => e.target.files?.[0] && restore(e.target.files[0])} />
        </label>
      </div>
      {account && (
        sure ? (
          <div className="space-y-2 rounded-2xl bg-red-50 p-3">
            <p className="text-sm font-semibold text-red-700">{L('Delete the copy in your account? This device keeps its own copy.', 'حذف النسخة التي في حسابك؟ يبقى لهذا الجهاز نسخته.')}</p>
            <div className="flex gap-2">
              <button type="button" className="btn-primary !bg-red-600" onClick={async () => { setSure(false); try { await (await import('../lib/cloud.js')).deleteCloudCopy(); setMsg(L('The account copy is deleted.', 'حُذفت نسخة الحساب.')); } catch (e) { setMsg(e.message); } }}>{L('Delete it', 'احذفها')}</button>
              <button type="button" className="btn-soft" onClick={() => setSure(false)}>{L('Keep it', 'أبقها')}</button>
            </div>
          </div>
        ) : (
          <button type="button" className="text-[14px] font-semibold text-red-700 underline" onClick={() => setSure(true)}>{L('Delete the copy in my account', 'احذف النسخة التي في حسابي')}</button>
        )
      )}
      {msg && <p className="rounded-2xl bg-brand-50 p-3 text-sm font-semibold text-brand-900">{msg}</p>}
    </section>
  );
}

// Which version is running, and the button that checks for an update now.
function AppVersionCard({ L }) {
  const s = useAppUpdate();
  const busy = s.status === 'checking' || s.status === 'downloading';
  const status = {
    checking: L('Checking for updates…', 'جارٍ البحث عن تحديثات…'),
    downloading: L(`Downloading the update… ${s.progress}%`, `جارٍ تنزيل التحديث… ${s.progress}%`),
    ready: L(`Version ${s.otaVersion} is ready. It installs the next time you open the app.`, `الإصدار ${s.otaVersion} جاهز، ويُثبَّت عند فتح التطبيق في المرة القادمة.`),
    apk: L('A new version of the app needs to be installed.', 'يلزم تثبيت إصدار جديد من التطبيق.'),
    'up-to-date': L('The app is up to date.', 'التطبيق محدَّث.'),
    error: s.error,
  }[s.status];
  return (
    <section className="card space-y-2">
      <h2 className="flex items-center gap-2 text-[17px] font-semibold">
        <RefreshCw size={20} className="text-brand-700" aria-hidden="true" /> {L('App version', 'إصدار التطبيق')}
      </h2>
      <p className="muted text-sm">
        {L('Version', 'الإصدار')} {APP_VERSION}
        {s.installed?.build ? ` · ${L('installed app build', 'بناء التطبيق المثبَّت')} ${s.installed.build}` : ''}
      </p>
      {IS_NATIVE ? (
        <>
          {status && <p className="text-sm" role="status">{status}</p>}
          {s.status === 'ready' ? (
            <button type="button" className="btn-primary w-full justify-center" onClick={restartNow}>{L('Restart now to update', 'أعد التشغيل الآن للتحديث')}</button>
          ) : s.apk && (s.status === 'apk' || !s.apkRequired) ? (
            <button type="button" className="btn-primary w-full justify-center" onClick={downloadApk} disabled={busy}>
              <Download size={18} aria-hidden="true" /> {L(`Download and install the new app (build ${s.apk.latestNativeBuild})`, `نزّل وثبّت التطبيق الجديد (بناء ${s.apk.latestNativeBuild})`)}
            </button>
          ) : null}
          <button type="button" className="btn-soft w-full justify-center" onClick={() => checkForUpdates({ manual: true })} disabled={busy}>
            <RefreshCw size={18} aria-hidden="true" className={busy ? 'animate-spin' : ''} /> {L('Check for updates', 'ابحث عن تحديثات')}
          </button>
        </>
      ) : (
        <a className="btn-soft w-full justify-center" href={APK_DOWNLOAD_URL} target="_blank" rel="noreferrer">
          <Download size={18} aria-hidden="true" /> {L('Get the Android app', 'حمّل تطبيق أندرويد')}
        </a>
      )}
    </section>
  );
}
