import { createContext, useContext, useEffect, useMemo, useState } from 'react';
import { BookOpen, Check, CheckCircle2, FilePenLine, Loader2, Quote, Search, Sparkles, Undo2 } from 'lucide-react';
import { ErrorNote } from './ui.jsx';
import { ask, hasKey, splitForAi } from '../lib/ai.js';
import { guardContext, guardItem, plainHyphens, putsBlankIn } from '../lib/suggestguard.js';
import { searchRecent } from '../lib/sources.js';
import { librarySourcesForClaim } from '../lib/agent.js';
import { bestSentences, markedPieces, supportFromReply, supportPrompt, supportSentences } from '../lib/cite.js';
import { findAbstract } from '../lib/panelrunner.js';
import { claimQuery, parseJsonReply } from '../lib/fixes.js';
import { DRAFT_SIZES, draftContext } from '../lib/draftcontext.js';
import { wordDiff } from '../lib/tracked.js';

// Small pieces every review item uses, so each one ends in a tracked
// change in the paper instead of a link to another page.

const HEAD = { 22: 'Funding' };

/** The tracked change a drafted item becomes. */
export function draftFix(item, text) {
  const why = item.why || item.en;
  if (item.kind) return { kind: item.kind, text, why };
  if (item.section === 'statement') return { kind: 'statement', heading: item.heading || HEAD[item.n] || 'Funding', text, why };
  return { kind: 'append', section: item.section || 'methods', text, why };
}

/** Puts one change in, quietly, and says where it went. */
/** Which drafted items are already in the paper: { has(key), mark([[key, text]]) }. Set by the review screen. */
export const InsertedContext = createContext(null);

/** Works out what a fix would change in the paper, without saving it. Set by the review screen. */
export const PreviewContext = createContext(null);

/** Before and after, word by word: removed words struck through in red, new words in green. */
export function ChangePreview({ changes, where, L }) {
  if (!changes?.length) return null;
  return (
    <div className="space-y-2 rounded-[12px] border border-amber-300 bg-amber-50/60 p-2.5 dark:bg-amber-900/10">
      <p className="text-[12px] font-semibold text-amber-800 dark:text-amber-200">
        {where && where !== 'replaced' ? L(`This changes your ${where}:`, `هذا يغيّر ${where}:`) : L('This changes your document:', 'هذا يغيّر مستندك:')}
      </p>
      <div className="max-h-[50vh] space-y-2 overflow-y-auto">
        {changes.map((c, i) => (
          <p key={i} className="break-words rounded-[8px] bg-white/70 p-2 text-[13px] leading-6 dark:bg-black/20" dir="auto">
            {!c.after && <span className="me-1 rounded bg-red-100 px-1 text-[11px] font-semibold text-red-700">{L('Removed', 'يُحذف')}</span>}
            {!c.before && <span className="me-1 rounded bg-emerald-100 px-1 text-[11px] font-semibold text-emerald-800">{L('Added', 'يُضاف')}</span>}
            {wordDiff(c.before, c.after).map(([op, text], k) => (
              op === '+' ? <ins key={k} className="bg-emerald-100 text-emerald-900 underline decoration-emerald-600 dark:bg-emerald-900/40 dark:text-emerald-100">{text}</ins>
                : op === '-' ? <del key={k} className="text-red-600 decoration-red-600">{text}</del>
                  : <span key={k}>{text}</span>
            ))}
          </p>
        ))}
      </div>
    </div>
  );
}

/**
 * Puts one change in and says where it went. When the change replaces or
 * removes any of the paper's own words, it first shows exactly which words,
 * and goes in only on a second tap.
 */
