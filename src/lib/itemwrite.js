// Missing parts written from the paper itself: one call, the paper sent whole or in smaller pieces until it
// fits, and what the paper does not say left in [brackets].
import { ask } from './ai.js';
import { DRAFT_SIZES, draftContext } from './draftcontext.js';
import { parseJsonReply } from './fixes.js';
import { guardContext, guardItem, plainHyphens } from './suggestguard.js';

/** items [{ key, en, section }] -> { key: words }. answer(prompt) so a test needs no network. */
export async function writeItems(items, text, guideline = 'the reporting guideline', L = (en) => en, answer = (p) => ask(p)) {
  const write = (size) => answer(`You help a medical author complete the paper below (${guideline}).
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
  const { own } = guardContext(text);
  const out = {};
  for (const it of json.items) {
    if (!items.some((i) => i.key === String(it.n)) || !String(it.text || '').trim()) continue;
    // What the paper does not say (a 100% response rate, no missing data) is offered in brackets.
    const safe = guardItem({ kind: 'add', text: plainHyphens(String(it.text).trim()) }, { own });
    if (safe) out[String(it.n)] = safe.text;
  }
  return out;
}
