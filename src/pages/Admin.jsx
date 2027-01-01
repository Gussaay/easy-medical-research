import CompanionAccessAdmin from '../components/CompanionAccessAdmin.jsx';
import { lazy, Suspense, useEffect, useMemo, useState } from 'react';
const BookManagement=lazy(()=>import('../components/BookCourseManagement.jsx'));
import { Navigate } from 'react-router-dom';
import { Activity, Bug, Check, Database, Download, Gauge, Globe, Inbox, KeyRound, KeySquare, LayoutDashboard, Library, Loader2, RefreshCw, Search, ShieldCheck, Smartphone, TrendingDown, UserPlus, Users } from 'lucide-react';
import { Page, ErrorNote, Info, Sheet } from '../components/ui.jsx';
import { useStore } from '../lib/store.js';
import { tabFromUrl } from '../lib/modules.js';
import { useArabic } from '../lib/lang.js';
import { DEFAULT_ROLE_PERMISSIONS, PERMISSIONS, PERSONAL_PERMISSIONS, ROLES, assignableRoles, canManage, cleanOverrides, permissionsFor, roleLabel } from '../lib/permissions.js';
import { tierOf } from '../lib/licence.js';
import { summarizeAccounts } from '../lib/adminStats.js';
import { saveToDevice } from '../lib/saveFile.js';
import { DropOffTab, LimitsTab } from '../components/AdminInsights.jsx';
import AiUsageAdmin from '../components/AiUsageAdmin.jsx';
import { AiKeysTab } from '../components/AdminKeys.jsx';
import { AiUseTab } from '../components/AiUse.jsx';
import { ErrorsTab } from '../components/AdminErrors.jsx';
import { LibraryTab } from '../components/AdminLibrary.jsx';
import { RequestsTab } from '../components/AdminRequests.jsx';
import { SearchHealthTab } from '../components/AdminSearch.jsx';

// Admin, in the course monitor's shape: Overview, Users and roles,
// Permissions, Usage, Database. Only people whose role allows it see this
// page, and the Firestore rules check again on every change.
// To add a tab: add it here (with `need`, the permission that shows it) and
// one render line in Admin() below.
const TABS = [
  { id: 'overview', icon: LayoutDashboard, en: 'Overview', ar: 'نظرة عامة' },
  // what people asked the research services for: managers only (the rules check again)
  { id: 'requests', icon: Inbox, en: 'Requests', ar: 'الطلبات', roles: ['super_user', 'admin'] },
  { id:'companionaccess', icon:Library, en:'Book access', ar:'صلاحيات الكتاب', roles:['super_user','admin'] },
  { id:'bookcourse', icon:Library, en:'Book course', ar:'دورة الكتاب', roles:['super_user','admin'] },
  { id: 'users', icon: Users, en: 'Users', ar: 'المستخدمون' },
  { id: 'permissions', icon: KeyRound, en: 'Permissions', ar: 'الصلاحيات' },
  { id: 'usage', icon: Activity, en: 'Usage', ar: 'الاستخدام', need: 'viewUsage' },
  { id: 'dropoff', icon: TrendingDown, en: 'Drop-off', ar: 'التسرّب', need: 'viewUsage' },
  { id: 'limits', icon: Gauge, en: 'Limits', ar: 'الحدود' },
  // the shared AI keys: managers only (the server checks again)
  { id: 'aikeys', icon: KeySquare, en: 'AI keys', ar: 'مفاتيح الذكاء', roles: ['super_user', 'admin'] },
  // what the AI calls were spent on, and what to change: managers only
  { id: 'aiuse', icon: Activity, en: 'AI use', ar: 'استخدام الذكاء', roles: ['super_user', 'admin'] },
  // the rolled-up key, model and task usage, and the deterministic wins: the
  // owner only (the rules let only a super user read the aggregates)
  { id: 'aiusage', icon: Gauge, en: 'AI keys usage', ar: 'استخدام المفاتيح', roles: ['super_user'] },
  // how the library search is doing: managers only
  { id: 'search', icon: Search, en: 'Search', ar: 'البحث', roles: ['super_user', 'admin'] },
  // error reports sent by the app: super user only (the server checks again)
  { id: 'errors', icon: Bug, en: 'Errors', ar: 'الأخطاء', roles: ['super_user'] },
  // the research library: papers, types, topics, vectors (one read per visit)
  { id: 'library', icon: Library, en: 'Library', ar: 'المكتبة', roles: ['super_user', 'admin'] },
  { id: 'database', icon: Database, en: 'Database', ar: 'قاعدة البيانات', need: 'manageDatabase' },
];

const day = (t) => (t ? new Date(t).toLocaleDateString() : '—');