export function InsertButton({ fix, onApply, L, label, disabled, small }) {
  const preview = useContext(PreviewContext);
  const [done, setDone] = useState('');
  const [error, setError] = useState('');
  const [shown, setShown] = useState(null);
  if (!onApply) return null;
  const apply = () => { setError(''); try { setDone(onApply(fix) || 'your document'); setShown(null); } catch (e) { setError(e.message || String(e)); } };
  const tap = () => {
    setError('');
    if (!preview) { apply(); return; }
    let p;
    try { p = preview.fix(fix); } catch (e) { setError(e.message || String(e)); return; }
    if (p?.changes?.some((c) => c.before)) setShown(p); else apply();
  };
  // A [blank] is filled here first: it never goes into the paper as words.
  const blank = !done && putsBlankIn(fix?.text, `${fix?.old || ''} ${fix?.find || ''}`);
  const size = small ? 'min-h-[36px] px-3 text-[13px]' : 'min-h-[40px] px-4 text-[14px]';
  return (
    <span className={`inline-flex flex-col gap-1 ${shown ? 'w-full' : ''}`}>
      {shown && !done ? (
        <>
          <ChangePreview changes={shown.changes} where={shown.where} L={L} />
          <span className="flex flex-wrap gap-2">
            <button type="button" onClick={apply} className={`mod-solid inline-flex ${size} items-center gap-1.5 rounded-full font-semibold`}>
              <FilePenLine size={14} aria-hidden="true" /> {L('Make this change', 'نفّذ هذا التعديل')}
            </button>
            <button type="button" onClick={() => setShown(null)} className={`btn-ghost ${size}`}>{L('Cancel', 'إلغاء')}</button>
          </span>
        </>
      ) : (
        <button type="button" disabled={disabled || blank || Boolean(done)} onClick={tap}
          className={`${done ? 'btn-soft' : 'mod-solid'} inline-flex ${size} items-center gap-1.5 rounded-full font-semibold`}>
          {done ? <Check size={14} aria-hidden="true" /> : <FilePenLine size={14} aria-hidden="true" />}
          {done ? L(`Added to ${done}`, `أُضيف إلى ${done}`) : label || L('Insert into my document', 'أضفه إلى مستندي')}
        </button>
      )}
      {blank && !disabled && <span className="text-[13px] leading-5 text-amber-800">{L('Fill in what stands in [brackets] first.', 'املأ ما بين [الأقواس] أولًا.')}</span>}
      <ErrorNote error={error} />
    </span>
  );
}

/**
 * Drafts for missing items, each editable and each one tap from the paper:
 * items [{ key, n?, en, section, text, heading? }].
 */
