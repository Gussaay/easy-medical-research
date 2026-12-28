import { useRef, useState } from 'react';
import { ClipboardPaste, FileUp, Loader2, FileText, ChevronRight, CheckCircle2 } from 'lucide-react';
import { ErrorNote } from './ui.jsx';
import ProjectData from './ProjectData.jsx';
import { studyOf } from '../lib/studies.js';
import { PAPER_ACCEPT } from '../lib/filetypes.js';
import { readManuscript, suggestedStart } from '../lib/manuscript.js';
import { ensureDoc } from '../lib/manudoc.js';
import { prepareManuscript, intakeScope, checkIntakeScope, installManuscript } from '../lib/manuscriptIntake.js';
import { updateProject } from '../lib/projects.js';
import { track, trackStep } from '../lib/analytics.js';
import { pathwayById, routeFor } from '../lib/pathways.js';
import { hasKey } from '../lib/ai.js';
import { startReview } from '../lib/reviewrunner.js';
import { uploadError, withLimit } from '../lib/uploaderror.js';
import { keepHere, keepOriginal } from '../lib/originalfile.js';

export function needsUpload(project) {
  return ['enhance', 'publish'].includes(project.pathway) && !project.manuscript;
}

/**
 * Reads a paper into a project: keeps the text on the device, analyses it,
 * picks where the route starts, and starts the full review in the background.
 * Returns the analysis. Throws when the text is too short to review.
 */
export function takeManuscript(project, name, text, L, figures = {}) {
  const scope = intakeScope(project.id);
  const prepared = prepareManuscript(text, name, L);
  const { text:clean, analysis } = prepared;
  installManuscript(scope, prepared, figures);
  const start = suggestedStart(project.pathway, analysis, Boolean(project.dataId));
  updateProject(project.id, {
    manuscript: { name, at: Date.now(), analysis, checks: null, ai: '' },
    // A draft of a study with its own data is asked for them next (StartFiles.jsx).
    asksData: project.pathway === 'enhance' && start !== 'proposal' && !project.dataId && !project.dataDeclined && studyOf({ ...project, manuscript: { analysis } }) === 'data',
    // A proposal with its data can be the start of a paper, not a paper to check: that is asked once its data are here.
    asksKind: project.pathway === 'enhance' && analysis.kind === 'proposal',
    guide: { ...(project.guide || {}), start, index: 0, log: [], help: [] },
  });
  track('paper_uploaded', { pathway: project.pathway, words: clean.split(/\s+/).length });
  const path = pathwayById(project.pathway);
  const route = path && start ? routeFor(path, start, studyOf({ ...project, manuscript: { analysis } })) : [];
  if (route[0]) {
    track('route_chosen', { pathway: project.pathway, start, steps: route.length, from: 'paper' });
    trackStep('step_reached', { pathway: project.pathway, start, step: route[0].id, index: 0, total: route.length });
  }
  // The full review starts at once, section by section, and carries on in the background.
  ensureDoc(project.id, name);
  if (hasKey()) startReview(project.id, { fresh: true, name });
  return analysis;
}

