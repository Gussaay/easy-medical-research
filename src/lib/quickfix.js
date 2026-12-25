// What "Fix it" puts in. Every gap the check finds in the methods and the reporting used to open a
// second window with tools in it (phone test, 25 Dec 2026: "click on fix it not actually fix it").
// Here each gap gets its own words, ready to go into the document at the right place in one tap.
// Words only the author can know stand in [brackets] and are filled in on the finding itself.
// Nothing is guessed: where more than one answer can be true, the author picks. Pure.
import { statementDrafts, suggestKeywords } from './fixes.js';
import { stigmaWords, studyPeriods } from './methodcheck.js';

export const HEADINGS = { funding: 'Funding', ethics: 'Ethical approval', consent: 'Informed consent', conflicts: 'Conflicts of interest', data: 'Data availability', contributions: 'Author contributions', acknowledgements: 'Acknowledgements', registration: 'Registration' };
const BLANK = /\[([^\]\d][^\]]*)\]/g;

/** The blanks of a draft that the author fills in: ["name of ethics committee", "number", …], each once. */
export const blanksOf = (text) => [...new Set([...String(text || '').matchAll(BLANK)].map((m) => m[1]))];

/** A draft with the blanks that have an answer filled in. */
export const fillBlanks = (text, answers = {}) => String(text || '').replace(BLANK, (all, name) => (String(answers[name] || '').trim() ? String(answers[name]).trim() : all));

