import { useState } from 'react';
import { Download, FileCheck, FileClock, FileWarning, RotateCw, ExternalLink, Share2 } from 'lucide-react';
import { useStore } from '../lib/store.js';
import { EXPORT_KEY, exportRows, retryAvailable, retryExport, cancelExport } from '../lib/exportActivity.js';
import { fileBlob, sizeOf } from '../lib/projectfiles.js';
import { openExport, shareFile, previewableExport } from '../lib/saveFile.js';

const statusOf = (x, L) => ({
  requested: L('Requested', 'مطلوب'), generating: L('Generating file', 'يُنشئ الملف'), writing: L('Writing file', 'يكتب الملف'),
  saved: L('Saved on device', 'محفوظ على الجهاز'), handed_off: L('Sent to browser Downloads', 'أرسل إلى تنزيلات المتصفح'),
  interrupted: L('Interrupted', 'توقف'), failed: L('Failed', 'تعذر'), cancelled: L('Cancelled', 'ألغي'),
}[x.status] || x.status);

/** Same local download history everywhere; browser handoff is not reported as a confirmed write. */
export default function DownloadActivity({ projectId = null, allProjects = false, L = en => en, compact = false }) {
  const [rows] = useStore(EXPORT_KEY, []);
  const [account] = useStore('account', null);
  const [projects] = useStore('projects', []);
  const [more, setMore] = useState(false);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const mine = exportRows(rows, projectId, account?.uid || '', undefined, { allProjects, projects });
  if (!mine.length) return null;
  const go = async (x, fn) => {
    setBusy(x.id); setError('');
    try { await fn(); } catch (e) { if (e?.name !== 'AbortError') setError(e.message || String(e)); } finally { setBusy(''); }
  };
  const recent = more ? mine : mine.slice(0, 5);
  return <section data-download-activity className={compact ? 'space-y-1' : 'rounded-[16px] border border-line bg-card p-3'}>
    <h3 className="flex items-center gap-2 text-[14px] font-semibold"><Download size={17} aria-hidden="true" />{L('Downloads', 'التنزيلات')} <span className="muted font-normal text-[12px]">{mine.length}</span></h3>
    <ul className="divide-y divide-line">
      {recent.map(x => {
        const failed = ['failed', 'interrupted', 'cancelled'].includes(x.status);
        const done = ['saved', 'handed_off'].includes(x.status);
        const Icon = failed ? FileWarning : done ? FileCheck : FileClock;
        return <li key={x.id} className="py-2" data-download-status={x.status}>
          <div className="flex items-center gap-2">
            <Icon size={18} className={failed ? 'text-amber-700 shrink-0' : 'mod-ink shrink-0'} aria-hidden="true" />
            <div className="min-w-0 flex-1">
              <p className="font-semibold text-[13px] [overflow-wrap:anywhere]" dir="auto">{x.name}</p>
              <p className="muted text-[12px]" role={failed ? 'alert' : 'status'}>{statusOf(x, L)}{allProjects && x.projectId ? ` · ${projects.find(p => p.id === x.projectId)?.name || ''}` : ''}{x.size ? ` · ${sizeOf(x.size)}` : ''}{x.artifact ? ` · ${x.artifact}` : ''}{x.version ? ` · v.${x.version.slice(0, 12)}` : ''}</p>
              {x.error && <p className="text-[12px] text-amber-800 [overflow-wrap:anywhere]">{x.error}</p>}
              {x.retentionError && <p className="muted text-[12px]">{L('Download succeeded, but the project copy could not be kept.', 'تم التنزيل، ولكن تعذر حفظ نسخة المشروع.')}</p>}
              {x.path && <p className="muted text-[11px] [overflow-wrap:anywhere]" dir="ltr">Documents/{x.path}</p>}
            </div>
          </div>
          <div className="flex flex-wrap justify-end gap-1">
            {['requested','generating'].includes(x.status) && <button type="button" className="btn-ghost min-h-[44px] px-3 text-[13px]" disabled={Boolean(busy)} onClick={() => go(x, () => cancelExport(x))}>{L('Cancel export','ألغِ التنزيل')}</button>}
            {failed && retryAvailable(x) && <button disabled={Boolean(busy)} className="btn-soft min-h-[44px] px-3 text-[13px]" type="button" onClick={() => go(x, () => retryExport(x))}><RotateCw size={14} />{L('Retry', 'أعد المحاولة')}</button>}
            {done && (x.path || x.retainedId) && <button disabled={Boolean(busy)} className="btn-soft min-h-[44px] px-3 text-[13px]" type="button" onClick={() => go(x, () => openExport(x))}><ExternalLink size={14}/>{x.path || previewableExport(x) ? L('Open', 'افتح') : L('Download again','نزّل مرة أخرى')}</button>}
            {done && x.retainedId && <button disabled={Boolean(busy)} className="btn-soft min-h-[44px] px-3 text-[13px]" type="button" onClick={() => go(x, async () => { const blob = await fileBlob(x.retainedId); if (!blob) throw Error('This copy is no longer kept on this device.'); return shareFile(blob, x.name, x.artifact, {scope:{owner:x.owner,projectId:x.projectId}}); })}><Share2 size={14}/>{L('Share', 'شارك')}</button>}
          </div>
        </li>;
      })}
    </ul>
    {mine.length > 5 && <button type="button" className="btn-ghost min-h-[44px] w-full text-[13px]" onClick={() => setMore(!more)}>{more ? L('Show recent', 'عرض الأحدث') : L('Show all downloads', 'عرض كل التنزيلات')}</button>}
    {error && <p role="alert" className="text-[13px] text-red-700 [overflow-wrap:anywhere]">{error}</p>}
    <p className="muted text-[11px]">{L('History stays on this device. On the web, check your browser Downloads for the completed file.', 'يبقى السجل على هذا الجهاز. تحقّق من تنزيلات المتصفح لاكتمال الملف.')}</p>
  </section>;
}
