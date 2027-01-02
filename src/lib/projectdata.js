// The data file that goes with a project's draft: read it from Excel, CSV or
// SPSS, keep it with the project, and turn it into short facts (counts, means,
// percentages) that the review can use to fill and check the results.
// Only these summaries are ever put in a prompt, never the rows themselves.
import { getStore, setStore, uid } from './store.js';
import { asYesNo, inferField, normalizeDataset, saysYesNo, slugify, summarize } from './datacollection.js';
import { parseSav } from './spss.js';
import { dataKind } from './filetypes.js';
import { updateProject } from './projects.js';
import { guessOutcome } from './analysissuggest.js';
import { correctionsOf } from './datatests.js';
import { runJob } from './checkclient.js';
import { matchColumns, studyRoles } from './studyroles.js';

/** Fields and records from a file's raw rows, in the shape the Data page keeps. */
export function datasetFromRows(name, rows) {
  if (!rows.length) throw new Error('No rows found in the first sheet.');
  const headers = Object.keys(rows[0]);
  const fields = headers.map((h) => inferField(h, rows.map((r) => r[h])));
  const records = rows.map((row) => ({
    id: uid(),
    createdAt: Date.now(),
    values: Object.fromEntries(headers.map((h, i) => {
      let value = row[h];
      if (value instanceof Date) value = value.toISOString().slice(0, 10);
      if (fields[i].type === 'yesno') value = asYesNo(value);
      return [fields[i].name, value];
    })),
  }));
  const dataset = normalizeDataset({ id: uid(), name, fields, records, createdAt: Date.now() });
  return { ...dataset, sourceSnapshot:{fields:JSON.parse(JSON.stringify(dataset.fields)),records:JSON.parse(JSON.stringify(dataset.records))} };
}

const answered = (records, name) => records.map((r) => r.values[name]).filter((v) => v !== null && v !== undefined && v !== '');

/** The choices a proposal lists for a variable: its options, or the list in how it is measured. */
export function choicesOf(x) {
  const own = String(x?.options || '').split(/\s*[,;\n]\s*/).map((o) => o.trim()).filter(Boolean);
  if (own.length || x?.type !== 'choice') return own;
  const how = String(x?.how || '');
  // "One of: Khartoum, Gezira, Kassala" or "Nurse / Doctor / Medical assistant"; a sentence is no list.
  const said = how.replace(/^[^:]{0,40}:\s*/, '').replace(/\.$/, '');
  const parts = said.split(/\s*(?:[,;/|]|\bor\b)\s*/).map((o) => o.trim()).filter(Boolean);
  return parts.length >= 2 && parts.every((o) => o.length <= 40 && o.split(' ').length <= 4) ? parts : [];
}

/**
 * Puts the rows of a file into a form that is still empty, such as the one made from the proposal:
 * each question takes the column that speaks of it, with the form's own name and kind of answer, and
 * the file's other columns come after them. Returns { dataset, filled, empty, added }, or null when
 * the file does not belong to the form (fewer than two questions, or a third of them, found).
 */
