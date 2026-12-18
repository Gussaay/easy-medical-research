import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle, CheckCircle2, Download, FileText, FileUp, Loader2, MessageSquareText, RotateCcw, Sparkles, Undo2,
} from 'lucide-react';
import { ErrorNote, Page } from '../components/ui.jsx';
import { useArabic } from '../lib/lang.js';
import { ask, hasKey } from '../lib/ai.js';
import { saveToDevice } from '../lib/saveFile.js';
import { getStore } from '../lib/store.js';
import {
  buildManifest, checkProposal, parseProposal, proposalPrompt, readComments, responseLetter, runRound,
} from '../lib/writeback/index.ts';

// The supervisor round. He uploads the chapter with the supervisor's Word
// comments in it, sees every comment beside the words it points at, and decides
// each one: apply a revision, or say why not. Two things come out: the .docx
// with the decisions as real tracked changes, and the response letter that maps
// every comment to its edit or its reason.
//
// Nothing here writes prose by itself. A proposal comes from the AI only when he
// asks for one, it is shown in full for him to edit, it is checked for numbers
// and references it cannot know, and it is applied through the hash-gated
// engine, which refuses a paragraph it cannot revise safely and says why.

const REFUSAL_AR = {
  CHANGE_TOUCHES_HYPERLINK: 'التعديل يقع داخل رابط. عدّله في Word.',
  CHANGE_TOUCHES_FIELD: 'التعديل يقع داخل حقل يحدّثه Word. عدّله في Word.',
  CHANGE_TOUCHES_TRACKED_INSERTION: 'التعديل يقع داخل نص أضافه غيرك ولم يُقبل بعد. اقبل التعديل أو ارفضه في Word أولًا.',
  CHANGE_TOUCHES_TRACKED_DELETION: 'التعديل يقع داخل نص محذوف أصلًا. اقبل الحذف أو ارفضه في Word أولًا.',
  CHANGE_TOUCHES_CONTENT_CONTROL: 'التعديل يقع داخل عنصر تحكم بالمحتوى. عدّله في Word.',
  CHANGE_TOUCHES_MATH: 'التعديل يقع داخل معادلة. عدّلها في Word.',
  CHANGE_TOUCHES_DRAWING: 'التعديل يقع داخل رسم أو مربع نص. عدّله في Word.',
  CHANGE_TOUCHES_COMMENT_REFERENCE: 'التعديل يقع على تشغيلة تحمل إشارة تعليق. عدّله في Word.',
  CHANGE_TOUCHES_BREAK: 'التعديل يحذف فاصل سطر أو صفحة. عدّله في Word.',
  CHANGE_TOUCHES_RUN_STRUCTURE: 'التعديل يقع على تشغيلة تحمل أكثر من نص، فلا يمكن فصل تنسيقها بأمان.',
  CHANGE_TOUCHES_STRUCTURE: 'التعديل يقع على علامة بنيوية يجب ألا تُحذف.',
  CHANGE_TOUCHES_UNKNOWN: 'التعديل يقع على ترميز لا يعيد المحرك كتابته. عدّله في Word.',
  PARAGRAPH_CHANGED: 'تغيّرت الفقرة بعد قراءة الملف. أعد تحميل الملف.',
  PARAGRAPH_MARK_TRACKED: 'علامة الفقرة نفسها تحمل تعديلًا متتبعًا. اقبله أو ارفضه في Word أولًا.',
  NO_TEXT: 'هذه الفقرة بلا نص قابل للتعديل.',
  EMPTY_REPLACEMENT: 'التعديل فارغ، وحذف الفقرة ليس من هذه الجولة.',
  PARAGRAPH_TOO_LONG: 'الفقرة طويلة جدًا للمقارنة كلمة بكلمة. قسّمها أولًا.',
  ANOTHER_COMMENT_CHANGED_THIS_PARAGRAPH: 'ملاحظة أخرى عدّلت هذه الفقرة في هذه الجولة، فلم تُطبَّق هذه. طبّقها وحدها بعد قبول الأولى.',
  NOT_IN_BODY: 'هذه الملاحظة ليست على متن المستند، فلا فقرة تُعدّل هنا.',
};