const sentencesOf = (text) => String(text || '').split(/\n+/).flatMap((p) => p.split(/(?<=[.!?])\s+(?=[A-Z("“])/)).map((s) => s.trim()).filter(Boolean);
const flat = (s) => String(s || '').replace(/\s+/g, ' ').trim();
const holding = (text, words) => sentencesOf(text).find((s) => flat(s).includes(flat(words))) || '';
const esc = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** The same words changed in every paragraph that has them, as one fix. */
function everywhere(body, from, to, why) {
  const re = new RegExp(esc(from), 'gi');
  const list = [];
  for (const p of String(body || '').split('\n')) {
    if (!p.trim() || !re.test(p)) continue;
    re.lastIndex = 0;
    const text = p.replace(re, (m) => (/^[A-Z]/.test(m) ? to[0].toUpperCase() + to.slice(1) : to));
    if (text !== p) list.push({ kind: 'replace', find: p, text, whole: true });
    re.lastIndex = 0;
  }
  return list.length ? { kind: 'many', list, why, text: to } : null;
}

/** "28 (40.0%)" or "28/70", with the interval written beside it; near the word prevalence unless `any`. */
export function withInterval(body, { a, n, low, high }, any = false) {
  const ci = `95% CI ${low.toFixed(1)}% to ${high.toFixed(1)}%`;
  for (const s of sentencesOf(body)) {
    if (!any && !/prevalence/i.test(s) && !new RegExp(`\\b${a}\\s*(?:/|out of|of)\\s*${n}\\b`).test(s)) continue;
    const pct = s.match(new RegExp(`\\b${a}\\s*\\(\\s*\\d{1,3}(?:\\.\\d+)?\\s*%`));
    if (/\bCI\b/.test(s)) continue; // it has its interval already
    if (pct) return { find: s, text: s.replace(pct[0], `${pct[0]}; ${ci}`) };
    const ratio = s.match(new RegExp(`\\b${a}\\s*(?:/|out of|of)\\s*${n}\\b`));
    if (ratio) return { find: s, text: s.replace(ratio[0], `${ratio[0]} (${ci})`) };
  }
  return null;
}

/**
 * The words for one gap: { fix } when they can go in as they are, { options, make } when the author
 * picks which is true, { fix, … } with [blanks] in its text when facts are missing, { quote } when the
 * author's own sentence has to be put right by hand, { tool } when a small calculator or search is
 * needed (shown on the finding), or null.
 * body: the text without its reference list.
 */
export function quickFix(gap, { analysis = {}, sections = {}, body = '', thesis = false } = {}) {
  const id = String(gap?.id || '').replace(/^ready-/, '');
  const statement = (text) => (id === 'limitations' ? { kind: 'append', section: 'discussion', text, why: 'Limitations' }
    : id === 'design' ? { kind: 'methods', text, why: 'Study design' }
      : { kind: 'statement', heading: HEADINGS[id], text, why: HEADINGS[id] || id });
  const drafts = HEADINGS[id] || ['limitations', 'design'].includes(id) ? statementDrafts(id, { thesis }) : [];
  if (drafts.length) {
    // One answer is only offered as it stands when it claims nothing about the study that the app cannot know.
    if (drafts.length === 1 && blanksOf(drafts[0][1]).length) return { fix: statement(drafts[0][1]) };
    return { options: drafts.map(([label, text]) => ({ label, fix: statement(text) })) };
  }
  if (id === 'keywords') {
    const words = suggestKeywords({ title: analysis.facts?.title, abstract: sections.abstract, text: body, design: analysis.design, places: analysis.facts?.places || [] }).slice(0, 6);
    return words.length >= 3 ? { fix: { kind: 'keywords', text: `Keywords: ${words.join('; ')}`, why: 'Keywords' } } : { tool: true };
  }
  if (id === 'method-direction') return { fix: { kind: 'append', section: 'discussion', text: 'Because this was a cross-sectional study, it shows which characteristics occur together, not which came first, so the direction of these associations is not known.', why: 'Direction of association' } };
  if (id === 'method-single-site') return { fix: { kind: 'append', section: 'discussion', text: 'This study was done at one site, so its findings may not apply to other settings.', why: 'One site' } };
  if (id === 'method-p') return { fix: { kind: 'append', section: 'methods', text: 'A p value below [the level you used, such as 0.05] was considered statistically significant.', why: 'Significance level' } };
  if (id === 'method-fisher') return { ask: ['Is this what was done?', 'هل هذا ما جرى؟'], options: [{ label: 'Yes, Fisher\'s exact test was used for small counts', fix: { kind: 'append', section: 'methods', text: 'Fisher\'s exact test was used where an expected count was below 5.', why: 'Test for small counts' } }] };
  if (id === 'method-flow') return { fix: { kind: 'append', section: 'results', text: 'Of [how many] people approached, [how many] took part; [how many] were left out because [reasons], and [how many] had missing data.', why: 'Participant flow' } };
  if (id === 'method-definitions') return { fix: { kind: 'append', section: 'methods', text: 'The main outcome, [outcome], was measured with [tool or method] and defined as [the cut-off used], following [the standard or author it comes from].', why: 'Definition of the outcome' } };
  if (id === 'analysis-plan') return { fix: { kind: 'append', section: 'methods', text: 'Data will be analysed with [software and version]. [The test for each objective]. A p value below [the level] will be considered significant.', why: 'Analysis plan' } };
  if (id === 'objectives') return { fix: { kind: 'append', section: 'introduction', text: 'The objective of this study is to [determine, compare or describe what] among [who] in [where].', why: 'Objective' } };
  if (id === 'method-p-meaning') {
    const said = /(probability|chance|likelihood) (?:that|of) (?:the )?(?:result|finding|hypothesis|null hypothesis|association|difference)s? (?:is|are|being) (?:true|correct|real|right)/i;
    const s = sentencesOf(body).find((x) => said.test(x));
    return s ? { fix: { kind: 'replace', find: s, text: s.replace(said, (all, w) => `${w} of a result at least this extreme if there were no real difference`), why: 'What the p value means' } } : null;
  }
  if (id === 'method-prevalence-ci') {
    const m = String(gap.en).match(/of (\d+)\/(\d+) is given[\s\S]*?95% CI ([\d.]+) to ([\d.]+)%/);
    const r = m && withInterval(body, { a: Number(m[1]), n: Number(m[2]), low: Number(m[3]), high: Number(m[4]) });
    return r ? { fix: { kind: 'replace', ...r, why: 'Confidence interval' } } : { tool: true, as: 'ci' };
  }
  if (id === 'method-language') {
    const list = stigmaWords(body).flatMap((w) => everywhere(body, w.found, w.en, 'Kinder wording')?.list || []);
    return list.length ? { fix: list.length === 1 ? { ...list[0], why: 'Kinder wording' } : { kind: 'many', list, why: 'Kinder wording' } } : null;
  }
  if (id === 'method-period-differs') {
    const all = [...new Map(studyPeriods(body).map((r) => [r.key, r.text])).values()];
    if (all.length < 2) return null;
    return { ask: ['Which one is right?', 'أيها الصحيح؟'], options: all.map((keep) => {
      const list = all.filter((x) => x !== keep).flatMap((x) => everywhere(body, x, keep, 'One study period')?.list || []);
      return list.length ? { label: keep, fix: { kind: 'many', list, why: 'One study period' } } : null;
    }).filter(Boolean) };
  }
  // The author's own sentence, to be put right by hand: the words the message quotes are looked up in the text.
  if (/^(method-(date|percent|causal|sample|census|dates)|results-)/.test(id)) {
    for (const m of String(gap.en).matchAll(/"([^"]{4,})"|for example (\d[^,.]*(?:\.\d+)?[^,]*),/g)) {
      const q = holding(body, String(m[1] || m[2]).replace(/^…|…$/g, ''));
      if (q) return { quote: q };
    }
    const n = String(gap.en).match(/participants: ([\d, ]+)/)?.[1].split(',').map((x) => x.trim());
    if (n?.length) { const q = sentencesOf(body).filter((s) => new RegExp(`\\b${n[n.length - 1]}\\b`).test(s) && /participant|patient|infant|child|mother|people|women|men|student|worker|subject|sample/i.test(s))[0]; if (q) return { quote: q }; }
    return null;
  }
  if (['guideline', 'ci', 'sample', 'abstract-long', 'few-refs', 'old-refs'].includes(id)) return { tool: true };
  return null;
}
