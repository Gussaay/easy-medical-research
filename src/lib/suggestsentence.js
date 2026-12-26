// One better sentence for a finding that only had advice (phone test, 26 Dec 2026: "suggestion of
// sentence change better than ask user to enter the change"). The numbers and citations are locked the
// way a rewording locks them, and an answer that changes one is not used.
import { ask } from './ai.js';
import { protect, refusalReason, restore } from './paraphrase.js';

export const sentencePrompt = (masked, why) => `You edit one passage of a medical research paper for its author. An editor stopped at it for this reason:
${why}

The passage:
${masked}

Write the passage again so that the reason no longer holds, in plain academic English. Change as little as you can. Keep the author's meaning. Never add a fact, a number, a name or a source. Every mark such as ⟦1⟧ stands for something fixed: keep each one exactly once, in its place in the meaning.
Reply with the new passage only.`;

/** answer(prompt) -> text, so a test needs no network. Throws with the reason when no safe wording came back. */
export async function suggestSentence(passage, why, L = (en) => en, answer = (p) => ask(p)) {
  const { masked, tokens } = protect(passage);
  let last = '';
  for (let k = 0; k < 2; k += 1) {
    const reply = String(await answer(sentencePrompt(masked, why) + (last ? `\n\nYour last answer was refused: ${last}` : ''))).trim().replace(/^["“]|["”]$/g, '');
    const res = restore(reply, tokens);
    if (res.ok && res.text.trim() && res.text.trim() !== passage.trim() && res.text.length < passage.length * 2 + 80) return res.text.trim();
    last = res.ok ? 'it changed nothing or was too long.' : refusalReason(res);
  }
  throw new Error(L('No better wording came back that keeps your numbers and citations. Edit the sentence yourself below.', 'لم تصل صياغة أفضل تحفظ أرقامك واستشهاداتك. عدّل الجملة بنفسك أدناه.'));
}
