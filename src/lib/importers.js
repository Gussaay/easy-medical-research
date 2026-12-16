// Bring a Zotero/Mendeley library in: paste BibTeX or RIS export text
// and get normalised papers back. Deliberately forgiving — reference
// managers emit many dialects, and a half-parsed reference the user
// can fix beats a rejected file.

const splitAuthors = (raw = '') =>
  raw
    .split(/\s+and\s+|;/)
    .map((name) => name.trim())
    .filter(Boolean)
    .map((name) => {
      if (name.includes(',')) {
        const [family, given] = name.split(',').map((s) => s.trim());
        return { family, given: given || '' };
      }
      const parts = name.split(/\s+/);
      return parts.length > 1
        ? { family: parts[parts.length - 1], given: parts.slice(0, -1).join(' ') }
        : { family: parts[0], given: '' };
    });

const base = (fields) => ({
  id: `import-${Math.random().toString(36).slice(2, 10)}`,
  title: '', authors: [], year: null, journal: '', volume: '', issue: '',
  pages: '', doi: '', pmid: '', abstract: '', citations: null, types: [],
  url: '', source: 'Imported',
  ...fields,
});

export function parseBibtex(text) {
  const papers = [];
  const entries = text.split(/@\w+\s*\{/).slice(1);
  for (const entry of entries) {
    const field = (name) => {
      const m = entry.match(new RegExp(`${name}\\s*=\\s*\\{([\\s\\S]*?)\\}\\s*[,\\n}]`, 'i'))
        || entry.match(new RegExp(`${name}\\s*=\\s*"([^"]*)"`, 'i'));
      return m ? m[1].replace(/[{}]/g, '').replace(/\s+/g, ' ').trim() : '';
    };
    const title = field('title');
    if (!title) continue;
    papers.push(base({
      title,
      authors: splitAuthors(field('author')),
      year: Number(field('year')) || null,
      journal: field('journal') || field('booktitle'),
      volume: field('volume'),
      issue: field('number'),
      pages: field('pages').replace(/--/g, '-'),
      doi: field('doi'),
      pmid: field('pmid'),
      abstract: field('abstract'),
      url: field('url'),
    }));
  }
  return papers;
}

export function parseRis(text) {
  const papers = [];
  for (const block of text.split(/\nER\s*-/)) {
    const get = (tag) => [...block.matchAll(new RegExp(`^${tag}\\s*-\\s*(.+)$`, 'gm'))].map((m) => m[1].trim());
    const title = get('TI')[0] || get('T1')[0] || '';
    if (!title) continue;
    const pages = [get('SP')[0], get('EP')[0]].filter(Boolean).join('-');
    papers.push(base({
      title,
      authors: splitAuthors(get('AU').join(' and ') || get('A1').join(' and ')),
      year: Number((get('PY')[0] || get('Y1')[0] || '').slice(0, 4)) || null,
      journal: get('JO')[0] || get('JF')[0] || get('T2')[0] || '',
      volume: get('VL')[0] || '',
      issue: get('IS')[0] || '',
      pages,
      doi: get('DO')[0] || '',
      abstract: get('AB')[0] || '',
      url: get('UR')[0] || '',
    }));
  }
  return papers;
}

// ── Scopus, Web of Science and PubMed exports (waiting list, Dec 2026) ──
// Each database's own citation count is kept and named, so the number shows
// where it came from, as every count in the app does.

/** Rows of a CSV or tab-separated export, quotes and line breaks inside quotes kept. */
export function parseDelimited(text, delimiter = ',') {
  const rows = [];
  let row = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') { cell += '"'; i += 1; }
      else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"' && cell === '') quoted = true;
    else if (ch === delimiter) { row.push(cell); cell = ''; }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i += 1;
      row.push(cell); cell = '';
      if (row.some((c) => c.trim())) rows.push(row);
      row = [];
    } else cell += ch;
  }
  row.push(cell);
  if (row.some((c) => c.trim())) rows.push(row);
  return rows;
}

