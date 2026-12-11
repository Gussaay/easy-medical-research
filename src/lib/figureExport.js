// Journal-ready figures: turns any chart the app draws (an SVG) into a file a
// journal accepts. Sizes in millimetres for single, 1.5 and double column, PNG at
// 300 or 600 dpi (with the dpi written into the file), SVG, or PDF; a font and size;
// a colour-blind-safe palette or greyscale; and a panel letter. All own code.

export const WIDTHS = [
  { id: 'single', mm: 85, en: 'Single column (85 mm)', ar: 'عمود واحد (85 مم)' },
  { id: 'mid', mm: 114, en: '1.5 columns (114 mm)', ar: 'عمود ونصف (114 مم)' },
  { id: 'double', mm: 174, en: 'Double column (174 mm)', ar: 'عمودان (174 مم)' },
];

export const FONTS = [
  { id: 'Arial, Helvetica, sans-serif', en: 'Arial / Helvetica' },
  { id: '"Times New Roman", Times, serif', en: 'Times New Roman' },
  { id: 'Calibri, Carlito, Arial, sans-serif', en: 'Calibri' },
];

// Okabe & Ito (2008), the palette most journals point to for colour-blind readers.
export const OKABE_ITO = ['#0072B2', '#E69F00', '#009E73', '#D55E00', '#CC79A7', '#56B4E9', '#F0E442', '#000000'];

export const mmToPx = (mm, dpi) => Math.round((mm / 25.4) * dpi);
export const mmToPt = (mm) => (mm / 25.4) * 72;

