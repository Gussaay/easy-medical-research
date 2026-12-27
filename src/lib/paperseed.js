// A first draft of the paper, put together from what the project already holds: the proposal gives the
// background, the methods and the references in its own words, and the analysis gives the results. No AI
// writes any of it, and nothing is claimed that is not in one of the two: what only the author knows is
// left as a blank in [brackets]. Pure, tested.
import { edgeOfChance } from './suggestguard.js';
import { sectionsFrom, claimSources, isReview } from './proposalchain.js';
import { isCited, numberCitations, withoutMarks } from './proposalcites.js';
import { formatReference } from './citations.js';
import { crossTab, labelOf, levelsOf, innerNote, nice, placesOf, runAll } from './analysisplus.js';
import { describe } from './stats.js';
import { asDone, presentAsDone, gapOnce, standAlone } from './asdone.js';

const str = (v) => String(v ?? '').trim();
const list = (x) => (Array.isArray(x) ? x.filter(Boolean) : []);
const paras = (...x) => x.map((v) => (typeof v === 'string' ? v.trim() : '')).filter(Boolean).join('\n\n');
const stop = (s) => { const t = str(s); return !t || /[.!?\]]$/.test(t) ? t : `${t}.`; };
const cap = (s) => str(s).replace(/^\p{Ll}/u, (c) => c.toUpperCase());
const low = (s) => str(s).replace(/_/g, ' ').replace(/^\p{Lu}(?=\p{Ll})/u, (c) => c.toLowerCase());
const and = (x) => (x.length > 1 ? `${x.slice(0, -1).join(', ')} and ${x[x.length - 1]}` : x[0] || '');
const row = (cells) => `| ${cells.map((c) => str(c).replace(/\s+/g, ' ').replace(/\|/g, '/')).join(' | ')} |`;
const table = (head, rows) => [row(head), `| ${head.map(() => '---').join(' | ')} |`, ...rows.map(row)].join('\n');

const DONE_NOTE = '[This was written from your plan. Change anything that was done in another way.]';

/** The two shapes a document can have, and the chapters each starts with. */
export const LAYOUTS = {
  article: { name: 'Journal article', chapters: ['Introduction', 'Methods', 'Results', 'Discussion', 'Conclusion'] },
  thesis: { name: 'Thesis chapters', chapters: ['Chapter 1: Introduction', 'Chapter 2: Literature Review', 'Chapter 3: Materials and Methods', 'Chapter 4: Results', 'Chapter 5: Discussion', 'Chapter 6: Conclusion and Recommendations'] },
};
export const chaptersFor = (layout) => (LAYOUTS[layout] || LAYOUTS.thesis).chapters.map((title, i) => ({ id: `${layout === 'article' ? 'part' : 'chapter'}-${i + 1}`, title, body: '' }));

/** The other layout, with every text kept: parts of the same name take their text along, the rest follow. */
export function changeLayout(layout, chapters = []) {
  const kind = (t) => { const s = str(t).toLowerCase(); return ['introduction', 'literature', 'method', 'result', 'discussion', 'conclusion'].find((k) => s.includes(k)) || s; };
  const left = [...chapters];
  const next = chaptersFor(layout).map((c) => {
    const at = left.findIndex((x) => kind(x.title) === kind(c.title));
    if (at < 0) return c;
    const [had] = left.splice(at, 1);
    return { ...had, title: c.title };
  });
  // A literature review of a thesis has its place in the introduction of an article.
  return [...next, ...left.filter((x) => str(x.body))];
}

const NUMBERED = /^(\s*(?:chapter|الفصل|فصل)\s*)(\d+)/i;
const PLAIN = /^(\s*)(\d+)(?=[.)]\s)/;
/** The chapters with their numbers in order, after one was added or taken out. Names with no number stay as they are. */
export function renumberChapters(chapters = []) {
  const re = chapters.some((c) => NUMBERED.test(c.title || '')) ? NUMBERED : chapters.length && chapters.every((c) => PLAIN.test(c.title || '')) ? PLAIN : null;
  if (!re) return chapters;
  let n = 0;
  return chapters.map((c) => {
    if (!re.test(c.title || '')) return c;
    n += 1;
    const title = c.title.replace(re, (m, before) => `${before}${n}`);
    return title === c.title ? c : { ...c, title };
  });
}

const UNREAL = /\b(simulat\w+|synthetic|dummy|mock|fake|fictitious|made[- ]up|not real|test data)\b/i;
/** Does the name of the file say that the data are not real? */
export const notReal = (dataset) => UNREAL.test(str(dataset?.name).replace(/_/g, ' '));
const CAUTION = 'These data are simulated. They describe no real person or place, and the results must not be used as findings.';