// "Smith J., Doe A.B." (older Scopus), "Smith, J.; Doe, A.B." (newer Scopus, Web of Science)
const splitListAuthors = (raw = '') => {
  const text = String(raw).trim();
  if (!text || /^\[no author/i.test(text)) return [];
  const names = text.includes(';') ? text.split(';') : text.split(/(?<=\.),\s+/);
  return names.map((n) => n.trim()).filter(Boolean).map((name) => {
    if (name.includes(',')) {
      const [family, given] = name.split(',').map((x) => x.trim());
      return { family, given: given || '' };
    }
    const parts = name.split(/\s+/);
    const initials = parts.filter((x) => /^([A-Z]\.?-?)+$/.test(x));
    const family = parts.filter((x) => !initials.includes(x)).join(' ') || parts[0];
    return { family, given: initials.join(' ') };
  });
};

const pagesOf = (start, end) => [start, end].map((x) => String(x || '').trim()).filter(Boolean).join('-');
const doiOf = (raw = '') => String(raw).trim().replace(/^https?:\/\/(dx\.)?doi\.org\//i, '').replace(/^doi:\s*/i, '');
const yearOf = (raw = '') => Number(String(raw).match(/\b(19|20)\d{2}\b/)?.[0]) || null;
const countOf = (raw) => (raw === undefined || String(raw).trim() === '' ? null : Number(String(raw).trim()) >= 0 ? Number(String(raw).trim()) : null);

/** Which kind of export a pasted text is: bibtex, ris, wos-text, scopus-csv, wos-tab, pubmed-csv, csv or ''. */
export function importFormat(text = '') {
  const t = String(text).replace(/^\uFEFF/, '').trim();
  if (!t) return '';
  if (/@\w+\s*\{/.test(t)) return 'bibtex';
  if (/^(FN |PT |VR )/m.test(t.slice(0, 200)) && /^ER\s*$/m.test(t)) return 'wos-text';
  const first = t.split(/\r?\n/)[0];
  if (/^TY\s*-/m.test(t)) return 'ris';
  const delimiter = first.split('\t').length > first.split(',').length ? '\t' : ',';
  const head = parseDelimited(first, delimiter)[0]?.map((h) => h.trim().toLowerCase()) || [];
  if (head.includes('pt') && head.includes('ti') && (head.includes('ut') || head.includes('so'))) return 'wos-tab';
  if (head.includes('source title') || head.includes('eid') || head.includes('link') && head.includes('title') && head.includes('cited by')) return 'scopus-csv';
  if (head.includes('pmid') && head.includes('title')) return 'pubmed-csv';
  if (head.includes('title')) return 'csv';
  return 'ris';
}

export const FORMAT_NAMES = {
  bibtex: 'BibTeX', ris: 'RIS', 'wos-text': 'Web of Science', 'wos-tab': 'Web of Science',
  'scopus-csv': 'Scopus', 'pubmed-csv': 'PubMed', csv: 'CSV',
};

/** Scopus, Web of Science (tab-delimited) and PubMed CSV exports, read by their column names. */
export function parseTable(text, format = importFormat(text)) {
  const t = String(text).replace(/^\uFEFF/, '');
  const first = t.trim().split(/\r?\n/)[0];
  const delimiter = first.split('\t').length > first.split(',').length ? '\t' : ',';
  const [header = [], ...rows] = parseDelimited(t.trim(), delimiter);
  const index = Object.fromEntries(header.map((h, i) => [h.trim().toLowerCase(), i]));
  const papers = [];
  for (const row of rows) {
    const col = (...names) => {
      for (const n of names) {
        const i = index[n];
        if (i !== undefined && String(row[i] || '').trim()) return String(row[i]).trim();
      }
      return '';
    };
    if (format === 'wos-tab') {
      const title = col('ti');
      if (!title) continue;
      papers.push(base({
        title, authors: splitListAuthors(col('au')), year: yearOf(col('py')),
        journal: col('so'), volume: col('vl'), issue: col('is'), pages: pagesOf(col('bp'), col('ep')),
        doi: doiOf(col('di')), pmid: col('pm'), abstract: col('ab'),
        citations: countOf(col('tc')), source: 'Web of Science', citationsFrom: 'Web of Science',
      }));
      continue;
    }
    const title = col('title', 'article title', 'document title');
    if (!title) continue;
    const isScopus = format === 'scopus-csv';
    const isPubmed = format === 'pubmed-csv';
    const count = isScopus ? countOf(col('cited by')) : null;
    papers.push(base({
      title,
      authors: splitListAuthors(col('authors', 'author', 'author full names')),
      year: yearOf(col('year', 'publication year', 'py')),
      journal: col('source title', 'journal/book', 'journal', 'source'),
      volume: col('volume'), issue: col('issue'),
      pages: pagesOf(col('page start'), col('page end')) || col('pages'),
      doi: doiOf(col('doi')), pmid: col('pubmed id', 'pmid'),
      abstract: col('abstract'),
      url: isScopus ? '' : col('url', 'link'),
      citations: count,
      ...(count != null ? { citationsFrom: 'Scopus' } : {}),
      source: isScopus ? 'Scopus' : isPubmed ? 'PubMed' : 'Imported',
    }));
  }
  return papers;
}

/** Web of Science "plain text" export: two-letter tags, continuation lines indented, ER ends a record. */
export function parseWosText(text) {
  const papers = [];
  let rec = {};
  let tag = '';
  const flush = () => {
    const get = (k) => (rec[k] || []).join(' ').trim();
    if (get('TI')) {
      papers.push(base({
        title: get('TI'), authors: splitListAuthors((rec.AU || []).join('; ')), year: yearOf(get('PY')),
        journal: get('SO'), volume: get('VL'), issue: get('IS'), pages: pagesOf(get('BP'), get('EP')),
        doi: doiOf(get('DI')), pmid: get('PM'), abstract: get('AB'),
        citations: countOf(get('TC')), source: 'Web of Science', citationsFrom: 'Web of Science',
      }));
    }
    rec = {};
  };
  for (const line of String(text).replace(/^\uFEFF/, '').split(/\r?\n/)) {
    if (/^ER\s*$/.test(line)) { flush(); tag = ''; continue; }
    const m = line.match(/^([A-Z][A-Z0-9])(?: (.*))?$/);
    if (m) { tag = m[1]; (rec[tag] = rec[tag] || []).push((m[2] || '').trim()); }
    else if (tag && /^\s+\S/.test(line)) rec[tag].push(line.trim());
  }
  flush();
  return papers;
}

export function parseImport(text) {
  const trimmed = text.trim();
  if (!trimmed) return [];
  const format = importFormat(trimmed);
  if (format === 'bibtex') return parseBibtex(trimmed);
  if (format === 'wos-text') return parseWosText(trimmed);
  if (format === 'ris') return parseRis(trimmed);
  return parseTable(trimmed, format);
}
