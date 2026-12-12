// What the models are asked, and how their replies are read.

const cut = (s, n) => (s.length > n ? `${s.slice(0, n)}…` : s);

/** Pull the first JSON object out of a model reply (tolerates ``` fences and chatter). */
export function readJson(reply) {
  const s = String(reply || '').replace(/<think>[\s\S]*?<\/think>/g, '');
  const fence = s.match(/```(?:json)?\s*([\s\S]*?)```/);
  const body = fence ? fence[1] : s;
  const start = body.indexOf('{');
  if (start < 0) return null;
  let depth = 0;
  let inStr = false;
  for (let i = start; i < body.length; i += 1) {
    const ch = body[i];
    if (inStr) { if (ch === '\\') i += 1; else if (ch === '"') inStr = false; continue; }
    if (ch === '"') inStr = true;
    else if (ch === '{') depth += 1;
    else if (ch === '}') { depth -= 1; if (!depth) { try { return JSON.parse(body.slice(start, i + 1)); } catch { return null; } } }
  }
  return null;
}

/** Listwise rerank: the model orders candidate passages by how directly they answer. */
export function rerankPrompt(question, candidates, keep = 8) {
  const list = candidates.map((c, i) => `[C${i + 1}] (${c.section || 'text'}) ${cut(c.text.replace(/\s+/g, ' '), 650)}`).join('\n\n');
  return `You rank passages from medical papers for a question. The question may be in Arabic; the passages are in English.

Question: ${question}

Passages:
${list}

Pick up to ${keep} passages that most directly help answer the question, most useful first. Prefer passages that state findings, recommendations, doses or numbers that answer it. Leave out passages that are off the question.
Reply with JSON only: {"order":["C3","C1",...]}`;
}

export function readRerank(reply, n) {
  const j = readJson(reply);
  const order = Array.isArray(j?.order) ? j.order : [];
  const out = [];
  for (const o of order) {
    const i = Number(String(o).replace(/\D/g, '')) - 1;
    if (i >= 0 && i < n && !out.includes(i)) out.push(i);
  }
  return out;
}

/**
 * The answer prompt. passages: [{ label, section, title, year, text, translate }].
 * language: 'Arabic' | 'English'. missing: hard terms (doses, acronyms) no passage carries.
 */
export function answerPrompt(question, passages, language, missing = []) {
  const blocks = passages.map((p) => `[${p.label}] ${p.title} (${p.year || 'n.d.'}) — ${p.section || 'text'}${p.translate === false ? ' — QUOTE IN ENGLISH ONLY' : ''}\n${p.text}`).join('\n\n');
  const arabic = language === 'Arabic';
  return `You answer a question for a medical researcher using ONLY the passages below from the app's library of open-access papers on childhood pneumonia and acute respiratory infection.

Rules:
- Every sentence of the answer must rest on one or more passages and cite them by label, e.g. ["P2"].
- For every sentence give one supporting quote: copy it word for word from one of the cited passages, in English, 8 to 40 words. Do not change, shorten inside, or translate the quote.
- State a dose, number, threshold or percentage only if a passage states it. ${missing.length ? `No passage states: ${missing.join(', ')}. Say that plainly instead of giving a figure.` : ''}
- Never mention a study, guideline or author that is not in the passages. Never add facts from memory.
- If the passages do not answer the question, set "no_evidence": true and leave "answer" empty. Do this also when the question asks about a named study that is not in the passages.
- Write the answer sentences in ${language}.${arabic ? ' For each quote also give "quote_translation": an Arabic translation of the quote. For passages marked QUOTE IN ENGLISH ONLY leave quote_translation empty.' : ' Leave quote_translation empty.'}
- 2 to 6 sentences. Plain, careful wording; say how strong the evidence is when the passage says it.

Question: ${question}

Passages:
${blocks}

Reply with JSON only:
{"no_evidence": false, "answer": [{"text": "...", "cites": ["P1"], "quote": "...", "quote_translation": ""}], "gaps": "one sentence on what the passages do not cover, or empty"}`;
}

/** Judge for the test set: does this passage support this sentence? */
export function supportPrompt(sentence, passage) {
  return `Does the passage support the claim? Answer "yes" only if the passage states what the claim says (a paraphrase or translation is fine). Answer "no" if the passage is off the claim, says something different, or the claim adds facts the passage does not state.

Claim: ${sentence}

Passage:
${passage}

Reply with JSON only: {"supports": "yes" | "no", "why": "one short reason"}`;
}
