// One literature pipeline: harvest from several databases, remove
// duplicates, screen against the researcher's own criteria (the AI
// suggests, the researcher decides), count everything for the PRISMA flow
// diagram, and write the literature review only from the papers that were
// kept, with every sentence tied to a paper and checked against its words.
// Pure: no network, no AI and no storage here, so it can all be tested.
import { bibtex, formatReference } from './citations.js';
import { findQuote, isNotStated } from './reading.js';

export const SOURCES = [
  { id: 'pubmed', name: 'PubMed', ar: 'PubMed' },
  { id: 'europepmc', name: 'Europe PMC', ar: 'Europe PMC' },
  { id: 'openalex', name: 'OpenAlex', ar: 'OpenAlex' },
  { id: 's2', name: 'Semantic Scholar', ar: 'Semantic Scholar' },
  { id: 'pubmed_ar', name: 'PubMed (Arabic-language)', ar: 'PubMed (بالعربية)', arabic: true },
  { id: 'europepmc_ar', name: 'Europe PMC (Arabic-language)', ar: 'Europe PMC (بالعربية)', arabic: true },
  { id: 'openalex_ar', name: 'OpenAlex (Arabic-language)', ar: 'OpenAlex (بالعربية)', arabic: true },
  { id: 'import', name: 'Imported from my own search', ar: 'مستورد من بحثي' },
];
export const sourceName = (id, arabic = false) => {
  const s = SOURCES.find((x) => x.id === id);
  return s ? (arabic ? s.ar : s.name) : id;
};

/** Arabic databases with no open search to connect to: the app links to them and gives the search words. */
export const ARABIC_SITES = [
  { id: 'asjp', name: 'ASJP (Algerian Scientific Journal Platform)', ar: 'المنصة الجزائرية للمجلات العلمية ASJP', url: 'https://asjp.cerist.dz/', access: 'open' },
  { id: 'shamaa', name: 'Shamaa (education research)', ar: 'شمعة (البحوث التربوية)', url: 'https://search.shamaa.org/', access: 'open' },
  { id: 'emarefa', name: 'e-Marefa', ar: 'معرفة e-Marefa', url: 'https://www.emarefa.net', access: 'subscription' },
  { id: 'mandumah', name: 'Dar Almandumah', ar: 'دار المنظومة', url: 'https://search.mandumah.com/', access: 'subscription' },
  { id: 'ekb', name: 'Egyptian Knowledge Bank', ar: 'بنك المعرفة المصري', url: 'https://www.ekb.eg', access: 'egypt' },
];

// ---------- duplicates ----------

export const normDoi = (d) => String(d || '').trim().toLowerCase().replace(/^https?:\/\/(dx\.)?doi\.org\//, '').replace(/^doi:\s*/, '');
export const normTitle = (t) => String(t || '').toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/<[^>]+>/g, '').replace(/[^\p{L}\p{N}]+/gu, '');

/** The fields kept for each record (the abstract is kept apart, on the device). */
export function compact(p, sourceId) {
  return {
    id: '',
    title: String(p.title || '').replace(/<[^>]+>/g, '').trim(),
    authors: (p.authors || []).slice(0, 12).map((a) => ({ family: a.family || '', given: a.given || '' })).filter((a) => a.family),
    year: Number(p.year) || null,
    journal: p.journal || '',
    volume: p.volume || '', issue: p.issue || '', pages: p.pages || '',
    doi: normDoi(p.doi),
    pmid: String(p.pmid || '').replace(/\D/g, ''),
    pmcid: String(p.pmcid || '').toUpperCase(),
    oaPdf: p.oaPdf || '',
    oaUrl: p.oaUrl || '',
    lang: p.lang || (String(sourceId).endsWith('_ar') || /[\u0600-\u06FF]/.test(String(p.title || '')) ? 'ar' : ''),
    sources: [sourceId],
  };
}

const idFor = (r) => (r.doi ? `doi:${r.doi}` : r.pmid ? `pmid:${r.pmid}` : `t:${normTitle(r.title).slice(0, 60)}:${r.year || ''}`);

/**
 * Merges the lists from each database into one list without duplicates.
 * A record matches another by DOI, by PubMed ID, or by the same title (and
 * year, when both have one). Returns { records, abstracts, bySource, identified, duplicates }.
 */
