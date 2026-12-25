import { useMemo, useState } from 'react';
import { Download } from 'lucide-react';
import { BusyButton, CalmNote, CopyButton, ErrorNote } from './ui.jsx';
import { getStore, useStore } from '../lib/store.js';
import { saveToDevice } from '../lib/saveFile.js';
import { AI_USES, aiDisclosure, transparencyPack, trustReport } from '../lib/trustReport.js';
import { getEntry } from '../lib/manudoc.js';
import { logTotals } from '../lib/writingHistory.js';
import { markdownToDocx } from '../lib/docx.js';
import { projectSubmitInput } from '../lib/submitCheck.js';
import { savedOriginality } from '../lib/originalityrunner.js';

/** What a journal is told about a piece of work, kept per project, or for all work outside one. */
function useTrust(project) {
  const [library] = useStore('library', []);
  const [datasets] = useStore('datasets', []);
  const [trust, setTrust] = useStore('trust', {});
  const key = project?.id || 'all';
  const mine = trust?.[key] || {};
  const setMine = (change) => setTrust({ ...trust, [key]: { ...mine, ...change } });
  const report = useMemo(() => {
    const from = project?.manuscript?.analysis ? projectSubmitInput(project, { text: '', library, originality: savedOriginality(project), trust, datasets }) : null;
    return trustReport({
      papers: from ? from.papers : project ? library.filter((p) => p.projectId === project.id) : library,
      verifyRun: from ? from.verifyRun : getStore('checkRuns', []).at(-1) || null,
      decisions: getStore('evidenceDecisions', {}), datasets: from ? from.datasets : datasets,
      aiUses: mine.aiUses ?? null, originality: from ? from.originality : mine.originality || null,
    });
  }, [project, library, datasets, trust]); // eslint-disable-line react-hooks/exhaustive-deps
  return { mine, setMine, report };
}

/** The same, on the finding itself: ticked here, then added to the document in one tap. */
export function AiStatementAdd({ project = null, L, onAdd }) {
  const { setMine } = useTrust(project);
  const [uses, setUses] = useState(null);
  const [note, setNote] = useState('');
  const text = uses ? aiDisclosure(uses) : '';
  const box = (on, label, flip) => <label key={label} className="flex min-h-[44px] items-center gap-2.5 text-[14px] leading-5"><input type="checkbox" className="h-5 w-5 shrink-0" checked={on} onChange={flip} /> {label}</label>;
  return (
    <div className="space-y-2" data-ai-statement="true">
      <p className="text-[13px] font-semibold leading-5">{L('Tick what applied:', 'ضع علامة على ما ينطبق:')}</p>
      {AI_USES.map((u) => box((uses || []).includes(u.id), L(u.en, u.ar), () => setUses((x) => { const next = (x || []).includes(u.id) ? x.filter((y) => y !== u.id) : [...(x || []), u.id]; return next.length ? next : null; })))}
      {box(Array.isArray(uses) && !uses.length, L('No AI was used', 'لم يُستخدم الذكاء الاصطناعي'), () => setUses((x) => (Array.isArray(x) && !x.length ? null : [])))}
      {text && <p className="rounded-[12px] bg-surface-wash p-3 text-[14px] leading-6" dir="ltr" lang="en">{text}</p>}
      <BusyButton disabled={!text} onClick={() => { try { onAdd(text); setMine({ aiUses: uses }); } catch (e) { setNote(e.message || String(e)); } }} className="mod-solid inline-flex min-h-[44px] items-center gap-1.5 rounded-full px-5 text-[14px] font-semibold disabled:opacity-50">{L('Add', 'أضف')}</BusyButton>
      <CalmNote>{note}</CalmNote>
    </div>
  );
}

/** The AI-use statement a journal asks for: tick what applied, and it writes itself. */
export function AiStatement({ project = null, L }) {
  const { mine, setMine, report } = useTrust(project);
  const uses = mine.aiUses;
  const toggle = (id) => setMine({ aiUses: (uses || []).includes(id) ? uses.filter((x) => x !== id) : [...(uses || []), id] });
  return (
    <div className="space-y-3" data-ai-statement="true">
      <p className="muted text-[14px] leading-6">{L('Most journals ask how AI was used. Tick what applied, and the statement is written for you.', 'تطلب معظم المجلات بيان كيفية استخدام الذكاء الاصطناعي. حدد ما ينطبق فيُكتب البيان لك.')}</p>
      <div className="space-y-1">
        {AI_USES.map((u) => (
          <label key={u.id} className="flex min-h-[40px] items-center gap-2 text-[14px]">
            <input type="checkbox" checked={(uses || []).includes(u.id)} onChange={() => toggle(u.id)} /> {L(u.en, u.ar)}
          </label>
        ))}
        <label className="flex min-h-[40px] items-center gap-2 text-[14px]">
          <input type="checkbox" checked={Array.isArray(uses) && !uses.length} onChange={() => setMine({ aiUses: Array.isArray(uses) && !uses.length ? null : [] })} />
          {L('No AI was used', 'لم يُستخدم الذكاء الاصطناعي')}
        </label>
      </div>
      {report.disclosure && (
        <>
          <p className="rounded-2xl bg-slate-50 p-3 text-[14px] leading-6" dir="ltr" lang="en">{report.disclosure}</p>
          <CopyButton text={report.disclosure} label={L('Copy the statement', 'انسخ البيان')} />
        </>
      )}
    </div>
  );
}

/** One Word file for a submission: the checks, the statement, who wrote what, and the claims checked. */
export function TransparencyPack({ project = null, L }) {
  const { report } = useTrust(project);
  const [note, setNote] = useState('');
  const [error, setError] = useState('');
  const claims = report.items.find((i) => i.id === 'claims') ;
  const save = async () => {
    setError('');
    try {
      const log = project ? getEntry(project.id)?.log || [] : [];
      const md = transparencyPack({ title: project?.name || '', report, totals: log.length ? logTotals(log) : null, decisions: getStore('evidenceDecisions', {}) });
      setNote(await saveToDevice(markdownToDocx(md, 'Transparency pack'), `transparency-pack${project ? `-${project.name.replace(/[^\p{L}\p{N} _-]/gu, '').slice(0, 40)}` : ''}.docx`));
    } catch (e) { setError(e.message || String(e)); }
  };
  return (
    <div className="space-y-2">
      <p className="text-[14px] font-semibold">{L('Transparency pack', 'ملف الشفافية')}</p>
      <p className="muted text-[14px] leading-6">{L('One Word file to attach: the checks, the AI-use statement, how many words are yours and how many came from the app, and the claims you checked against their sources.', 'ملف Word واحد ترفقه: الفحوص، وبيان استخدام الذكاء الاصطناعي، وعدد كلماتك وما جاء من التطبيق، والادعاءات التي راجعتها مع مصادرها.')}</p>
      {claims && <p className="text-[13px] leading-5">{L(claims.en, claims.ar)}: {claims.value}</p>}
      <button type="button" className="btn-soft inline-flex min-h-[44px] items-center gap-1.5 px-4 text-[14px]" onClick={save}><Download size={16} aria-hidden="true" /> {L('Save the transparency pack (Word)', 'احفظ ملف الشفافية (Word)')}</button>
      {note && <p className="text-[13px] font-semibold text-brand-900">{note}</p>}
      <ErrorNote error={error} />
    </div>
  );
}
