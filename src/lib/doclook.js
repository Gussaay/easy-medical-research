// The look of the whole document, chosen in the editor's Formatting panel: letter, size, line
// spacing, headings, alignment, the line at the top of each page and the page numbers. One set of
// choices (doc.look) is drawn on the page and written into the Word file, so both show the same.
import { childElements, parseXml } from './writeback/xml.ts';

export const FONTS = ['Times New Roman', 'Arial', 'Calibri', 'Cambria', 'Garamond', 'Georgia', 'Simplified Arabic', 'Traditional Arabic'];
export const SPACINGS = [1, 1.15, 1.5, 2];
export const NUMBER_PLACES = [
  ['none', 'No page numbers', 'بلا أرقام صفحات'],
  ['bottom-center', 'Bottom, centre', 'أسفل الوسط'],
  ['bottom-right', 'Bottom, right', 'أسفل اليمين'],
  ['top-right', 'Top, right', 'أعلى اليمين'],
  ['top-center', 'Top, centre', 'أعلى الوسط'],
];
export const DEFAULT_LOOK = { font: 'Calibri', size: 11, line: 1.15, heading: 13, after: 6, align: 'justify', header: '', numbers: 'none' };

const num = (x, lo, hi) => (Number.isFinite(Number(x)) && x !== '' && x !== null ? Math.min(hi, Math.max(lo, Number(x))) : undefined);
/** Only choices that make sense, as they are kept. */
export function cleanLook(look = {}) {
  const out = {};
  if (look.font) out.font = String(look.font).replace(/[<>&"']/g, '').slice(0, 60);
  const size = num(look.size, 8, 24); if (size) out.size = size;
  const line = num(look.line, 1, 3); if (line) out.line = line;
  const heading = num(look.heading, 8, 36); if (heading) out.heading = heading;
  const after = num(look.after, 0, 24); if (after !== undefined) out.after = after;
  if (['left', 'right', 'center', 'justify'].includes(look.align)) out.align = look.align;
  if (look.header) out.header = String(look.header).slice(0, 160);
  if (NUMBER_PLACES.some(([k]) => k === look.numbers)) out.numbers = look.numbers;
  if (look.margins && ['top', 'bottom', 'left', 'right'].every((k) => num(look.margins[k], 283, 4000))) out.margins = look.margins;
  return out;
}
export const lookOf = (doc) => ({ ...DEFAULT_LOOK, ...cleanLook(doc?.look || {}) });

/** The look as the page's own style. */
export function lookStyle(look) {
  const l = { ...DEFAULT_LOOK, ...cleanLook(look || {}) };
  const px = (pt) => `${Math.round(pt * 1.36 * 10) / 10}px`;
  return {
    '--flow-font': `'${l.font}', Carlito, 'Times New Roman', serif`, '--flow-size': px(l.size), '--flow-line': String(Math.round(l.line * 1.25 * 100) / 100),
    '--flow-h': px(l.heading), '--flow-after': px(l.after), '--flow-align': l.align === 'left' ? 'start' : l.align,
  };
}

const JC = { left: 'left', right: 'right', center: 'center', justify: 'both' };
/** Word's code for the choices made, for a file of its own. */
export function lookWord(look) {
  const l = { ...DEFAULT_LOOK, ...cleanLook(look || {}) };
  return { ...l, sz: Math.round(l.size * 2), hsz: Math.round(l.heading * 2), lineTw: Math.round(l.line * 240), afterTw: Math.round(l.after * 20), jc: JC[l.align] };
}

/** The size most of a file's words are written in, in half points: the word's own, else its paragraph style's, else the file's. */
function bodySize(xml, styles) {
  const usual = styles.match(/<w:docDefaults>[\s\S]*?<w:sz w:val="(\d+)"/)?.[1] || '';
  const named = new Map([...styles.matchAll(/<w:style\b[^>]*w:type="paragraph"[^>]*>[\s\S]*?<\/w:style>/g)].map(([m]) => [m.match(/w:styleId="([^"]*)"/)?.[1], { size: m.match(/<w:sz w:val="(\d+)"/)?.[1], on: m.match(/<w:basedOn w:val="([^"]*)"/)?.[1], first: /w:default="1"/.test(m.slice(0, 200)) }]));
  const first = [...named].find(([, x]) => x.first)?.[0];
  const ofStyle = (id) => { for (let k = 0, at = id || first; at && k < 12; k += 1) { const x = named.get(at); if (x?.size) return x.size; at = x?.on; } return usual; };
  const seen = new Map();
  for (const [p] of xml.matchAll(/<w:p[ >](?:(?!<w:p[ >])[\s\S])*?<\/w:p>/g)) {
    const style = ofStyle(p.match(/<w:pStyle w:val="([^"]*)"/)?.[1]);
    for (const m of p.matchAll(/<w:r\b[^>]*>([\s\S]*?)<\/w:r>/g)) {
      const sz = m[1].match(/<w:sz w:val="(\d+)"/)?.[1] || style;
      const words = (m[1].match(/<w:t(?: [^>]*)?>[^<]*/g) || []).join('').length;
      if (sz) seen.set(sz, (seen.get(sz) || 0) + words);
    }
  }
  return [...seen].sort((x, y) => y[1] - x[1])[0]?.[0] || usual;
}

/**
 * The choices written into the author's own Word file. Only what was chosen changes: the letter
 * everywhere, the size of the running text (headings and the first page keep theirs unless a heading
 * size was chosen), the space between lines outside tables. parts: the unzipped file, changed in place.
 */
export function lookIntoParts(parts, look) {
  const l = cleanLook(look || {});
  if (!Object.keys(l).length) return parts;
  const dec = new TextDecoder();
  const enc = new TextEncoder();
  const read = (k) => (parts[k] ? dec.decode(parts[k]) : '');
  let xml = read('word/document.xml');
  let styles = read('word/styles.xml');
  if (l.font) {
    const fonts = `w:ascii="${l.font}" w:hAnsi="${l.font}" w:cs="${l.font}"`;
    const put = (s) => s.replace(/<w:rFonts\b[^>]*\/>/g, (m) => (/w:(ascii|hAnsi)="(Symbol|Wingdings[^"]*)"/.test(m) ? m : `<w:rFonts ${fonts}/>`));
    xml = put(xml);
    styles = put(styles);
    if (!/<w:docDefaults>[\s\S]*?<w:rFonts/.test(styles)) styles = styles.replace(/(<w:style\b[^>]*w:default="1"[^>]*w:styleId="Normal"[^>]*>(?:(?!<\/w:style>)[\s\S])*?<w:rPr>)/, `$1<w:rFonts ${fonts}/>`);
  }
  if (l.size) {
    const was = bodySize(xml, styles);
    const want = String(Math.round(l.size * 2));
    if (was) {
      const re = new RegExp(`(<w:sz(?:Cs)? w:val=")${was}(")`, 'g');
      xml = xml.replace(re, `$1${want}$2`);
      styles = styles.replace(re, `$1${want}$2`);
    } else { // the file names no size at all
      styles = styles.replace(/(<w:docDefaults>[\s\S]*?<w:rPrDefault>\s*<w:rPr>(?:(?!<\/w:rPr>)[\s\S])*)(<\/w:rPr>)/, `$1<w:sz w:val="${want}"/><w:szCs w:val="${want}"/>$2`);
    }
  }
  if (l.line || l.after !== undefined || l.align) {
    const root = parseXml(xml);
    const body = childElements(root).find((k) => k.local === 'body');
    const edits = [];
    const change = (inner) => {
      let s = inner;
      if (l.line || l.after !== undefined) {
        const old = s.match(/<w:spacing\b[^>]*\/>/)?.[0] || '';
        const keep = [...old.matchAll(/w:(\w+)="([^"]*)"/g)].filter(([, k]) => !(l.line && /^(line|lineRule)$/.test(k)) && !(l.after !== undefined && /^after/.test(k)));
        const next = `<w:spacing ${[...keep.map(([m]) => m), ...(l.after !== undefined ? [`w:after="${l.after * 20}"`] : []), ...(l.line ? [`w:line="${Math.round(l.line * 240)}" w:lineRule="auto"`] : [])].join(' ')}/>`;
        s = old ? s.replace(old, next) : s.replace(/(?=<w:(ind|contextualSpacing|mirrorIndents|suppressOverlap|jc|textDirection|textAlignment|textboxTightWrap|outlineLvl|divId|cnfStyle|rPr|sectPr|pPrChange)\b)|$/, next);
      }
      return s;
    };
    childElements(body).filter((k) => k.local === 'p').forEach((p) => {
      const raw = xml.slice(p.start, p.end);
      const words = raw.replace(/<[^>]+>/g, '').trim();
      if (words.split(/\s+/).length < 12 && !l.line) return;
      const pPr = childElements(p).find((k) => k.local === 'pPr');
      const centred = pPr && /<w:jc w:val="center"/.test(xml.slice(pPr.start, pPr.end));
      if (centred) return;
      if (!pPr) { if (!p.selfClosing) edits.push([p.openEnd, p.openEnd, `<w:pPr>${change('')}</w:pPr>`]); return; }
      if (pPr.selfClosing) { edits.push([pPr.start, pPr.end, `<w:pPr>${change('')}</w:pPr>`]); return; }
      const end = pPr.end - '</w:pPr>'.length;
      let inner = change(xml.slice(pPr.openEnd, end));
      if (l.align && words.split(/\s+/).length >= 12) {
        const jc = `<w:jc w:val="${JC[l.align]}"/>`;
        inner = /<w:jc\b[^>]*\/>/.test(inner) ? inner.replace(/<w:jc\b[^>]*\/>/, jc) : inner.replace(/(?=<w:(textDirection|textAlignment|textboxTightWrap|outlineLvl|divId|cnfStyle|rPr|sectPr|pPrChange)\b)|$/, jc);
      }
      edits.push([pPr.openEnd, end, inner]);
    });
    edits.sort((a, b) => b[0] - a[0]).forEach(([a, b, s]) => { xml = xml.slice(0, a) + s + xml.slice(b); });
  }
  if (l.margins) {
    const tw = l.margins;
    xml = xml.replace(/<w:pgMar\b[^>]*\/>/g, (m) => ['top', 'bottom', 'left', 'right'].reduce((s, k) => (new RegExp(`w:${k}="`).test(s) ? s.replace(new RegExp(`w:${k}="[^"]*"`), `w:${k}="${tw[k]}"`) : s.replace('/>', ` w:${k}="${tw[k]}"/>`)), m));
  }
  if (l.heading) styles = styles.replace(/<w:style\b[^>]*w:styleId="Heading[123]"[^>]*>[\s\S]*?<\/w:style>/g, (m) => m.replace(/(<w:sz(?:Cs)? w:val=")\d+(")/g, `$1${Math.round(l.heading * 2)}$2`));
  parseXml(xml);
  parts['word/document.xml'] = enc.encode(xml);
  if (styles) parts['word/styles.xml'] = enc.encode(styles);
  return parts;
}