export function DraftList({ items, text, guideline = 'the reporting guideline', onApply, onApplyMany, L, title }) {
  const [drafts, setDrafts] = useState(() => Object.fromEntries(items.map((i) => [i.key, i.text])));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [msg, setMsg] = useState('');
  const keys = items.map((i) => i.key).join('|');
  useEffect(() => { setDrafts((d) => Object.fromEntries(items.map((i) => [i.key, d[i.key] ?? i.text]))); }, [keys]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!items.length) return null;
  const writeAll = async () => {
    setBusy(true); setError('');
    try {
      const write = (size) => ask(`You help a medical author complete the paper below (${guideline}).
For each missing item, write the sentence or short paragraph that should be added, in plain academic English, using ONLY facts in the paper.
Where a fact is not in the paper, put a short placeholder in [square brackets]. Do not invent numbers, dates, names or references.
Reply with JSON only, as {"items":[{"n":"item key","text":"the sentence(s) to add"}]}.

Missing items:
${items.map((i) => `${i.key}. ${i.en} (goes in: ${i.section})`).join('\n')}

Paper:
${draftContext(text, items, size)}`);
      // Groq's free tier takes a smaller piece at a time: send less of the paper until it fits.
      let reply = '';
      for (const size of DRAFT_SIZES) {
        try { reply = await write(size); break; } catch (e) { if (!/too long/i.test(e.message || '') || size === DRAFT_SIZES[DRAFT_SIZES.length - 1]) throw e; }
      }
      const json = parseJsonReply(reply);
      if (!json?.items?.length) throw new Error(L('The AI reply could not be read. Try again.', 'تعذّرت قراءة رد الذكاء الاصطناعي. حاول مجددًا.'));
      setDrafts((d) => {
        const next = { ...d };
        const { own } = guardContext(text);
        for (const it of json.items) {
          if (next[String(it.n)] === undefined || !String(it.text || '').trim()) continue;
          // What the paper does not say (a 100% response rate, no missing data) is offered in brackets.
          const safe = guardItem({ kind: 'add', text: plainHyphens(String(it.text).trim()) }, { own });
          if (safe) next[String(it.n)] = safe.text;
        }
        return next;
      });
    } catch (e) { setError(e.message || String(e)); } finally { setBusy(false); }
  };
  const preview = useContext(PreviewContext);
  const inserted = useContext(InsertedContext);
  const [shownAll, setShownAll] = useState(null);
  const added = (i) => Boolean(inserted?.has(i.key));
  const open = items.filter((i) => !added(i) && String(drafts[i.key] || '').trim() && !putsBlankIn(drafts[i.key]));
  const fixesNow = () => open.map((i) => draftFix(i, drafts[i.key]));
  const undoAdd = (i) => {
    setError(''); setMsg('');
    try {
      if (!inserted.undo(i.key)) throw new Error(L('That change is too old to undo here. Undo it in the editor.', 'هذا التعديل أقدم من أن يُتراجع عنه هنا. تراجع عنه في المحرر.'));
      setMsg(L(`Took out: ${i.en}.`, `أُزيل: ${i.ar || i.en}.`));
    } catch (e) { setError(e.message || String(e)); }
  };
  const applyOne = (i) => (fix) => { const where = onApply(fix); inserted?.mark([[i.key, fix.text]]); return where; };
  // When any of them replaces words already in the paper, all the changes are shown first.
  const askAll = () => {
    setError('');
    if (!preview?.many) { all(); return; }
    try {
      const p = preview.many(fixesNow());
      if (p.changes.some((c) => c.before)) setShownAll(p); else all();
    } catch (e) { setError(e.message || String(e)); }
  };
  const all = () => {
    setShownAll(null);
    const list = open;
    const out = onApplyMany(list.map((i) => draftFix(i, drafts[i.key])));
    if (out.placed) inserted?.mark(out.placed.map((k) => [list[k].key, drafts[list[k].key]]));
    setMsg(out.failed
      ? L(`Added ${out.ok}. ${out.failed} could not be placed, so copy those in the editor.`, `أُضيف ${out.ok}. تعذّر وضع ${out.failed}، فانسخها في المحرر.`)
      : L(`Added all ${out.ok} as tracked changes.`, `أُضيفت كلها (${out.ok}) كتعديلات متتبَّعة.`));
  };
  return (
    <section className="space-y-3">
      {title && <p className="text-[14px] font-semibold">{title}</p>}
      <div className="flex flex-wrap gap-2">
        {onApplyMany && open.length > 1 && (
          <button type="button" onClick={askAll} className="mod-solid inline-flex min-h-[40px] items-center gap-1.5 rounded-full px-4 text-[14px] font-semibold">
            <FilePenLine size={14} aria-hidden="true" /> {L(`Insert all ${open.length}`, `أضف الكل (${open.length})`)}
          </button>
        )}
        {hasKey() && (
          <button type="button" disabled={busy} onClick={writeAll} className="btn-soft inline-flex min-h-[40px] items-center gap-1.5 px-3 text-[13px]">
            {busy ? <Loader2 size={14} className="animate-spin" aria-hidden="true" /> : <Sparkles size={14} aria-hidden="true" />}
            {busy ? L('Writing…', 'أكتب…') : L('Write them from my paper', 'اكتبها من ورقتي')}
          </button>
        )}
      </div>
      {shownAll && (
        <div className="space-y-2">
          <ChangePreview changes={shownAll.changes} L={L} />
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={all} className="mod-solid inline-flex min-h-[40px] items-center gap-1.5 rounded-full px-4 text-[14px] font-semibold"><FilePenLine size={14} aria-hidden="true" /> {L('Make these changes', 'نفّذ هذه التعديلات')}</button>
            <button type="button" onClick={() => setShownAll(null)} className="btn-ghost min-h-[40px] px-3 text-[14px]">{L('Cancel', 'إلغاء')}</button>
          </div>
        </div>
      )}
      {msg && <p className="text-[13px] font-semibold text-emerald-700">{msg}</p>}
      <ErrorNote error={error} />
      <ol className="space-y-3">
        {items.map((i) => (
          <li key={i.key} className="space-y-2 rounded-[14px] border border-line p-3">
            <p className="flex items-start gap-1.5 text-[13px] font-semibold leading-5">
              {added(i) && <CheckCircle2 size={16} className="mt-0.5 shrink-0 text-emerald-700" aria-label={L('Added', 'أُضيف')} />}
              <span className="min-w-0 flex-1">{i.n ? `${i.n}. ` : ''}{L(i.en, i.ar || i.en)} <span className="muted font-normal">· {added(i) ? L('added to your document', 'أُضيف إلى مستندك') : L(`goes in ${i.section === 'statement' ? 'the statements' : i.section}`, `يوضع في ${i.section}`)}</span></span>
            </p>
            {added(i) && inserted?.undo && (
              <button type="button" onClick={() => undoAdd(i)} className="btn-ghost inline-flex min-h-[34px] items-center gap-1 px-2 text-[12px]">
                <Undo2 size={13} aria-hidden="true" /> {L('Undo this one', 'تراجع عن هذا')}
              </button>
            )}
            {!added(i) && <>
            <textarea value={drafts[i.key] ?? ''} onChange={(e) => setDrafts((d) => ({ ...d, [i.key]: e.target.value }))} rows={3} dir="auto"
              className="input w-full text-[13px] leading-5" aria-label={i.en} />
            <InsertButton small fix={draftFix(i, drafts[i.key] || '')} onApply={applyOne(i)} L={L} disabled={!String(drafts[i.key] || '').trim()} />
            </>}
          </li>
        ))}
      </ol>
      <p className="muted text-[12px] leading-4">{L('Fill in the [brackets] here before you put a sentence in.', 'املأ ما بين [الأقواس] هنا قبل إضافة الجملة.')}</p>
    </section>
  );
}

