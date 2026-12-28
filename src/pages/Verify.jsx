import { ErrorReport } from '../components/ui.jsx';
import { useDraft } from '../lib/toolwork.js';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { BadgeCheck, Loader2, RefreshCw } from 'lucide-react';
import { Page, CopyButton, Info } from '../components/ui.jsx';
import { CitationStance } from '../components/CitationStance.jsx';
import { useArabic } from '../lib/lang.js';
import { citationAudit } from '../lib/verifier.js';
import { isRunning, recheck, scopeOf, startVerify, stopVerify } from '../lib/verifyrunner.js';
import { verdictStamp } from '../lib/shared.js';
import { renumberDoc, renumberPasted } from '../lib/renumber.js';
import { getDoc, saveDoc } from '../lib/manudoc.js';
import { diffRuns } from '../lib/evidence.js';
import { useStore } from '../lib/store.js';
import { usePaper, useFill } from '../lib/paper.js';
import { FromPaper } from '../components/FromPaper.jsx';
import UsageMeter from '../components/UsageMeter.jsx';
import { authorCompare, authorLine, auditJson, auditTsv } from '../lib/refAudit.js';
import { saveToDevice } from '../lib/saveFile.js';
import { STYLES, formatReference } from '../lib/citations.js';
import { markdownToDocx } from '../lib/docx.js';

// Trust layer F1 + F2 + F5: reference verifier (five states),
// citation-to-list audit, append-only check runs with diff.
const STATE_UI = {
  verified: ['✓ Verified', 'bg-green-100 text-green-800'],
  'partially-verified': ['◐ Partially verified', 'bg-amber-100 text-amber-800'],
  mismatch: ['✗ Mismatch', 'bg-red-50 text-red-600'],
  'no-index-record': ['○ No index record', 'bg-slate-100 text-slate-600'],
  'could-not-check': ['? Could not check', 'bg-slate-100 text-slate-600'],
};