export function fillForm(form, file) {
  const questions = form.fields.filter((f) => f.label);
  const found = matchColumns(questions.map((f) => ({ name: f.label, type: f.type, role: f.role })), file);
  if (found.size < Math.min(2, questions.length) || found.size < questions.length / 3) return null;
  const from = new Map(questions.filter((q) => found.has(q.label)).map((q) => [q.name, found.get(q.label)]));
  const used = new Set([...from.values()].map((f) => f.name));
  const fields = []; const turn = new Map();
  for (const q of form.fields) {
    const col = from.get(q.name);
    if (!col) { fields.push(q); continue; }
    const seen = answered(file.records, col.name);
    let field = { ...q };
    if (['number', 'scale'].includes(q.type) && seen.some((v) => Number.isNaN(Number(v)))) field = { ...q, type: col.type, options: col.options };
    else if (q.type === 'yesno') {
      if (saysYesNo(seen)) turn.set(q.name, asYesNo);
      else if (seen.every((v) => ['0', '1'].includes(String(v)))) turn.set(q.name, (v) => (String(v) === '1' ? 'Yes' : String(v) === '0' ? 'No' : v));
      else field = { ...q, type: col.type === 'text' ? 'choice' : col.type, options: [...new Set(seen.map(String))].slice(0, 30) };
    } else if (q.type === 'choice') {
      const options = [...(q.options || [])];
      const same = (v) => options.find((o) => o.toLowerCase() === String(v).trim().toLowerCase());
      for (const v of seen) if (!same(v)) options.push(String(v).trim());
      field = { ...q, options };
      turn.set(q.name, (v) => (v === null || v === undefined || v === '' ? v : same(v) ?? v));
    }
    if (['number', 'scale'].includes(field.type)) turn.set(q.name, (v) => (v === null || v === undefined || v === '' ? null : Number(v)));
    fields.push(field);
  }
  const names = new Set(fields.map((f) => f.name));
  const extra = file.fields.filter((f) => !used.has(f.name)).map((f) => { let name = f.name; while (names.has(name)) name = `${name}_2`; names.add(name); return { from: f.name, field: { ...f, name } }; });
  const records = file.records.map((r) => ({
    ...r,
    values: Object.fromEntries([
      ...fields.map((f) => { const col = from.get(f.name); const v = col ? r.values[col.name] ?? null : null; const to = turn.get(f.name); return [f.name, to ? to(v) : v]; }),
      ...extra.map((x) => [x.field.name, r.values[x.from] ?? null]),
    ]),
  }));
  return {
    dataset: normalizeDataset({ ...form, fields: [...fields, ...extra.map((x) => x.field)], records, sourceSnapshot:file.sourceSnapshot || { fields:JSON.parse(JSON.stringify(file.fields)), records:JSON.parse(JSON.stringify(file.records)) } }),
    mapping: form.fields.map(q=>({question:q.label,source:from.get(q.name)?.label||from.get(q.name)?.name||'',fromType:q.type,toType:fields.find(f=>f.name===q.name)?.type||q.type,optionsChanged:JSON.stringify(q.options||[])!==JSON.stringify(fields.find(f=>f.name===q.name)?.options||[])})),
    extraColumns:extra.map(x=>x.field.label||x.field.name),
    filled: from.size, empty: form.fields.filter((f) => !from.has(f.name)).map((f) => f.label), added: extra.length,
  };
}

/** The project's empty form that a file can fill, or null. */
export function emptyForm(projectId, datasets = getStore('datasets', []), projects = getStore('projects', [])) {
  if (!projectId) return null;
  const linked = (projects || []).find((p) => p && p.id === projectId)?.dataId;
  return (datasets || []).find((d) => d && !(d.records || []).length && (d.fields || []).length > 1 && (d.id === linked || d.projectId === projectId)) || null;
}

/** The data files of one project, and those of the others: { mine, others }. A file no project has taken is in `mine` only while the project has none of its own. */
export function filesFor(projectId, datasets = getStore('datasets', []), projects = getStore('projects', [])) {
  const list = (Array.isArray(datasets) ? datasets : []).filter((d) => d && d.id);
  if (!projectId) return { mine: list, others: [] };
  const known = (Array.isArray(projects) ? projects : []).filter(Boolean);
  const linked = known.find((p) => p.id === projectId)?.dataId;
  const taken = (d) => known.some((p) => p.id !== projectId && (p.dataId === d.id || p.id === d.projectId));
  const own = list.filter((d) => d.id === linked || d.projectId === projectId);
  // A file in no project is offered while this one has none of its own; after that it waits with the others.
  const mine = own.length ? own : list.filter((d) => !taken(d));
  mine.sort((a, b) => Number(b.id === linked || b.projectId === projectId) - Number(a.id === linked || a.projectId === projectId));
  return { mine, others: list.filter((d) => !mine.includes(d)) };
}
/** The file to open first: the one asked for, unless it is an empty form and another of the same files has records. */
export function openFirst(list, wanted = '') {
  const has = (d) => (d?.records?.length || 0) > 0;
  const asked = list.find((d) => d.id === wanted);
  if (has(asked)) return asked;
  // Another project's file is never opened in place of an empty form of this one.
  const near = asked ? list.filter((d) => d.projectId && d.projectId === asked.projectId) : list;
  return near.find(has) || asked || list[0] || null;
}

