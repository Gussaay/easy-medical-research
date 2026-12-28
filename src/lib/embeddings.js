// Semantic layer on the researcher's own Gemini key: embeddings for
// meaning-level originality checks and library search. Everything
// degrades gracefully to keyword methods when no key is present.
import { getStore } from './store.js';
import { permissionsFor } from './permissions.js';
import { requireAiConsent, requestScope, assertNoPatientIdentifiers } from './aiconsent.js';

export async function embedTexts(texts) {
  for (const text of texts) assertNoPatientIdentifiers(text);
  const key = getStore('settings', {}).geminiKey;
  if (!key) throw new Error('Semantic checks need your Gemini key (Settings).');
  if (!permissionsFor(getStore('account', null), getStore('permTable', null)).useAi) throw new Error('Your account cannot use AI tools.');
  const consentScope = requestScope();
  await requireAiConsent(consentScope, { channel: 'own' });
  const out = [];
  for (let i = 0; i < texts.length; i += 50) {
    if (!permissionsFor(getStore('account', null), getStore('permTable', null)).useAi) throw new Error('Your account cannot use AI tools.');
    await requireAiConsent(consentScope, { channel: 'own' });
    const batch = texts.slice(i, i + 50);
    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/gemini-embedding-001:batchEmbedContents?key=${encodeURIComponent(key)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          requests: batch.map((text) => ({
            model: 'models/gemini-embedding-001',
            content: { parts: [{ text: text.slice(0, 4000) }] },
          })),
        }),
      },
    );
    if (!res.ok) throw new Error(`Embedding request failed (${res.status}).`);
    const data = await res.json();
    for (const e of data.embeddings || []) out.push(e.values);
  }
  return out;
}

export function cosine(a, b) {
  let dot = 0; let na = 0; let nb = 0;
  for (let i = 0; i < Math.min(a.length, b.length); i += 1) {
    dot += a[i] * b[i]; na += a[i] * a[i]; nb += b[i] * b[i];
  }
  return na && nb ? dot / (Math.sqrt(na) * Math.sqrt(nb)) : 0;
}

export const sentencesOf = (text = '') =>
  text.split(/(?<=[.!?])\s+/).map((s) => s.trim()).filter((s) => s.split(/\s+/).length >= 6);

/**
 * Meaning-level overlap: draft sentences whose closest library
 * sentence is near-identical in meaning, even when reworded.
 * Threshold 0.86 is deliberately strict — paraphrase of an idea you
 * cite is scholarship; near-identical meaning without citation is
 * the thing to fix.
 */
export async function semanticOverlap(draftText, libraryPapers) {
  const draftSentences = sentencesOf(draftText).slice(0, 60);
  const sourceSentences = libraryPapers
    .filter((p) => p.abstract)
    .flatMap((p) => sentencesOf(p.abstract).map((s) => ({ sentence: s, paper: p })))
    .slice(0, 300);
  if (!draftSentences.length || !sourceSentences.length) return [];
  const [draftVecs, sourceVecs] = await Promise.all([
    embedTexts(draftSentences),
    embedTexts(sourceSentences.map((s) => s.sentence)),
  ]);
  const hits = [];
  draftSentences.forEach((sentence, i) => {
    let best = { score: 0, source: null };
    sourceVecs.forEach((vec, j) => {
      const score = cosine(draftVecs[i], vec);
      if (score > best.score) best = { score, source: sourceSentences[j] };
    });
    if (best.score >= 0.86) hits.push({ sentence, score: best.score, source: best.source });
  });
  return hits.sort((a, b) => b.score - a.score);
}
