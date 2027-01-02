import { ErrorReport } from '../components/ui.jsx';
import { useCallback, useEffect, useState } from 'react';
import { ArrowDown, ArrowUp, BookOpenCheck, Copy, PlugZap, Trash2, Check, CloudUpload, Download, FolderPlus, KeyRound, Languages, LogOut, RefreshCw, ShieldCheck, SunMoon, Upload, UserRound } from 'lucide-react';
import { Link } from 'react-router-dom';
import { Info, Page } from '../components/ui.jsx';
import { ENGLISH_ONLY, getStore, setStore, useStore } from '../lib/store.js';
import { STYLES } from '../lib/citations.js';
import { aiState, ask, hasKey, pickGroqModel, refreshAiQuota } from '../lib/ai.js';
import { PROVIDER_NAMES, moveProvider, parseOrder, serializeOrder, unavailable } from '../lib/aiorder.js';
import { permissionsFor, roleLabel } from '../lib/permissions.js';
import { saveToDevice } from '../lib/saveFile.js';
import { DEFAULT_FILE_HOME, FILE_HOME_CHOICES, fileHomeChoice, setFileHome } from '../lib/filehome.js';
import { deleteAccountFileCopy, deleteMyAccount, listRecoveryVersions, recoverPreviousVersion, signOutHere } from '../lib/cloud.js';
import { exportLocalResearch, exportPreviousResearch, inspectForRestore, previewWithReplacement, applyReviewedRestore, recoveryOwner } from '../lib/recoveryApp.js';
import { APP_VERSION, IS_NATIVE } from '../lib/appVersion.js';
import { APK_DOWNLOAD_URL, checkForUpdates, downloadApk, restartNow } from '../lib/appUpdate.js';
import { useAppUpdate } from '../components/AppUpdate.jsx';
import ReviewLinkSettings from '../components/review/ReviewLinkSettings.jsx';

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
      {!ENGLISH_ONLY && <section className="card space-y-3">
        <h2 className="flex items-center gap-2 text-[17px] font-semibold">
          <Languages size={20} className="text-brand-700" aria-hidden="true" /> {L('Language', 'اللغة')}
        </h2>
        <div className="flex flex-wrap gap-2">
          <Choice on={!arabic} onClick={() => set({ lang: 'en' })}>English</Choice>
          <Choice on={arabic} onClick={() => set({ lang: 'ar' })}>العربية</Choice>
        </div>
      </section>}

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

      <FileHomeCard L={L} settings={settings} />

      <AiKeys L={L} />
      <AiPrograms L={L} />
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

      <ShareUsage L={L} />

      <YourData L={L} />
      <ReviewLinkSettings L={L} />

      <AppVersionCard L={L} />

      <DeleteAccountCard L={L} />

      <section className="card space-y-2">
        <h2 className="flex items-center gap-2 text-[17px] font-semibold">
          <BookOpenCheck size={20} className="text-brand-700" aria-hidden="true" /> {L('About', 'حول التطبيق')}
        </h2>
        <p className="text-sm">
          <a className="underline" href="/privacy.html" target="_blank" rel="noreferrer">{L('Privacy policy', 'سياسة الخصوصية')}</a>
        </p>
        <p className="muted text-sm leading-relaxed">
          {L('It cites only real papers it fetched from PubMed, Semantic Scholar, OpenAlex and Crossref, and only what their abstracts state. Your library and projects stay on this device, and in your account when you sign in.',
            'لا يستشهد إلا بأوراق حقيقية جلبها من PubMed وSemantic Scholar وOpenAlex وCrossref، ولا يذكر إلا ما في ملخصاتها. مكتبتك ومشاريعك تبقى على هذا الجهاز، وفي حسابك عند تسجيل الدخول.')}
        </p>
      </section>
    </Page>
  );
}