/** One line on where the data are, the same wherever data go in. */
export const DATA_PRIVACY = 'Data are saved on this device and synced to your account when signed in. Use independently invented data for practice. Real child health data require institutional authorisation, appropriate consent/legal basis, controlled access and an approved storage workflow. Removing names, numbers and dates alone does not prevent re-identification: indirect identifiers and rare combinations also matter. Never send identifiable or unauthorised patient data to AI services.';

/** Reads an Excel, CSV or SPSS .sav file into a dataset. */
export async function readDataFile(file) {
  const name = file.name.replace(/\.[^.]+$/, '');
  const bytes = await file.arrayBuffer();
  const kind = dataKind(file.name, bytes);
  if (kind === 'sav' || kind === 'zsav') {
    const { variables, rows } = parseSav(bytes);
    const fields = variables.map((v) => {
      const field = inferField(v.name, rows.map((r) => r[v.name]), v.valueLabels);
      return { ...field, name: slugify(v.name), label: v.label || v.name, type: v.isDate ? 'date' : field.type };
    });
    const records = rows.map((row) => ({
      id: uid(),
      createdAt: Date.now(),
      values: Object.fromEntries(variables.map((v, i) => {
        const raw = row[v.name];
        const labelled = v.valueLabels.find((l) => l.value === raw);
        return [fields[i].name, labelled ? labelled.label : raw];
      })),
    }));
    const dataset = normalizeDataset({ id: uid(), name, fields, records, createdAt: Date.now() });
  return { ...dataset, sourceSnapshot:{fields:JSON.parse(JSON.stringify(dataset.fields)),records:JSON.parse(JSON.stringify(dataset.records))} };
  }
  if (!kind) throw new Error(`"${file.name}" is not a data file this app can read. Choose SPSS (.sav), Excel (.xlsx, .xls) or CSV.`);
  const XLSX = await import('xlsx');
  const workbook = XLSX.read(bytes, { type: 'array', cellDates: true });
  const sheet = workbook.Sheets[workbook.SheetNames[0]];
  return datasetFromRows(name, XLSX.utils.sheet_to_json(sheet, { defval: null }));
}

/** The proposal of the project a data file belongs to, or null. */
export function proposalFor(dataset, projects = getStore('projects', []), proposals = getStore('proposals', [])) {
  if (!dataset) return null;
  const all = (Array.isArray(proposals) ? proposals : []).filter(Boolean);
  if (dataset.proposalId) { const own = all.find((p) => p.id === dataset.proposalId); if (own) return own; }
  const id = (Array.isArray(projects) ? projects : []).find((p) => p && p.dataId === dataset.id)?.id || dataset.projectId;
  return id ? all.find((p) => p.projectId === id) || null : null;
}

/**
 * What each column is in the study (studyroles.js): what the person picked in Analysis, else what the
 * proposal says, else, for the outcome, what the text and the names suggest. Every page that analyses
 * the data asks this one, so they all test the same outcome in the same way.
 */
export function rolesFor(dataset, text = '') {
  if (!dataset) return studyRoles(null);
  const outcome = (getStore('analysisOutcome', {}) || {})[dataset.id];
  const roles = studyRoles(dataset, proposalFor(dataset), { ...((getStore('analysisRoles', {}) || {})[dataset.id] || {}), ...(outcome ? { outcome } : {}) });
  if (roles.outcome) return roles;
  return { ...roles, outcome: guessOutcome(dataset, text, [roles.exposure, roles.cluster, ...roles.sameAsExposure, ...roles.adjust].filter(Boolean)) };
}

/** The project's own data file, if one is attached and still on the device. */
export function projectDataset(project, datasets = getStore('datasets', [])) {
  if (!project?.dataId) return null;
  return (Array.isArray(datasets) ? datasets : []).find((d) => d && d.id === project.dataId) || null;
}

