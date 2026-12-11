import { useState } from 'react';
import { AlertTriangle, CheckCircle2, Cloud, Download, FileText, Loader2, RefreshCw, Share2, ThumbsUp } from 'lucide-react';
import { AiText, CopyButton, ErrorNote } from './ui.jsx';
import { reportSections } from '../lib/manuscript.js';
import { markdownToDocx } from '../lib/docx.js';
import { saveToDevice, shareFile } from '../lib/saveFile.js';

// The AI reviewer's report, laid out as cards. It is kept with the project
// (on the device and in the account), so it is never written twice unless
// the person asks for a new one.

const TONES = {
  summary: { icon: FileText, ring: 'border-line', head: 'text-brand-800 dark:text-brand-200', chip: 'bg-brand-100 text-brand-800' },
  problems: { icon: AlertTriangle, ring: 'border-amber-300', head: 'text-amber-800 dark:text-amber-200', chip: 'bg-amber-100 text-amber-900' },
  strengths: { icon: ThumbsUp, ring: 'border-emerald-300', head: 'text-emerald-800 dark:text-emerald-200', chip: 'bg-emerald-100 text-emerald-900' },
  plain: { icon: FileText, ring: 'border-line', head: '', chip: 'bg-surface-wash' },
};

export function reportFileName(title) {
  const base = String(title || 'Paper').replace(/[^\w؀-ۿ -]/g, '').slice(0, 40).trim() || 'Paper';
  return `${base} reviewer report.docx`;
}

export function reportDocx(report, title) {
  return markdownToDocx(`# Reviewer's report\n\n${title ? `${title}\n\n` : ''}${report}`, "Reviewer's report");
}

export default function ReviewerReport({ report, at, title, busy, step, error, onAgain, savedNote, L }) {
  const [note, setNote] = useState('');
  const [confirm, setConfirm] = useState(false);
  if (busy) {
    return (
      <div className="grid place-items-center gap-3 py-10 text-center">
        <Loader2 size={28} className="animate-spin text-brand-700" aria-hidden="true" />
        <p className="text-[15px] font-semibold">{step || L('Reading as a reviewer would…', 'أقرأ كما يقرأ المراجع…')}</p>
        <p className="muted max-w-sm text-[13px] leading-5">{L('You can close this. The report is kept with the project when it is ready.', 'يمكنك إغلاق هذه النافذة. يُحفظ التقرير مع المشروع عند اكتماله.')}</p>
      </div>
    );
  }
  if (!report) return <ErrorNote error={error} />;
  const sections = reportSections(report);
  const when = at ? new Date(at).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '';
  const file = reportFileName(title);
  const save = async () => { try { setNote(await saveToDevice(reportDocx(report, title), file)); } catch (e) { setNote(e.message || String(e)); } };
  const share = async () => { try { await shareFile(reportDocx(report, title), file, "Reviewer's report"); } catch (e) { if (e?.name !== 'AbortError') setNote(e.message || String(e)); } };

  return (
    <div className="space-y-3">
      <div className="mod-soft flex items-start gap-2 rounded-[14px] p-3 text-[13px] leading-5">
        <Cloud size={16} className="mt-0.5 shrink-0" aria-hidden="true" />
        <p className="min-w-0 flex-1">
          {savedNote || L('Saved in the app with this project, on this phone and in your account. It opens again without being written again. A file is made only when you press Word file.', 'محفوظ في التطبيق مع هذا المشروع، على هذا الهاتف وفي حسابك. يُفتح مجددًا دون إعادة كتابته. لا يُنشأ ملف إلا عند الضغط على ملف Word.')}
          {when && <span className="muted block">{L(`Written ${when}`, `كُتب ${when}`)}</span>}
        </p>
      </div>

      {sections.length ? sections.map((s, i) => {
        const tone = TONES[s.tone] || TONES.plain;
        const Icon = tone.icon;
        return (
          <section key={i} className={`rounded-[18px] border bg-card p-4 shadow-card ${tone.ring}`}>
            {s.title && (
              <h3 className={`mb-2 flex items-center gap-2 text-[15px] font-bold ${tone.head}`}>
                <Icon size={17} aria-hidden="true" /> <span dir="auto">{s.title}</span>
                {s.items.length > 1 && <span className={`ms-auto rounded-full px-2 py-0.5 text-[12px] font-semibold ${tone.chip}`}>{s.items.length}</span>}
              </h3>
            )}
            {s.text && <div className="text-[14px] leading-6" dir="auto"><AiText text={s.text} /></div>}
            {s.items.length > 0 && (
              s.tone === 'problems' ? (
                <ol className="mt-1 space-y-2">
                  {s.items.map((item, n) => (
                    <li key={n} className="flex gap-3 rounded-[12px] bg-surface-wash p-3 text-[14px] leading-6">
                      <span className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-amber-500 text-[12px] font-bold text-white">{n + 1}</span>
                      <span className="min-w-0 flex-1" dir="auto"><AiText text={item} /></span>
                    </li>
                  ))}
                </ol>
              ) : (
                <ul className="mt-1 space-y-1.5">
                  {s.items.map((item, n) => (
                    <li key={n} className="flex gap-2 text-[14px] leading-6">
                      {s.tone === 'strengths'
                        ? <CheckCircle2 size={16} className="mt-1 shrink-0 text-emerald-600" aria-hidden="true" />
                        : <span className="mt-2.5 h-1.5 w-1.5 shrink-0 rounded-full bg-slate-400" aria-hidden="true" />}
                      <span className="min-w-0 flex-1" dir="auto"><AiText text={item} /></span>
                    </li>
                  ))}
                </ul>
              )
            )}
          </section>
        );
      }) : <div className="rounded-[18px] border border-line bg-card p-4 text-[14px] leading-6"><AiText text={report} /></div>}

      <div className="flex flex-wrap gap-2">
        <button type="button" onClick={save} className="btn-primary min-h-[44px] px-4 text-[14px]"><Download size={16} aria-hidden="true" /> {L('Word file', 'ملف Word')}</button>
        <button type="button" onClick={share} className="btn-soft min-h-[44px] px-4 text-[14px]"><Share2 size={16} aria-hidden="true" /> {L('Save to Files or iCloud', 'احفظ في الملفات أو iCloud')}</button>
        <CopyButton text={report} label={L('Copy', 'نسخ')} />
      </div>
      {note && <p className="text-[13px] font-semibold text-emerald-700">{note}</p>}

      <div className="border-t border-line pt-3">
        {confirm ? (
          <div className="flex flex-wrap items-center gap-2 text-[13px]">
            <span className="min-w-0 flex-1">{L('A new report replaces this one.', 'التقرير الجديد يحل محل هذا.')}</span>
            <button type="button" onClick={() => { setConfirm(false); onAgain(); }} className="btn-soft min-h-[40px] px-3">{L('Write a new one', 'اكتب تقريرًا جديدًا')}</button>
            <button type="button" onClick={() => setConfirm(false)} className="btn-ghost min-h-[40px] px-3">{L('Keep this one', 'أبقِ هذا')}</button>
          </div>
        ) : (
          <button type="button" onClick={() => setConfirm(true)} className="btn-ghost min-h-[40px] px-3 text-[13px]"><RefreshCw size={14} aria-hidden="true" /> {L('Write a new report', 'اكتب تقريرًا جديدًا')}</button>
        )}
      </div>
    </div>
  );
}
