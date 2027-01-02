import { useEffect, useRef, useState } from 'react';
import { Link2 } from 'lucide-react';
import { getStore, useStore } from '../../lib/store.js';
import { reviewRequest } from '../../lib/reviewLinkClient.js';

/** Recovery control for owners even after a project was removed offline or a
 * document was replaced. No link tokens, reviewer content or background fetch. */
export default function ReviewLinkSettings({ L = en=>en }) {
  const [account] = useStore('account',null);
  const [projects] = useStore('projects',[]);
  const [shown,setShown] = useState(false);
  const [links,setLinks] = useState([]);
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState('');
  const scope=useRef('');
  scope.current=account?.uid||'';
  useEffect(()=>{setShown(false);setLinks([]);setError('');setBusy(false);},[account?.uid]);
  async function run(action,extra={}) {
    const uid=scope.current;
    if(!uid||busy||getStore('account',null)?.uid!==uid)return;
    setBusy(true);setError('');
    try{
      const r=await reviewRequest(action,{...extra,expectedUid:uid});
      if(scope.current!==uid||getStore('account',null)?.uid!==uid)return;
      if(action==='listAll')setLinks(r.links||[]);
      else setLinks(xs=>xs.map(x=>x.id===r.link.id?{...x,...r.link}:x));
    }catch(e){if(scope.current===uid)setError(e.message);}
    finally{if(scope.current===uid)setBusy(false);}
  }
  if(!account?.uid)return null;
  return <section className="card space-y-2" data-review-link-settings>
    <h2 className="flex items-center gap-2 text-[17px] font-semibold"><Link2 size={19} className="text-brand-700"/>{L('Shared review links','روابط المراجعة المشتركة')}</h2>
    <p className="muted text-sm">{L('Manage or revoke links to any document you shared, including projects no longer on this device.','أدر أو ألغِ روابط أي مستند شاركته، بما في ذلك مشاريع غير موجودة على هذا الجهاز.')}</p>
    {!shown?<button type="button" className="btn-soft w-full justify-center" onClick={()=>{setShown(true);run('listAll');}}>{L('Manage review links','إدارة روابط المراجعة')}</button>:<>
      <button type="button" className="btn-soft" disabled={busy} onClick={()=>run('listAll')}>{busy?L('Checking…','جارٍ التحقق…'):L('Refresh links','تحديث الروابط')}</button>
      {error && <p className="text-red-700 text-sm" role="alert">{error}</p>}
      {!busy&&!error&&!links.length&&<p className="muted text-sm">{L('No review links.','لا توجد روابط مراجعة.')}</p>}
      {links.map(link=>{
        const project=projects.find(p=>p.id===link.projectId);
        const active=!link.revokedAt&&link.expiresAt>Date.now();
        return <article className="border-t py-3 space-y-1" key={link.id}>
          <p className="font-semibold text-sm break-words" dir="auto">{link.title} · {link.reviewerLabel}</p>
          <p className="muted text-xs">{project?.name||L('Project removed or not on this device','المشروع محذوف أو غير موجود على هذا الجهاز')} · {active?L('Active','نشط'):link.revokedAt?L('Revoked','ملغى'):L('Expired','منتهي')}</p>
          {active&&<button type="button" className="btn-soft" onClick={()=>run('revoke',{shareId:link.id})} disabled={busy}>{L('Revoke link','إلغاء الرابط')}</button>}
          {!project&&<button type="button" className="btn-soft" disabled={busy} onClick={async()=>{
            if(!window.confirm(L('Permanently delete the review snapshots and feedback for this removed project? All its review links will stop working and new sharing for this project identity will remain closed.','هل تحذف نهائيًا نسخ المراجعة والملاحظات لهذا المشروع؟ ستتوقف جميع روابطه ولن يُمكن إنشاء روابط جديدة له.')))return;
            const uid=scope.current;setBusy(true);setError('');
            try{
              await reviewRequest('closeProject',{expectedUid:uid,projectId:link.projectId,confirmed:true});
              if(scope.current===uid)setLinks(xs=>xs.filter(x=>x.projectId!==link.projectId));
            }catch(e){if(scope.current===uid)setError(e.message);}
            finally{if(scope.current===uid)setBusy(false);}
          }}>{L('Close and delete project review copies','إغلاق وحذف نسخ مراجعة المشروع')}</button>}
        </article>;
      })}
    </>}
  </section>;
}
