// F1 Reference verifier + F2 citation-to-list audit (developer spec
// v1). Five states, field-by-field, never auto-filled. Deterministic
// audit: no model. Pure parts tested; fetch parts fail to
// "could-not-check", never to "verified".

export function parseReferenceList(text) {
  const lines = text.split(/\n/).map((l) => l.trim()).filter(Boolean);
  const entries = [];
  let current = null;
  for (const line of lines) {
    const numbered = line.match(/^\[?(\d{1,3})[\].)]\s+(.*)$/);
    if (numbered) {
      if (current) entries.push(current);
      current = { number: Number(numbered[1]), raw: numbered[2] };
    } else if (current && line.length > 3 && !/^(references|bibliography)$/i.test(line)) {
      // continuation line of previous entry, or unnumbered entry
      if (current.raw.length > 40 && /^[A-Z]/.test(line) && /\b(19|20)\d{2}\b/.test(line)) {
        entries.push(current);
        current = { number: entries.length + 1, raw: line };
      } else {
        current.raw += ` ${line}`;
      }
    } else if (!current && !/^(references|bibliography)$/i.test(line)) {
      current = { number: 1, raw: line };
    }
  }
  if (current) entries.push(current);
  return entries.map((entry) => ({ ...entry, ...extractFields(entry.raw) }));
}

