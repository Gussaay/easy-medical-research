// Tables in the paper's text. A Word table is kept as one line a row,
// written like a Markdown table row: "| Room | Beds | Infants |".
// The editor draws those lines as a table and the Word download writes
// them back as a real table. Pure functions, tested.

/** Is this line a table row? */
export const isTableRow = (line) => /^\|.*\|$/.test(String(line || '').trim()) && String(line).trim().length > 2;

/** The cells of a row, trimmed. */
export function rowCells(line) {
  const s = String(line || '').trim();
  if (!isTableRow(s)) return [s];
  return s.slice(1, -1).split('|').map((c) => c.trim());
}

/** A row from its cells. A "|" inside a cell becomes "/" so the row still reads right. */
export function makeRow(cells) {
  return `| ${cells.map((c) => String(c || '').replace(/\s+/g, ' ').replace(/\|/g, '/').trim()).join(' | ')} |`;
}

/** Group a list into runs: [{ table: true, items }, { table: false, items }]. */
export function tableRuns(items, textOf) {
  const out = [];
  for (const it of items) {
    const table = isTableRow(textOf(it));
    const last = out[out.length - 1];
    if (last && last.table === table && table) last.items.push(it);
    else out.push({ table, items: [it] });
  }
  return out;
}