export default function Verify({ embedded = false, scope: scopeIn = '' }) {
  const [draft, setDraft] = useDraft('verify:draft');
  const [references, setReferences] = useDraft('verify:references');
  const [runs] = useStore('checkRuns', []);
  const [jobs] = useStore('verifyJobs', {});
  const [citedDoi, setCitedDoi] = useState('');
  const [citedRows, setCitedRows] = useState(null);
  const [auditNow, setAuditNow] = useState(null);
  // The cleaned list is shown in a real citation style, chosen here; the audit
  // file itself keeps the references exactly as typed.
  const [cleanStyle, setCleanStyle] = useState('apa');
  const [saveNote, setSaveNote] = useState('');
  const arabic = useArabic();
  const L = (en, ar) => (arabic ? ar : en);
  const paper = usePaper();
  useFill(paper, draft, setDraft, 'body');
  useFill(paper, references, setReferences, 'references');

  // The check runs in the background and is kept with the paper, so closing
  // this page does not lose it, and opening it again shows where it got to.
  const scope = scopeIn || scopeOf(paper);
  const job = (jobs || {})[scope] || null;
  const busy = job?.state === 'running' && isRunning(scope);
  const limited = job?.state === 'limit' || job?.blockedRecheck;
  const paused = job && !busy && !limited && job.state !== 'done';
  const sameList = job && job.references === references.trim();
  const shownResults = job?.results?.filter(Boolean) || [];
  const results = shownResults.length ? { results: shownResults, counts: job.counts || {} } : null;
  const audit = auditNow || (sameList ? job?.audit : null) || null;

  const runChecks = () => {
    const auditResult = draft.trim() && references.trim() ? citationAudit(draft, references) : null;
    setAuditNow(auditResult);
    startVerify(scope, references, { draft, audit: auditResult });
  };
  // Check again asks the indexes again now: the kept verdicts are dropped first, so an
  // old verdict is never shown in place of a current one (developer review, 17 Dec 2026).
  const checkAgain = () => recheck(scope);
  const againOne = (number) => recheck(scope, [number]);
  const checkedBefore = job?.state === 'done' && sameList;
  const setAudit = (a) => setAuditNow(a);
  const label = busy
    ? L(`Checking ${job.done} of ${job.total}. You can close this, it keeps going.`, `جارٍ فحص ${job.done} من ${job.total}. يمكنك الإغلاق، سيستمر الفحص.`)
    : paused && sameList
      ? L(`Continue (${job.done} of ${job.total} checked)`, `أكمل (فُحص ${job.done} من ${job.total})`)
      : job?.state === 'done' && sameList
        ? L('Check again', 'افحص مرة أخرى')
        : L('Verify + audit', 'تحقق ودقق');

  const lastTwo = runs.slice(-2);
  const diff = lastTwo.length === 2 ? diffRuns(lastTwo[0], lastTwo[1]) : null;

  // In a project it opens as a pop-up over the page, so it has no page frame of its own.
  const Frame = embedded ? EmbeddedFrame : Page;
  // One list, used for the screen, the copy button and the Word file, so what
  // the author copies is exactly what the audit shows in the chosen style.
  const cleanList = (results?.results || []).map((r) => (
    r.record?.title
      ? `${r.number}. ${formatReference({
        title: r.record.title, journal: r.record.journal, year: r.record.year,
        doi: r.record.doi, authors: r.record.authors || [],
      }, cleanStyle)}`
      : `${r.number}. [UNVERIFIED] ${r.raw}`
  )).join('\n');


  return (
    <Frame pick={embedded ? undefined : "paper"} title="Verify references" subtitle="Every reference checked against the index — five honest states">
      <section className="card space-y-3">
        <FromPaper paper={paper} value={draft} set={setDraft} pick="body" what="text" whatAr="النص" />
        <textarea className="input min-h-[140px]" value={draft}
          onChange={(e) => setDraft(e.target.value)}
          placeholder="Paste your draft text (for the citation audit)…" />
        <FromPaper paper={paper} value={references} set={setReferences} pick="references" what="reference list" whatAr="قائمة المراجع" />
        <textarea className="input min-h-[140px]" value={references}
          onChange={(e) => setReferences(e.target.value)}
          placeholder={'Paste your reference list, one per line:\n1. Smith J. Zinc for diarrhoea. Lancet. 2020;395:100-110. doi:10.1016/…'} />
        <button className="btn-primary w-full" disabled={busy || !references.trim()} onClick={checkedBefore ? checkAgain : runChecks}>
          {busy ? <Loader2 size={18} className="animate-spin" /> : <BadgeCheck size={18} />}
          {label}
        </button>
        <UsageMeter id="refChecks" />
        {limited && (
          <p className="text-sm font-semibold text-amber-800">
            {L('This check did not start: the free reference checks for this month are used up.', 'لم يبدأ هذا الفحص: انتهت فحوص المراجع المجانية لهذا الشهر.')}
          </p>
        )}
        {busy && (
          <button type="button" className="btn-soft w-full min-h-[44px]" onClick={() => stopVerify(scope)}>
            {L('Pause the check', 'أوقف الفحص مؤقتًا')}
          </button>
        )}
        {job?.state === 'done' && sameList && (
          <p className="text-sm font-semibold text-green-700">
            {L(`All ${job.total} references checked${job.finishedAt ? ` on ${new Date(job.finishedAt).toLocaleString()}` : ''}. Each verdict keeps the date it was checked. “Check again” asks the indexes again now.`,
              `فُحصت المراجع الـ${job.total} كلها${job.finishedAt ? ` في ${new Date(job.finishedAt).toLocaleString()}` : ''}. كل نتيجة تحمل تاريخ فحصها. «افحص مرة أخرى» يسأل الفهارس من جديد الآن.`)}
          </p>
        )}
        {job && !sameList && references.trim() && (
          <p className="muted text-[13px]">{L('The list changed since the last check. Only the new or changed references will be checked.', 'تغيرت القائمة منذ آخر فحص. ستُفحص المراجع الجديدة أو المعدلة فقط.')}</p>
        )}
        <p className="muted text-[13px] leading-relaxed">
          Coverage: references checked against Crossref (DOI first, then bibliographic search).
          Not searched: Google Scholar (no API), publisher sites, print-only sources.
          A reference with no index record is often a report or book chapter — that is
          reported neutrally, not as an error. <Link to="/limits" className="font-bold text-brand-700">What this cannot see</Link>
        </p>
      </section>

      {audit && (
        <section className="card space-y-3">
          <h3 className="font-extrabold">{L('Citation check', 'فحص الاستشهادات')}</h3>
          <p className="muted text-sm">{L(`${audit.citationGroups} citations in the text, ${audit.entries} references in the list.`, `${audit.citationGroups} استشهادًا في النص، و${audit.entries} مرجعًا في القائمة.`)}</p>
          {audit.findings.length === 0
            ? <p className="font-semibold text-green-700">{L('Every citation is in the list, every reference is cited, and the numbers are in order.', 'كل استشهاد في القائمة، وكل مرجع مستشهد به، والأرقام بالترتيب.')}</p>
            : (
              <>
                <ul className="space-y-2">
                  {audit.findings.map((finding) => (
                    <li key={finding.detail} className="rounded-2xl bg-amber-50 p-3 text-sm text-amber-900">
                      <p className="font-semibold">{findingTitle(finding, L)}</p>
                      <p className="mt-1">{findingFix(finding, L)}</p>
                    </li>
                  ))}
                </ul>
                {audit.findings.some((f) => ['order', 'gap', 'listed-not-cited'].includes(f.kind)) && (
                  <RenumberFix paper={paper} draft={draft} references={references} audit={audit} L={L}
                    onPasted={(text, list) => { setDraft(text); setReferences(list); setAudit(citationAudit(text, list)); }}
                    onPaper={(body, list) => setAudit(citationAudit(body, list))} />
                )}
              </>
            )}
        </section>
      )}

      {results && (
        <section className="space-y-3">
          <div className="card flex flex-wrap gap-1.5">
            {Object.entries(results.counts).map(([state, count]) => (
              <span key={state} className={`chip ${STATE_UI[state][1]}`}>
                {STATE_UI[state][0]}: {count}
              </span>
            ))}
          </div>
          {results.results.map((result) => (
            <article key={result.number} className="card space-y-2">
              <div className="flex items-start justify-between gap-2">
                <p className="text-sm font-semibold leading-relaxed">{result.number}. {result.raw}</p>
                <span className={`chip shrink-0 ${STATE_UI[result.state][1]}`}>{STATE_UI[result.state][0]}</span>
              </div>
              {result.state === 'no-index-record' && (
                <p className="muted text-[13px]">
                  No index record. If this is a report, strategy document or book chapter,
                  that is expected — check it against the copy you hold.
                </p>
              )}
              {result.state === 'could-not-check' && (
                <p className="muted text-[13px]">The index could not be reached ({result.error}). This is not a pass — retry when connected.</p>
              )}
              {result.fields?.filter((f) => f.result !== 'not-in-draft').map((field) => (
                <p key={field.name} className="text-[13px] font-semibold">
                  {field.result === 'match' ? '✓' : field.result === 'differ' ? '✗' : '◐'} {field.name}:
                  {' '}draft “{field.draft}” · index “{field.index}”
                  {field.result === 'differ' && ' — decide which is right; nothing is auto-applied.'}
                </p>
              ))}
              {authorLine(authorCompare(result.raw, result.record?.authors)) && (
                <p className="text-[13px] font-semibold text-amber-800">◐ {authorLine(authorCompare(result.raw, result.record?.authors))} Check against the paper itself.</p>
              )}
              <p className="muted text-[12px]">
                Index: {result.index} · {verdictStamp(result) || 'checked date not recorded'}
                {result.reused ? L(' · kept from that check', ' · محفوظة من ذلك الفحص') : ''}
                {result.record?.title ? ` · Record: ${result.record.title}` : ''}
              </p>
              <button type="button" disabled={busy} onClick={() => againOne(result.number)}
                className="btn-ghost inline-flex min-h-[36px] items-center gap-1.5 px-2 text-[12px] font-semibold">
                <RefreshCw size={13} aria-hidden="true" /> {L('Check this one again', 'افحص هذا المرجع مرة أخرى')}
              </button>
            </article>
          ))}
        </section>
      )}

      {results && (
        <section className="card space-y-2">
          <h3 className="flex items-center gap-1 font-extrabold">Cleaned reference list<Info title="Cleaned reference list">Verified records reformatted from the index; unverified entries kept as typed
            and marked. Review before use — nothing was silently changed.</Info></h3>
          <label className="flex flex-wrap items-center gap-2 text-[13px] font-semibold">
            {L('Style', 'النمط')}
            <select className="input min-h-[38px] w-auto" value={cleanStyle} onChange={(e) => setCleanStyle(e.target.value)} aria-label="Citation style for the cleaned list">
              {STYLES.map((st) => <option key={st.id} value={st.id}>{st.name}</option>)}
            </select>
            <span className="muted font-normal">{STYLES.find((st) => st.id === cleanStyle)?.note}</span>
          </label>
          <CopyButton label="Copy cleaned list" text={cleanList} />
          <div className="flex flex-wrap gap-2">
            <button className="btn-soft" onClick={async () => {
              try { setSaveNote(await saveToDevice(new Blob([auditJson(results.results, { counts: results.counts })], { type: 'application/json' }), 'reference-audit.json')); } catch (e) { setSaveNote(e.message); }
            }}>{L('Save the audit (JSON)', 'احفظ سجل التدقيق (JSON)')}</button>
            <button className="btn-soft" onClick={async () => {
              try { setSaveNote(await saveToDevice(new Blob([auditTsv(results.results)], { type: 'text/tab-separated-values' }), 'reference-audit.tsv')); } catch (e) { setSaveNote(e.message); }
            }}>{L('Save the audit (TSV)', 'احفظ سجل التدقيق (TSV)')}</button>
            <button className="btn-soft" onClick={async () => {
              try { setSaveNote(await saveToDevice(markdownToDocx(cleanList, 'Reference audit'), 'reference-audit.docx')); } catch (e) { setSaveNote(e.message); }
            }}>{L('Save the cleaned list (Word)', 'احفظ القائمة المنقّحة (Word)')}</button>
          </div>
          {saveNote && <p className="text-sm font-semibold text-brand-900">{saveNote}</p>}
          <p className="muted text-[12px]">{L('The audit file records every check and leaves your list as you typed it. Unverified does not mean made up. The TSV is the same rows as the JSON, one line per reference.', 'يسجل ملف التدقيق كل فحص ويترك قائمتك كما كتبتها. غير المتحقق منه لا يعني أنه مختلق. ملف TSV هو الصفوف نفسها، سطر لكل مرجع.')}</p>
        </section>
      )}

      <section className="card space-y-3">
        <h3 className="flex items-center gap-1 font-extrabold">How was this paper cited?<Info title="How was this paper cited?">Each sentence in a later paper that cites it, labelled
          supporting, contrasting or mentioning. The AI suggests the label from the sentence alone and you can change it. No label is shown without its sentence.
          Sentences from Semantic Scholar, shown with attribution.</Info></h3>
        <div className="flex gap-2">
          <input className="input flex-1" value={citedDoi} placeholder="DOI, e.g. 10.1136/bmj.332.7553.1352"
            onChange={(e) => { setCitedDoi(e.target.value); setCitedRows(null); }} onKeyDown={(e) => e.key === 'Enter' && citedDoi.trim() && setCitedRows(citedDoi.trim())} />
          <button className="btn-primary shrink-0 px-4" disabled={!citedDoi.trim()} onClick={() => setCitedRows(citedDoi.trim())}>Check</button>
        </div>
        {citedRows && <CitationStance key={citedRows} doi={citedRows} L={L} startOpen />}
      </section>

      {runs.length > 0 && (
        <section className="card space-y-2">
          <h3 className="font-extrabold">Check runs (append-only)</h3>
          {[...runs].reverse().slice(0, 5).map((run) => (
            <p key={run.id} className="text-sm font-semibold">
              {new Date(run.at).toLocaleString()} — {run.findings.length} open finding(s)
            </p>
          ))}
          {diff && (
            <div className="rounded-2xl bg-slate-50 p-3 text-sm">
              <p className="font-extrabold">Since last run</p>
              <p>🆕 New: {diff.newFindings.length} · ✅ Fixed: {diff.fixed.length} · ⏳ Still open: {diff.stillOpen.length}</p>
              {diff.fixed.map((f) => <p key={f.key} className="text-green-700">Fixed: {f.label}</p>)}
              {diff.newFindings.map((f) => <p key={f.key} className="text-amber-700">New: {f.label}</p>)}
            </div>
          )}
        </section>
      )}
    </Frame>
  );
}

