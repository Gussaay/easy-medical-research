import { useEffect, useState } from 'react';
import { Info } from 'lucide-react';
import { useStore } from '../lib/store.js';
import { AI_NAMES } from '../lib/ai.js';
import { answerFreeAiAsk, onFreeAiAsk } from '../lib/aiconsent.js';

const AR = { shared: 'ذكاء التطبيق المجاني', gemini: 'Gemini (مفتاحك)', groq: 'Groq (مفتاحك)', paid: 'ذكاء التطبيق المدفوع', claude: 'Claude' };

// When the first AI in Settings fails, the next one takes over and this says
// so for a few seconds (owner, 2026-12-16: "go to the next key with a message").
export default function AiNotice() {
  const [notice, setNotice] = useStore('aiNotice', null);
  const [settings] = useStore('settings', {});
  const [question, setQuestion] = useState(null);
  useEffect(() => onFreeAiAsk(setQuestion), []);
  useEffect(() => {
    if (!notice) return undefined;
    const t = setTimeout(() => setNotice(null), 9000);
    return () => clearTimeout(t);
  }, [notice?.at]); // eslint-disable-line react-hooks/exhaustive-deps
  if (question) return <FreeQuestion question={question} ar={settings.lang === 'ar'} />;
  if (!notice || Date.now() - notice.at > 60000) return null;
  const ar = settings.lang === 'ar';
  const name = (id) => (ar ? AR[id] : AI_NAMES[id]) || id;
  return (
    <div role="status" dir={ar ? 'rtl' : 'ltr'} className="fixed inset-x-3 z-[60] mx-auto flex max-w-md items-start gap-2 rounded-2xl bg-amber-50 px-4 py-3 text-[13px] leading-5 text-amber-900 shadow-lg ring-1 ring-amber-200"
      style={{ bottom: 'calc(88px + env(safe-area-inset-bottom, 0px))' }}>
      <Info size={16} className="mt-0.5 shrink-0" aria-hidden="true" />
      <span className="flex-1">
        {notice.rewriteKept ? `${notice.rewriteKept} of ${notice.rewritePieces} text sections were retained unchanged because no safe rewrite was available. Review the draft against the original.` : ar
          ? `${name(notice.from)} لم يُجب، فانتقلت إلى ${name(notice.to)}، التالي في الإعدادات.`
          : `${name(notice.from)} did not answer, so I moved on to ${name(notice.to)}, next in Settings.`}
        {notice.why && <span className="block text-[12px] text-amber-900/80">{notice.why}</span>}
      </span>
      <button type="button" onClick={() => setNotice(null)} className="text-[12px] font-semibold underline">{ar ? 'حسنًا' : 'OK'}</button>
    </div>
  );
}

/** Before the free AI reads a paper or a proposal, whichever tool wants it. It waits for an answer. */
function FreeQuestion({ question, ar }) {
  const L = (en, x) => (ar ? x : en);
  const route = {
    own: ['Using your own AI key.', 'باستخدام مفتاحك الخاص.'],
    library: ['The library question goes to the app server and may use Google Gemini or Groq. Do not paste unpublished documents or identifiable records; use only the minimum authorised research query.', 'يُرسل سؤال المكتبة إلى خادم التطبيق وقد يستخدم Gemini أو Groq. استخدم سؤالاً بحثياً مختصراً مصرحاً به ومنزوع الهوية.'],
    'claude-job': ['This sends the full manuscript to the app’s review queue and to a GitHub Actions runner using Claude. Only proceed if you are authorised to share it with these services.', 'يُرسل المخطوط إلى طابور المراجعة وخدمة Claude عبر GitHub. تابع فقط إن كنت مخولاً بذلك.'],
    'voice-demo': ['Hugging Face’s public VoxCPM demo receives your voice clip, transcript and script. Use only your own voice or one you have explicit permission to share and clone. Do not send sensitive recordings or patient information.', 'يستقبل عرض VoxCPM العام المقطع والنص. استخدم صوتك فقط أو صوتاً مصرحاً به ولا ترسل بيانات حساسة.'],
    app: ['Using the app’s free or paid AI according to your account.', 'باستخدام ذكاء التطبيق المجاني أو المدفوع حسب حسابك.'],
  }[question.channel] || ['Using the selected external AI service.', 'باستخدام خدمة الذكاء الخارجية.'];
  const from = question.from && ((ar ? AR[question.from] : AI_NAMES[question.from]) || question.from);
  return (
    <section role="alertdialog" aria-label={L('May external AI read this?', 'هل يقرأ الذكاء الاصطناعي الخارجي هذا؟')} dir={ar ? 'rtl' : 'ltr'} data-free-ai-tool
      className="fixed inset-x-3 z-[70] mx-auto max-w-md rounded-[18px] border-2 border-amber-400 bg-card p-4 shadow-lg" style={{ bottom: 'calc(88px + env(safe-area-inset-bottom, 0px))' }}>
      <h3 className="text-[16px] font-semibold leading-6">{L('May external AI read this?', 'هل يقرأ الذكاء الاصطناعي الخارجي هذا؟')}</h3>
      <p className="mt-1 text-[14px] leading-6">{L(...route)}{' '}{from ? L(`${from} did not answer. `, `لم يُجب ${from}. `) : ''}{L('Your selected external AI may process this text outside the app. Providers may retain inputs. Continue only with authorised, de-identified material. Do not send identifiable patient data. Your approval applies only to this operation or project, and does not approve a transfer to another AI route.', 'قد تعالج خدمات الذكاء الاصطناعي المهيأة لحسابك (مفتاحك أو خدمات التطبيق المجانية أو المدفوعة) النص خارج التطبيق، وقد تحتفظ بالمدخلات. تابع فقط للمواد المصرح بها والمنزوعة الهوية. لا ترسل بيانات تعريف المرضى. تسري الموافقة على هذه العملية أو المشروع فقط.')}</p>
      {question.why && <p className="muted mt-1 text-[12px] leading-4 [overflow-wrap:anywhere]" dir="auto">{question.why}</p>}
      <div className="mt-3 flex flex-wrap gap-2">
        <button type="button" onClick={() => answerFreeAiAsk('yes')} className="btn-soft inline-flex min-h-[44px] items-center px-4 text-[14px]">{L('Yes, send authorised de-identified text', 'نعم، أرسل النص المصرح به والمنزوع الهوية')}</button>
        <button type="button" onClick={() => answerFreeAiAsk('no')} className="btn-ghost inline-flex min-h-[44px] items-center px-4 text-[14px]">{L('No', 'لا')}</button>
      </div>
    </section>
  );
}
