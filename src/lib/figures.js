// Figures and graphs from an uploaded Word file. Each one stays in the paper
// as a line of its own, [[figure:N]], at the place it had, so the editor can
// show it, the review can read it with its chapter, and the Word file puts it
// back. The picture itself, or the chart's data, is kept on the device under
// figures:<project id>. Pure functions here, tested; the reading of the zip
// is in readDocxFigures.

export const FIGURE_LINE = /^\[\[figure:(\d+)\]\]$/;
export const figureMarker = (n) => `[[figure:${n}]]`;
export const isFigure = (line) => FIGURE_LINE.test(String(line || '').trim());
export const figureNumber = (line) => {
  const m = String(line || '').trim().match(FIGURE_LINE);
  return m ? Number(m[1]) : null;
};
export const figuresKey = (projectId) => `figures:${projectId}`;

const decode = (s) => String(s || '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');

/** The relationships of document.xml: { rId: { type, target } }. */
export function parseRels(xml) {
  const out = {};
  for (const m of String(xml || '').matchAll(/<Relationship\b([^>]*)\/?>/g)) {
    const attr = (name) => (m[1].match(new RegExp(`\\b${name}="([^"]*)"`)) || [])[1] || '';
    const id = attr('Id');
    if (id) out[id] = { type: attr('Type').split('/').pop(), target: attr('Target') };
  }
  return out;
}

const CHART_TYPES = [['barChart', 'bar'], ['bar3DChart', 'bar'], ['lineChart', 'line'], ['line3DChart', 'line'], ['pieChart', 'pie'], ['pie3DChart', 'pie'], ['doughnutChart', 'pie'], ['areaChart', 'line'], ['scatterChart', 'line']];

/** The points of a cache (<c:strCache> or <c:numCache>) in order. */
function points(xml) {
  const out = [];
  for (const m of String(xml || '').matchAll(/<c:pt\b[^>]*idx="(\d+)"[^>]*>\s*<c:v>([^<]*)<\/c:v>/g)) out[Number(m[1])] = decode(m[2]);
  return Array.from(out, (v) => v ?? '');
}

/**
 * A chart from its chartN.xml: { kind: 'chart', type, title, categories, series: [{ name, values }], horizontal }.
 * Returns null when it holds no series it can read.
 */
export function chartFromXml(xml) {
  const s = String(xml || '');
  const found = CHART_TYPES.find(([tag]) => s.includes(`<c:${tag}>`) || s.includes(`<c:${tag} `));
  const type = found ? found[1] : 'bar';
  const horizontal = /<c:barDir\s+val="bar"/.test(s);
  const titleXml = (s.match(/<c:title>([\s\S]*?)<\/c:title>/) || [])[1] || '';
  const title = [...titleXml.matchAll(/<a:t>([^<]*)<\/a:t>/g)].map((m) => decode(m[1])).join('').trim();
  const series = [];
  let categories = [];
  for (const m of s.matchAll(/<c:ser>([\s\S]*?)<\/c:ser>/g)) {
    const ser = m[1];
    const tx = (ser.match(/<c:tx>([\s\S]*?)<\/c:tx>/) || [])[1] || '';
    const name = (points(tx)[0] || (tx.match(/<c:v>([^<]*)<\/c:v>/) || [])[1] || '').trim();
    const cat = (ser.match(/<c:(?:cat|xVal)>([\s\S]*?)<\/c:(?:cat|xVal)>/) || [])[1] || '';
    const val = (ser.match(/<c:(?:val|yVal)>([\s\S]*?)<\/c:(?:val|yVal)>/) || [])[1] || '';
    const cats = points(cat);
    const values = points(val).map((v) => (v === '' ? null : Number(v)));
    if (!values.length) continue;
    if (cats.length > categories.length) categories = cats;
    series.push({ name: decode(name) || `Series ${series.length + 1}`, values });
  }
  if (!series.length) return null;
  const n = Math.max(categories.length, ...series.map((x) => x.values.length));
  if (categories.length < n) categories = Array.from({ length: n }, (_, i) => categories[i] || String(i + 1));
  return { kind: 'chart', type, title, categories, series: series.map((x) => ({ ...x, values: Array.from({ length: n }, (_, i) => x.values[i] ?? null) })), horizontal };
}

