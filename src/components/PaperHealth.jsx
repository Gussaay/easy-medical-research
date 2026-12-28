import { useEffect, useMemo, useState } from 'react';
import { Download, Loader2, Share2 } from 'lucide-react';
import { CopyButton, ErrorNote } from './ui.jsx';
import { useEntry } from '../lib/manudoc.js';
import { ENGLISH_ONLY, getStore } from '../lib/store.js';
import { paperHealth, paperHealthText } from '../lib/paperHealth.js';
import { drawPaperHealth, paperHealthPdf, paperHealthPng } from '../lib/paperHealthPdf.js';
import { saveToDevice, shareFile } from '../lib/saveFile.js';

/**
 * The paper health report: a one-page summary of the checks run on the paper,
 * to send to a supervisor as an image or a PDF, in English or Arabic.
 */
export default function PaperHealth({ project, text, L, arabic }) {
  const entry = useEntry(project.id);
  const [lang, setLang] = useState(arabic ? 'ar' : 'en');
  const [preview, setPreview] = useState('');
  const [busy, setBusy] = useState('');
  const [note, setNote] = useState('');
  const [error, setError] = useState('');
  const report = useMemo(() => paperHealth({
    project, text, originality: getStore(`originality:${project.id}`, null), review: entry?.review || null,
  }), [project, text, entry?.review]);

  useEffect(() => {
    if (!report) return undefined;
    let live = true;
    drawPaperHealth(report, lang).then((c) => { if (live) setPreview(c.toDataURL('image/png')); }).catch((e) => setError(e.message || String(e)));
    return () => { live = false; };
  }, [report, lang]);

  if (!report) return null;
  const name = `paper-health-${report.date}`;
  const run = async (kind) => {
    setBusy(kind); setError(''); setNote('');
    try {
      if (kind === 'share') setNote(await shareFile(await paperHealthPng(report, lang), `${name}.png`, lang === 'ar' ? 'تقرير صحة الورقة' : 'Paper health report'));
      else setNote(await saveToDevice(await paperHealthPdf(report, lang), `${name}.pdf`));
    } catch (e) {
      if (e?.name !== 'AbortError') setError(e.message || String(e));
    } finally { setBusy(''); }
  };
  const unchecked = report.parts.filter((p) => p.state === 'unchecked');

  return (
    <div className="space-y-3">
      <p className="muted text-[13px] leading-5">
        {L('One page that shows your supervisor where the paper stands: references, originality, methods and writing. It is a screening summary of the checks run here, not a scientific-quality or publication-readiness score.', 'صفحة واحدة تُري مشرفك أين تقف ورقتك: المراجع والأصالة والمنهجية والكتابة. تُبنى من الفحوص التي أجريتها هنا.')}
      </p>
      {unchecked.length > 0 && (
        <p className="rounded-[14px] bg-amber-50 p-3 text-[13px] leading-5 text-amber-900">
          {L(`Not checked yet: ${unchecked.map((p) => p.en.toLowerCase()).join(', ')}. Run ${unchecked.length === 1 ? 'it' : 'them'} on the paper page for a fuller report; unchecked parts are left out of the score.`,
            `لم يُفحص بعد: ${unchecked.map((p) => p.ar).join('، ')}. أجرِ ${unchecked.length === 1 ? 'هذا الفحص' : 'هذه الفحوص'} في صفحة الورقة لتقرير أكمل؛ الأجزاء غير المفحوصة لا تدخل في النتيجة.`)}
        </p>
      )}
      {!ENGLISH_ONLY && <div className="flex gap-2" role="radiogroup" aria-label={L('Report language', 'لغة التقرير')}>
        {[['en', 'English'], ['ar', 'العربية']].map(([id, label]) => (
          <button key={id} type="button" role="radio" aria-checked={lang === id} onClick={() => setLang(id)}
            className={`min-h-[40px] flex-1 rounded-full px-3 text-[14px] font-semibold ${lang === id ? 'mod-solid' : 'btn-soft'}`}>
            {label}
          </button>
        ))}
      </div>}
      <div className="grid grid-cols-2 gap-2">
        <button type="button" disabled={Boolean(busy)} onClick={() => run('share')} className="mod-solid inline-flex min-h-[48px] items-center justify-center gap-2 rounded-[14px] px-3 text-[15px] font-semibold">
          {busy === 'share' ? <Loader2 size={18} className="animate-spin" aria-hidden="true" /> : <Share2 size={18} aria-hidden="true" />} {L('Share as image', 'شارك كصورة')}
        </button>
        <button type="button" disabled={Boolean(busy)} onClick={() => run('pdf')} className="btn-soft inline-flex min-h-[48px] items-center justify-center gap-2 px-3 text-[15px]">
          {busy === 'pdf' ? <Loader2 size={18} className="animate-spin" aria-hidden="true" /> : <Download size={18} aria-hidden="true" />} {L('Download PDF', 'نزّل PDF')}
        </button>
      </div>
      <div className="overflow-hidden rounded-[14px] border border-line bg-white shadow-card">
        {preview
          ? <img src={preview} alt={L('Preview of the paper health report', 'معاينة تقرير صحة الورقة')} className="block h-auto w-full" />
          : <div className="grid aspect-[210/297] place-items-center"><Loader2 className="animate-spin text-slate-400" aria-hidden="true" /></div>}
      </div>
      <CopyButton text={paperHealthText(report, lang)} label={L('Copy as text', 'انسخ كنص')} />
      {note && <p className="text-[13px] font-semibold text-brand-900">{note}</p>}
      <ErrorNote error={error} />
    </div>
  );
}
