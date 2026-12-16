import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Lock } from 'lucide-react';
import { hasKey, refreshAiQuota } from '../lib/ai.js';
import { useArabic } from '../lib/lang.js';

/** Whether any AI can run now; checks the app AI's state with the server once. */
export function useAiReady() {
  const [ready, setReady] = useState(() => hasKey());
  useEffect(() => {
    let on = true;
    refreshAiQuota().finally(() => { if (on) setReady(hasKey()); });
    return () => { on = false; };
  }, []);
  return ready;
}

/**
 * Shown in place of a tool's button when no AI can run, so the tool says so
 * before the person starts rather than failing afterwards (QA 2026-12-15).
 * keeps: what in the tool still works without AI (optional).
 */
export function AiLockedNote({ keepsEn, keepsAr }) {
  const arabic = useArabic();
  const L = (en, ar) => (arabic ? ar : en);
  return (
    <div className="space-y-1.5 rounded-2xl border border-line bg-surface-wash p-3 text-[14px]" dir={arabic ? 'rtl' : 'ltr'} role="note">
      <p className="flex items-center gap-1.5 font-bold"><Lock size={15} aria-hidden="true" /> {L('This tool needs the app AI, which is off until the library content is ready.', 'هذه الأداة تحتاج ذكاء التطبيق، وهو متوقف حتى يكتمل محتوى المكتبة.')}</p>
      {(keepsEn || keepsAr) && <p className="muted">{L(keepsEn, keepsAr)}</p>}
      <p className="muted">{L('If you have your own Gemini or Groq key, you can add it in ', 'إن كان لديك مفتاح Gemini أو Groq خاص بك، يمكنك إضافته في ')}<Link className="font-semibold text-brand-700 underline" to="/settings">{L('Settings', 'الإعدادات')}</Link>.</p>
    </div>
  );
}

/**
 * One line before a tool that sends text to the AI, so the person knows before
 * they press (consent wording, waiting for Dr Qusay's Decision 8).
 */
export function AiUseNote() {
  return (
    <p className="muted text-[12px] leading-4" role="note">
      This sends the text to the AI you use (the app's AI counts toward your daily allowance). Nothing is saved or shared until you accept it.
    </p>
  );
}