// Where this person's own files live. One choice, saved with their settings and
// honoured in one place (lib/filehome.js), so no feature picks its own home and
// no home falls back to another one when it fails.
function FileHomeCard({ L, settings }) {
  const home = settings.fileHome || DEFAULT_FILE_HOME;
  const choice = fileHomeChoice(home);
  const [sure, setSure] = useState(false);
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState('');
  const NAMES = {
    figures: L('the figures you added', 'الأشكال التي أضفتها'),
    manuscripts: L('your paper', 'ورقتك'),
    readingDocs: L('the papers you read', 'الأوراق التي قرأتها'),
    'manuscriptText:': L("your paper's text", 'نص ورقتك'),
    'inserted:': L('inserted text', 'النص المُدرج'),
    'readings:': L('readings', 'القراءات'),
  };
  const removeCopy = async () => {
    if (!sure) { setSure(true); return; }
    setBusy(true); setSaid('');
    try {
      const out = await deleteAccountFileCopy();
      setSaid(out.deleted.length
        ? L(`Removed from your account: ${out.deleted.map((k) => NAMES[k] || k).join(', ')}. This device still has its own copy.`,
          `حُذف من حسابك: ${out.deleted.map((k) => NAMES[k] || k).join('، ')}. هذا الجهاز ما زال يحتفظ بنسخته.`)
        : L('There was nothing of yours in the account.', 'لا يوجد شيء من ملفاتك في الحساب.'));
    } catch (e) { setSaid(e.message || String(e)); } finally { setBusy(false); setSure(false); }
  };
  return (
    <section className="card space-y-3">
      <h2 className="flex items-center gap-2 text-[17px] font-semibold">
        <CloudUpload size={20} className="text-brand-700" aria-hidden="true" /> {L('Where your files live', 'أين تُحفظ ملفاتك')}
      </h2>
      <p className="muted text-sm">{L('Your paper, the figures you add, and the drafts you save.', 'ورقتك، والأشكال التي تضيفها، والمسودات التي تحفظها.')}</p>
      <div className="flex flex-wrap gap-2">
        {FILE_HOME_CHOICES.map((c) => (
          <button
            key={c.id}
            type="button"
            className={`chip ${home === c.id ? 'chip-on' : ''}`}
            aria-pressed={home === c.id}
            onClick={() => setFileHome(c.id)}
          >
            {home === c.id && <Check size={15} aria-hidden="true" />} {L(c.en, c.ar)}
          </button>
        ))}
      </div>
      <p className="muted text-sm">{L(choice.detailEn, choice.detailAr)}</p>
      {home !== 'firebase' && (
        <p className="muted text-sm">
          {L('Your paper will not be saved to your account, so it will not open on another device.',
            'لن تُحفظ ورقتك في حسابك، فلن تُفتح على جهاز آخر.')}
        </p>
      )}
      {home !== 'firebase' && (
        <div className="space-y-2 rounded-xl bg-amber-50 p-3 text-sm ring-1 ring-amber-200">
          <p>
            {L('A copy of what you saved before you switched may still be in your account. Switching does not delete it, and if you switch back, what is still there comes back and this device\'s copy is uploaded again.',
              'قد تكون نسخة مما حفظته قبل التبديل ما زالت في حسابك. التبديل لا يحذفها، وإذا عدت إلى حسابك عاد ما هو موجود فيه ورُفعت نسخة هذا الجهاز مرة أخرى.')}
          </p>
          <button type="button" className="btn-soft w-full justify-center" onClick={removeCopy} disabled={busy}>
            <Trash2 size={18} aria-hidden="true" />
            {busy ? L('Removing…', 'جارٍ الحذف…')
              : sure ? L('Yes, remove the copy from my account', 'نعم، احذف النسخة من حسابي')
                : L('Remove that copy from my account', 'احذف تلك النسخة من حسابي')}
          </button>
          {said && <p>{said}</p>}
        </div>
      )}
    </section>
  );
}

