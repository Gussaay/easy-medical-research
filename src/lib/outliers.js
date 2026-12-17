// Guided outlier handling (waiting list, 17 Dec). Values beyond 1.5×IQR are
// listed one by one; the researcher decides what each one is, with a reason,
// and the decision log and both analyses (with and without) go in the report.
// Nothing is deleted from the data file, and a real extreme is never dropped
// without a reason recorded.
import { describe } from './stats.js';

export const KINDS = {
  error: ['Impossible or a data-entry error: leave out of the primary analysis', 'مستحيلة أو خطأ إدخال: تُستبعد من التحليل الأساسي'],
  query: ['Unsure: query the source or centre, kept until answered', 'غير متأكد: راجع المصدر أو المركز، وتبقى حتى يأتي الرد'],
  real: ['A real extreme value: kept', 'قيمة متطرفة حقيقية: تبقى'],
};

const num = (v) => (v === '' || v === null || v === undefined ? NaN : Number(v));

/** The values of one variable beyond the 1.5×IQR fences, with their row numbers (1-based). */
export function outliersOf(dataset, name) {
  const vals = (dataset?.records || []).map((r) => num(r.values?.[name]));
  const present = vals.filter(Number.isFinite);
  if (present.length < 8) return { enough: false, n: present.length, items: [] };
  const d = describe(present);
  const lo = d.q1 - 1.5 * d.iqr;
  const hi = d.q3 + 1.5 * d.iqr;
  const items = [];
  vals.forEach((v, i) => { if (Number.isFinite(v) && (v < lo || v > hi)) items.push({ row: i + 1, value: v, side: v < lo ? 'low' : 'high' }); });
  return { enough: true, n: present.length, lo, hi, q1: d.q1, q3: d.q3, items };
}

const summary = (xs) => {
  const d = describe(xs);
  return d ? { n: d.n ?? xs.length, mean: d.mean, sd: d.sd, median: d.median } : { n: 0, mean: null, sd: null, median: null };
};

/**
 * Three summaries of the variable: all values; the primary analysis (values
 * judged errors left out); and the sensitivity analysis the other way
 * (every flagged value left out).
 */
export function sensitivity(dataset, name, decisions = {}) {
  const vals = (dataset?.records || []).map((r, i) => ({ row: i + 1, v: num(r.values?.[name]) })).filter((x) => Number.isFinite(x.v));
  const flagged = new Set(outliersOf(dataset, name).items.map((x) => x.row));
  const errors = new Set(Object.entries(decisions).filter(([, d]) => d?.kind === 'error').map(([row]) => Number(row)));
  return {
    all: summary(vals.map((x) => x.v)),
    primary: summary(vals.filter((x) => !errors.has(x.row)).map((x) => x.v)),
    withoutFlagged: summary(vals.filter((x) => !flagged.has(x.row)).map((x) => x.v)),
    leftOut: errors.size,
  };
}

const f = (x) => (x === null || x === undefined || Number.isNaN(x) ? '—' : Number(x).toFixed(2));

/** The decision log and both analyses, as Markdown for the report. */
export function outlierReport(dataset, name, label, decisions = {}) {
  const o = outliersOf(dataset, name);
  const s = sensitivity(dataset, name, decisions);
  const lines = [
    `## Outliers in ${label}`, '',
    o.enough ? `Fences (1.5×IQR): below ${f(o.lo)} or above ${f(o.hi)}. ${o.items.length} value${o.items.length === 1 ? '' : 's'} flagged out of ${o.n}.` : `Too few values (${o.n}) to judge outliers.`, '',
    '| Row | Value | Decision | Reason |', '|---|---|---|---|',
    ...o.items.map((x) => {
      const d = decisions[x.row];
      return `| ${x.row} | ${x.value} | ${d?.kind ? KINDS[d.kind][0] : 'Not yet decided'} | ${String(d?.reason || '').replace(/\|/g, '/')} |`;
    }),
    '', '| Analysis | n | Mean | SD | Median |', '|---|---|---|---|---|',
    `| All values | ${s.all.n} | ${f(s.all.mean)} | ${f(s.all.sd)} | ${f(s.all.median)} |`,
    `| Primary (errors left out) | ${s.primary.n} | ${f(s.primary.mean)} | ${f(s.primary.sd)} | ${f(s.primary.median)} |`,
    `| Sensitivity (all flagged left out) | ${s.withoutFlagged.n} | ${f(s.withoutFlagged.mean)} | ${f(s.withoutFlagged.sd)} | ${f(s.withoutFlagged.median)} |`,
    '', 'No value was deleted from the data file. Real extreme values were kept.',
  ];
  return lines.join('\n');
}
