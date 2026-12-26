import { useMemo } from 'react';
import { ShieldCheck, TriangleAlert } from 'lucide-react';
import { ask } from '../lib/ai.js';
import { compare, paraphrasePrompt, protect, refusalReason, restore } from '../lib/paraphrase.js';
import { allowedFrom, checkNumbers } from '../lib/numberGuard.js';
import { extractStudyNumbers } from '../lib/studyNumbers.js';
import { shouldRephrase } from '../lib/rephraseGate.js';

const ARABIC = /[؀-ۿ]/;

/**
 * Reword a passage with its citations and numbers locked. Tries twice; throws
 * with the reason when the AI keeps changing a citation or a number.
 * Returns { text, cites, numbers }.
 */
export async function safeParaphrase(passage, L = (en) => en) {
  // Nothing repeats in this passage? Then there is nothing to reword, and the
  // model is not asked at all: the screen says it was left as it is, and why.
  const gate = shouldRephrase(passage);
  if (!gate.call) {
    return { text: passage, unchanged: true, why: gate.why, reason: gate.reason, cites: 0, numbers: 0 };
  }
  const { masked, tokens } = protect(passage);
  // Every number the source holds, extracted by rules, is the only set the answer
  // may use: a prompt asks, this check enforces (owner, 19 Dec 2026).
  const allowed = allowedFrom(passage, extractStudyNumbers(passage));
  const arabic = ARABIC.test(passage);
  let why = '';
  let shown = '';
  for (let tryNo = 0; tryNo < 2; tryNo += 1) {
    const extra = tryNo ? `\n\nYour last version was refused: ${why} Keep every ⟦n⟧ mark exactly once and add nothing.` : '';
    const reply = await ask(paraphrasePrompt(masked, { arabic }) + extra);
    const res = restore(reply, tokens);
    if (res.ok) {
      const numbers = checkNumbers(res.text, allowed);
      if (!numbers.ok) {
        why = `these numbers are not in the passage: ${numbers.offending.join(', ')}`;
        shown = L(`the version used numbers that are not in your passage: ${numbers.offending.join(', ')}`, `النسخة استخدمت أرقامًا ليست في نصك: ${numbers.offending.join('، ')}`);
        continue;
      }
      return { text: res.text, cites: tokens.filter((t) => t.kind === 'cite').length, numbers: tokens.filter((t) => t.kind === 'number').length };
    }
    why = refusalReason(res);
    shown = refusalReason(res, L);
  }
  throw new Error(L(`The AI kept changing a citation or a number, so I did not use its version. ${shown}`, `ظل الذكاء الاصطناعي يغيّر استشهادًا أو رقمًا، فلم أستخدم نسخته. ${shown}`));
}

/** The citations and numbers of the original that the new text no longer has, word for word. */
export function lostTokens(before, after) {
  return protect(before).tokens.filter((t) => !String(after || '').includes(t.text));
}

/** Before and after, word by word, with what was kept exactly. */
export function BeforeAfter({ before, after, L }) {
  const c = useMemo(() => compare(before, after), [before, after]);
  const locked = useMemo(() => protect(before).tokens, [before]);
  const lost = useMemo(() => lostTokens(before, after), [before, after]);
  const cites = locked.filter((t) => t.kind === 'cite').length;
  const numbers = locked.length - cites;
  return (
    <div className="space-y-1.5">
      <p dir="auto" className="rounded-[10px] border border-line bg-white p-2 text-[13px] leading-5 text-[#1b1b1b] dark:bg-slate-900 dark:text-slate-100">
        {c.ops.map(([op, text], i) => (op === '+' ? <ins key={i} className="text-brand-700 underline decoration-brand-700">{text}</ins>
          : op === '-' ? <del key={i} className="text-red-700 line-through decoration-red-700">{text}</del>
            : <span key={i}>{text}</span>))}
      </p>
      {lost.length ? (
        <p className="flex items-start gap-1.5 text-[12px] font-semibold leading-4 text-red-700">
          <TriangleAlert size={14} className="mt-px shrink-0" aria-hidden="true" />
          {L(`Missing from the new version: ${lost.map((t) => t.text).slice(0, 4).join(', ')}. Put it back before you use it.`, `ناقص من النسخة الجديدة: ${lost.map((t) => t.text).slice(0, 4).join('، ')}. أعده قبل أن تستخدمها.`)}
        </p>
      ) : (
        <p className="flex items-start gap-1.5 text-[12px] leading-4 text-emerald-700">
          <ShieldCheck size={14} className="mt-px shrink-0" aria-hidden="true" />
          {L(`${cites} ${cites === 1 ? 'citation' : 'citations'} and ${numbers} ${numbers === 1 ? 'number' : 'numbers'} kept exactly. ${c.newShare}% of the words are new.`,
            `حُفظ ${cites} استشهاد و${numbers} رقم كما هي حرفيًا. ${c.newShare}% من الكلمات جديدة.`)}
        </p>
      )}
    </div>
  );
}
