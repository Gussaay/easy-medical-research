// Round-2 helpers: de-identification, XLSForm, Arabic references.
import { normalizeRecords, rowValues } from './datacollection.js';
const IDENTIFIER_PATTERNS = [
  { kind: 'email', pattern: /[\w.+-]+@[\w-]+\.[\w.]+/ },
  { kind: 'phone', pattern: /(\+?\d[\d\s-]{7,}\d)/ },
  { kind: 'national-id-like', pattern: /\b\d{14}\b/ },
];

export function findIdentifiers(dataset) {
  const findings = [];
  for (const field of (dataset.fields || []).filter((f) => f && f.name)) {
    const name = String(field.name).toLowerCase();
    const values = (dataset.records || []).map((r) => String(rowValues(r)[field.name] ?? '')).filter(Boolean);
    const nameHint = /(name|phone|mobile|email|address|national|passport|hospital.?no|mrn|اسم|هاتف|عنوان)/.test(name);
    const patternHits = IDENTIFIER_PATTERNS
      .filter(({ pattern }) => values.some((v) => pattern.test(v)))
      .map(({ kind }) => kind);
    const uniqueRatio = values.length ? new Set(values).size / values.length : 0;
    if (nameHint || patternHits.length || (uniqueRatio > 0.95 && values.length > 10 && field.type === 'text')) {
      findings.push({
        field: field.name,
        reasons: [
          ...(nameHint ? ['field name suggests identifier'] : []),
          ...patternHits.map((kind) => `values look like ${kind}`),
          ...(uniqueRatio > 0.95 && field.type === 'text' ? ['nearly all values unique'] : []),
        ],
      });
    }
  }
  return findings;
}

export function deidentify(dataset, { dropFields = [], dobField = null, referenceYear = 2026 } = {}) {
  const fields = (dataset.fields || []).filter((f) => f && f.name && !dropFields.includes(f.name));
  const records = normalizeRecords(dataset.records).map((record, index) => {
    const row = rowValues(record);
    const clean = { study_id: `S${String(index + 1).padStart(4, '0')}` };
    for (const field of fields) {
      if (field.name === 'study_id') continue;
      if (field.name === dobField) {
        const year = row[field.name] ? new Date(row[field.name]).getFullYear() : NaN;
        clean.age_years = Number.isFinite(year) ? referenceYear - year : '';
      } else {
        clean[field.name] = row[field.name];
      }
    }
    return { id: record.id, createdAt: record.createdAt, values: clean };
  });
  const outFields = [
    { name: 'study_id', label: 'Study ID', type: 'text' },
    ...fields.filter((f) => f.name !== 'study_id').map((f) => (f.name === dobField
      ? { name: 'age_years', label: 'Age (years)', type: 'number' }
      : f)),
  ];
  return { ...dataset, fields: outFields, records };
}

/** k-anonymity check on chosen quasi-identifiers. */
export function kAnonymity(dataset, quasiFields) {
  const groups = new Map();
  for (const record of dataset.records || []) {
    const row = rowValues(record);
    const key = quasiFields.map((f) => String(row[f] ?? '')).join('|');
    groups.set(key, (groups.get(key) || 0) + 1);
  }
  const sizes = [...groups.values()];
  const k = sizes.length ? Math.min(...sizes) : 0;
  return {
    k,
    groups: groups.size,
    singletons: sizes.filter((s) => s === 1).length,
    safe: k >= 5,
  };
}

/** XLSForm survey rows <-> app fields. */
export function xlsformToFields(rows) {
  const typeMap = {
    text: 'text', integer: 'number', decimal: 'number', date: 'date',
    select_one: 'single', select_multiple: 'multiple',
  };
  return rows
    .filter((row) => row.type && row.name && !String(row.type).startsWith('begin') && !String(row.type).startsWith('end'))
    .map((row) => {
      const [base, list] = String(row.type).split(/\s+/);
      return {
        name: String(row.name),
        label: String(row.label || row.name),
        type: typeMap[base] || 'text',
        required: String(row.required || '').toLowerCase() === 'yes',
        options: list ? [] : undefined,
        choiceList: list || undefined,
      };
    });
}

export function fieldsToXlsform(fields) {
  const typeMap = {
    text: 'text', number: 'decimal', date: 'date',
    single: 'select_one', multiple: 'select_multiple', yesno: 'select_one', likert: 'select_one',
  };
  return fields.map((field) => ({
    type: typeMap[field.type] || 'text',
    name: field.name,
    label: field.label || field.name,
    required: field.required ? 'yes' : 'no',
  }));
}

const ARABIC_TRANSLIT = {
  ا: 'a', أ: 'a', إ: 'i', آ: 'a', ب: 'b', ت: 't', ث: 'th', ج: 'j', ح: 'h',
  خ: 'kh', د: 'd', ذ: 'dh', ر: 'r', ز: 'z', س: 's', ش: 'sh', ص: 's',
  ض: 'd', ط: 't', ظ: 'z', ع: "'", غ: 'gh', ف: 'f', ق: 'q', ك: 'k', ل: 'l',
  م: 'm', ن: 'n', ه: 'h', و: 'w', ي: 'y', ة: 'a', ى: 'a', ؤ: 'w', ئ: 'y',
  ء: "'", ' ': ' ', '،': ',', '.': '.', '-': '-',
};

export function transliterateArabic(text) {
  const out = [...String(text || '')]
    .map((ch) => ARABIC_TRANSLIT[ch] ?? (ch >= '\u064B' && ch <= '\u0652' ? '' : ch))
    .join('')
    .replace(/\s+/g, ' ')
    .trim();
  return out ? out[0].toUpperCase() + out.slice(1) : out;
}

/** APA-style Arabic reference: transliteration + [English translation]. */
export function arabicReference({ author, year, title, translation, source }) {
  const parts = [
    `${transliterateArabic(author)} (${year}).`,
    `${transliterateArabic(title)}${translation ? ` [${translation}]` : ''}.`,
    source ? `${transliterateArabic(source)}.` : '',
  ].filter(Boolean);
  return parts.join(' ');
}
