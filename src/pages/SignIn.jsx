import { useEffect, useState } from 'react';
import { Link, Navigate } from 'react-router-dom';
import { BookOpenCheck, Languages, Loader2, Lock, Mail, User } from 'lucide-react';
import Logo from '../components/Logo.jsx';
import BrandLockup from '../components/BrandLockup.jsx';
import { ErrorNote } from '../components/ui.jsx';
import { ENGLISH_ONLY, useStore } from '../lib/store.js';
import { useArabic } from '../lib/lang.js';
import { resetPassword, signIn, signInWithGoogle, signUp, startCloud } from '../lib/cloud.js';

// Google works on the app's own web address (Firebase's window) and in the
// Android app (the phone's account picker, lib/cloud.js). In a preview it is
// hidden, and email works everywhere.
const googleWorks = () => {
  if (typeof window === 'undefined') return false;
  if (window.Capacitor?.isNativePlatform?.()) return true;
  if (window.self !== window.top) return false;
  return /^(easy-medical-research\.(web\.app|firebaseapp\.com)|localhost)$/.test(window.location.hostname);
};

/**
 * The first page of the app. Nothing else opens until the person signs in
 * (App.jsx shows this page in place of any other). Once they are in, the page
 * they were trying to open appears, so a shared link still works.
 */