/** The problem in plain words. */
function findingTitle(f, L) {
  if (f.kind === 'ambiguous') return f.detail;
  if (f.kind === 'order') return L('The reference numbers are not in the order they are first cited.', 'أرقام المراجع ليست بترتيب أول استشهاد بها.');
  if (f.kind === 'listed-not-cited') return L(`Reference ${f.n} is in the list but never cited in the text.`, `المرجع ${f.n} في القائمة لكنه لم يُستشهد به في النص.`);
  if (f.kind === 'cited-not-listed' && f.n == null) return f.detail;
  if (f.kind === 'cited-not-listed') return L(`Citation [${f.n}] in the text has no reference in the list.`, `الاستشهاد [${f.n}] في النص ليس له مرجع في القائمة.`);
  if (f.kind === 'duplicate-number') return L(`Two references in the list have the number ${f.n}.`, `مرجعان في القائمة لهما الرقم ${f.n}.`);
  if (f.kind === 'gap') return L(`Number ${f.n} is missing from the reference list.`, `الرقم ${f.n} غير موجود في قائمة المراجع.`);
  return f.detail;
}

/** What to do about it. */
function findingFix(f, L) {
  if (f.kind === 'ambiguous') return L('Verify whether the marker is a citation and which entry it names before renumbering.', 'تحقق هل هذه إحالة وإلى أي مرجع قبل إعادة الترقيم.');
  if (f.kind === 'order') return L('Fix: renumber them below. The first source cited becomes 1, the next new one 2, and the list is put in the same order.', 'الحل: أعد الترقيم في الأسفل. يصبح أول مصدر مستشهد به 1، والجديد بعده 2، وتُرتب القائمة بالترتيب نفسه.');
  if (f.kind === 'listed-not-cited') return L(`Fix: if it supports a sentence, add [${f.n}] after that sentence. If not, take it out of the list when you renumber below.`, `الحل: إن كان يدعم جملة، أضف [${f.n}] بعدها. وإلا فأزله من القائمة عند إعادة الترقيم في الأسفل.`);
  if (f.kind === 'cited-not-listed' && f.n == null) return L('Add the missing author-year reference or correct the author and year.', 'أضف مرجع المؤلف والسنة المفقود أو صحح المؤلف والسنة.');
  if (f.kind === 'cited-not-listed') return L(`Fix: add the source for [${f.n}] to the list, or correct the number if it is a typing slip. In your project's review, the References section can find and add the source.`, `الحل: أضف مصدر [${f.n}] إلى القائمة، أو صحح الرقم إن كان خطأ كتابة. في مراجعة مشروعك يمكن لقسم المراجع أن يجد المصدر ويضيفه.`);
  if (f.kind === 'duplicate-number') return L(`Fix: give one of the two its own number, then renumber.`, `الحل: أعطِ أحدهما رقمًا خاصًا به، ثم أعد الترقيم.`);
  if (f.kind === 'gap') return L('Fix: renumbering below closes the gap.', 'الحل: إعادة الترقيم في الأسفل تسد الفجوة.');
  return '';
}

