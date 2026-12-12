// A small XML reader for JATS full text (PubMed Central / Europe PMC), with
// no dependencies. It reads well-formed XML into a tree and pulls out the
// parts the library needs: metadata, abstract and body sections.

const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', ndash: '–', mdash: '—', minus: '−', plusmn: '±', le: '≤', ge: '≥', times: '×', micro: 'µ', deg: '°' };

export function decode(s) {
  return s.replace(/&(#x[0-9a-fA-F]+|#\d+|[a-zA-Z]+);/g, (m, e) => {
    if (e[0] === '#') {
      const n = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(n) ? String.fromCodePoint(n) : m;
    }
    return ENT[e] ?? m;
  });
}

function attrsOf(s) {
  const a = {};
  for (const m of s.matchAll(/([\w:.-]+)\s*=\s*("([^"]*)"|'([^']*)')/g)) a[m[1]] = decode(m[3] ?? m[4] ?? '');
  return a;
}

/** XML string -> { tag, attrs, children } tree (children are nodes or strings). */
export function parseXml(xml) {
  const root = { tag: '#root', attrs: {}, children: [] };
  const stack = [root];
  const re = /<!\[CDATA\[([\s\S]*?)\]\]>|<!--[\s\S]*?-->|<\?[\s\S]*?\?>|<!DOCTYPE[^>[]*(\[[\s\S]*?\])?\s*>|<(\/?)([\w:.-]+)((?:\s+[\w:.-]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>/g;
  let last = 0;
  let m;
  while ((m = re.exec(xml))) {
    const top = stack[stack.length - 1];
    if (m.index > last) top.children.push(decode(xml.slice(last, m.index)));
    last = re.lastIndex;
    if (m[1] !== undefined) { top.children.push(m[1]); continue; }
    if (!m[4]) continue; // comment, PI, doctype
    if (m[3] === '/') {
      // close: pop to the matching tag (tolerates small slips)
      for (let i = stack.length - 1; i > 0; i -= 1) {
        if (stack[i].tag === m[4]) { stack.length = i; break; }
      }
      continue;
    }
    const node = { tag: m[4], attrs: attrsOf(m[5] || ''), children: [] };
    top.children.push(node);
    if (m[6] !== '/') stack.push(node);
  }
  if (last < xml.length) stack[stack.length - 1].children.push(decode(xml.slice(last)));
  return root;
}

export function find(node, tag) {
  if (!node || typeof node === 'string') return null;
  for (const c of node.children) {
    if (typeof c === 'string') continue;
    if (c.tag === tag) return c;
    const f = find(c, tag);
    if (f) return f;
  }
  return null;
}

export function findAll(node, tag, out = []) {
  if (!node || typeof node === 'string') return out;
  for (const c of node.children) {
    if (typeof c === 'string') continue;
    if (c.tag === tag) out.push(c);
    findAll(c, tag, out);
  }
  return out;
}

const child = (node, tag) => node?.children?.find((c) => typeof c !== 'string' && c.tag === tag) || null;
const kids = (node, tag) => (node?.children || []).filter((c) => typeof c !== 'string' && c.tag === tag);

// Parts of the text that are not prose a reader would quote.
const SKIP = new Set(['table-wrap', 'table', 'fig', 'disp-formula', 'inline-formula', 'supplementary-material', 'ref-list', 'fn-group', 'ack', 'graphic', 'media', 'alternatives', 'tex-math', 'mml:math', 'math', 'object-id', 'label', 'table-wrap-foot', 'boxed-text']);

/** Plain text of a node: citations and floats dropped, spaces tidied. */
export function text(node) {
  if (node == null) return '';
  if (typeof node === 'string') return node;
  if (SKIP.has(node.tag)) return '';
  if (node.tag === 'xref' && ['bibr', 'fig', 'table', 'supplementary-material', 'fn'].includes(node.attrs['ref-type'])) return '\u0000';
  return node.children.map(text).join('');
}

export function clean(s) {
  return String(s || '')
    // brackets left empty after citations were dropped: "[1,2]" "(3–5)"
    .replace(/[([]\s*(?:\u0000[\s,;–-]*)+[)\]]/g, '')
    .replace(/\u0000(?:[\s,;–-]*\u0000)*/g, '')
    .replace(/\s+/g, ' ')
    .replace(/\s+([,.;:)])/g, '$1')
    .replace(/\(\s+/g, '(')
    .trim();
}

function paragraphs(node, out = []) {
  for (const c of node.children) {
    if (typeof c === 'string') continue;
    if (SKIP.has(c.tag)) continue;
    if (c.tag === 'p') { const t = clean(text(c)); if (t) out.push(t); continue; }
    if (c.tag === 'list') { for (const li of findAll(c, 'list-item')) { const t = clean(text(li)); if (t) out.push(t); } continue; }
    if (c.tag === 'sec' || c.tag === 'title') continue; // handled by sections()
    paragraphs(c, out);
  }
  return out;
}

export function sectionType(title) {
  const t = String(title || '').toLowerCase();
  if (/abstract|summary/.test(t)) return 'abstract';
  if (/introduc|background|rationale/.test(t)) return 'introduction';
  if (/method|design|setting|participant|procedure|statistic|data (collection|analysis)|search strategy|eligib/.test(t)) return 'methods';
  if (/result|finding/.test(t)) return 'results';
  if (/discussion|limitation|strength|comparison with/.test(t)) return 'discussion';
  if (/conclusion|implication|recommendation|key messages|what this (study|paper) adds/.test(t)) return 'conclusion';
  return 'other';
}

function sections(node, trail, out) {
  for (const sec of kids(node, 'sec')) {
    const title = clean(text(child(sec, 'title')));
    const path = [...trail, title].filter(Boolean);
    const paras = paragraphs(sec);
    if (paras.length) out.push({ title: path.join(' > '), type: sectionType(path.join(' ')), paragraphs: paras });
    sections(sec, path, out);
  }
  return out;
}

/** The parts of a JATS article the library keeps. */
export function readArticle(xml) {
  const root = parseXml(xml);
  const article = find(root, 'article') || root;
  const meta = find(article, 'article-meta');
  const journalMeta = find(article, 'journal-meta');
  const ids = {};
  for (const id of kids(meta, 'article-id')) ids[id.attrs['pub-id-type']] = clean(text(id));
  const dates = findAll(meta, 'pub-date');
  const years = dates.map((d) => Number(clean(text(child(d, 'year'))))).filter(Boolean);
  const licence = find(meta, 'license');
  const abstracts = kids(meta, 'abstract').filter((a) => !a.attrs['abstract-type'] || /^(structured|summary)$/.test(a.attrs['abstract-type']));
  const abs = abstracts[0] || null;
  let abstract = [];
  if (abs) {
    const secs = sections(abs, [], []);
    abstract = secs.length ? secs.flatMap((s) => s.paragraphs.map((p) => (s.title ? `${s.title}: ${p}` : p))) : paragraphs(abs);
  }
  const body = find(article, 'body');
  const bodySecs = body ? sections(body, [], []) : [];
  if (body) {
    const loose = paragraphs({ children: body.children.filter((c) => typeof c === 'string' || c.tag !== 'sec') });
    if (loose.length) bodySecs.unshift({ title: '', type: 'other', paragraphs: loose });
  }
  return {
    title: clean(text(find(meta, 'article-title'))),
    journal: clean(text(find(journalMeta, 'journal-title'))),
    year: years.length ? Math.min(...years) : null,
    doi: (ids.doi || '').toLowerCase() || null,
    pmcid: ids.pmcid ? (ids.pmcid.startsWith('PMC') ? ids.pmcid : `PMC${ids.pmcid}`) : (ids.pmc ? `PMC${ids.pmc.replace(/^PMC/, '')}` : null),
    pmid: ids.pmid || null,
    articleType: article.attrs?.['article-type'] || '',
    licenceUrl: licence ? (licence.attrs['xlink:href'] || find(licence, 'ali:license_ref') && clean(text(find(licence, 'ali:license_ref'))) || '') : '',
    licenceText: licence ? clean(text(licence)) : '',
    abstract,
    sections: bodySecs,
  };
}