export default function Admin() {
  const arabic = useArabic();
  const L = (en, ar) => (arabic ? ar : en);
  const [account] = useStore('account', null);
  const [permTable] = useStore('permTable', null);
  const perms = permissionsFor(account, permTable);
  const [tab, setTab] = useState(() => tabFromUrl(['requests','bookcourse','companionaccess'], 'overview'));
  const [open, setOpen] = useState(null);
  const [users, setUsers] = useState(null);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');

  const cloud = () => import('../lib/cloud.js');
  const load = async () => {
    setBusy('load'); setError('');
    try { setUsers(await (await cloud()).listUsers()); } catch (e) { setError(e.message); }
    setBusy('');
  };
  useEffect(() => { if (perms.viewAdmin) load(); }, [perms.viewAdmin]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!account) return <Navigate to="/signin" replace />;
  if (!perms.viewAdmin) {
    return (
      <Page title={L('Admin', 'الإدارة')} back="/settings">
        <p className="card text-sm">{L('Your account does not have access to this page.', 'حسابك لا يملك صلاحية هذه الصفحة.')}</p>
      </Page>
    );
  }

  const change = async (user, patch) => {
    setBusy(user.uid); setError('');
    try {
      await (await cloud()).updateUser(user.uid, patch);
      setUsers(users.map((u) => (u.uid === user.uid ? { ...u, ...patch } : u)));
    } catch (e) { setError(e.message); }
    setBusy('');
  };

  return (
    <Page title={L('Admin', 'الإدارة')} back="/settings">
      <div className="flex flex-wrap gap-1.5 pb-1" role="tablist">
        {TABS.filter((t) => (!t.need || perms[t.need]) && (!t.roles || t.roles.includes(account.role))).map(({ id, icon: Icon, en, ar }) => (
          <button key={id} type="button" role="tab" aria-selected={tab === id} onClick={() => setTab(id)} className={`chip shrink-0 ${tab === id ? 'chip-on' : ''}`}>
            <Icon size={15} aria-hidden="true" /> {L(en, ar)}
          </button>
        ))}
        <button type="button" className="chip ms-auto shrink-0" onClick={load} aria-label={L('Refresh', 'تحديث')} disabled={busy === 'load'}>
          <RefreshCw size={15} className={busy === 'load' ? 'animate-spin' : ''} aria-hidden="true" />
        </button>
      </div>
      <ErrorNote error={error} />
      {!users && busy === 'load' && <p className="card flex items-center gap-2 text-sm"><Loader2 size={16} className="animate-spin" /> {L('Loading accounts…', 'جارٍ تحميل الحسابات…')}</p>}
      {users && tab === 'overview' && <OverviewTab L={L} arabic={arabic} users={users} onOpen={setOpen} onTab={setTab} />}
      {users && tab === 'users' && <UsersTab L={L} arabic={arabic} users={users} me={account} perms={perms} busy={busy} onChange={change} onOpen={setOpen} />}
      {tab === 'companionaccess' && ['super_user','admin'].includes(account.role) && <CompanionAccessAdmin/>}
      {tab === 'bookcourse' && ['super_user','admin'].includes(account.role) && <Suspense fallback={<p className="card">Loading course management…</p>}><BookManagement/></Suspense>}
      {tab === 'requests' && ['super_user', 'admin'].includes(account.role) && <RequestsTab L={L} arabic={arabic} />}
      {tab === 'permissions' && <PermissionsTab L={L} arabic={arabic} table={permTable} canEdit={perms.managePermissions} />}
      {users && tab === 'usage' && <UsageTab L={L} users={users} />}
      {tab === 'dropoff' && perms.viewUsage && <DropOffTab L={L} arabic={arabic} />}
      {tab === 'limits' && <LimitsTab L={L} canEdit={account.role === 'super_user'} />}
      {tab === 'aiusage' && <AiUsageAdmin L={L} />}
      {tab === 'aikeys' && ['super_user', 'admin'].includes(account.role) && <AiKeysTab L={L} />}
      {tab === 'aiuse' && ['super_user', 'admin'].includes(account.role) && <AiUseTab L={L} />}
      {tab === 'search' && ['super_user', 'admin'].includes(account.role) && <SearchHealthTab L={L} />}
      {tab === 'errors' && account.role === 'super_user' && <ErrorsTab L={L} />}
      {tab === 'library' && ['super_user', 'admin'].includes(account.role) && <LibraryTab L={L} arabic={arabic} />}
      {users && tab === 'database' && <DatabaseTab L={L} arabic={arabic} users={users} />}
      {open && (
        <UserSheet L={L} arabic={arabic} me={account} perms={perms} busy={busy}
          user={users?.find((u) => u.uid === open) || null} onClose={() => setOpen(null)} onChange={change} />
      )}
    </Page>
  );
}

