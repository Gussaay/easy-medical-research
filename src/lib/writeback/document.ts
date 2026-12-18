// The paragraph model the write-back works on.
//
// A paragraph is flattened into an ordered list of units. A unit is either a
// plain run whose text may be revised, or a raw slice of source XML that is
// copied through untouched: paragraph properties, a comment anchor, a
// hyperlink, a field, an equation, an existing tracked change. The accepted
// text of the paragraph is the concatenation of the units' accepted text, so
// character offsets in that string map back to the unit that owns them and to
// whether that unit may be edited at all.
//
// This is what makes the comment rule possible: a comment anchor is a unit of
// its own, never rebuilt, so text can be revised inside the commented range
// while the anchor survives in place.

import {
  childElements, decodeEntities, elementText, findChild, getAttr, parseXml, walkElements,
} from './xml.ts';
import type { XmlElement } from './xml.ts';
import { refusalMessage } from './errors.ts';
import type { RefusalCode } from './errors.ts';

export type Refusal = { code: RefusalCode | string; message: string };

export type RawUnit = {
  kind: 'raw';
  raw: string;
  accepted: string;
  rejected: string;
  /** why the text inside must not be edited, or null for a marker with no text */
  frozenKind: string | null;
  /** where a marker sits relative to an insertion at the same position */
  anchor: 'open' | 'close' | 'neutral';
};

export type TextUnit = {
  kind: 'text';
  raw: string;
  /** the run's `w:rPr` XML, or '' */
  rPr: string;
  text: string;
  accepted: string;
  rejected: string;
};

export type Unit = RawUnit | TextUnit;

export type ParagraphModel = {
  id: string;
  path: string;
  node: XmlElement;
  units: Unit[];
  accepted: string;
  rejected: string;
  /** per accepted character: index of the unit that owns it */
  owner: number[];
  /** per accepted character: the frozen kind when it must not be edited */
  frozen: (string | null)[];
  /** set when the paragraph cannot be revised at all */
  refusal: Refusal | null;
};

const HIDDEN_IN_ACCEPTED = new Set(['del', 'moveFrom']);
const HIDDEN_IN_REJECTED = new Set(['ins', 'moveTo']);

/** Decoded text of a leaf element such as `w:t`, or '' when it is empty. */
function leafText(el: XmlElement, src: string): string {
  return el.selfClosing ? '' : decodeEntities(elementText(el, src));
}

/**
 * Text of a subtree in one of the two views Word offers: what the document
 * reads as with every change accepted, or as it read before any of them.
 * Text boxes are skipped: their paragraphs are a different story.
 */
export function textOf(node: XmlElement, src: string, view: 'accepted' | 'rejected'): string {
  const out: string[] = [];
  const hiddenSet = view === 'accepted' ? HIDDEN_IN_ACCEPTED : HIDDEN_IN_REJECTED;
  const walk = (el: XmlElement, hidden: boolean): void => {
    if (el.local === 'txbxContent') return;
    const hide = hidden || hiddenSet.has(el.local);
    switch (el.local) {
      case 't':
        if (!hide) out.push(leafText(el, src));
        return;
      case 'delText':
        // Deleted text is only part of the rejected reading.
        if (!hide && view === 'rejected') out.push(leafText(el, src));
        return;
      case 'tab':
        if (!hide) out.push('\t');
        return;
      case 'br':
      case 'cr':
        if (!hide) out.push('\n');
        return;
      case 'noBreakHyphen':
        if (!hide) out.push('-');
        return;
      case 'instrText':
      case 'delInstrText':
        return;
      default:
        for (const child of childElements(el)) walk(child, hide);
    }
  };
  walk(node, false);
  return out.join('');
}

