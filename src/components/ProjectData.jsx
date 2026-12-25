import { useRef, useState } from 'react';
import SureButton from './SureButton.jsx';
import { BarChart3, Database, FileSpreadsheet, Loader2, RefreshCw, Trash2, X } from 'lucide-react';
import { ErrorNote } from './ui.jsx';
import { uploadError, withLimit } from '../lib/uploaderror.js';
import { useStore } from '../lib/store.js';
import { DATA_ACCEPT } from '../lib/filetypes.js';
import { normalizeDataset } from '../lib/datacollection.js';
import { attachData, deleteDataset, detachData, emptyForm, fillForm, projectDataset, readDataFile, unlinkedDatasets } from '../lib/projectdata.js';

/**
 * The data file that goes with the draft, for Enhance and Publish projects.
 * It can be added with the draft or later. With it, the analysis can be run
 * again from the start, and the review fills and checks the results from it.
 */
export default function ProjectData({ project, L, onOpen, compact = false, slim = false, bare = false }) {
  const [datasets] = useStore('datasets', []);
  const dataset = projectDataset(project, datasets);
  // A data file that is saved in the app but linked to no project: the person uploaded it and
  // the flow moved on without it. It is offered here, by name, rather than left behind
  // (developer review, 17 Dec 2026: a dataset could be silently dropped this way).
  const loose = dataset ? [] : unlinkedDatasets(datasets);
  const input = useRef(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [note, setNote] = useState('');

  const onFile = async (file) => {
    if (!file) return;
    setBusy(true); setError(''); setNote('');
    try {
      const read = await withLimit(readDataFile(file));
      if (!read.records.length) throw new Error(L('That file has no rows of data.', 'لا يحتوي الملف على صفوف بيانات.'));
      // The form made from the proposal is still empty: the file fills it, and keeps its names and choices.
      const form = emptyForm(project.id);
      const into = form ? fillForm(normalizeDataset(form), read) : null;
      const { moved } = attachData(project, into ? into.dataset : read);
      setNote(moved
        ? L('Your data is in. I added two steps to your route: check the data, then rerun the analysis.', 'أُضيفت بياناتك. أضفت خطوتين إلى مسارك: فحص البيانات، ثم إعادة التحليل.')
        : L('Your data is in.', 'أُضيفت بياناتك.'));
    } catch (e) {
      setError(uploadError(e, L));
    } finally {
      setBusy(false);
    }
  };

  const link = (ds) => {
    setBusy(true); setError(''); setNote('');
    try {
      const { moved } = attachData(project, ds);
      setNote(moved
        ? L(`“${ds.name}” is linked to this project. I added two steps to your route: check the data, then rerun the analysis.`, `تم ربط «${ds.name}» بهذا المشروع. أضفت خطوتين إلى مسارك: فحص البيانات، ثم إعادة التحليل.`)
        : L(`“${ds.name}” is linked to this project.`, `تم ربط «${ds.name}» بهذا المشروع.`));
    } catch (e) { setError(e?.message || String(e)); } finally { setBusy(false); }
  };

  // One line naming the data file that is saved but not linked, with the link beside it.
  const looseNote = loose.length > 0 && (
    <div className="mt-2 rounded-[12px] bg-amber-50 p-2.5 text-[12px] leading-4 text-amber-950" role="note" data-dataset-unlinked="true">
      <p className="font-semibold">
        {loose.length === 1
          ? L(`A data file is saved here but linked to no project: “${loose[0].name}” (${loose[0].records?.length || 0} records).`, `ملف بيانات محفوظ هنا وغير مرتبط بأي مشروع: «${loose[0].name}» (${loose[0].records?.length || 0} سجلًا).`)
          : L(`${loose.length} data files are saved here but linked to no project: ${loose.map((d) => `“${d.name}”`).join(', ')}.`, `${loose.length} ملفات بيانات محفوظة هنا وغير مرتبطة بأي مشروع: ${loose.map((d) => `«${d.name}»`).join('، ')}.`)}
      </p>
      <div className="mt-1 flex flex-wrap gap-1.5">
        {loose.slice(0, 3).map((ds) => (
          <button key={ds.id} type="button" disabled={busy} onClick={() => link(ds)}
            className="btn-soft inline-flex min-h-[36px] items-center gap-1 px-2.5 text-[12px] font-semibold">
            <Database size={13} aria-hidden="true" /> {L(`Link “${ds.name}”`, `اربط «${ds.name}»`)}
          </button>
        ))}
      </div>
    </div>
  );

  const picker = (
    <input ref={input} type="file" accept={DATA_ACCEPT} className="hidden"
      onChange={(e) => { onFile(e.target.files?.[0]); e.target.value = ''; }} />
  );

  if (!dataset && slim) {
    // One line at the top of the project, next to the paper: add the data with it.
    return (
      <div className="rounded-[16px] border border-dashed border-line bg-card px-3 py-2">
        {picker}
        <div className="flex items-center gap-3">
          <Database size={18} className="mod-ink shrink-0" aria-hidden="true" />
          <p className="min-w-0 flex-1 text-[14px] leading-5">
            <span className="font-semibold">{L('Your data file', 'ملف بياناتك')}</span>
            <span className="muted"> {L('Excel, CSV or SPSS, to rerun the analysis', 'Excel أو CSV أو SPSS لإعادة التحليل')}</span>
          </p>
          <button type="button" disabled={busy} onClick={() => input.current?.click()} className="btn-soft inline-flex min-h-[40px] shrink-0 items-center gap-1.5 px-3 text-[14px] font-semibold">
            {busy ? <Loader2 size={16} className="animate-spin" aria-hidden="true" /> : <FileSpreadsheet size={16} aria-hidden="true" />}
            {L('Add', 'أضف')}
          </button>
        </div>
        {note && <p className="mt-1 text-[13px] font-semibold text-emerald-700">{note}</p>}
        {looseNote}
        <ErrorNote error={error} />
      </div>
    );
  }

  if (!dataset) {
    return (
      <div className={bare ? '' : 'rounded-[20px] border border-dashed border-line bg-card p-4'}>
        {picker}
        {!bare && <div className="flex items-start gap-3">
          <span className="mod-soft grid h-10 w-10 shrink-0 place-items-center rounded-[12px]"><Database size={20} aria-hidden="true" /></span>
          <div className="min-w-0 flex-1">
            <p className="text-[15px] font-semibold leading-6">{compact ? L('Add the data too', 'أضف البيانات أيضًا') : L('Add your data file', 'أضف ملف بياناتك')}</p>
            <p className="muted text-[13px] leading-5">
              {L('Excel, CSV or SPSS. With your data, the analysis can be run again from the start, and the results are filled and checked against the real numbers.',
                'Excel أو CSV أو SPSS. مع بياناتك يمكن إعادة التحليل من البداية، وتُملأ النتائج وتُراجع على الأرقام الحقيقية.')}
            </p>
          </div>
        </div>}
        <button type="button" disabled={busy} onClick={() => input.current?.click()} className="mod-solid rounded-[16px] mt-3 inline-flex min-h-[48px] w-full items-center justify-center gap-2 px-4 text-[15px] font-semibold">
          {busy ? <Loader2 size={18} className="animate-spin" aria-hidden="true" /> : <FileSpreadsheet size={18} aria-hidden="true" />}
          {busy ? L('Reading your data…', 'أقرأ بياناتك…') : L('Choose the data file', 'اختر ملف البيانات')}
        </button>
        <p className="muted mt-2 text-[12px] leading-4">{L('Keep names and phone numbers out of the file; use study IDs. The data is saved on this device and, when you are signed in, privately in your account so your other devices have it too.', 'أبقِ الأسماء وأرقام الهواتف خارج الملف؛ استخدم أرقام الدراسة. تُحفظ البيانات على هذا الجهاز، وفي حسابك بشكل خاص عند تسجيل الدخول لتصل إلى أجهزتك الأخرى.')}</p>
        {looseNote}
        {note && <p className="mt-2 text-[13px] font-semibold text-emerald-700">{note}</p>}
        <ErrorNote error={error} />
      </div>
    );
  }

  const records = dataset.records?.length || 0;
  const vars = dataset.fields?.length || 0;
  return (
    <div className="rounded-[20px] border border-line bg-card p-4 shadow-card">
      {picker}
      <div className="flex items-start gap-3">
        <span className="mod-solid grid h-10 w-10 shrink-0 place-items-center rounded-[12px]"><Database size={20} aria-hidden="true" /></span>
        <div className="min-w-0 flex-1">
          <p className="text-[15px] font-semibold leading-6 [overflow-wrap:anywhere]">{L('Your data', 'بياناتك')}: {dataset.name}</p>
          <p className="muted text-[13px] leading-5">{L(`${records} records, ${vars} variables`, `${records} سجلًا، ${vars} متغيرًا`)}</p>
        </div>
      </div>
      {onOpen && (
        <div className="mt-3 grid gap-2 sm:grid-cols-2">
          <button type="button" onClick={() => onOpen(`/analysis?data=${encodeURIComponent(dataset.id)}`)} className="mod-solid inline-flex min-h-[48px] items-center justify-center gap-2 rounded-[14px] px-4 text-[14px] font-semibold">
            <BarChart3 size={17} aria-hidden="true" /> {L('Analyse it from the start', 'حلّلها من البداية')}
          </button>
          <button type="button" onClick={() => onOpen('/data')} className="btn-soft inline-flex min-h-[48px] items-center justify-center gap-2 px-4 text-[14px]">
            <Database size={17} aria-hidden="true" /> {L('Check and clean it', 'افحصها ونظّفها')}
          </button>
        </div>
      )}
      <p className="muted mt-2 text-[12px] leading-4">
        {L('The review uses its counts, means and percentages to fill and check your results. Only these summaries are sent to the AI, never the rows.',
          'تستخدم المراجعة أعدادها ومتوسطاتها ونسبها لملء نتائجك ومراجعتها. تُرسل هذه الملخصات فقط إلى الذكاء الاصطناعي، لا الصفوف.')}
      </p>
      <div className="mt-1 flex flex-wrap gap-x-3">
        <button type="button" disabled={busy} onClick={() => input.current?.click()} className="btn-ghost inline-flex min-h-[40px] items-center gap-1.5 px-0 text-[13px]">
          {busy ? <Loader2 size={14} className="animate-spin" aria-hidden="true" /> : <RefreshCw size={14} aria-hidden="true" />} {L('Use another file', 'استخدم ملفًا آخر')}
        </button>
        <button type="button" onClick={() => { detachData(project); setNote(''); }} className="btn-ghost inline-flex min-h-[40px] items-center gap-1.5 px-0 text-[13px]">
          <X size={14} aria-hidden="true" /> {L('Take it off this project', 'أزلها من المشروع')}
        </button>
        <SureButton question={L(`Delete the data file ${dataset.name} for good? It goes from Data and Analysis too.`, `أأحذف ملف البيانات ${dataset.name} نهائيًا؟ يُحذف من البيانات والتحليل أيضًا.`)}
          yes={L('Delete', 'احذف')} no={L('Keep it', 'أبقِه')} onYes={() => deleteDataset(dataset.id)} className="btn-ghost inline-flex min-h-[40px] items-center gap-1.5 px-0 text-[13px] text-red-600">
          <Trash2 size={14} aria-hidden="true" /> {L('Delete the file', 'احذف الملف')}
        </SureButton>
      </div>
      {note && <p className="mt-1 text-[13px] font-semibold text-emerald-700">{note}</p>}
      <ErrorNote error={error} />
    </div>
  );
}
