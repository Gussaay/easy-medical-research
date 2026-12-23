import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { CircleAlert, CircleCheck, CircleDashed, CircleX, Download } from 'lucide-react';
import { Page, CopyButton } from '../components/ui.jsx';
import { useArabic } from '../lib/lang.js';
import { getStore, useStore } from '../lib/store.js';
import { saveToDevice } from '../lib/saveFile.js';
import { trustReport } from '../lib/trustReport.js';
import { findJournal } from '../lib/scopus.js';
import { guessParts } from '../lib/refs.js';
import { parseReferenceList } from '../lib/thesisWriting.js';
import { thesisKey, thesisWords } from '../lib/thesisStore.js';
import { projectSubmitInput, submitReport, submitReportText } from '../lib/submitCheck.js';
import { getManuscriptText, useDoc } from '../lib/manudoc.js';
import { changeCount, docText } from '../lib/tracked.js';
import { originalityKey } from '../lib/originalityrunner.js';
import { similarityLine, thinCoverage } from '../components/Originality.jsx';
import { useScopusIndex } from '../components/ScopusWarning.jsx';
import PrismaChecklist from '../components/PrismaChecklist.jsx';
import JournalAudit from '../components/JournalAudit.jsx';
import { detectDesign } from '../lib/manuscript.js';
import IntegrityGate, { textPrint, useGate } from '../components/IntegrityGate.jsx';
import { citationHealth } from '../lib/citationHealth.js';
import { framePieces, gateHints } from '../lib/integrityGates.js';

const STATE = {
  good: [CircleCheck, 'text-green-700', 'bg-green-50'],
  warn: [CircleAlert, 'text-amber-700', 'bg-amber-50'],
  bad: [CircleX, 'text-red-700', 'bg-red-50'],
  unchecked: [CircleDashed, 'text-slate-500', 'bg-slate-50'],
};

const FLAW = {
  duplicate: ['Same as reference', 'مطابق للمرجع'],
  noYear: ['No year', 'بلا سنة'],
  short: ['Too short to find', 'أقصر من أن يُعثر عليه'],
  numbering: ['Number out of sequence', 'رقم خارج التسلسل'],
};

