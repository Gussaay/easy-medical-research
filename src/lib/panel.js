// The examiner panel (لجنة المناقشة): instead of rewriting the paper, the AI
// plays the hardest examiner and asks. Three rounds:
//   1. weak   – the three weakest points in the argument, and where the
//               harshest examiner would attack first;
//   2. refs   – the draft held against the key papers in its own reference
//               list: where it contradicts, oversimplifies or misreads them;
//   3. assume – assumptions the author has not justified, and what a
//               methods critic would say.
// Every point ends in a question the author answers in their own words.
// The app never writes an answer. The questions and answers are kept as a
// record that the thinking is the author's own.
// Pure functions, tested; the runner that calls the AI is panelrunner.js.
import { parseJsonReply } from './fixes.js';
import { outline } from './outline.js';

const cur = (p) => (p.t === undefined ? p.o : p.t);
const squash = (s) => String(s || '').replace(/\s+/g, ' ').trim();
const plain = (s) => squash(s).toLowerCase().replace(/[‘’`´]/g, "'").replace(/[“”]/g, '"').replace(/[–—]/g, '-');

export const PANEL_VERSION = 1;
export const STAGES = ['weak', 'refs', 'assume'];

/** Where a short quote sits in the document: the paragraph id, or ''. */
export function quoteAt(doc, quote) {
  const q = plain(quote).replace(/[.…]+$/, '');
  if (q.length < 8) return '';
  const head = q.slice(0, 80);
  const p = (doc?.paras || []).find((x) => plain(cur(x)).includes(head));
  return p ? p.id : '';
}

/**
 * The parts of the paper the panel reads for a round, in document order,
 * cut to fit: each section keeps a share of the room in proportion to its length.
 */
export function focusText(doc, kinds, limit = 16000) {
  const byId = new Map((doc?.paras || []).map((p) => [p.id, p]));
  const take = (n) => [...n.ids, ...n.children.flatMap((c) => take(c))];
  const parts = outline(doc).filter((n) => kinds.includes(n.kind)).map((n) => ({
    title: n.title,
    text: take(n).map((id) => byId.get(id)).filter(Boolean).map(cur).filter((t) => t.trim()).join('\n'),
  })).filter((p) => p.text.length > 40);
  // A paper without recognisable headings is read from the start.
  if (!parts.length) return (doc?.paras || []).map(cur).join('\n').slice(0, limit);
  const total = parts.reduce((s, p) => s + p.text.length, 0);
  return parts.map((p) => {
    const room = total <= limit ? p.text.length : Math.max(600, Math.floor((p.text.length / total) * limit));
    return p.text.length > room ? `${p.text.slice(0, room)} …` : p.text;
  }).join('\n\n');
}

// ---------- the key papers in the paper's own reference list ----------

const surname = (raw) => {
  const m = String(raw || '').trim().match(/^([A-Z][A-Za-z'’\-]+(?:\s[A-Z][a-z'’\-]+)?)[\s,]/);
  return m ? m[1] : '';
};
const yearOf = (raw) => (String(raw || '').match(/\b(19|20)\d{2}\b/) || [''])[0];

/** The numbers inside one numeric citation such as "1,3", "2-4" or "2–4, 7". */
function numbersOf(inner) {
  const out = [];
  for (const part of inner.split(',')) {
    const range = part.trim().match(/^(\d+)\s*[-–]\s*(\d+)$/);
    if (range && Number(range[2]) - Number(range[1]) < 30) {
      for (let n = Number(range[1]); n <= Number(range[2]); n += 1) out.push(n);
    } else if (/^\d+$/.test(part.trim())) out.push(Number(part.trim()));
  }
  return out;
}

/** Does this sentence cite reference ref (by its number, or by first author and year)? */
export function cites(sentence, ref, numeric = true) {
  if (numeric) {
    const re = /[[(]([\d,\s\-–]{1,30})[\])]/g;
    let m;
    while ((m = re.exec(sentence)) !== null) {
      const before = sentence.slice(Math.max(0, m.index - 6), m.index);
      if (/[=<>]\s*$|\bn\s*$/i.test(before) || /^\s?%/.test(sentence.slice(m.index + m[0].length))) continue;
      if (numbersOf(m[1]).includes(ref.number)) return true;
    }
    return false;
  }
  const name = surname(ref.raw);
  const year = String(ref.year || yearOf(ref.raw));
  if (!name || !year) return false;
  const re = new RegExp(`\\b${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b[^.;()]{0,40}?${year}`, 'i');
  return re.test(sentence);
}

const sentencesOf = (text) => String(text || '').split(/\n+/).flatMap((para) => para.split(/(?<=[.!?])\s+(?=[A-Z0-9"“(\[])/)).map(squash).filter((s) => s.length > 20);

/** Does the paper cite by number ([3], (3)) or by author and year? */
export function citesByNumber(text) {
  return (String(text).match(/\[\d{1,3}(?:[,\s\-–]+\d{1,3})*\]/g) || []).length >= 3
    || (String(text).match(/\((\d{1,3}(?:[,\s\-–]+\d{1,3})*)\)/g) || []).length >= 5;
}

/** The sentences of the paper that cite this reference, up to max. */
export function citingSentences(text, ref, max = 6) {
  const numeric = citesByNumber(text);
  return sentencesOf(text).filter((s) => cites(s, ref, numeric)).slice(0, max);
}

/**
 * The papers the draft leans on most: the references cited in the most
 * sentences, first five by default. Each comes with its citing sentences.
 */
export function keyReferences(text, refs, n = 5) {
  const numeric = citesByNumber(text);
  const sentences = sentencesOf(text);
  return (refs || []).map((ref) => {
    const citing = sentences.filter((s) => cites(s, ref, numeric));
    return { ref, count: citing.length, sentences: citing.slice(0, 6) };
  }).filter((x) => x.count > 0)
    .sort((a, b) => b.count - a.count || a.ref.number - b.ref.number)
    .slice(0, n);
}

// ---------- prompts ----------

const RULES = (language) => `Rules:
- You are questioning the author. Do NOT rewrite the text, suggest wording or answer your own questions.
- Copy "quote" exactly from the text, 6 to 25 words, so the author can find the place. Leave it empty if there is no single place.
- Each question is one sentence, hard and specific to this paper, the kind an examiner asks out loud.
- Never invent results, numbers or sources.
- Write in ${language}. Reply with JSON only.`;

export function weakPrompt({ text, facts = {}, language = 'English' }) {
  return `You are the harshest member of the examining committee for this ${facts.kind || 'thesis or paper'}${facts.title ? ` titled "${facts.title}"` : ''}${facts.design ? ` (${facts.design})` : ''}.
Read the argument as a whole: the question, the methods that answer it, the results and what the author concludes from them.
Find the THREE weakest points in the reasoning, the weakest first: where the conclusions go beyond the data, the design cannot answer the question, a key step is missing, or the logic does not hold. Ignore grammar and style.
For each point, say where the committee would attack first and ask the one question that would hurt most.

${RULES(language)}

JSON: {"points":[{"quote":"exact words","weakness":"what is weak, one sentence","attack":"how the examiner would attack it, one sentence","question":"the question"}]}

The paper:
"""
${text}
"""`;
}

export function refPrompt({ paper, sentences, contrasting = [], language = 'English' }) {
  return `An author cites the paper below. Hold what the author's draft says against what the paper itself reports.
Find where the draft contradicts the paper, oversimplifies it, overstates it, or misreads it. Judge only from the paper text given here; if it is too short to judge a claim, say so rather than guess.

The cited paper: ${paper.title || paper.raw}${paper.year ? ` (${paper.year})` : ''}
What it reports (its abstract or the author's notes on it):
"""
${String(paper.abstract || '').slice(0, 6000)}
"""

The draft's sentences that cite it:
${sentences.map((s, i) => `${i + 1}. ${s}`).join('\n')}
${contrasting.length ? `
Later papers that report findings against this paper, in their own words (labelled contrasting; quoted from the later papers):
${contrasting.map((c, i) => `C${i + 1}. ${c}`).join('\n')}
If the draft leans on this paper for a claim that these later findings dispute, and the draft does not mention them, raise it with problem "ignores-contrary": in "paper_says" give what the later paper reports, naming it.
` : ''}
${RULES(language)}
- "quote" must come from the draft's sentences above.
- "problem" is one of: contradicts, oversimplifies, overstates, misreads, ignores-contrary, unclear.
- verdict is "faithful" when the draft reports the paper fairly, "issues" when it does not, "cannot-tell" when the paper text is too short.

JSON: {"verdict":"faithful|issues|cannot-tell","summary":"one sentence","issues":[{"quote":"exact words from a draft sentence","problem":"…","paper_says":"what the paper reports, one sentence, from the text above only","question":"the question"}]}`;
}

export function assumePrompt({ text, facts = {}, language = 'English' }) {
  return `You are examining this ${facts.kind || 'thesis or paper'}${facts.title ? ` titled "${facts.title}"` : ''}${facts.design ? ` (${facts.design})` : ''} with a philosopher of science and a methodologist on the committee.
1. Find up to FOUR assumptions the author makes but has not justified: about the sample, the measures, the causal story, what the data can show, or what generalises.
2. Then say what the methodologist would say about the way this study knows what it claims: up to TWO points.

${RULES(language)}

JSON: {"assumptions":[{"quote":"exact words","assumption":"the assumption, one sentence","why":"why it matters if it is wrong, one sentence","question":"the question"}],"critic":[{"point":"what the methodologist would say, one sentence","question":"the question"}]}

The paper:
"""
${text}
"""`;
}

export function followPrompt({ item, answer, language = 'English' }) {
  const asked = item.thread.filter((t) => t.role === 'q').map((t) => t.text);
  return `You are the examiner. You asked the author about this point in their paper:
Point: ${item.head}${item.detail ? `\n${item.detail}` : ''}${item.quote ? `\nWhere: "${item.quote}"` : ''}
Your last question: ${asked[asked.length - 1]}
The author's answer, in their own words:
"""
${String(answer).slice(0, 4000)}
"""
Decide whether the answer holds. If it does not, say in one sentence what is still missing and ask ONE sharper follow-up question. If it holds, say so in one sentence.
Do NOT write the answer for them, do NOT suggest wording, and do not praise. Write in ${language}. Reply with JSON only.
JSON: {"holds":true|false,"note":"one sentence","question":"the follow-up question, empty when it holds"}`;
}

// ---------- checking the AI's answers ----------

const one = (s, n = 300) => squash(s).slice(0, n);
const question = (s) => { const q = one(s, 400); return q && !/[?؟]$/.test(q) ? `${q}?` : q; };

function item(stage, i, { quote, head, detail, q, kind = '' }, text, doc) {
  const where = squash(quote);
  const found = where && plain(text).includes(plain(where).replace(/[.…]+$/, '').slice(0, 80));
  return {
    id: `${stage}#${i}`, stage, kind,
    quote: found ? where.slice(0, 260) : '',
    paraId: found && doc ? quoteAt(doc, where) : '',
    head: one(head, 300), detail: one(detail, 400),
    thread: [{ role: 'q', text: question(q), at: 0 }],
    state: 'open',
  };
}

/** Round 1: the three weakest points. null when the answer cannot be read. */
export function checkWeak(reply, text, doc = null) {
  const json = typeof reply === 'string' ? parseJsonReply(reply) : reply;
  if (!json || !Array.isArray(json.points)) return null;
  return json.points.filter((p) => squash(p?.question) && squash(p?.weakness)).slice(0, 3)
    .map((p, i) => item('weak', i, { quote: p.quote, head: p.weakness, detail: p.attack, q: p.question }, text, doc));
}

const PROBLEMS = ['contradicts', 'oversimplifies', 'overstates', 'misreads', 'ignores-contrary', 'unclear'];

/** Round 2, one paper: { verdict, summary, items }. Quotes must come from the citing sentences. */
export function checkRef(reply, sentences, ref, doc = null) {
  const json = typeof reply === 'string' ? parseJsonReply(reply) : reply;
  if (!json || typeof json !== 'object') return null;
  const text = sentences.join('\n');
  const items = (Array.isArray(json.issues) ? json.issues : []).filter((x) => squash(x?.question) && squash(x?.paper_says)).slice(0, 4)
    .map((x, i) => ({
      ...item(`refs-${ref.number}`, i, { quote: x.quote, head: squash(x.paper_says), detail: '', q: x.question, kind: PROBLEMS.includes(x.problem) ? x.problem : 'unclear' }, text, doc),
      ref: ref.number,
    }));
  const verdict = ['faithful', 'issues', 'cannot-tell'].includes(json.verdict) ? json.verdict : (items.length ? 'issues' : 'cannot-tell');
  return { verdict: items.length && verdict === 'faithful' ? 'issues' : verdict, summary: one(json.summary, 300), items };
}

/** Round 3: assumptions, then the methods critic. */
export function checkAssume(reply, text, doc = null) {
  const json = typeof reply === 'string' ? parseJsonReply(reply) : reply;
  if (!json || (!Array.isArray(json.assumptions) && !Array.isArray(json.critic))) return null;
  const a = (json.assumptions || []).filter((x) => squash(x?.question) && squash(x?.assumption)).slice(0, 4)
    .map((x, i) => item('assume', i, { quote: x.quote, head: x.assumption, detail: x.why, q: x.question, kind: 'assumption' }, text, doc));
  const c = (json.critic || []).filter((x) => squash(x?.question) && squash(x?.point)).slice(0, 2)
    .map((x, i) => item('critic', i, { quote: '', head: x.point, detail: '', q: x.question, kind: 'critic' }, text, doc));
  return [...a, ...c];
}

/** The examiner's view of an answer: { holds, note, question }. */
export function checkFollow(reply) {
  const json = typeof reply === 'string' ? parseJsonReply(reply) : reply;
  if (!json || typeof json !== 'object') return null;
  const holds = json.holds === true || json.holds === 'true';
  return { holds, note: one(json.note, 300), question: holds ? '' : question(json.question) };
}

// ---------- the record ----------

const when = (t) => (t ? new Date(t).toISOString().replace('T', ' ').slice(0, 16) : '');

/** Every point of a saved panel, in round order. */
export function panelItems(panel) {
  if (!panel) return [];
  return [
    ...(panel.weak?.items || []),
    ...(panel.refs?.papers || []).flatMap((p) => p.items || []),
    ...(panel.assume?.items || []),
  ];
}

/**
 * The questions and the author's own answers as a record, in Markdown
 * (the Word file is made from it). Only what the author typed is in the
 * answers; the panel's notes are marked as the panel's.
 */
export function recordMarkdown(panel, { title = '', ar = false } = {}) {
  const T = (en, a) => (ar ? a : en);
  const lines = [`# ${T('Examiner panel record', 'سجل لجنة المناقشة')}${title ? `: ${title}` : ''}`, ''];
  lines.push(T(
    'The app asked the questions below and said where an answer did not yet hold. It did not write or suggest any answer. Every answer is the author\'s own, with the time it was written.',
    'طرح التطبيق الأسئلة أدناه وأشار إلى الإجابات التي لم تصمد بعد. لم يكتب أي إجابة ولم يقترحها. كل إجابة من كتابة الباحث نفسه، مع وقت كتابتها.',
  ), '');
  if (panel?.at) lines.push(`${T('Started', 'بدأت')}: ${when(panel.at)}`, '');
  const block = (it, n) => {
    lines.push(`**${n}. ${it.head}**`);
    if (it.detail) lines.push(it.detail);
    if (it.quote) lines.push(`${T('Where', 'الموضع')}: "${it.quote}"`);
    for (const t of it.thread) {
      if (t.role === 'q') lines.push(`- ${T('Panel asks', 'تسأل اللجنة')}: ${t.text}`);
      else if (t.role === 'a') lines.push(`- ${T('Author answers', 'يجيب الباحث')}${t.at ? ` (${when(t.at)})` : ''}: ${t.text}`);
      else if (t.role === 'n') lines.push(`- ${T('Panel notes', 'ملاحظة اللجنة')}: ${t.text}`);
    }
    if (it.state === 'holds') lines.push(`- ${T('The panel accepted this answer.', 'قبلت اللجنة هذه الإجابة.')}`);
    lines.push('');
  };
  const weak = panel?.weak?.items || [];
  if (weak.length) { lines.push(`## ${T('1. The weakest points', '١. أضعف النقاط')}`, ''); weak.forEach((it, i) => block(it, i + 1)); }
  const papers = (panel?.refs?.papers || []).filter((p) => p.state === 'done');
  if (papers.length) {
    lines.push(`## ${T('2. Against the key papers', '٢. مقابلة المراجع الرئيسة')}`, '');
    for (const p of papers) {
      lines.push(`### [${p.number}] ${p.title || p.raw}`);
      if (p.summary) lines.push(p.summary);
      if (!p.items?.length) lines.push(p.verdict === 'faithful' ? T('The draft reports this paper fairly.', 'تنقل المسودة هذه الورقة بأمانة.') : T('Too little of the paper was available to judge.', 'لم يتوفر من الورقة ما يكفي للحكم.'));
      lines.push('');
      (p.items || []).forEach((it, i) => block(it, i + 1));
    }
  }
  const assume = panel?.assume?.items || [];
  if (assume.length) { lines.push(`## ${T('3. Assumptions and the methods critic', '٣. الافتراضات ونقد المنهج')}`, ''); assume.forEach((it, i) => block(it, i + 1)); }
  return lines.join('\n');
}