/**
 * Renumbers the citations and the list in order of first appearance: in the
 * project's paper as tracked changes, or in the pasted text to copy back.
 */
function RenumberFix({ paper, draft, references, audit, L, onPasted, onPaper }) {
  const [drop, setDrop] = useState(false);
  const [msg, setMsg] = useState('');
  const [error, setError] = useState('');
  const [copy, setCopy] = useState(null);
  const uncited = audit.findings.filter((f) => f.kind === 'listed-not-cited').length;
  const inPaper = Boolean(paper?.projectId && getDoc(paper.projectId, paper.name));
  const run = () => {
    setMsg(''); setError(''); setCopy(null);
    if (inPaper) {
      const doc = getDoc(paper.projectId, paper.name);
      const out = renumberDoc(doc, { dropUncited: drop });
      if (!out.ok) { setError(whyNot(out, L)); return; }
      saveDoc(paper.projectId, out.doc, { label: 'Citations renumbered in order of first appearance' });
      const after = out.doc.paras;
      const text = (p) => (p.t === undefined ? p.o : p.t);
      onPaper(after.slice(0, out.head).map(text).join('\n'), after.slice(out.head + 1).map(text).filter(Boolean).join('\n'));
      setMsg(L(`Done, as tracked changes: ${out.paragraphs} ${out.paragraphs === 1 ? 'paragraph' : 'paragraphs'} of text and the reference list. You can keep or undo them in your document.`,
        `تم كتعديلات متتبَّعة: ${out.paragraphs} فقرات من النص وقائمة المراجع. يمكنك قبولها أو التراجع عنها في مستندك.`));
      return;
    }
    const out = renumberPasted(draft, references, { dropUncited: drop });
    if (!out.ok) { setError(whyNot(out, L)); return; }
    onPasted(out.text, out.list);
    setCopy(out);
    setMsg(L('Renumbered. Copy the text and the list back into your paper.', 'أُعيد الترقيم. انسخ النص والقائمة إلى ورقتك.'));
  };
  return (
    <div className="space-y-2 rounded-2xl border border-line p-3">
      {uncited > 0 && (
        <label className="flex min-h-[40px] items-start gap-2 text-sm">
          <input type="checkbox" className="mt-1" checked={drop} onChange={(e) => setDrop(e.target.checked)} />
          <span>{L(`Also take out the ${uncited} ${uncited === 1 ? 'reference' : 'references'} never cited (otherwise they go to the end of the list)`, `أزل أيضًا ${uncited} مراجع غير مستشهد بها (وإلا توضع في آخر القائمة)`)}</span>
        </label>
      )}
      <button type="button" className="btn-primary w-full" disabled={!inPaper && (!draft.trim() || !references.trim())} onClick={run}>
        {inPaper ? L('Renumber in my paper', 'أعد الترقيم في ورقتي') : L('Renumber the text and the list', 'أعد ترقيم النص والقائمة')}
      </button>
      <ErrorReport error={error} />
      {error && <p className="text-sm font-semibold text-amber-800">{error}</p>}
      {msg && <p className="text-sm font-semibold text-green-700">{msg}</p>}
      {copy && (
        <div className="flex flex-wrap gap-2">
          <CopyButton label={L('Copy the text', 'انسخ النص')} text={copy.text} />
          <CopyButton label={L('Copy the list', 'انسخ القائمة')} text={copy.list} />
        </div>
      )}
    </div>
  );
}

function whyNot(out, L) {
  if (out.reason === 'duplicate' || out.duplicate != null) return L(`Two references share the number ${out.duplicate}. Give one its own number first.`, `مرجعان يشتركان في الرقم ${out.duplicate}. أعطِ أحدهما رقمًا خاصًا أولًا.`);
  if (out.reason === 'ambiguous-citations') return L('Some parenthesised numbers may be data rather than citations. Confirm the ambiguous markers before renumbering.', 'قد تكون بعض الأرقام بين الأقواس بيانات وليست إحالات. تحقق منها قبل إعادة الترقيم.');
  if (out.reason === 'no-list') return L('I could not find a numbered reference list under a References heading in your paper.', 'لم أجد قائمة مراجع مرقمة تحت عنوان المراجع في ورقتك.');
  return L('I found no numbered citations to renumber.', 'لم أجد استشهادات مرقمة لإعادة ترقيمها.');
}

function EmbeddedFrame({ children }) {
  return <div className="space-y-4">{children}</div>;
}
