// The author's own Word file, kept as it came, with the edits written into it.
//
// The editable paper (tracked.js) is a list of plain paragraphs. The uploaded
// .docx holds everything else: the cover page, fonts, spacing, merged cells,
// headers, page numbers. This module ties the two together. It reads the file
// into the same lines the paper was made from, remembering which piece of the
// file every character came from, and then writes only the changed words back.
// Whatever was not edited stays byte for byte as the author uploaded it.
// Pure functions, tested in layoutdoc.test.js.
import { childElements, decodeEntities, escapeText, parseXml } from './writeback/xml.ts';
import { ensureNamespaces, maxRevisionId } from './writeback/apply.ts';
import { figureMarker, figureNumber, isFigure } from './figures.js';
import { isTableRow, makeRow, rowCells } from './tables.js';
import { isHeading, wordDiff } from './tracked.js';

const TOKEN = /<(\/?)w:(tbl|tr|tc|p)\b[^>]*?(\/?)>|<w:t(?:\s[^>]*)?>([^<]*)<\/w:t>|<w:tab\/>|<w:br\b[^>]*\/>|<(?:a:blip\b[^>]*?r:embed|c:chart\b[^>]*?r:id|v:imagedata\b[^>]*?r:id)="([^"]+)"/g;
const isSpace = (c) => /\s/.test(c);

/** Characters with runs of white space made one space, each keeping where it came from. */
function normalise(chars) {
  const out = [];
  for (const ch of chars) {
    if (!isSpace(ch.c)) { out.push(ch); continue; }
    const last = out[out.length - 1];
    if (!last) continue;
    if (last.c === ' ' && last.space) last.refs = last.refs.concat(ch.refs);
    else out.push({ c: ' ', space: true, refs: ch.refs });
  }
  while (out.length && out[out.length - 1].space) out.pop();
  return out;
}

const plain = (s) => [...Array(s.length)].map((_, i) => ({ c: s[i], refs: [] }));
const textOf = (chars) => chars.map((x) => x.c).join('');

/**
 * The file's lines, exactly as docxXmlToText and toParagraphs give them, each
 * with its source: { kind: 'text' | 'row' | 'figure', text, at, chars | cells }.
 * at is an offset in the xml inside the paragraph, row or drawing.
 */
export function sourceLines(xml) {
  // Word keeps an older copy of each drawing for old readers. It is blanked, not cut, so offsets hold.
  const body = String(xml).replace(/<mc:Fallback\b[^>]*>[\s\S]*?<\/mc:Fallback>/g, (s) => ' '.repeat(s.length));
  const lines = [];
  const toks = [];
  let figures = 0;
  let depth = 0;
  let para = [];
  let cell = [];
  let row = [];
  let rowAt = 0;
  let cellAt = 0;
  const flush = () => {
    let part = [];
    const push = () => {
      const chars = normalise(part);
      part = [];
      if (!chars.length) return;
      const at = chars.find((x) => x.refs.length)?.refs[0][0];
      lines.push({ kind: 'text', text: textOf(chars), chars, at: at === undefined ? null : toks[at].start });
    };
    for (const ch of para) { if (ch.c === '\n') push(); else part.push(ch); }
    push();
    para = [];
  };
  const toCell = () => { const chars = normalise(para); if (chars.length) cell.push(chars); para = []; };
  for (const m of body.matchAll(TOKEN)) {
    const [whole, close, tag, self, text, rid] = m;
    if (rid !== undefined) {
      if (depth) continue;
      flush();
      figures += 1;
      lines.push({ kind: 'figure', text: figureMarker(figures), n: figures, rid, at: m.index });
      continue;
    }
    if (text !== undefined) {
      const t = decodeEntities(text);
      const id = toks.length;
      toks.push({ start: m.index, text: t });
      for (let i = 0; i < t.length; i += 1) para.push({ c: t[i], refs: [[id, i]] });
      continue;
    }
    if (whole.startsWith('<w:tab')) { para.push({ c: '\t', refs: [] }); continue; }
    if (whole.startsWith('<w:br')) { para.push({ c: depth ? ' ' : '\n', refs: [] }); continue; }
    if (self) continue;
    if (tag === 'tbl') { depth = Math.max(0, depth + (close ? -1 : 1)); continue; }
    if (depth > 1) { if (close && (tag === 'p' || tag === 'tc')) toCell(); continue; }
    if (tag === 'p' && close) { if (depth) toCell(); else flush(); }
    else if (tag === 'tc' && !close) cellAt = m.index;
    else if (tag === 'tc' && close) {
      const chars = cell.flatMap((c, i) => (i ? [...plain(' / '), ...c] : c)).map((x) => (x.c === '|' ? { ...x, c: '/' } : x));
      row.push({ chars, text: textOf(chars), at: cellAt });
      cell = [];
    } else if (tag === 'tr' && !close) { row = []; rowAt = m.index; }
    else if (tag === 'tr' && close) {
      if (row.some((c) => c.text)) lines.push({ kind: 'row', text: makeRow(row.map((c) => c.text)).replace(/\s+/g, ' '), cells: row, at: rowAt });
      row = [];
    }
  }
  flush();
  return { lines, toks };
}