/** Upload step, shown before the guide's first question. */
export function ManuscriptUpload({ project, L, onOpen }) {
  const input = useRef(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  // Where the copy of the file itself went, in the home the person chose.
  const [copy, setCopy] = useState('');
  const [pasting, setPasting] = useState(false);
  const [pasted, setPasted] = useState('');
  const publish = project.pathway === 'publish';

  const take = (name, text, figures = {}) => takeManuscript(project, name, text, L, figures);

  const onFile = async (file) => {
    if (!file) return;
    setBusy(true); setError(''); setCopy('');
    try { const scope = intakeScope(project.id); const got = await withLimit(readManuscript(file)); checkIntakeScope(scope); await take(file.name, got.text, got.figures); } catch (e) { setError(uploadError(e, L)); setBusy(false); return; }
    // The file itself goes to the home this person chose, through the one gate
    // that knows where that is (lib/filehome.js). A failure here does not undo
    // the paper being read, and it does not get saved somewhere else instead: it
    // says the copy was not saved, and why.
    try {
      const saved = await keepOriginal(project.id, file);
      setCopy(saved.home === 'device'
        ? L('A copy of the file is kept on this device only.', 'نسخة من الملف محفوظة على هذا الجهاز فقط.')
        : L('A copy of the file is saved where your files live.', 'نسخة من الملف محفوظة حيث تحفظ ملفاتك.'));
    } catch (e) { setCopy(e.message || String(e)); }
    setBusy(false);
  };
  const onPaste = async () => {
    setBusy(true); setError('');
    try { await take(L('Pasted text', 'نص ملصوق'), pasted); await keepHere(project.id, '', null); } catch (e) { setError(e.message || String(e)); } finally { setBusy(false); }
  };

  return (
    <>
      <GuideBubble>
        {publish
          ? L('First, upload the paper you want to publish. I will read it, answer what I can from it, and show you what to fix before you submit.', 'أولًا، ارفع الورقة التي تريد نشرها. سأقرؤها وأجيب عما أستطيع منها، وأريك ما يجب إصلاحه قبل الإرسال.')
          : L('First, upload your research: a proposal, a manuscript or a thesis. I will read it, answer what I can from it, and show you the gaps.', 'أولًا، ارفع بحثك: مقترحًا أو مخطوطة أو رسالة. سأقرؤه وأجيب عما أستطيع منه، وأريك الثغرات.')}
        {' '}{publish ? L('If you have the data behind it, add that too, below.', 'وإن كانت لديك بياناته، أضفها أيضًا في الأسفل.') : L('Its data file is needed too: add it below, or right after.', 'ملف بياناته مطلوب أيضًا: أضفه في الأسفل أو بعد ذلك مباشرة.')}
      </GuideBubble>
      <div className="rounded-[20px] border border-line bg-card p-4 shadow-card">
        <input ref={input} type="file" accept={PAPER_ACCEPT} className="hidden"
          onChange={(e) => { onFile(e.target.files?.[0]); e.target.value = ''; }} />
        <button type="button" disabled={busy} onClick={() => input.current?.click()} className="mod-solid flex min-h-[56px] w-full items-center justify-center gap-2 rounded-[16px] px-4 text-[16px] font-semibold">
          {busy ? <Loader2 size={20} className="animate-spin" aria-hidden="true" /> : <FileUp size={20} aria-hidden="true" />}
          {busy ? L('Reading your document…', 'أقرأ المستند…') : L('Upload PDF or Word file', 'ارفع ملف PDF أو Word')}
        </button>
        <p className="muted mt-2 text-center text-[13px] leading-5">{L('It is read on this device. Only its reference list is sent out, to the public indexes (Crossref, PubMed, OpenAlex) to check each reference. The text goes nowhere unless you ask for an AI review.', 'يُقرأ على هذا الجهاز. لا تُرسل منه إلا قائمة المراجع، إلى الفهارس العامة (Crossref وPubMed وOpenAlex) لفحص كل مرجع. لا يُرسل النص إلا إذا طلبت مراجعة بالذكاء الاصطناعي.')}</p>
        {pasting ? (
          <div className="mt-3 space-y-2">
            <textarea className="input min-h-[160px] w-full" dir="auto" value={pasted} onChange={(e) => setPasted(e.target.value)}
              placeholder={L('Paste the whole document, including the reference list', 'الصق المستند كاملًا مع قائمة المراجع')} />
            <button type="button" disabled={busy || !pasted.trim()} onClick={onPaste} className="btn-primary min-h-[48px] w-full">{L('Read this text', 'اقرأ هذا النص')}</button>
          </div>
        ) : (
          <div className="mt-2 flex flex-wrap justify-center gap-2">
            <button type="button" onClick={() => setPasting(true)} className="btn-ghost min-h-[44px] px-3 text-[14px]">
              <ClipboardPaste size={16} aria-hidden="true" /> {L('Paste text instead', 'الصق النص بدلًا من ذلك')}
            </button>
            <button type="button" onClick={() => updateProject(project.id, { manuscript: { skipped: true } })} className="btn-ghost min-h-[44px] px-3 text-[14px]">
              {L('Skip, I will answer the questions', 'تخطَّ، سأجيب عن الأسئلة')}
            </button>
          </div>
        )}
        <ErrorNote error={error} />
        {copy && <p className="muted mt-2 text-[13px] leading-5">{copy}</p>}
      </div>
      <ProjectData project={project} L={L} onOpen={onOpen} compact />
    </>
  );
}

/** Chapters the list never shows as their own card (they hold no suggestions of their own). */
/** The lines of the check that have a page of their own; the page of the document keeps which one is open in its address. */
// The app's words on the upload card: a plain line, not a chat bubble.
function GuideBubble({ children }) {
  return <p className="px-1 text-[15px] leading-6">{children}</p>;
}