function UsersTab({ L, arabic, users, me, perms, busy, onChange, onOpen }) {
  const [q, setQ] = useState('');
  const [role, setRole] = useState('all');
  const list = useMemo(() => users
    .filter((u) => role === 'all' || (u.role || 'user') === role)
    .filter((u) => `${u.name || ''} ${u.email || ''}`.toLowerCase().includes(q.trim().toLowerCase()))
    .sort((a, b) => (b.lastSeen || 0) - (a.lastSeen || 0)), [users, q, role]);
  const options = assignableRoles(me.role);
  return (
    <section className="space-y-2">
      <label className="relative block">
        <span className="sr-only">{L('Find a person', 'ابحث عن شخص')}</span>
        <Search size={17} className="pointer-events-none absolute start-3.5 top-1/2 -translate-y-1/2 text-slate-400" aria-hidden="true" />
        <input className="input !ps-10" type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={L('Name or email', 'الاسم أو البريد')} />
      </label>
      <div className="flex flex-wrap gap-1.5">
        {['all', ...ROLES.map((r) => r.id)].map((id) => (
          <button key={id} type="button" className={`chip !min-h-[32px] text-[13px] ${role === id ? 'chip-on' : ''}`} onClick={() => setRole(id)}>
            {id === 'all' ? L(`All ${users.length}`, `الكل ${users.length}`) : `${roleLabel(id, arabic)} ${users.filter((u) => (u.role || 'user') === id).length}`}
          </button>
        ))}
      </div>
      <ul className="overflow-hidden rounded-[18px] border border-line bg-card">
        {list.map((u, i) => {
          const editable = perms.manageUsers && canManage(me, { uid: u.uid, role: u.role || 'user' });
          return (
            <li key={u.uid} className={`space-y-2 px-3.5 py-3 ${i ? 'border-t border-line' : ''}`}>
              <div className="flex items-center gap-2">
                <button type="button" className="min-w-0 flex-1 text-start" onClick={() => onOpen(u.uid)}>
                  <span className="block truncate text-[15px] font-semibold text-brand-800">{u.name || u.email}{u.uid === me.uid ? L(' (you)', ' (أنت)') : ''}</span>
                  <span className="muted block truncate text-[12px]" dir="ltr">{u.email}</span>
                </button>
                <PlatformChip u={u} L={L} />
                {u.permissions && Object.keys(cleanOverrides(u.permissions)).length > 0 && <span className="rounded-full bg-brand-50 px-2 py-0.5 text-[12px] font-semibold text-brand-800">{L('Custom', 'مخصص')}</span>}
                {u.status === 'blocked' && <span className="rounded-full bg-red-50 px-2 py-0.5 text-[12px] font-semibold text-red-700">{L('Paused', 'موقوف')}</span>}
                {busy === u.uid && <Loader2 size={16} className="animate-spin" aria-hidden="true" />}
              </div>
              <div className="flex flex-wrap items-center gap-2 text-[13px]">
                {editable ? (
                  <select className="input !min-h-[38px] !w-auto !py-1 text-[14px]" value={u.role || 'user'} onChange={(e) => onChange(u, { role: e.target.value })} aria-label={L('Role', 'الدور')}>
                    {[...new Set([u.role || 'user', ...options])].map((id) => <option key={id} value={id} disabled={!options.includes(id)}>{roleLabel(id, arabic)}</option>)}
                  </select>
                ) : (
                  <span className="chip !min-h-[30px] !px-2.5">{roleLabel(u.role || 'user', arabic)}</span>
                )}
                {editable && (
                  <button type="button" className="btn-soft !min-h-[38px] px-3 text-[13px]" onClick={() => onChange(u, { status: u.status === 'blocked' ? 'active' : 'blocked' })}>
                    {u.status === 'blocked' ? L('Switch back on', 'أعد التفعيل') : L('Pause account', 'أوقف الحساب')}
                  </button>
                )}
                <span className="muted ms-auto">{L('Last seen', 'آخر ظهور')} {day(u.lastSeen)}</span>
              </div>
            </li>
          );
        })}
        {!list.length && <li className="muted px-3.5 py-4 text-sm">{L('No one matches.', 'لا أحد يطابق.')}</li>}
      </ul>
    </section>
  );
}

