// Outline-first review builder (waiting list, Dec 2026). The researcher picks
// a review type, the template gives the sections, the researcher picks the
// papers for each section, and the AI drafts one section at a time from those
// papers only. Each draft is checked against its papers, its citations are
// shown as chips linked to the paper and the sentence they rest on, and the
// researcher approves each section before the review is put together.

import { getStore } from './store.js';
import { sentencesWithOffsets } from './evidence.js';
import { closestSentence } from './sentenceSplit.js';

export const REVIEW_TYPES = [
  {
    id: 'thematic', en: 'Thematic', ar: 'موضوعية',
    how: 'Group the studies by theme; each section answers one theme across the papers, never one paragraph per paper.',
    sections: [
      ['Introduction and scope', 'Frame the topic, why it matters, and what this review covers.'],
      ['Theme 1', 'The first theme the papers share: what they found together and where they differ.'],
      ['Theme 2', 'The second theme the papers share.'],
      ['Theme 3', 'The third theme the papers share.'],
      ['Gaps and conclusion', 'What the papers leave unanswered, and the gap a study could fill.'],
    ],
  },
  {
    id: 'chronological', en: 'Chronological', ar: 'زمنية',
    how: 'Trace how the evidence developed over time, period by period, naming what changed and why.',
    sections: [
      ['Introduction and scope', 'Frame the topic and the period the review covers.'],
      ['Early studies', 'The earliest papers in the set: what they established.'],
      ['Later developments', 'How later papers built on, changed or challenged the early findings.'],
      ['Recent evidence', 'The most recent papers in the set and where the evidence stands now.'],
      ['Gaps and conclusion', 'What is still unanswered, and the gap a study could fill.'],
    ],
  },
  {
    id: 'methodological', en: 'Methodological', ar: 'منهجية',
    how: 'Compare how the studies were done: designs, settings, samples, measures and their strengths and weaknesses.',
    sections: [
      ['Introduction and scope', 'Frame the topic and why the methods matter for what we know.'],
      ['Study designs and settings', 'Which designs and settings the papers used.'],
      ['Samples and measures', 'Who was studied, how many, and how outcomes were measured.'],
      ['Strengths and limitations of the evidence', 'What the methods allow us to conclude, and what they do not.'],
      ['Implications for a new study', 'What a better-designed study would do differently.'],
    ],
  },
  {
    id: 'theoretical', en: 'Theoretical', ar: 'نظرية',
    how: 'Set out the theories, models or frameworks the papers use, how they compare, and how the evidence fits them.',
    sections: [
      ['Introduction and scope', 'Frame the topic and the theories the review covers.'],
      ['Theories and frameworks used', 'The theories or models the papers draw on, as each paper states it.'],
      ['How the evidence fits', 'Where the findings support or strain each framework.'],
      ['Conceptual framework for this study', 'The framework the researcher could adopt, from these papers.'],
      ['Gaps and conclusion', 'What remains unexplained, and the gap a study could fill.'],
    ],
  },
  // Arabic-first templates (waiting list, 17 Dec): the chapters Arab
  // universities ask for, written in Arabic from the chosen papers only.
  {
    id: 'previous-studies-ar', en: 'Previous studies chapter (Arabic)', ar: 'فصل الدراسات السابقة', language: 'Arabic',
    how: 'Present the previous studies by theme, each study with its aim, design, sample, setting and main finding as the paper states them, then comment on them as a whole.',
    sections: [
      ['تمهيد', 'Introduce the chapter: the topic, the themes the studies are grouped under, and how they relate to the current study.'],
      ['دراسات تناولت المحور الأول', 'Studies on the first theme: for each, the authors, year, aim, design, sample, setting and main finding as the paper states them.'],
      ['دراسات تناولت المحور الثاني', 'Studies on the second theme, presented the same way.'],
      ['التعقيب على الدراسات السابقة', 'Where the studies agree and differ in aims, designs, samples and findings, and what the current study takes from them.'],
      ['الفجوة البحثية وموقع الدراسة الحالية', 'What the studies leave unanswered, and how the current study fills that gap.'],
    ],
  },
  {
    id: 'proposal-ar', en: 'Research proposal (Arabic)', ar: 'مقترح بحثي', language: 'Arabic',
    how: 'Build the parts of a research proposal that rest on the literature: background, problem, significance and the framework, each grounded in the chosen papers.',
    sections: [
      ['مقدمة وخلفية البحث', 'The topic, its burden and context, from what the papers report.'],
      ['مشكلة البحث', 'The problem the study addresses, shown from what the papers found and where they stop.'],
      ['أهمية البحث', 'Why answering it matters, for practice and for research, from the papers.'],
      ['الإطار النظري', 'The concepts and models the papers use that frame the study.'],
      ['الدراسات السابقة باختصار', 'A short synthesis of the closest studies and the gap they leave.'],
    ],
  },
  {
    id: 'thesis-chapter-ar', en: 'Thesis theoretical chapter (Arabic)', ar: 'فصل الإطار النظري للرسالة', language: 'Arabic',
    how: 'Set out the concepts and themes of the thesis topic as the papers define and study them, theme by theme.',
    sections: [
      ['تمهيد', 'Introduce the chapter and its themes.'],
      ['المفاهيم الأساسية', 'The key concepts and how the papers define or measure them.'],
      ['المحور الأول', 'The first theme, synthesised across the papers.'],
      ['المحور الثاني', 'The second theme, synthesised across the papers.'],
      ['خلاصة الفصل', 'What the chapter established and how it leads to the study.'],
    ],
  },
  // Standalone parts (waiting list, 17 Dec): each part drafted on its own from
  // the chosen papers, for a paper or proposal the researcher is writing.
  {
    id: 'standalone', en: 'Standalone parts', ar: 'أجزاء مستقلة',
    how: 'Each section is a separate part of a paper or proposal, drafted only from the chosen papers. Do not invent the researcher\'s own results.',
    sections: [
      ['Title options', 'Three short, specific title options for a study on this topic, each naming population, exposure or intervention and design where they are known. Return the three titles only.'],
      ['Background for an abstract', 'Two or three sentences for the background of an abstract: what is known and the gap, from the papers.'],
      ['Introduction', 'An introduction: the problem and its burden, what is known, what is not, and the aim of a study on this topic.'],
      ['Conclusion of the evidence', 'A short conclusion of what these papers together show, and what they do not.'],
    ],
  },
];

