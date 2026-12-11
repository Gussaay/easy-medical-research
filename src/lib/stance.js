// How later papers cite a paper: supporting, contrasting or mentioning, the
// way scite sorts them. Each label belongs to one citing sentence and is never
// shown without that sentence. The AI suggests a label from the sentence alone;
// the researcher can change it, and their choice always wins. Pure: no
// network and no storage here.

export const STANCES = [
  { id: 'supporting', en: 'Supporting', ar: 'داعمة', tone: 'emerald' },
  { id: 'contrasting', en: 'Contrasting', ar: 'معارضة', tone: 'red' },
  { id: 'mentioning', en: 'Mentioning', ar: 'ذاكرة فقط', tone: 'slate' },
];
export const stanceById = (id) => STANCES.find((s) => s.id === id) || null;

const clean = (t) => String(t || '').replace(/\s+/g, ' ').trim();

/** One row per citing sentence, with a stable id; sentences with no words are dropped (no label without its quote). */
export function contextRows(entries = []) {
  const seen = new Set();
  const rows = [];
  for (const e of entries) {
    const text = clean(e.text);
    if (text.split(' ').length < 4) continue;
    const id = `${e.citingId || e.citingTitle || ''}|${text.slice(0, 80)}`;
    if (seen.has(id)) continue;
    seen.add(id);
    rows.push({ id, text, citingTitle: clean(e.citingTitle), citingYear: e.citingYear || null, citingDoi: e.citingDoi || '', intents: e.intents || [], source: e.source || 'Semantic Scholar' });
  }
  return rows;
}

/** Asks for a label for each citing sentence, judged from that sentence only. */
export function stancePrompt({ cited, rows, language = 'English' }) {
  return `Each numbered sentence below comes from a later paper that cites this paper:
"${clean(cited?.title) || 'the cited paper'}"${cited?.year ? ` (${cited.year})` : ''}.

For each sentence, say how it uses the cited paper, judging ONLY from the sentence itself:
- "supporting": the citing authors report findings that agree with, confirm or replicate it, or they rely on it as evidence for their own result.
- "contrasting": the citing authors report findings that disagree with it, fail to replicate it, or question or criticise it.
- "mentioning": anything else (background, methods borrowed, a passing reference). When unsure, choose "mentioning".
A sentence may cite several papers; judge only its relation to the cited paper above.
Give a reason of at most 15 words in ${language}.

Reply with JSON only: {"c":[{"n":1,"s":"supporting|contrasting|mentioning","r":"reason"}]}

${rows.map((r, i) => `${i + 1}. ${r.text.slice(0, 600)}`).join('\n')}`;
}

/** The AI's labels by row id. Anything unreadable, or a number with no sentence, is left out. */
export function stanceFromReply(reply, rows) {
  const out = {};
  for (const c of Array.isArray(reply?.c) ? reply.c : []) {
    const row = rows[Number(c?.n) - 1];
    const s = String(c?.s || '').toLowerCase().trim();
    if (!row || !row.text || !stanceById(s)) continue;
    out[row.id] = { ai: s, reason: clean(c?.r).slice(0, 160) };
  }
  return out;
}

/** The label that counts: the researcher's own, else the AI's; none when the sentence is missing. */
export const stanceOf = (row) => (row?.text ? row.user || row.ai || '' : '');

export function stanceCounts(rows = []) {
  const c = { supporting: 0, contrasting: 0, mentioning: 0, unlabelled: 0 };
  for (const r of rows) {
    const s = stanceOf(r);
    if (s) c[s] += 1; else if (r.text) c.unlabelled += 1;
  }
  return c;
}

/** The contrasting sentences, for the examiner panel: each with the citing paper it comes from. */
export function contrastingLines(rows = [], max = 6) {
  return rows.filter((r) => stanceOf(r) === 'contrasting').slice(0, max)
    .map((r) => `"${r.text.slice(0, 400)}" (${r.citingTitle || 'a citing paper'}${r.citingYear ? `, ${r.citingYear}` : ''})`);
}
