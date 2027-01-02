import { useState } from 'react';
import { Download, FileText, FolderPlus, Share2, Trash2 } from 'lucide-react';
import { ErrorNote } from './ui.jsx';
import { useStore } from '../lib/store.js';
import { FILES_KEY, dropFile, fileBlob, filesOf, keepFile, sizeOf } from '../lib/projectfiles.js';
import { saveToDevice, shareFile } from '../lib/saveFile.js';
import DownloadActivity from './DownloadActivity.jsx';

/** The files kept in one project: what was made here and saved, and what is added by hand. */
export default function ProjectFiles({ project, L }) {
  const [all] = useStore(FILES_KEY, []);
  const [account] = useStore('account', null);
  const [error, setError] = useState('');
  const files = filesOf(all, project.id).filter(x => x.owner == null || x.owner === (account?.uid || ''));
  const go = async (x, fn) => {
    setError('');
    try {
      const blob = await fileBlob(x.id);
      if (!blob) throw new Error(L('This file is not on this device any more.', 'لم يعد هذا الملف على هذا الجهاز.'));
      await fn(blob, x.name, project.name);
    } catch (e) { if (e?.name !== 'AbortError') setError(e.message); }
  };
  const add = async (e) => {
    const picked = [...(e.target.files || [])]; e.target.value = ''; setError('');
    try { for (const f of picked) await keepFile(project.id, f, f.name); } catch (err) { setError(err.message); }
  };
  return (
    <details className="rounded-[16px] border border-line bg-card px-4 py-2.5" data-project-files={files.length} open={files.length > 0 && files.length <= 3}>
      <summary className="flex min-h-[40px] cursor-pointer items-center gap-3">
        <FileText size={20} className="mod-ink shrink-0" aria-hidden="true" />
        <span className="min-w-0 flex-1"><span className="block text-[14px] font-semibold leading-5">{L('Project files', 'ملفات المشروع')}</span>
          <span className="muted block text-[12px] leading-4">{files.length ? L(`${files.length} ${files.length === 1 ? 'file' : 'files'} on this device`, `${files.length} ملفات على هذا الجهاز`) : L('Keep a download here to share it later', 'احفظ هنا ما تنزّله لتشاركه لاحقًا')}</span></span>
      </summary>
      <ul className="divide-y divide-line">
        {files.map((x) => (
          <li key={x.id} className="flex items-center gap-1 py-1">
            <div className="min-h-[44px] min-w-0 flex-1 text-start">
              <span className="block text-[14px] font-semibold leading-5 [overflow-wrap:anywhere]" dir="auto">{x.name}</span>
              <span className="muted block text-[12px] leading-4">{sizeOf(x.size)}{x.artifact ? ` · ${x.artifact}` : ''}{x.version ? ` · v.${x.version.slice(0, 12)}` : ''}, {new Date(x.at).toLocaleDateString(L('en-GB', 'ar-EG-u-nu-latn'), { day: 'numeric', month: 'short', year: 'numeric' })}</span>
            </div>
            <button type="button" onClick={() => go(x, (blob,name) => saveToDevice(blob,name,{ offer:false, projectId:project.id, artifact:x.artifact, version:x.version }))} aria-label={L(`Download ${x.name}`, `نزّل ${x.name}`)} className="grid h-11 w-11 shrink-0 place-items-center"><Download size={17} /></button>
            <button type="button" onClick={() => go(x, (blob,name,title) => shareFile(blob,name,title,{projectId:project.id}))} aria-label={L(`Share ${x.name}`, `شارك ${x.name}`)} className="grid h-11 w-11 shrink-0 place-items-center"><Share2 size={17} /></button>
            <button type="button" onClick={() => { if (window.confirm(L(`Remove “${x.name}” from this project?`, `إزالة «${x.name}» من المشروع؟`))) dropFile(x.id); }} aria-label={L(`Remove ${x.name}`, `أزل ${x.name}`)} className="grid h-11 w-10 shrink-0 place-items-center text-slate-500"><Trash2 size={17} /></button>
          </li>
        ))}
      </ul>
      <label className="btn-ghost mt-1 inline-flex min-h-[44px] cursor-pointer items-center gap-2 px-3 text-[13px]"><FolderPlus size={16} aria-hidden="true" /> {L('Add a file', 'أضف ملفًا')}<input type="file" multiple className="sr-only" onChange={add} /></label>
      <p className="muted pb-1 text-[12px] leading-4">{L('These files stay on this device. They do not follow you to another one.', 'تبقى هذه الملفات على هذا الجهاز ولا تنتقل إلى غيره.')}</p>
      <ErrorNote error={error} />
      <DownloadActivity projectId={project.id} L={L} compact />
    </details>
  );
}
