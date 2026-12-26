// Two additions to the reference check: the author names in the reference
// compared with the names on the index record, and the whole check saved
// as a JSON or TSV audit file that leaves the reference list itself untouched.
// Idea from verify-refs (Aperivue, MIT); our own code.

const fold = (s = '') => String(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z\u0600-\u06ff' -]/g, '').trim();

/** The author part of a typed reference: everything before the year or the title. */
export function authorPart(raw = '') {
  const s = String(raw).replace(/^\s*\[?\d+[.)\]]\s*/, '');
  const etAl = s.match(/\bet al\.?/i);
  const cuts = [etAl ? etAl.index + etAl[0].length : -1, s.search(/\(?\b(19|20)\d{2}\b/), s.search(/(?<!\bal)\.\s+(?=[A-Z\u0600-\u06ff][a-z\u0600-\u06ff])/)].filter((c) => c > 0);
  return (cuts.length ? s.slice(0, Math.min(...cuts)) : s).trim();
}

/** Surnames as typed: "Smith J, Jones AB, et al." -> ['smith', 'jones'] and whether "et al." was used. */
export function typedSurnames(raw = '') {
  const part = authorPart(raw);
  const etAl = /\bet al\b|وآخرون|وزملاؤه/i.test(part);
  const names = part.replace(/\bet al\.?/gi, '').replace(/\band\b|&/g, ',')
    .split(/[,;]/).map((x) => x.trim()).filter(Boolean)
    .map((x) => fold(x.split(/\s+/).find((w) => w.replace(/[^A-Za-z\u0600-\u06ff]/g, '').length > 2 && !/^[A-Z]{1,3}\.?$/.test(w)) || ''))
    .filter(Boolean);
  return { names: [...new Set(names)], etAl };
}

/**
 * Compare typed authors with the record's authors.
 * Returns null when either side has no names; otherwise { notOnRecord, leftOut, firstDiffers }.
 * "leftOut" is empty when the reference uses et al.
 */
export function authorCompare(raw = '', recordAuthors = []) {
  const typed = typedSurnames(raw);
  const record = (recordAuthors || []).map((a) => fold(a.family || a.name || '')).filter(Boolean);
  if (!typed.names.length || !record.length) return null;
  const onRecord = (n) => record.some((r) => r === n || r.endsWith(` ${n}`) || n.endsWith(` ${r}`));
  const notOnRecord = typed.names.filter((n) => !onRecord(n));
  const leftOut = typed.etAl ? [] : record.filter((r) => !typed.names.some((n) => r === n || r.endsWith(` ${n}`)));
  const firstDiffers = typed.names[0] !== record[0] && !record[0].endsWith(` ${typed.names[0]}`);
  return { notOnRecord, leftOut: leftOut.slice(0, 10), firstDiffers, typed: typed.names.length, onIndex: record.length };
}

/** One line for the result card, or '' when the names agree. */
export function authorLine(cmp) {
  if (!cmp) return '';
  const parts = [];
  if (cmp.firstDiffers) parts.push('the first author differs from the index record');
  if (cmp.notOnRecord.length) parts.push(`not on the index record: ${cmp.notOnRecord.join(', ')}`);
  if (cmp.leftOut.length) parts.push(`on the record but not in your reference: ${cmp.leftOut.join(', ')}`);
  return parts.length ? `Authors: ${parts.join('; ')}.` : '';
}

/** The whole check as a JSON audit. The typed list is kept exactly as written. */
export function auditJson(results = [], { at = new Date().toISOString(), counts = {} } = {}) {
  return JSON.stringify({
    tool: 'Easy Medical Research reference check',
    checkedAt: at,
    note: 'Unverified is not the same as fabricated, and a matching record does not prove the reference supports the sentence that cites it.',
    counts,
    references: results.map((r) => ({
      number: r.number,
      typed: r.raw,
      state: r.state,
      fields: (r.fields || []).map((f) => ({ name: f.name, typed: f.draft, index: f.index, result: f.result })),
      authors: authorCompare(r.raw, r.record?.authors) || null,
      record: r.record ? { title: r.record.title || '', journal: r.record.journal || '', year: r.record.year || null, doi: r.record.doi || '', source: r.index || '' } : null,
      checkedAt: r.checkedAt || null,
    })),
  }, null, 2);
}

/**
 * The same audit as one tab-separated table: a header line, then one row per
 * reference, so it opens in Excel, Numbers, Sheets or R without importing
 * anything. A tab or a line break inside a reference would break the columns,
 * so those become spaces; nothing else is rewritten.
 */
export const AUDIT_TSV_COLUMNS = [
  'number', 'state', 'typed', 'title', 'journal', 'year', 'doi', 'index', 'authors', 'checkedAt',
];

const cell = (v) => String(v === null || v === undefined ? '' : v).replace(/[\t\r\n]+/g, ' ').trim();

export function auditTsv(results = []) {
  const rows = [AUDIT_TSV_COLUMNS.join('\t')];
  results.forEach((r) => {
    const cmp = authorCompare(r.raw, r.record?.authors);
    rows.push([
      r.number,
      r.state,
      r.raw,
      r.record?.title || '',
      r.record?.journal || '',
      r.record?.year || '',
      r.record?.doi || '',
      r.index || '',
      cmp ? authorLine(cmp) : '',
      r.checkedAt || '',
    ].map(cell).join('\t'));
  });
  return `${rows.join('\n')}\n`;
}