const MODES = {
  language: {
    en: 'Polish the language', ar: 'حسّن اللغة',
    ask: 'Improve the academic English: grammar, spelling, wording, clarity and tense. Do not change the meaning, numbers, names or citations.',
  },
  claims: {
    en: 'Check the claims', ar: 'افحص الادعاءات',
    ask: 'Find sentences that claim more than the data or the cited sources can support, state a fact with no citation, or overgeneralise. Rewrite each one with fitting caution; where a sentence that cites nothing needs a source, end it with [citation needed].',
  },
  methods: {
    en: 'Appraise as a reviewer', ar: 'قيّم كما يفعل المراجع',
    ask: 'Read as a journal reviewer of a medical study. Find sentences that are vague or incomplete about design, setting, sampling, variables, measurement, bias or analysis, or results reported without denominators or precision. Rewrite each one to be precise and complete; put any fact that is not in the text in [square brackets] for the author.',
  },
};

/**
 * AI edits on a passage of the paper, shown as before and after, and put in
 * as tracked changes. Never invents numbers or references.
 */
export function AiEdits({ passage, text = '', modes = ['language', 'claims', 'methods'], onApplyMany, L, label }) {
  const [mode, setMode] = useState(modes[0]);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [fixes, setFixes] = useState(null);
  const [on, setOn] = useState(new Set());
  const [msg, setMsg] = useState('');
  if (!hasKey()) return <p className="muted text-[13px] leading-5">{L('Add a Gemini or Groq key in Settings to get language, claim and method edits here.', 'أضف مفتاح Gemini أو Groq في الإعدادات لتحصل هنا على تعديلات اللغة والادعاءات والمنهجية.')}</p>;
  if (!String(passage || '').trim()) return null;
  const run = async (m) => {
    setMode(m); setBusy(m); setError(''); setFixes(null); setMsg('');
    try {
      const parts = splitForAi(passage, 7000).slice(0, 4);
      const out = [];
      const { own } = guardContext(text || passage);
      for (let i = 0; i < parts.length; i += 1) {
        if (parts.length > 1) setBusy(`${m}:${i + 1}/${parts.length}`);
        const reply = await ask(`${MODES[m].ask}
Return at most 12 edits, the most useful first. For each, copy the exact original sentence or phrase from the passage as "find" (word for word, so it can be found), give the improved version as "replace", and a few words on why.
Reply with JSON only: {"fixes":[{"find":"…","replace":"…","why":"…"}]}

Passage:
${parts[i]}`);
        const json = parseJsonReply(reply);
        for (const f of json?.fixes || []) {
          const find = String(f.find || '').trim();
          const rep = String(f.replace || '').trim();
          const loose = find.replace(/\s+/g, ' ');
          if (find.length > 8 && rep && rep !== find && passage.replace(/\s+/g, ' ').includes(loose)) {
            // Held to the same rules as the review: no invented statement, no table text, no empty edit.
            const ok = guardItem({ kind: 'replace', find, replace: plainHyphens(rep), why: String(f.why || '').trim() }, { own, passage });
            if (ok) out.push(ok);
          }
        }
      }
      setFixes(out);
      setOn(new Set(out.map((f, i) => (f.ifTrue ? -1 : i)).filter((i) => i >= 0)));
    } catch (e) { setError(e.message || String(e)); } finally { setBusy(''); }
  };
  const put = () => {
    const chosen = fixes.filter((_, i) => on.has(i)).map((f) => ({ kind: 'replace', find: f.find, text: f.replace, why: `${MODES[mode].en}: ${f.why}`.slice(0, 140) }));
    const out = onApplyMany(chosen);
    setMsg(out.failed
      ? L(`Added ${out.ok} edits. ${out.failed} no longer matched the text, perhaps because it was already changed.`, `أُضيف ${out.ok} تعديلًا. ${out.failed} لم تعد تطابق النص.`)
      : L(`Added ${out.ok} edits as tracked changes.`, `أُضيف ${out.ok} تعديلًا كتعديلات متتبَّعة.`));
    setFixes(null);
  };
  return (
    <section className="space-y-2">
      {label && <p className="text-[14px] font-semibold">{label}</p>}
      <div className="flex flex-wrap gap-2">
        {modes.map((m) => (
          <button key={m} type="button" disabled={Boolean(busy)} onClick={() => run(m)}
            className={`inline-flex min-h-[38px] items-center gap-1.5 rounded-full border px-3 text-[13px] ${mode === m && fixes ? 'border-brand-700 bg-brand-100 font-semibold text-brand-800' : 'border-line'}`}>
            {busy.startsWith(m) ? <Loader2 size={14} className="animate-spin" aria-hidden="true" /> : <Sparkles size={14} aria-hidden="true" />}
            {busy.startsWith(m) && busy.includes(':') ? L(`Part ${busy.split(':')[1]}`, `الجزء ${busy.split(':')[1]}`) : L(MODES[m].en, MODES[m].ar)}
          </button>
        ))}
      </div>
      <ErrorNote error={error} />
      {msg && <p className="text-[13px] font-semibold text-emerald-700">{msg}</p>}
      {fixes && (fixes.length ? (
        <>
          <ol className="space-y-2">
            {fixes.map((f, i) => (
              <li key={i} className="rounded-[12px] border border-line p-2.5 text-[13px] leading-5">
                <label className="flex items-start gap-2">
                  <input type="checkbox" className="mt-1" checked={on.has(i)} onChange={() => setOn((s) => { const n = new Set(s); if (n.has(i)) n.delete(i); else n.add(i); return n; })} />
                  <span className="min-w-0 flex-1 space-y-1" dir="auto">
                    <span className="block text-red-700 line-through decoration-red-300">{f.find}</span>
                    <span className="block text-emerald-800">{f.replace}</span>
                    {f.why && <span className="muted block text-[12px]">{f.why}</span>}
                  </span>
                </label>
              </li>
            ))}
          </ol>
          <button type="button" disabled={!on.size} onClick={put} className="mod-solid inline-flex min-h-[40px] items-center gap-1.5 rounded-full px-4 text-[14px] font-semibold">
            <FilePenLine size={14} aria-hidden="true" /> {L(`Insert ${on.size} into my document`, `أضف ${on.size} إلى مستندي`)}
          </button>
        </>
      ) : <p className="text-[13px]">{L('Nothing to change here.', 'لا شيء يحتاج تغييرًا هنا.')}</p>)}
    </section>
  );
}