function frozenKindOfRun(run: XmlElement): string {
  const kids = childElements(run);
  if (kids.some((k) => k.local === 'commentReference')) return 'comment-reference';
  if (kids.some((k) => k.local === 'fldChar' || k.local === 'instrText')) return 'field';
  if (kids.some((k) => k.local === 'drawing' || k.local === 'pict' || k.local === 'object')) return 'drawing';
  if (kids.some((k) => k.local === 'footnoteReference' || k.local === 'endnoteReference')) return 'footnote';
  if (kids.some((k) => k.local === 'sym')) return 'symbol';
  if (kids.some((k) => k.local === 'tab' || k.local === 'br' || k.local === 'cr' || k.local === 'noBreakHyphen')) return 'break';
  return 'run-structure';
}

/** A run that is exactly `w:rPr?` plus one `w:t` can be split; anything else cannot. */
function asTextUnit(run: XmlElement, src: string): TextUnit | null {
  const kids = childElements(run);
  const texts = kids.filter((k) => k.local === 't');
  const others = kids.filter((k) => k.local !== 't' && k.local !== 'rPr');
  if (others.length || texts.length !== 1) return null;
  const text = leafText(texts[0], src);
  if (!text) return null;
  const rPr = kids.find((k) => k.local === 'rPr');
  return {
    kind: 'text',
    raw: src.slice(run.start, run.end),
    rPr: rPr ? src.slice(rPr.start, rPr.end) : '',
    text,
    accepted: text,
    rejected: text,
  };
}

function hasTrackedParagraphMark(pPr: XmlElement): boolean {
  const rPr = findChild(pPr, 'rPr');
  if (!rPr) return false;
  return childElements(rPr).some((c) => c.local === 'del' || c.local === 'ins' || c.local === 'moveFrom' || c.local === 'moveTo');
}

function buildParagraph(node: XmlElement, src: string, path: string): ParagraphModel {
  const units: Unit[] = [];
  let refusal: Refusal | null = null;
  let fieldDepth = 0;

  const pushRaw = (
    el: XmlElement,
    frozenKind: string | null,
    anchor: RawUnit['anchor'],
    withText = false,
  ): void => {
    units.push({
      kind: 'raw',
      raw: src.slice(el.start, el.end),
      accepted: withText ? textOf(el, src, 'accepted') : '',
      rejected: withText ? textOf(el, src, 'rejected') : '',
      frozenKind,
      anchor,
    });
  };

  for (const child of childElements(node)) {
    const local = child.local;
    if (local === 'pPr') {
      if (hasTrackedParagraphMark(child)) {
        refusal = refusal ?? { code: 'PARAGRAPH_MARK_TRACKED', message: refusalMessage('PARAGRAPH_MARK_TRACKED') };
      }
      pushRaw(child, null, 'neutral');
      continue;
    }
    if (local === 'r') {
      const fieldChars = childElements(child).filter((c) => c.local === 'fldChar');
      const begins = fieldChars.filter((c) => getAttr(c.attrsRaw, 'w:fldCharType') === 'begin').length;
      const ends = fieldChars.filter((c) => getAttr(c.attrsRaw, 'w:fldCharType') === 'end').length;
      if (fieldDepth > 0) {
        pushRaw(child, 'field', 'neutral', true);
      } else {
        const unit = asTextUnit(child, src);
        if (unit) units.push(unit);
        else pushRaw(child, frozenKindOfRun(child), 'neutral', true);
      }
      fieldDepth = Math.max(0, fieldDepth + begins - ends);
      continue;
    }
    if (local === 'ins' || local === 'moveTo') {
      pushRaw(child, 'tracked-insertion', 'neutral', true);
      continue;
    }
    if (local === 'del' || local === 'moveFrom') {
      pushRaw(child, 'tracked-deletion', 'neutral', true);
      continue;
    }
    if (local === 'hyperlink') {
      pushRaw(child, 'hyperlink', 'neutral', true);
      continue;
    }
    if (local === 'fldSimple') {
      pushRaw(child, 'field', 'neutral', true);
      continue;
    }
    if (local === 'sdt') {
      pushRaw(child, 'content-control', 'neutral', true);
      continue;
    }
    if (local === 'oMath' || local === 'oMathPara') {
      pushRaw(child, 'math', 'neutral', false);
      continue;
    }
    if (local === 'drawing' || local === 'pict' || local === 'object' || local === 'AlternateContent') {
      pushRaw(child, 'drawing', 'neutral', false);
      continue;
    }
    if (local === 'commentRangeStart' || local === 'bookmarkStart' || local === 'permStart') {
      pushRaw(child, null, 'open');
      continue;
    }
    if (local === 'commentRangeEnd' || local === 'bookmarkEnd' || local === 'permEnd') {
      pushRaw(child, null, 'close');
      continue;
    }
    if (local === 'commentReference' || local === 'proofErr' || local === 'lastRenderedPageBreak' || local === 'sectPr') {
      pushRaw(child, null, 'neutral');
      continue;
    }
    // Anything else stays in place, and its text is not ours to rewrite.
    pushRaw(child, 'unknown', 'neutral', true);
  }

  let accepted = '';
  let rejected = '';
  const owner: number[] = [];
  const frozen: (string | null)[] = [];
  units.forEach((unit, index) => {
    accepted += unit.accepted;
    rejected += unit.rejected;
    const reason = unit.kind === 'text' ? null : (unit.frozenKind ?? 'structure');
    for (let k = 0; k < unit.accepted.length; k += 1) {
      owner.push(index);
      frozen.push(reason);
    }
  });

  if (!refusal && !accepted) {
    refusal = { code: 'NO_TEXT', message: refusalMessage('NO_TEXT') };
  }

  return {
    id: '', path, node, units, accepted, rejected, owner, frozen, refusal,
  };
}