// "Before you submit": the checks the app can run on the text, in one report.
export default function SubmitCheck() {
  const arabic = useArabic();
  const L = (en, ar) => (arabic ? ar : en);
  // The chapters written in the app for the project worked on last; the text in no project only when
  // that one has none. A project with a paper has one document, the paper, so nothing is read twice.
  const [thesisOf] = useState(() => {
    const active = getStore('activeProject', null);
    const paper = (getStore('projects', []) || []).some((p) => p.id === active && p.manuscript?.analysis);
    return active && !paper && thesisWords(active) ? active : '';
  });
  const [savedChapters] = useStore(thesisKey('thesisChapters', thesisOf), []);
  const chapters = Array.isArray(savedChapters) ? savedChapters.filter((c) => c && typeof c === 'object') : [];
  const [savedThesisRefs] = useStore(thesisKey('thesisReferences', thesisOf), '');
  const thesisRefs = typeof savedThesisRefs === 'string' ? savedThesisRefs : '';
  const [savedMeta] = useStore(thesisKey('thesisMeta', thesisOf), {});
  const meta = savedMeta && typeof savedMeta === 'object' ? savedMeta : {};
  const [library] = useStore('library', []);
  const [trust] = useStore('trust', {});
  const [projects] = useStore('projects', []);
  const [datasets] = useStore('datasets', []);
  // Projects with a paper in them: the report reads what the project already has.
  const withPaper = (projects || []).filter((p) => p.manuscript?.analysis);
  const [projectId, setProjectId] = useState(() => {
    const active = getStore('activeProject', null);
    return withPaper.some((p) => p.id === active) ? active : withPaper[0]?.id || '';
  });
  const project = withPaper.find((p) => p.id === projectId) || null;
  const doc = useDoc(project?.id);
  const [savedOrig] = useStore(originalityKey(project?.id), null);
  const originality = savedOrig && savedOrig.at === project?.manuscript?.at ? savedOrig : null;

  const thesisBody = (chapters || []).map((c) => c.body || '').join('\n\n');
  const hasThesis = thesisBody.trim() || String(thesisRefs).trim();
  const [source, setSource] = useState(() => (project ? 'project' : hasThesis ? 'thesis' : 'paste'));
  const pending = source === 'project' && doc ? changeCount(doc) : 0;
  const [body, setBody] = useState('');
  const [refs, setRefs] = useState('');
  const [note, setNote] = useState('');
  const index = useScopusIndex();
  const [showPrisma, setShowPrisma] = useState(false);

  const fromProject = useMemo(() => (source === 'project' && project
    ? projectSubmitInput(project, { text: getManuscriptText(project.id), original: doc ? docText(doc, { accepted: true }) : null, library, originality, trust, datasets })
    : null), [source, project, doc, library, originality, trust, datasets]); // eslint-disable-line react-hooks/exhaustive-deps
  const useBody = fromProject ? fromProject.body : source === 'thesis' ? thesisBody : body;
  const useRefs = fromProject ? fromProject.referencesText : source === 'thesis' ? thesisRefs : refs;

  const report = useMemo(() => {
    const t = trustReport({
      papers: fromProject ? fromProject.papers : library,
      verifyRun: fromProject ? fromProject.verifyRun : getStore('checkRuns', []).at(-1) || null,
      decisions: getStore('evidenceDecisions', {}),
      datasets: fromProject ? fromProject.datasets : datasets,
      aiUses: fromProject ? fromProject.aiUses : trust.all?.aiUses ?? null,
      originality: fromProject ? fromProject.originality : trust.all?.originality || null,
    });
    let scopus = null;
    if (index) {
      scopus = parseReferenceList(useRefs)
        .filter((r) => findJournal(index, { title: guessParts(r.raw).journal || '' }))
        .map((r) => String(r.number));
    }
    const originalityLine = fromProject && originality
      ? { en: similarityLine(originality, (en) => en), ar: similarityLine(originality, (en, ar) => ar), thin: thinCoverage(originality.coverage) }
      : null;
    return submitReport({ body: useBody, referencesText: useRefs, trustItems: t.items, scopus, originalityLine, refsBefore: fromProject?.refsBefore ?? null, inProject: Boolean(fromProject) });
  }, [useBody, useRefs, library, trust, index, fromProject, originality, datasets]);

  const title = source === 'project' ? project?.name || '' : source === 'thesis' ? meta.title || '' : '';
  const gate = useGate('submit', source === 'project' ? `project:${project?.id}` : source === 'thesis' && thesisOf ? `thesis:${thesisOf}` : source, textPrint(`${useBody}\n${useRefs}`));
  const hints = useMemo(() => gateHints({
    report,
    health: source === 'thesis' ? citationHealth(chapters, thesisRefs, library) : null,
    fullText: useBody,
    ...framePieces(useBody),
  }), [report, source, chapters, thesisRefs, library, useBody]); // eslint-disable-line react-hooks/exhaustive-deps
  const text = `${submitReportText(report, title)}\n\nIntegrity checklist: ${gate.done} of ${gate.total} confirmed by the author${gate.open ? ' (not complete)' : ''}.`;
  const flaws = report.items.find((i) => i.id === 'flaws')?.flaws || [];
  const match = report.items.find((i) => i.id === 'match')?.match;

  return (
    <Page title={L('Before you submit', 'قبل الإرسال')} subtitle={L('One report from every check the app can run', 'تقرير واحد من كل فحص يجريه التطبيق')}>
      <section className="card space-y-3">
        <div className="flex flex-wrap gap-2">
          {withPaper.length > 0 && <button className={source === 'project' ? 'btn-primary' : 'btn-soft'} onClick={() => setSource('project')}>{L('My project', 'مشروعي')}</button>}
          {hasThesis && <button className={source === 'thesis' ? 'btn-primary' : 'btn-soft'} onClick={() => setSource('thesis')}>{L('My chapters', 'فصولي')}</button>}
          <button className={source === 'paste' ? 'btn-primary' : 'btn-soft'} onClick={() => setSource('paste')}>{L('Another text', 'نص آخر')}</button>
        </div>
        {source === 'project' && project && (
          <>
            {withPaper.length > 1 && (
              <label className="block text-sm font-semibold">{L('Project', 'المشروع')}
                <select className="input mt-1" value={projectId} onChange={(e) => setProjectId(e.target.value)}>
                  {withPaper.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                </select>
              </label>
            )}
            <p className="muted text-sm" dir="auto">{L(
              `Reading "${project.name}" as it reads now, with its reference list, the ${fromProject?.papers.length || 0} papers saved to it, its reference checks, its originality check and its data file. Nothing to paste.`,
              `أقرأ «${project.name}» كما هو الآن، مع قائمة مراجعه، و${fromProject?.papers.length || 0} ورقة محفوظة فيه، وفحص مراجعه، وفحص أصالته، وملف بياناته. لا حاجة للصق شيء.`)}</p>
            {pending > 0 && <p className="muted text-sm">{L(
              `It includes ${pending} suggested change${pending === 1 ? '' : 's'} you have not accepted or rejected yet. Accept or reject them in Your document to check the final text.`,
              `يشمل ذلك ${pending} تعديلًا مقترحًا لم تقبله أو ترفضه بعد. اقبلها أو ارفضها في مستندك لفحص النص النهائي.`)}</p>}
          </>
        )}
        {source === 'paste' && (
          <>
            <label className="block text-sm font-bold">{L('The text (paper or chapter)', 'النص (ورقة أو فصل)')}
              <textarea className="input mt-1 min-h-[120px]" dir="auto" value={body} onChange={(e) => setBody(e.target.value)}
                placeholder={L('Paste the text with its citations, [1] or (Name 2020)', 'الصق النص مع استشهاداته، [1] أو (Name 2020)')} />
            </label>
            <label className="block text-sm font-bold">{L('The reference list', 'قائمة المراجع')}
              <textarea className="input mt-1 min-h-[110px]" dir="auto" value={refs} onChange={(e) => setRefs(e.target.value)}
                placeholder={L('One reference per line', 'مرجع واحد في كل سطر')} />
            </label>
          </>
        )}
        {source === 'thesis' && (
          <p className="muted text-sm">{L(
            `Reading ${chapters.length} chapters and the reference list from My document, ${thesisOf ? `in “${(projects || []).find((p) => p.id === thesisOf)?.name || 'your project'}”` : 'the text that is in no project'}.`,
            `أقرأ ${chapters.length} فصول وقائمة المراجع من «مستندي»${thesisOf ? ` في «${(projects || []).find((p) => p.id === thesisOf)?.name || 'مشروعك'}»` : '، من النص الذي لا يتبع أي مشروع'}.`)}</p>
        )}
        <p className="text-2xl font-extrabold">{L(`${report.run} of ${report.total} checks run`, `${report.run} من ${report.total} فحوص أُجريت`)}</p>
        <p className="text-sm font-semibold">{L(`${report.fix} to fix, ${report.look} to look at`, `${report.fix} للإصلاح، و${report.look} للمراجعة`)}</p>
        <p className="muted text-[13px]">{L('A check that has not been run shows as not checked. It never counts as a pass. Similarity is never a plagiarism verdict.', 'الفحص الذي لم يُجرَ يظهر كغير مفحوص، ولا يُحسب ناجحًا أبدًا. التشابه ليس حكمًا بالانتحال.')}</p>
      </section>

      {report.items.map((raw) => {
        // In a project, its reference checks, originality check and data file live in the project, so the link goes there.
        const inProject = fromProject && ['trust-verified', 'trust-originality', 'trust-data'].includes(raw.id);
        let item = inProject ? { ...raw, to: `/project/${project.id}`,
          ...(raw.id === 'trust-verified' && !fromProject.verifyRun ? { fix: 'Check the references inside this project.', fixAr: 'افحص المراجع داخل هذا المشروع.' } : {}),
          ...(raw.id === 'trust-originality' && !originality ? { fix: 'Run the originality check inside this project.', fixAr: 'شغّل فحص الأصالة داخل هذا المشروع.' } : {}),
          ...(raw.id === 'trust-data' && !fromProject.datasets.length ? { fix: 'Add the data file inside this project.', fixAr: 'أضف ملف البيانات داخل هذا المشروع.' } : {}) } : raw;
        // The statement is written in the Trust report, for the same project.
        if (raw.id === 'trust-ai') item = { ...item, to: `/trust${fromProject ? `?project=${project.id}` : ''}`, fix: 'Tick what AI helped with in the Trust report, and it writes the statement.', fixAr: 'حدد فيما ساعد الذكاء الاصطناعي في تقرير الموثوقية، فيكتب البيان.' };
        const [Icon, colour, bg] = STATE[item.state];
        return (
          <section key={item.id} className={`card space-y-1.5 ${bg}`}>
            <p className="flex items-center gap-2 font-extrabold"><Icon size={20} className={colour} /> {L(item.en, item.ar)}</p>
            <p className="text-sm" dir="auto">{arabic && item.valueAr ? item.valueAr : item.value}</p>
            {item.note && <p className="muted text-[13px]">{L(item.note, `${item.before} مرجعًا قبل التعديلات المقترحة التي لم تُقبل بعد`)}</p>}
            {item.id === 'flaws' && flaws.length > 0 && (
              <ul className="space-y-1 text-[13px]">
                {flaws.slice(0, 12).map((f, i) => (
                  <li key={i} dir="auto"><b>{L(FLAW[f.kind][0], FLAW[f.kind][1])}{f.kind === 'duplicate' ? ` ${f.other}` : ''}{f.kind === 'numbering' ? ` (${f.got} → ${f.expected})` : ''}:</b> {f.raw.slice(0, 90)}</li>
                ))}
                {flaws.length > 12 && <li className="muted">{L(`and ${flaws.length - 12} more`, `و${flaws.length - 12} أخرى`)}</li>}
              </ul>
            )}
            {item.id === 'match' && match && match.missing.length > 0 && (
              <p className="text-[13px]"><b>{L('Cited with no reference:', 'استشهادات بلا مرجع:')}</b> {match.missing.join(', ')}</p>
            )}
            {item.state !== 'good' && item.fix && <p className="muted text-[13px]">{L(item.fix, item.fixAr)}</p>}
            {item.to && item.state !== 'good' && <Link to={item.to} className="text-sm font-bold text-brand-800 underline">{L('Open the tool', 'افتح الأداة')}</Link>}
          </section>
        );
      })}

      <JournalAudit text={useBody} references={useRefs} />
      {(showPrisma || detectDesign(useBody)?.id === 'sr') ? <PrismaChecklist text={useBody} title={title} scope={source === 'project' ? `project:${project?.id}` : source} />
        : useBody.trim() && <section className="card"><button className="btn-soft" onClick={() => setShowPrisma(true)}>{L('This is a systematic review: show the PRISMA 2020 checklist', 'هذه مراجعة منهجية: اعرض قائمة PRISMA 2020')}</button></section>}

      {useBody.trim() && <IntegrityGate stage="submit" gate={gate} hints={hints} />}

      <section className="card flex flex-wrap gap-2">
        <CopyButton text={text} label={L('Copy the report', 'انسخ التقرير')} />
        <button className="btn-soft" onClick={async () => {
          try { setNote(await saveToDevice(new Blob([text], { type: 'text/plain' }), 'before-you-submit.txt')); } catch (e) { setNote(e.message); }
        }}><Download size={16} /> {L('Save as a file', 'احفظ كملف')}</button>
        {note && <p className="w-full text-sm font-semibold text-brand-900">{note}</p>}
        <p className="muted w-full text-[13px]">{L('The report is in English, ready to attach or send to your supervisor. It checks; it writes nothing for you.', 'التقرير بالإنجليزية، جاهز للإرفاق أو الإرسال لمشرفك. هو يفحص فقط ولا يكتب عنك شيئًا.')}</p>
      </section>
    </Page>
  );
}