const VERDICT = {
  supports: ['The abstract backs your sentence.', 'الملخص يدعم جملتك.', 'text-emerald-700'],
  partly: ['The abstract backs part of your sentence.', 'الملخص يدعم جزءًا من جملتك.', 'text-amber-700'],
  no: ['The abstract does not back your sentence. Pick another source or change the sentence.', 'الملخص لا يدعم جملتك. اختر مصدرًا آخر أو عدّل الجملة.', 'text-red-700'],
};

/** Where the paper says what the sentence claims: the matching words of its abstract, and the abstract itself. */
export function WhereItSays({ paper, claim, L }) {
  const [abstract, setAbstract] = useState(paper.abstract || '');
  const [looked, setLooked] = useState(Boolean(paper.abstract));
  const [getting, setGetting] = useState(false);
  const [open, setOpen] = useState(false);
  const [checking, setChecking] = useState(false);
  const [check, setCheck] = useState(null);
  const [error, setError] = useState('');
  useEffect(() => { setCheck(null); }, [claim]);
  const found = useMemo(() => (abstract && claim ? supportSentences(abstract, claim, 2) : []), [abstract, claim]);
  const marks = check?.quote ? [check.quote] : found;
  const get = async () => {
    setGetting(true); setError('');
    try { const out = await findAbstract(paper); setAbstract(out.abstract || ''); } catch (e) { setError(e.message || String(e)); } finally { setGetting(false); setLooked(true); }
  };
  const verify = async () => {
    setChecking(true); setError('');
    try {
      const out = supportFromReply(parseJsonReply(await ask(supportPrompt(claim, abstract))), abstract);
      if (!out) throw new Error(L('The AI could not point to words in the abstract. Read it yourself before you cite.', 'لم يستطع الذكاء الاصطناعي الإشارة إلى كلمات في الملخص. اقرأه بنفسك قبل الاستشهاد.'));
      setCheck(out);
    } catch (e) { setError(e.message || String(e)); } finally { setChecking(false); }
  };
  if (!abstract) {
    return (
      <div className="space-y-1.5">
        {looked
          ? <p className="muted text-[12px]">{L('No open abstract for this paper. Open it to check what it says before you cite it.', 'لا يوجد ملخص متاح لهذه الورقة. افتحها لتتأكد مما تقوله قبل الاستشهاد بها.')}</p>
          : (
            <button type="button" disabled={getting} onClick={get} className="btn-soft inline-flex min-h-[36px] items-center gap-1.5 px-3 text-[13px]">
              {getting ? <Loader2 size={14} className="animate-spin" aria-hidden="true" /> : <BookOpen size={14} aria-hidden="true" />} {L('Get the abstract', 'اجلب الملخص')}
            </button>
          )}
        <ErrorNote error={error} />
      </div>
    );
  }
  return (
    <div className="space-y-1.5">
      {claim && (
        <>
          <p className="muted text-[12px]">{L('Where the paper says it:', 'أين تقول الورقة ذلك:')}</p>
          {marks.length
            ? marks.map((m, i) => <blockquote key={i} dir="ltr" className="rounded-[10px] border-s-4 border-amber-400 bg-amber-50 p-2 text-[12px] leading-5">{m}</blockquote>)
            : <p className="text-[12px] text-amber-800">{L('No sentence in the abstract says this in the same words. Read it before you cite.', 'لا توجد جملة في الملخص تقول هذا بالكلمات نفسها. اقرأه قبل الاستشهاد.')}</p>}
          {check && <p className={`text-[12px] font-semibold ${VERDICT[check.verdict][2]}`}>{L(VERDICT[check.verdict][0], VERDICT[check.verdict][1])}</p>}
        </>
      )}
      <div className="flex flex-wrap gap-2">
        <button type="button" onClick={() => setOpen(!open)} aria-expanded={open} className="btn-soft inline-flex min-h-[36px] items-center gap-1.5 px-3 text-[13px]">
          <BookOpen size={14} aria-hidden="true" /> {open ? L('Hide the abstract', 'أخفِ الملخص') : L('Read the abstract', 'اقرأ الملخص')}
        </button>
        {claim && hasKey() && !check && (
          <button type="button" disabled={checking} onClick={verify} className="btn-soft inline-flex min-h-[36px] items-center gap-1.5 px-3 text-[13px]">
            {checking ? <Loader2 size={14} className="animate-spin" aria-hidden="true" /> : <Sparkles size={14} aria-hidden="true" />} {L('Check it backs my sentence', 'تحقّق أنه يدعم جملتي')}
          </button>
        )}
      </div>
      {open && (
        <p dir="ltr" className="rounded-[12px] border border-line p-2 text-[12px] leading-5">
          {markedPieces(abstract, marks).map((x, i) => (x.mark ? <mark key={i} className="rounded bg-amber-200 px-0.5">{x.text}</mark> : <span key={i}>{x.text}</span>))}
        </p>
      )}
      <ErrorNote error={error} />
    </div>
  );
}