export function dedupe(lists, seed = null) {
  const records = (seed?.records || []).map((r) => ({ ...r, sources: [...(r.sources || [])], authors: [...(r.authors || [])] }));
  const abstracts = { ...(seed?.abstracts || {}) };
  const byDoi = new Map();
  const byPmid = new Map();
  const byTitle = new Map();
  for (const r of records) {
    if (r.doi) byDoi.set(r.doi, r);
    if (r.pmid) byPmid.set(r.pmid, r);
    const t = normTitle(r.title);
    if (t.length > 20) byTitle.set(t, [...(byTitle.get(t) || []), r]);
  }
  const bySource = { ...(seed?.bySource || {}) };
  let identified = seed?.identified || 0;
  const fresh = new Set();
  for (const [sourceId, list] of Object.entries(lists)) {
    bySource[sourceId] = (bySource[sourceId] || 0) + (list || []).length;
    for (const raw of list || []) {
      identified += 1;
      const r = compact(raw, sourceId);
      if (!r.title) continue;
      const t = normTitle(r.title);
      const hit = (r.doi && byDoi.get(r.doi)) || (r.pmid && byPmid.get(r.pmid))
        || (t.length > 20 && byTitle.get(t)?.find((x) => !x.year || !r.year || Math.abs(x.year - r.year) <= 1));
      if (hit) {
        if (!hit.sources.includes(sourceId)) hit.sources.push(sourceId);
        for (const k of ['doi', 'pmid', 'pmcid', 'journal', 'volume', 'issue', 'pages', 'oaPdf', 'oaUrl', 'lang']) if (!hit[k] && r[k]) hit[k] = r[k];
        if (!hit.year && r.year) hit.year = r.year;
        if (hit.authors.length < r.authors.length) hit.authors = r.authors;
        if (r.doi) byDoi.set(r.doi, hit);
        if (r.pmid) byPmid.set(r.pmid, hit);
        const abs = String(raw.abstract || '');
        if (abs.length > (abstracts[hit.id] || '').length) abstracts[hit.id] = abs.slice(0, 4000);
        continue;
      }
      r.id = idFor(r);
      fresh.add(r);
      records.push(r);
      if (r.doi) byDoi.set(r.doi, r);
      if (r.pmid) byPmid.set(r.pmid, r);
      if (t.length > 20) byTitle.set(t, [...(byTitle.get(t) || []), r]);
      if (raw.abstract) abstracts[r.id] = String(raw.abstract).slice(0, 4000);
    }
  }
  // Two records that took the same id (rare) keep apart.
  const seen = new Map();
  for (const r of records) {
    let n = seen.get(r.id) || 0;
    seen.set(r.id, n + 1);
    if (n && fresh.has(r)) {
      while (seen.has(`${r.id}~${n}`)) n += 1;
      const old = r.id;
      r.id = `${old}~${n}`;
      seen.set(r.id, 1);
      if (abstracts[old] && !records.some((x) => x !== r && x.id === old && abstracts[old])) { abstracts[r.id] = abstracts[old]; }
    }
  }
  return { records, abstracts, bySource, identified, duplicates: identified - records.length };
}

// ---------- export ----------

export function toBib(records) { return records.map(bibtex).join('\n\n'); }

export function toRis(records, abstracts = {}) {
  return records.map((r) => [
    'TY  - JOUR',
    ...r.authors.map((a) => `AU  - ${a.family}${a.given ? `, ${a.given}` : ''}`),
    `TI  - ${r.title}`,
    r.journal && `JO  - ${r.journal}`,
    r.year && `PY  - ${r.year}`,
    r.volume && `VL  - ${r.volume}`,
    r.issue && `IS  - ${r.issue}`,
    r.pages && `SP  - ${r.pages}`,
    r.doi && `DO  - ${r.doi}`,
    r.pmid && `AN  - ${r.pmid}`,
    abstracts[r.id] && `AB  - ${String(abstracts[r.id]).replace(/\s+/g, ' ')}`,
    'ER  - ',
  ].filter(Boolean).join('\r\n')).join('\r\n\r\n');
}

