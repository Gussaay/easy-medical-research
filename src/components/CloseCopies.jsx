import { useState } from 'react';
import { FilePenLine, Loader2, Quote, Sparkles } from 'lucide-react';
import { CalmNote, CopyButton, painted } from './ui.jsx';
import DoneLine from './DoneLine.jsx';
import { hasKey } from '../lib/ai.js';
import { asItStands } from '../lib/citekeep.js';
import { groupNumbers } from '../lib/verifier.js';
import { lostTokens } from './SafeParaphrase.jsx';
import { suggestSentence } from '../lib/suggestsentence.js';

const numbersOf = (s) => [...String(s).matchAll(/\[([\d\s,–-]+)\]/g)].flatMap((m) => groupNumbers(m[1]));

/** The sentence with the words it shares with its source marked. */
function Marked({ text, runs }) {
  const out = [];
  let at = 0;
  runs.forEach((r, i) => { out.push(<span key={`a${i}`}>{text.slice(at, r.from)}</span>, <mark key={`b${i}`} className="rounded-sm bg-amber-200 px-0.5 text-amber-900">{text.slice(r.from, r.to)}</mark>); at = r.to; });
  out.push(<span key="z">{text.slice(at)}</span>);
  return <p dir="auto" className="break-words text-[14px] leading-6">{out}</p>;
}

function One({ c, n, now, number, L, onApply, undoer, draft, setDraft, busy, onAsk, note, done, setDone }) {
  const editing = draft !== undefined;
  const lost = editing ? lostTokens(now, draft) : [];
  const put = (text, why) => { try { onApply({ kind: 'replace', find: now, text, why }); setDone({ undo: undoer?.() || null }); } catch (e) { note.set(e.message || String(e)); } };
  return (
    <li className="space-y-2.5 rounded-[16px] border border-line bg-card p-3.5" data-close-copy={c.words}>
      <p className="text-[13px] font-semibold leading-5 text-amber-800">{n}. {L(`${c.words} of its words stand in reference ${number}`, `${c.words} من كلماتها موجودة في المرجع ${number}`)}</p>
      <Marked text={c.sentence} runs={c.runs} />
      <details className="text-[13px] leading-5">
        <summary className="min-h-[32px] cursor-pointer font-semibold leading-8">{L('What the reference says', 'ما يقوله المرجع')}</summary>
        <blockquote dir="ltr" className="border-s-4 border-brand-600 ps-2.5">“{c.theirs}”</blockquote>
        {c.title && <p className="muted mt-1" dir="ltr">{c.url ? <a href={c.url} target="_blank" rel="noreferrer" className="underline">{c.title}</a> : c.title}</p>}
      </details>
      {done ? <DoneLine text={L('Reworded in your document, as a tracked change.', 'أُعيدت صياغتها في مستندك كتعديل متتبَّع.')} undo={done.undo} onBack={() => setDone(undefined)} L={L} /> : !now ? <p className="muted text-[13px]">{L('This sentence has been changed since.', 'تغيّرت هذه الجملة منذ ذلك.')}</p> : (
        <>
          {editing && (
            <label className="block text-[13px] font-semibold leading-5">{L('Suggested wording. Change it as you like:', 'الصياغة المقترحة. عدّلها كما تشاء:')}
              <textarea dir="auto" className="input mt-1 min-h-[110px] text-[15px] font-normal leading-6" rows={Math.min(10, Math.max(4, Math.ceil(draft.length / 38)))} value={draft} onChange={(e) => setDraft(e.target.value)} />
            </label>
          )}
          {lost.length > 0 && <p className="text-[13px] font-semibold leading-5 text-red-700">{L(`Put back: ${lost.map((t) => t.text).slice(0, 4).join(', ')}`, `أعد: ${lost.map((t) => t.text).slice(0, 4).join('، ')}`)}</p>}
          <div className="flex flex-wrap gap-2">
            {editing && onApply && <button type="button" disabled={!draft.trim() || lost.length > 0} onClick={() => put(draft.trim(), `Reworded: it was close to reference ${number}`)} className="mod-solid inline-flex min-h-[44px] items-center gap-1.5 rounded-full px-5 text-[14px] font-semibold disabled:opacity-50"><FilePenLine size={15} aria-hidden="true" /> {L('Add', 'أضف')}</button>}
            {!editing && hasKey() && <button type="button" disabled={busy} onClick={onAsk} className="mod-solid inline-flex min-h-[44px] items-center gap-1.5 rounded-full px-4 text-[14px] font-semibold">{busy ? <Loader2 size={15} className="animate-spin" aria-hidden="true" /> : <Sparkles size={15} aria-hidden="true" />} {busy ? L('Rewording…', 'أعيد الصياغة…') : L('Suggest a rewording', 'اقترح صياغة')}</button>}
            {!editing && <button type="button" onClick={() => setDraft(now)} className="btn-soft min-h-[44px] px-4 text-[14px]">{L('Reword it myself', 'أعيد صياغتها بنفسي')}</button>}
            {!editing && onApply && c.share >= 70 && <button type="button" onClick={() => put(now.replace(/^(.*?)(\s*\[[\d\s,–-]+\])?([.!?]*)$/s, (all, words, cite, end) => `“${words.trim()}”${cite || ''}${end}`), `Quoted from reference ${number}`)} className="btn-soft inline-flex min-h-[44px] items-center gap-1.5 px-3 text-[14px]"><Quote size={14} aria-hidden="true" /> {L('Show it as a quotation', 'اجعلها اقتباسًا')}</button>}
            {editing && <button type="button" onClick={() => setDraft(undefined)} className="btn-soft min-h-[44px] px-4 text-[14px]">{L('Cancel', 'إلغاء')}</button>}
            {!onApply && editing && <CopyButton text={draft} label={L('Copy', 'نسخ')} />}
          </div>
        </>
      )}
      <CalmNote>{note.text}</CalmNote>
    </li>
  );
}