export function extractFields(raw) {
  const doiMatch = raw.match(/10\.\d{4,9}\/[^\s"'<>\]]+/i);
  let doi = doiMatch ? doiMatch[0].replace(/[.,;]+$/, '') : '';
  while (doi.endsWith(')') && (doi.match(/\)/g) || []).length > (doi.match(/\(/g) || []).length) {
    doi = doi.slice(0, -1);
  }
  const yearMatch = raw.match(/\b(19|20)\d{2}\b/);
  const pagesMatch = raw.match(/\b(\d{1,5})\s*[-–]\s*(\d{1,5})\b/);
  return {
    doi: doi.toLowerCase(),
    year: yearMatch ? Number(yearMatch[0]) : null,
    pages: pagesMatch ? `${pagesMatch[1]}-${pagesMatch[2]}` : '',
  };
}

const normalise = (s) => (s || '').toLowerCase().replace(/[^a-z0-9]/g, '');

/** Field-by-field comparison. Returns one of the five states. */
export function compareReference(entry, record) {
  if (!record) return { state: 'no-index-record', fields: [] };
  const fields = [];
  const check = (name, draftValue, indexValue, match) => {
    if (draftValue === null || draftValue === '' || draftValue === undefined) {
      fields.push({ name, draft: '—', index: indexValue ?? '—', result: 'not-in-draft' });
    } else if (indexValue === null || indexValue === '' || indexValue === undefined) {
      fields.push({ name, draft: draftValue, index: '—', result: 'open' });
    } else {
      fields.push({ name, draft: draftValue, index: indexValue, result: match ? 'match' : 'differ' });
    }
  };
  check('Year', entry.year, record.year, entry.year === record.year);
  check('Pages', entry.pages, record.pages,
    normalise(entry.pages) === normalise(record.pages));
  if (entry.titleGuess && record.title) {
    check('Title', entry.titleGuess, record.title,
      normalise(record.title).includes(normalise(entry.titleGuess).slice(0, 40))
      || normalise(entry.titleGuess).includes(normalise(record.title).slice(0, 40)));
  }
  const differs = fields.filter((f) => f.result === 'differ');
  const open = fields.filter((f) => f.result === 'open');
  // A year disagreement alone is "partially verified" (publisher date
  // vs front matter), shown with both values, never auto-filled.
  if (differs.length === 1 && differs[0].name === 'Year' && record.titleMatched) {
    return { state: 'partially-verified', fields };
  }
  if (differs.length) return { state: 'mismatch', fields };
  if (open.length && !fields.some((f) => f.result === 'match')) {
    return { state: 'partially-verified', fields };
  }
  return { state: 'verified', fields };
}

const people = (list) => (list || []).slice(0, 30).map((a) => ({ given: a.given || '', family: a.family || a.name || '' })).filter((a) => a.family);

async function crossrefByDoi(doi) {
  const res = await fetch(
    `https://api.crossref.org/works/${encodeURIComponent(doi)}?mailto=easy-research@example.com`,
  );
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`Crossref ${res.status}`);
  const work = (await res.json()).message;
  return {
    doi: (work.DOI || doi || '').toLowerCase(),
    authors: people(work.author),
    issue: work.issue || '',
    title: (work.title || [])[0] || '',
    year: work.issued?.['date-parts']?.[0]?.[0] || null,
    journal: (work['container-title'] || [])[0] || '',
    volume: work.volume || '',
    pages: work.page || '',
    type: work.type || '',
    titleMatched: true,
    index: 'Crossref',
  };
}

async function crossrefSearch(raw) {
  const res = await fetch(
    `https://api.crossref.org/works?query.bibliographic=${encodeURIComponent(raw.slice(0, 300))}&rows=3&mailto=easy-research@example.com`,
  );
  if (!res.ok) throw new Error(`Crossref ${res.status}`);
  const items = (await res.json()).message?.items || [];
  const best = items[0];
  if (!best || (best.score || 0) < 40) return null;
  return {
    authors: people(best.author),
    issue: best.issue || '',
    title: (best.title || [])[0] || '',
    year: best.issued?.['date-parts']?.[0]?.[0] || null,
    journal: (best['container-title'] || [])[0] || '',
    volume: best.volume || '',
    pages: best.page || '',
    doi: (best.DOI || '').toLowerCase(),
    titleMatched: normalise(raw).includes(normalise((best.title || [])[0]).slice(0, 40)),
    index: 'Crossref (search)',
  };
}

/** Verify one parsed reference. Never throws: failure is a state. */
export async function verifyReference(entry) {
  const checkedAt = new Date().toISOString();
  try {
    const record = entry.doi
      ? await crossrefByDoi(entry.doi)
      : await crossrefSearch(entry.raw);
    if (!record) {
      return { ...entry, state: 'no-index-record', fields: [], checkedAt, index: 'Crossref' };
    }
    const verdict = compareReference(
      { ...entry, titleGuess: record.titleMatched ? record.title : '' }, record,
    );
    return { ...entry, ...verdict, record, checkedAt, index: record.index };
  } catch (error) {
    return {
      ...entry, state: 'could-not-check', fields: [], checkedAt,
      index: 'Crossref', error: error.message,
    };
  }
}

export async function verifyReferenceList(text, onProgress) {
  const entries = parseReferenceList(text);
  const results = [];
  for (const entry of entries) {
    results.push(await verifyReference(entry));
    onProgress?.(results.length, entries.length);
  }
  const counts = {};
  for (const result of results) counts[result.state] = (counts[result.state] || 0) + 1;
  return { results, counts };
}

/** F2: deterministic citation-to-list audit. No model, offline. */
export function citationAudit(draft, referenceText) {
  const entries = parseReferenceList(referenceText);
  const listedNumbers = entries.map((e) => e.number);
  const findings = [];

  // Numeric citations: [1], [1,2], [1-3], and (1) or (1,2) when the text does not use square brackets.
  const maxListed = listedNumbers.length ? Math.max(...listedNumbers) : 0;
  const collect = (pattern) => {
    const out = [];
    let match;
    while ((match = pattern.exec(draft)) !== null) {
      // "(70)" after "n =" or before "%" is a count, not a citation.
      const before = draft.slice(Math.max(0, match.index - 6), match.index);
      const after = draft.slice(match.index + match[0].length, match.index + match[0].length + 2);
      if (/[=<>]\s*$|n\s*$/i.test(before) || /^\s?%/.test(after)) continue;
      for (const part of match[1].split(',')) {
        const range = part.trim().match(/^(\d+)\s*[-–]\s*(\d+)$/);
        if (range && Number(range[2]) - Number(range[1]) < 30) {
          for (let n = Number(range[1]); n <= Number(range[2]); n += 1) out.push(n);
        } else if (/^\d+$/.test(part.trim())) {
          out.push(Number(part.trim()));
        }
      }
    }
    return out;
  };
  let citedOrder = collect(/\[([\d,\s\-–]+)\]/g);
  let numeric = citedOrder.length > 0;
  if (citedOrder.length < 3) {
    const paren = collect(/\(([\d,\s\-–]{1,20})\)/g).filter((n) => n >= 1 && (!maxListed || n <= maxListed));
    if (paren.length >= 3) { citedOrder = [...citedOrder, ...paren]; numeric = true; }
  }
  const citedSet = new Set(citedOrder);
  const listedSet = new Set(listedNumbers);

  if (numeric) {
    for (const n of citedSet) {
      if (!listedSet.has(n)) findings.push({ kind: 'cited-not-listed', n, detail: `Citation [${n}] has no reference-list entry` });
    }
    for (const n of listedSet) {
      if (!citedSet.has(n)) findings.push({ kind: 'listed-not-cited', n, detail: `Reference ${n} is never cited in the text` });
    }
  }
  const seen = new Set();
  for (const n of listedNumbers) {
    if (seen.has(n)) findings.push({ kind: 'duplicate-number', n, detail: `Reference number ${n} appears more than once in the list` });
    seen.add(n);
  }
  if (listedNumbers.length) {
    for (let n = Math.min(...listedNumbers); n <= Math.max(...listedNumbers); n += 1) {
      if (!listedSet.has(n)) findings.push({ kind: 'gap', n, detail: `Reference number ${n} is missing from the list sequence` });
    }
  }
  const firstAppearance = [];
  for (const n of citedOrder) {
    if (!firstAppearance.includes(n)) firstAppearance.push(n);
  }
  const sortedFirst = [...firstAppearance].sort((a, b) => a - b);
  if (numeric && JSON.stringify(firstAppearance) !== JSON.stringify(sortedFirst)) {
    findings.push({
      kind: 'order',
      detail: `Numbering does not follow first appearance (first cited in order: ${firstAppearance.join(', ')})`,
    });
  }

  // Author-year citations: (Smith, 2020) / Smith et al. (2020)
  const authorYear = [...draft.matchAll(/\(([A-Z][A-Za-z'-]+)(?:\s+et al\.?)?,?\s+((?:19|20)\d{2})\)/g)]
    .map((m) => ({ author: m[1], year: Number(m[2]) }));
  const NOT_A_NAME = /^(January|February|March|April|May|June|July|August|September|October|November|December|Jan|Feb|Mar|Apr|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec|Spring|Summer|Autumn|Winter|Table|Figure|Fig|Since|From|Until|Before|After|During|In|By|Year|Years|Accessed|Updated|Version|WHO|UNICEF|MOH|FMOH|Ministry)$/;
  for (const citation of authorYear) {
    if (NOT_A_NAME.test(citation.author)) continue;
    const found = entries.some((e) => e.raw.toLowerCase().includes(citation.author.toLowerCase())
      && e.year === citation.year);
    if (!found) {
      findings.push({
        kind: 'cited-not-listed',
        detail: `Citation (${citation.author}, ${citation.year}) has no matching reference-list entry`,
      });
    }
  }
  if (!numeric && !authorYear.length && entries.length) {
    findings.push({ kind: 'none-found', detail: 'No in-text citations were recognised. If you used superscript numbers, they may have been lost when the PDF was read; upload the Word file to check them.' });
  }

  return {
    citationGroups: citedOrder.length + authorYear.length,
    entries: entries.length,
    findings,
  };
}