function PermissionsTab({ L, arabic, table, canEdit }) {
  const [draft, setDraft] = useState(() => Object.fromEntries(ROLES.map((r) => [r.id, { ...DEFAULT_ROLE_PERMISSIONS[r.id], ...(table?.[r.id] || {}) }])));
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const flip = (role, perm) => setDraft({ ...draft, [role]: { ...draft[role], [perm]: !draft[role][perm] } });
  const save = async () => {
    setBusy(true); setMsg('');
    try { await (await import('../lib/cloud.js')).savePermissionTable(draft); setMsg(L('Saved. It applies the next time each person opens the app.', 'حُفظ. يُطبَّق عند فتح كل شخص للتطبيق.')); } catch (e) { setMsg(e.message); }
    setBusy(false);
  };
  return (
    <section className="space-y-2">
      <p className="muted flex items-center gap-1 px-1 text-[13px]">
        {canEdit ? L('Tick what each role may do, then save.', 'حدّد ما يستطيعه كل دور ثم احفظ.') : L('Only a super user can change this table.', 'لا يعدّل هذا الجدول إلا المشرف العام.')}
        <Info title={L('Permissions', 'الصلاحيات')}>{L('A super user can always do everything, so the table can never lock everyone out. Pausing an account turns off everything that reaches the account; the person keeps their own device copy.', 'المشرف العام يستطيع كل شيء دائمًا، فلا يمكن أن يُغلق الجدول على الجميع. إيقاف الحساب يطفئ كل ما يصل إلى الحساب، ويبقى للشخص نسخة جهازه.')}</Info>
      </p>
      <div className="rounded-[18px] border border-line bg-card">
        <table className="w-full table-fixed text-[13px]">
          <thead>
            <tr className="border-b border-line text-start">
              <th className="px-3 py-2 text-start font-semibold">{L('Permission', 'الصلاحية')}</th>
              {ROLES.map((r) => <th key={r.id} className="px-2 py-2 text-center font-semibold">{roleLabel(r.id, arabic)}</th>)}
            </tr>
          </thead>
          <tbody>
            {PERMISSIONS.map((p, i) => (
              <tr key={p.id} className={i ? 'border-t border-line' : ''}>
                <td className="px-3 py-2">{L(p.en, p.ar)}</td>
                {ROLES.map((r) => {
                  const fixed = r.id === 'super_user';
                  const on = fixed || draft[r.id][p.id];
                  return (
                    <td key={r.id} className="px-2 py-1.5 text-center">
                      <button type="button" disabled={!canEdit || fixed} onClick={() => flip(r.id, p.id)} aria-pressed={on}
                        aria-label={`${roleLabel(r.id, arabic)}: ${L(p.en, p.ar)}`}
                        className={`inline-grid h-8 w-8 place-items-center rounded-[9px] border ${on ? 'border-brand-600 bg-brand-600 text-white' : 'border-line bg-paper text-transparent'} disabled:opacity-60`}>
                        <Check size={16} aria-hidden="true" />
                      </button>
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {canEdit && <button type="button" className="btn-primary w-full justify-center" disabled={busy} onClick={save}>{busy ? <Loader2 size={17} className="animate-spin" /> : <Check size={17} />} {L('Save the table', 'احفظ الجدول')}</button>}
      {msg && <p className="rounded-2xl bg-brand-50 p-3 text-sm font-semibold text-brand-900">{msg}</p>}
    </section>
  );
}

function UsageTab({ L, users }) {
  const rows = [...users].sort((a, b) => (b.usage?.aiCalls || 0) - (a.usage?.aiCalls || 0));
  const total = rows.reduce((s, u) => s + (u.usage?.aiCalls || 0), 0);
  const month = Date.now() - 30 * 864e5;
  const active = users.filter((u) => (u.lastSeen || 0) > month).length;
  return (
    <section className="space-y-2">
      <div className="grid grid-cols-3 gap-2">
        {[[L('Accounts', 'الحسابات'), users.length], [L('Active this month', 'نشط هذا الشهر'), active], [L('AI answers', 'إجابات الذكاء'), total], [L('Reference checks', 'فحوص المراجع'), rows.reduce((n, u) => n + (u.usage?.refChecks || 0), 0)], [L('Originality checks', 'فحوص الأصالة'), rows.reduce((n, u) => n + (u.usage?.originality || 0), 0)], [L('Full reviews', 'مراجعات كاملة'), rows.reduce((n, u) => n + (u.usage?.fullReview || 0), 0)]].map(([label, n]) => (
          <div key={label} className="card !p-3 text-center"><p className="tabular text-[22px] font-bold">{n}</p><p className="muted text-[12px] leading-4">{label}</p></div>
        ))}
      </div>
      <div className="rounded-[18px] border border-line bg-card">
        <table className="w-full table-fixed text-[13px]">
          <thead><tr className="border-b border-line"><th className="px-3 py-2 text-start">{L('Person', 'الشخص')}</th><th className="px-2 py-2 text-end">{L('AI answers', 'إجابات')}</th><th className="px-2 py-2 text-start">{L('Last AI use', 'آخر استخدام')}</th><th className="px-2 py-2 text-start">{L('Joined', 'انضم')}</th></tr></thead>
          <tbody>
            {rows.map((u, i) => (
              <tr key={u.uid} className={i ? 'border-t border-line' : ''}>
                <td className="max-w-[180px] truncate px-3 py-2">{u.name || u.email}</td>
                <td className="tabular px-2 py-2 text-end font-semibold">{u.usage?.aiCalls || 0}</td>
                <td className="px-2 py-2">{day(u.usage?.lastAi)}{u.usage?.lastProvider ? ` · ${u.usage.lastProvider}` : ''}</td>
                <td className="px-2 py-2">{day(u.createdAt)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="muted px-1 text-[12px]">{L('Counts start from the day sign-in went live. AI runs on each person’s own key.', 'تبدأ العدّات من يوم تفعيل تسجيل الدخول. الذكاء الاصطناعي يعمل بمفتاح كل شخص.')}</p>
    </section>
  );
}

function DatabaseTab({ L, arabic, users }) {
  const [config, setConfig] = useState(null);
  const [error, setError] = useState('');
  useEffect(() => { import('../lib/cloud.js').then((m) => m.readConfig()).then(setConfig).catch((e) => setError(e.message)); }, []);
  const csv = async () => {
    const esc = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const lines = [['name', 'email', 'role', 'status', 'joined', 'last seen', 'ai answers'].join(','),
      ...users.map((u) => [u.name, u.email, u.role || 'user', u.status || 'active', day(u.createdAt), day(u.lastSeen), u.usage?.aiCalls || 0].map(esc).join(','))];
    await saveToDevice(new Blob([lines.join('\n')], { type: 'text/csv' }), `easy-research-users-${new Date().toISOString().slice(0, 10)}.csv`);
  };
  const backupConfig = async () => {
    await saveToDevice(new Blob([JSON.stringify(config || {}, null, 1)], { type: 'application/json' }), `easy-research-config-${new Date().toISOString().slice(0, 10)}.json`);
  };
  const collections = [
    { name: 'users', what: L('One profile per account: name, email, role, status, usage', 'ملف لكل حساب: الاسم والبريد والدور والحالة والاستخدام'), count: users.length },
    { name: 'users/…/private', what: L('Each person’s AI keys. Only that person can read them, admins cannot.', 'مفاتيح كل شخص. لا يقرؤها إلا صاحبها، ولا المديرون.'), count: null },
    { name: 'users/…/store', what: L('Each person’s projects and library. Only that person can read them.', 'مشاريع كل شخص ومكتبته. لا يقرؤها إلا صاحبها.'), count: null },
    { name: 'config', what: L('Settings for everyone, such as the permission table', 'إعدادات عامة مثل جدول الصلاحيات'), count: config ? Object.keys(config).length : null },
  ];
  return (
    <section className="space-y-2">
      <ErrorNote error={error} />
      <ul className="overflow-hidden rounded-[18px] border border-line bg-card">
        {collections.map((c, i) => (
          <li key={c.name} className={`flex items-start gap-3 px-3.5 py-3 ${i ? 'border-t border-line' : ''}`}>
            <Database size={18} className="mt-0.5 shrink-0 text-brand-700" aria-hidden="true" />
            <span className="min-w-0 flex-1"><span className="block font-mono text-[13px] font-semibold" dir="ltr">{c.name}</span><span className="muted block text-[13px] leading-5">{c.what}</span></span>
            {c.count != null && <span className="tabular shrink-0 text-[15px] font-bold">{c.count}</span>}
          </li>
        ))}
      </ul>
      <div className="grid grid-cols-2 gap-2">
        <button type="button" className="btn-soft justify-center" onClick={csv}><Download size={17} aria-hidden="true" /> {L('Accounts as CSV', 'الحسابات CSV')}</button>
        <button type="button" className="btn-soft justify-center" disabled={!config} onClick={backupConfig}><Download size={17} aria-hidden="true" /> {L('Back up settings', 'انسخ الإعدادات')}</button>
      </div>
      <p className="muted flex items-start gap-2 px-1 text-[12px] leading-5">
        <ShieldCheck size={15} className="mt-0.5 shrink-0" aria-hidden="true" />
        {arabic ? 'الحذف الكامل لحساب يتم من لوحة Firebase، حتى لا يُحذف شيء بضغطة خاطئة.' : 'Deleting an account for good is done in the Firebase console, so nothing is lost to a wrong tap here.'}
      </p>
    </section>
  );
}

function PlatformChip({ u, L }) {
  if (!u.platform) return null;
  const Icon = u.platform === 'android' ? Smartphone : Globe;
  return (
    <span className="muted inline-flex shrink-0 items-center gap-1 text-[12px]" title={u.appVersion ? `v${u.appVersion}` : ''}>
      <Icon size={14} aria-hidden="true" /> {u.platform === 'android' ? L('App', 'التطبيق') : L('Web', 'الويب')}
    </span>
  );
}

function Tile({ label, value, sub, tone = 'text-brand-800', onClick }) {
  const Tag = onClick ? 'button' : 'div';
  return (
    <Tag type={onClick ? 'button' : undefined} onClick={onClick} className="card !p-3 text-start">
      <p className={`text-[12px] font-semibold leading-4 ${tone}`}>{label}</p>
      <p className="tabular mt-1 text-[24px] font-bold leading-7">{value}</p>
      {sub && <p className="muted text-[12px] leading-4">{sub}</p>}
    </Tag>
  );
}

function Bars({ title, rows }) {
  const max = Math.max(1, ...rows.map((r) => r.value));
  return (
    <div className="card !p-3">
      <h3 className="mb-2 text-[14px] font-semibold">{title}</h3>
      {!rows.length ? <p className="muted text-[13px]">—</p> : (
        <ul className="space-y-1.5">
          {rows.map((r) => (
            <li key={r.key} className="grid grid-cols-[7rem_1fr_2.5rem] items-center gap-2 text-[13px]">
              <span className="truncate" title={r.label}>{r.label}</span>
              <span className="h-2.5 rounded-full bg-surface-wash"><span className="block h-2.5 rounded-full bg-brand-600" style={{ width: `${(r.value / max) * 100}%` }} /></span>
              <span className="tabular text-end font-semibold">{r.value}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

// Sign-ups per day for the last 30 days, as thin columns.
function SignupChart({ L, days }) {
  const max = Math.max(1, ...days.map((d) => d.count));
  const total = days.reduce((s, d) => s + d.count, 0);
  return (
    <div className="card !p-3">
      <h3 className="mb-2 flex items-center gap-2 text-[14px] font-semibold"><UserPlus size={16} className="text-brand-700" aria-hidden="true" /> {L(`New accounts, last 30 days: ${total}`, `حسابات جديدة آخر 30 يومًا: ${total}`)}</h3>
      <div className="flex h-24 items-end gap-[3px]" dir="ltr" role="img" aria-label={L(`${total} new accounts in 30 days`, `${total} حسابًا جديدًا في 30 يومًا`)}>
        {days.map((d) => (
          <span key={d.day} title={`${d.day}: ${d.count}`} className={`flex-1 rounded-t-[3px] ${d.count ? 'bg-brand-600' : 'bg-surface-wash'}`}
            style={{ height: `${d.count ? Math.max(8, (d.count / max) * 100) : 4}%` }} />
        ))}
      </div>
      <div className="muted mt-1 flex justify-between text-[11px]" dir="ltr"><span>{days[0]?.day.slice(5)}</span><span>{days[days.length - 1]?.day.slice(5)}</span></div>
    </div>
  );
}

function OverviewTab({ L, arabic, users, onOpen, onTab }) {
  const s = useMemo(() => summarizeAccounts(users), [users]);
  return (
    <section className="space-y-2">
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
        <Tile label={L('Accounts', 'الحسابات')} value={s.total} onClick={() => onTab('users')} />
        <Tile label={L('New this week', 'جديد هذا الأسبوع')} value={s.newWeek} sub={L(`${s.newMonth} this month`, `${s.newMonth} هذا الشهر`)} />
        <Tile label={L('Active today', 'نشط اليوم')} value={s.activeDay} />
        <Tile label={L('Active this week', 'نشط هذا الأسبوع')} value={s.activeWeek} sub={L(`${s.activeMonth} this month`, `${s.activeMonth} هذا الشهر`)} />
        <Tile label={L('AI answers', 'إجابات الذكاء')} value={s.aiCalls} sub={L(`${s.aiUsers} people used AI`, `${s.aiUsers} استخدموا الذكاء`)} />
        <Tile label={L('Paused', 'موقوف')} value={s.paused} tone={s.paused ? 'text-red-700' : 'text-brand-800'} />
      </div>
      <SignupChart L={L} days={s.signupDays} />
      <div className="grid gap-2 sm:grid-cols-2">
        <Bars title={L('Roles', 'الأدوار')} rows={s.roles.map((r) => ({ key: r.id, label: roleLabel(r.id, arabic), value: r.count }))} />
        <Bars title={L('Where they last opened it', 'آخر مكان فُتح منه')} rows={[
          { key: 'android', label: L('Android app', 'تطبيق أندرويد'), value: s.platforms.android },
          { key: 'web', label: L('Web', 'الويب'), value: s.platforms.web },
          { key: 'unknown', label: L('Not recorded yet', 'لم يُسجَّل بعد'), value: s.platforms.unknown },
        ].filter((r) => r.value)} />
      </div>
      {s.versions.length > 0 && (
        <Bars title={L('App versions in use', 'إصدارات التطبيق المستخدمة')} rows={s.versions.map((v) => ({ key: v.version, label: `v${v.version}`, value: v.count }))} />
      )}
      <div className="card !p-0">
        <h3 className="px-3.5 pb-1 pt-3 text-[14px] font-semibold">{L('Newest accounts', 'أحدث الحسابات')}</h3>
        <ul>
          {s.newest.map((u) => (
            <li key={u.uid} className="border-t border-line first:border-t-0">
              <button type="button" className="flex w-full items-center gap-2 px-3.5 py-2.5 text-start" onClick={() => onOpen(u.uid)}>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[14px] font-semibold">{u.name || u.email}</span>
                  <span className="muted block truncate text-[12px]" dir="ltr">{u.email}</span>
                </span>
                <span className="muted shrink-0 text-[12px]">{day(u.createdAt)}</span>
              </button>
            </li>
          ))}
          {!s.newest.length && <li className="muted px-3.5 py-3 text-sm">{L('No accounts yet.', 'لا حسابات بعد.')}</li>}
        </ul>
      </div>
    </section>
  );
}

// One person: their details, role, pause, and (for a super user) their own permissions.
function UserSheet({ L, arabic, me, perms, busy, user, onClose, onChange }) {
  const [permTable] = useStore('permTable', null);
  const [draft, setDraft] = useState(() => cleanOverrides(user?.permissions));
  useEffect(() => { setDraft(cleanOverrides(user?.permissions)); }, [user?.uid]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!user) return null;
  const editable = perms.manageUsers && canManage(me, { uid: user.uid, role: user.role || 'user' });
  const custom = me.role === 'super_user' && user.uid !== me.uid && (user.role || 'user') !== 'super_user';
  const options = assignableRoles(me.role);
  const roleSet = permissionsFor({ role: user.role || 'user' }, permTable);
  const when = (t) => (t ? new Date(t).toLocaleString() : '—');
  const rows = [
    [L('Email', 'البريد'), <span dir="ltr">{user.email}</span>],
    [L('Tier', 'الباقة'), tierOf({ account: user }).unlimited ? L('Paid (unlimited)', 'مدفوع (بلا حد)') : L('Free (limited)', 'مجاني (محدود)')],
    [L('Role', 'الدور'), roleLabel(user.role || 'user', arabic)],
    [L('Status', 'الحالة'), user.status === 'blocked' ? L('Paused', 'موقوف') : L('Active', 'نشط')],
    [L('Joined', 'انضم'), when(user.createdAt)],
    [L('Last seen', 'آخر ظهور'), when(user.lastSeen)],
    [L('Last opened on', 'آخر فتح من'), user.platform ? `${user.platform === 'android' ? L('Android app', 'تطبيق أندرويد') : L('Web', 'الويب')}${user.appVersion ? ` · v${user.appVersion}` : ''}` : '—'],
    [L('AI answers', 'إجابات الذكاء'), `${user.usage?.aiCalls || 0}${user.usage?.lastAi ? ` · ${L('last', 'آخرها')} ${day(user.usage.lastAi)}` : ''}${user.usage?.lastProvider ? ` · ${user.usage.lastProvider}` : ''}`],
  ];
  const saveCustom = () => onChange(user, { permissions: cleanOverrides(draft) });
  const changed = JSON.stringify(cleanOverrides(draft)) !== JSON.stringify(cleanOverrides(user.permissions));
  return (
    <Sheet open onClose={onClose} title={user.name || user.email}>
      <dl className="divide-y divide-line rounded-[14px] border border-line text-[14px]">
        {rows.map(([k, v]) => (
          <div key={k} className="flex gap-3 px-3 py-2">
            <dt className="muted w-28 shrink-0">{k}</dt>
            <dd className="min-w-0 flex-1 [overflow-wrap:anywhere]">{v}</dd>
          </div>
        ))}
      </dl>
      {editable && (
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <select className="input !min-h-[40px] !w-auto !py-1 text-[14px]" value={user.role || 'user'} onChange={(e) => onChange(user, { role: e.target.value })} aria-label={L('Role', 'الدور')}>
            {[...new Set([user.role || 'user', ...options])].map((id) => <option key={id} value={id} disabled={!options.includes(id)}>{roleLabel(id, arabic)}</option>)}
          </select>
          <button type="button" className="btn-soft !min-h-[40px] px-3 text-[13px]" onClick={() => onChange(user, { status: user.status === 'blocked' ? 'active' : 'blocked' })}>
            {user.status === 'blocked' ? L('Switch back on', 'أعد التفعيل') : L('Pause account', 'أوقف الحساب')}
          </button>
          {busy === user.uid && <Loader2 size={16} className="animate-spin" aria-hidden="true" />}
        </div>
      )}
      {custom && (
        <div className="mt-3 flex flex-wrap items-center gap-2 rounded-[14px] border border-line p-3">
          <span className="min-w-0 flex-1 text-[14px]">
            <span className="font-semibold">{L('Tier', 'الباقة')}</span>
            <span className="muted block text-[12px] leading-5">{L('Paid is unlimited: no daily allowance and no monthly free checks. The price and the way to pay are not built yet, so this is set by hand.', 'المدفوع بلا حد: لا حد يومي ولا فحوص مجانية شهرية. السعر وطريقة الدفع لم يُبنيَا بعد، لذا يُضبط يدويًا.')}</span>
          </span>
          <select className="input !min-h-[40px] !w-auto !py-1 text-[14px]" value={tierOf({ account: user }).unlimited ? 'paid' : 'free'}
            onChange={(e) => onChange(user, { plan: e.target.value })} aria-label={L('Tier', 'الباقة')}>
            <option value="free">{L('Free (limited)', 'مجاني (محدود)')}</option>
            <option value="paid">{L('Paid (unlimited)', 'مدفوع (بلا حد)')}</option>
          </select>
          {tierOf({account:user}).unlimited&&<label className="block text-sm font-medium mt-2">{L('Subscription valid until (optional)','انتهاء الاشتراك (اختياري)')}<input aria-label={L('Subscription valid until','انتهاء الاشتراك')} className="input mt-1" type="date" value={user.subscriptionUntil?new Date(user.subscriptionUntil-1).toISOString().slice(0,10):''} disabled={busy===user.uid} onChange={e=>onChange(user,{subscriptionUntil:e.target.value?Date.parse(e.target.value+'T00:00:00Z')+86400000:null})}/></label>}

        </div>
      )}
      {custom && (
        <div className="mt-4 space-y-2">
          <h3 className="flex items-center gap-1 text-[15px] font-semibold">
            {L('This person’s permissions', 'صلاحيات هذا الشخص')}
            <Info title={L('Personal permissions', 'صلاحيات شخصية')}>{L('By default a person gets what their role allows. Here you can switch one thing on or off for this person only. Admin powers always follow the role.', 'يحصل الشخص افتراضيًا على ما يسمح به دوره. هنا تستطيع تشغيل أو إيقاف أمر لهذا الشخص وحده. صلاحيات الإدارة تتبع الدور دائمًا.')}</Info>
          </h3>
          <ul className="divide-y divide-line rounded-[14px] border border-line">
            {PERMISSIONS.filter((p) => PERSONAL_PERMISSIONS.includes(p.id)).map((p) => {
              const value = draft[p.id];
              const set = (v) => { const next = { ...draft }; if (v === undefined) delete next[p.id]; else next[p.id] = v; setDraft(next); };
              return (
                <li key={p.id} className="flex flex-wrap items-center gap-2 px-3 py-2 text-[14px]">
                  <span className="min-w-0 flex-1">{L(p.en, p.ar)}</span>
                  <select className="input !min-h-[36px] !w-auto !py-0.5 text-[13px]" value={value === undefined ? 'role' : value ? 'on' : 'off'}
                    onChange={(e) => set(e.target.value === 'role' ? undefined : e.target.value === 'on')} aria-label={L(p.en, p.ar)}>
                    <option value="role">{L(`As role (${roleSet[p.id] ? 'on' : 'off'})`, `حسب الدور (${roleSet[p.id] ? 'مفعّل' : 'متوقف'})`)}</option>
                    <option value="on">{L('On', 'مفعّل')}</option>
                    <option value="off">{L('Off', 'متوقف')}</option>
                  </select>
                </li>
              );
            })}
          </ul>
          <button type="button" className="btn-primary w-full justify-center" disabled={!changed || busy === user.uid} onClick={saveCustom}>
            <Check size={17} aria-hidden="true" /> {L('Save this person’s permissions', 'احفظ صلاحيات هذا الشخص')}
          </button>
        </div>
      )}
    </Sheet>
  );
}

