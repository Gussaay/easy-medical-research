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
  const when = cells.findIndex((c, i) => i !== title && /discontinu|date|year|removed|inactive|cover/i.test(c));
  return { title, issn, eissn, publisher: find(/publisher/i), when, reason: find(/reason/i) };
}

/** sheets: [{name, rows: string[][]}] → {sheet, columns, items: [title, issn, eissn, publisher, when, reason][]} */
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
      const item = [title.slice(0, 300), normIssn(at(row, col.issn)), normIssn(at(row, col.eissn)),
        at(row, col.publisher).slice(0, 200), at(row, col.when).slice(0, 60), at(row, col.reason).slice(0, 200)];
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
