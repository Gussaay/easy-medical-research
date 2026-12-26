import { useEffect } from 'react';
import { Info } from 'lucide-react';
import { useStore } from '../lib/store.js';
import { AI_NAMES } from '../lib/ai.js';

const AR = { shared: 'ذكاء التطبيق المجاني', gemini: 'Gemini (مفتاحك)', groq: 'Groq (مفتاحك)', paid: 'ذكاء التطبيق المدفوع', claude: 'Claude' };

// When the first AI in Settings fails, the next one takes over and this says
// so for a few seconds (owner, 2026-12-16: "go to the next key with a message").
export default function AiNotice() {
  const [notice, setNotice] = useStore('aiNotice', null);
  const [settings] = useStore('settings', {});
  useEffect(() => {
    if (!notice) return undefined;
    const t = setTimeout(() => setNotice(null), 9000);
    return () => clearTimeout(t);
  }, [notice?.at]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!notice || Date.now() - notice.at > 60000) return null;
  const ar = settings.lang === 'ar';
  const name = (id) => (ar ? AR[id] : AI_NAMES[id]) || id;
  return (
    <div role="status" dir={ar ? 'rtl' : 'ltr'} className="fixed inset-x-3 z-[60] mx-auto flex max-w-md items-start gap-2 rounded-2xl bg-amber-50 px-4 py-3 text-[13px] leading-5 text-amber-900 shadow-lg ring-1 ring-amber-200"
      style={{ bottom: 'calc(88px + env(safe-area-inset-bottom, 0px))' }}>
      <Info size={16} className="mt-0.5 shrink-0" aria-hidden="true" />
      <span className="flex-1">
        {ar
          ? `${name(notice.from)} لم يُجب، فانتقلت إلى ${name(notice.to)}، التالي في الإعدادات.`
          : `${name(notice.from)} did not answer, so I moved on to ${name(notice.to)}, next in Settings.`}
        {notice.why && <span className="block text-[12px] text-amber-900/80">{notice.why}</span>}
      </span>
      <button type="button" onClick={() => setNotice(null)} className="text-[12px] font-semibold underline">{ar ? 'حسنًا' : 'OK'}</button>
    </div>
  );
}