/** Table 1: every variable but the numbers of places and people and the parts of the outcome. */
function characteristics(dataset, all, roles) {
  const parts = new Set(all.skipped.filter((s) => /outcome|same values|tells the records apart|belong together/.test(s.why)).map((s) => s.field.name));
  const n = dataset.records.length; const rows = [];
  for (const f of dataset.fields) {
    if (parts.has(f.name) || f.name === roles.outcome || ['text', 'date', 'multi'].includes(f.type)) continue;
    const label = cap(low(f.label || f.name));
    const values = dataset.records.map((r) => r.values[f.name]).filter((v) => v !== null && v !== undefined && v !== '');
    const missing = n - values.length;
    if (['number', 'scale'].includes(f.type)) {
      const d = describe(values.map(Number).filter(Number.isFinite));
      if (!d || d.n < 3) continue;
      rows.push([`${label}, ${d.normality.normal ? 'mean (SD)' : 'median (IQR)'}`, d.normality.normal ? `${nice(d.mean, 1)} (${nice(d.sd, 1)})` : `${nice(d.median, 1)} (${nice(d.q1, 1)} to ${nice(d.q3, 1)})`, missing || '0']);
    } else {
      const { levels } = levelsOf(dataset, f.name);
      if (levels.length > 12) continue;
      levels.forEach((l, i) => { const k = values.filter((v) => String(v) === l).length; rows.push([`${label}: ${l}, n (%)`, `${k} (${nice((k / values.length) * 100, 1)}%)`, i ? '' : missing || '0']); });
    }
  }
  return rows.length ? `Table 1. Characteristics of the ${n} records\n\n${table(['Characteristic', 'Value', 'Missing'], rows)}` : '';
}

/** The results in words and tables, from the analysis alone: { results, main, methods }. */
export function resultsDraft(dataset, roles) {
  if (!dataset?.records?.length || !roles?.outcome) return null;
  let all;
  try { all = runAll(dataset, roles.outcome, roles); } catch { return null; }
  const o = dataset.fields.find((f) => f.name === roles.outcome);
  if (!o) return null;
  const n = dataset.records.length;
  const name = low(o.label || o.name);
  const isNum = ['number', 'scale'].includes(o.type);
  const count = roles.cluster ? new Set(dataset.records.map((r) => String(r.values[roles.cluster] ?? '')).filter(Boolean)).size : 0;
  const from = count ? ` from ${placesOf(dataset, roles.cluster, count)}` : '';
  let overall;
  const have = dataset.records.map((r) => r.values[o.name]).filter((v) => v !== null && v !== undefined && v !== '');
  if (isNum) { const d = describe(have.map(Number).filter(Number.isFinite)); overall = `The mean ${name} was ${nice(d.mean)} (SD ${nice(d.sd)}; n = ${d.n}).`; } else {
    const { levels } = levelsOf(dataset, o.name);
    overall = levels.length === 2
      ? (() => { const k = have.filter((v) => String(v) === levels[1]).length; return `${cap(name)} was "${levels[1]}" in ${k} of ${have.length} records (${nice((k / have.length) * 100, 1)}%).`; })()
      : `${cap(name)}: ${levels.map((l) => { const k = have.filter((v) => String(v) === l).length; return `${l} ${k} (${nice((k / have.length) * 100, 1)}%)`; }).join(', ')}.`;
  }
  const main = all.rows.find((r) => r.primary);
  const others = all.rows.filter((r) => !r.primary && Number.isFinite(r.p));
  const held = others.filter((r) => r.holmP < 0.05);
  const unknown = all.rows.filter((r) => !Number.isFinite(r.p)).map((r) => low(r.field.label || r.field.name));
  const p3 = (p) => (p < 0.001 ? '< 0.001' : p.toFixed(3));
  let two = '';
  if (main && !isNum && main.spec.test === 'categorical') {
    const ct = crossTab(dataset, main.field.name, o.name);
    if (ct.cols.length === 2) two = `Table 2. ${cap(name)} by ${low(main.field.label || main.field.name)}\n\n${table([cap(low(main.field.label || main.field.name)), 'Records', `${cap(name)}: ${ct.cols[1]}, n (%)`], ct.rows.map((l, i) => [l, ct.rowTotals[i], `${ct.table[i][1]} (${nice((ct.table[i][1] / ct.rowTotals[i]) * 100, 1)}%)`]))}`;
  }
  const explored = others.length ? paras(
    held.length
      ? `Of the ${others.length} other variables, which were only explored, ${held.length} ${held.length === 1 ? 'was' : 'were'} associated with ${name} after Holm correction. ${held.map((r) => r.direction).join(' ')}`
      : `None of the ${others.length} other variables, which were only explored, was associated with ${name} after Holm correction.`,
    `Table ${two ? 3 : 2}. Exploratory tests against ${name}\n\n${table(['Variable', 'p', 'p after Holm correction'], others.map((r) => [cap(low(r.field.label || r.field.name)), p3(r.p), p3(r.holmP)]))}`,
    unknown.length > 0 && `No p value could be given for ${and(unknown)}.`) : '';
  const out = [...(all.model?.tied || []), ...(all.model?.left || [])].map(low);
  const model = all.model?.direction ? `${all.model.direction}${out.length ? ` The model could not hold ${and(out)}${all.model.left.length ? '' : ', which the other variables already determine in these data'}.` : ''}` : '';
  const say = main ? paras(main.direction, model) : '';
  const results = paras(
    notReal(dataset) && CAUTION,
    '## The sample', `The analysis included ${n} records${from}.`, characteristics(dataset, all, roles),
    '## Main outcome', overall, say, two,
    explored && '## Other variables', explored,
  );
  const how = [
    main ? `The main test compared ${name} by ${low(main.field.label || main.field.name)}. It was one planned test, so its p value was not corrected.` : '',
    others.length ? `The ${others.length} other tests were exploratory, and their p values were corrected together by the Holm method.` : '',
    roles.cluster && all.rows.some((r) => r.clusters) ? `Records from the same place are alike, so every p value comes from generalised estimating equations (GEE) with an exchangeable correlation inside the ${placesOf(dataset, roles.cluster, count)}, robust standard errors with the Mancl and DeRouen correction, and t tests. ${innerNote(dataset, roles.cluster)}`.trim() : '',
    'Records with a missing value were left out of the tests that needed it.',
    'The analysis was done in Easy Medical Research.',
  ].filter(Boolean).join(' ');
  const adjusted = all.model?.direction ? list(roles.adjust).map((n) => low(labelOf(dataset, n))).filter((n) => !out.includes(n)) : [];
  return { results, adjusted, overall, main: main ? main.direction : overall, model, methods: how, unreal: notReal(dataset), significant: main ? main.p < 0.05 : null };
}