/**
 * Which paragraph of the paper each line of the file became: a list of
 * paragraph ids, null for a line the author has since removed. Papers read
 * since this was added carry doc.src; older ones are matched by their words.
 * null when the file and the paper are not the same document.
 */
export function linkLines(doc, lines) {
  const paras = doc?.paras || [];
  const ids = new Set(paras.map((p) => p.id));
  if (Array.isArray(doc?.src) && doc.src.length && doc.src.length <= lines.length) {
    const kept = doc.src.filter((id) => ids.has(id)).length;
    const byId = new Map(paras.map((p) => [p.id, p]));
    const same = doc.src.filter((id, i) => byId.get(id)?.o === lines[i].text).length;
    if (kept && same >= Math.min(3, kept * 0.3)) return doc.src.map((id) => (ids.has(id) ? id : null));
  }
  const a = lines.map((l) => l.text);
  const b = paras.map((p) => p.o);
  if (!a.length || !b.length) return null;
  const out = new Array(a.length).fill(null);
  let hits = 0;
  // Greedy in order, looking a little ahead on both sides: the two lists are nearly equal.
  let i = 0;
  let j = 0;
  const pairGap = (i0, i1, j0, j1) => { if (i1 - i0 === j1 - j0) for (let k = 0; k < i1 - i0; k += 1) if (b[j0 + k]) out[i0 + k] = paras[j0 + k].id; };
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) { out[i] = paras[j].id; hits += 1; i += 1; j += 1; continue; }
    let found = null;
    for (let d = 1; d <= 60 && !found; d += 1) {
      for (let x = 0; x <= d; x += 1) {
        const y = d - x;
        if (i + x < a.length && j + y < b.length && a[i + x] === b[j + y] && (a[i + x].length > 12 || a[i + x + 1] === b[j + y + 1])) { found = [i + x, j + y]; break; }
      }
    }
    if (!found) break;
    pairGap(i, found[0], j, found[1]);
    [i, j] = found;
  }
  if (hits < b.length * 0.6 || hits < a.length * 0.5) return null;
  if (a.length - i === b.length - j) pairGap(i, a.length, j, b.length);
  // Lines past the end of what was matched belong to a paper cut at its length limit: leave them alone.
  else if (j >= b.length) out.length = i;
  return out;
}

/**
 * Changed words laid over the pieces of text they belong to. pieces is
 * { id: text }; chars is the line with its refs. base is the text already
 * agreed, now the text with the waiting change. Returns { [id]: atoms } where
 * an atom is { c, st: 'eq' | 'ins' | 'del', f }, and loose: words with no
 * piece to stand in (an empty cell).
 */
export function overlay(chars, pieceText, base, now, marks = []) {
  const atoms = new Map();
  for (const ch of chars) {
    for (const [id] of ch.refs) {
      if (!atoms.has(id)) atoms.set(id, [...Array(pieceText(id).length)].map((_, i) => ({ c: pieceText(id)[i], st: 'eq', id })));
    }
  }
  const lookup = new Map([...atoms].map(([id, list]) => [id, [...list]]));
  let seq = chars.map((ch) => ({ c: ch.c, atoms: ch.refs.map(([id, i]) => lookup.get(id)[i]) }));
  let loose = [];
  const pass = (target, delSt, insSt) => {
    const from = seq.map((x) => x.c).join('');
    if (from === target) return;
    const out = [];
    let k = 0;
    let prev = null;
    for (const [op, text] of wordDiff(from, target)) {
      if (op !== '+') {
        for (let n = 0; n < text.length; n += 1, k += 1) {
          const x = seq[k];
          if (op === '=') out.push(x); else x.atoms.forEach((a) => { a.st = delSt; });
          if (x.atoms.length) prev = x.atoms[x.atoms.length - 1];
        }
        continue;
      }
      const added = [...Array(text.length)].map((_, n) => ({ c: text[n], st: insSt, id: null }));
      const next = seq.slice(k).find((x) => x.atoms.length)?.atoms[0] || null;
      // After a space, new words take the look of the words that follow ("Methods: |we did").
      const useNext = next && (!prev || (prev.id !== next.id && isSpace(prev.c) && prev.st === 'eq'));
      const by = useNext ? next : prev;
      if (by) {
        const list = atoms.get(by.id);
        added.forEach((a) => { a.id = by.id; });
        list.splice(list.indexOf(by) + (useNext ? 0 : 1), 0, ...added);
        if (!useNext) prev = added[added.length - 1];
      } else loose = loose.concat(added);
      added.forEach((a) => out.push({ c: a.c, atoms: [a] }));
    }
    seq = out;
  };
  pass(base, 'gone', 'eq');
  pass(now, 'del', 'ins');
  for (const m of marks) for (let k = m.s; k < m.e && k < seq.length; k += 1) seq[k].atoms.forEach((a) => { a.f = { ...a.f, ...m.f }; });
  const result = new Map([...atoms].map(([id, list]) => [id, list.filter((a) => a.st !== 'gone')]));
  return { pieces: result, loose };
}