const esc = (v) => {
  const s = String(v ?? '');
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
export function toCsvRecords(records, { abstracts = {}, screen = {}, oa = {} } = {}) {
  const head = ['Title', 'Authors', 'Year', 'Journal', 'DOI', 'PMID', 'Found in', 'Decision', 'Reason', 'Open PDF', 'Abstract'];
  const rows = records.map((r) => [
    r.title, r.authors.map((a) => `${a.family} ${a.given}`.trim()).join('; '), r.year || '', r.journal, r.doi, r.pmid,
    r.sources.map((s) => sourceName(s)).join('; '),
    screen[r.id]?.decision || '', screen[r.id]?.reason || '', oa[r.id]?.status || '', abstracts[r.id] || '',
  ]);
  return `﻿${[head, ...rows].map((row) => row.map(esc).join(',')).join('\r\n')}`;
}

// ---------- screening ----------

export function screenPrompt({ topic, include, exclude, records, abstracts, language = 'English', abstractLimit = 1400 }) {
  return `You are helping screen records for a literature review on: ${topic}
Inclusion criteria: ${include || 'not given'}
Exclusion criteria: ${exclude || 'not given'}

For each record decide from its title and abstract only: "include" (meets the inclusion criteria and none of the exclusion criteria), "exclude" (clearly fails one), or "unsure" (not enough information). Never guess beyond the text. Give the reason in under 15 words in ${language}, naming the criterion.

Reply with JSON only:
{"d":[{"n":1,"s":"include","r":"reason"}]}

${records.map((r, i) => `--- R${i + 1} ---\nTitle: ${r.title}\nYear: ${r.year || 'not stated'}\nAbstract: ${(abstracts[r.id] || '(no abstract)').slice(0, abstractLimit)}`).join('\n\n')}`;
}

export function screenFromReply(reply, records) {
  const list = Array.isArray(reply?.d) ? reply.d : [];
  const out = {};
  records.forEach((r, i) => {
    const got = list.find((x) => Number(x?.n) === i + 1) || list[i];
    const s = String(got?.s || '').toLowerCase();
    out[r.id] = { ai: ['include', 'exclude', 'unsure'].includes(s) ? s : 'unsure', reason: String(got?.r || '').slice(0, 160) };
  });
  return out;
}

// ---------- PRISMA ----------

/** The PRISMA 2020 counts from the pipeline as it stands. */
export function prismaCounts(p) {
  const recs = p.records || [];
  const screen = p.screen || {};
  const oa = p.oa || {};
  const decided = recs.filter((r) => screen[r.id]?.decision);
  const included = recs.filter((r) => screen[r.id]?.decision === 'include');
  const retrieved = included.filter((r) => ['pdf', 'text'].includes(oa[r.id]?.status) || screen[r.id]?.fullText);
  const fullExcluded = included.filter((r) => screen[r.id]?.fullText === 'exclude');
  const reasons = {};
  for (const r of recs.filter((x) => screen[x.id]?.decision === 'exclude')) {
    const why = String(screen[r.id]?.reason || 'No reason given').slice(0, 60);
    reasons[why] = (reasons[why] || 0) + 1;
  }
  const fullReasons = {};
  for (const r of fullExcluded) {
    const why = String(screen[r.id]?.fullReason || 'No reason given').slice(0, 60);
    fullReasons[why] = (fullReasons[why] || 0) + 1;
  }
  return {
    bySource: p.bySource || {},
    identified: p.identified || 0,
    duplicates: p.duplicates || 0,
    screened: decided.length,
    notScreened: recs.length - decided.length,
    excludedScreen: decided.length - included.length,
    sought: included.length,
    notRetrieved: included.length - retrieved.length,
    assessed: retrieved.length,
    excludedFull: fullExcluded.length,
    included: included.length - fullExcluded.length,
    reasons,
    fullReasons,
  };
}

const xml = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** A PRISMA 2020 flow diagram as SVG (text in English or Arabic). */
export function prismaSvg(c, { arabic = false } = {}) {
  const L = (en, ar) => (arabic ? ar : en);
  const W = 760;
  const box = (x, y, w, h, lines, fill = '#ffffff') => {
    const text = lines.map((t, i) => `<text x="${x + (arabic ? w - 12 : 12)}" y="${y + 24 + i * 19}" font-size="${i ? 13 : 14}" ${i ? '' : 'font-weight="700"'} text-anchor="${arabic ? 'end' : 'start'}" fill="#12294A">${xml(t)}</text>`).join('');
    return `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="8" fill="${fill}" stroke="#233A8C" stroke-width="1.5"/>${text}`;
  };
  const arrow = (x1, y1, x2, y2) => `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="#233A8C" stroke-width="1.5" marker-end="url(#a)"/>`;
  const srcLines = Object.entries(c.bySource).map(([k, n]) => `${sourceName(k, arabic)}: ${n}`);
  const topReasons = Object.entries(c.reasons).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([r, n]) => `${r.slice(0, 40)}: ${n}`);
  const fullReasons = Object.entries(c.fullReasons).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([r, n]) => `${r.slice(0, 40)}: ${n}`);
  const lx = arabic ? 400 : 40; const rx = arabic ? 40 : 440; const lw = 320; const rw = 280;
  const idH = 46 + srcLines.length * 19;
  const y1 = 40; const y2 = y1 + idH + 40; const y3 = y2 + 110; const y4 = y3 + 110; const y5 = y4 + 120;
  const parts = [
    box(lx, y1, lw, idH, [L(`Records identified: ${c.identified}`, `السجلات المحددة: ${c.identified}`), ...srcLines], '#eef2fb'),
    box(rx, y1, rw, 66, [L('Removed before screening', 'أزيلت قبل الفرز'), L(`Duplicates: ${c.duplicates}`, `المكررات: ${c.duplicates}`)]),
    box(lx, y2, lw, 66, [L(`Records screened: ${c.screened}`, `السجلات المفروزة: ${c.screened}`), c.notScreened ? L(`Not screened yet: ${c.notScreened}`, `لم تُفرز بعد: ${c.notScreened}`) : '']),
    box(rx, y2, rw, 46 + topReasons.length * 19, [L(`Records excluded: ${c.excludedScreen}`, `السجلات المستبعدة: ${c.excludedScreen}`), ...topReasons]),
    box(lx, y3, lw, 46, [L(`Reports sought for retrieval: ${c.sought}`, `التقارير المطلوب جلبها: ${c.sought}`)]),
    box(rx, y3, rw, 66, [L(`Reports not retrieved: ${c.notRetrieved}`, `تقارير لم تُجلب: ${c.notRetrieved}`), L('No open copy found', 'لا توجد نسخة مفتوحة')]),
    box(lx, y4, lw, 46, [L(`Reports assessed for eligibility: ${c.assessed}`, `تقارير قُيّمت للأهلية: ${c.assessed}`)]),
    box(rx, y4, rw, 46 + fullReasons.length * 19, [L(`Reports excluded: ${c.excludedFull}`, `تقارير مستبعدة: ${c.excludedFull}`), ...fullReasons]),
    box(lx, y5, lw, 46, [L(`Studies included in review: ${c.included}`, `الدراسات المشمولة في المراجعة: ${c.included}`)], '#e7f6ec'),
  ];
  const mid = lx + lw / 2;
  const side = (y) => (arabic ? arrow(lx, y, rx + rw, y) : arrow(lx + lw, y, rx, y));
  const arrows = [
    arrow(mid, y1 + idH, mid, y2), side(y1 + 33),
    arrow(mid, y2 + 66, mid, y3), side(y2 + 33),
    arrow(mid, y3 + 46, mid, y4), side(y3 + 23),
    arrow(mid, y4 + 46, mid, y5), side(y4 + 23),
  ];
  const H = y5 + 46 + 30;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" font-family="Arial, Tahoma, sans-serif"${arabic ? ' direction="rtl"' : ''}><defs><marker id="a" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0 0L10 5L0 10z" fill="#233A8C"/></marker></defs><rect width="100%" height="100%" fill="#ffffff"/>${parts.join('')}${arrows.join('')}<text x="${W / 2}" y="22" text-anchor="middle" font-size="15" font-weight="700" fill="#12294A">${xml(L('PRISMA 2020 flow diagram', 'مخطط تدفق PRISMA 2020'))}</text></svg>`;
}

/** The counts in the shape the PRISMA tab of Meta-analysis keeps. */
export const prismaForMeta = (c) => ({
  databases: c.identified, registers: 0, other: 0, duplicates: c.duplicates, screened: c.screened,
  excludedScreen: c.excludedScreen, sought: c.sought, notRetrieved: c.notRetrieved, assessed: c.assessed,
  excludedFull: c.excludedFull, included: c.included,
});

// ---------- literature review from the kept papers only ----------

/** Only papers with a DOI or a PubMed ID can be cited. */
export const citable = (r) => Boolean(normDoi(r.doi) || String(r.pmid || '').replace(/\D/g, ''));

export function reviewPrompt({ topic, sources, language = 'English', words = 700, kind = 'chapter' }) {
  return `Write the ${kind === 'proposal' ? 'literature review section of a research proposal' : 'literature review chapter'} on: ${topic}
