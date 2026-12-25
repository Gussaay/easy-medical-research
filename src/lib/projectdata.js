// The data file that goes with a project's draft: read it from Excel, CSV or
// SPSS, keep it with the project, and turn it into short facts (counts, means,
// percentages) that the review can use to fill and check the results.
// Only these summaries are ever put in a prompt, never the rows themselves.
import { getStore, setStore, uid } from './store.js';
import { inferField, normalizeDataset, slugify, summarize } from './datacollection.js';
import { parseSav } from './spss.js';
import { updateProject } from './projects.js';
import { guessOutcome } from './analysissuggest.js';
import { runAll } from './analysisplus.js';
import { suggestPlan } from './quality.js';
import { pValueFlags, significanceCorrections } from './resultscheck.js';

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
      return [fields[i].name, value];
    })),
  }));
  return normalizeDataset({ id: uid(), name, fields, records, createdAt: Date.now() });
}

/** Reads an Excel, CSV or SPSS .sav file into a dataset. */
export async function readDataFile(file) {
  const name = file.name.replace(/\.[^.]+$/, '');
  if (/\.sav$/i.test(file.name)) {
    const { variables, rows } = parseSav(await file.arrayBuffer());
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
    return normalizeDataset({ id: uid(), name, fields, records, createdAt: Date.now() });
  }
  if (!/\.(xlsx|xls|csv)$/i.test(file.name)) throw new Error('Choose an Excel, CSV or SPSS (.sav) file.');
  const XLSX = await import('xlsx');
  const workbook = XLSX.read(await file.arrayBuffer(), { type: 'array', cellDates: true });
  const sheet = workbook.Sheets[workbook.SheetNames[0]];
  return datasetFromRows(name, XLSX.utils.sheet_to_json(sheet, { defval: null }));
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
 * place on a route comes from the log.
 */
export function attachData(project, dataset) {
  const list = getStore('datasets', []) || [];
  const kept = { ...dataset, projectId: project.id };
  const rest = list.filter((d) => d && d.id !== kept.id);
  setStore('datasets', [kept, ...rest]);
  const start = DATA_START[project.pathway];
  const guide = project.guide || {};
  const move = start && guide.start && guide.start !== start && !['proposal', 'submitted'].includes(guide.start);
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
  const stored = projectDataset(project);
  if (!stored) return [];
  const dataset = normalizeDataset(stored);
  if (!dataset?.fields?.length || !dataset?.records?.length) return [];
  const outcome = (getStore('analysisOutcome', {}) || {})[dataset.id] || '';
  const key = `${outcome}|${text.length}|${resultsText.length}`;
  const old = kept.get(stored);
  if (old?.key === key) return old.value;
  let value = [];
  try {
    const main = outcome || guessOutcome(dataset, text);
    if (main) value = significanceCorrections(runAll(dataset, main).rows, pValueFlags(resultsText, dataset.fields, dataset.records, suggestPlan(dataset.fields, dataset.records)), dataset, main);
  } catch { value = []; } // a file that cannot be analysed corrects nothing
  kept.set(stored, { key, value });
  return value;
}

/** The paper's facts with the data's after them, for one prompt. */
export function withDataFacts(known, project) {
  const facts = dataFacts(projectDataset(project));
  if (!facts) return known;
  return `${known || ''}\nFrom the author's data file (the true numbers):\n${facts}`.trim();
}
