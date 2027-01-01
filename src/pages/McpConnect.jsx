import { ErrorReport } from '../components/ui.jsx';
import { useEffect, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { Check, Loader2, PlugZap, ShieldCheck, X } from 'lucide-react';
import { Page } from '../components/ui.jsx';
import { useArabic } from '../lib/lang.js';
import { mcpApprove, mcpRequest } from '../lib/agent.js';

// The page an outside AI program (Claude, ChatGPT, Cursor...) sends the person
// to when they add the app's MCP server (agent-functions/core/mcp.js). The app
// already asks them to sign in before any page opens; here they see which
// program asks, where it will send them back, and what it may do, then approve
// or decline. Approving gives that program read-only library search for this
// account; it can be removed in Settings at any time.
const REFUSAL = {
  'mcp-managers': ['For now this is open to managers and supervisors only.', 'هذه الخدمة متاحة الآن للمديرين والمشرفين فقط.'],
  'mcp-off': ['The server for AI programs is switched off for now.', 'خادم برامج الذكاء الاصطناعي متوقف الآن.'],
  'ai-off': ['This account cannot use the AI tools now. The app’s admin can change that.', 'لا يمكن لهذا الحساب استخدام أدوات الذكاء الاصطناعي الآن، ويمكن لمدير التطبيق تغيير ذلك.'],
  'mcp-request-missing': ['This request is no longer open. Start again from your AI program.', 'هذا الطلب لم يعد مفتوحًا. ابدأ من جديد من برنامج الذكاء الاصطناعي.'],
  'mcp-request-expired': ['This request ran out of time. Start again from your AI program.', 'انتهت مهلة هذا الطلب. ابدأ من جديد من برنامج الذكاء الاصطناعي.'],
};

export default function McpConnect() {
  const arabic = useArabic();
  const L = (en, ar) => (arabic ? ar : en);
  const req = new URLSearchParams(useLocation().search).get('req') || '';
  const [info, setInfo] = useState(null);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    if (!req) { setInfo({ ok: false, reason: 'mcp-request-missing' }); return; }
    mcpRequest(req).then(setInfo).catch((e) => setError(e.message));
  }, [req]);

  const answer = async (approve) => {
    setBusy(approve ? 'yes' : 'no'); setError('');
    try {
      const r = await mcpApprove(req, approve);
      if (r.redirect) { window.location.assign(r.redirect); return; }
      setInfo({ ok: false, reason: r.reason });
    } catch (e) { setError(e.message); }
    setBusy('');
  };

  const why = (reason) => { const t = REFUSAL[reason]; return t ? L(t[0], t[1]) : L('This request cannot go ahead.', 'لا يمكن متابعة هذا الطلب.'); };
  const can = [
    L('Search the child health library and read the quoted passages, with each paper’s source', 'البحث في مكتبة صحة الطفل وقراءة المقاطع المقتبسة مع مصدر كل ورقة'),
    L('Open one library paper’s details', 'فتح تفاصيل ورقة واحدة من المكتبة'),
  ];
  const cannot = [
    L('See your projects, thesis, library, profile or AI keys', 'رؤية مشاريعك أو أطروحتك أو مكتبتك أو ملفك أو مفاتيحك'),
    L('Change or save anything, or write answers for you', 'تغيير أي شيء أو حفظه أو كتابة إجابات باسمك'),
  ];

  return (
    <Page title={L('Connect an AI program', 'ربط برنامج ذكاء اصطناعي')} back="/settings">
      <section className="card space-y-3" dir={arabic ? 'rtl' : 'ltr'}>
        {!info && !error && <p className="flex items-center gap-2 text-sm"><Loader2 size={17} className="animate-spin" aria-hidden="true" /> {L('Loading the request…', 'جارٍ تحميل الطلب…')}</p>}
        <ErrorReport error={error} />
        {error && <p className="rounded-2xl bg-amber-50 p-3 text-[13px] font-semibold text-amber-900">{error}</p>}
        {info && !info.ok && <p className="text-sm leading-relaxed">{why(info.reason)}</p>}
        {info?.ok && (
          <>
            <h2 className="flex items-center gap-2 text-[17px] font-semibold">
              <PlugZap size={20} className="text-brand-700" aria-hidden="true" />
              <span className="min-w-0 flex-1">{L(`${info.clientName} asks to use Easy Medical Research`, `يطلب ${info.clientName} استخدام Easy Medical Research`)}</span>
            </h2>
            <p className="text-sm">{L('After you answer, you go back to:', 'بعد إجابتك تعود إلى:')} <b dir="ltr">{info.returnHost}</b></p>
            <p className="muted text-[12px] leading-4">{L('Approve only if you started this from that program yourself.', 'وافق فقط إذا بدأت هذا بنفسك من ذلك البرنامج.')}</p>
            <div className="space-y-1">
              <p className="text-[13px] font-semibold">{L('It will be able to', 'سيتمكن من')}</p>
              <ul className="space-y-1">{can.map((t) => <li key={t} className="flex gap-2 text-[13px]"><Check size={16} className="mt-0.5 shrink-0 text-green-700" aria-hidden="true" />{t}</li>)}</ul>
            </div>
            <div className="space-y-1">
              <p className="text-[13px] font-semibold">{L('It will not be able to', 'لن يتمكن من')}</p>
              <ul className="space-y-1">{cannot.map((t) => <li key={t} className="flex gap-2 text-[13px]"><X size={16} className="mt-0.5 shrink-0 text-red-700" aria-hidden="true" />{t}</li>)}</ul>
            </div>
            <p className="muted text-[12px] leading-4" role="note">{L('Its questions go to the app’s server, which uses Google Gemini to find matching passages, as the app’s own library search does. Approve each exact authorised, de-identified query before the connected program sends it. Never include patient names, file numbers, phone numbers, dates of birth or unpublished documents. Search counts are logged; providers may retain inputs. You can remove this program in Settings at any time.', 'تذهب أسئلته إلى خادم التطبيق الذي يستخدم Google Gemini لإيجاد المقاطع المطابقة، كما يفعل بحث المكتبة في التطبيق. تُحصى ولا تُحفظ. لا تكتب أبدًا أسماء المرضى أو أرقام الملفات أو الهواتف أو تواريخ الميلاد. يمكنك إزالة هذا البرنامج من الإعدادات في أي وقت.')}</p>
            {info.refusal ? (
              <>
                <p className="rounded-2xl bg-amber-50 p-3 text-[13px] font-semibold text-amber-900">{why(info.refusal)}</p>
                <button type="button" className="btn-soft w-full justify-center" disabled={Boolean(busy)} onClick={() => answer(false)}>{L('Go back to the program', 'العودة إلى البرنامج')}</button>
              </>
            ) : (
              <div className="grid grid-cols-2 gap-2">
                <button type="button" className="btn-soft justify-center" disabled={Boolean(busy)} onClick={() => answer(false)}>
                  {busy === 'no' ? <Loader2 size={17} className="animate-spin" aria-hidden="true" /> : <X size={17} aria-hidden="true" />} {L('Decline', 'رفض')}
                </button>
                <button type="button" className="btn-primary justify-center" disabled={Boolean(busy)} onClick={() => answer(true)}>
                  {busy === 'yes' ? <Loader2 size={17} className="animate-spin" aria-hidden="true" /> : <ShieldCheck size={17} aria-hidden="true" />} {L('Approve', 'موافقة')}
                </button>
              </div>
            )}
          </>
        )}
      </section>
    </Page>
  );
}