// AI programs (Claude, ChatGPT, Cursor...) this account approved for the app's
// MCP server: read-only library search (agent-functions/core/mcp.js). Removing
// one stops its access at once. Managers and supervisors first (owner, 2026-12-16).
const MCP_ROLES = ['super_user', 'admin', 'supervisor'];
function AiPrograms({ L }) {
  const [account] = useStore('account', null);
  const [rows, setRows] = useState(null);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [copied, setCopied] = useState(false);
  const [address, setAddress] = useState('');
  const load = useCallback(async (revoke = '') => {
    setError('');
    try {
      const m = await import('../lib/agent.js');
      setAddress(m.MCP_ADDRESS);
      setRows((await m.mcpGrants(revoke)).grants || []);
    } catch (e) { setError(e.message); setRows([]); }
  }, []);
  const allowed = Boolean(account?.uid) && MCP_ROLES.includes(account?.role);
  useEffect(() => { if (allowed) load(); }, [allowed, load]);
  if (!allowed) return null;
  const copy = async () => { try { await navigator.clipboard.writeText(address); setCopied(true); setTimeout(() => setCopied(false), 1500); } catch { /* the address stays on screen */ } };
  const remove = async (id) => { setBusy(id); await load(id); setBusy(''); };
  const day = (ms) => (ms ? new Date(ms).toLocaleDateString() : '');
  return (
    <section className="card space-y-3">
      <h2 className="flex items-center gap-2 text-[17px] font-semibold">
        <PlugZap size={20} className="text-brand-700" aria-hidden="true" /> {L('AI programs connected to your account', 'برامج الذكاء الاصطناعي المرتبطة بحسابك')}
      </h2>
      <p className="muted text-sm leading-relaxed">
        {L('Add this address as a connector (MCP server) in Claude, ChatGPT or Cursor. The program can then search the child health library and read paper details, nothing else. Open to managers and supervisors first.',
          'أضف هذا العنوان كموصل (خادم MCP) في Claude أو ChatGPT أو Cursor. يمكن للبرنامج عندها البحث في مكتبة صحة الطفل وقراءة تفاصيل الأوراق فقط. متاح للمديرين والمشرفين أولًا.')}
      </p>
      <div className="flex items-center gap-2">
        <code className="min-w-0 flex-1 truncate rounded-xl border border-line px-3 py-2 text-[13px]" dir="ltr">{address || '…'}</code>
        <button type="button" className="btn-soft shrink-0" onClick={copy} disabled={!address}><Copy size={16} aria-hidden="true" /> {copied ? L('Copied', 'نُسخ') : L('Copy', 'نسخ')}</button>
      </div>
      <ErrorReport error={error} />
      {error && <p className="rounded-2xl bg-amber-50 p-3 text-[13px] font-semibold text-amber-900">{error}</p>}
      {rows && rows.length === 0 && !error && <p className="muted text-[13px]">{L('No AI program is connected.', 'لا يوجد برنامج مرتبط.')}</p>}
      {rows && rows.length > 0 && (
        <ul className="divide-y divide-line">
          {rows.map((g) => (
            <li key={g.id} className="flex items-center gap-2 py-2 text-[13px]">
              <span className="min-w-0 flex-1"><b>{g.clientName}</b> <span className="muted" dir="ltr">{g.returnHost}</span>
                <span className="muted block text-[12px]">{L(`Connected ${day(g.createdAt)}`, `رُبط في ${day(g.createdAt)}`)}{g.lastUsedAt ? L(`, last used ${day(g.lastUsedAt)}`, `، آخر استخدام ${day(g.lastUsedAt)}`) : ''}</span>
              </span>
              <button type="button" className="btn-soft shrink-0" disabled={Boolean(busy)} onClick={() => remove(g.id)}><Trash2 size={16} aria-hidden="true" /> {busy === g.id ? L('Removing…', 'جارٍ الإزالة…') : L('Remove', 'إزالة')}</button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

// Usage sharing: which pages and steps are used, so the app can be improved
// where people get stuck. Never titles, text or papers.
function ShareUsage({ L }) {
  const [off, setOff] = useStore('analyticsOff', false);
  const toggle = () => {
    const next = !off;
    setOff(next);
    import('../lib/analytics.js').then((m) => m.setAnalyticsOn(!next)).catch(() => {});
  };
  return (
    <section className="card space-y-2">
      <h2 className="text-[17px] font-semibold">{L('Share usage', 'مشاركة الاستخدام')}</h2>
      <p className="muted text-sm">{L('Sends which pages and project steps you use, so the app gets better where people get stuck. It never sends your titles, text or papers.', 'يرسل الصفحات وخطوات المشروع التي تستخدمها، ليتحسن التطبيق حيث يتعثر الناس. لا يرسل عناوينك أو نصوصك أو أوراقك أبدًا.')}</p>
      <label className="flex min-h-[44px] cursor-pointer items-center gap-3 text-[15px]">
        <input type="checkbox" checked={!off} onChange={toggle} />
        {L('Share how I use the app', 'شارك طريقة استخدامي للتطبيق')}
      </label>
    </section>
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
      <ErrorReport error={error} />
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

// Which AI to use, in what order: the app's own AI (nothing to set up), the
// researcher's own Gemini and Groq keys, and, for managers only, the app's
// paid Gemini key and Claude (owner, 2026-12-15), both off until switched on.
function AiKeys({ L }) {
  const [settings, setSettings] = useStore('settings', {});
  const [account] = useStore('account', null);
  const [quota] = useStore('aiQuota', null);
  const [usage] = useStore('aiUsage', {});
  const [gemini, setGemini] = useState(settings.geminiKey || '');
  const [groq, setGroq] = useState(settings.groqKey || '');
  const [test, setTest] = useState('');
  const [busy, setBusy] = useState('');
  const arabic = L('en', 'ar') === 'ar';
  useEffect(() => { setGemini(settings.geminiKey || ''); setGroq(settings.groqKey || ''); }, [settings.geminiKey, settings.groqKey]);
  // The server owns the count. Ask it when this panel opens, whenever the app
  // comes back to the foreground, and after every AI action, so the number on
  // screen is the server's current count and not a value carried over from an
  // earlier reply (tester, 19 Dec 2026).
  useEffect(() => {
    if (!account?.uid) return undefined;
    refreshAiQuota();
    const onVisible = () => { if (document.visibilityState === 'visible') refreshAiQuota(); };
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, [account?.uid, usage.count, usage.last, usage.servedBy]);

  const state = aiState(settings, account);
  const managersOnly = (id) => id === 'claude' || id === 'paid';
  const items = parseOrder(settings.aiProvider).filter((i) => !managersOnly(i.id) || state.manager);
  const saveOrder = (list) => {
    // The managers' choices stay in the saved order even when hidden here.
    const hidden = parseOrder(settings.aiProvider).filter((i) => !list.some((x) => x.id === i.id));
    setSettings({ ...getStore('settings', {}), aiProvider: serializeOrder([...list, ...hidden]) });
  };
  const firstUsable = items.find((i) => i.on && !unavailable(i.id, state))?.id;

  const where = account
    ? L('Saved in your account, so it works on any device you sign in on.', 'محفوظ في حسابك، فيعمل على أي جهاز تسجّل الدخول منه.')
    : L('Saved on this device. Sign in to have it on every device.', 'محفوظ على هذا الجهاز. سجّل الدخول ليكون معك على كل جهاز.');

  const NAMES = { shared: 'App AI', gemini: 'Gemini', groq: 'Groq', paid: L('Paid app AI', 'ذكاء التطبيق المدفوع'), claude: 'Claude' };
  const tryOne = async (which) => {
    setBusy(which); setTest('');
    try {
      const reply = await ask('Reply with exactly: Ready.', { provider: which });
      setTest(reply.includes('Ready')
        ? L(`${NAMES[which]} works.`, `${NAMES[which]} يعمل.`)
        : L(`${NAMES[which]} answered.`, `${NAMES[which]} أجاب.`));
    } catch (e) { setTest(e.message); }
    setBusy('');
  };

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

  const why = (id) => {
    const r = unavailable(id, state);
    if (r === 'needs-key') return L('Add your key below', 'أضف مفتاحك أدناه');
    if (r === 'sign-in') return L('Sign in to use it', 'سجّل الدخول لاستخدامه');
    if (r === 'off') return L('Switched off for now', 'متوقف حاليًا');
    if (r === 'managers-only') return L('For managers only', 'للمديرين فقط');
    if (id === 'shared' && quota?.day === new Date().toDateString() && !quota.unlimited && quota.limit != null) {
      // Say which AI answered the last action, so a person whose own key answered
      // does not read an unmoved allowance as a broken meter (18 Dec 2026).
      const own = ['gemini', 'groq'].includes(String(usage?.last || ''));
      const left = L(`${quota.left} of ${quota.limit} left today`, `بقي ${quota.left} من ${quota.limit} اليوم`);
      return own ? L(`${left} · your own key answered the last action, so this did not move`, `${left} · مفتاحك أجاب آخر عملية فلم يتحرك`) : left;
    }
    if (id === 'shared') {
      const paid = account?.plan && account.plan !== 'free';
      return paid
        ? L('Unlimited with your plan', 'بلا حد مع باقتك')
        : L('Free, nothing to set up', 'مجاني، لا يحتاج إعدادًا');
    }
    if (id === 'claude') return L('On the app’s Claude key, for managers', 'على مفتاح Claude الخاص بالتطبيق، للمديرين');
    if (id === 'paid') return L('On the app’s paid Gemini key, for managers', 'على مفتاح Gemini المدفوع الخاص بالتطبيق، للمديرين');
    return L('Your key is saved', 'مفتاحك محفوظ');
  };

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
        <span className="min-w-0 flex-1">{L('AI', 'الذكاء الاصطناعي')}</span>
        <Info title={L('AI', 'الذكاء الاصطناعي')}>
          {L('Signed in, you can use the app AI for free, up to a daily limit, with nothing to set up. For more, add your own free key. Gemini: aistudio.google.com, then Get API key. Groq: console.groq.com, then API Keys. The list sets which one is tried first; when it is busy or out of today’s allowance, the next one takes over, and the free AI asks you before it reads work of yours. Search and citations work without any AI.',
            'بعد تسجيل الدخول يمكنك استخدام ذكاء التطبيق مجانًا حتى حد يومي، دون أي إعداد. وللمزيد أضف مفتاحك المجاني. Gemini: من aistudio.google.com ثم Get API key. Groq: من console.groq.com ثم API Keys. القائمة تحدد ما يُجرَّب أولًا، وعند انشغاله أو نفاد حصته اليومية يتولى التالي. البحث والاستشهاد يعملان دون ذكاء اصطناعي.')}
        </Info>
      </h2>
      <p className="muted text-sm leading-relaxed">
        {hasKey()
          ? L('Tried from the top, everywhere in the app, the library too. When one fails, the next one takes over. The free AI never reads a paper or a proposal of yours without asking you first. If all fail, the app tells you why for each.', 'يُجرَّب من الأعلى في كل التطبيق، والمكتبة كذلك. إذا فشل واحد يتولى التالي. ولا يقرأ الذكاء المجاني ورقتك أو مقترحك قبل أن يسألك. وإذا فشلت كلها يخبرك التطبيق بسبب كل واحد.')
          : L('Sign in to use the app AI for free, or add your own Gemini or Groq key.', 'سجّل الدخول لتستخدم ذكاء التطبيق مجانًا، أو أضف مفتاح Gemini أو Groq الخاص بك.')}
      </p>
      <ol className="space-y-2" aria-label={L('Order of use', 'ترتيب الاستخدام')}>
        {items.map((item, i) => {
          const blocked = Boolean(unavailable(item.id, state));
          const name = PROVIDER_NAMES[item.id][arabic ? 'ar' : 'en'];
          return (
            <li key={item.id} className={`flex items-center gap-2 rounded-[14px] border border-black/5 p-2.5 dark:border-white/10 ${item.on && !blocked ? '' : 'opacity-60'}`}>
              <span className="w-5 shrink-0 text-center text-[13px] font-semibold text-brand-700">{i + 1}</span>
              <div className="min-w-0 flex-1">
                <p className="flex flex-wrap items-center gap-1.5 text-[15px] font-semibold">
                  {name}
                  {item.id === firstUsable && <span className="chip chip-on !min-h-[24px] !px-2 text-[11px]">{L('In use', 'المستخدم')}</span>}
                </p>
                <p className="muted text-[12px]">{item.on ? why(item.id) : L('Switched off', 'مُطفأ')}</p>
              </div>
              <label className="flex shrink-0 items-center gap-1 text-[12px]">
                <input type="checkbox" checked={item.on} onChange={() => saveOrder(items.map((x) => (x.id === item.id ? { ...x, on: !x.on } : x)))} aria-label={L(`Use ${name}`, `استخدم ${name}`)} />
              </label>
              <button type="button" className="btn-soft !min-h-[36px] !px-2" disabled={i === 0} onClick={() => saveOrder(moveProvider(items, item.id, -1))} aria-label={L(`Move ${name} up`, `انقل ${name} للأعلى`)}><ArrowUp size={16} aria-hidden="true" /></button>
              <button type="button" className="btn-soft !min-h-[36px] !px-2" disabled={i === items.length - 1} onClick={() => saveOrder(moveProvider(items, item.id, 1))} aria-label={L(`Move ${name} down`, `انقل ${name} للأسفل`)}><ArrowDown size={16} aria-hidden="true" /></button>
              {(item.id === 'shared' || managersOnly(item.id)) && item.on && !blocked && (
                <button type="button" className="btn-soft !min-h-[36px] !px-2.5 text-[13px]" disabled={Boolean(busy)} onClick={() => tryOne(item.id)}>
                  {busy === item.id ? '…' : L('Test', 'اختبر')}
                </button>
              )}
            </li>
          );
        })}
      </ol>
      {KeyRow({ which: 'gemini', label: L('My Gemini key', 'مفتاح Gemini الخاص بي'), value: gemini, onChange: setGemini, placeholder: 'AIza…' })}
      {KeyRow({ which: 'groq', label: L('My Groq key', 'مفتاح Groq الخاص بي'), value: groq, onChange: setGroq, placeholder: 'gsk_…' })}
      {test && <p className="rounded-2xl bg-brand-50 p-3.5 text-sm font-semibold text-brand-900">{test}</p>}
    </section>
  );
}

// Recoverable research data only. Previewing files and cloud versions is read-only.
function YourData({ L }) {
  const [account] = useStore('account', null);
  const [msg, setMsg] = useState('');
  const [sure, setSure] = useState(false);
  const [busy, setBusy] = useState(false);
  const [review, setReview] = useState(null);
  const [versions, setVersions] = useState(null);
  const [source, setSource] = useState(null);
  const [savedRollback, setSavedRollback] = useState(false);
  useEffect(() => { setReview(null); setVersions(null); setSource(null); setSavedRollback(false); setMsg(''); }, [account?.uid]);
  const run = async fn => {
    setBusy(true); setMsg('');
    try { await fn(); } catch (e) { setMsg(e?.message || 'Recovery could not be completed. Nothing further was restored.'); }
    finally { setBusy(false); }
  };
  const saveBackup = async (backup, kind='backup') => {
    if (recoveryOwner() !== backup.ownerId) throw Error('The signed-in account changed.');
    const name = `easy-research-${kind}-${new Date().toISOString().replace(/[:.]/g,'-')}.json`;
    await saveToDevice(new Blob([JSON.stringify(backup,null,1)],{type:'application/json'}),name,{offer:false});
    return name;
  };
  const showPreview = async json => {
    const inspected = await inspectForRestore(json);
    setSource(json);
    setReview(inspected);
    setSavedRollback(false);
  };
  const toggle = (key,id) => {
    try {
      const item=JSON.stringify([key,id]);
      const selected=Array.isArray(review.plan.replace)?review.plan.replace:[];
      setReview(previewWithReplacement(review,selected.includes(item)?selected.filter(x=>x!==item):[...selected,item]));
      setSavedRollback(false);
    } catch(e) {setMsg(e.message);}
  };
  return (
    <section className="card space-y-3">
      <h2 className="text-[17px] font-semibold">{L('Your data', 'بياناتك')}</h2>
      <p className="muted text-sm">Back up your saved research, including large editable records. Backups exclude sign-in details, AI keys, settings and sync controls. Original attachments stored separately must be downloaded separately.</p>
      <div className="grid grid-cols-2 gap-2">
        <button type="button" className="btn-soft justify-center" disabled={busy||!account} onClick={()=>run(async()=>{
          const name=await saveBackup(await exportLocalResearch());
          setMsg(`Downloaded ${name}. The research records passed integrity and round-trip checks.`);
        })}><Download size={17} aria-hidden="true" /> Download backup</button>
        <label className={`btn-soft cursor-pointer justify-center ${busy||!account?'opacity-50':''}`}>
          <Upload size={17} aria-hidden="true" /> Preview restore
          <input type="file" accept="application/json,.json" disabled={busy||!account} className="sr-only" onChange={e=>{
            const file=e.target.files?.[0];e.target.value='';if(!file)return;
            run(async()=>{setReview(null);setSource(null);await showPreview(JSON.parse(await file.text()));});
          }} />
        </label>
      </div>
      {account && <button type="button" className="btn-soft w-full justify-center" disabled={busy} onClick={()=>run(async()=>{
        setVersions(await listRecoveryVersions());
      })}><RefreshCw size={17} aria-hidden="true" /> Find previous account versions</button>}
      {versions && <div className="space-y-2 rounded-xl border border-slate-200 p-3">
        <h3 className="font-semibold text-sm">Previous committed versions</h3>
        <p className="muted text-xs">The account keeps the preceding version of each saved research collection when available. Reading it does not change your work.</p>
        {!versions.length&&<p className="text-sm">No earlier versions are available.</p>}
        <div className="max-h-56 overflow-y-auto space-y-1">{versions.map(v=><div key={v.key} className="flex items-center justify-between gap-2 text-sm">
          <span className="break-all">{v.key.replace(/([a-z])([A-Z])/g,'$1 $2')}</span>
          <button type="button" className="btn-soft shrink-0" disabled={busy} onClick={()=>run(async()=>{
            const json=await exportPreviousResearch(await recoverPreviousVersion(v.key,v.at));
            await showPreview(json);
          })}>Preview</button>
        </div>)}</div>
        <button type="button" className="text-sm underline" onClick={()=>setVersions(null)}>Close list</button>
      </div>}
      {review && <div className="space-y-3 rounded-xl border border-slate-200 p-3">
        <div>
          <h3 className="font-semibold">Restore preview • no changes applied</h3>
          <p className="muted text-sm">This backup matches your account. It contains {review.inspected.records} verified logical records. {review.inspected.legacy?'This is an older backup: only recognised research records are eligible.':''}</p>
        </div>
        <div className="grid grid-cols-2 gap-2 text-sm">
          <div className="rounded-lg bg-brand-50 p-2"><b>{review.plan.added}</b> missing records to add</div>
          <div className="rounded-lg bg-brand-50 p-2"><b>{review.plan.conflicts.length}</b> differences, kept by default</div>
          <div className="rounded-lg bg-brand-50 p-2"><b>{review.plan.unchanged.length}</b> matching records</div>
          <div className="rounded-lg bg-brand-50 p-2"><b>{review.plan.blocked.length}</b> deleted/orphan records skipped</div>
        </div>
        {review.inspected.skipped.length>0&&<p className="muted text-xs">{review.inspected.skipped.length} old settings, metadata or unsupported stores skipped.</p>}
        {review.plan.conflicts.length>0&&<div className="space-y-2">
          <p className="text-sm font-semibold">Choose only the differences you want to replace with the backup.</p>
          <p className="muted text-xs">Existing records remain unless selected. Incompatible record types cannot be replaced automatically.</p>
          <div className="space-y-1 max-h-48 overflow-y-auto">{review.plan.conflicts.map(c=><label key={JSON.stringify([c.key,c.id])} className="flex gap-2 text-sm py-1 break-all">
            <input type="checkbox" disabled={busy||c.id==='incompatible shape'} checked={Array.isArray(review.plan.replace)&&review.plan.replace.includes(JSON.stringify([c.key,c.id]))} onChange={()=>toggle(c.key,c.id)} />
            <span>{c.key} • {c.label||c.id}</span>
          </label>)}</div>
        </div>}
        {source?.formatVersion===2&&<button type="button" className="btn-soft w-full justify-center" disabled={busy} onClick={()=>run(async()=>{await saveBackup(source,'recovery-source');setMsg('Downloaded the verified source version.');})}><Download size={17} aria-hidden="true" /> Download this version</button>}
        {review.plan.changes.length>0&&<>
          <p className="text-sm">Save a rollback copy of your current work before restoring these {review.plan.changes.length} changed stores. Selected changes are applied on this device and follow your normal sync and file-home settings.</p>
          <button type="button" className="btn-soft w-full justify-center" disabled={busy} onClick={()=>run(async()=>{
            await saveBackup(await exportLocalResearch(),'before-restore');setSavedRollback(true);setMsg('Rollback backup downloaded. Confirm it is saved before restoring.');
          })}><Download size={17} aria-hidden="true" /> Save rollback backup</button>
          <button type="button" className="btn-primary w-full justify-center" disabled={busy||!savedRollback} onClick={()=>run(async()=>{
            if(!window.confirm('Restore the reviewed changes now? Make sure the rollback file is saved.'))return;
            const count=await applyReviewedRestore(review);
            setReview(null);setSource(null);setSavedRollback(false);
            setMsg(`Restored and verified ${count} local research stores. Account sync follows your normal preferences.`);
          })}>Apply reviewed restore</button>
        </>}
        {!review.plan.changes.length&&<p className="text-sm">No changes selected.</p>}
        <button type="button" className="text-sm underline" onClick={()=>{setReview(null);setSource(null);setSavedRollback(false);}}>Cancel preview</button>
      </div>}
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
          <button type="button" className="text-[14px] font-semibold text-red-700 underline" disabled={busy} onClick={() => setSure(true)}>{L('Delete the copy in my account', 'احذف النسخة التي في حسابي')}</button>
        )
      )}
      {msg && <p role="status" className="rounded-2xl bg-brand-50 p-3 text-sm font-semibold text-brand-900">{msg}</p>}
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
        {`${L('Version', 'الإصدار')} ${APP_VERSION}`}
        {s.installed?.build ? ` · ${L('installed app build', 'بناء التطبيق المثبَّت')} ${s.installed.build}` : ''}
      </p>
      {IS_NATIVE ? (
        <>
          {status && <p className="text-sm" role="status">{status}</p>}
          {s.status === 'ready' ? (
            <button type="button" className="btn-primary w-full justify-center" onClick={restartNow}>{L('Restart now to update', 'أعد التشغيل الآن للتحديث')}</button>
          ) : s.apk && (s.status === 'apk' || !s.apkRequired) ? (
            <button type="button" className="btn-primary w-full justify-center" onClick={downloadApk} disabled={busy}>
              <Download size={18} aria-hidden="true" /> {s.play
                ? L('Update the app on Google Play', 'حدِّث التطبيق من Google Play')
                : L(`Download and install the new app (build ${s.apk.latestNativeBuild})`, `نزّل وثبّت التطبيق الجديد (بناء ${s.apk.latestNativeBuild})`)}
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

// Deletes the account and everything in it (Google Play requires this in the
// app). Typing DELETE is the confirmation; the server also asks for a sign-in
// from the last half hour (functions/deleteAccount.js).
function DeleteAccountCard({ L }) {
  const [account] = useStore('account', null);
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  if (!account?.uid) return null;
  const run = async () => {
    setBusy(true); setError(null);
    try { await deleteMyAccount(); } catch (e) { setError(e); setBusy(false); }
  };
  return (
    <section className="card space-y-2">
      <h2 className="flex items-center gap-2 text-[17px] font-semibold text-red-800">
        <Trash2 size={20} aria-hidden="true" /> {L('Delete my account', 'حذف حسابي')}
      </h2>
      <p className="muted text-sm">
        {L('Deletes your account and everything saved in it: projects, library, papers, uploaded files and requests. This cannot be undone. Save a copy first with "Your data" above if you want one.',
          'يحذف حسابك وكل ما حُفظ فيه: المشاريع والمكتبة والأوراق والملفات المرفوعة والطلبات. لا يمكن التراجع عن ذلك. احفظ نسخة أولاً من "بياناتك" أعلاه إن أردت.')}
      </p>
      {!open ? (
        <button type="button" className="btn-soft w-full justify-center text-red-800" onClick={() => setOpen(true)}>
          <Trash2 size={18} aria-hidden="true" /> {L('Delete my account', 'حذف حسابي')}
        </button>
      ) : (
        <div className="space-y-2">
          <label className="block text-sm" htmlFor="delete-confirm">{L('Type DELETE to confirm', 'اكتب DELETE للتأكيد')}</label>
          <input id="delete-confirm" className="input w-full" dir="ltr" autoComplete="off" value={typed} onChange={(e) => setTyped(e.target.value)} />
          {error && <ErrorReport error={error} />}
          {error?.code === 'recent-sign-in' && (
            <button type="button" className="btn-soft w-full justify-center" onClick={() => signOutHere()}>
              <LogOut size={18} aria-hidden="true" /> {L('Sign out now', 'سجّل الخروج الآن')}
            </button>
          )}
          <div className="flex gap-2">
            <button type="button" className="btn-soft flex-1" onClick={() => { setOpen(false); setTyped(''); setError(null); }} disabled={busy}>{L('Cancel', 'إلغاء')}</button>
            <button type="button" className="btn-primary flex-1 bg-red-700 hover:bg-red-800" onClick={run} disabled={busy || typed.trim() !== 'DELETE'}>
              {busy ? L('Deleting…', 'جارٍ الحذف…') : L('Delete forever', 'احذف نهائياً')}
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
