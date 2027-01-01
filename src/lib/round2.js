// Round-2 helpers: de-identification, XLSForm, Arabic references.
import { inferField, normalizeRecords, rowValues, asYesNo } from './datacollection.js';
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

/** Use the actual app field types and preserve code/label mappings from XLSForm. */
export function xlsformToFields(rows, choices = []) {
  const typeMap = { text:'text', integer:'number', decimal:'number', date:'date', select_one:'choice', select_multiple:'multi' };
  const groups = [];
  const fields = [];
  const labelOf = row => row.label || Object.entries(row).find(([k,v])=>k.startsWith('label::') && v)?.[1] || row.name;
  for (const row of rows || []) {
    const [base, list] = String(row.type || '').trim().split(/\s+/);
    if (base === 'begin_group' || base === 'begin_repeat') { if (row.name) groups.push(String(row.name)); continue; }
    if (base === 'end_group' || base === 'end_repeat') { groups.pop(); continue; }
    if (!row.name || !base || ['note','calculate','acknowledge'].includes(base)) continue;
    const name = String(row.name);
    const optionCodes = list ? choices.filter(c => String(c.list_name) === list && c.name != null)
      .map(c => ({ code:String(c.name), label:String(labelOf(c)) })) : [];
    // Kobo uses the original choice *codes* in submission records. Do not erase
    // or overwrite codes with labels (labels can be duplicated or translated).
    fields.push({ name, label:String(labelOf(row)), type:typeMap[base] || 'text',
      required:['yes','true'].includes(String(row.required || '').toLowerCase()),
      options:optionCodes.map(c=>c.code), ...(list ? { choiceList:list, choiceCodes:optionCodes } : {}),
      min:'',max:'', koboPath:[...groups,name].join('/') });
  }
  return fields;
}

/** Schema-aware submission import; infer only when no matching schema exists.
 * Preserve path, raw choice codes, and missing values. Repeats/objects are kept
 * as text JSON because a nested repeat is not one independent observation. */
export function koboSubmissions(rows, survey = [], choices = []) {
  const schema = xlsformToFields(survey, choices);
  const names = [...new Set(rows.flatMap(r=>Object.keys(r)))].filter(n=>!n.startsWith('_') && n !== 'formhub/uuid' && !['__proto__','prototype','constructor'].includes(n));
  const fields = names.map(name=>{
    const known = schema.find(f=>f.koboPath===name);
    const values = rows.map(r=>r[name]).filter(v=>v!==null && v!==undefined && v!=='');
    const hasObjects = values.some(v=>typeof v==='object');
    const guess = hasObjects ? { type:'text', options:[] } : inferField(name.split('/').pop(),values);
    // An unlabelled numeric identifier with leading zeros must remain text.
    if (!known && values.some(v=>typeof v==='string' && /^0\d+$/.test(v))) Object.assign(guess,{type:'text',options:[]});
    return { ...(known || { ...guess, label:name.split('/').pop(), required:false, min:'',max:'' }), name };
  });
  const clean = (f,v)=>{
    if (v==null || v==='') return null;
    if (f.type==='multi') return Array.isArray(v) ? v.map(String) : String(v).trim().split(/\s+/).filter(Boolean);
    if (f.type==='yesno') return asYesNo(v);
    if (f.type==='choice') return String(v);
    if (f.type==='number' && typeof v!=='object' && String(v).trim()!=='' && Number.isFinite(Number(v))) return Number(v);
    if (typeof v==='object') return JSON.stringify(v);
    return v;
  };
  const records = normalizeRecords(rows.map(row => ({ values:Object.fromEntries(fields.map(f=>[f.name,clean(f,row[f.name])])) })));
  return {fields,records,inferred:fields.filter(f=>!schema.some(s=>s.koboPath===f.name)).length};
}

export function fieldsToXlsform(fields) {
  const typeMap = {text:'text',number:'decimal',date:'date',choice:'select_one',multi:'select_multiple',yesno:'select_one',scale:'select_one'};
  return fields.map(f=>({type:typeMap[f.type]||'text',name:f.name,label:f.label||f.name,required:f.required?'yes':'no'}));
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