export const reviewType = (id) => REVIEW_TYPES.find((t) => t.id === id) || REVIEW_TYPES[0];

/** A fresh outline from a template: every section starts with all the chosen papers. */
export function startOutline(typeId, paperIds = []) {
  return reviewType(typeId).sections.map(([heading, purpose], i) => ({
    id: `s${i + 1}`, heading, purpose, paperIds: [...paperIds], draft: '', changes: '', approved: false,
  }));
}

/** The standing instructions of a project (journal, style, language, terms), or ''. */
export function projectInstructions(projectId = getStore('activeProject', null)) {
  if (!projectId) return '';
  const p = (getStore('projects', []) || []).find((x) => x.id === projectId);
  return String(p?.instructions || '').trim();
}

/** The line added to writing prompts when the project has standing instructions. */
export function instructionsNote(projectId) {
  const text = projectInstructions(projectId);
  if (!text) return '';
  return `\n\nThe researcher's standing instructions for this project (target journal, style, language, terms). Follow them, but they never override the rules above: never invent a reference, number or finding.\n${text.slice(0, 2000)}`;
}

const firstFamily = (p) => {
  const a = (p.authors || [])[0];
  return String(typeof a === 'string' ? a.split(/[ ,]/)[0] : a?.family || '').trim();
};
const fold = (s = '') => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