const fKey = (f) => (f ? JSON.stringify(f) : '');
/** Atoms next to each other with the same state and look, joined. */
export function group(atoms) {
  const out = [];
  for (const a of atoms) {
    const last = out[out.length - 1];
    if (last && last.st === a.st && fKey(last.f) === fKey(a.f)) last.text += a.c;
    else out.push({ st: a.st, f: a.f, text: a.c });
  }
  return out;
}

/** Bold, italic and the like, kept against the words they were set on and moved when those words move. */
export function marksFor(fmt, now) {
  if (!fmt?.marks?.length) return [];
  if (fmt.txt === now) return fmt.marks;
  const map = [];
  let k = 0;
  for (const [op, text] of wordDiff(fmt.txt || '', now)) {
    if (op === '+') { k += text.length; continue; }
    for (let i = 0; i < text.length; i += 1) map.push(op === '=' ? k++ : -1);
  }
  const out = [];
  for (const m of fmt.marks) {
    for (let i = m.s; i < m.e; i += 1) {
      const at = map[i];
      if (at === undefined || at < 0) continue;
      const last = out[out.length - 1];
      if (last && last.e === at && last.f === m.f) last.e += 1; else out.push({ s: at, e: at + 1, f: m.f });
    }
  }
  return out;
}

/** What a paragraph reads as in a view: the agreed text and the text with its waiting change. */
export function stagesOf(p, mode) {
  const now = p.t ?? p.o;
  if (mode === 'original') return [p.o, p.o];
  if (mode === 'clean') return [now, now];
  return [p.o, now];
}

// ---------- writing the Word file ----------

const RPR = ['rStyle', 'rFonts', 'b', 'bCs', 'i', 'iCs', 'caps', 'smallCaps', 'strike', 'dstrike', 'outline', 'shadow', 'emboss', 'imprint', 'noProof', 'snapToGrid', 'vanish', 'webHidden', 'color', 'spacing', 'w', 'kern', 'position', 'sz', 'szCs', 'highlight', 'u', 'effect', 'bdr', 'shd', 'fitText', 'vertAlign', 'rtl', 'cs', 'em', 'lang', 'eastAsianLayout', 'specVanish', 'oMath'];
const PPR = ['pStyle', 'keepNext', 'keepLines', 'pageBreakBefore', 'framePr', 'widowControl', 'numPr', 'suppressLineNumbers', 'pBdr', 'shd', 'tabs', 'suppressAutoHyphens', 'kinsoku', 'wordWrap', 'overflowPunct', 'topLinePunct', 'autoSpaceDE', 'autoSpaceDN', 'bidi', 'adjustRightInd', 'snapToGrid', 'spacing', 'ind', 'contextualSpacing', 'mirrorIndents', 'suppressOverlap', 'jc', 'textDirection', 'textAlignment', 'textboxTightWrap', 'outlineLvl', 'divId', 'cnfStyle', 'rPr', 'sectPr', 'pPrChange'];

/** A properties element with some of its children set (string) or taken out (null), in the order Word wants. */
function withProps(xml, name, order, change) {
  const node = xml ? parseXml(xml) : null;
  const kids = node ? childElements(node).map((k) => [k.local, xml.slice(k.start, k.end)]) : [];
  const next = kids.filter(([k]) => !(k in change));
  for (const [k, v] of Object.entries(change)) if (v) next.push([k, v]);
  const rank = (k) => { const i = order.indexOf(k); return i < 0 ? order.length : i; };
  next.sort((a, b) => rank(a[0]) - rank(b[0]));
  return next.length ? `<w:${name}>${next.map((x) => x[1]).join('')}</w:${name}>` : '';
}

function lookProps(f) {
  if (!f) return null;
  const c = {};
  const flag = (k, on) => { c[k] = `<w:${k}${on ? '' : ' w:val="0"'}/>`; };
  if ('b' in f) { flag('b', f.b); flag('bCs', f.b); }
  if ('i' in f) { flag('i', f.i); flag('iCs', f.i); }
  if ('u' in f) c.u = `<w:u w:val="${f.u ? 'single' : 'none'}"/>`;
  if ('v' in f) c.vertAlign = f.v ? `<w:vertAlign w:val="${f.v === 'sup' ? 'superscript' : 'subscript'}"/>` : null;
  return c;
}
const runProps = (rPr, f) => (f ? withProps(rPr, 'rPr', RPR, lookProps(f)) : rPr);
const JC = { left: 'left', right: 'right', center: 'center', justify: 'both' };

/** The heading styles this file has: { 0: normal, 1: 'Heading1', ... } by their Word names. */
export function headingStyles(stylesXml) {
  const out = {};
  for (const m of String(stylesXml || '').matchAll(/<w:style\b([^>]*)>([\s\S]*?)<\/w:style>/g)) {
    if (!/w:type="paragraph"/.test(m[1])) continue;
    const id = m[1].match(/w:styleId="([^"]+)"/)?.[1];
    const name = (m[2].match(/<w:name w:val="([^"]+)"/)?.[1] || '').toLowerCase();
    if (/w:default="(1|true)"/.test(m[1])) out[0] = id;
    const h = name.match(/^heading ([1-4])$/);
    if (h) out[h[1]] = id;
  }
  return out;
}

