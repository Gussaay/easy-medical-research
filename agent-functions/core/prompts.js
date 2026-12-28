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

Pick up to ${keep} passages that most directly help answer the question, most useful first. Prefer passages that state findings, recommendations, doses or numbers that answer it. Leave out passages that are off the question, and passages that only mention the question's subject in passing (one or two words in a background or discussion paragraph about something else).
Also name the question's main subject ("entity": the disease, drug, test, intervention or measure it asks about, in English) and the kind of answer it asks for ("claim_type": POLICY, GUIDELINE_RECOMMENDATION, DOSE_OR_THRESHOLD, EFFECT_SIZE or BACKGROUND).
Reply with JSON only: {"order":["C3","C1",...], "entity": "...", "claim_type": "..."}`;
}

/** The question's subject and claim type from the rerank reply (empty when missing). */
export function readQuestionFacts(reply) {
  const j = readJson(reply) || {};
  const t = String(j.claim_type || '').toUpperCase().trim();
  return { entity: String(j.entity || '').trim().slice(0, 80), claimType: ['POLICY', 'GUIDELINE_RECOMMENDATION', 'DOSE_OR_THRESHOLD', 'EFFECT_SIZE', 'BACKGROUND'].includes(t) ? t : '' };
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
  const kind = { GUIDELINE: 'guideline', POLICY: 'official policy', SYSTEMATIC_REVIEW: 'systematic review', PRIMARY_STUDY: 'original study', OTHER: 'other paper' };
  const issued = (p) => (p.body ? ` — issued by ${p.body}${p.jurisdiction ? ` (${p.jurisdiction})` : ''}` : '');
  const blocks = passages.map((p) => `[${p.label}] ${p.title} (${p.year || 'n.d.'}) — ${kind[p.sourceClass] || 'other paper'}${issued(p)} — ${p.section || 'text'}${p.translate === false ? ' — QUOTE IN ENGLISH ONLY' : ''}\n${p.text}`).join('\n\n');
  const arabic = language === 'Arabic';
  return `Research and education only. Do not diagnose or prescribe for an identifiable or individual patient. Report population-level evidence and its uncertainty; never turn study associations into causal treatment advice.

You answer a question for a medical researcher using ONLY the passages below from the app's library of open-access papers on child health: pneumonia and acute respiratory infection, malnutrition and growth, and integrated management of childhood illness (IMNCI).

Rules:
- Every sentence of the answer must rest on one or more passages and cite them by label, e.g. ["P2"].
- For every sentence give one supporting quote: copy it word for word from one of the cited passages, in English, 8 to 40 words. Do not change, shorten inside, or translate the quote.
- State a dose, number, threshold or percentage only if a passage states it. ${missing.length ? `No passage states: ${missing.join(', ')}. Say that plainly instead of giving a figure.` : ''}
- When a sentence rests on a guideline or policy passage, name the issuing body in the sentence (for example "WHO recommends…", "the British Thoracic Society guideline…"). The body is given with each passage; never name one that is not given.
- Never mention a study, guideline or author that is not in the passages. Never add facts from memory.
- If the passages do not answer the question, set "no_evidence": true and leave "answer" empty. Do this also when the question asks about a named study that is not in the passages.
- Write the answer sentences in ${language}.${arabic ? ' For each quote also give "quote_translation": an Arabic translation of the quote. For passages marked QUOTE IN ENGLISH ONLY leave quote_translation empty.' : ' Leave quote_translation empty.'}
- 2 to 6 sentences. Plain, careful wording; say how strong the evidence is when the passage says it.
- Give each sentence a "type", the kind of claim it makes, chosen honestly from what the sentence says:
  POLICY (what a country or programme officially does or requires), GUIDELINE_RECOMMENDATION (what should be done, a recommended treatment or practice),
  DOSE_OR_THRESHOLD (a dose, duration, cut-off or schedule to use), EFFECT_SIZE (a measured result: a rate, risk, odds, difference, prevalence),
  BACKGROUND (a general statement of fact), NONE (no factual claim).
  A study that reports what a guideline or ministry recommends still makes the claim a GUIDELINE_RECOMMENDATION or POLICY.
- Give each sentence an "entity": the main thing it is about (a disease, drug, test, intervention or measure), in English, as the passage names it.
- Set "question_kind": "methods" when the question asks how to do research (study design, sample size, statistics, writing, referencing) rather than about children's health; otherwise "clinical". For a methods question leave "answer" empty.

Question: ${question}

Passages:
${blocks}

Reply with JSON only:
{"question_kind": "clinical", "no_evidence": false, "answer": [{"text": "...", "type": "EFFECT_SIZE", "entity": "...", "cites": ["P1"], "quote": "...", "quote_translation": ""}], "gaps": "one sentence on what the passages do not cover, or empty"}`;
}

/** Second try after the honesty check dropped claims: the dropped ones must not come back in other words. */
export function retryNote(dropped) {
  const lines = dropped.map((d) => `- "${cut(d.text, 240)}" (${d.reason === 'side_mention' ? 'the passage only mentions this in passing' : d.reason === 'class_mismatch' ? 'this kind of claim needs a guideline or policy document, and none of the passages is one' : 'the only passage for it is too old'})`).join('\n');
  return `\n\nAn earlier answer to this question made these claims, which cannot be shown:\n${lines}\nDo not make these claims again, in any wording, and do not give them a different type. Answer only with what the passages support for other claims; if nothing is left, set "no_evidence": true.`;
}

/** Judge for the test set: does this passage support this sentence? */
export function supportPrompt(sentence, passage) {
  return `Does the passage support the claim? Answer "yes" only if the passage states what the claim says (a paraphrase or translation is fine). Answer "no" if the passage is off the claim, says something different, or the claim adds facts the passage does not state.

Claim: ${sentence}

Passage:
${passage}

Reply with JSON only: {"supports": "yes" | "no", "why": "one short reason"}`;
}

/**
 * Does the checked answer answer the question that was asked? Run after every
 * other check, on the sentences that would be shown (counting-run review,
 * 2026-12-14): answers built from papers that only touch the subject read as
 * supported, sentence by sentence, while saying nothing the question asked for.
 */
export function onPointPrompt(question, sentences) {
  const lines = sentences.map((s, i) => `${i + 1}. ${cut(String(s.text || ''), 300)}\n   Quoted passage: "${cut(String(s.quote || ''), 400)}"\n   From: ${cut(String(s.title || ''), 160)}`).join('\n');
  return `A reader asked a question and is about to be shown the answer below, built from quoted passages of medical papers. The question may be in Arabic.

Question: ${question}

Answer:
${lines}

Does this answer give the reader what the question asks for? Answer "yes" only if, taken together, the sentences directly answer the question asked: how it is managed or treated for a question on management, what the law, policy or guideline says for a question on those, what a term means for a definition, the effect or figure asked about for a question on effects or numbers.
Answer "no" if the sentences are about something nearby instead: another condition, population or setting, the design or setting of a study, a side detail, or a figure that does not answer the question. A true sentence that does not answer the question is "no".

Reply with JSON only: {"on_point": "yes" or "no", "reason": "one short sentence"}`;
}
