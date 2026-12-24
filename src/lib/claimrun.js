// Asks the AI, five sentences at a time, whether the cited papers say what the text says.
import { askJson } from './readingrunner.js';
import { claimPrompt, claimVerdicts, claimsToAsk } from './proposalclaims.js';

/** Returns the verdicts for every cited sentence of the text, and those read earlier for other parts of the proposal. */
export async function checkClaims({ liveId, text, sources, kept = null, onStep = () => {}, askFor = askJson }) {
  const known = new Map((kept?.rows || []).filter((r) => r.verdict !== 'unread').map((r) => [r.text, r]));
  const claims = claimsToAsk(text, sources);
  const todo = claims.filter((c) => !known.has(c.text));
  for (let i = 0; i < todo.length; i += 5) {
    onStep(Math.min(i + 5, todo.length), todo.length);
    const some = todo.slice(i, i + 5);
    const reply = await askFor(liveId, () => claimPrompt(some), 'claims');
    for (const r of claimVerdicts(reply, some)) known.set(r.text, r);
  }
  // Sentences of the other sections keep their verdicts: the check before download reads them all.
  return { rows: [...known.values()].slice(-400), ok: kept?.ok || [], at: Date.now() };
}