const NS_PIC = 'http://schemas.openxmlformats.org/drawingml/2006/picture';
const drawingXml = (rid, n, cx, cy) => `<w:drawing><wp:inline xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" distT="0" distB="0" distL="0" distR="0"><wp:extent cx="${cx}" cy="${cy}"/><wp:docPr id="${9000 + n}" name="Figure ${n}"/><a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><a:graphicData uri="${NS_PIC}"><pic:pic xmlns:pic="${NS_PIC}"><pic:nvPicPr><pic:cNvPr id="${9000 + n}" name="figure${n}"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" r:embed="${rid}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing>`;

/** Every element with its parent, by where it starts. */
function index(root) {
  const byStart = new Map();
  const walk = (el, parent) => { el.up = parent; byStart.set(el.start, el); for (const k of childElements(el)) walk(k, el); };
  walk(root, null);
  return byStart;
}
const up = (el, name) => { let x = el; while (x && x.local !== name) x = x.up; return x; };
const has = (el, names) => { for (const k of childElements(el)) if (names.includes(k.local) || has(k, names)) return true; return false; };
const kid = (el, name) => (el ? childElements(el).find((k) => k.local === name) || null : null);

/**
 * document.xml with the paper's edits in it. mode: 'tracked' leaves each
 * waiting change as a Word tracked change, 'clean' takes them all in,
 * 'original' leaves them all out. figures: { [n]: { rid, w, h } } for
 * pictures edited in the app. Returns the new xml, or null when the paper and
 * the file do not match.
 */
