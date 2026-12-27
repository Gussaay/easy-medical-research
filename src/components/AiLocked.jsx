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
 * One note before a tool that sends the person's own text to an AI, so they
 * know before they press. Same facts as the library consent screen
 * (LibraryAsk.jsx): outside service, free services may keep what they get,
 * no patient identifiers. Final wording: Dr Qusay's Decision 8.
 * acceptFirst: the tool shows the result for the person to accept before
 * anything is saved (true for the editing assistant and the research team).
 */
export const AI_USE_NOTE = {
  en: {
    sent: 'This sends your text to the AI chosen in Settings, an outside service such as Google Gemini or Groq. Free AI services may use what they receive to improve their products.',
    patients: 'Do not upload patient records or direct/indirect identifiers to public AI services. Removing names is not anonymisation; combinations of dates, sites and rare diagnoses can identify patients. Use independently invented data or an institutionally authorised and approved workflow. Verify outputs and disclose actual AI use.',
    accept: 'Nothing is saved until you accept the result.',
  },
  ar: {
    sent: 'يُرسل هذا نصّك إلى الذكاء الاصطناعي المختار في الإعدادات، وهو خدمة خارجية مثل Google Gemini أو Groq. قد تستخدم الخدمات المجانية ما تستلمه لتحسين منتجاتها.',
    patients: 'لا تكتب أبدًا أسماء المرضى أو أرقام الملفات أو الهواتف أو تواريخ الميلاد.',
    accept: 'لا يُحفظ شيء حتى تقبل النتيجة.',
  },
};

export function AiUseNote({ acceptFirst = false }) {
  const arabic = useArabic();
  const N = AI_USE_NOTE[arabic ? 'ar' : 'en'];
  return (
    <p className="muted text-[12px] leading-4" role="note" dir={arabic ? 'rtl' : 'ltr'}>
      {N.sent} {N.patients}{acceptFirst ? ` ${N.accept}` : ''}
    </p>
  );
}