function visitTable(tbl: XmlElement, src: string, base: string, out: ParagraphModel[]): void {
  let row = 0;
  for (const tr of childElements(tbl)) {
    if (tr.local !== 'tr') continue;
    let cell = 0;
    for (const tc of childElements(tr)) {
      if (tc.local !== 'tc') continue;
      visitBlocks(tc, src, `${base}/tr[${row}]/tc[${cell}]`, out);
      cell += 1;
    }
    row += 1;
  }
}

function visitBlocks(parent: XmlElement, src: string, base: string, out: ParagraphModel[]): void {
  let p = 0;
  let t = 0;
  for (const child of childElements(parent)) {
    if (child.local === 'p') {
      out.push(buildParagraph(child, src, `${base}/p[${p}]`));
      p += 1;
      continue;
    }
    if (child.local === 'tbl') {
      visitTable(child, src, `${base}/tbl[${t}]`, out);
      t += 1;
    }
    // `w:sdt`, `w:sectPr` and bookmarks between paragraphs are not addressable.
  }
}

/** Every paragraph in the document body, in document order, including table cells. */
export function collectParagraphs(root: XmlElement, src: string): ParagraphModel[] {
  const body = childElements(root).find((c) => c.local === 'body');
  if (!body) return [];
  const out: ParagraphModel[] = [];
  visitBlocks(body, src, 'body', out);
  out.forEach((p, index) => {
    p.id = `p${String(index + 1).padStart(4, '0')}`;
  });
  return out;
}

/** Paragraphs of a `word/document.xml` part. */
export function readParagraphs(documentXml: string): ParagraphModel[] {
  return collectParagraphs(parseXml(documentXml), documentXml);
}

/** The accepted and rejected reading of one paragraph, by id. */
export function paragraphViews(documentXml: string, id: string): { accepted: string; rejected: string } | null {
  const found = readParagraphs(documentXml).find((p) => p.id === id);
  if (!found) return null;
  return { accepted: found.accepted, rejected: found.rejected };
}

/** All element names in a part, for the namespace audit. */
export function elementNames(root: XmlElement): string[] {
  const out: string[] = [];
  for (const el of walkElements(root)) out.push(el.name);
  return out;
}