const STATUS_AR = {
  range: 'على نص محدد',
  point: 'على موضع في الفقرة',
  missing_anchor: 'بلا مرساة',
  missing_definition: 'تعريفها ناقص',
  multiple_anchors: 'على أكثر من موضع',
  deleted_anchor: 'على نص محذوف',
  complex_content: 'على حقل أو معادلة',
  reply: 'رد داخل سلسلة',
  other_part: 'خارج المتن',
};

const fileName = (name, suffix) => {
  const stem = String(name || 'manuscript').replace(/\.docx$/i, '').trim() || 'manuscript';
  return `${stem}-${suffix}.docx`;
};

export default function CommentRound() {
  const arabic = useArabic();
  const L = (en, ar) => (arabic ? ar : en);
  const input = useRef(null);

  const [file, setFile] = useState(null);
  const [read, setRead] = useState(null);
  const [manifest, setManifest] = useState(null);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const [decisions, setDecisions] = useState({});
  const [drafts, setDrafts] = useState({});
  const [proposals, setProposals] = useState({});
  const [saved, setSaved] = useState('');

  const aiReady = hasKey();

  // The letter goes to the supervisor, so it is written in the language the
  // document is in, not the language this screen happens to be showing.
  const documentIsArabic = useMemo(() => {
    if (!read) return false;
    const sample = read.comments.map((c) => `${c.text} ${c.anchoredText} ${c.paragraphText}`).join(' ');
    const arabicLetters = (sample.match(/[\u0600-\u06FF]/g) ?? []).length;
    return arabicLetters > 0 && arabicLetters > sample.length * 0.2;
  }, [read]);

  const round = useMemo(() => {
    if (!file || !read || !manifest) return null;
    try {
      return runRound({
        docx: file.bytes, manifest, comments: read.comments, decisions, author: 'Easy Research Assistant',
      });
    } catch (e) {
      return { error: e };
    }
  }, [file, read, manifest, decisions]);

  const open = async (picked) => {
    if (!picked) return;
    setError(null);
    setBusy(true);
    setSaved('');
    try {
      const bytes = new Uint8Array(await picked.arrayBuffer());
      const parsed = readComments(bytes);
      const nextManifest = buildManifest(bytes);
      setFile({ name: picked.name, bytes });
      setRead(parsed);
      setManifest(nextManifest);
      setDecisions({});
      setDrafts({});
      setProposals({});
    } catch (e) {
      setFile(null);
      setRead(null);
      setManifest(null);
      setError(new Error(L(
        `This file could not be read as a .docx with comments: ${e?.message || e}`,
        `لم أتمكن من قراءة هذا الملف كملف Word فيه تعليقات: ${e?.message || e}`,
      )));
    } finally {
      setBusy(false);
    }
  };

  const decide = (id, patch) => setDecisions((d) => ({ ...d, [id]: { ...d[id], ...patch } }));
  const undecide = (id) => setDecisions((d) => {
    const next = { ...d };
    delete next[id];
    return next;
  });

  const propose = async (comment) => {
    setProposals((p) => ({ ...p, [comment.id]: { state: 'busy' } }));
    try {
      const raw = await ask(proposalPrompt({
        comment: comment.text,
        anchoredText: comment.anchoredText,
        paragraphText: comment.paragraphText,
        language: arabic ? 'ar' : 'en',
      }));
      const parsed = parseProposal(raw);
      if (parsed.kind !== 'edit') {
        setProposals((p) => ({ ...p, [comment.id]: { state: 'none' } }));
        return;
      }
      const check = checkProposal({ original: comment.paragraphText, proposed: parsed.text, comment: comment.text });
      if (!check.ok) {
        setProposals((p) => ({ ...p, [comment.id]: { state: 'blocked', problems: check.problems } }));
        return;
      }
      setDrafts((d) => ({ ...d, [comment.id]: parsed.text }));
      setProposals((p) => ({ ...p, [comment.id]: { state: 'ready', problems: check.problems } }));
    } catch (e) {
      setProposals((p) => ({ ...p, [comment.id]: { state: 'error', error: e } }));
    }
  };

  const download = async (kind) => {
    if (!round || round.error) return;
    try {
      if (kind === 'docx') {
        if (!round.docx) return;
        await saveToDevice(new Blob([round.docx], { type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' }), fileName(file.name, 'reviewed'));
        setSaved(L('The revised file is saved.', 'حُفظ الملف المعدّل.'));
        return;
      }
      const letter = responseLetter({
        // The letter goes to the supervisor, so an engine refusal is written in
        // the letter's own language, not left as the engine's English sentence.
        rows: round.rows.map((r) => (documentIsArabic && r.outcome === 'refused'
          ? { ...r, message: REFUSAL_AR[r.code] ?? r.message }
          : r)),
        receipt: round.receipt,
        meta: {
          fileName: file.name,
          date: new Date(),
          student: getStore('settings', {})?.myName || '',
          language: documentIsArabic ? 'ar' : 'en',
        },
      });
      await saveToDevice(new Blob([letter], { type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' }), fileName(file.name, 'response-letter'));
      setSaved(L('The response letter is saved.', 'حُفظ خطاب الرد.'));
    } catch (e) {
      setError(e);
    }
  };

  const rows = round?.rows ?? [];
  const decided = rows.filter((r) => r.outcome !== 'open').length;

  return (
    <Page
      title={L('Supervisor comments', 'ملاحظات المشرف')}
      subtitle={L(
        'Upload the chapter with your supervisor’s comments in it, decide each one, and take back the tracked file and the response letter.',
        'ارفع الفصل وفيه ملاحظات مشرفك، وقرّر في كل ملاحظة، واستلم الملف بالتعديلات وخطاب الرد.',
      )}
    >
      {!read && (
        <section className="card space-y-3">
          <p className="muted text-sm leading-relaxed">
            {L(
              'A .docx with comments made in Word. The comments stay where they are: the app reads each one with the words it points at, and the file you get back keeps every anchor.',
              'ملف Word فيه تعليقات مكتوبة داخل البرنامج. التعليقات تبقى في مكانها: التطبيق يقرأ كل ملاحظة مع النص الذي تشير إليه، والملف الذي تعود به يحفظ كل مراسيها.',
            )}
          </p>
          <input ref={input} type="file" accept=".docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document" className="hidden"
            onChange={(e) => { open(e.target.files?.[0]); e.target.value = ''; }} />
          <button className="btn-primary w-full" disabled={busy} onClick={() => input.current?.click()}>
            {busy ? <Loader2 size={18} className="animate-spin" /> : <FileUp size={18} />}
            {L('Choose the file', 'اختر الملف')}
          </button>
          {error && <ErrorNote error={error} />}
        </section>
      )}

      {read && (
        <>
          <section className="card space-y-2">
            <div className="flex items-start gap-2">
              <FileText size={18} className="mt-0.5 shrink-0 text-brand-800" aria-hidden="true" />
              <div className="min-w-0 flex-1">
                <p className="break-words text-[15px] font-semibold" dir="auto">{file.name}</p>
                <p className="muted text-[13px]">
                  {read.comments.length
                    ? L(`${read.comments.length} comments · ${decided} decided`, `${read.comments.length} ملاحظة · حُسم منها ${decided}`)
                    : L('No comments in this file', 'لا توجد ملاحظات في هذا الملف')}
                </p>
                <p className="mt-1 break-all text-[11px] text-slate-400" dir="ltr" data-numerals="latin">
                  {read.sha256.slice(0, 32)}…
                </p>
              </div>
              <button className="btn-soft shrink-0 px-3" aria-label={L('Choose another file', 'اختر ملفًا آخر')} title={L('Choose another file', 'اختر ملفًا آخر')}
                onClick={() => { setRead(null); setFile(null); setManifest(null); }}>
                <RotateCcw size={16} />
              </button>
            </div>
            {!aiReady && (
              <p className="rounded-xl bg-surface-wash p-2 text-[13px] text-slate-600">
                {L(
                  'The AI that suggests edits is off right now. You can still write the revision yourself, or give the reason.',
                  'الاقتراح بالذكاء الاصطناعي متوقف الآن. يمكنك كتابة التعديل بنفسك أو ذكر السبب.',
                )}
              </p>
            )}
          </section>

          {round?.error && <ErrorNote error={round.error} />}

          {rows.map((row) => (
            <CommentCard
              key={row.comment.id}
              row={row}
              L={L}
              arabic={arabic}
              aiReady={aiReady}
              proposal={proposals[row.comment.id]}
              draft={drafts[row.comment.id] ?? ''}
              onDraft={(text) => setDrafts((d) => ({ ...d, [row.comment.id]: text }))}
              onPropose={() => propose(row.comment)}
              onApply={(text) => { decide(row.comment.id, { newText: text, reason: undefined }); setSaved(''); }}
              onReason={(reason) => { decide(row.comment.id, { reason, newText: undefined }); setSaved(''); }}
              onUndo={() => undecide(row.comment.id)}
            />
          ))}

          {read.comments.length > 0 && (
            <section className="card space-y-3">
              <p className="text-sm font-semibold">{L('What you take back', 'ما تعود به')}</p>
              <p className="muted text-[13px] leading-relaxed">
                {round?.receipt
                  ? L(
                    `${round.receipt.applied} applied, ${round.receipt.reasons} with a written reason, ${round.receipt.refused} refused by the engine, ${round.receipt.open} still open.`,
                    `${round.receipt.applied} طُبِّقت، و${round.receipt.reasons} بسبب مكتوب، و${round.receipt.refused} رفضها المحرك، و${round.receipt.open} لم تُحسم.`,
                  )
                  : ''}
              </p>
              <div className="grid gap-2">
                <button className="btn-primary w-full" disabled={!round?.docx} onClick={() => download('docx')}>
                  <Download size={18} /> {L('The file, with the changes as tracked changes', 'الملف، والتعديلات متتبعة فيه')}
                </button>
                <button className="btn-soft w-full" disabled={!decided} onClick={() => download('letter')}>
                  <Download size={18} /> {L('The response letter', 'خطاب الرد')}
                </button>
              </div>
              {round?.receipt && (
                <p className="break-all text-[11px] text-slate-400" dir="ltr" data-numerals="latin">
                  {L('receipt', 'بصمة')}: {round.receipt.before.slice(0, 16)}… → {round.receipt.after ? `${round.receipt.after.slice(0, 16)}…` : L('nothing written yet', 'لم يُكتب شيء بعد')}
                </p>
              )}
              {saved && <p className="rounded-2xl bg-brand-50 p-3 text-sm font-semibold text-brand-900">{saved}</p>}
              {error && <ErrorNote error={error} />}
            </section>
          )}
        </>
      )}
    </Page>
  );
}

function CommentCard({
  row, L, arabic, aiReady, proposal, draft, onDraft, onPropose, onApply, onReason, onUndo,
}) {
  const c = row.comment;
  const [mode, setMode] = useState(null); // 'edit' | 'reason'
  const [reason, setReason] = useState(row.reason ?? '');
  const editable = Boolean(c.paragraphId) && (c.status === 'range' || c.status === 'point');
  const refused = row.outcome === 'refused';
  const applied = row.outcome === 'applied';
  const busyProposal = proposal?.state === 'busy';

  // Once the decision lands, the editor goes away: the card shows what happened
  // instead, so nobody presses apply twice on a paragraph the engine refused.
  useEffect(() => {
    if (applied || refused) { setMode(null); onDraft(''); }
    if (row.outcome === 'reason') setMode(null);
  }, [applied, refused, row.outcome]);

  const body = c.paragraphText || '';
  const highlight = c.start != null && c.end != null && c.end > c.start;

  return (
    <section className="card space-y-3" data-comment={c.id}>
      <div className="flex flex-wrap items-center gap-1.5">
        <MessageSquareText size={16} className="text-brand-800" aria-hidden="true" />
        <span className="text-[13px] font-semibold" dir="auto">{c.author || L('Supervisor', 'المشرف')}</span>
        {c.date && <span className="text-[12px] text-slate-500" dir="ltr" data-numerals="latin">{c.date.slice(0, 10)}</span>}
        {c.resolved === true && <span className="chip chip-on py-0.5 text-[11px]">{L('resolved in Word', 'محسومة في Word')}</span>}
        {c.status !== 'range' && (
          <span className="chip py-0.5 text-[11px]">{arabic ? STATUS_AR[c.status] ?? c.status : c.status.replace(/_/g, ' ')}</span>
        )}
        {applied && <span className="chip chip-on py-0.5 text-[11px]">{L('applied', 'طُبِّقت')}</span>}
        {refused && <span className="chip py-0.5 text-[11px]">{L('refused', 'مرفوضة')}</span>}
        {row.outcome === 'reason' && <span className="chip py-0.5 text-[11px]">{L('reason given', 'بسبب مكتوب')}</span>}
      </div>

      <p className="text-[15px] leading-relaxed" dir="auto">{c.text}</p>

      {c.anchoredText ? (
        <div className="rounded-2xl border border-line bg-surface-wash p-3">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">{L('Points at', 'تشير إلى')}</p>
          <p className="mt-1 text-[14px] font-semibold text-brand-900" dir="auto">«{c.anchoredText}»</p>
        </div>
      ) : null}

      {body && (
        <div className="rounded-2xl border border-line p-3">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
            {L('The paragraph', 'الفقرة')} {c.paragraphId ? <span className="font-normal normal-case text-slate-400">({c.paragraphId})</span> : null}
          </p>
          <p className="mt-1 text-[14px] leading-relaxed" dir="auto">
            {highlight ? (
              <>
                {body.slice(0, c.start)}
                <mark className="rounded bg-brand-100 px-0.5 text-brand-900">{body.slice(c.start, c.end)}</mark>
                {body.slice(c.end)}
              </>
            ) : body}
          </p>
        </div>
      )}

      {c.problem && !applied && (
        <p className="rounded-xl bg-surface-wash p-2 text-[13px] text-slate-600">{c.problem}</p>
      )}

      {refused && (
        <p className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 p-2 text-[13px] text-amber-900">
          <AlertTriangle size={15} className="mt-0.5 shrink-0" aria-hidden="true" />
          <span>{arabic ? REFUSAL_AR[row.code] ?? row.message : row.message}</span>
        </p>
      )}

      {applied && row.newText && (
        <div className="rounded-2xl border border-brand-200 bg-brand-50 p-3">
          <p className="flex items-center gap-1.5 text-[12px] font-semibold text-brand-900">
            <CheckCircle2 size={14} /> {L('As it will read once accepted', 'كما ستُقرأ بعد القبول')}
          </p>
          <p className="mt-1 text-[14px] leading-relaxed" dir="auto">{row.newText}</p>
        </div>
      )}

      {row.outcome === 'reason' && row.reason && (
        <p className="rounded-2xl bg-surface-wash p-3 text-[13px]" dir="auto">
          <span className="font-semibold">{L('Reason: ', 'السبب: ')}</span>{row.reason}
        </p>
      )}

      {proposal?.state === 'none' && (
        <p className="rounded-xl bg-surface-wash p-2 text-[13px] text-slate-600">
          {L('This comment cannot be answered by editing the paragraph. Write the reason instead.', 'هذه الملاحظة لا تُحل بتعديل الفقرة. اكتب السبب بدلًا من ذلك.')}
        </p>
      )}
      {proposal?.state === 'blocked' && (
        <p className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 p-2 text-[13px] text-amber-900">
          <AlertTriangle size={15} className="mt-0.5 shrink-0" />
          <span>
            {L('The proposal was not offered: ', 'لم يُعرض الاقتراح: ')}
            {proposal.problems.map((p) => (arabic ? arabicProblem(p.code) : p.message)).join(' ')}
          </span>
        </p>
      )}
      {proposal?.state === 'error' && <ErrorNote error={proposal.error} />}

      {(mode === 'edit' || draft) && editable && !applied && !refused && (
        <div className="space-y-2">
          <label className="block text-[12px] font-semibold text-slate-600">{L('The revised paragraph', 'الفقرة المعدّلة')}</label>
          <textarea className="input min-h-[120px] text-[15px] leading-relaxed" dir="auto" value={draft} onChange={(e) => onDraft(e.target.value)} />
          {proposal?.state === 'ready' && proposal.problems?.length > 0 && (
            <p className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 p-2 text-[13px] text-amber-900">
              <AlertTriangle size={15} className="mt-0.5 shrink-0" />
              <span>{proposal.problems.map((p) => (arabic ? arabicProblem(p.code) : p.message)).join(' ')}</span>
            </p>
          )}
          <div className="flex gap-2">
            <button className="btn-primary flex-1" disabled={!draft.trim()} onClick={() => onApply(draft)}>
              <CheckCircle2 size={17} /> {L('Apply as a tracked change', 'طبّقها كتعديل متتبع')}
            </button>
            <button className="btn-soft px-3" onClick={() => { setMode(null); onDraft(''); }}><Undo2 size={16} /></button>
          </div>
        </div>
      )}

      {mode === 'reason' && !applied && (
        <div className="space-y-2">
          <label className="block text-[12px] font-semibold text-slate-600">{L('Why it is not applied', 'لماذا لم تُطبَّق')}</label>
          <textarea className="input min-h-[90px] text-[15px]" dir="auto" value={reason} onChange={(e) => setReason(e.target.value)}
            placeholder={L('In your own words, for the response letter', 'بكلماتك، لتظهر في خطاب الرد')} />
          <div className="flex gap-2">
            <button className="btn-primary flex-1" disabled={!reason.trim()} onClick={() => onReason(reason)}>
              {L('Record the reason', 'سجّل السبب')}
            </button>
            <button className="btn-soft px-3" onClick={() => setMode(null)}><Undo2 size={16} /></button>
          </div>
        </div>
      )}

      {!mode && !draft && !applied && (
        <div className="flex flex-wrap gap-2">
          {editable && aiReady && (
            <button className="btn-soft px-3 text-[14px]" disabled={busyProposal} onClick={() => { setMode('edit'); onPropose(); }}>
              {busyProposal ? <Loader2 size={16} className="animate-spin" /> : <Sparkles size={16} />}
              {L('Suggest an edit', 'اقترح تعديلًا')}
            </button>
          )}
          {editable && (
            <button className="btn-soft px-3 text-[14px]" onClick={() => setMode('edit')}>
              {L('Write the edit myself', 'أكتب التعديل بنفسي')}
            </button>
          )}
          <button className="btn-soft px-3 text-[14px]" onClick={() => setMode('reason')}>
            {L('Not applied, with a reason', 'لم تُطبَّق، بسبب')}
          </button>
        </div>
      )}

      {row.outcome !== 'open' && !applied && (
        <button className="text-[12px] font-semibold text-brand-800 underline" onClick={() => { onUndo(); setMode(null); setReason(''); }}>
          {L('Undo this decision', 'تراجع عن القرار')}
        </button>
      )}
    </section>
  );
}

function arabicProblem(code) {
  switch (code) {
    case 'ADDS_NUMBER': return 'الاقتراح يضيف رقمًا ليس في الفقرة ولا في الملاحظة، فراجعه قبل التطبيق.';
    case 'ADDS_CITATION': return 'الاقتراح يضيف مرجعًا أو سنة ليست في الفقرة ولا في الملاحظة، وهذا لا يُقبل.';
    case 'TOO_LONG': return 'الاقتراح أطول بكثير من الفقرة، فليس تعديلًا لها.';
    case 'UNCHANGED': return 'الاقتراح يترك الفقرة كما هي.';
    case 'EMPTY': return 'الاقتراح جاء فارغًا.';
    case 'NO_EDIT': return 'هذه الملاحظة لا تُحل بتعديل الفقرة.';
    default: return code;
  }
}
