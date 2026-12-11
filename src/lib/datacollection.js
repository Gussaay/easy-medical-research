// Data collection core: form fields, validation, import type
// inference, summary statistics, and export builders (CSV + SPSS
// syntax). Pure functions — tested.

export const FIELD_TYPES = [
  { id: 'text', name: 'Text' },
  { id: 'number', name: 'Number' },
  { id: 'date', name: 'Date' },
  { id: 'choice', name: 'Single choice' },
  { id: 'multi', name: 'Multiple choice' },
  { id: 'yesno', name: 'Yes / No' },
  { id: 'scale', name: 'Scale 1–5' },
];

/** A record's answers, whether saved as { values } or as a flat row. */
export const rowValues = (record) => {
  if (!record || typeof record !== 'object') return {};
  if (record.values && typeof record.values === 'object' && !Array.isArray(record.values)) return record.values;
  return record;
};

let seq = 0;
const newId = () => `r${Date.now().toString(36)}${(seq += 1).toString(36)}${Math.random().toString(36).slice(2, 6)}`;

/** Bring any saved or imported rows into the { id, createdAt, values } shape, dropping empty ones. */
export function normalizeRecords(records) {
  if (!Array.isArray(records)) return [];
  return records.filter((r) => r && typeof r === 'object' && !Array.isArray(r)).map((r) => {
    if (r.values && typeof r.values === 'object' && !Array.isArray(r.values)) {
      return r.id ? r : { ...r, id: newId() };
    }
    const { id, createdAt, values: _unused, ...values } = r;
    return { id: id || newId(), createdAt: createdAt || Date.now(), values };
  });
}

/** Fields with a usable name only. */
export const normalizeFields = (fields) => (Array.isArray(fields) ? fields : [])
  .filter((f) => f && typeof f === 'object' && f.name !== undefined && f.name !== null && String(f.name) !== '')
  .map((f) => ({ ...f, name: String(f.name) }));

/** A dataset that is safe to show, whatever shape it was saved in. */
export const normalizeDataset = (dataset) => (dataset
  ? { ...dataset, fields: normalizeFields(dataset.fields), records: normalizeRecords(dataset.records) }
  : null);

export const slugify = (name) =>
  String(name).trim().toLowerCase().replace(/[^\w]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 40) || 'field';

/** Validate one record against the form. Returns error strings. */
export function validateRecord(fields, values) {
  const errors = [];
  for (const field of fields) {
    const value = values[field.name];
    const empty = value === '' || value === null || value === undefined
      || (Array.isArray(value) && !value.length);
    if (field.required && empty) {
      errors.push(`${field.label} is required`);
      continue;
    }
    if (empty) continue;
    if (field.type === 'number' || field.type === 'scale') {
      const n = Number(value);
      if (Number.isNaN(n)) errors.push(`${field.label} must be a number`);
      else if (field.min !== '' && field.min != null && n < Number(field.min)) errors.push(`${field.label} is below ${field.min}`);
      else if (field.max !== '' && field.max != null && n > Number(field.max)) errors.push(`${field.label} is above ${field.max}`);
    }
    if (field.type === 'choice' && field.options?.length && !field.options.includes(String(value))) {
      errors.push(`${field.label}: choose one of the listed options`);
    }
  }
  return errors;
}

/** Infer a form field from imported column values. */
export function inferField(name, values, valueLabels = []) {
  const present = values.filter((v) => v !== null && v !== undefined && v !== '');
  const unique = [...new Set(present.map(String))];
  const base = { name: slugify(name), label: name, required: false, options: [], min: '', max: '' };
  if (valueLabels.length) {
    return { ...base, type: 'choice', options: valueLabels.map((v) => v.label), valueLabels };
  }
  if (present.length && present.every((v) => !Number.isNaN(Number(v)))) {
    if (unique.length <= 8 && present.length >= 12) {
      return { ...base, type: 'choice', options: unique.sort((a, b) => Number(a) - Number(b)) };
    }
    return { ...base, type: 'number' };
  }
  if (present.length && present.every((v) => /^\d{4}-\d{2}-\d{2}/.test(String(v)))) {
    return { ...base, type: 'date' };
  }
  if (unique.length <= 10 && present.length >= 12) {
    return { ...base, type: 'choice', options: unique.sort() };
  }
  return { ...base, type: 'text' };
}