const MIME = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', bmp: 'image/bmp', svg: 'image/svg+xml', webp: 'image/webp', emf: 'image/emf', wmf: 'image/wmf', tif: 'image/tiff', tiff: 'image/tiff' };
/** Whether a browser can draw this picture (Word's own .emf and .wmf drawings cannot be shown). */
export const showable = (mime) => /^image\/(png|jpeg|gif|bmp|svg\+xml|webp)$/.test(mime || '');

function base64(bytes) {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return typeof btoa === 'function' ? btoa(s) : Buffer.from(s, 'binary').toString('base64');
}

/**
 * The figures of an unzipped Word file, in the order the text met them.
 * files: { path: Uint8Array }; refs: the rIds in order, as docxXmlToText found them.
 * Returns { [n]: figure } with n from 1.
 */
export function readDocxFigures(files, refs) {
  const text = new TextDecoder();
  const rels = parseRels(files['word/_rels/document.xml.rels'] ? text.decode(files['word/_rels/document.xml.rels']) : '');
  const out = {};
  refs.forEach((rid, i) => {
    const rel = rels[rid];
    const n = i + 1;
    if (!rel) { out[n] = { kind: 'missing' }; return; }
    const path = `word/${rel.target.replace(/^\/?word\//, '').replace(/^\.\//, '')}`;
    const bytes = files[path];
    if (rel.type === 'chart') {
      const chart = bytes ? chartFromXml(text.decode(bytes)) : null;
      out[n] = chart || { kind: 'missing' };
      return;
    }
    if (!bytes) { out[n] = { kind: 'missing' }; return; }
    const ext = (path.split('.').pop() || '').toLowerCase();
    const mime = MIME[ext] || 'application/octet-stream';
    // Pictures over 2.5 MB are not kept, so the device's store is not filled by one photo.
    if (bytes.length > 2.5 * 1024 * 1024) { out[n] = { kind: 'image', mime, src: '', big: true }; return; }
    out[n] = { kind: 'image', mime, src: `data:${mime};base64,${base64(bytes)}` };
  });
  return out;
}

/** How the review reads a figure: its kind, and a chart's numbers, so it can check them against the text. */
export function figureForReview(fig, n) {
  if (!fig) return `[Figure ${n}]`;
  if (fig.kind === 'chart') {
    const rows = fig.series.map((s) => `${s.name}: ${fig.categories.map((c, i) => `${c} ${s.values[i] ?? '-'}`).join('; ')}`).join(' | ');
    return `[Figure ${n}, ${fig.type} chart${fig.title ? ` "${fig.title}"` : ''}. Data: ${rows}]`;
  }
  return `[Figure ${n}, a picture]`;
}

/** A chart's numbers as table rows, for the Word file next to a chart and for editing. */
export function chartRows(fig) {
  return [['', ...fig.series.map((s) => s.name)], ...fig.categories.map((c, i) => [c, ...fig.series.map((s) => (s.values[i] == null ? '' : String(s.values[i])))])];
}

/** A chart rebuilt from edited rows (first row the series names, first column the categories). */
export function chartFromRows(fig, rows) {
  const [head = [], ...body] = rows;
  const names = head.slice(1);
  return {
    ...fig,
    categories: body.map((r) => String(r[0] ?? '')),
    series: names.map((name, k) => ({ name: String(name || `Series ${k + 1}`), values: body.map((r) => { const v = Number(String(r[k + 1] ?? '').replace(',', '.')); return String(r[k + 1] ?? '').trim() === '' || Number.isNaN(v) ? null : v; }) })),
  };
}

