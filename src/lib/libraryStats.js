// The research library's status, for Admin > Library (Dr Qusay, 21 Dec 2026:
// "a page to know the state of the library at any time: number of papers, type
// of papers, topics, and the number of vectors").
//
// Firestore must stay in the free tier, so the page never walks `passages` or
// `papers`. A CI job (scripts/library-stats.mjs) reads the library bundle that was
// loaded (no Firestore reads), runs summarizeLibrary() below, and writes one small
// document, libraryStats/{library}. The page reads that one document: one read.

const bump = (m, k, by = 1) => m.set(k, (m.get(k) || 0) + by);
const rows = (m, top = Infinity) => [...m.entries()]
  .map(([k, n]) => ({ k: String(k), n }))
  .sort((a, b) => b.n - a.n || a.k.localeCompare(b.k))
  .slice(0, top);

/**
 * papers: the bundle's papers.json `papers`; passages: its passages.jsonl rows.
 * helpers: { topicsOf(paper) -> string[], evidenceType(pubTypes, title) -> string }
 * index: the local index manifest (localvec.json), when there is one.
 * Every number is counted from these inputs; nothing is estimated.
 */
export function summarizeLibrary({ library, papers = [], passages = [], helpers = {}, index = null, live = null, source = {} }) {
  const topicsOf = helpers.topicsOf || ((p) => (p.topic ? [p.topic] : []));
  const evidenceOf = helpers.evidenceType || ((p) => p.evidence || 'other');

  const topicPapers = new Map(); const topicPassages = new Map();
  const sourceClass = new Map(); const evidence = new Map(); const years = new Map();
  const licence = new Map(); const journals = new Map(); const sections = new Map();
  const kind = new Map();
  const topicByPaper = new Map(); const journalName = new Map();
  let servablePapers = 0; let abstractOnly = 0; let retracted = 0; let fullText = 0;

  for (const p of papers) {
    const ts = topicsOf(p);
    topicByPaper.set(p.id, ts);
    for (const t of (ts.length ? ts : ['none'])) bump(topicPapers, t);
    bump(sourceClass, p.sourceClass || 'UNCLASSIFIED');
    bump(evidence, p.register ? 'guideline' : evidenceOf(p.pubTypes || [], p.title || ''));
    const y = Number(p.year) || Number(String(p.effectiveDate || '').slice(0, 4)) || 0;
    bump(years, y || 'unknown');
    bump(licence, p.licence || 'unknown');
    bump(kind, p.register ? 'register' : 'journal');
    if (!p.register && p.journal) {
      // "PLOS One" and "PLoS ONE" are one journal: count by a folded name, show the first spelling
      const name = String(p.journal).replace(/\s+/g, ' ').trim();
      const key = name.toLowerCase();
      if (!journalName.has(key)) journalName.set(key, name);
      bump(journals, journalName.get(key));
    }
    if (p.servable !== false) servablePapers += 1;
    if (p.abstractOnly) abstractOnly += 1; else fullText += 1;
    if (p.retracted) retracted += 1;
  }

  let servablePassages = 0; let words = 0;
  for (const r of passages) {
    bump(sections, r.sectionType || r.section || 'other');
    if (r.servable !== false) servablePassages += 1;
    words += Number(r.words) || String(r.text || '').split(/\s+/).filter(Boolean).length;
    const ts = topicByPaper.get(r.paperId) || (r.topic ? [r.topic] : []);
    for (const t of (ts.length ? ts : ['none'])) bump(topicPassages, t);
  }

  const yearRows = [...years.entries()]
    .map(([k, n]) => ({ k: String(k), n }))
    .sort((a, b) => (a.k === 'unknown') - (b.k === 'unknown') || Number(a.k) - Number(b.k));
  const known = yearRows.filter((r) => r.k !== 'unknown').map((r) => Number(r.k));

  return {
    library,
    builtAt: new Date().toISOString(),
    source,
    totals: {
      papers: papers.length,
      passages: passages.length,
      vectors: index ? Number(index.count) || 0 : null,
      vectorModel: index?.model || null,
      vectorDims: index?.dims || null,
      vectorQuant: index?.quant || null,
      indexBuilt: index?.built || null,
      servablePapers,
      servablePassages,
      fullText,
      abstractOnly,
      retracted,
      words,
      journals: journals.size,
      yearFrom: known.length ? Math.min(...known) : null,
      yearTo: known.length ? Math.max(...known) : null,
    },
    live: live || null,
    topics: rows(topicPapers).map((r) => ({ ...r, passages: topicPassages.get(r.k) || 0 })),
    kind: rows(kind),
    sourceClass: rows(sourceClass),
    evidence: rows(evidence),
    years: yearRows,
    licence: rows(licence),
    sections: rows(sections, 12),
    journals: rows(journals, 15),
  };
}

// Labels for the page. A key with no label is shown as it is stored.
export const TOPIC_LABELS = {
  'pneumonia-ari': ['Pneumonia and respiratory infection', 'الالتهاب الرئوي والتهابات الجهاز التنفسي'],
  'nutrition-growth': ['Nutrition and growth', 'التغذية والنمو'],
  imnci: ['IMNCI', 'العلاج المتكامل لأمراض الطفولة'],
  none: ['No topic', 'بلا موضوع'],
};
export const SOURCE_LABELS = {
  GUIDELINE: ['Guideline', 'دليل إرشادي'],
  POLICY: ['Policy', 'سياسة'],
  SYSTEMATIC_REVIEW: ['Systematic review', 'مراجعة منهجية'],
  PRIMARY_STUDY: ['Primary study', 'دراسة أولية'],
  OTHER: ['Other', 'أخرى'],
  UNCLASSIFIED: ['Not classified', 'غير مصنّف'],
};
export const EVIDENCE_LABELS = {
  'systematic-review': ['Systematic review / meta-analysis', 'مراجعة منهجية / تحليل تجميعي'],
  guideline: ['Guideline / consensus', 'دليل / إجماع'],
  rct: ['Randomised trial', 'تجربة عشوائية'],
  observational: ['Observational study', 'دراسة رصدية'],
  other: ['Other', 'أخرى'],
};
export const KIND_LABELS = {
  journal: ['Journal articles', 'مقالات علمية'],
  register: ['Guidelines from issuing bodies', 'أدلة من جهات رسمية'],
};

export function labelOf(map, key, arabic) {
  const l = map[key];
  return l ? l[arabic ? 1 : 0] : key;
}

/** Years grouped by five, so a 40-year spread fits on a phone. */
export function yearBands(years = [], width = 5) {
  const out = new Map();
  for (const { k, n } of years) {
    if (k === 'unknown') { bump(out, 'unknown', n); continue; }
    const y = Number(k); const from = y - (y % width);
    bump(out, `${from}–${from + width - 1}`, n);
  }
  return [...out.entries()].map(([k, n]) => ({ k, n }));
}

/** What the page should warn about: the bundle and the live record disagreeing. */
export function mismatches(stats) {
  const out = [];
  const t = stats?.totals || {}; const live = stats?.live;
  if (live && Number.isFinite(live.papers) && live.papers !== t.papers) out.push({ field: 'papers', bundle: t.papers, live: live.papers });
  if (live && Number.isFinite(live.passages) && live.passages !== t.passages) out.push({ field: 'passages', bundle: t.passages, live: live.passages });
  if (Number.isFinite(t.vectors) && t.vectors !== t.passages) out.push({ field: 'vectors', bundle: t.passages, live: t.vectors });
  return out;
}