/** One paper, with where in the text to cite it, and one tap to do it. */
function CiteRow({ paper, body, onCite, L, fixed, section, quote }) {
  const spots = useMemo(() => (fixed ? [fixed] : bestSentences(body, `${paper.title} ${paper.abstract || ''}`, 3)), [paper, body, fixed]);
  const [pick, setPick] = useState(0);
  const [done, setDone] = useState('');
  const [error, setError] = useState('');
  const [writing, setWriting] = useState(false);
  const [own, setOwn] = useState('');
  const preview = useContext(PreviewContext);
  const [shown, setShown] = useState(null);
  const go = (sentence, opts) => { setError(''); try { setDone(onCite(paper, sentence, opts) || 'your document'); setShown(null); } catch (e) { setError(e.message || String(e)); } };
  // The change is shown first, word by word, and goes in on a second tap.
  const cite = (sentence, opts) => {
    setError('');
    if (!preview) { go(sentence, opts); return; }
    try { setShown({ ...preview.cite(paper, sentence, opts), sentence, opts }); } catch (e) { setError(e.message || String(e)); }
  };
  const write = async () => {
    setWriting(true); setError('');
    try {
      const out = (await ask(`Write one sentence for the ${section || 'discussion'} of a medical paper that reports the main finding of this study, in plain academic English, with its numbers if the abstract gives them. Do not add a citation marker. Reply with the sentence only.\n\nTitle: ${paper.title}\nAbstract: ${String(paper.abstract || '').slice(0, 3000)}`)).trim().replace(/^"|"$/g, '');
      setOwn(out);
    } catch (e) { setError(e.message || String(e)); } finally { setWriting(false); }
  };
  return (
    <li className="space-y-2 p-3">
      <a href={paper.url} target="_blank" rel="noreferrer" className="text-[14px] font-semibold leading-5 hover:underline" dir="ltr">{paper.title}</a>
      <p className="muted text-[12px]">{[paper.journal, paper.year, paper.source].filter(Boolean).join(' · ')}</p>
      {quote && <blockquote dir="ltr" className="rounded-[10px] border-s-4 border-emerald-600 bg-emerald-50 p-2 text-[12px] leading-5">{quote.length > 420 ? `${quote.slice(0, 420)}…` : quote}</blockquote>}
      {!done && !shown && !quote && <WhereItSays paper={paper} claim={fixed || spots[pick] || ''} L={L} />}
      {done ? <p className="text-[13px] font-semibold text-emerald-700">{L(`Cited in ${done}, and added to the reference list, as tracked changes.`, `استُشهد به في ${done} وأُضيف إلى قائمة المراجع كتعديلات متتبَّعة.`)}</p>  : shown ? (
        <div className="space-y-2">
          <ChangePreview changes={shown.changes} where={shown.where} L={L} />
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={() => go(shown.sentence, shown.opts)} className="mod-solid inline-flex min-h-[38px] items-center gap-1.5 rounded-full px-3 text-[13px] font-semibold"><FilePenLine size={14} aria-hidden="true" /> {L('Make this change', 'نفّذ هذا التعديل')}</button>
            <button type="button" onClick={() => setShown(null)} className="btn-ghost min-h-[38px] px-3 text-[13px]">{L('Cancel', 'إلغاء')}</button>
          </div>
          <ErrorNote error={error} />
        </div>
      ) : (
        <>
          {spots.length > 0 && (
            <>
              <p className="muted text-[12px]">{fixed ? L('Cite it after this sentence:', 'استشهد به بعد هذه الجملة:') : L('Where it fits in your text:', 'أين يناسب في نصك:')}</p>
              <div className="space-y-1.5">
                {spots.map((s, i) => (
                  <button key={i} type="button" onClick={() => setPick(i)} dir="auto"
                    className={`block w-full rounded-[12px] border p-2 text-start text-[12px] leading-5 ${i === pick ? 'border-brand-700 bg-brand-50' : 'border-line'}`}>{s}</button>
                ))}
              </div>
              <button type="button" onClick={() => cite(spots[pick])} className="mod-solid inline-flex min-h-[38px] items-center gap-1.5 rounded-full px-3 text-[13px] font-semibold">
                <Quote size={14} aria-hidden="true" /> {L('Cite it here', 'استشهد به هنا')}
              </button>
            </>
          )}
          {!fixed && (
            own ? (
              <div className="space-y-1.5">
                <textarea value={own} onChange={(e) => setOwn(e.target.value)} rows={3} dir="auto" className="input w-full text-[12px] leading-5" />
                <button type="button" onClick={() => cite('', { newText: own, section })} className="mod-solid inline-flex min-h-[38px] items-center gap-1.5 rounded-full px-3 text-[13px] font-semibold">
                  <FilePenLine size={14} aria-hidden="true" /> {L(`Add this sentence to the ${section || 'discussion'}`, 'أضف هذه الجملة')}
                </button>
              </div>
            ) : hasKey() && (
              <button type="button" disabled={writing} onClick={write} className="btn-soft inline-flex min-h-[36px] items-center gap-1.5 px-3 text-[13px]">
                {writing ? <Loader2 size={14} className="animate-spin" aria-hidden="true" /> : <Sparkles size={14} aria-hidden="true" />} {L('Write a new sentence about it', 'اكتب جملة جديدة عنه')}
              </button>
            )
          )}
        </>
      )}
      <ErrorNote error={error} />
    </li>
  );
}