/** The AI's answer about a chart, checked: only a title, a chart type and a caption; the numbers never change. */
export function chartAdvice(json, fig, nearby = '') {
  if (!json || typeof json !== 'object') return null;
  const type = ['bar', 'line', 'pie'].includes(json.type) ? json.type : fig.type;
  const title = String(json.title || '').replace(/\s+/g, ' ').trim().slice(0, 160);
  const caption = String(json.caption || '').replace(/\s+/g, ' ').trim().slice(0, 400);
  const why = String(json.why || '').replace(/\s+/g, ' ').trim().slice(0, 200);
  // A pie chart only makes sense for one series of parts of a whole.
  const safeType = type === 'pie' && fig.series.length > 1 ? fig.type : type;
  const nums = (s) => (s.match(/\d+(?:\.\d+)?/g) || []);
  const known = new Set([...fig.series.flatMap((s) => s.values.filter((v) => v != null).map(String)), ...nums(fig.title || ''), ...fig.categories.flatMap(nums), ...nums(String(nearby))]);
  // A caption may not bring in a number that neither the chart nor the text around it has (figure numbers aside).
  const invented = nums(caption.replace(/^(figure|fig\.?)\s*\d+/i, '')).filter((x) => !known.has(x));
  return { type: safeType, title: title || fig.title, caption: invented.length ? '' : caption, why };
}

export function chartPrompt(fig, n, nearby = '') {
  return `You are an editor of medical research papers. Improve Figure ${n} of a paper. Do not change any number.

The chart now: type ${fig.type}${fig.title ? `, title "${fig.title}"` : ', no title'}.
Its data: ${chartRows(fig).map((r) => r.join(' | ')).join('\n')}

The text around it in the paper:
<<<
${String(nearby).slice(0, 2500)}
>>>

Suggest the clearest chart type for this data (bar, line or pie; pie only for one series of parts of a whole), a short informative title, and a caption in the journal style "Figure ${n}. ..." that says what is shown, in whom, where and when, using only facts in the text or the data.
Reply with JSON only: {"type":"bar|line|pie","title":"...","caption":"Figure ${n}. ...","why":"under 15 words"}`;
}

const PALETTE = ['#233A8C', '#D08A2E', '#2F8F83', '#B4475A', '#6B5CA5', '#7A8B99'];
const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const fmt = (v) => (v == null ? '' : Math.abs(v) >= 100 || Number.isInteger(v) ? String(Math.round(v * 10) / 10) : String(Math.round(v * 100) / 100));

