import { useEffect, useState } from 'react';
import { AlertTriangle, Trash2 } from 'lucide-react';
import { Sheet } from './ui.jsx';
import { getStore, useStore } from '../lib/store.js';
import { reviewRequest } from '../lib/reviewLinkClient.js';
import { deleteProject, projectStoresFor } from '../lib/projects.js';
import { ownedByProject } from '../lib/projectdelete.js';
import { filesOf } from '../lib/projectfiles.js';
import { thesisWords } from '../lib/thesisStore.js';

/**
 * Deleting a project, asked inside the app: the dialog names the project, says
 * what goes with it, and only the red button deletes anything. It replaces the
 * delete that sat inside "Project settings" on the project page and nowhere else,
 * so a project could not be removed from the projects list at all, and the only
 * way out of a project was "Start again" (owner, 18 Dec 2026). No browser
 * confirm(), no single tap with an undo toast.
 */
export default function DeleteProjectDialog({ project, L, open, onClose, onDeleted }) {
  const [library] = useStore('library', []);
  const [manuscripts] = useStore('manuscripts', []);
  const [datasets] = useStore('datasets', []);
  const [toolWork] = useStore('toolWork', []);
  const [copies] = useStore('submissionCopies', []);
  const [proposals] = useStore('proposals', []);
  const [pipelines] = useStore('pipelines', []);
  const [reading] = useStore('reading', []);
  const [kept] = useStore('projectFiles', []);
  // Papers are shared across projects, so they stay unless the person ticks the box.
  const [withPapers, setWithPapers] = useState(false);
  const [account] = useStore('account',null);
  const [reviewCount,setReviewCount] = useState(null);
  const [reviewError,setReviewError] = useState('');
  const [busy,setBusy] = useState(false);
  const [offlineOk,setOfflineOk] = useState(false);
  useEffect(()=>{
    let alive=true;
    setReviewCount(null);setReviewError('');setOfflineOk(false);setBusy(false);
    if(open&&project?.id&&account?.uid){
      reviewRequest('listProject',{expectedUid:account.uid,projectId:project.id})
        .then(r=>{if(alive)setReviewCount((r.links||[]).filter(x=>!x.revokedAt&&x.expiresAt>Date.now()).length);})
        .catch(()=>{if(alive)setReviewCount('unknown');});
    }
    return()=>{alive=false;};
  },[open,project?.id,account?.uid]);
  const safeClose=()=>{if(!busy)onClose();};
  const remove=async()=>{
    if(busy)return;
    const uid=account?.uid;
    const valid=()=>getStore('account',null)?.uid===uid&&(getStore('projects',[])||[]).some(x=>x.id===project.id);
    if(!valid())return;
    setBusy(true);setReviewError('');
    if(uid&&!offlineOk){
      if(navigator.onLine===false){setReviewError(L('You are offline.','أنت غير متصل بالإنترنت.'));setBusy(false);return;}
      try{await reviewRequest('closeProject',{expectedUid:uid,projectId:project.id,confirmed:true});}
      catch(e){setReviewError(e.message);setBusy(false);return;}
    }
    if(!valid()){setBusy(false);return;}
    const gone=deleteProject(project.id,{withPapers:counts.papers>0?withPapers:true});
    setBusy(false);onClose();if(onDeleted)onDeleted(gone);
  };
  if (!project) return null;
  const name = (project.name || '').trim() || L('Untitled project', 'مشروع بلا اسم');
  const short = name.length > 18 ? `${name.slice(0, 17)}…` : name;
  const counts = ownedByProject(
    { ...projectStoresFor(project), library, manuscripts, datasets, toolWork, submissionCopies: copies, proposals, pipelines, reading },
    project.id,
  );
  const lines = [];
  if (counts.paper) lines.push(L('Its paper, with every change made to it', 'ورقته، وكل تعديل جرى عليها'));
  if (counts.dataset) {
    const n = Array.isArray(counts.dataset.records) ? counts.dataset.records.length : 0;
    lines.push(L(`Its data file “${counts.dataset.name}”${n ? ` (${n} records)` : ''}`, `ملف بياناته «${counts.dataset.name}»${n ? ` (${n} سجلًا)` : ''}`));
  }
  if (counts.paper) lines.push(L('The readings of its paper and the reference checks made for it', 'قراءات ورقته وفحوص مراجعه'));
  if (counts.toolWork) lines.push(L(`${counts.toolWork} saved tool ${counts.toolWork === 1 ? 'result' : 'results'}`, `${counts.toolWork} نتيجة محفوظة من الأدوات`));
  if (counts.copies) lines.push(L(`${counts.copies} submission ${counts.copies === 1 ? 'copy' : 'copies'} made for journals`, `${counts.copies} نسخة تقديم لمجلات`));
  if (counts.pipelines) lines.push(L(`${counts.pipelines} literature ${counts.pipelines === 1 ? 'search' : 'searches'}`, `${counts.pipelines} بحث أدبيات`));
  if (counts.proposals) lines.push(L('Its research proposal', 'مقترحه البحثي'));
  const files = filesOf(kept, project.id).length;
  if (files) lines.push(L(`${files} ${files === 1 ? 'file' : 'files'} saved in it`, `${files} ملفات محفوظة فيه`));
  const thesis = thesisWords(project.id);
  if (thesis) lines.push(L(`Its thesis text (${thesis} words)`, `نص رسالته (${thesis} كلمة)`));
  lines.push(L('Its figures and drafts, and its place in the stages', 'رسومه ومسوداته، وموضعه في المراحل'));
  return (
    <Sheet open={open} onClose={safeClose} title={L('Delete project', 'حذف المشروع')}
      footer={(
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" onClick={safeClose} disabled={busy} className="btn-ghost min-h-[48px] flex-1 px-4 text-[15px]">
            {L('Keep it', 'أبقِه')}
          </button>
          <button type="button" data-delete-project="confirm"
            onClick={remove} disabled={busy}
            className="inline-flex min-h-[48px] flex-1 items-center justify-center gap-2 whitespace-nowrap rounded-[14px] bg-red-600 px-4 text-[15px] font-semibold text-white">
            <Trash2 size={17} aria-hidden="true" /> {busy?L('Closing review links…','جارٍ إغلاق روابط المراجعة…'):L(`Delete “${short}”`, `احذف «${short}»`)}
          </button>
        </div>
      )}>
      <p className="text-[16px] font-semibold leading-6" data-delete-project="name">
        {L(`You are about to delete “${name}”.`, `أنت على وشك حذف «${name}».`)}
      </p>
      <p className="text-[14px] leading-6">
        {L('This cannot be undone. Everything kept for this project goes, from this device and from your account:', 'لا يمكن التراجع عن هذا. كل ما حُفظ لهذا المشروع يُحذف، من هذا الجهاز ومن حسابك:')}
      </p>
      <ul className="space-y-1.5 ps-1 text-[14px] leading-6">
        {lines.map((line) => (
          <li key={line} className="flex items-start gap-2">
            <span className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-red-500" aria-hidden="true" />
            <span className="min-w-0">{line}</span>
          </li>
        ))}
      </ul>
      {counts.papers > 0 && (
        <label className="flex items-start gap-2 rounded-[14px] border border-line bg-surface-wash px-3 py-2.5 text-[14px] leading-6">
          <input type="checkbox" className="mt-1.5 h-4 w-4 shrink-0" checked={withPapers} onChange={(e) => setWithPapers(e.target.checked)} />
          <span className="min-w-0">
            {L(`Also delete its ${counts.papers} ${counts.papers === 1 ? 'paper' : 'papers'} from your library. Unticked, the ${counts.papers === 1 ? 'paper stays' : 'papers stay'} there, unfiled.`,
              `احذف أيضًا ${counts.papers} ${counts.papers === 1 ? 'ورقة' : 'ورقة'} من مكتبتك. إن أزلت العلامة بقيت في المكتبة بلا مشروع.`)}
          </span>
        </label>
      )}
      {account?.uid && <div className="rounded-xl border p-3 text-sm space-y-2">
        <p className="font-semibold">{L('Shared review links','روابط المراجعة المشتركة')}</p>
        <p>{reviewCount==='unknown'?L('The live link count could not be checked.','تعذر التحقق من عدد الروابط النشطة.'):reviewCount==null?L('Checking links…','جارٍ التحقق من الروابط…'):`${reviewCount} ${L('active links','روابط نشطة')}`}</p>
        <p>{L('Deleting online closes every link and removes its shared review snapshot and feedback. Copies a reviewer already downloaded cannot be recalled.','الحذف عبر الإنترنت يغلق كل رابط ويحذف نسخة المراجعة والملاحظات. لا يمكن استرجاع النسخ التي حمّلها المراجع.')}</p>
        {reviewError&&<div className="space-y-2 text-red-800"><p role="alert">{L('Could not verify that review links were closed. No project was deleted.','تعذر تأكيد إغلاق روابط المراجعة. لم يُحذف المشروع.')} {reviewError}</p>
          <label className="flex items-start gap-2"><input type="checkbox" checked={offlineOk} onChange={e=>setOfflineOk(e.target.checked)}/>{L('Delete anyway. I understand shared text may remain accessible until expiry. I can revoke or close these links later in Settings → Shared review links.','احذف رغم ذلك. أفهم أن النص المشترك قد يبقى متاحًا حتى انتهاء الصلاحية. يمكنني إلغاء الروابط لاحقًا في الإعدادات ← روابط المراجعة المشتركة.')}</label>
        </div>}
      </div>}
      <p className="flex items-start gap-2 rounded-[14px] bg-amber-50 px-3 py-2.5 text-[13px] leading-5 text-amber-900 dark:bg-amber-900/30 dark:text-amber-100">
        <AlertTriangle size={16} className="mt-0.5 shrink-0" aria-hidden="true" />
        <span>{L('No other project is touched.', 'لا يُمس أي مشروع آخر.')}</span>
      </p>
    </Sheet>
  );
}

/** A visible "Delete this project" row for the project's own page: not buried in settings. */
export function DeleteProjectRow({ project, L, onDeleted }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)}
        className="flex min-h-[56px] w-full items-center gap-3 rounded-[16px] border border-line bg-card px-4 py-2.5 text-start hover:bg-surface-wash">
        <Trash2 size={20} className="shrink-0 text-red-600" aria-hidden="true" />
        <span className="min-w-0 flex-1">
          <span className="block text-[14px] font-semibold leading-5 text-red-700 dark:text-red-300">{L('Delete this project', 'احذف هذا المشروع')}</span>
          <span className="muted block text-[12px] leading-4">{L('You will be asked first, and told what goes with it.', 'سنؤكد قبل الحذف، ونبيّن ما سيُحذف معه.')}</span>
        </span>
      </button>
      <DeleteProjectDialog project={project} L={L} open={open} onClose={() => setOpen(false)} onDeleted={onDeleted} />
    </>
  );
}