/** Newer papers on the topic, each with where to cite it in this part of the paper. */
export function NewerPapers({ query, since, body, section, onCite, L, auto = true, limit = 8 }) {
  const [q, setQ] = useState(query);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [results, setResults] = useState(null);
  const run = async (e) => {
    e?.preventDefault();
    setBusy(true); setError('');
    try { setResults(await searchRecent(q, since, limit)); } catch (err) { setError(err.message || String(err)); } finally { setBusy(false); }
  };
  useEffect(() => { if (auto && q.trim()) run(); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <section className="space-y-2">
      <p className="muted text-[13px] leading-5">{since ? L(`Papers from ${since} on. Edit the words if you like.`, `أوراق من ${since} فصاعدًا. عدّل الكلمات إن شئت.`) : L('Edit the words if you like.', 'عدّل الكلمات إن شئت.')}</p>
      <form onSubmit={run} className="flex gap-2">
        <input value={q} onChange={(e) => setQ(e.target.value)} className="input min-h-[44px] flex-1 text-[14px]" dir="ltr" aria-label={L('Search words', 'كلمات البحث')} />
        <button type="submit" disabled={busy || !q.trim()} className="mod-solid inline-flex min-h-[44px] items-center gap-2 rounded-full px-4 text-[14px] font-semibold">
          {busy ? <Loader2 size={16} className="animate-spin" aria-hidden="true" /> : <Search size={16} aria-hidden="true" />} {L('Search', 'ابحث')}
        </button>
      </form>
      <ErrorNote error={error} />
      {results && (results.length
        ? <ol className="divide-y divide-line rounded-[16px] border border-line">{results.map((p) => <CiteRow key={p.id} paper={p} body={body} onCite={onCite} section={section} L={L} />)}</ol>
        : <p className="muted text-[13px]">{L('Nothing found. Try fewer words.', 'لم يُعثر على شيء. جرّب كلمات أقل.')}</p>)}
    </section>
  );
}

/** A source for one sentence that makes a claim with no citation. */
export function SourceForClaim({ sentence, onCite, L }) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [results, setResults] = useState(null);
  const [q, setQ] = useState(claimQuery(sentence));
  const [libResults, setLibResults] = useState(null);
  const run = async (e) => {
    e?.preventDefault();
    setOpen(true); setBusy(true); setError('');
    // The child health library is asked first; the web fills in while the library is still growing.
    const [lib, web] = await Promise.allSettled([librarySourcesForClaim(sentence, []), searchRecent(q, 0, 4)]);
    const fromLibrary = lib.status === 'fulfilled' ? lib.value.library : [];
    const seen = new Set(fromLibrary.map((p) => String(p.doi || '').toLowerCase()).filter(Boolean));
    const fromWeb = web.status === 'fulfilled' ? web.value.filter((p) => !p.doi || !seen.has(String(p.doi).toLowerCase())) : [];
    setLibResults(fromLibrary);
    setResults(fromWeb);
    if (web.status === 'rejected' && !fromLibrary.length) setError(web.reason?.message || String(web.reason));
    setBusy(false);
  };
  return (
    <div className="space-y-2 rounded-[14px] border border-line p-3 text-[13px] leading-5">
      <p dir="auto">{sentence}</p>
      {!open ? (
        <button type="button" onClick={run} className="btn-soft inline-flex min-h-[36px] items-center gap-1.5 px-3 text-[13px]"><Search size={14} aria-hidden="true" /> {L('Find a source and cite it', 'ابحث عن مصدر واستشهد به')}</button>
      ) : (
        <>
          <form onSubmit={run} className="flex gap-2">
            <input value={q} onChange={(e) => setQ(e.target.value)} className="input min-h-[40px] flex-1 text-[13px]" dir="ltr" aria-label={L('Search words', 'كلمات البحث')} />
            <button type="submit" disabled={busy} className="btn-soft inline-flex min-h-[40px] items-center px-3">{busy ? <Loader2 size={14} className="animate-spin" aria-hidden="true" /> : <Search size={14} aria-hidden="true" />}</button>
          </form>
          <ErrorNote error={error} />
          {libResults && libResults.length > 0 && (
            <>
              <p className="eyebrow inline-flex items-center gap-1.5"><BookOpen size={14} aria-hidden="true" /> {L('From the child health library', 'من مكتبة صحة الطفل')}</p>
              <ol className="divide-y divide-line rounded-[12px] border border-emerald-600">{libResults.map((p) => <CiteRow key={`lib-${p.doi || p.id}`} paper={p} body="" fixed={sentence} quote={p.libraryQuote} onCite={onCite} L={L} />)}</ol>
            </>
          )}
          {libResults && !libResults.length && results && <p className="muted text-[12px]">{L('The library has no passage on this yet, so these come from the wider web.', 'المكتبة لا تحتوي فقرة عن هذا بعد، لذلك هذه النتائج من الإنترنت.')}</p>}
          {results && results.length > 0 && libResults && libResults.length > 0 && <p className="eyebrow">{L('From the wider web', 'من الإنترنت')}</p>}
          {results && (results.length
            ? <ol className="divide-y divide-line rounded-[12px] border border-line">{results.map((p) => <CiteRow key={p.id} paper={p} body="" fixed={sentence} onCite={onCite} L={L} />)}</ol>
            : !(libResults && libResults.length) && <p className="muted">{L('Nothing found. Try other words.', 'لم يُعثر على شيء. جرّب كلمات أخرى.')}</p>)}
        </>
      )}
    </div>
  );
}