export function parseColor(value) {
  const text = String(value || '').trim().toLowerCase();
  if (!text || text === 'none' || text === 'transparent') return null;
  let m = text.match(/^#([0-9a-f]{3})$/);
  if (m) return [...m[1]].map((c) => parseInt(c + c, 16)).concat(1);
  m = text.match(/^#([0-9a-f]{6})([0-9a-f]{2})?$/);
  if (m) return [0, 2, 4].map((i) => parseInt(m[1].slice(i, i + 2), 16)).concat(m[2] ? parseInt(m[2], 16) / 255 : 1);
  m = text.match(/^rgba?\(([^)]+)\)$/);
  if (m) {
    const parts = m[1].split(/[\s,/]+/).filter(Boolean).map(Number);
    if (parts.length >= 3 && parts.slice(0, 3).every(Number.isFinite)) return [...parts.slice(0, 3), Number.isFinite(parts[3]) ? parts[3] : 1];
  }
  if (text === 'black') return [0, 0, 0, 1];
  if (text === 'white') return [255, 255, 255, 1];
  return null;
}

export const toHex = ([r, g, b]) => `#${[r, g, b].map((v) => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, '0')).join('')}`;

export function luminance([r, g, b]) {
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function toGrey(rgb) {
  const y = luminance(rgb);
  return toHex([y, y, y]);
}

// Near-black, near-white and greys keep their place; every true colour gets the
// next Okabe-Ito colour, so the same colour in the chart stays the same colour.
export function paletteMap(colours) {
  const map = new Map();
  let next = 0;
  for (const c of colours) {
    const rgb = parseColor(c);
    if (!rgb || map.has(c)) continue;
    const [r, g, b] = rgb;
    const spread = Math.max(r, g, b) - Math.min(r, g, b);
    if (spread < 24) { map.set(c, toHex(rgb)); continue; }
    map.set(c, OKABE_ITO[next % (OKABE_ITO.length - 1)]);
    next += 1;
  }
  return map;
}

// ---- PNG dpi (pHYs chunk) ----

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

export function crc32(bytes) {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i += 1) c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

// Writes the resolution into a PNG so Word, journals and editors see 300 or 600 dpi.
export function setPngDpi(png, dpi) {
  const bytes = png instanceof Uint8Array ? png : new Uint8Array(png);
  const ppm = Math.round(dpi / 0.0254);
  const chunk = new Uint8Array(21);
  const view = new DataView(chunk.buffer);
  view.setUint32(0, 9);
  chunk.set([0x70, 0x48, 0x59, 0x73], 4); // pHYs
  view.setUint32(8, ppm);
  view.setUint32(12, ppm);
  chunk[16] = 1; // metres
  view.setUint32(17, crc32(chunk.subarray(4, 17)));
  // Drop any pHYs already there, then insert after IHDR (8-byte signature + 25-byte IHDR).
  const parts = [bytes.subarray(0, 33), chunk];
  let offset = 33;
  while (offset + 8 <= bytes.length) {
    const len = new DataView(bytes.buffer, bytes.byteOffset + offset, 4).getUint32(0);
    const type = String.fromCharCode(...bytes.subarray(offset + 4, offset + 8));
    const end = offset + 12 + len;
    if (type !== 'pHYs') parts.push(bytes.subarray(offset, end));
    offset = end;
  }
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) { out.set(p, at); at += p.length; }
  return out;
}

// ---- A one-page PDF that holds one JPEG at its exact size in millimetres ----

export function jpegPdf(jpeg, pxWidth, pxHeight, mmWidth, mmHeight) {
  return jpegPagesPdf([{ jpeg, width: pxWidth, height: pxHeight }], mmWidth, mmHeight);
}

/** A PDF of several pages, each one JPEG filling a page of the given size in millimetres. */
export function jpegPagesPdf(pages, mmWidth, mmHeight) {
  const w = mmToPt(mmWidth).toFixed(2);
  const h = mmToPt(mmHeight).toFixed(2);
  const enc = new TextEncoder();
  const content = `q ${w} 0 0 ${h} 0 0 cm /Im0 Do Q`;
  // Objects: 1 catalog, 2 page tree, then for each page: page, image, contents.
  const pageId = (i) => 3 + i * 3;
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    `<< /Type /Pages /Kids [${pages.map((_, i) => `${pageId(i)} 0 R`).join(' ')}] /Count ${pages.length} >>`,
  ];
  pages.forEach((pg, i) => {
    objects.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${w} ${h}] /Resources << /XObject << /Im0 ${pageId(i) + 1} 0 R >> >> /Contents ${pageId(i) + 2} 0 R >>`);
    objects.push(pg);
    objects.push(`<< /Length ${content.length} >>\nstream\n${content}\nendstream`);
  });
  const chunks = [];
  let length = 0;
  const push = (part) => { const b = typeof part === 'string' ? enc.encode(part) : part; chunks.push(b); length += b.length; };
  const offsets = [];
  push('%PDF-1.4\n%xxxx\n');
  objects.forEach((body, i) => {
    offsets.push(length);
    push(`${i + 1} 0 obj\n`);
    if (typeof body === 'object') {
      push(`<< /Type /XObject /Subtype /Image /Width ${body.width} /Height ${body.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${body.jpeg.length} >>\nstream\n`);
      push(body.jpeg);
      push('\nendstream');
    } else {
      push(body);
    }
    push('\nendobj\n');
  });
  const xref = length;
  push(`xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`);
  offsets.forEach((o) => push(`${String(o).padStart(10, '0')} 00000 n \n`));
  push(`trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
  const out = new Uint8Array(length);
  let at = 0;
  for (const c of chunks) { out.set(c, at); at += c.length; }
  return out;
}

// ---- Browser part: clone, inline styles, restyle, render ----

const PAINT = ['fill', 'stroke'];
const COPY = ['fill', 'stroke', 'stroke-width', 'stroke-dasharray', 'opacity', 'fill-opacity', 'stroke-opacity', 'font-weight', 'font-style', 'text-anchor', 'dominant-baseline'];

// opts: { widthMm, font, fontPt, colour: 'as-is'|'safe'|'grey', letter, background }
// Returns { svg (string), widthMm, heightMm, vbWidth, vbHeight }.
export function prepareSvg(source, opts = {}) {
  const { widthMm = 85, font = FONTS[0].id, fontPt = 0, colour = 'as-is', letter = '', background = '#ffffff' } = opts;
  const clone = source.cloneNode(true);
  const originals = [source, ...source.querySelectorAll('*')];
  const copies = [clone, ...clone.querySelectorAll('*')];
  const view = source.ownerDocument.defaultView;
  const colours = [];
  copies.forEach((node, i) => {
    const style = view.getComputedStyle(originals[i]);
    for (const prop of COPY) {
      const value = style.getPropertyValue(prop);
      if (value && value !== 'normal' && !(prop === 'stroke-dasharray' && value === 'none')) node.setAttribute(prop, value);
    }
    for (const prop of PAINT) {
      const value = node.getAttribute(prop);
      if (value && parseColor(value)) colours.push(value);
    }
    node.removeAttribute('class');
    node.removeAttribute('style');
  });

  const box = source.viewBox?.baseVal;
  const rect = source.getBoundingClientRect();
  let vbX = box && box.width ? box.x : 0;
  let vbY = box && box.width ? box.y : 0;
  const vbWidth = box && box.width ? box.width : rect.width || 600;
  let vbHeight = box && box.height ? box.height : rect.height || 400;

  // Colour: a safe palette or greys.
  if (colour !== 'as-is') {
    const map = colour === 'safe' ? paletteMap(colours) : null;
    copies.forEach((node) => {
      for (const prop of PAINT) {
        const value = node.getAttribute(prop);
        const rgb = parseColor(value);
        if (!rgb) continue;
        node.setAttribute(prop, colour === 'grey' ? toGrey(rgb) : (map.get(value) || toHex(rgb)));
      }
    });
  }

  // Editing aids (selection outlines, touch targets) stay out of the file.
  clone.querySelectorAll('[data-export-skip]').forEach((node) => node.remove());
  const kept = new Set(clone.querySelectorAll('*'));

  // Text: one font, sized so the most common text size prints at fontPt.
  const textAt = copies.map((node, i) => [node, i]).filter(([node]) => kept.has(node) && node.tagName?.toLowerCase() === 'text');
  const texts = textAt.map(([node]) => node);
  const sizes = textAt.map(([node, i]) => parseFloat(view.getComputedStyle(originals[i]).fontSize) || parseFloat(node.getAttribute('font-size')) || 12);
  const sorted = [...sizes].sort((a, b) => a - b);
  const typical = sorted[Math.floor(sorted.length / 2)] || 12;
  const unitsPerPt = vbWidth / mmToPt(widthMm);
  // fontPt 0 keeps the sizes as drawn.
  const factor = fontPt ? (fontPt * unitsPerPt) / typical : 1;
  texts.forEach((n, i) => {
    n.setAttribute('font-family', font);
    n.setAttribute('font-size', (sizes[i] * factor).toFixed(2));
    n.querySelectorAll('tspan').forEach((span) => {
      span.removeAttribute('font-family');
      const dy = parseFloat(span.getAttribute('dy'));
      if (dy) span.setAttribute('dy', (dy * factor).toFixed(2));
    });
  });

  // Panel letter: a strip above the chart.
  const ns = 'http://www.w3.org/2000/svg';
  if (letter) {
    const size = (fontPt + 3) * unitsPerPt;
    const strip = size * 1.5;
    vbY -= strip;
    vbHeight += strip;
    const label = clone.ownerDocument.createElementNS(ns, 'text');
    label.setAttribute('x', String(vbX + size * 0.2));
    label.setAttribute('y', String(vbY + size * 1.1));
    label.setAttribute('font-family', font);
    label.setAttribute('font-size', size.toFixed(2));
    label.setAttribute('font-weight', '700');
    label.setAttribute('fill', '#000000');
    label.textContent = letter;
    clone.appendChild(label);
  }
  if (background) {
    const bg = clone.ownerDocument.createElementNS(ns, 'rect');
    bg.setAttribute('x', String(vbX)); bg.setAttribute('y', String(vbY));
    bg.setAttribute('width', String(vbWidth)); bg.setAttribute('height', String(vbHeight));
    bg.setAttribute('fill', background);
    clone.insertBefore(bg, clone.firstChild);
  }

  const heightMm = widthMm * (vbHeight / vbWidth);
  clone.setAttribute('viewBox', `${vbX} ${vbY} ${vbWidth} ${vbHeight}`);
  clone.setAttribute('width', `${widthMm}mm`);
  clone.setAttribute('height', `${heightMm.toFixed(2)}mm`);
  clone.removeAttribute('role');
  return { svg: new XMLSerializer().serializeToString(clone), widthMm, heightMm, vbWidth, vbHeight };
}

export function svgBlob(svg) {
  return new Blob([`<?xml version="1.0" encoding="UTF-8"?>\n${svg}`], { type: 'image/svg+xml' });
}

// Draws the prepared SVG on a canvas at the chosen dpi.
export async function svgToCanvas(prepared, dpi) {
  const width = mmToPx(prepared.widthMm, dpi);
  const height = mmToPx(prepared.heightMm, dpi);
  const url = URL.createObjectURL(svgBlob(prepared.svg));
  try {
    const img = new Image();
    img.decoding = 'sync';
    await new Promise((resolve, reject) => {
      img.onload = resolve;
      img.onerror = () => reject(new Error('The figure could not be drawn.'));
      img.src = url;
    });
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(img, 0, 0, width, height);
    return canvas;
  } finally {
    URL.revokeObjectURL(url);
  }
}

const canvasBytes = (canvas, type, quality) => new Promise((resolve, reject) => {
  canvas.toBlob(async (blob) => {
    if (!blob) { reject(new Error('The figure is too large for this device. Try 300 dpi.')); return; }
    resolve(new Uint8Array(await blob.arrayBuffer()));
  }, type, quality);
});

// format: 'png300' | 'png600' | 'svg' | 'pdf'. Returns { blob, ext }.
export async function exportFigure(prepared, format) {
  if (format === 'svg') return { blob: svgBlob(prepared.svg), ext: 'svg' };
  const dpi = format === 'png600' ? 600 : 300;
  const canvas = await svgToCanvas(prepared, format === 'pdf' ? 600 : dpi);
  if (format === 'pdf') {
    const jpeg = await canvasBytes(canvas, 'image/jpeg', 0.95);
    return { blob: new Blob([jpegPdf(jpeg, canvas.width, canvas.height, prepared.widthMm, prepared.heightMm)], { type: 'application/pdf' }), ext: 'pdf' };
  }
  const png = await canvasBytes(canvas, 'image/png');
  return { blob: new Blob([setPngDpi(png, dpi)], { type: 'image/png' }), ext: 'png' };
}
