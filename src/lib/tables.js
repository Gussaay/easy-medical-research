// Tables in the paper's text. A Word table is kept as one line a row,
// written like a Markdown table row: "| Room | Beds | Infants |".
// The editor draws those lines as a table and the Word download writes
// them back as a real table. Pure functions, tested.

/** Is this line a table row? */
export const isTableRow = (line) => /^\|.*\|$/.test(String(line || '').trim()) && String(line).trim().length > 2;

/** The row of dashes under the heading of a Markdown table: it draws a line and holds no words. */
export const isTableRule = (line) => /^\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?$/.test(String(line || '').trim()) && String(line).includes('|');

/** Text with its **bold** marks: [{ text, bold }]. */
export const boldPieces = (text) => String(text ?? '').split(/(\*\*(?=\S)[^*\n]*?\S\*\*|\*\*\S\*\*)/g).filter(Boolean)
  .map((t) => (/^\*\*[^*]+\*\*$/.test(t) ? { text: t.slice(2, -2), bold: true } : { text: t, bold: false }));
/** The same without the marks, for a text that keeps none. */
export const withoutBold = (text) => boldPieces(text).map((p) => p.text).join('');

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