export default function SignIn() {
  const arabic = useArabic();
  const L = (en, ar) => (arabic ? ar : en);
  const [account] = useStore('account', null);
  const [cloud] = useStore('cloud', {});
  const [settings, setSettings] = useStore('settings', {});
  const [mode, setMode] = useState('in');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [note, setNote] = useState('');

  useEffect(() => { startCloud(); }, []);
  if (account?.uid) return <Navigate to="/" replace />;

  const run = async (what, fn) => {
    setBusy(what); setError(''); setNote('');
    try { await fn(); } catch (e) { setError(e.message); }
    setBusy('');
  };

  const submit = (e) => {
    e.preventDefault();
    if (mode === 'reset') {
      run('reset', async () => { await resetPassword(email); setNote(L('If this email has an account, a reset link is on its way.', 'إن كان لهذا البريد حساب، فرابط إعادة التعيين في الطريق إليك.')); });
    } else if (mode === 'up') {
      run('up', () => signUp(email, password, name));
    } else {
      run('in', () => signIn(email, password));
    }
  };

  const title = mode === 'up' ? L('Create your account', 'أنشئ حسابك') : mode === 'reset' ? L('Reset your password', 'أعد تعيين كلمة المرور') : L('Sign in to continue', 'سجّل الدخول للمتابعة');
  const offline = typeof navigator !== 'undefined' && navigator.onLine === false;

  return (
    <main className="pt-safe pb-safe mx-auto flex min-h-screen max-w-md flex-col px-5">
      <div className="flex justify-end pt-3">
        {!ENGLISH_ONLY && <button type="button" className="chip !min-h-[36px] text-[13px]" onClick={() => setSettings({ ...settings, lang: arabic ? 'en' : 'ar' })}>
          <Languages size={15} aria-hidden="true" /> {arabic ? 'English' : 'العربية'}
        </button>}
      </div>

      <div className="flex flex-col items-center pb-6 pt-6 text-center">
        <Logo size={72} />
        <BrandLockup nameTag="h1" nameClass="mt-3 text-[25px] font-bold leading-8 text-ink" underClass="text-[18px] font-semibold leading-7 text-ink" />
        <p className="muted mt-1 max-w-xs text-[14px] leading-6">
          {L('Your projects, library and AI keys, on every phone and computer you sign in on.', 'مشاريعك ومكتبتك ومفاتيحك، على كل هاتف وحاسوب تسجّل الدخول منه.')}
        </p>
      </div>

      <section className="space-y-3">
        <h2 className="text-[18px] font-semibold">{title}</h2>
        {offline && <p className="er-banner er-banner-danger">{L('You are offline. Connect to the internet to sign in the first time.', 'أنت غير متصل. اتصل بالإنترنت لتسجيل الدخول أول مرة.')}</p>}
        <ErrorNote error={error || (cloud.state === 'off' ? cloud.error : '')} />
        {note && <p className="rounded-2xl bg-brand-50 p-3.5 text-sm font-semibold text-brand-900">{note}</p>}

        <form onSubmit={submit} className="card space-y-3">
          {mode === 'up' && (
            <label className="relative block">
              <span className="sr-only">{L('Your name', 'اسمك')}</span>
              <User size={18} className="pointer-events-none absolute start-3.5 top-1/2 -translate-y-1/2 text-slate-400" aria-hidden="true" />
              <input className="input !ps-10" value={name} onChange={(e) => setName(e.target.value)} placeholder={L('Your name', 'اسمك')} autoComplete="name" dir="auto" />
            </label>
          )}
          <label className="relative block">
            <span className="sr-only">{L('Email', 'البريد الإلكتروني')}</span>
            <Mail size={18} className="pointer-events-none absolute start-3.5 top-1/2 -translate-y-1/2 text-slate-400" aria-hidden="true" />
            <input className="input !ps-10" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder={L('Email', 'البريد الإلكتروني')} autoComplete="email" dir="ltr" />
          </label>
          {mode !== 'reset' && (
            <label className="relative block">
              <span className="sr-only">{L('Password', 'كلمة المرور')}</span>
              <Lock size={18} className="pointer-events-none absolute start-3.5 top-1/2 -translate-y-1/2 text-slate-400" aria-hidden="true" />
              <input className="input !ps-10" type="password" required minLength={6} value={password} onChange={(e) => setPassword(e.target.value)}
                placeholder={L('Password (6 or more characters)', 'كلمة المرور (6 أحرف أو أكثر)')} autoComplete={mode === 'up' ? 'new-password' : 'current-password'} dir="ltr" />
            </label>
          )}
          <button type="submit" className="btn-primary min-h-[50px] w-full" disabled={Boolean(busy) || !email.trim() || (mode !== 'reset' && password.length < 6)}>
            {busy && busy !== 'google' && <Loader2 size={18} className="animate-spin" aria-hidden="true" />}
            {mode === 'up' ? L('Create account', 'أنشئ الحساب') : mode === 'reset' ? L('Send reset link', 'أرسل رابط إعادة التعيين') : L('Sign in', 'دخول')}
          </button>
          <div className="flex flex-wrap justify-between gap-2 text-[14px] font-semibold text-brand-800">
            {mode === 'in' ? (
              <>
                <button type="button" className="underline" onClick={() => setMode('up')}>{L('New here? Create an account', 'جديد؟ أنشئ حسابًا')}</button>
                <button type="button" className="underline" onClick={() => setMode('reset')}>{L('Forgot password', 'نسيت كلمة المرور')}</button>
              </>
            ) : (
              <button type="button" className="underline" onClick={() => setMode('in')}>{L('I already have an account', 'لدي حساب بالفعل')}</button>
            )}
          </div>
        </form>

        {googleWorks() && mode !== 'reset' && (
          <button type="button" className="btn-soft min-h-[50px] w-full justify-center" disabled={Boolean(busy)}
            onClick={() => run('google', signInWithGoogle)}>
            {busy === 'google' ? <Loader2 size={18} className="animate-spin" aria-hidden="true" /> : <span className="text-[17px] font-bold text-brand-700">G</span>}
            {L('Continue with Google', 'المتابعة بحساب Google')}
          </button>
        )}
      </section>

      <Link to="/companion" className="btn-soft mt-4 w-full justify-center" data-public-companion><BookOpenCheck size={19} aria-hidden="true"/>{L('Open free book companion (no account needed)', 'افتح مرفقات الكتاب المجانية دون حساب')}</Link>
      <p className="muted mt-auto py-6 text-center text-[12px] leading-5">
        {L('Your papers and keys are private to your account. Admins see only your name, email and how much you use the app.', 'أوراقك ومفاتيحك خاصة بحسابك. لا يرى المديرون إلا اسمك وبريدك ومقدار استخدامك للتطبيق.')}
      </p>
    </main>
  );
}
