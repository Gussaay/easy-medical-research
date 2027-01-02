import { useEffect, useState } from 'react';
import { Check, FolderPlus, X } from 'lucide-react';
import { useStore } from '../lib/store.js';
import { useArabic } from '../lib/lang.js';
import { keepFile, onSaved } from '../lib/projectfiles.js';

/** After any download: keep the same file in the project, so it can be opened and shared from there. */
export default function SavedFile() {
  const arabic = useArabic();
  const L = (en, ar) => (arabic ? ar : en);
  const [account] = useStore('account', null);
  const [projects] = useStore('projects', []);
  const [file, setFile] = useState(null);
  const [said, setSaid] = useState('');
  const [failed, setFailed] = useState(false);
  useEffect(() => onSaved((x) => { setFile(x); setSaid(''); setFailed(false); }), []);
  useEffect(() => {
    if (!file) return undefined;
    const t = setTimeout(() => setFile(null), said ? 5000 : 15000);
    return () => clearTimeout(t);
  }, [file, said]);
  // Bind the offer to the project and account at export time, not the page now open.
  const project = file && file.owner === (account?.uid || '') && projects.find((x) => x?.id === file.projectId);
  if (!file || !project) return null;
  const keep = async () => {
    try { setFailed(false); await keepFile(project.id, file.blob, file.name, { expectedOwner: file.owner }); setSaid(L(`Saved in “${project.name}”.`, `حُفظ في «${project.name}».`)); } catch (e) { setFailed(true); setSaid(e?.message || L('It could not be kept here.', 'تعذر حفظه هنا.')); }
  };
  return (
    <div role="status" dir={arabic ? 'rtl' : 'ltr'} data-saved-file="true" className="fixed inset-x-3 z-[60] mx-auto flex max-w-md items-center gap-2 rounded-2xl border border-line bg-card px-3 py-2 text-[13px] leading-5 shadow-lg"
      style={{ bottom: 'calc(88px + env(safe-area-inset-bottom, 0px))' }}>
      <span className="min-w-0 flex-1 [overflow-wrap:anywhere]" dir="auto">{said || file.name}</span>
      {said && !failed ? <Check size={16} className="shrink-0 text-emerald-700" aria-hidden="true" />
        : <button type="button" onClick={keep} className="btn-soft min-h-[44px] shrink-0 px-3 text-[13px]"><FolderPlus size={16} aria-hidden="true" /> {failed ? L('Retry', 'أعد المحاولة') : L('Save to project files', 'احفظه في ملفات المشروع')}</button>}
      <button type="button" onClick={() => setFile(null)} aria-label={L('Close', 'إغلاق')} className="grid h-11 w-9 shrink-0 place-items-center"><X size={16} /></button>
    </div>
  );
}
