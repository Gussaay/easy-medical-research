import { useEffect, useState } from 'react';
import { Navigate, useNavigate } from 'react-router-dom';
import { KeyRound, Loader2, Lock, Mail, User } from 'lucide-react';
import { Page, ErrorNote } from '../components/ui.jsx';
import { useStore } from '../lib/store.js';
import { useArabic } from '../lib/lang.js';
import { resetPassword, signIn, signInWithGoogle, signUp, startCloud } from '../lib/cloud.js';

// Google's window works only on the app's own web address; inside the phone
// app or a preview it is hidden, and email works everywhere.
const googleWorks = () => {
  if (typeof window === 'undefined') return false;
  if (window.Capacitor?.isNativePlatform?.()) return false;
  if (window.self !== window.top) return false;
  return /^(easy-medical-research\.(web\.app|firebaseapp\.com)|localhost)$/.test(window.location.hostname);
};

export default function SignIn() {
  const arabic = useArabic();
  const L = (en, ar) => (arabic ? ar : en);
  const navigate = useNavigate();
  const [account] = useStore('account', null);
  const [mode, setMode] = useState('in');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [note, setNote] = useState('');

  useEffect(() => { startCloud(); }, []);
  if (account?.uid) return <Navigate to="/settings" replace />;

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
      run('up', async () => { await signUp(email, password, name); navigate('/settings', { replace: true }); });
    } else {
      run('in', async () => { await signIn(email, password); navigate('/settings', { replace: true }); });
    }
  };

  const title = mode === 'up' ? L('Create your account', 'أنشئ حسابك') : mode === 'reset' ? L('Reset your password', 'أعد تعيين كلمة المرور') : L('Sign in', 'تسجيل الدخول');

  return (
    <Page title={title} back="/settings">
      <p className="muted flex items-start gap-2 text-[14px] leading-6">
        <KeyRound size={18} className="mt-0.5 shrink-0 text-brand-700" aria-hidden="true" />
        {L('Your AI keys, projects and library then follow you to any phone or computer you sign in on.', 'بعدها ترافقك مفاتيح الذكاء الاصطناعي ومشاريعك ومكتبتك على أي هاتف أو حاسوب تسجّل الدخول منه.')}
      </p>
      <ErrorNote error={error} />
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
          onClick={() => run('google', async () => { await signInWithGoogle(); navigate('/settings', { replace: true }); })}>
          {busy === 'google' ? <Loader2 size={18} className="animate-spin" aria-hidden="true" /> : <span className="text-[17px] font-bold text-brand-700">G</span>}
          {L('Continue with Google', 'المتابعة بحساب Google')}
        </button>
      )}
    </Page>
  );
}
