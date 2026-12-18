// Apply a verified revision pass as Word tracked changes.
//
// The rules this file enforces, in order:
//  1. Nothing is written unless the file and every target paragraph still hash
//     to what the manifest recorded.
//  2. Only plain run text is rewritten. A comment anchor, a hyperlink, a
//     field, an equation, a drawing, a content control or an existing tracked
//     change is copied through as the exact bytes it came in as, and a change
//     that would fall inside one is refused with a reason instead of being
//     flattened away.
//  3. A change is emitted as word-level `w:del` / `w:ins`, each carrying the
//     run properties of the text it replaces, so one corrected word shows as
//     one word struck and one word typed, in the same font, size and direction.
//  4. Every other part of the package is written back byte for byte.
//  5. Before the package is returned the result is re-read: accepting every
//     change must give exactly the new text, and rejecting every change must
//     give exactly what the paragraph said before.

import { zipSync } from 'fflate';
import { diffWords, DiffTooLargeError } from './diff.ts';
import { collectParagraphs, readParagraphs } from './document.ts';
import type { ParagraphModel, RawUnit, TextUnit } from './document.ts';
import {
  declaredNamespaces, escapeText, ignorablePrefixes, KNOWN_NAMESPACES, parseXml, usedPrefixes,
} from './xml.ts';
import type { XmlElement } from './xml.ts';
import { refusalCodeForFrozenKind, refusalMessage, WritebackError } from './errors.ts';
import { encodePart, paragraphXmlSha, verifyManifest } from './manifest.ts';
import type { WritebackManifest } from './manifest.ts';

const DOCUMENT_PART = 'word/document.xml';

export type Edit = { paragraphId: string; newText: string };

export type AppliedChange = {
  paragraphId: string;
  path: string;
  oldText: string;
  newText: string;
  deletedCharacters: number;
  insertedCharacters: number;
  revisionIds: number[];
};

export type RefusedChange = {
  paragraphId: string;
  path: string;
  code: string;
  message: string;
  /** the paragraph as it reads now, so the UI can show what was left alone */
  text: string;
};

export type ApplyResult = {
  docx: Uint8Array;
  applied: AppliedChange[];
  refused: RefusedChange[];
  unchanged: string[];
  namespacesAdded: string[];
};

type Ctx = { author: string; date: string; nextId: () => number };

class ParagraphRefused extends Error {
  readonly code: string;

  constructor(code: string, message: string) {
    super(message);
    this.name = 'ParagraphRefused';
    this.code = code;
  }
}

