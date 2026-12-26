import { useEffect, useRef, useState } from 'react';
import { ArrowRight, CheckCircle2, FileUp, Loader2 } from 'lucide-react';
import { ErrorNote } from './ui.jsx';
import ProjectData from './ProjectData.jsx';
import { PAPER_ACCEPT } from '../lib/filetypes.js';
import { projectDataset } from '../lib/projectdata.js';
import { projectProposal, proposalFromText, takeProposal } from '../lib/proposalread.js';
import { EMPTY_GUIDE, updateProject } from '../lib/projects.js';
import { dropDoc, getManuscriptText } from '../lib/manudoc.js';
import { getStore, setStore, uid, useStore } from '../lib/store.js';
import { uploadError, withLimit } from '../lib/uploaderror.js';

const Row = ({ n, done, title, say, children }) => (
  <li className="space-y-3 rounded-[20px] border border-line bg-card p-4 shadow-card" data-start-file={n} data-done={done || undefined}>
    <div className="flex items-start gap-3">
      <span className={`grid h-9 w-9 shrink-0 place-items-center rounded-full text-[15px] font-bold ${done ? 'mod-solid' : 'mod-soft'}`}>{done ? <CheckCircle2 size={18} aria-hidden="true" /> : n}</span>
      <div className="min-w-0 flex-1"><p className="text-[16px] font-semibold leading-6">{title}</p><p className="muted text-[13px] leading-5 [overflow-wrap:anywhere]">{say}</p></div>
    </div>
    {children}
  </li>
);

/** Whether a project of collected data is still being asked for its files. '' when it is not. */
export function startNeeds(project, datasets) {
  if (project?.guide?.start !== 'data' || project.pathway !== 'enhance' || project.filesDone || project.manuscript?.analysis) return '';
  // Asked on this page: it stays until Continue is pressed. A project begun before it existed is asked only for missing data.
  if (project.asksFiles) return 'files';
  if (projectDataset(project, datasets)) return '';
  return 'data';
}

