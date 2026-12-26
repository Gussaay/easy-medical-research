import { useMemo, useState } from 'react';
import { Archive, FileDown, Fingerprint, Loader2, Save } from 'lucide-react';
import { Sheet } from './ui.jsx';
import { useStore } from '../lib/store.js';
import { draftsKey, getPanel, keepDraft, useEntry } from '../lib/manudoc.js';
import { draftFile, historyMarkdown, logTotals } from '../lib/writingHistory.js';
import { recordMarkdown } from '../lib/panel.js';
import { markdownToDocx } from '../lib/docx.js';
import { saveToDevice } from '../lib/saveFile.js';

const time = (at) => new Date(at).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
const STAGE_AR = { Uploaded: 'الرفع الأول', 'Automatic save': 'حفظ تلقائي' };

/**
 * How the paper was written: every saved step with who made it, and full
 * drafts at the stages the author names. Exported as a Word record or a ZIP
 * with every draft, its SHA-256 fingerprint and the examiner panel record.
 */
export default function WritingHistory({ open, onClose, project, L }) {
  const entry = useEntry(project.id);
  const [drafts] = useStore(draftsKey(project.id), []);
  const log = useMemo(() => entry?.log || [], [entry]);
  const t = useMemo(() => logTotals(log), [log]);
  const [stage, setStage] = useState('');
  const [busy, setBusy] = useState('');
  const [msg, setMsg] = useState('');
  const [all, setAll] = useState(false);
  const ar = L('en', 'ar') === 'ar';
  const title = project.manuscript?.name?.replace(/\.(pdf|docx|txt|md)$/i, '') || project.name || '';
  const stageName = (s) => (ar ? STAGE_AR[s] || s : s);

  const record = () => {
    const panel = getPanel(project.id);
    return historyMarkdown({
      title,
      log,
      drafts: (drafts || []).map((d) => ({ ...d, stage: stageName(d.stage) })),
      panel: panel ? recordMarkdown(panel, { title, ar }) : '',
      ar,
    });
  };

  const save = async () => {
    setBusy('save'); setMsg('');
    try {
      const d = await keepDraft(project.id, stage.trim() || L('Draft', 'مسودة'));
      setMsg(d ? L('Draft saved.', 'حُفظت المسودة.') : L('There is no text to save yet.', 'لا يوجد نص لحفظه بعد.'));
      setStage('');
    } catch (e) { setMsg(e.message || String(e)); } finally { setBusy(''); }
  };
  const word = async () => {
    setBusy('word'); setMsg('');
    try { setMsg(await saveToDevice(markdownToDocx(record(), L('Writing history', 'سجل الكتابة')), `${title.slice(0, 60) || 'paper'} writing history.docx`)); } catch (e) { setMsg(e.message || String(e)); } finally { setBusy(''); }
  };
  const zip = async () => {
    setBusy('zip'); setMsg('');
    try {
      const { zipSync, strToU8 } = await import('fflate');
      const md = record();
      const files = {
        'writing-history.md': strToU8(md),
        'writing-history.docx': new Uint8Array(await markdownToDocx(md, L('Writing history', 'سجل الكتابة')).arrayBuffer()),
        'steps.json': strToU8(JSON.stringify(log, null, 2)),
        'drafts.json': strToU8(JSON.stringify((drafts || []).map(({ text: _text, ...rest }) => rest), null, 2)),
      };
      (drafts || []).forEach((d, i) => { files[`drafts/${draftFile(d, i)}`] = strToU8(d.text || ''); });
      const blob = new Blob([zipSync(files)], { type: 'application/zip' });
      setMsg(await saveToDevice(blob, `${title.slice(0, 60) || 'paper'} writing history.zip`));
    } catch (e) { setMsg(e.message || String(e)); } finally { setBusy(''); }
  };

  const steps = all ? [...log].reverse() : [...log].reverse().slice(0, 30);
  return (
    <Sheet open={open} onClose={onClose} title={L('Writing history', 'سجل الكتابة')}
      info={L('Every saved change is recorded with its time, who made it and a fingerprint of the whole text. Changes the app suggested are recorded as the app\'s, so the record stays honest. Export it to show how the paper grew over time.', 'كل تعديل محفوظ يُسجَّل بوقته ومن قام به وبصمة للنص كاملًا. التعديلات التي اقترحها التطبيق تُسجَّل باسمه، ليبقى السجل صادقًا. صدّره لتُظهر كيف نمت الورقة مع الوقت.')}>
      {log.length ? (
        <div className="grid grid-cols-2 gap-2 text-[13px] leading-5">
          <div className="rounded-[14px] border border-line p-2.5">
            <p className="font-semibold">{L('Your own edits', 'تعديلاتك أنت')}</p>
            <p>{L(`${t.you.steps} steps, +${t.you.added} / -${t.you.removed} words`, `${t.you.steps} خطوة، +${t.you.added} / -${t.you.removed} كلمة`)}</p>
          </div>
          <div className="rounded-[14px] border border-line p-2.5">
            <p className="font-semibold">{L('App suggestions you took', 'اقتراحات التطبيق التي أخذتها')}</p>
            <p>{L(`${t.app.steps} steps, +${t.app.added} / -${t.app.removed} words`, `${t.app.steps} خطوة، +${t.app.added} / -${t.app.removed} كلمة`)}</p>
          </div>
          <p className="muted col-span-2 text-[12px] leading-4">{L(`Worked on over ${t.days} ${t.days === 1 ? 'day' : 'days'}, from ${time(t.first)} to ${time(t.last)}.`, `عُمل عليها خلال ${t.days} أيام، من ${time(t.first)} إلى ${time(t.last)}.`)}</p>
        </div>
      ) : <p className="text-[14px]">{L('The record starts with your next saved change.', 'يبدأ السجل مع تعديلك المحفوظ التالي.')}</p>}

      <section className="space-y-2">
        <p className="text-[15px] font-semibold">{L('Saved drafts', 'المسودات المحفوظة')}</p>
        <div className="flex flex-wrap gap-2">
          <input value={stage} onChange={(e) => setStage(e.target.value)} dir="auto" placeholder={L('Stage, e.g. Sent to supervisor', 'المرحلة، مثلًا أُرسلت للمشرف')}
            className="input min-h-[40px] min-w-0 flex-1 text-[14px]" />
          <button type="button" disabled={Boolean(busy)} onClick={save} className="mod-solid inline-flex min-h-[40px] items-center gap-1.5 rounded-full px-3 text-[13px] font-semibold">
            {busy === 'save' ? <Loader2 size={14} className="animate-spin" aria-hidden="true" /> : <Save size={14} aria-hidden="true" />} {L('Save this draft', 'احفظ هذه المسودة')}
          </button>
        </div>
        {(drafts || []).length ? (
          <ol className="space-y-1 text-[13px] leading-5">
            {[...drafts].reverse().map((d) => (
              <li key={d.at} className="flex flex-wrap items-baseline gap-x-2 rounded-[10px] bg-surface-wash px-2.5 py-1.5">
                <span className="font-semibold">{stageName(d.stage)}</span>
                <span className="muted">{time(d.at)} · {L(`${d.words} words`, `${d.words} كلمة`)}</span>
                <span className="muted inline-flex items-center gap-1 font-mono text-[11px]" dir="ltr"><Fingerprint size={12} aria-hidden="true" />{String(d.hash).slice(0, 12)}</span>
              </li>
            ))}
          </ol>
        ) : <p className="muted text-[13px]">{L('No drafts yet. One is kept when the paper is first opened, then every few hours of work.', 'لا مسودات بعد. تُحفظ واحدة عند فتح الورقة أول مرة، ثم كل بضع ساعات من العمل.')}</p>}
        <p className="muted text-[12px] leading-4">{L('Full drafts stay on this device. The step record is also kept in your account when you are signed in.', 'المسودات الكاملة تبقى على هذا الجهاز. سجل الخطوات يُحفظ أيضًا في حسابك عند تسجيل الدخول.')}</p>
      </section>

      {log.length > 0 && (
        <section className="space-y-1.5">
          <p className="text-[15px] font-semibold">{L('Every step', 'كل الخطوات')}</p>
          <ol className="space-y-1 text-[12px] leading-4">
            {steps.map((e) => (
              <li key={`${e.at}-${e.hash}`} className="flex flex-wrap gap-x-2 border-b border-line pb-1">
                <span className="muted">{time(e.at)}</span>
                <span className={`font-semibold ${e.who === 'app' && e.stage !== 'start' ? 'text-brand-700' : ''}`}>
                  {e.stage === 'start' ? L('Start', 'البداية') : e.who === 'you' ? L('You', 'أنت') : L('App suggestion', 'اقتراح التطبيق')}
                </span>
                {e.label && <span dir="auto" className="min-w-0">{e.label}</span>}
                <span className="muted" dir="ltr">+{e.added} / -{e.removed}</span>
              </li>
            ))}
          </ol>
          {log.length > 30 && !all && <button type="button" onClick={() => setAll(true)} className="btn-ghost min-h-[36px] px-3 text-[13px]">{L(`Show all ${log.length} steps`, `اعرض كل الخطوات (${log.length})`)}</button>}
        </section>
      )}

      <div className="flex flex-wrap items-center gap-2 pt-1">
        <button type="button" disabled={Boolean(busy)} onClick={word} className="mod-solid inline-flex min-h-[44px] items-center gap-2 rounded-full px-4 text-[14px] font-semibold">
          {busy === 'word' ? <Loader2 size={16} className="animate-spin" aria-hidden="true" /> : <FileDown size={16} aria-hidden="true" />} {L('The record (Word)', 'السجل (Word)')}
        </button>
        <button type="button" disabled={Boolean(busy)} onClick={zip} className="btn-soft inline-flex min-h-[44px] items-center gap-2 px-3 text-[14px]">
          {busy === 'zip' ? <Loader2 size={16} className="animate-spin" aria-hidden="true" /> : <Archive size={16} aria-hidden="true" />} {L('Everything, with drafts (ZIP)', 'الكل مع المسودات (ZIP)')}
        </button>
      </div>
      <p className="muted text-[12px] leading-4">{L('The examiner panel record is included when you have one.', 'يُضمَّن سجل لجنة المناقشة إن وُجد.')}</p>
      {msg && <p className="text-[13px]">{msg}</p>}
    </Sheet>
  );
}