/** The cited sentences that stand too close to their own reference (closecopy.js), each with a rewording to add. */
export default function CloseCopies({ copies, text, readable = 0, L, onApply, undoer = null }) {
  const [drafts, setDrafts] = useState({});
  const [busy, setBusy] = useState({});
  const [notes, setNotes] = useState({});
  const [done, setDone] = useState({});
  const [many, setMany] = useState(6);
  const flat = String(text || '').replace(/\s+/g, ' ');
  const set = (fn, k, v) => fn((x) => ({ ...x, [k]: v }));
  const rows = copies.map((c, i) => {
    const now = asItStands(flat, c.sentence);
    const was = numbersOf(c.sentence);
    const is = numbersOf(now);
    return { c, k: `${i}:${c.words}`, now, number: is.length === was.length ? is[was.indexOf(c.number)] ?? c.number : c.number };
  });
  const ask = async (r) => {
    set(setBusy, r.k, true); set(setNotes, r.k, '');
    await painted();
    try {
      const run = r.c.runs.map((x) => `"${r.c.sentence.slice(x.from, x.to)}"`).join('; ');
      const words = await suggestSentence(r.now, `These words are the same as in the source it cites: ${run}. Say the same in the author's own words and with another sentence structure, so that no run of five words is shared.`, L);
      set(setDrafts, r.k, words);
    } catch (e) { set(setNotes, r.k, e.message || String(e)); }
    set(setBusy, r.k, false);
  };
  const open = rows.filter((r) => !done[r.k] && r.now && drafts[r.k] === undefined);
  const all = async () => { for (const r of open) await ask(r); };
  return (
    <section className="space-y-2.5" data-close-copies={copies.length}>
      <h4 className="text-[16px] font-bold leading-6">{L('Your sentences beside the references they cite', 'جملك بجانب المراجع التي تستشهد بها')}</h4>
      {!copies.length ? <p className="text-[14px] leading-6">{readable ? L(`No cited sentence repeats the words of its reference. ${readable} ${readable === 1 ? 'reference' : 'references'} could be read.`, `لا توجد جملة تكرر كلمات مرجعها. أمكن قراءة ${readable} مرجعًا.`) : L('None of your references could be read, so nothing was compared.', 'تعذّرت قراءة مراجعك، فلم تُقارن أي جملة.')}</p> : (
        <>
          <p className="text-[14px] leading-6">{L(`${copies.length} ${copies.length === 1 ? 'sentence uses' : 'sentences use'} the same words as the reference it cites. A checker may count this as copying even with the citation. The shared words are marked.`, `${copies.length} جمل تستخدم كلمات المرجع نفسها. قد يعدّها الفاحص نسخًا حتى مع الاستشهاد. الكلمات المشتركة مظللة.`)}</p>
          {hasKey() && open.length > 1 && <button type="button" disabled={Object.values(busy).some(Boolean)} onClick={all} className="btn-soft inline-flex min-h-[46px] w-full items-center justify-center gap-2 px-4 text-[14px] font-semibold">{Object.values(busy).some(Boolean) ? <Loader2 size={15} className="animate-spin" aria-hidden="true" /> : <Sparkles size={15} aria-hidden="true" />} {L(`Suggest a rewording for all ${open.length}`, `اقترح صياغة للجميع (${open.length})`)}</button>}
          <ol className="space-y-2.5">
            {rows.slice(0, many).map((r, i) => (
              <One key={r.k} n={i + 1} c={r.c} now={r.now} number={r.number} L={L} onApply={onApply} undoer={undoer} draft={drafts[r.k]} setDraft={(v) => set(setDrafts, r.k, v)} busy={Boolean(busy[r.k])} onAsk={() => ask(r)}
                note={{ text: notes[r.k], set: (v) => set(setNotes, r.k, v) }} done={done[r.k]} setDone={(v) => set(setDone, r.k, v)} />
            ))}
          </ol>
          {rows.length > many && <button type="button" onClick={() => setMany((n) => n + 10)} className="btn-soft min-h-[46px] w-full text-[14px]">{L(`Show more (${rows.length - many} left)`, `اعرض المزيد (بقي ${rows.length - many})`)}</button>}
        </>
      )}
    </section>
  );
}