const num = (v) => (v === null || v === undefined || v === '' ? NaN : Number(v));

/** Per-field summary: numbers get mean/SD/median/range, the rest frequencies. */
export function summarize(fields, records) {
  return fields.map((field) => {
    const values = records.map((r) => rowValues(r)[field.name]);
    const present = values.filter((v) => v !== null && v !== undefined && v !== ''
      && !(Array.isArray(v) && !v.length));
    const missing = records.length - present.length;
    if (field.type === 'number' || field.type === 'scale') {
      const nums = present.map(num).filter((n) => !Number.isNaN(n)).sort((a, b) => a - b);
      if (!nums.length) return { field, n: 0, missing, kind: 'number' };
      const mean = nums.reduce((a, b) => a + b, 0) / nums.length;
      const sd = nums.length > 1
        ? Math.sqrt(nums.reduce((a, b) => a + (b - mean) ** 2, 0) / (nums.length - 1))
        : 0;
      const median = nums.length % 2
        ? nums[(nums.length - 1) / 2]
        : (nums[nums.length / 2 - 1] + nums[nums.length / 2]) / 2;
      return {
        field, kind: 'number', n: nums.length, missing,
        mean, sd, median, min: nums[0], max: nums[nums.length - 1],
      };
    }
    const counts = new Map();
    for (const value of present) {
      const items = Array.isArray(value) ? value : [value];
      for (const item of items) counts.set(String(item), (counts.get(String(item)) || 0) + 1);
    }
    const frequencies = [...counts.entries()]
      .map(([value, count]) => ({ value, count, pct: present.length ? (count / present.length) * 100 : 0 }))
      .sort((a, b) => b.count - a.count);
    return { field, kind: 'categorical', n: present.length, missing, frequencies };
  });
}

const csvCell = (value) => {
  if (value === null || value === undefined) return '';
  const text = Array.isArray(value) ? value.join('; ') : String(value);
  return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
};

export function toCsv(fields, records) {
  const header = fields.map((f) => csvCell(f.name)).join(',');
  const lines = records.map((r) => fields.map((f) => csvCell(rowValues(r)[f.name])).join(','));
  return [header, ...lines].join('\n');
}

/**
 * SPSS syntax that imports the companion CSV with variable labels,
 * value labels and formats — the honest bridge back into SPSS,
 * since writing binary .sav from the browser is not reliable.
 */
export function toSpssSyntax(datasetName, fields) {
  const lines = [
    `* Easy Research Assistant — import ${datasetName}.csv into SPSS.`,
    `GET DATA /TYPE=TXT /FILE='${datasetName}.csv' /ENCODING='UTF8'`,
    ` /DELCASE=LINE /DELIMITERS="," /QUALIFIER='"' /ARRANGEMENT=DELIMITED`,
    ` /FIRSTCASE=2 /IMPORTCASE=ALL`,
    ` /VARIABLES=${fields.map((f) => `${f.name} ${f.type === 'number' || f.type === 'scale' ? 'F8.2' : 'A100'}`).join(' ')}.`,
    'CACHE.',
    'EXECUTE.',
    '',
  ];
  for (const field of fields) {
    if (field.label && field.label !== field.name) {
      lines.push(`VARIABLE LABELS ${field.name} '${String(field.label).replace(/'/g, "''")}'.`);
    }
    if (field.valueLabels?.length) {
      lines.push(`VALUE LABELS ${field.name} ${field.valueLabels.map((v) => `${v.value} '${String(v.label).replace(/'/g, "''")}'`).join(' ')}.`);
    }
  }
  lines.push('', 'FREQUENCIES /VARIABLES=ALL.', '');
  return lines.join('\n');
}