/** A chart drawn as SVG (bar, line or pie), the same on screen and in the Word file. */
export function chartSvg(fig, { width = 640, height = 400 } = {}) {
  const W = width;
  const H = height;
  const title = fig.title ? `<text x="${W / 2}" y="24" text-anchor="middle" font-size="16" font-weight="700" fill="#1b1b1b">${esc(fig.title)}</text>` : '';
  const top = fig.title ? 44 : 16;
  const legend = fig.series.length > 1 || fig.type === 'pie'
    ? (fig.type === 'pie' ? fig.categories : fig.series.map((s) => s.name)).map((name, i) => `<g transform="translate(${16 + (i % 4) * ((W - 32) / 4)},${H - 18 - Math.floor(i / 4) * 18})"><rect width="10" height="10" y="-9" fill="${PALETTE[i % PALETTE.length]}"/><text x="14" font-size="12" fill="#333">${esc(String(name).slice(0, 22))}</text></g>`).join('')
    : '';
  const legendRows = legend ? Math.ceil((fig.type === 'pie' ? fig.categories.length : fig.series.length) / 4) : 0;
  const bottom = 40 + legendRows * 18;
  let plot = '';
  if (fig.type === 'pie') {
    const vals = fig.series[0].values.map((v) => Math.max(0, v || 0));
    const sum = vals.reduce((a, b) => a + b, 0) || 1;
    const cx = W / 2; const cy = top + (H - top - bottom) / 2; const r = Math.min(W, H - top - bottom) / 2 - 8;
    let a = -Math.PI / 2;
    plot = vals.map((v, i) => {
      const b = a + (v / sum) * Math.PI * 2;
      const large = b - a > Math.PI ? 1 : 0;
      const p1 = [cx + r * Math.cos(a), cy + r * Math.sin(a)];
      const p2 = [cx + r * Math.cos(b), cy + r * Math.sin(b)];
      const mid = (a + b) / 2;
      const label = v ? `<text x="${cx + r * 0.62 * Math.cos(mid)}" y="${cy + r * 0.62 * Math.sin(mid) + 4}" text-anchor="middle" font-size="12" fill="#fff" font-weight="700">${fmt(v)}</text>` : '';
      const path = vals.length === 1 || v === sum ? `<circle cx="${cx}" cy="${cy}" r="${r}" fill="${PALETTE[i % PALETTE.length]}"/>` : `<path d="M${cx},${cy} L${p1[0]},${p1[1]} A${r},${r} 0 ${large} 1 ${p2[0]},${p2[1]} Z" fill="${PALETTE[i % PALETTE.length]}" stroke="#fff"/>`;
      a = b;
      return path + label;
    }).join('');
  } else {
    const all = fig.series.flatMap((s) => s.values).filter((v) => v != null);
    const max = Math.max(0, ...all) || 1;
    const min = Math.min(0, ...all);
    const left = 48; const right = 16;
    const pw = W - left - right; const ph = H - top - bottom;
    const y = (v) => top + ph - ((v - min) / (max - min || 1)) * ph;
    const ticks = Array.from({ length: 5 }, (_, i) => min + ((max - min) * i) / 4);
    const grid = ticks.map((t) => `<line x1="${left}" x2="${W - right}" y1="${y(t)}" y2="${y(t)}" stroke="#e3e3e3"/><text x="${left - 6}" y="${y(t) + 4}" text-anchor="end" font-size="11" fill="#555">${fmt(t)}</text>`).join('');
    const n = fig.categories.length || 1;
    const band = pw / n;
    const cats = fig.categories.map((c, i) => `<text x="${left + band * i + band / 2}" y="${top + ph + 16}" text-anchor="middle" font-size="11" fill="#333">${esc(String(c).slice(0, Math.max(6, Math.floor(band / 6))))}</text>`).join('');
    if (fig.type === 'line') {
      plot = fig.series.map((s, k) => {
        const pts = s.values.map((v, i) => (v == null ? null : [left + band * i + band / 2, y(v)])).filter(Boolean);
        return `<polyline fill="none" stroke="${PALETTE[k % PALETTE.length]}" stroke-width="2.5" points="${pts.map((p) => p.join(',')).join(' ')}"/>${pts.map((p) => `<circle cx="${p[0]}" cy="${p[1]}" r="3.5" fill="${PALETTE[k % PALETTE.length]}"/>`).join('')}`;
      }).join('');
    } else {
      const k = fig.series.length;
      const bw = Math.max(4, (band * 0.75) / k);
      plot = fig.series.map((s, j) => s.values.map((v, i) => {
        if (v == null) return '';
        const x = left + band * i + (band - bw * k) / 2 + bw * j;
        const y0 = y(Math.max(0, min)); const y1 = y(v);
        return `<rect x="${x}" y="${Math.min(y0, y1)}" width="${bw - 1}" height="${Math.abs(y0 - y1)}" fill="${PALETTE[j % PALETTE.length]}"/>${k <= 3 && n <= 10 ? `<text x="${x + (bw - 1) / 2}" y="${Math.min(y0, y1) - 4}" text-anchor="middle" font-size="11" fill="#333">${fmt(v)}</text>` : ''}`;
      }).join('')).join('');
    }
    plot = grid + `<line x1="${left}" x2="${W - right}" y1="${y(Math.max(0, min))}" y2="${y(Math.max(0, min))}" stroke="#999"/>` + plot + cats;
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" font-family="Arial, sans-serif"><rect width="${W}" height="${H}" fill="#fff"/>${title}${plot}${legend}</svg>`;
}
