// A proposal that was written elsewhere, read from its file into the project's own proposal record, so
// the data are cleaned, analysed and written up by what the study planned: its title, its parts word
// for word, and the variables it names with their roles. Nothing is guessed: what the file does not
// say stays empty. Pure, tested.
import { guessDocTitle, readManuscript, splitSections } from './manuscript.js';
import { newProposal } from './proposalchain.js';
import { updateProject } from './projects.js';
import { getStore, setStore, uid } from './store.js';

const str = (v) => String(v ?? '').trim();
const LABELS = [
  ['outcome', /^(?:(?:the )?(?:main |primary |study )?(?:outcomes?|dependent)(?: (?:variables?|measures?))?|(?:main|primary) end ?points?)$/i],
  ['outcome2', /^(?:other |secondary )(?:outcomes?|end ?points?)(?: (?:variables?|measures?))?$/i],
  ['exposure', /^(?:(?:the )?(?:main |primary |study )?(?:exposures?|interventions?|predictors?)(?: variables?)?|main independent variable|independent variable)$/i],
  ['other', /^(?:independent|explanatory|background|socio-?demographic|other) (?:variables|factors|characteristics)$/i],
  ['confounder', /^(?:(?:possible |potential )?confound(?:ers?|ing (?:variables?|factors?))|covariates?|control variables?)$/i],
  ['population', /^(?:study )?(?:population|participants?)$/i],
  ['comparator', /^(?:comparison|comparator|control)(?: group)?$/i],
];
const bare = (line) => str(line).replace(/^(?:[•●▪◦*–-]|\(?[a-z\d]{1,2}[.)]|\d+(?:\.\d+)+)\s*/i, '').replace(/\s*\([^)]*\)\s*$/, (m) => (/\d|years|month|scale|score/i.test(m) ? '' : m)).trim();
const labelOf = (line) => { const t = bare(line).replace(/[:.\-–]\s*$/, ''); return LABELS.find(([, re]) => re.test(t))?.[0] || ''; };
const items = (text) => str(text).split(/\s*[;,•●]\s*|\s+and\s+(?=[^,;]{2,40}$)/).map((x) => bare(x).replace(/[.\s]+$/, '')).filter((x) => /\p{L}{2}/u.test(x) && x.split(/\s+/).length <= 9);

/** What the text names under its own labels: { outcome: [], outcome2: [], exposure: [], other: [], confounder: [], population, comparator }. */
export function namedParts(text) {
  const lines = String(text || '').replace(/\r/g, '').split('\n').map((l) => l.trim());
  const out = { outcome: [], outcome2: [], exposure: [], other: [], confounder: [], population: [], comparator: [] };
  for (let i = 0; i < lines.length; i += 1) {
    const inline = lines[i].match(/^(.{3,60}?)\s*[:–]\s+(\S.*)$/);
    const id = inline ? labelOf(inline[1]) : labelOf(lines[i]);
    if (!id) continue;
    if (inline) { out[id].push(...(['population', 'comparator'].includes(id) ? [inline[2].replace(/\.$/, '')] : items(inline[2]))); continue; }
    for (let k = i + 1; k < Math.min(lines.length, i + 16); k += 1) {
      const l = lines[k];
      if (!l) { if (k === i + 1) continue; break; }
      if (labelOf(l) || (l.match(/^(.{3,60}?)\s*[:–]\s+\S/) && labelOf(l.split(/[:–]/)[0]))) break;
      // A list of names stands under its label; a paragraph of prose does not.
      if (l.split(/\s+/).length > 14 || /^\d+(?:\.\d+)+\s/.test(l)) break;
      if (['population', 'comparator'].includes(id)) { out[id].push(bare(l)); break; }
      out[id].push(...items(l));
    }
  }
  const said = String(text || '').replace(/\s+/g, ' ').match(/\b(?:primary|main) outcome(?: (?:variable|measure))? (?:is|will be|was) (?:the )?([^.;,(]{3,70})/i);
  if (!out.outcome.length && said) out.outcome.push(said[1].trim());
  for (const k of Object.keys(out)) out[k] = [...new Set(out[k])].slice(0, 25);
  return out;
}

const PART = { background: ['introduction', 'background'], gap: ['problem', 'rationale'], question: ['objectives'], litreview: ['literature'], methods: ['methods'], ethics: ['ethics'], significance: ['significance'] };
/** The proposal record a file becomes: { ...proposal, fromFile, named: [{ name, role }] }. */
export function proposalFromText(text, { id, projectId = null, name = '', now = Date.now() } = {}) {
  const clean = str(text);
  if (clean.split(/\s+/).length < 80) throw new Error('That is too short to be a proposal. Upload the whole document.');
  const sec = splitSections(clean);
  const sections = {};
  for (const [to, from] of Object.entries(PART)) {
    const body = from.map((k) => str(sec[k])).filter(Boolean).join('\n\n');
    if (body) sections[to] = body;
  }
  const n = namedParts(clean);
  const exposure = n.exposure.length ? n.exposure : n.other.length === 1 ? n.other : [];
  const taken = new Set();
  const named = [...n.outcome.map((x) => [x, 'outcome']), ...n.outcome2.map((x) => [x, 'outcome']), ...exposure.map((x) => [x, 'exposure']), ...n.confounder.map((x) => [x, 'confounder']), ...n.other.map((x) => [x, 'background'])]
    .filter(([x]) => { const k = x.toLowerCase(); if (taken.has(k)) return false; taken.add(k); return true; }).map(([x, role]) => ({ name: x, role }));
  return {
    ...newProposal({ id, projectId, now }), title: guessDocTitle(sec.front || clean.slice(0, 4000), name), sections,
    pico: { population: n.population[0] || '', intervention: exposure[0] || '', comparator: n.comparator[0] || '', outcome: n.outcome[0] || '' },
    variables: named.map((x) => x.name).join('\n'), named, fromFile: name || 'proposal',
  };
}

/** The project's proposal, written here or uploaded, that holds something. */
export function projectProposal(project, proposals = getStore('proposals', [])) {
  return (Array.isArray(proposals) ? proposals : []).find((p) => p?.projectId === project?.id && (p.fromFile || str(p.title) || Object.values(p.sections || {}).some(str))) || null;
}

/** Reads a proposal's file into the project. A proposal uploaded before is replaced; one written here is never lost. */
export async function takeProposal(project, file) {
  const got = await readManuscript(file);
  const list = (getStore('proposals', []) || []).filter(Boolean);
  const old = list.find((p) => p.projectId === project.id && p.fromFile);
  const made = proposalFromText(got.text, { id: old?.id || uid(), projectId: project.id, name: file.name });
  setStore('proposals', [made, ...list.filter((p) => p.id !== made.id)]);
  updateProject(project.id, { noProposal: false });
  return made;
}
