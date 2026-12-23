// Runs the language and study-design layers (writingLayers.js) over a document or one
// paragraph. The layers stay separate behind the screen: rules need no AI, language goes
// through the account's writing service, study design uses the person's own key.
import { runLayers } from './writingLayers.js';
import { appWritingCall, waitingWords } from './writingCall.js';

const GROUP = 12; // paragraphs in one go, so progress shows and nothing read is lost

/** paragraphs: [{ text, section }]. onPart(soFar) after each group; stop() ends it early. */
export async function readLayers(paragraphs, { paper = {}, onPart = () => {}, stop = () => false, call = null } = {}) {
  const ask = call || await appWritingCall();
  const sentences = [];
  let waiting = { b: 0, c: 0 };
  let why = '';
  let done = 0;
  for (let i = 0; i < paragraphs.length && !stop(); i += GROUP) {
    const part = paragraphs.slice(i, i + GROUP);
    const r = await runLayers(part, { call: ask, paper });
    done += part.length;
    sentences.push(...r.sentences.filter((s) => s.fixes.some((f) => f.layer !== 'a')).map((s) => ({ text: s.text, fixes: s.fixes.filter((f) => f.layer !== 'a') })));
    waiting = { b: waiting.b + r.counts.waiting.b, c: waiting.c + r.counts.waiting.c };
    if (r.waitingWhy) why = r.waitingWhy;
    onPart({ sentences: [...sentences], waiting, why, done, total: paragraphs.length });
  }
  return { sentences, waiting, why, done, total: paragraphs.length, words: waitingWords[why] || null };
}
