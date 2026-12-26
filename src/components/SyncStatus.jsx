// Where the person's work is right now: only on this device, on its way to the
// account, saved there, or waiting for a connection. Shown as a small pill in
// every page header, as one line under the paper, and as a nudge to sign in
// when work exists only on this device.
import { useEffect, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { CircleCheck, CloudOff, HardDrive, TriangleAlert, X } from 'lucide-react';
import { setStore, useStore } from '../lib/store.js';
import { syncKind } from '../lib/syncKind.js';

const L2 = (arabic) => (en, ar) => (arabic ? ar : en);

function useOnline() {
  const [on, setOn] = useState(() => typeof navigator === 'undefined' || navigator.onLine !== false);
  useEffect(() => {
    const up = () => setOn(true);
    const down = () => setOn(false);
    window.addEventListener('online', up);
    window.addEventListener('offline', down);
    return () => { window.removeEventListener('online', up); window.removeEventListener('offline', down); };
  }, []);
  return on;
}

// "2 min ago" needs to move on its own.
function useTick(ms = 30_000) {
  const [, set] = useState(0);
  useEffect(() => { const t = setInterval(() => set((x) => x + 1), ms); return () => clearInterval(t); }, [ms]);
}

export function useSyncStatus() {
  const [account] = useStore('account', null);
  const [cloud] = useStore('cloud', {});
  const [syncState] = useStore('syncState', {});
  const [trouble] = useStore('saveTrouble', null);
  const online = useOnline();
  useTick();
  const waiting = Object.values(syncState || {}).filter((s) => s?.dirty).length;
  return { kind: syncKind({ account, cloud: cloud || {}, waiting, online, trouble }), waiting, lastSync: cloud?.lastSync, error: cloud?.error || cloud?.note || '' };
}

function ago(t, L) {
  if (!t) return '';
  const m = Math.round((Date.now() - t) / 60000);
  if (m < 1) return L('just now', 'الآن');
  if (m < 60) return L(`${m} min ago`, `قبل ${m} دقيقة`);
  const h = Math.round(m / 60);
  if (h < 24) return L(`${h} h ago`, `قبل ${h} ساعة`);
  return new Date(t).toLocaleDateString();
}

const SAVED = { Icon: CircleCheck, cls: 'bg-emerald-50 text-emerald-800 ring-emerald-200', en: 'Saved', ar: 'محفوظ' };
const LOOK = {
  local: { Icon: HardDrive, cls: 'bg-amber-50 text-amber-900 ring-amber-200', en: 'This device only', ar: 'على هذا الجهاز فقط', short: 'Device only', shortAr: 'الجهاز فقط' },
  saved: SAVED,
  both: SAVED,
  offline: { Icon: CloudOff, cls: 'bg-slate-100 text-slate-700 ring-slate-200', en: 'Saved, offline', ar: 'محفوظ، غير متصل' },
  error: { Icon: TriangleAlert, cls: 'bg-amber-50 text-amber-900 ring-amber-200', en: 'Not in your account', ar: 'ليس في حسابك' },
  full: { Icon: TriangleAlert, cls: 'bg-red-50 text-red-800 ring-red-200', en: 'Storage is full', ar: 'الذاكرة ممتلئة' },
};

/** The full sentence for a status, used as the pill's tooltip and under the paper. */
export function syncSentence({ kind, lastSync, error }, L) {
  switch (kind) {
    case 'local': return L('Saved on this device only. Sign in to keep it in your account and open it on your other devices.', 'محفوظ على هذا الجهاز فقط. سجّل الدخول لحفظه في حسابك وفتحه على أجهزتك الأخرى.');
    case 'full': return L('This device has no space left, so your last change could not be saved. Free some space, then make the change again.', 'لا مساحة متبقية على هذا الجهاز، فلم يُحفظ آخر تعديل. أخلِ بعض المساحة ثم أعد التعديل.');
    case 'saved': return L('Saved on this device. It goes to your account by itself every half minute.', 'محفوظ على هذا الجهاز، ويُرفع إلى حسابك تلقائيًا كل نصف دقيقة.');
    case 'both': return L(`Saved on this device and in your account (${ago(lastSync, L)}).`, `محفوظ على هذا الجهاز وفي حسابك (${ago(lastSync, L)}).`);
    case 'offline': return L('Offline. Your work is saved on this device and goes to your account when you are back online.', 'غير متصل. عملك محفوظ على هذا الجهاز ويُرفع إلى حسابك عند عودة الاتصال.');
    default: return L(`Saved on this device, but not in your account yet. ${error}`, `محفوظ على هذا الجهاز، لكن ليس في حسابك بعد. ${error}`);
  }
}

/** Small pill for page headers. Taps through to sign in or to the account settings. */
export function SyncPill({ className = '', compact = false, quiet = false }) {
  const [settings] = useStore('settings', {});
  const L = L2(settings.lang === 'ar');
  const status = useSyncStatus();
  const look = LOOK[status.kind];
  const { Icon } = look;
  // On a page with little room it speaks only when something is wrong; "this device only" is in the menu and the sign-in card there.
  if (quiet && ['saved', 'both', 'local'].includes(status.kind)) return null;
  const sentence = syncSentence(status, L);
  return (
    <Link
      to={status.kind === 'local' ? '/signin' : '/settings'}
      title={sentence}
      aria-label={sentence}
      className={`inline-flex min-h-[32px] shrink-0 items-center gap-1.5 rounded-full px-2.5 text-[12px] font-semibold leading-4 ring-1 ${look.cls} ${className}`}
    >
      <Icon size={14} aria-hidden="true" />
      {/* Always a word beside the icon: a bare yellow triangle said nothing on a phone (owner's test, 2026-12-16). */}
      <span className="whitespace-nowrap">{compact ? L(look.short || look.en, look.shortAr || look.ar) : L(look.en, look.ar)}</span>
    </Link>
  );
}

/** One line for under the paper or a project: where this work is saved right now. */
export function SyncNote({ className = '' }) {
  const [settings] = useStore('settings', {});
  const L = L2(settings.lang === 'ar');
  const status = useSyncStatus();
  const { Icon } = LOOK[status.kind];
  return (
    <p className={`muted flex items-start gap-1.5 text-[12px] leading-4 ${className}`}>
      <Icon size={13} className="mt-[1px] shrink-0" aria-hidden="true" />
      <span>
        {syncSentence(status, L)}
        {status.kind === 'local' && <> <Link to="/signin" className="font-semibold text-brand-800 underline">{L('Sign in', 'سجّل الدخول')}</Link></>}
        {status.kind === 'error' && <> <Link to="/settings" className="font-semibold text-brand-800 underline">{L('Open settings', 'افتح الإعدادات')}</Link></>}
      </span>
    </p>
  );
}

const SNOOZE_DAYS = 7;

/**
 * A card that asks someone with work only on this device to sign in, so a lost
 * phone or a cleared browser does not take their thesis with it. "Later" hides
 * it for a week.
 */
export function SignInNudge({ className = '' }) {
  const [settings] = useStore('settings', {});
  const [account] = useStore('account', null);
  const [projects] = useStore('projects', []);
  const [snooze] = useStore('signInNudgeUntil', 0);
  const { pathname } = useLocation();
  const L = L2(settings.lang === 'ar');
  if (account?.uid || !(projects || []).length || Date.now() < (snooze || 0) || pathname === '/signin') return null;
  const phone = typeof window !== 'undefined' && window.Capacitor?.isNativePlatform?.();
  return (
    <section className={`relative rounded-[18px] border border-amber-200 bg-amber-50 p-4 text-amber-900 ${className}`} aria-labelledby="nudge-title">
      <button
        type="button"
        onClick={() => setStore('signInNudgeUntil', Date.now() + SNOOZE_DAYS * 86400_000)}
        aria-label={L('Remind me later', 'ذكّرني لاحقًا')}
        className="absolute end-2 top-2 grid h-9 w-9 place-items-center rounded-full hover:bg-amber-100"
      >
        <X size={16} aria-hidden="true" />
      </button>
      <h2 id="nudge-title" className="flex items-center gap-2 pe-8 text-[15px] font-semibold leading-6">
        <HardDrive size={18} aria-hidden="true" /> {L('Your work is only on this device', 'عملك على هذا الجهاز فقط')}
      </h2>
      <p className="mt-1 text-[13px] leading-5">
        {phone
          ? L('If this phone is lost or the app is removed, your projects go with it. Sign in (free) to keep them safe and open them on the web too.', 'إذا ضاع هذا الهاتف أو حُذف التطبيق، تضيع مشاريعك معه. سجّل الدخول (مجانًا) لتبقى محفوظة وتفتحها من الويب أيضًا.')
          : L('If this browser’s data is cleared, your projects go with it. Sign in (free) to keep them safe and open them on your phone too.', 'إذا مُسحت بيانات هذا المتصفح، تضيع مشاريعك معها. سجّل الدخول (مجانًا) لتبقى محفوظة وتفتحها من هاتفك أيضًا.')}
      </p>
      <div className="mt-3 flex flex-wrap gap-2">
        <Link to="/signin" className="btn-primary min-h-[40px] px-4 text-[14px]">{L('Sign in to keep it safe', 'سجّل الدخول لحفظه')}</Link>
        <button type="button" className="btn-ghost min-h-[40px] px-3 text-[14px]" onClick={() => setStore('signInNudgeUntil', Date.now() + SNOOZE_DAYS * 86400_000)}>
          {L('Later', 'لاحقًا')}
        </button>
      </div>
    </section>
  );
}
