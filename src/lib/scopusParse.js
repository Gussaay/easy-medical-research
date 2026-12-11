// Reads Elsevier's list of titles discontinued from Scopus (an Excel file
// with several sheets) into compact rows. Pure, so the monthly refresh and
// the tests share it.

const clean = (v) => String(v ?? '').replace(/\s+/g, ' ').trim();

/** "0028-0836", "00280836", "2041-172X" → "00280836" / "2041172X"; anything else → ''. */
export function normIssn(v) {
  const s = clean(v).toUpperCase().replace(/[^0-9X]/g, '');
  return /^\d{7}[\dX]$/.test(s) ? s : '';
}

function headerRow(rows) {
  for (let i = 0; i < Math.min(rows.length, 15); i += 1) {
    const cells = rows[i].map(clean);
    if (cells.some((c) => /title/i.test(c)) && cells.some((c) => /issn/i.test(c))) return i;
  }
  return -1;
}

function columnsOf(cells) {
  const find = (re, not) => cells.findIndex((c) => re.test(c) && !(not && not.test(c)));
  const title = find(/title/i, /former|other|issn|related/i);
  const eissn = find(/e-?\s?issn|electronic/i);
  const issn = cells.findIndex((c, i) => i !== eissn && /issn/i.test(c) && !/e-?\s?issn|electronic/i.test(c));
  const year = cells.findIndex((c) => /^year$/i.test(c));
  const when = year >= 0 ? year : cells.findIndex((c, i) => i !== title && /discontinu|date|year|removed|cover/i.test(c));
  return {
    title, issn, eissn, publisher: find(/publisher/i), when,
    change: find(/indexation change|reason|status/i), volume: find(/^volume$/i), issue: find(/^issue$/i),
  };
}

/** "ext_list_Nov_2026.xlsx" → "2026-11"; '' when the name has no month. */
export function fileMonth(name) {
  const m = String(name || '').toLowerCase().match(/(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*[_\s.-]*((?:19|20)\d{2})/);
  if (!m) return '';
  const n = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'].indexOf(m[1]) + 1;
  return `${m[2]}-${String(n).padStart(2, '0')}`;
}

/**
 * Marks the titles that are new on this month's list: each item's eighth
 * field is the month it was first seen. Titles already on the older list
 * keep the month they had ('' when unknown).
 */
export function markListed(items, older, month) {
  const key = (x) => `${String(x[0]).toLowerCase()}|${x[1]}|${x[2]}`;
  const before = new Map((older || []).map((x) => [key(x), x[7] || '']));
  return items.map((x) => {
    const row = x.slice(0, 7);
    row[7] = before.has(key(x)) ? before.get(key(x)) : (older ? month : '');
    return row;
  });
}

/** sheets: [{name, rows: string[][]}] → {sheet, columns, items: [title, issn, eissn, publisher, last year covered, change, last volume and issue][]} */
export function parseDiscontinued(sheets) {
  const ranked = [...sheets].sort((a, b) => (/discontinu/i.test(b.name) ? 1 : 0) - (/discontinu/i.test(a.name) ? 1 : 0));
  for (const sheet of ranked) {
    if (!/discontinu/i.test(sheet.name) && ranked.some((s) => /discontinu/i.test(s.name))) break;
    const h = headerRow(sheet.rows);
    if (h < 0) continue;
    const head = sheet.rows[h].map(clean);
    const col = columnsOf(head);
    if (col.title < 0) continue;
    const at = (row, i) => (i < 0 ? '' : clean(row[i]));
    const seen = new Set();
    const items = [];
    for (const row of sheet.rows.slice(h + 1)) {
      const title = at(row, col.title);
      if (!title) continue;
      const vol = at(row, col.volume);
      const iss = at(row, col.issue);
      const last = [vol && `vol. ${vol}`, iss && `issue ${iss}`].filter(Boolean).join(', ');
      const change = at(row, col.change);
      const item = [title.slice(0, 300), normIssn(at(row, col.issn)), normIssn(at(row, col.eissn)),
        at(row, col.publisher).slice(0, 200), at(row, col.when).slice(0, 60),
        /^discontinuation$/i.test(change) ? '' : change.slice(0, 120), last.slice(0, 60)];
      const key = `${item[0].toLowerCase()}|${item[1]}|${item[2]}`;
      if (seen.has(key)) continue;
      seen.add(key);
      items.push(item);
    }
    const named = Object.fromEntries(Object.entries(col).map(([k, i]) => [k, i < 0 ? '' : head[i]]));
    return { sheet: sheet.name, columns: named, items };
  }
  return { sheet: '', columns: {}, items: [] };
}