export function layoutXml(xml, doc, { mode = 'tracked', author = 'Easy Research Assistant', date = new Date(), figures = {}, styles = {} } = {}) {
  const { lines, toks } = sourceLines(xml);
  const link = linkLines(doc, lines);
  if (!link) return null;
  const root = parseXml(xml);
  const byStart = index(root);
  const cut = (el) => xml.slice(el.start, el.end);
  const byId = new Map(doc.paras.map((p) => [p.id, p]));
  const lineOf = new Map();
  link.forEach((id, i) => { if (id) lineOf.set(id, i); });

  let rev = maxRevisionId(xml) + 1;
  const when = date.toISOString().replace(/\.\d+Z$/, 'Z');
  const attrs = (by) => `w:id="${rev++}" w:author="${escapeText(by || author).replace(/"/g, '&quot;')}" w:date="${when}"`;
  const edits = []; // { start, end, xml, seq }
  const put = (start, end, s) => edits.push({ start, end, xml: s, seq: edits.length });

  const t = (text, del) => `<w:${del ? 'delText' : 't'} xml:space="preserve">${escapeText(text)}</w:${del ? 'delText' : 't'}>`;
  const wrap = (st, by, inner, tracked) => (st === 'ins' && !tracked ? `<w:ins ${attrs(by)}>${inner}</w:ins>` : st === 'del' ? `<w:del ${attrs(by)}>${inner}</w:del>` : inner);
  const plainRuns = (atoms, rPr, by) => group(atoms).map((g) => wrap(g.st, by, `<w:r>${runProps(rPr, g.f)}${t(g.text, g.st === 'del')}</w:r>`)).join('');
  const rPrOf = (run) => { const r = kid(run, 'rPr'); return r ? cut(r) : ''; };

  // Runs with changed words are gathered first, then each is written once.
  const newText = new Map();
  const doneBy = new Map();
  const place = (chars, base, now, by, marks) => {
    const out = overlay(chars, (id) => toks[id].text, base, now, marks);
    out.pieces.forEach((atoms, id) => { newText.set(id, atoms); doneBy.set(id, by); });
    return out.loose;
  };
  const same = (text, base, now, marks) => text === base && base === now && !marks.length;

  const pChange = new Map(); // paragraph start -> { props, mark }
  const paraLook = (p, el) => {
    const f = doc.fmt?.[p.id];
    if (!f || mode === 'original' || (!f.align && f.style === undefined)) return;
    const c = {};
    const pPr = kid(el, 'pPr');
    const rtl = pPr && kid(pPr, 'bidi');
    // Word reads left and right the other way round in a right-to-left paragraph.
    if (f.align) c.jc = `<w:jc w:val="${rtl && f.align === 'left' ? 'right' : rtl && f.align === 'right' ? 'left' : JC[f.align]}"/>`;
    if (f.style !== undefined && styles[f.style]) c.pStyle = `<w:pStyle w:val="${styles[f.style]}"/>`;
    pChange.set(el, { ...(pChange.get(el) || {}), props: c });
  };

  const gone = new Map(); // paragraph -> how many of its lines went, and whether they are still waiting
  const count = new Map();
  lines.forEach((l, i) => {
    if (l.kind !== 'text' || l.at === null) return;
    const el = up(byStart.get(l.at), 'p');
    count.set(el, (count.get(el) || 0) + 1);
    if (i >= link.length) return;
    const p = byId.get(link[i]);
    const [base, now] = p ? stagesOf(p, mode) : ['', ''];
    const marks = p && mode !== 'original' ? marksFor(doc.fmt?.[p.id], now) : [];
    if (p) paraLook(p, el);
    if (same(l.text, base, now, marks)) return;
    place(l.chars, base, now, p?.by, marks);
    if (!now) { const g = gone.get(el) || { n: 0, waiting: false, by: '' }; g.n += 1; if (base) { g.waiting = true; g.by = p.by; } gone.set(el, g); }
  });
  const removed = [];
  gone.forEach((g, el) => {
    if (g.n < count.get(el)) return;
    const box = el.up;
    if (box.local === 'tc' && childElements(box).filter((k) => k.local === 'p').length < 2) return;
    // A paragraph that also holds a picture, a page break or a section's end keeps its place.
    if (has(el, ['drawing', 'pict', 'object', 'sectPr', 'br'])) return;
    if (g.waiting) pChange.set(el, { ...(pChange.get(el) || {}), mark: `<w:del ${attrs(g.by)}/>` });
    else { put(el.start, el.end, ''); removed.push(el); }
  });

  lines.forEach((l, i) => {
    if (i >= link.length || l.kind === 'text') return;
    const p = byId.get(link[i]);
    const [base, now] = p ? stagesOf(p, mode) : ['', ''];
    if (l.kind === 'figure') {
      const run = up(byStart.get(l.at), 'r');
      if (!run) return;
      const pic = mode !== 'original' && now ? figures[l.n] : null;
      if (pic) {
        const ext = cut(run).match(/<wp:extent\b[^>]*\bcx="(\d+)"/);
        const cx = ext ? Number(ext[1]) : Math.min(5760000, (pic.w || 640) * 9525);
        put(run.start, run.end, `<w:r>${rPrOf(run)}${drawingXml(pic.rid, l.n, cx, Math.round(cx * ((pic.h || 400) / (pic.w || 640))))}</w:r>`);
      } else if (!now) put(run.start, run.end, base ? `<w:del ${attrs(p.by)}>${cut(run)}</w:del>` : '');
      return;
    }
    // A table row: each cell compared with the same cell.
    const tr = byStart.get(l.at);
    if (!now && !base) {
      const tbl = up(tr, 'tbl');
      const rows = childElements(tbl).filter((k) => k.local === 'tr');
      const all = rows.every((r) => { const k = lines.findIndex((x) => x.kind === 'row' && x.at === r.start); if (k < 0) return true; if (k >= link.length) return false; const q = byId.get(link[k]); return !q || (!stagesOf(q, mode)[0] && !stagesOf(q, mode)[1]); });
      const el = all ? tbl : tr;
      if (!removed.includes(el)) { put(el.start, el.end, ''); removed.push(el); }
      return;
    }
    if (!now) {
      const pr = kid(tr, 'trPr');
      const mark = `<w:del ${attrs(p.by)}/>`;
      if (!pr) put(tr.openEnd, tr.openEnd, `<w:trPr>${mark}</w:trPr>`);
      else if (pr.selfClosing) put(pr.start, pr.end, `<w:trPr>${mark}</w:trPr>`);
      else put(pr.end - '</w:trPr>'.length, pr.end - '</w:trPr>'.length, mark);
      l.cells.forEach((c) => { if (c.text) place(c.chars, c.text, '', p.by, []); });
      return;
    }
    const a = isTableRow(base) ? rowCells(base) : l.cells.map((c) => c.text);
    const b = rowCells(now);
    const cellFmt = mode !== 'original' ? doc.fmt?.[p.id]?.cells : null;
    l.cells.forEach((c, k) => {
      const cb = a[k] ?? c.text;
      const cn = b[k] ?? '';
      const marks = marksFor(cellFmt?.[k], cn);
      const pe = childElements(byStart.get(c.at)).find((x) => x.local === 'p');
      if (cellFmt?.[k]?.align && pe) pChange.set(pe, { props: { jc: `<w:jc w:val="${JC[cellFmt[k].align]}"/>` } });
      if (same(c.text, cb, cn, marks)) return;
      const loose = place(c.chars, cb, cn, p.by, marks);
      if (loose.length && pe) {
        const mark = kid(kid(pe, 'pPr'), 'rPr');
        const runs = plainRuns(loose, mark ? cut(mark) : '', p.by);
        if (pe.selfClosing) put(pe.start, pe.end, `<w:p${pe.attrsRaw}>${runs}</w:p>`);
        else put(pe.end - '</w:p>'.length, pe.end - '</w:p>'.length, runs);
      }
    });
  });

  // The runs whose words changed.
  const runs = new Map();
  newText.forEach((atoms, id) => {
    const el = byStart.get(toks[id].start);
    const run = up(el, 'r');
    if (!run) return;
    if (!runs.has(run)) runs.set(run, new Map());
    runs.get(run).set(el.start, id);
  });
  runs.forEach((ids, run) => {
    const rPr = rPrOf(run);
    const inIns = Boolean(up(run, 'ins'));
    const open = `<w:r${run.attrsRaw}>`;
    const out = [];
    const add = (st, f, by, inner) => {
      const last = out[out.length - 1];
      if (last && last.st === st && fKey(last.f) === fKey(f)) last.inner += inner; else out.push({ st, f, by, inner });
    };
    for (const k of childElements(run)) {
      if (k.local === 'rPr') continue;
      const id = ids.get(k.start);
      if (id === undefined) { add('eq', undefined, '', cut(k)); continue; }
      for (const g of group(newText.get(id))) add(g.st, g.f, doneBy.get(id), t(g.text, g.st === 'del'));
    }
    put(run.start, run.end, out.map((x) => wrap(x.st, x.by, `${open}${runProps(rPr, x.f)}${x.inner}</w:r>`, inIns)).join(''));
  });

  pChange.forEach((c, el) => {
    const pPr = kid(el, 'pPr');
    const change = { ...(c.props || {}) };
    if (c.mark) {
      const r = kid(pPr, 'rPr');
      const inner = r && !r.selfClosing ? xml.slice(r.openEnd, r.end - '</w:rPr>'.length) : '';
      change.rPr = `<w:rPr>${c.mark}${inner}</w:rPr>`;
    }
    const s = withProps(pPr ? cut(pPr) : '', 'pPr', PPR, change);
    if (pPr) put(pPr.start, pPr.end, s); else put(el.openEnd, el.openEnd, s);
  });

  // ---------- paragraphs and rows the file never had ----------
  const looksHeading = (l) => l.kind === 'text' && l.at !== null && isHeading(l.text);
  // The one before it first: a paragraph added at a chapter's end is not a reference entry.
  const near = (i, ok) => { for (let d = i; d >= 0; d -= 1) if (ok(lines[d])) return lines[d]; return lines.slice(i + 1).find(ok) || null; };
  const template = (i, text) => {
    const h = isHeading(text);
    const own = (l) => l && l.kind === 'text' && l.at !== null && !up(byStart.get(l.at), 'txbxContent');
    const l = near(i, (x) => own(x) && (h ? looksHeading(x) : !looksHeading(x) && x.text.length > 40)) || near(i, own);
    if (!l) return { pPr: '', rPr: '' };
    const el = up(byStart.get(l.at), 'p');
    const size = new Map();
    l.chars.forEach((c) => c.refs.forEach(([id]) => size.set(id, (size.get(id) || 0) + 1)));
    const main = [...size].sort((x, y) => y[1] - x[1])[0][0];
    const pPr = kid(el, 'pPr');
    return { pPr: pPr ? withProps(cut(pPr), 'pPr', PPR, { sectPr: null, numPr: null, pageBreakBefore: null, pPrChange: null }) : '', rPr: rPrOf(up(byStart.get(toks[main].start), 'r')) };
  };
  function freshPieces(base, now, marks) {
    const list = wordDiff(base, now).flatMap(([op, text]) => [...Array(text.length)].map((_, i) => ({ c: text[i], st: op === '+' ? 'ins' : op === '-' ? 'del' : 'eq' })));
    let k = 0;
    const at = list.map((a) => (a.st === 'del' ? -1 : k++));
    for (const m of marks) list.forEach((a, i) => { if (at[i] >= m.s && at[i] < m.e) a.f = { ...a.f, ...m.f }; });
    return list;
  }
  const newPara = (p, i) => {
    const [base, now] = stagesOf(p, mode);
    if (!base && !now) return '';
    const text = now || base;
    if (isFigure(text)) {
      const pic = figures[figureNumber(text)];
      return pic ? `<w:p><w:pPr><w:jc w:val="center"/></w:pPr><w:r>${drawingXml(pic.rid, figureNumber(text), Math.min(5760000, (pic.w || 640) * 9525), Math.round(Math.min(5760000, (pic.w || 640) * 9525) * ((pic.h || 400) / (pic.w || 640))))}</w:r></w:p>` : '';
    }
    const { pPr, rPr } = template(i, text);
    const f = mode !== 'original' ? doc.fmt?.[p.id] : null;
    const change = {};
    if (!base) change.rPr = `<w:rPr><w:ins ${attrs(p.by)}/></w:rPr>`;
    if (!now) change.rPr = `<w:rPr><w:del ${attrs(p.by)}/></w:rPr>`;
    if (f?.align) change.jc = `<w:jc w:val="${JC[f.align]}"/>`;
    if (f?.style !== undefined && styles[f.style]) change.pStyle = `<w:pStyle w:val="${styles[f.style]}"/>`;
    return `<w:p>${withProps(pPr, 'pPr', PPR, change)}${plainRuns(freshPieces(base, now, marksFor(f, now)), rPr, p.by)}</w:p>`;
  };
  const rowMark = (base, now, by) => (!base ? `<w:ins ${attrs(by)}/>` : !now ? `<w:del ${attrs(by)}/>` : '');
  const newRow = (p, like) => {
    const [base, now] = stagesOf(p, mode);
    if (!base && !now) return '';
    const a = base ? rowCells(base) : [];
    const b = now ? rowCells(now) : [];
    const n = Math.max(a.length, b.length);
    const tcs = like ? childElements(like).filter((k) => k.local === 'tc') : [];
    const width = Math.floor(9000 / n);
    const cells = Array.from({ length: tcs.length || n }, (_, k) => {
      const tc = tcs[k];
      const pe = tc && kid(tc, 'p');
      const pPr = kid(pe, 'pPr');
      const run = pe && childElements(pe).find((x) => x.local === 'r');
      const tcPr = tc ? kid(tc, 'tcPr') : null;
      return `<w:tc>${tcPr ? cut(tcPr) : `<w:tcPr><w:tcW w:w="${width}" w:type="dxa"/></w:tcPr>`}<w:p>${pPr ? cut(pPr) : '<w:pPr><w:spacing w:after="0"/></w:pPr>'}${plainRuns(freshPieces(a[k] || '', b[k] || '', []), run ? rPrOf(run) : '', p.by)}</w:p></w:tc>`;
    });
    const mark = rowMark(base, now, p.by);
    return `<w:tr>${mark ? `<w:trPr>${mark}</w:trPr>` : ''}${cells.join('')}</w:tr>`;
  };
  const likeRow = (tr, n) => {
    const rows = childElements(up(tr, 'tbl')).filter((k) => k.local === 'tr');
    const ok = (r) => childElements(r).filter((k) => k.local === 'tc').length === n && !has(r, ['vMerge', 'gridSpan']);
    const at = rows.indexOf(tr);
    return (ok(tr) && tr) || rows.slice(0, at).reverse().find(ok) || rows.find(ok) || tr;
  };
  let last = -1;
  const body = kid(root, 'body');
  let table = null; // a new table being gathered
  const spot = () => {
    if (last < 0) return body.openEnd;
    const l = lines[last];
    let el = byStart.get(l.at);
    el = up(el, 'p') || el;
    for (let x = el; x; x = x.up) if (['tbl', 'txbxContent'].includes(x.local)) el = x.local === 'tbl' ? x : up(x, 'p');
    return el.end;
  };
  const closeTable = () => {
    if (!table) return;
    const cols = Math.max(...table.rows.map((p) => rowCells(p.t || p.o).length));
    const line = ['top', 'left', 'bottom', 'right', 'insideH', 'insideV'].map((k) => `<w:${k} w:val="single" w:sz="4" w:space="0" w:color="000000"/>`).join('');
    const rows = table.rows.map((p) => newRow(p, null)).join('');
    if (rows) put(table.at, table.at, `<w:tbl><w:tblPr><w:tblW w:w="0" w:type="auto"/><w:tblBorders>${line}</w:tblBorders></w:tblPr><w:tblGrid>${`<w:gridCol w:w="${Math.floor(9000 / cols)}"/>`.repeat(cols)}</w:tblGrid>${rows}</w:tbl><w:p/>`);
    table = null;
  };
  for (const p of doc.paras) {
    if (lineOf.has(p.id)) { closeTable(); if (lines[lineOf.get(p.id)].at !== null) last = lineOf.get(p.id); continue; }
    if (isTableRow(p.t || p.o)) {
      if (!table && last >= 0 && lines[last].kind === 'row') {
        const tr = byStart.get(lines[last].at);
        const s = newRow(p, likeRow(tr, rowCells(p.t || p.o).length));
        if (s) put(tr.end, tr.end, s);
      } else { table = table || { at: spot(), rows: [] }; table.rows.push(p); }
      continue;
    }
    closeTable();
    const s = newPara(p, Math.max(last, 0));
    if (s) put(spot(), spot(), s);
  }
  closeTable();

  // Written back to front. A piece inside something removed whole goes with it.
  const inside = (e) => removed.some((r) => e.start >= r.start && e.end <= r.end && !(e.start === r.start && e.end === r.end) && !(e.start === e.end && (e.start === r.end || e.start === r.start)));
  let out = xml;
  edits.filter((e) => !inside(e)).sort((a, b) => b.start - a.start || b.end - a.end || b.seq - a.seq)
    .forEach((e) => { out = out.slice(0, e.start) + e.xml + out.slice(e.end); });
  return out === xml || !xml.includes('<w:txbxContent') ? out : syncFallback(out);
}