/** The first page of "Data and its proposal": both files, one under the other. */
export default function StartFiles({ project, L }) {
  const [datasets] = useStore('datasets', []);
  const [proposals] = useStore('proposals', []);
  const input = useRef(null);
  useEffect(() => { if (!project.asksFiles) updateProject(project.id, { asksFiles: true }); }, [project.id, project.asksFiles]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const data = projectDataset(project, datasets);
  const prop = projectProposal(project, proposals);
  const onFile = async (file) => {
    if (!file) return;
    setBusy(true); setError('');
    try { await withLimit(takeProposal(project, file)); } catch (e) { setError(uploadError(e, L)); }
    setBusy(false);
  };
  const names = (prop?.named || []).filter((x) => x.role === 'outcome' || x.role === 'exposure');
  return (
    <div className="space-y-3" data-start-files>
      <p className="px-1 text-[15px] leading-6">{L('Two files to begin with: the data you collected, and the proposal it was collected for. The proposal tells the analysis which outcome comes first and what to compare.', 'ملفان للبداية: البيانات التي جمعتها، والمقترح الذي جُمعت من أجله. يحدد المقترح للتحليل النتيجة الأساسية وما يُقارن.')}</p>
      <ol className="space-y-3">
        <Row n={1} done={Boolean(data)} title={L('Your data file', 'ملف بياناتك')} say={data ? L(`${data.name}: ${data.records.length} records, ${data.fields.length} variables`, `${data.name}: ${data.records.length} سجلًا، ${data.fields.length} متغيرًا`) : L('SPSS, Excel or CSV', 'SPSS أو Excel أو CSV')}>
          {!data && <ProjectData project={project} L={L} compact bare />}
        </Row>
        <Row n={2} done={Boolean(prop)} title={L('Its proposal', 'مقترحها')} say={prop ? prop.title || prop.fromFile || '' : L('PDF or Word. It is read on this device.', 'PDF أو Word. يُقرأ على هذا الجهاز.')}>
          <input ref={input} type="file" accept={PAPER_ACCEPT} className="hidden" onChange={(e) => { onFile(e.target.files?.[0]); e.target.value = ''; }} />
          {prop?.fromFile && (names.length
            ? <p className="text-[13px] leading-5">{L('It names', 'يذكر')} {names.slice(0, 4).map((x) => `${x.name} (${x.role === 'outcome' ? L('outcome', 'نتيجة') : L('exposure', 'تعرض')})`).join(', ')}.</p>
            : <p className="text-[13px] leading-5">{L('I found no list of outcomes or exposures in it. You choose them in the analysis.', 'لم أجد فيه قائمة بالنتائج أو التعرضات. ستختارها في التحليل.')}</p>)}
          <button type="button" disabled={busy} onClick={() => input.current?.click()} className={`${prop || !data ? 'btn-soft' : 'mod-solid rounded-[16px]'} flex min-h-[50px] w-full items-center justify-center gap-2 px-4 text-[15px] font-semibold`}>
            {busy ? <Loader2 size={18} className="animate-spin" aria-hidden="true" /> : <FileUp size={18} aria-hidden="true" />} {busy ? L('Reading it…', 'أقرؤه…') : prop ? L('Use another file', 'استخدم ملفًا آخر') : L('Choose the proposal', 'اختر المقترح')}
          </button>
          {!prop && <label className="flex min-h-[44px] items-center gap-2.5 text-[14px]"><input type="checkbox" className="h-5 w-5 shrink-0" checked={Boolean(project.noProposal)} onChange={(e) => updateProject(project.id, { noProposal: e.target.checked })} /> {L('I have no written proposal', 'ليس لدي مقترح مكتوب')}</label>}
          <ErrorNote error={error} />
        </Row>
      </ol>
      <button type="button" disabled={!data || !(prop || project.noProposal)} onClick={() => updateProject(project.id, { filesDone: true })} className="mod-solid flex min-h-[52px] w-full items-center justify-center gap-2 rounded-full px-4 text-[16px] font-semibold disabled:opacity-40">
        {L('Continue', 'تابع')} <ArrowRight size={18} className="flip-rtl" aria-hidden="true" />
      </button>
      {!data && <button type="button" onClick={() => updateProject(project.id, { filesDone: true })} className="btn-ghost min-h-[44px] w-full text-[14px]">{L('My data file is not with me now', 'ملف بياناتي ليس معي الآن')}</button>}
    </div>
  );
}

/** Asked right after a draft is read: the data behind it, or a reason there is none. */
export function DraftData({ project, L }) {
  return (
    <div className="space-y-3" data-draft-data>
      <p className="rounded-[16px] border border-line bg-card px-4 py-3 text-[15px] leading-6">{L('I have your document. Now the data behind it, so that every number in the results is checked against the real ones.', 'مستندك عندي. الآن البيانات التي وراءه، ليُراجع كل رقم في النتائج على الأرقام الحقيقية.')}</p>
      <ProjectData project={project} L={L} compact />
      <div className="space-y-1">
        <button type="button" onClick={() => updateProject(project.id, { asksData: false, dataDeclined: true })} className="btn-soft min-h-[48px] w-full px-4 text-[14px]">{L('This study has no data file (a review, a case report or a proposal)', 'لا ملف بيانات لهذه الدراسة (مراجعة أو تقرير حالة أو مقترح)')}</button>
        <button type="button" onClick={() => updateProject(project.id, { asksData: false })} className="btn-ghost min-h-[44px] w-full px-4 text-[14px]">{L('I will add the data later', 'سأضيف البيانات لاحقًا')}</button>
      </div>
    </div>
  );
}

/** A proposal that came with its data: is the paper still to be written, or is this what should be checked? */
export function ProposalOrDraft({ project, L }) {
  const [error, setError] = useState('');
  const write = () => {
    setError('');
    try {
      const made = proposalFromText(getManuscriptText(project.id), { id: uid(), projectId: project.id, name: project.manuscript?.name || '' });
      setStore('proposals', [made, ...(getStore('proposals', []) || []).filter(Boolean)]);
      dropDoc(project.id);
      updateProject(project.id, { manuscript: null, asksKind: false, asksData: false, asksFiles: true, filesDone: true, guide: { ...EMPTY_GUIDE, start: 'data' } });
    } catch (e) { setError(e.message || String(e)); }
  };
  return (
    <div className="space-y-3" data-proposal-or-draft>
      <p className="rounded-[16px] border border-line bg-card px-4 py-3 text-[15px] leading-6">{L('Your document reads as a proposal, and its data are here. What do you want to do now?', 'يبدو مستندك مقترحًا، وبياناته هنا. ماذا تريد أن تفعل الآن؟')}</p>
      <button type="button" onClick={write} className="mod-solid flex min-h-[56px] w-full items-center justify-center gap-2 rounded-[16px] px-4 text-[15px] font-semibold">{L('Analyse the data and write the paper', 'حلل البيانات واكتب الورقة')} <ArrowRight size={18} className="flip-rtl" aria-hidden="true" /></button>
      <button type="button" onClick={() => updateProject(project.id, { asksKind: false })} className="btn-soft min-h-[52px] w-full px-4 text-[15px]">{L('Check and improve this document', 'افحص هذا المستند وحسّنه')}</button>
      <ErrorNote error={error} />
    </div>
  );
}