/**
 * Data files saved in the app that no project has taken yet: the person uploaded a data
 * file, and the project they are in never linked it. Used to offer the link in the open
 * instead of letting the flow finish with a dataset uploaded but unlinked
 * (developer review, 17 Dec 2026).
 */
export function unlinkedDatasets(datasets = getStore('datasets', []), projects = getStore('projects', [])) {
  const list = Array.isArray(datasets) ? datasets : [];
  // Linked means some project points at it: a file taken off its project, or left behind by a
  // project that was deleted, is loose again, and is offered rather than lost.
  const used = new Set((Array.isArray(projects) ? projects : []).map((p) => p?.dataId).filter(Boolean));
  return list.filter((d) => d && d.id && !used.has(d.id));
}

/** The route that starts from the data, for a pathway that has one. */
export const DATA_START = { enhance: 'both', publish: 'data' };

/**
 * Keeps the dataset and links it to the project. When the guide is on a draft-only
 * route, it moves to the route with data steps; done steps stay done, because the
 * place on a route comes from the log. A project begun from its data keeps its own route,
 * which writes the paper after the analysis.
 */
export function attachData(project, dataset) {
  const projects = getStore('projects', []) || [];
  const live = projects.find(p => p?.id === project?.id);
  if (!live) throw new Error('This project is no longer available.');
  if (projects.some(p => p?.id !== live.id && p?.dataId === dataset.id) || (dataset.projectId && dataset.projectId !== live.id)) throw new Error('This data file belongs to another project.');
  project = live;
  const list = getStore('datasets', []) || [];
  const kept = { ...dataset, projectId: project.id };
  const rest = list.filter((d) => d && d.id !== kept.id);
  setStore('datasets', [kept, ...rest]);
  const start = DATA_START[project.pathway];
  const guide = project.guide || {};
  const move = start && guide.start && guide.start !== start && !['proposal', 'submitted', 'data'].includes(guide.start);
  updateProject(project.id, { dataId: kept.id, ...(move ? { guide: { ...guide, start } } : {}) });
  return { dataset: kept, moved: Boolean(move) };
}

/**
 * Deletes a data file for good: it leaves Data and Analysis, and any project that
 * used it goes back to its draft-only route (1.0.65 report: no way to delete one).
 */
export function deleteDataset(id) {
  for (const p of getStore('projects', []) || []) if (p && p.dataId === id) detachData(p);
  setStore('datasets', (getStore('datasets', []) || []).filter((d) => d && d.id !== id));
}

/** Takes the data off the project; the dataset stays in Data. */
export function detachData(project) {
  const start = project.pathway === 'enhance' ? 'draft' : project.pathway === 'publish' ? 'choose' : null;
  const guide = project.guide || {};
  const back = start && guide.start === DATA_START[project.pathway];
  updateProject(project.id, { dataId: null, ...(back ? { guide: { ...guide, start } } : {}) });
}

const round = (x) => {
  const a = Math.abs(x);
  return Number(x.toFixed(a >= 100 ? 0 : a >= 10 ? 1 : 2));
};

/**
 * Short facts from the data for the review's prompts: the size of the data, then
 * each variable's summary. Categorical variables with many distinct values (names,
 * free text, IDs) are left out, so nothing that could name a person goes in.
 */
export function dataFacts(dataset, max = 1500) {
  const ds = normalizeDataset(dataset);
  if (!ds?.records?.length) return '';
  const lines = [`Data file: ${ds.records.length} records, ${ds.fields.length} variables`];
  for (const s of summarize(ds.fields, ds.records)) {
    const label = String(s.field.label || s.field.name).replace(/\s+/g, ' ').trim().slice(0, 60);
    if (/(^|[^a-z])(id|name|phone|mobile|address|email|national)([^a-z]|$)/i.test(label)) continue;
    let line = '';
    if (s.kind === 'number' && s.n) {
      line = `${label}: mean ${round(s.mean)} (SD ${round(s.sd)}), median ${round(s.median)}, range ${round(s.min)} to ${round(s.max)}, n ${s.n}`;
    } else if (s.kind === 'categorical' && s.n && s.frequencies.length >= 2 && s.frequencies.length <= 12) {
      line = `${label}: ${s.frequencies.slice(0, 6).map((f) => `${String(f.value).slice(0, 30)} ${f.count} (${round(f.pct)}%)`).join(', ')}, n ${s.n}`;
    }
    if (line && s.missing) line += `, missing ${s.missing}`;
    if (!line) continue;
    if (lines.join('\n').length + line.length + 1 > max) break;
    lines.push(line);
  }
  return lines.map((l) => `- ${l}`).join('\n');
}