/** Word keeps a second copy of each text box for old readers. This makes that copy say the same. */
export function syncFallback(xml) {
  const BOX = /<w:txbxContent\b[^>]*>[\s\S]*?<\/w:txbxContent>/g;
  return xml.replace(/<mc:AlternateContent\b[^>]*>[\s\S]*?<\/mc:AlternateContent>/g, (all) => {
    const cutAt = all.indexOf('<mc:Fallback');
    if (cutAt < 0) return all;
    const now = all.slice(0, cutAt).match(BOX) || [];
    const old = all.slice(cutAt).match(BOX) || [];
    if (!now.length || now.length !== old.length) return all;
    let k = 0;
    return all.slice(0, cutAt) + all.slice(cutAt).replace(BOX, () => now[k++]);
  });
}

/** The frame Word draws round a section's pages, as CSS: { first, sides: { top: { css, gap, from } } }, or null. */
function pageBorder(xml, sect) {
  const el = kid(sect, 'pgBorders');
  if (!el) return null;
  const read = (s, k) => s.match(new RegExp(`w:${k}="([^"]*)"`))?.[1];
  const sides = {};
  for (const b of childElements(el)) {
    const val = read(b.attrsRaw, 'val');
    if (!val || val === 'nil' || val === 'none') continue;
    const color = read(b.attrsRaw, 'color');
    const line = /double|thinThick|thickThin|triple/i.test(val) ? 'double' : /dot/i.test(val) ? 'dotted' : /dash/i.test(val) ? 'dashed' : 'solid';
    const w = Math.max(0.5, Number(read(b.attrsRaw, 'sz') || 4) / 8) * (line === 'double' ? 3 : 1);
    sides[b.local] = { css: `${w}pt ${line} ${/^[0-9a-f]{6}$/i.test(color || '') ? `#${color}` : '#000'}`, gap: Number(read(b.attrsRaw, 'space') || 0) };
  }
  return { first: read(el.attrsRaw, 'display') === 'firstPage', page: read(el.attrsRaw, 'offsetFrom') === 'page', sides };
}

/** document.xml with a named mark at the start of every line, so the drawn page can be tied back to the paper. */
export function markedXml(xml) {
  const { lines } = sourceLines(xml);
  const byStart = index(parseXml(xml));
  const at = new Map();
  let id = 700000;
  const mark = (el, name) => {
    if (!el || el.selfClosing) return;
    const pPr = kid(el, 'pPr');
    const pos = pPr ? pPr.end : el.openEnd;
    id += 1;
    at.set(pos, `${at.get(pos) || ''}<w:bookmarkStart w:id="${id}" w:name="${name}"/><w:bookmarkEnd w:id="${id}"/>`);
  };
  lines.forEach((l, i) => {
    if (l.at === null) return;
    if (l.kind === 'text') mark(up(byStart.get(l.at), 'p'), `era-L-${i}`);
    else if (l.kind === 'figure') mark(up(byStart.get(l.at), 'p'), `era-F-${i}`);
    else l.cells.forEach((c, k) => mark(childElements(byStart.get(c.at)).find((x) => x.local === 'p'), `era-C-${i}-${k}`));
  });
  // Where each section ends, and how its pages are numbered.
  const sections = [];
  byStart.forEach((el) => {
    if (el.local !== 'sectPr' || el.up?.local === 'sectPrChange') return;
    const num = cutOf(xml, kid(el, 'pgNumType'));
    if (el.up?.local === 'pPr') mark(el.up.up, `era-S-${sections.length}`);
    sections.push({ start: num.match(/w:start="(\d+)"/)?.[1], fmt: num.match(/w:fmt="(\w+)"/)?.[1] || 'decimal', border: pageBorder(xml, el) });
  });
  let out = xml;
  [...at].sort((a, b) => b[0] - a[0]).forEach(([pos, s]) => { out = out.slice(0, pos) + s + out.slice(pos); });
  return { xml: syncFallback(out), lines, sections };
}

const cutOf = (xml, el) => (el ? xml.slice(el.start, el.end) : '');

const DOC = 'word/document.xml';
const RELS = 'word/_rels/document.xml.rels';
const TYPES = '[Content_Types].xml';
const MIME = { png: 'image/png', jpeg: 'image/jpeg', gif: 'image/gif' };

/**
 * The uploaded Word file with the paper's edits written into it. parts is the
 * unzipped file; pictures: { [n]: { bytes, ext, w, h } } for figures changed
 * in the app. Returns the new parts, or null when the two do not match.
 */
export function layoutParts(parts, doc, { pictures = {}, ...opts } = {}) {
  const dec = new TextDecoder();
  const enc = new TextEncoder();
  const read = (k) => (parts[k] ? dec.decode(parts[k]) : '');
  let xml = read(DOC);
  xml = ensureNamespaces(xml, parseXml(xml)).xml;
  const out = { ...parts };
  const figures = {};
  let rels = read(RELS);
  let types = read(TYPES);
  for (const [n, f] of Object.entries(pictures)) {
    const rid = `rIdEra${n}`;
    out[`word/media/era-figure${n}.${f.ext}`] = f.bytes;
    rels = rels.replace('</Relationships>', `<Relationship Id="${rid}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/era-figure${n}.${f.ext}"/></Relationships>`);
    if (!new RegExp(`Extension="${f.ext}"`, 'i').test(types)) types = types.replace(/(<Types\b[^>]*>)/, `$1<Default Extension="${f.ext}" ContentType="${MIME[f.ext]}"/>`);
    figures[n] = { rid, w: f.w, h: f.h };
  }
  const next = layoutXml(xml, doc, { ...opts, figures, styles: headingStyles(read('word/styles.xml')) });
  if (next === null) return null;
  parseXml(next); // a broken file is never handed over
  out[DOC] = enc.encode(next);
  if (Object.keys(pictures).length) { out[RELS] = enc.encode(rels); out[TYPES] = enc.encode(types); }
  return out;
}