Use ONLY the numbered papers below. Never use outside knowledge, never invent a paper, a number or a finding.
Write in ${language}, about ${words} words, organised by theme (not one paragraph per paper): what is known, where findings agree and differ, and the gap that remains.

Every sentence that states a finding or fact must cite one to three papers, each with:
"n" (the paper number), "q" (the exact words copied from that paper that support the sentence, under 30 words, copied character for character), and "p" (the page from "--- Page N ---" markers when the paper has them, else null).
Linking sentences that state no finding may have no source. Separate a cited factual finding from your research-gap inference into two sentences. Cite the finding; qualify the gap as limited to these papers or the evidence actually supplied, never claim no study exists from a restricted set or abstract alone.

Reply with JSON only:
{"sections":[{"h":"theme heading","s":[{"t":"sentence","src":[{"n":1,"q":"exact words","p":null}]}]}]}

${sources.map((s, i) => `--- P${i + 1} · ${s.cite} · ${s.title} ---\n${s.text}`).join('\n\n')}`;
}

/** Checks every citation of every sentence. Returns sections of sentences, each { text, cites: [{ n, page, check }], supported, needs }. */
export function reviewFromReply(reply, sources) {
  const sections = (Array.isArray(reply?.sections) ? reply.sections : []).map((sec) => ({
    heading: String(sec?.h || '').trim(),
    sentences: (Array.isArray(sec?.s) ? sec.s : []).map((s) => {
      const cites = (Array.isArray(s?.src) ? s.src : []).slice(0, 3).map((c) => {
        const src = sources[Number(c?.n) - 1];
        if (!src) return null;
        const hit = findQuote(String(c?.q || ''), src.pages, Number(c?.p) || null);
        return { n: Number(c.n), key: src.key, page: hit.page, quote: String(c?.q || '').slice(0, 300), check: hit.found ? 'found' : 'not-found' };
      }).filter(Boolean);
      const text = String(s?.t || '').trim();
      const named = Array.isArray(s?.src) && s.src.length > 0;
      return { text, cites, supported: cites.some((c) => c.check === 'found'), needs: named || Boolean(cites.length) || /\d/.test(text) };
    }).filter((s) => s.text && !isNotStated(s.text)),
  })).filter((sec) => sec.sentences.length);
  return { sections };
}

/**
 * The review as text, with Vancouver numbers in order of first citation and
 * a reference list of the papers cited. Sentences whose source was not found
 * are left out when dropUnsupported is set, and counted.
 */
export function reviewText(review, sources, { dropUnsupported = true, style = 'vancouver' } = {}) {
  const order = [];
  const num = (n) => { if (!order.includes(n)) order.push(n); return order.indexOf(n) + 1; };
  const lines = [];
  let dropped = 0;
  for (const sec of review.sections || []) {
    const kept = sec.sentences.filter((s) => !(dropUnsupported && s.needs && !s.supported));
    dropped += sec.sentences.length - kept.length;
    if (!kept.length) continue;
    if (sec.heading) lines.push(`### ${sec.heading}`, '');
    lines.push(kept.map((s) => {
      const nums = [...new Set(s.cites.filter((c) => c.check === 'found' || !dropUnsupported).map((c) => num(c.n)))].sort((a, b) => a - b);
      return nums.length ? `${s.text.replace(/\s*[.]$/, '')} [${nums.join(',')}].` : s.text;
    }).join(' '), '');
  }
  const references = order.map((n) => sources[n - 1]?.record).filter(Boolean);
  const refLines = references.map((r, i) => `${i + 1}. ${formatReference(r, style)}`);
  return { text: lines.join('\n').trim(), references, refLines, dropped };
}
