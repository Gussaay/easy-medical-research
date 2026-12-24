// The Word file made ready to be drawn. The library that draws it reads three
// things differently from Word, and each shows on every page of a thesis:
//  - text in a paragraph with no named style lost the Normal style's font;
//  - a heading took the look of its linked character style over its own;
//  - Arabic runs were drawn in the Latin font, size and weight, though Word
//    keeps a separate set for right-to-left text.
// Only the copy that is drawn is changed, never the author's file.
// Pure functions, tested in layoutdoc.test.js.
import { childElements, getAttr, parseXml } from './writeback/xml.ts';

const kid = (el, name) => (el ? childElements(el).find((k) => k.local === name) || null : null);
const on = (el) => (el ? !/^(0|false|off)$/.test(getAttr(el.attrsRaw, 'w:val') || '') : undefined);

/** The right-to-left look named in a w:rPr: font, size, bold, italic. */
function rtlLook(rPr, theme) {
  const f = kid(rPr, 'rFonts');
  const th = f && getAttr(f.attrsRaw, 'w:cstheme');
  const out = { font: (th && theme[/major/i.test(th) ? 'major' : 'minor']) || (f && getAttr(f.attrsRaw, 'w:cs')) || undefined, size: undefined, b: on(kid(rPr, 'bCs')), i: on(kid(rPr, 'iCs')) };
  const s = kid(rPr, 'szCs');
  if (s) out.size = getAttr(s.attrsRaw, 'w:val') || undefined;
  return out;
}
const over = (a, b) => { const out = { ...a }; for (const k of ['font', 'size', 'b', 'i']) if (b[k] !== undefined) out[k] = b[k]; return out; };

/** Every style's right-to-left look, with what it inherits, and which paragraph style is the default. */
export function readStyles(stylesXml, themeXml = '') {
  const arab = (part) => (themeXml.match(new RegExp(`<a:${part}Font>[\\s\\S]*?</a:${part}Font>`))?.[0] || '').match(/script="Arab" typeface="([^"]+)"/)?.[1];
  const theme = { major: arab('major') || 'Times New Roman', minor: arab('minor') || 'Arial' };
  const root = parseXml(stylesXml);
  const raw = new Map();
  let base = {};
  let normal = '';
  for (const el of childElements(root)) {
    if (el.local === 'docDefaults') base = rtlLook(kid(kid(el, 'rPrDefault'), 'rPr') || { children: [] }, theme);
    if (el.local !== 'style') continue;
    const id = getAttr(el.attrsRaw, 'w:styleId') || '';
    const parent = kid(el, 'basedOn');
    raw.set(id, { up: parent ? getAttr(parent.attrsRaw, 'w:val') : null, look: rtlLook(kid(el, 'rPr') || { children: [] }, theme) });
    if (getAttr(el.attrsRaw, 'w:type') === 'paragraph' && /^(1|true|on)$/.test(getAttr(el.attrsRaw, 'w:default') || '')) normal = id;
  }
  const chain = (id, seen = 0) => { const s = raw.get(id); return !s || seen > 12 ? {} : over(chain(s.up, seen + 1), s.look); };
  return { normal, theme, para: (id) => over(base, chain(id || normal)), char: (id) => chain(id) };
}

const esc = (s) => String(s).replace(/&(?!\w+;)/g, '&amp;').replace(/"/g, '&quot;');

/** A document, header or footer part ready to draw. */
export function readyPart(xml, styles) {
  const edits = [];
  const walk = (el, style) => {
    let here = style;
    if (el.local === 'p' && !el.selfClosing) {
      const pPr = kid(el, 'pPr');
      const st = kid(pPr, 'pStyle');
      here = st ? getAttr(st.attrsRaw, 'w:val') : styles.normal;
      if (!st && styles.normal) {
        const s = `<w:pStyle w:val="${esc(styles.normal)}"/>`;
        if (!pPr) edits.push([el.openEnd, el.openEnd, `<w:pPr>${s}</w:pPr>`]);
        else if (pPr.selfClosing) edits.push([pPr.start, pPr.end, `<w:pPr>${s}</w:pPr>`]);
        else edits.push([pPr.openEnd, pPr.openEnd, s]);
      }
    } else if (el.local === 'r') {
      const rPr = kid(el, 'rPr');
      if (rPr && !rPr.selfClosing && on(kid(rPr, 'rtl'))) {
        const rs = kid(rPr, 'rStyle');
        const look = over(over(styles.para(here), rs ? styles.char(getAttr(rs.attrsRaw, 'w:val')) : {}), rtlLook(rPr, styles.theme));
        for (const k of childElements(rPr)) if (['rFonts', 'sz', 'b', 'i'].includes(k.local)) edits.push([k.start, k.end, '']);
        edits.push([rPr.openEnd, rPr.openEnd, `${look.font ? `<w:rFonts w:ascii="${esc(look.font)}"/>` : ''}<w:b w:val="${look.b ? 1 : 0}"/><w:i w:val="${look.i ? 1 : 0}"/>${look.size ? `<w:sz w:val="${look.size}"/>` : ''}`]);
      }
    }
    childElements(el).forEach((k) => walk(k, here));
  };
  walk(parseXml(xml), styles.normal);
  let out = xml;
  edits.sort((a, b) => b[0] - a[0] || b[1] - a[1]).forEach(([s, e, t]) => { out = out.slice(0, s) + t + out.slice(e); });
  return out;
}

/** styles.xml without the links that let a character style repaint its paragraph style. */
export const readyStyles = (xml) => xml.replace(/<w:link\b[^>]*\/>/g, '');
