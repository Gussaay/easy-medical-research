// A document (the app's simple markdown: # headings, - bullets, paragraphs)
// as an A4 PDF, drawn page by page on a canvas in the browser so Arabic and
// English both come out right. Each page is a picture: open the Word file to
// edit. Browser only.
import { jpegPagesPdf } from './figureExport.js';
import { columnShares, withTables } from './docx.js';

const ARABIC = /[؀-ۿݐ-ݿﭐ-﷿ﹰ-﻿]/;
const DPI = 150;
const W = Math.round((210 / 25.4) * DPI);
const H = Math.round((297 / 25.4) * DPI);
const M = Math.round((22 / 25.4) * DPI);
const FONT = '"Noto Naskh Arabic", "Segoe UI", "Times New Roman", serif';

/** The blocks of a document: [{ kind: 'h1'|'h2'|'h3'|'li'|'p'|'gap', text }]. */
export function blocksOf(markdown) {
  const out = [];
  for (const item of withTables(markdown)) {
    if (item.rows) { out.push({ kind: 'table', text: '', rows: item.rows.map((r) => r.map((c) => c.replace(/\*\*/g, ''))) }); continue; }
    const raw = item.line;
    if (raw.trim() === '[pagebreak]') { out.push({ kind: 'break', text: '' }); continue; }
    const line = raw.replace(/\*\*/g, '').trimEnd();
    if (!line.trim()) { if (out.length && out[out.length - 1].kind !== 'gap') out.push({ kind: 'gap', text: '' }); continue; }
    const h = line.match(/^(#{1,3})\s+(.*)$/);
    if (h) { out.push({ kind: `h${h[1].length}`, text: h[2] }); continue; }
    const li = line.match(/^\s*[-•]\s+(.*)$/);
    if (li) { out.push({ kind: 'li', text: li[1] }); continue; }
    out.push({ kind: 'p', text: line.trim() });
  }
  return out;
}

const STYLE = {
  h1: { size: 30, weight: 700, before: 0, after: 18 },
  h2: { size: 23, weight: 700, before: 22, after: 10 },
  h3: { size: 20, weight: 700, before: 16, after: 8 },
  p: { size: 17, weight: 400, before: 0, after: 8 },
  li: { size: 17, weight: 400, before: 0, after: 4 },
};

function wrap(ctx, text, width) {
  const words = text.split(/\s+/);
  const lines = [];
  let line = '';
  for (const word of words) {
    const next = line ? `${line} ${word}` : word;
    if (ctx.measureText(next).width <= width || !line) line = next;
    else { lines.push(line); line = word; }
  }
  if (line) lines.push(line);
  // A single word wider than the page is cut into pieces.
  return lines.flatMap((l) => {
    if (ctx.measureText(l).width <= width) return [l];
    const parts = [];
    let piece = '';
    for (const ch of l) { if (ctx.measureText(piece + ch).width > width && piece) { parts.push(piece); piece = ch; } else piece += ch; }
    return piece ? [...parts, piece] : parts;
  });
}

const scale = DPI / 72;

/** Draws the document and returns the PDF bytes. */
export async function markdownPdf(markdown) {
  if (document.fonts?.ready) { try { await document.fonts.ready; } catch { /* fonts are optional */ } }
  const pages = [];
  let canvas;
  let ctx;
  let y = 0;
  const newPage = () => {
    canvas = document.createElement('canvas');
    canvas.width = W; canvas.height = H;
    ctx = canvas.getContext('2d');
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = '#111';
    ctx.textBaseline = 'top';
    pages.push(canvas);
    y = M;
  };
  // Rows with a rule around every cell; the heading row comes again on each new page.
  const drawTable = (rows) => {
    const size = Math.round(15 * scale * 0.62); const lead = Math.round(size * 1.35); const pad = Math.round(size * 0.45);
    const rtl = rows.some((r) => r.some((c) => ARABIC.test(c)));
    const widths = columnShares(rows).map((x) => x * (W - 2 * M));
    const draw = (r, head) => {
      ctx.font = `${head ? 700 : 400} ${size}px ${FONT}`;
      const cells = r.map((c, k) => (c ? wrap(ctx, c, widths[k] - 2 * pad) : ['']));
      const h = Math.max(...cells.map((c) => c.length)) * lead + 2 * pad;
      if (y + h > H - M && y > M) { newPage(); if (!head) draw(rows[0], true); ctx.font = `${head ? 700 : 400} ${size}px ${FONT}`; }
      let left = rtl ? W - M : M;
      cells.forEach((lines, k) => {
        const x = rtl ? left - widths[k] : left;
        if (head) { ctx.fillStyle = '#E8ECF5'; ctx.fillRect(x, y, widths[k], h); }
        ctx.strokeStyle = '#A6A6A6'; ctx.lineWidth = 1; ctx.strokeRect(x, y, widths[k], h);
        ctx.fillStyle = '#111';
        lines.forEach((line, i) => {
          const ar = ARABIC.test(line);
          ctx.direction = ar ? 'rtl' : 'ltr'; ctx.textAlign = rtl || ar ? 'right' : 'left';
          ctx.fillText(line, rtl || ar ? x + widths[k] - pad : x + pad, y + pad + i * lead);
        });
        left = rtl ? x : x + widths[k];
      });
      y += h;
    };
    rows.forEach((r, i) => draw(r, i === 0));
    y += Math.round(10 * scale * 0.6);
  };
  newPage();
  for (const b of blocksOf(markdown)) {
    if (b.kind === 'gap') { y += Math.round(6 * scale); continue; }
    if (b.kind === 'break') { if (y > M) newPage(); continue; }
    if (b.kind === 'table') { drawTable(b.rows); continue; }
    const st = STYLE[b.kind];
    const size = Math.round(st.size * scale * 0.62);
    const lead = Math.round(size * 1.45);
    ctx.font = `${st.weight} ${size}px ${FONT}`;
    const rtl = ARABIC.test(b.text);
    const indent = b.kind === 'li' ? Math.round(size * 1.2) : 0;
    const lines = wrap(ctx, b.text, W - 2 * M - indent);
    y += Math.round(st.before * scale * 0.6);
    // Keep a heading with the first lines that follow it.
    if (b.kind.startsWith('h') && y + lead * 3 > H - M) { newPage(); ctx.font = `${st.weight} ${size}px ${FONT}`; }
    lines.forEach((line, i) => {
      if (y + lead > H - M) { newPage(); ctx.font = `${st.weight} ${size}px ${FONT}`; }
      ctx.direction = rtl ? 'rtl' : 'ltr';
      ctx.textAlign = rtl ? 'right' : 'left';
      const x = rtl ? W - M - indent : M + indent;
      if (b.kind === 'li' && i === 0) ctx.fillText('•', rtl ? W - M : M, y);
      ctx.fillText(line, x, y);
      y += lead;
    });
    y += Math.round(st.after * scale * 0.6);
  }
  // Page numbers.
  pages.forEach((c, i) => {
    const g = c.getContext('2d');
    g.font = `400 ${Math.round(9 * scale)}px ${FONT}`;
    g.fillStyle = '#666'; g.textAlign = 'center'; g.direction = 'ltr';
    g.fillText(`${i + 1} / ${pages.length}`, W / 2, H - Math.round(M * 0.6));
  });
  const jpegs = [];
  for (const c of pages) {
    const blob = await new Promise((resolve) => c.toBlob(resolve, 'image/jpeg', 0.88));
    jpegs.push({ jpeg: new Uint8Array(await blob.arrayBuffer()), width: W, height: H });
  }
  return new Blob([jpegPagesPdf(jpegs, 210, 297)], { type: 'application/pdf' });
}