function escapeAttr(value: string): string {
  return escapeText(value).replace(/"/g, '&quot;');
}

/** Highest `w:id` already in the document, so new revisions never collide with old ones. */
export function maxRevisionId(xml: string): number {
  let max = 0;
  const re = /\b(?:w|w14|w15):id="(\d+)"/g;
  let m = re.exec(xml);
  while (m) {
    const value = Number(m[1]);
    if (Number.isFinite(value) && value > max) max = value;
    m = re.exec(xml);
  }
  return max;
}

/**
 * Declare every namespace the document references.
 *
 * Word refuses to open a file whose `mc:Ignorable` names a prefix that is not
 * declared, and a part that references a prefix it never declared is the
 * classic cause of the repair prompt. Declarations are only ever added to the
 * root start tag; nothing is removed and nothing else about the part changes.
 */
export function ensureNamespaces(xml: string, root: XmlElement): { xml: string; added: string[] } {
  const declared = declaredNamespaces(root);
  const needed = new Set<string>();
  for (const prefix of usedPrefixes(root)) needed.add(prefix);
  for (const prefix of ignorablePrefixes(root)) needed.add(prefix);
  needed.delete('');
  // `xml:` is bound by the XML specification and is never declared.
  needed.delete('xml');
  const added: string[] = [];
  const declarations: string[] = [];
  for (const prefix of needed) {
    if (declared.has(prefix)) continue;
    const uri = KNOWN_NAMESPACES[prefix];
    if (!uri) {
      throw new WritebackError(
        'NAMESPACE_UNKNOWN',
        `The document uses the prefix "${prefix}" but does not declare it, and this engine has no URI for it.`,
        { prefix },
      );
    }
    declarations.push(` xmlns:${prefix}="${uri}"`);
    added.push(prefix);
  }
  if (!added.length) return { xml, added };
  const openTag = `<${root.name}${root.attrsRaw}${declarations.join('')}${root.selfClosing ? '/>' : '>'}`;
  return { xml: xml.slice(0, root.start) + openTag + xml.slice(root.openEnd), added };
}

/** Refuse a write when the part still references a prefix it does not declare. */
export function assertNamespaces(xml: string): void {
  const root = parseXml(xml);
  const declared = declaredNamespaces(root);
  const missing: string[] = [];
  for (const prefix of usedPrefixes(root)) {
    if (prefix === 'xml' || declared.has(prefix) || missing.includes(prefix)) continue;
    missing.push(prefix);
  }
  for (const prefix of ignorablePrefixes(root)) {
    if (prefix === 'xml' || declared.has(prefix) || missing.includes(prefix)) continue;
    missing.push(prefix);
  }
  if (missing.length) {
    throw new WritebackError(
      'NAMESPACE_UNDECLARED',
      `The document references undeclared namespace prefixes: ${missing.join(', ')}.`,
      { missing },
    );
  }
}

function insXml(id: number, ctx: Ctx, rPr: string, text: string): string {
  return `<w:ins w:id="${id}" w:author="${escapeAttr(ctx.author)}" w:date="${ctx.date}">`
    + `<w:r>${rPr}<w:t xml:space="preserve">${escapeText(text)}</w:t></w:r></w:ins>`;
}

function delXml(id: number, ctx: Ctx, rPr: string, text: string): string {
  return `<w:del w:id="${id}" w:author="${escapeAttr(ctx.author)}" w:date="${ctx.date}">`
    + `<w:r>${rPr}<w:delText xml:space="preserve">${escapeText(text)}</w:delText></w:r></w:del>`;
}

function equalRunXml(rPr: string, text: string): string {
  return `<w:r>${rPr}<w:t xml:space="preserve">${escapeText(text)}</w:t></w:r>`;
}

type Item = { kind: 'equal' | 'del'; text: string } | { kind: 'ins'; text: string };

/**
 * The new inner XML of one paragraph: its existing units in order, with the
 * changed words wrapped in `w:del` and `w:ins`.
 */
function buildParagraphInner(
  model: ParagraphModel,
  newText: string,
  ctx: Ctx,
): { inner: string; revisionIds: number[]; deleted: number; inserted: number } {
  let ops;
  try {
    ops = diffWords(model.accepted, newText);
  } catch (error) {
    if (error instanceof DiffTooLargeError) {
      throw new ParagraphRefused('PARAGRAPH_TOO_LONG', refusalMessage('PARAGRAPH_TOO_LONG'));
    }
    throw error;
  }

  const refuseFrozen = (kind: string): never => {
    const code = refusalCodeForFrozenKind(kind);
    throw new ParagraphRefused(code, refusalMessage(code, kind));
  };

  const insAt = new Map<number, string>();
  const delMask = new Uint8Array(model.accepted.length);
  let deleted = 0;
  let inserted = 0;
  for (const op of ops) {
    if (op.type === 'equal') continue;
    if (op.type === 'del') {
      for (let i = op.oldStart; i < op.oldEnd; i += 1) {
        const kind = model.frozen[i];
        if (kind) refuseFrozen(kind);
        delMask[i] = 1;
      }
      deleted += op.oldEnd - op.oldStart;
      continue;
    }
    const at = op.oldStart;
    const sameUnit = at > 0 && at < model.accepted.length && model.owner[at - 1] === model.owner[at];
    if (sameUnit) {
      const kind = model.frozen[at - 1] ?? model.frozen[at];
      if (kind) refuseFrozen(kind);
    }
    insAt.set(at, (insAt.get(at) ?? '') + newText.slice(op.newStart, op.newEnd));
    inserted += op.newEnd - op.newStart;
  }

  const textUnits = model.units.filter((u): u is TextUnit => u.kind === 'text');
  const firstStyledRPr = textUnits.find((u) => u.rPr)?.rPr ?? '';

  const rPrAt = (at: number): string => {
    if (at < model.accepted.length) {
      const unit = model.units[model.owner[at]];
      if (unit && unit.kind === 'text' && unit.rPr) return unit.rPr;
    }
    if (at > 0) {
      const unit = model.units[model.owner[at - 1]];
      if (unit && unit.kind === 'text' && unit.rPr) return unit.rPr;
    }
    // Inserted text must never lose the complex-script properties the rest of
    // the paragraph has just because the run it lands in carries none.
    return firstStyledRPr;
  };

  const parts: string[] = [];
  const revisionIds: number[] = [];
  let pos = 0;
  let markers: RawUnit[] = [];

  const emitInsertion = (at: number, rPr: string): void => {
    const text = insAt.get(at);
    if (!text) return;
    insAt.delete(at);
    const id = ctx.nextId();
    revisionIds.push(id);
    parts.push(insXml(id, ctx, rPr, text));
  };

  const flushBoundary = (at: number): void => {
    if (!markers.length) {
      emitInsertion(at, rPrAt(at));
      return;
    }
    // Keep an insertion inside the comment or bookmark range it lands in:
    // openers first, then the inserted text, then the closers.
    const firstClose = markers.findIndex((m) => m.anchor === 'close');
    const cut = firstClose < 0 ? markers.length : firstClose;
    for (let i = 0; i < cut; i += 1) parts.push(markers[i].raw);
    emitInsertion(at, rPrAt(at));
    for (let i = cut; i < markers.length; i += 1) parts.push(markers[i].raw);
    markers = [];
  };

  for (const unit of model.units) {
    if (unit.kind === 'raw') {
      if (unit.accepted === '') {
        if (unit.frozenKind === null) {
          markers.push(unit);
        } else {
          flushBoundary(pos);
          parts.push(unit.raw);
        }
        continue;
      }
      flushBoundary(pos);
      parts.push(unit.raw);
      pos += unit.accepted.length;
      continue;
    }

    flushBoundary(pos);
    const len = unit.accepted.length;
    const segs: { kind: 'equal' | 'del'; text: string; start: number }[] = [];
    for (let i = 0; i < len; i += 1) {
      const kind: 'equal' | 'del' = delMask[pos + i] ? 'del' : 'equal';
      const last = segs[segs.length - 1];
      if (last && last.kind === kind) last.text += unit.accepted[i];
      else segs.push({ kind, text: unit.accepted[i], start: i });
    }

    const insertions: { at: number; text: string }[] = [];
    for (const [at, text] of [...insAt.entries()]) {
      if (at > pos && at < pos + len) {
        insertions.push({ at: at - pos, text });
        insAt.delete(at);
      }
    }
    insertions.sort((a, b) => a.at - b.at);

    const items: Item[] = [];
    let k = 0;
    for (const ins of insertions) {
      while (k < segs.length && segs[k].start + segs[k].text.length <= ins.at) {
        items.push({ kind: segs[k].kind, text: segs[k].text });
        k += 1;
      }
      const cur = segs[k];
      if (cur && cur.kind === 'del' && cur.start < ins.at) {
        const offset = ins.at - cur.start;
        items.push({ kind: 'del', text: cur.text.slice(0, offset) });
        items.push({ kind: 'ins', text: ins.text });
        segs[k] = { kind: 'del', text: cur.text.slice(offset), start: ins.at };
        continue;
      }
      if (cur && cur.kind === 'del' && cur.start === ins.at) {
        items.push({ kind: 'del', text: cur.text });
        k += 1;
        items.push({ kind: 'ins', text: ins.text });
        continue;
      }
      if (cur && cur.kind === 'equal' && cur.start < ins.at) {
        // The insertion lands in the middle of unchanged text: split the run so
        // the inserted words sit exactly where they belong.
        const offset = ins.at - cur.start;
        items.push({ kind: 'equal', text: cur.text.slice(0, offset) });
        items.push({ kind: 'ins', text: ins.text });
        segs[k] = { kind: 'equal', text: cur.text.slice(offset), start: ins.at };
        continue;
      }
      items.push({ kind: 'ins', text: ins.text });
    }
    while (k < segs.length) {
      items.push({ kind: segs[k].kind, text: segs[k].text });
      k += 1;
    }

    if (items.length === 1 && items[0].kind === 'equal') {
      // Untouched run: write back the exact bytes it came in as.
      parts.push(unit.raw);
      pos += len;
      continue;
    }
    for (const item of items) {
      if (item.kind === 'equal') {
        parts.push(equalRunXml(unit.rPr, item.text));
        continue;
      }
      const id = ctx.nextId();
      revisionIds.push(id);
      parts.push(item.kind === 'del' ? delXml(id, ctx, unit.rPr, item.text) : insXml(id, ctx, unit.rPr, item.text));
    }
    pos += len;
  }
  flushBoundary(pos);

  if (insAt.size) {
    throw new WritebackError('INTERNAL_UNPLACED_INSERTION', 'An insertion had no place in the paragraph.');
  }

  return {
    inner: parts.join(''), revisionIds, deleted, inserted,
  };
}

type Replacement = { start: number; end: number; xml: string };

function replaceRange(xml: string, replacements: Replacement[]): string {
  const ordered = [...replacements].sort((a, b) => b.start - a.start);
  let out = xml;
  for (const r of ordered) out = out.slice(0, r.start) + r.xml + out.slice(r.end);
  return out;
}

function verifyRoundTrip(
  documentXml: string,
  before: Map<string, ParagraphModel>,
  applied: AppliedChange[],
): void {
  if (!applied.length) return;
  const after = new Map(readParagraphs(documentXml).map((p) => [p.id, p]));
  for (const change of applied) {
    const now = after.get(change.paragraphId);
    const was = before.get(change.paragraphId);
    if (!now || !was) {
      throw new WritebackError(
        'ROUNDTRIP_FAILED',
        `Paragraph ${change.paragraphId} disappeared while the revision was written.`,
        { paragraphId: change.paragraphId },
      );
    }
    if (now.accepted !== change.newText) {
      throw new WritebackError(
        'ROUNDTRIP_FAILED',
        'Accepting every change would not give the requested text, so nothing was written.',
        { paragraphId: change.paragraphId, expected: change.newText, actual: now.accepted },
      );
    }
    if (now.rejected !== was.rejected) {
      throw new WritebackError(
        'ROUNDTRIP_FAILED',
        'Rejecting every change would not restore the original text, so nothing was written.',
        { paragraphId: change.paragraphId, expected: was.rejected, actual: now.rejected },
      );
    }
  }
}

/**
 * Revise a document against its manifest and return a new package.
 * Throws WritebackError when a gate refuses the whole write; paragraphs that
 * cannot be revised safely come back in `refused`, never silently dropped.
 */
export function applyEdits(input: {
  docx: Uint8Array;
  manifest: WritebackManifest;
  edits: Edit[];
  author?: string;
  now?: Date;
}): ApplyResult {
  const { docx, manifest, edits } = input;
  const loaded = verifyManifest(docx, manifest);
  const when = input.now ?? new Date();
  const date = when.toISOString().replace(/\.\d{3}Z$/, 'Z');
  const author = input.author ?? manifest.author ?? 'Easy Research Assistant';

  const root0 = parseXml(loaded.documentXml);
  const repaired = ensureNamespaces(loaded.documentXml, root0);
  const sourceXml = repaired.xml;
  const paragraphs = repaired.added.length
    ? collectParagraphs(parseXml(sourceXml), sourceXml)
    : loaded.paragraphs;
  const byId = new Map(paragraphs.map((p) => [p.id, p]));
  const manifestById = new Map(manifest.paragraphs.map((p) => [p.id, p]));

  let counter = maxRevisionId(sourceXml);
  const ctx: Ctx = {
    author,
    date,
    nextId: () => {
      counter += 1;
      return counter;
    },
  };

  const applied: AppliedChange[] = [];
  const refused: RefusedChange[] = [];
  const unchanged: string[] = [];
  const replacements: Replacement[] = [];
  const seen = new Set<string>();

  const refuse = (model: ParagraphModel, code: string, message: string): void => {
    refused.push({
      paragraphId: model.id, path: model.path, code, message, text: model.accepted,
    });
  };

  for (const edit of edits) {
    const id = edit.paragraphId;
    if (seen.has(id)) {
      throw new WritebackError('DUPLICATE_EDITS', `Two revisions were sent for the same paragraph (${id}).`, { paragraphId: id });
    }
    seen.add(id);
    const model = byId.get(id);
    const entry = manifestById.get(id);
    if (!model || !entry) {
      refused.push({
        paragraphId: id,
        path: model?.path ?? '',
        code: 'UNKNOWN_PARAGRAPH',
        message: refusalMessage('UNKNOWN_PARAGRAPH'),
        text: model?.accepted ?? '',
      });
      continue;
    }
    if (entry.refused) {
      refuse(model, entry.refused.code, entry.refused.message);
      continue;
    }
    if (model.refusal) {
      refuse(model, model.refusal.code, model.refusal.message);
      continue;
    }
    if (paragraphXmlSha(model, sourceXml) !== entry.xmlSha256) {
      refuse(model, 'PARAGRAPH_CHANGED', refusalMessage('PARAGRAPH_CHANGED'));
      continue;
    }
    if (typeof edit.newText !== 'string' || !edit.newText.trim()) {
      refuse(model, 'EMPTY_REPLACEMENT', refusalMessage('EMPTY_REPLACEMENT'));
      continue;
    }
    if (edit.newText === model.accepted) {
      unchanged.push(id);
      continue;
    }
    let built;
    try {
      built = buildParagraphInner(model, edit.newText, ctx);
    } catch (error) {
      if (error instanceof ParagraphRefused) {
        refuse(model, error.code, error.message);
        continue;
      }
      throw error;
    }
    const openTag = sourceXml.slice(model.node.start, model.node.openEnd);
    replacements.push({
      start: model.node.start,
      end: model.node.end,
      xml: `${openTag}${built.inner}</${model.node.name}>`,
    });
    applied.push({
      paragraphId: id,
      path: model.path,
      oldText: model.accepted,
      newText: edit.newText,
      deletedCharacters: built.deleted,
      insertedCharacters: built.inserted,
      revisionIds: built.revisionIds,
    });
  }

  const nextXml = replaceRange(sourceXml, replacements);
  assertNamespaces(nextXml);
  verifyRoundTrip(nextXml, byId, applied);

  const outParts: Record<string, Uint8Array> = {};
  const contentTypePart = '[Content_Types].xml';
  if (loaded.parts[contentTypePart]) outParts[contentTypePart] = loaded.parts[contentTypePart];
  for (const name of loaded.partNames) {
    if (name === contentTypePart) continue;
    outParts[name] = name === DOCUMENT_PART ? encodePart(nextXml, loaded.hadBom) : loaded.parts[name];
  }
  const out = zipSync(outParts, { level: 6, mtime: when });

  return {
    docx: out, applied, refused, unchanged, namespacesAdded: repaired.added,
  };
}
