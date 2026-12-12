// The project assistant: a chat that knows where the researcher is on the
// route and what the checks found, so it can say what to do next, explain a
// step or a result, and answer questions about the paper. Only summaries go
// into the prompt: the route, counts, the paper's facts, its abstract, the
// section a question names, and the data file's summary statistics (never
// its rows).
import { splitSections } from './manuscript.js';

const SECTION_WORDS = [
  ['abstract', /abstract|summary|ملخص/i],
  ['introduction', /introduc|background|مقدمة|خلفية/i],
  ['methods', /method|design|sampl|ethic|منهج|عينة/i],
  ['results', /result|table|finding|نتائج|جدول/i],
  ['discussion', /discuss|limitation|مناقشة|حدود/i],
  ['conclusion', /conclu|recommend|خلاصة|توصي/i],
];

const cut = (s, n) => {
  const t = String(s || '').replace(/\s+\n/g, '\n').trim();
  return t.length > n ? `${t.slice(0, n)}…` : t;
};

/** The sections a question is about, by the words in it. */
export function sectionsAsked(question) {
  return SECTION_WORDS.filter(([, re]) => re.test(String(question || ''))).map(([id]) => id);
}

/**
 * What the assistant knows, as plain lines. route is the project's route,
 * index the current step, log what was done or skipped.
 */
export function assistantContext({ project, path, start, route = [], index = 0, log = [], stages = [], paperText = '', data = '', question = '', review = null, days = 0 }) {
  const lines = [];
  lines.push(`Project: ${project?.name || 'untitled'}. Pathway: ${path?.title || 'none'}${start ? `, starting from: ${start.en}` : ''}.`);
  if (route.length) {
    const step = route[index];
    lines.push(step
      ? `Now on step ${index + 1} of ${route.length}: "${step.en}" (stage ${stages.find((s) => s.id === step.stage)?.n || ''}: ${stages.find((s) => s.id === step.stage)?.en || step.stage}). The app says: ${step.say}`
      : `All ${route.length} steps of the route are covered.`);
    if (step) lines.push(`Progress: ${Math.round((index / route.length) * 100)}% of the route done.${days >= 3 ? ` They have been on this step for ${days} days, so suggest one small, concrete first move they can do in ten minutes.` : ''}`);
    lines.push('Route:');
    route.forEach((s, i) => {
      const l = log.find((x) => x.step === s.id);
      const mark = l ? (l.kind === 'done' ? 'done' : 'skipped') : i === index ? 'NOW' : 'later';
      lines.push(`- ${i + 1}. ${s.en} [${mark}]${s.tools?.length ? `; tools: ${s.tools.map((t) => t.en).join(', ')}` : ''}`);
    });
  }
  const ms = project?.manuscript;
  const a = ms?.analysis;
  if (a) {
    const f = a.facts || {};
    lines.push(`Uploaded paper: "${f.title || ms.name}". ${a.kind === 'proposal' ? 'A proposal' : 'A manuscript or thesis'}, ${a.words} words, sections: ${(a.sections || []).map((x) => x.title || x).slice(0, 14).join(', ')}.`);
    if (a.design) lines.push(`Design: ${a.design.en}${a.design.guideline ? ` (reporting guideline ${a.design.guideline})` : ''}.`);
    if (f.sample) lines.push(`Sample: ${f.sample.count} ${f.sample.who || ''}`.trim());
    if (f.places?.length) lines.push(`Setting: ${f.places.join(', ')}.`);
    if (f.period) lines.push(`Period: ${f.period}.`);
    const refs = a.references || [];
    const checks = ms.checks || [];
    const got = refs.filter((_, i) => checks[i]?.state);
    const bad = refs.filter((_, i) => checks[i]?.state && checks[i].state !== 'verified');
    if (refs.length) lines.push(`References: ${refs.length} in the list; ${got.length} checked so far; ${got.length - bad.length} verified; ${bad.length} need a look${bad.length ? ` (numbers ${bad.slice(0, 12).map((r) => r.number).join(', ')})` : ''}.`);
    const gaps = (a.gaps || []).slice(0, 10).map((g) => g.en);
    if (gaps.length) lines.push(`Gaps the app found: ${gaps.join('; ')}.`);
    if (review?.units) {
      const units = review.units.filter((u) => u.state !== 'skipped');
      const waiting = units.flatMap((u) => u.items || []).filter((i) => !i.status || i.status === 'open').length;
      lines.push(`Section-by-section review: ${units.filter((u) => u.state === 'done').length} of ${units.length} parts read; ${waiting} suggested fixes waiting.`);
    }
  }
  if (data) lines.push(`Data file summary (aggregate only):\n${data}`);
  if (paperText) {
    const sec = splitSections(paperText);
    if (sec.abstract) lines.push(`Abstract:\n${cut(sec.abstract, 1500)}`);
    for (const id of sectionsAsked(question).filter((x) => x !== 'abstract').slice(0, 2)) {
      if (sec[id]) lines.push(`${id[0].toUpperCase()}${id.slice(1)} section (start):\n${cut(sec[id], 3500)}`);
    }
  }
  return lines.join('\n');
}

/** The whole prompt for one question, with the last few turns of the chat. */
export function assistantPrompt({ context, history = [], question, arabic = false }) {
  const past = history.slice(-6).map((m) => `${m.who === 'me' ? 'Researcher' : 'Assistant'}: ${cut(m.text, 600)}`).join('\n');
  return [
    'You are the assistant inside Easy Research Assistant, an app that takes doctors through research in five stages: research idea, research proposal, writing the research, writing the paper, publishing.',
    'You help the researcher move forward: say what to do next, explain a step or a check result, suggest improvements, and answer questions about their paper. Use only what is below; if it is not there, say so.',
    'Name the app\'s own places when they help: the "Now" card with the current step and its Done button; the stage pages with Back and Next; the panels under "Improve your paper": References and citations, Results and analysis, Methods and design, Abstract introduction and discussion, Language and full review, Originality, and Gaps and reviewer\'s view (reviewer\'s report, Claude review and the examiner panel); and the Document button for tracked changes.',
    'Do not invent references, numbers or results. Do not say you changed the paper; the researcher puts fixes in. Never promise 0% similarity, and do not help hide AI use; lower similarity comes from writing in their own words and citing.',
    `Answer in ${arabic ? 'Arabic' : 'the language of the question'}, in at most six short sentences or a short list, practical and specific.`,
    '',
    '--- WHERE THEY ARE ---',
    context,
    past ? `\n--- CHAT SO FAR ---\n${past}` : '',
    `\nResearcher: ${question}`,
  ].join('\n');
}