const kept = new WeakMap();

/**
 * The results of this project's data that stop being significant once corrected, as the
 * analysis cards show them (resultscheck.js). [] without data. Kept per dataset and outcome.
 */
export function dataCorrections(project, text = '', resultsText = '') {
  const q = asked(project, text, resultsText);
  if (!q) return [];
  if (q.old.key === q.key) return q.old.value;
  return keep(q, correctionsOf(q));
}

/** The same, worked out away from the screen (checkclient.js); what is known already comes at once. */
export async function dataCorrectionsLater(project, text = '', resultsText = '') {
  const q = asked(project, text, resultsText);
  if (!q) return [];
  if (q.old.key === q.key) return q.old.value;
  const { dataset, main, roles, all, plan } = q;
  const run = running.get(q.stored);
  const job = run?.key === q.key ? run.job : runJob('corrections', { dataset, main, roles, resultsText, all, plan });
  running.set(q.stored, { key: q.key, job });
  const made = await job;
  // Two pages may ask at once: the first answer stands, so what was worked out stays one object.
  const now = kept.get(q.stored);
  return now?.key === q.key ? now.value : keep(q, made);
}

/** The corrections if they are worked out already, else null. */
export function dataCorrectionsNow(project, text = '', resultsText = '') {
  const q = asked(project, text, resultsText);
  if (!q) return [];
  return q.old.key === q.key ? q.old.value : null;
}

const running = new WeakMap(); // the answer being worked out, for a second page that asks for it
const plain = new WeakMap();
/** A stored data file in the one shape the app reads, the same object each time. */
export function readyDataset(stored) {
  if (!stored) return null;
  if (!plain.has(stored)) plain.set(stored, normalizeDataset(stored));
  return plain.get(stored);
}

function asked(project, text, resultsText) {
  const stored = projectDataset(project);
  if (!stored) return null;
  const old = kept.get(stored) || {};
  const dataset = readyDataset(stored);
  if (!dataset?.fields?.length || !dataset?.records?.length) return null;
  const roles = rolesFor(dataset, text);
  const main = roles.outcome;
  // The tests are of the data, so a change to the text never runs them again: only what the text says of them is read anew.
  const tested = JSON.stringify([main, roles.exposure, roles.cluster, roles.adjust]);
  return { stored, old, dataset, roles, main, tested, resultsText, key: `${tested}|${text.length}|${resultsText.length}`, all: old.tested === tested ? old.all : null, plan: old.plan || null };
}

function keep(q, { all, value, plan }) {
  kept.set(q.stored, { key: q.key, value, tested: q.tested, all, plan, main: q.main, tests: q.old.tests });
  return value;
}

/** The analyses behind those corrections, small enough to hand to the check: { outcome, rows, skipped }, or null. */
export function dataTests(project) {
  const k = kept.get(projectDataset(project) || {});
  if (!k?.all) return null;
  if (!k.tests || k.tests.of !== k.tested) k.tests = { of: k.tested, outcome: k.main, rows: k.all.rows.map(({ field, spec, p, holmP, primary, adjusted, error }) => ({ field, spec, p, holmP, primary, adjusted, error })), skipped: k.all.skipped.map((s) => s.field.name) };
  return k.tests;
}

/** The paper's facts with the data's after them, for one prompt. */
export function withDataFacts(known, project) {
  const facts = dataFacts(projectDataset(project));
  if (!facts) return known;
  return `${known || ''}\nFrom the author's data file (the true numbers):\n${facts}`.trim();
}
