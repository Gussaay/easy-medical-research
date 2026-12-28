import { ErrorReport } from './ui.jsx';
import { useEffect, useState } from 'react';
import { Loader2, Sparkles, Wand2, X } from 'lucide-react';
import { Sheet } from './ui.jsx';
import ReviewerReport from './ReviewerReport.jsx';
import { getStore, useStore } from '../lib/store.js';
import { updateProject } from '../lib/projects.js';
import { getDoc, getManuscriptText, saveDoc } from '../lib/manudoc.js';
import { safeRewrite } from '../lib/textEngine.js';
import { applyFix } from '../lib/tracked.js';

// A review by Claude, for the app's owner only. The paper is queued in
// Firestore; a GitHub Actions job runs Claude with the owner's own token and
// writes the review and fixes back. Shown only to the super user: Firestore
// refuses anyone else's job, and the job checks again.

const POLL = 30000;

export function isOwner(account) {
  return Boolean(account?.uid) && account.role === 'super_user';
}

export default function ClaudeReview({ project, L, arabic, onShow }) {
  const [account] = useStore('account', null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [open, setOpen] = useState(false);
  const ms = project.manuscript;
  const c = ms?.claude || null;
  const waiting = c && (c.status === 'queued' || c.status === 'running');

  const latest = () => getStore('projects', []).find((p) => p.id === project.id)?.manuscript || ms;
  const saveClaude = (change) => {
    const now = latest();
    updateProject(project.id, { manuscript: { ...now, claude: { ...(now.claude || {}), ...change } } });
  };

  // While Claude works, look for the answer every half minute.
  useEffect(() => {
    if (!waiting || !c?.job) return undefined;
    let stop = false;
    const look = async () => {
      try {
        const { readClaudeJob, dropClaudeJob } = await import('../lib/cloud.js');
        const job = await readClaudeJob(c.job);
        if (stop) return;
        if (!job) { saveClaude({ status: 'failed', error: L('The review request was removed. Try again.', 'حُذف طلب المراجعة. حاول مجددًا.') }); return; }
        if (job.status === 'done') {
          saveClaude({ status: 'done', report: job.report, fixes: job.fixes, doneAt: Date.now(), applied: 0 });
          dropClaudeJob(c.job);
        } else if (job.status === 'failed') {
          saveClaude({ status: 'failed', error: job.error });
          dropClaudeJob(c.job);
        } else if (job.status !== c.status) {
          saveClaude({ status: job.status });
        }
      } catch { /* offline: look again later */ }
    };
    look();
    const t = setInterval(look, POLL);
    return () => { stop = true; clearInterval(t); };
  }, [waiting, c?.job]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!isOwner(account) || !ms?.analysis) return null;

  const start = async () => {
    setBusy(true); setError('');
    try {
      const text = getManuscriptText(project.id);
      if (!text) throw new Error(L('The text of your paper is not on this device. Upload it again.', 'نص ورقتك غير موجود على هذا الجهاز. ارفعه مجددًا.'));
      const { queueClaudeReview } = await import('../lib/cloud.js');
      const job = await queueClaudeReview({
        projectId: project.id, title: ms.analysis.facts?.title || project.name, text, language: arabic ? 'Arabic' : 'English',
      });
      saveClaude({ job, status: 'queued', at: Date.now(), error: '', report: c?.report || '', fixes: c?.fixes || [] });
      setOpen(false);
    } catch (e) { setError(e.message || String(e)); } finally { setBusy(false); }
  };

  const cancel = async () => {
    if (c?.job) { try { const { dropClaudeJob } = await import('../lib/cloud.js'); await dropClaudeJob(c.job); } catch { /* gone */ } }
    saveClaude({ status: c?.report ? 'done' : '', job: '' });
  };

  /** Every fix Claude suggested goes into the paper as a tracked change by Claude. */
  const applyAll = () => {
    let doc = getDoc(project.id, ms.name);
    if (!doc) { setError(L('The text of your paper is not on this device. Upload it again.', 'نص ورقتك غير موجود على هذا الجهاز. ارفعه مجددًا.')); return; }
    let put = 0; let first = '';
    const rejected = [];
    for (const f of c.fixes || []) {
      if (!safeRewrite(f.find, f.replace)) { rejected.push(f); continue; }
      try {
        const out = applyFix(doc, { kind: 'replace', find: f.find, text: f.replace, why: f.why, by: 'Claude' });
        const now = (d) => { const p = d.paras.find((x) => x.id === out.id); return p ? (p.t ?? p.o) : ''; };
        if (now(out.doc) !== now(doc)) { doc = out.doc; put += 1; first = first || out.id; }
      } catch { /* that passage changed since */ }
    }
    saveDoc(project.id, doc);
    saveClaude({ applied: put });
    if (rejected.length) setError(`${rejected.length} proposed changes were not applied because the scientific-content safeguards did not pass. Review them manually.`);
    setOpen(false);
    onShow?.(first);
  };

  const fixes = c?.fixes?.length || 0;
  return (
    <div className="mt-3 rounded-[14px] border border-brand-200 p-3">
      <p className="flex items-center gap-2 text-[14px] font-semibold">
        <Sparkles size={16} className="text-brand-700" aria-hidden="true" /> {L('Claude review', 'مراجعة Claude')}
        <span className="muted text-[12px] font-normal">{L('only you see this', 'تظهر لك وحدك')}</span>
      </p>
      {waiting ? (
        <div className="mt-2 space-y-2">
          <p className="flex items-start gap-2 text-[13px] leading-5">
            <Loader2 size={15} className="mt-0.5 shrink-0 animate-spin" aria-hidden="true" />
            {L('Claude is reading your paper. It usually takes 5 to 15 minutes, and you can leave this page.', 'يقرأ Claude ورقتك. يستغرق ذلك عادة من 5 إلى 15 دقيقة، ويمكنك مغادرة هذه الصفحة.')}
          </p>
          <button type="button" onClick={cancel} className="btn-ghost inline-flex min-h-[36px] items-center gap-1.5 px-3 text-[13px]"><X size={14} aria-hidden="true" /> {L('Cancel', 'إلغاء')}</button>
        </div>
      ) : c?.status === 'done' && c.report ? (
        <div className="mt-2 space-y-2">
          <p className="text-[13px] leading-5">
            {c.applied
              ? L(`Claude's ${c.applied} ${c.applied === 1 ? 'fix is' : 'fixes are'} in your document as tracked changes.`, `إصلاحات Claude (${c.applied}) في مستندك كتعديلات متتبَّعة.`)
              : L(`Claude's review is ready, with ${fixes} suggested ${fixes === 1 ? 'fix' : 'fixes'}.`, `مراجعة Claude جاهزة، ومعها ${fixes} إصلاحات مقترحة.`)}
          </p>
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={() => setOpen(true)} className="btn-soft inline-flex min-h-[40px] items-center px-3 text-[13px]">{L('Open the review', 'افتح المراجعة')}</button>
            {fixes > 0 && !c.applied && (
              <button type="button" onClick={applyAll} className="mod-solid inline-flex min-h-[40px] items-center gap-1.5 rounded-full px-3 text-[13px] font-semibold">
                <Wand2 size={14} aria-hidden="true" /> {L(`Put ${fixes} ${fixes === 1 ? 'fix' : 'fixes'} in my document`, `ضع ${fixes} إصلاحات في مستندي`)}
              </button>
            )}
          </div>
        </div>
      ) : (
        <div className="mt-2 space-y-2">
          {c?.status === 'failed' && c.error && <p className="text-[13px] font-semibold text-red-700">{c.error}</p>}
          <p className="muted text-[13px] leading-5">{L('Claude reads the whole paper, writes a reviewer\'s report and suggests fixes you can accept or undo. It uses your own Claude plan via GitHub Actions. The full paper leaves this device only with your consent.', 'يقرأ Claude الورقة كلها، ويكتب تقرير مراجع، ويقترح إصلاحات يمكنك قبولها أو التراجع عنها. يستخدم اشتراكك في Claude.')}</p>
          <button type="button" disabled={busy} onClick={start} className="mod-solid inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-[14px] px-4 text-[14px] font-semibold">
            {busy ? <Loader2 size={16} className="animate-spin" aria-hidden="true" /> : <Sparkles size={16} aria-hidden="true" />} {c?.status === 'failed' ? L('Try again', 'حاول مجددًا') : L('Review with Claude', 'راجع مع Claude')}
          </button>
        </div>
      )}
      <ErrorReport error={error} />
      {error && <p className="mt-2 text-[13px] font-semibold text-red-700">{error}</p>}
      <Sheet open={open} onClose={() => setOpen(false)} title={L('Claude\'s review', 'مراجعة Claude')}>
        <ReviewerReport report={c?.report || ''} at={c?.doneAt} title={ms.analysis.facts?.title || project.name} busy={busy} step="" error="" onAgain={start} L={L}
          savedNote={L('Saved in the app. Ask again any time for a new review of the current text.', 'محفوظة في التطبيق. اطلب مراجعة جديدة للنص الحالي متى شئت.')} />
        {fixes > 0 && !c?.applied && (
          <button type="button" onClick={applyAll} className="mod-solid mt-3 inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-[14px] px-4 text-[14px] font-semibold">
            <Wand2 size={16} aria-hidden="true" /> {L(`Put ${fixes} ${fixes === 1 ? 'fix' : 'fixes'} in my document`, `ضع ${fixes} إصلاحات في مستندي`)}
          </button>
        )}
      </Sheet>
    </div>
  );
}
