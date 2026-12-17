// Pick a university's thesis rules, or upload an accepted thesis and use its
// format. Both show what will be applied before it is applied: the rules are
// listed with the guide they came from and the day it was read, and an
// uploaded file is described in plain words, so a misread margin or a wrong
// heading level is visible before it reaches a Word file.
import { useState } from 'react';
import { CheckCircle2, FileUp, Info, TriangleAlert } from 'lucide-react';
import { useArabic } from '../lib/lang.js';
import { THESIS_UNIVERSITIES, UNSUPPORTED_THESIS_UNIVERSITIES, thesisFormatFromUniversity, thesisRuleLines, universityLabel } from '../lib/universityTheses.js';
import { appliedSummary } from '../lib/thesisDocx.js';
import { readThesisStructure } from '../lib/thesisRead.js';
import { uploadError } from '../lib/uploaderror.js';

export default function ThesisFormat({ format, setFormat }) {
  const arabic = useArabic();
  const L = (en, ar) => (arabic ? ar : en);
  const [pick, setPick] = useState('');
  const [reading, setReading] = useState(false);
  const [read, setRead] = useState(null);
  const [error, setError] = useState('');

  const chosen = THESIS_UNIVERSITIES.find((u) => u.id === pick) || null;

  const upload = async (file) => {
    if (!file) return;
    setReading(true); setError(''); setRead(null);
    try {
      const result = await readThesisStructure(file);
      if (!result.ok) setError(result.error);
      else setRead(result);
    } catch (e) {
      setError(uploadError(e, L));
    } finally {
      setReading(false);
    }
  };

  return (
    <section className="card space-y-3">
      <div>
        <h2 className="text-sm font-bold">{L('University formatting rules', 'قواعد تنسيق الجامعة')}</h2>
        <p className="muted text-[13px] leading-relaxed">
          {L('Each university here carries the rules its own published guide sets, with the address of that guide and the day it was read, so you can check it. A rule a guide does not state is left out rather than guessed.',
            'كل جامعة هنا تحمل القواعد المنشورة في دليلها، مع رابط الدليل وتاريخ قراءته لتتحقق منه. وما لا يذكره الدليل يُترك فارغًا ولا يُخمَّن.')}
        </p>
      </div>

      <label className="block">
        <span className="muted text-[12px] font-bold">{L('University', 'الجامعة')}</span>
        <select className="input mt-0.5" value={pick} onChange={(e) => setPick(e.target.value)}>
          <option value="">{L('Choose your university…', 'اختر جامعتك…')}</option>
          {THESIS_UNIVERSITIES.map((u) => <option key={u.id} value={u.id}>{universityLabel(u)}</option>)}
        </select>
      </label>

      {chosen && (
        <div className="rounded-2xl bg-slate-50 p-3">
          <p className="text-sm font-bold">{universityLabel(chosen)}</p>
          <dl className="mt-2 space-y-1">
            {thesisRuleLines(chosen, L).map((line) => (
              <div key={line.label} className="flex gap-2 text-[13px]">
                <dt className="w-36 shrink-0 font-bold">{line.label}</dt>
                <dd className="flex-1">{line.value}</dd>
              </div>
            ))}
          </dl>
          {chosen.conflicts.length > 0 && (
            <div className="mt-2 rounded-xl bg-amber-50 p-2">
              <p className="flex items-center gap-1 text-[13px] font-bold text-amber-800">
                <TriangleAlert size={15} /> {L('The guide does not settle these', 'الدليل لا يحسم هذه')}
              </p>
              <ul className="mt-1 list-disc space-y-1 ps-5 text-[13px] text-amber-900">
                {chosen.conflicts.map((c) => <li key={c}>{c}</li>)}
              </ul>
            </div>
          )}
          {chosen.notes.length > 0 && (
            <ul className="mt-2 list-disc space-y-1 ps-5 text-[13px]">
              {chosen.notes.map((n) => <li key={n}>{n}</li>)}
            </ul>
          )}
          <p className="muted mt-2 text-[12px] leading-relaxed">
            {L('Source', 'المصدر')}: {chosen.guide.title} — <a className="underline" href={chosen.guide.url} target="_blank" rel="noreferrer">{chosen.guide.url}</a> ({L('read', 'قُرئ في')} {chosen.guide.readOn})
          </p>
          <div className="mt-2 flex gap-2">
            <button className="btn-primary min-h-[38px] px-3 text-sm"
              onClick={() => setFormat(thesisFormatFromUniversity(chosen.id))}>
              <CheckCircle2 size={16} /> {L('Apply these rules', 'طبّق هذه القواعد')}
            </button>
            <button className="btn-soft min-h-[38px] px-3 text-sm" onClick={() => setPick('')}>{L('Cancel', 'إلغاء')}</button>
          </div>
        </div>
      )}

      {format && (
        <div className="rounded-2xl bg-emerald-50 p-3">
          <p className="text-[13px] font-bold text-emerald-900">
            {format.kind === 'uploaded'
              ? L(`Using the format read from ${format.en}`, `يُستخدم التنسيق المقروء من ${format.en}`)
              : L(`Using ${format.en} rules`, `تُستخدم قواعد ${format.en}`)}
          </p>
          <ul className="mt-1 list-disc space-y-0.5 ps-5 text-[13px] text-emerald-900">
            {appliedSummary(format, L).map((line) => <li key={line}>{line}</li>)}
          </ul>
          <button className="btn-soft mt-2 min-h-[36px] px-3 text-sm" onClick={() => setFormat(null)}>
            {L('Go back to the app default', 'العودة إلى الإعداد الافتراضي')}
          </button>
        </div>
      )}

      <div className="rounded-2xl bg-slate-50 p-3">
        <p className="flex items-center gap-1 text-sm font-bold"><FileUp size={16} /> {L('Use an accepted thesis as the model', 'استخدم رسالة مقبولة كقالب')}</p>
        <p className="muted text-[13px] leading-relaxed">
          {L('Upload an accepted thesis as Word (.docx). The app reads its page setup, heading styles and numbering, where its table and figure titles sit, the order of its opening pages and how its references are set, then shows you what it found before you use it.',
            'ارفع رسالة مقبولة بصيغة Word (.docx). يقرأ التطبيق إعداد صفحاتها وأنماط عناوينها وترقيمها وموضع عناوين الجداول والأشكال وترتيب صفحاتها الأولى وشكل مراجعها، ثم يعرض لك ما وجده قبل استخدامه.')}
        </p>
        <input className="input mt-2 text-sm" type="file" accept=".docx"
          onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; upload(f); }} />
        {reading && <p className="muted mt-2 text-[13px]">{L('Reading the structure…', 'يقرأ البنية…')}</p>}
        {error && (
          <p className="mt-2 rounded-xl bg-amber-50 p-2 text-[13px] text-amber-900">{error}</p>
        )}
        {read && (
          <div className="mt-2 rounded-xl bg-white p-2">
            <dl className="space-y-1">
              {read.summary.map((line) => (
                <div key={line.label} className="flex gap-2 text-[13px]">
                  <dt className="w-32 shrink-0 font-bold">{line.label}</dt>
                  <dd className="flex-1">{line.value}</dd>
                </div>
              ))}
            </dl>
            {read.warnings.length > 0 && (
              <div className="mt-2 rounded-xl bg-amber-50 p-2">
                <p className="flex items-center gap-1 text-[13px] font-bold text-amber-800"><Info size={15} /> {L('Not detected', 'لم يُقرأ')}</p>
                <ul className="mt-1 list-disc space-y-1 ps-5 text-[13px] text-amber-900">
                  {read.warnings.map((w) => <li key={w}>{w}</li>)}
                </ul>
              </div>
            )}
            <div className="mt-2 flex gap-2">
              <button className="btn-primary min-h-[38px] px-3 text-sm"
                onClick={() => setFormat({ ...read.format, summary: read.summary, warnings: read.warnings })}>
                <CheckCircle2 size={16} /> {L('Use this as my template', 'استخدم هذا كقالبي')}
              </button>
              <button className="btn-soft min-h-[38px] px-3 text-sm" onClick={() => setRead(null)}>{L('Discard', 'تجاهل')}</button>
            </div>
          </div>
        )}
      </div>

      <details className="rounded-2xl bg-slate-50 p-3">
        <summary className="cursor-pointer text-[13px] font-bold">
          {L(`${UNSUPPORTED_THESIS_UNIVERSITIES.length} universities are not supported, and why`, `${UNSUPPORTED_THESIS_UNIVERSITIES.length} جامعة غير مدعومة، والسبب`)}
        </summary>
        <ul className="mt-2 space-y-1 text-[13px]">
          {UNSUPPORTED_THESIS_UNIVERSITIES.map((u) => (
            <li key={u.id}><span className="font-bold">{u.en} — {u.ar}</span>: {u.reason}</li>
          ))}
        </ul>
      </details>
    </section>
  );
}