/**
 * In-text citations in a draft, as chips. Each is matched to a paper by its
 * first author's family name and year. A matched chip carries the paper and
 * the abstract sentence that best matches the sentence citing it; a chip with
 * no matching paper is flagged, because the draft may cite something that is
 * not among the chosen papers.
 */
export function citationChips(text = '', papers = []) {
  const chips = [];
  const seen = new Set();
  const sentences = sentencesWithOffsets(text);
  const add = (name, year, at) => {
    const key = `${fold(name)}|${year}`;
    if (seen.has(key)) return;
    seen.add(key);
    const paper = papers.find((p) => fold(firstFamily(p)) === fold(name) && String(p.year) === String(year)) || null;
    const host = sentences.find((s) => at >= s.start && at <= s.end)?.text || '';
    chips.push({ label: `${name}${/et al/.test(text.slice(at, at + 60)) ? ' et al.' : ''}, ${year}`, name, year, paper, quote: paper ? bestSentence(host, paper.abstract || '') : '' });
  };
  // (Smith, 2020) (Smith et al., 2020; Doe and Roe, 2019) (Smith 2020)
  for (const m of text.matchAll(/\(([^()]*?\b(?:19|20)\d{2}[a-z]?[^()]*)\)/g)) {
    for (const part of m[1].split(';')) {
      const c = part.match(/([A-ZÀ-ɏ][\p{L}'’-]+(?:\s(?:van|de|der|el|al)\s?[\p{L}'’-]+)?)(?:\s+et al\.?|\s+(?:and|&)\s+[\p{L}'’-]+)?,?\s+((?:19|20)\d{2})/u);
      if (c) add(c[1], c[2], m.index);
    }
  }
  // Smith et al. (2020)
  for (const m of text.matchAll(/([A-ZÀ-ɏ][\p{L}'’-]+)(?:\s+et al\.?|\s+(?:and|&)\s+[\p{L}'’-]+)?\s+\(((?:19|20)\d{2})[a-z]?\)/gu)) add(m[1], m[2], m.index);
  return chips;
}

/** The abstract sentence sharing the most words with the citing sentence, or ''. */
export const bestSentence = (citing, abstract) => closestSentence(citing, abstract, 600);

/** The approved sections as one Markdown review, with the papers cited listed at the end. */
export function assembleReview({ title, sections = [], papers = [] }) {
  const done = sections.filter((s) => s.approved && s.draft.trim());
  const cited = new Map();
  for (const s of done) {
    for (const c of citationChips(s.draft, papers)) if (c.paper) cited.set(c.paper.id, c.paper);
  }
  const refs = [...cited.values()].map((p) => `- ${firstFamily(p)}${(p.authors || []).length > 1 ? ' et al.' : ''} (${p.year || 'n.d.'}). ${p.title}. ${p.journal || ''}${p.doi ? `. https://doi.org/${p.doi}` : ''}`);
  return [
    `# ${title || 'Literature review'}`,
    ...done.map((s) => `## ${s.heading}\n\n${s.draft.trim()}`),
    refs.length ? `## Papers cited\n\n${refs.join('\n')}` : '',
  ].filter(Boolean).join('\n\n');
}

/** Splits the citation check's answer into the checked draft and the list of changes. */
export function splitVerified(text = '') {
  const t = String(text);
  const d = t.search(/\*\*Verified draft\*\*/i);
  const c = t.search(/\*\*Changes made\*\*/i);
  if (d === -1) return { draft: t.trim(), changes: '' };
  const draft = t.slice(d, c > d ? c : undefined).replace(/\*\*Verified draft\*\*\s*(?:—|:|-)?\s*/i, '').trim();
  const changes = c > -1 ? t.slice(c).replace(/\*\*Changes made\*\*\s*(?:—|:|-)?\s*/i, '').trim() : '';
  return { draft, changes };
}