/**
 * The first draft: { title, abstract, chapters, references, from: ['proposal', 'results'] }.
 * `papers` are those of the project, for the citations of the proposal.
 */
export function seedPaper({ proposal = null, dataset = null, roles = null, papers = [], layout = 'article' } = {}) {
  const f = proposal?.chain?.f || {};
  const review = proposal ? isReview(proposal) : false;
  const sec = proposal ? (proposal.chain && !proposal.fromFile ? sectionsFrom({ ...proposal, templateId: 'thesis' }) : { ...(proposal.sections || {}) }) : {};
  const r = resultsDraft(dataset, roles);
  // The headings of the proposal are one step deeper than those of a chapter.
  const raise = (s) => str(s).replace(/^###\s/gm, '## ');
  let methods = raise(sec.methods);
  // What limits the study is discussed, not planned.
  let limits = '';
  methods = methods.replace(/(?:^|\n\n)## Limitations\n\n([\s\S]*?)(?=\n\n## |$)/, (m, body) => { limits = str(body); return ''; }).trim();
  if (str(proposal?.sampleSizeText) && !methods.includes(str(proposal.sampleSizeText))) methods = paras(methods, '## Sample size', proposal.sampleSizeText);
  if (r) {
    // The data are in, so the plan is told as done, and the analysis that was run stands in place of the planned one.
    methods = methods.replace(/(?:^|\n\n)## Analysis\n\n[\s\S]*?(?=\n\n## |$)/, '').trim();
    methods = paras(methods && DONE_NOTE, asDone(methods), '## Analysis', r.methods);
    methods = methods.replace(/^## Who can take part$/m, '## Who took part').replace(/^## How they are chosen$/m, '## How they were chosen').replace(/^## How the data are collected$/m, '## How the data were collected');
    methods = methods.replace(/(^## (?:Who took part|How they were chosen|How the data were collected)\n\n)([\s\S]*?)(?=\n\n## |$(?![\s\S]))/gm, (m, h, body) => h + presentAsDone(body));
    // The limitation names what the analysis really allowed for, not what was planned.
    const kept = r.adjusted;
    limits = asDone(limits).replace(/The analysis adjusted for [^.]*, but not for what was not measured\./, kept.length ? `The analysis adjusted for ${and(kept)}, but not for what was not measured.` : 'The main test was not adjusted for other causes.');
  }
  // Approval and consent are never told as done for the author.
  if (str(sec.ethics)) methods = paras(methods, '## Ethics', r ? `[Say what was done: the committee that approved the study, the number and the date, and how consent was taken. Your plan said: ${str(sec.ethics).replace(/\[/g, '(').replace(/\]/g, ')').replace(/\n+/g, ' ')}]` : sec.ethics);
  if (r?.unreal) methods = paras(CAUTION, methods);
  const aim = str(f.general) ? `The aim was ${low(stop(f.general)).replace(/^to /, 'to ')}` : '';
  const said = gapOnce([str(sec.background || sec.rationale || sec.need), str(sec.litreview), str(sec.gap)]);
  // "These papers" is what the proposal said beside its list; a paper has the studies cited before it.
  const before = [said[0], said[1]].some(isCited) ? 'cited above' : 'we found';
  const intro = paras(said[0], layout === 'article' && said[1], standAlone(said[2], before), aim || (str(f.question) && `The question was: ${str(f.question)}`));
  // A thesis gives why the study is needed, what it asks and its objectives their own headings inside the introduction.
  const thesisIntro = paras(said[0], str(said[2]) && '## Justification', standAlone(said[2], before), str(f.question) && '## Research question', f.question,
    (str(f.general) || list(f.aims).length) && '## Objectives', str(f.general) && `General objective: ${stop(f.general)}`,
    list(f.aims).length > 0 && `Specific objectives:\n\n${list(f.aims).map((x, i) => `${i + 1}. ${stop(x)}`).join('\n')}`);
  const discussion = r || limits ? paras(
    r && '## Main finding', r && paras(edgeOfChance(r.main), edgeOfChance(r.model)), r && '[Say what this means for practice, in your own words]',
    '## Comparison with other studies', '[Compare the main finding with the studies you cite in the introduction]',
    '## Limitations', limits || '[Say what limits the study]') : '';
  const conclusion = r ? '[Answer the question of the study in one or two sentences, no stronger than the main result allows]' : '';
  const texts = [layout === 'thesis' && proposal ? thesisIntro : intro, layout === 'thesis' ? said[1] : '', methods, r?.results || '', discussion, conclusion];
  const cites = proposal ? numberCitations(texts, { ...claimSources(proposal, papers), format: (x) => (x.ref ? x.ref : formatReference(x, 'vancouver')) }) : { texts, refs: [] };
  const [i, l, m, res, d, c] = cites.texts;
  const bodies = layout === 'article' ? [i, m, res, d, c] : [i, l, m, res, d, c];
  const first = (s) => str(s).split(/(?<=[.!?])\s+(?=\p{Lu})/u)[0];
  const abstract = r || intro ? paras(
    `Background: ${stop(standAlone(first(withoutMarks(str(said[0] || said[2]))))) || '[Why the study was needed, in one sentence]'} ${aim}`.trim(),
    `Methods: ${r ? `${r.unreal ? `${CAUTION} ` : ''}${stop(/^.*\n\n## (?:Main outcome)/s.test(r.results) ? (r.results.match(/The analysis included [^.]*\./) || [''])[0] : '')}` : ''} ${first((methods.match(/## Study design\n\n([^\n]+)/) || [])[1] || '')}`.replace(/\s+/g, ' ').trim(),
    `Results: ${r ? `${r.overall} ${r.main === r.overall ? '' : r.main}`.trim() : '[The main result]'}`,
    'Conclusion: [One sentence that the results support]') : '';
  const chapters = chaptersFor(layout).map((x, k) => ({ ...x, body: str(bodies[k]) }));
  return {
    // Citations of the abstract belong in the text, not in it.
    title: str(proposal?.title), abstract: abstract.split('\n').map(withoutMarks).join('\n').trim(), chapters, references: cites.refs.join('\n'),
    from: [...(proposal && (intro || methods) ? ['proposal'] : []), ...(r ? ['results'] : [])], review,
  };
}

/** The draft put into a document that is still open: only parts with no text take it. Returns { ..., filled: [names] }. */
export function fillEmpty(now, seed) {
  const filled = [];
  const take = (had, text, name) => { if (str(had) || !str(text)) return had || ''; filled.push(name); return text; };
  return {
    abstract: take(now.abstract, seed.abstract, 'Abstract'),
    chapters: now.chapters.map((c, i) => { const same = seed.chapters.find((x) => x.title === c.title) || (now.chapters.length === seed.chapters.length ? seed.chapters[i] : null); return same ? { ...c, body: take(c.body, same.body, c.title) } : c; }),
    references: take(now.references, seed.references, 'References'),
    title: str(now.title) || seed.title, filled,
  };
}
