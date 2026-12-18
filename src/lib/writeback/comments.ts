// Read the supervisor's Word comments, and the exact text each one is anchored to.
//
// The model is the one the evaluation confirmed on Arabic: walk the story in
// order, keep a text projection that leaves out deleted text (what the document
// reads as with every change accepted), and record where each comment range
// starts, ends and references. A comment is then described by the words it
// points at, not by an offset a reader has to guess at, and a comment whose
// anchor cannot be read cleanly is reported as such instead of being dropped.
//
// Offsets are into the paragraph's accepted text, which is the same text the
// write-back revises, so the screen can show a comment inside its paragraph.

import { childElements, elementText, getAttr, parseXml } from './xml.ts';
import type { XmlElement } from './xml.ts';
import { loadDocx } from './manifest.ts';
import type { ParagraphModel } from './document.ts';

export type CommentAnchorStatus =
  | 'range'
  | 'point'
  | 'missing_anchor'
  | 'missing_definition'
  | 'multiple_anchors'
  | 'deleted_anchor'
  | 'complex_content'
  | 'reply'
  | 'other_part';

export type WordComment = {
  id: string;
  author: string;
  initials: string;
  date: string;
  /** the comment body, as the supervisor typed it */
  text: string;
  /** true when Word marks the comment as resolved, null when the file does not say */
  resolved: boolean | null;
  /** the comment this one replies to, when it is part of a thread */
  replyTo: string | null;
  status: CommentAnchorStatus;
  /** the words the comment points at; '' when the anchor is a point or unreadable */
  anchoredText: string;
  /** the paragraph the anchor sits in, when it is in the document body */
  paragraphId: string | null;
  paragraphPath: string;
  paragraphText: string;
  /** offsets of the anchor in paragraphText, when it is a range in the body */
  start: number | null;
  end: number | null;
  part: string;
  /** false when the comment is anchored in a header, footer, footnote or endnote */
  inBody: boolean;
  /** a sentence for the screen when the anchor cannot be read cleanly */
  problem: string | null;
};

export type CommentsRead = {
  comments: WordComment[];
  paragraphs: ParagraphModel[];
  documentXml: string;
  /** SHA-256 of the file these comments were read from: the receipt the letter carries */
  sha256: string;
};

type MarkerKind = 'start' | 'end' | 'reference';

type Marker = {
  id: string;
  kind: MarkerKind;
  /** offset in the story's accepted text */
  offset: number;
  /** source offset of the marker element, which places it in a paragraph exactly */
  nodeStart: number;
  hidden: boolean;
  complex: boolean;
};

type StoryParagraph = {
  nodeStart: number; nodeEnd: number; textStart: number; textEnd: number;
};

type Story = {
  part: string;
  text: string;
  markers: Marker[];
  paragraphs: StoryParagraph[];
};

/** Elements whose contents Word regenerates or draws, so a comment there is not a plain range. */
const COMPLEX = new Set([
  'drawing', 'pict', 'object', 'oMath', 'oMathPara', 'fldSimple', 'fldChar', 'instrText', 'sym', 'altChunk', 'AlternateContent', 'footnoteReference', 'endnoteReference',
]);

const STORY_PART = /^word\/(document|header\d*|footer\d*|footnotes|endnotes)\.xml$/;

function scanStory(xml: string, part: string): Story {
  const root = parseXml(xml);
  const markers: Marker[] = [];
  const paragraphs: StoryParagraph[] = [];
  const chunks: string[] = [];
  const open: StoryParagraph[] = [];
  let offset = 0;

  const walk = (el: XmlElement, hidden: boolean, complex: boolean): void => {
    // A text box is its own story; its words are not part of this paragraph's text.
    if (el.local === 'txbxContent') return;
    const hide = hidden || el.local === 'del' || el.local === 'moveFrom';
    const deep = complex || COMPLEX.has(el.local);
    if (el.local === 'p') {
      const para: StoryParagraph = {
        nodeStart: el.start, nodeEnd: el.end, textStart: offset, textEnd: offset,
      };
      paragraphs.push(para);
      open.push(para);
    }
    if (el.local === 'commentRangeStart' || el.local === 'commentRangeEnd' || el.local === 'commentReference') {
      markers.push({
        id: getAttr(el.attrsRaw, 'w:id') ?? '',
        kind: el.local === 'commentRangeStart' ? 'start' : el.local === 'commentRangeEnd' ? 'end' : 'reference',
        offset,
        nodeStart: el.start,
        hidden,
        complex,
      });
    }
    switch (el.local) {
      case 't': {
        if (!hide) {
          const text = elementText(el, xml);
          chunks.push(text);
          offset += text.length;
        }
        return;
      }
      case 'delText':
        // Deleted text is not part of what the document reads as.
        return;
      case 'tab':
        if (!hide) {
          chunks.push('\t');
          offset += 1;
        }
        return;
      case 'br':
      case 'cr':
        if (!hide) {
          chunks.push('\n');
          offset += 1;
        }
        return;
      case 'noBreakHyphen':
        if (!hide) {
          chunks.push('-');
          offset += 1;
        }
        return;
      case 'instrText':
      case 'delInstrText':
        return;
      default:
        for (const child of childElements(el)) walk(child, hide, deep);
    }
    if (el.local === 'p') {
      const para = open.pop();
      if (para) para.textEnd = offset;
    }
  };

  walk(root, false, false);
  return {
    part, text: chunks.join(''), markers, paragraphs,
  };
}

type Definition = {
  id: string;
  author: string;
  initials: string;
  date: string;
  text: string;
  paraId: string | null;
};

function commentDefinitions(parts: Record<string, Uint8Array>): Map<string, Definition> {
  const out = new Map<string, Definition>();
  const raw = parts['word/comments.xml'];
  if (!raw) return out;
  const xml = new TextDecoder().decode(raw);
  const root = parseXml(xml);
  for (const node of childElements(root)) {
    if (node.local !== 'comment') continue;
    const id = getAttr(node.attrsRaw, 'w:id') ?? '';
    if (!id) continue;
    const lines: string[] = [];
    let paraId: string | null = null;
    for (const p of childElements(node)) {
      if (p.local !== 'p') continue;
      if (!paraId) paraId = getAttr(p.attrsRaw, 'w14:paraId');
      const words: string[] = [];
      for (const t of walkText(p, xml)) words.push(t);
      lines.push(words.join(''));
    }
    out.set(id, {
      id,
      author: getAttr(node.attrsRaw, 'w:author') ?? '',
      initials: getAttr(node.attrsRaw, 'w:initials') ?? '',
      date: getAttr(node.attrsRaw, 'w:date') ?? '',
      text: lines.join('\n').trim(),
      paraId,
    });
  }
  return out;
}

function* walkText(node: XmlElement, xml: string): Generator<string> {
  for (const child of childElements(node)) {
    if (child.local === 't') yield elementText(child, xml);
    else if (child.local === 'p') yield '\n';
    else yield* walkText(child, xml);
  }
}

type Extended = { done: boolean | null; parentParaId: string | null };

function commentExtended(parts: Record<string, Uint8Array>): Map<string, Extended> {
  const out = new Map<string, Extended>();
  const raw = parts['word/commentsExtended.xml'];
  if (!raw) return out;
  const xml = new TextDecoder().decode(raw);
  const root = parseXml(xml);
  for (const node of childElements(root)) {
    if (node.local !== 'commentEx') continue;
    const paraId = getAttr(node.attrsRaw, 'w15:paraId');
    if (!paraId) continue;
    const done = getAttr(node.attrsRaw, 'w15:done');
    out.set(paraId, {
      done: done === null ? null : done === '1' || done === 'true',
      parentParaId: getAttr(node.attrsRaw, 'w15:paraIdParent'),
    });
  }
  return out;
}

/**
 * Read every comment in a .docx with the words it points at.
 *
 * Comments anchored in the body are mapped to a paragraph id the write-back
 * understands, with offsets into that paragraph's accepted text. Comments
 * anchored anywhere else (a header, a footnote) are still listed, so nothing
 * the supervisor wrote disappears, but they are marked as not editable here.
 */
export function readComments(docx: Uint8Array): CommentsRead {
  const loaded = loadDocx(docx);
  const definitions = commentDefinitions(loaded.parts);
  const extended = commentExtended(loaded.parts);

  const decoder = new TextDecoder();
  const stories: Story[] = [];
  for (const name of loaded.partNames) {
    if (!STORY_PART.test(name)) continue;
    const xml = name === 'word/document.xml' ? loaded.documentXml : decoder.decode(loaded.parts[name]);
    stories.push(scanStory(xml, name));
  }
  const byNodeStart = new Map<number, ParagraphModel>();
  for (const p of loaded.paragraphs) byNodeStart.set(p.node.start, p);

  const markers = new Map<string, Marker[]>();
  const storyOf = new Map<Marker, Story>();
  for (const story of stories) {
    for (const marker of story.markers) {
      const list = markers.get(marker.id) ?? [];
      list.push(marker);
      markers.set(marker.id, list);
      storyOf.set(marker, story);
    }
  }

  const ids = new Set<string>([...definitions.keys(), ...markers.keys()]);
  const comments: WordComment[] = [];
  for (const id of ids) {
    const def = definitions.get(id);
    const marks = markers.get(id) ?? [];
    const base: WordComment = {
      id,
      author: def?.author ?? '',
      initials: def?.initials ?? '',
      date: def?.date ?? '',
      text: def?.text ?? '',
      resolved: def?.paraId ? extended.get(def.paraId)?.done ?? null : null,
      replyTo: null,
      status: 'range',
      anchoredText: '',
      paragraphId: null,
      paragraphPath: '',
      paragraphText: '',
      start: null,
      end: null,
      part: 'word/document.xml',
      inBody: false,
      problem: null,
    };

    const parentParaId = def?.paraId ? extended.get(def.paraId)?.parentParaId ?? null : null;
    if (parentParaId) {
      const parent = [...definitions.values()].find((d) => d.paraId === parentParaId);
      base.status = 'reply';
      base.replyTo = parent?.id ?? null;
      base.problem = 'This is a reply inside a comment thread.';
      comments.push(base);
      continue;
    }

    if (!marks.length) {
      base.status = 'missing_anchor';
      base.problem = 'The file defines this comment but nothing in the document points at it.';
      comments.push(base);
      continue;
    }

    const starts = marks.filter((m) => m.kind === 'start');
    const ends = marks.filter((m) => m.kind === 'end');
    const refs = marks.filter((m) => m.kind === 'reference');
    const story = storyOf.get(marks[0]);
    if (!story) {
      base.status = 'missing_anchor';
      base.problem = 'The comment anchor could not be read.';
      comments.push(base);
      continue;
    }
    base.part = story.part;
    if (story.part !== 'word/document.xml') {
      base.status = 'other_part';
      base.problem = 'This comment is anchored outside the main text (a header, footer or note), so it cannot be revised here.';
      comments.push(base);
      continue;
    }
    if (starts.length > 1 || ends.length > 1 || refs.length > 1) {
      base.status = 'multiple_anchors';
      base.problem = 'This comment points at more than one place in the document.';
      comments.push(base);
      continue;
    }

    const anchor = starts[0] ?? refs[0] ?? null;
    const paragraph = anchor ? paragraphAt(story, anchor.nodeStart) : null;
    const model = paragraph ? byNodeStart.get(paragraph.nodeStart) : null;
    if (paragraph) {
      const text = story.text.slice(paragraph.textStart, paragraph.textEnd);
      base.paragraphText = model ? model.accepted : text;
      base.paragraphId = model?.id ?? null;
      base.paragraphPath = model?.path ?? '';
      base.inBody = Boolean(model);
    }

    if (starts.length === 1 && ends.length === 1) {
      const start = starts[0];
      const end = ends[0];
      if (start.hidden || end.hidden || (refs[0] && refs[0].hidden)) {
        base.status = 'deleted_anchor';
        base.problem = 'This comment is anchored to text that is marked as deleted.';
      } else if (end.offset < start.offset) {
        base.status = 'multiple_anchors';
        base.problem = 'This comment range runs backwards in the file.';
      } else {
        const words = story.text.slice(start.offset, end.offset);
        base.anchoredText = words;
        base.start = paragraph ? start.offset - paragraph.textStart : null;
        base.end = paragraph ? end.offset - paragraph.textStart : null;
        if (!words.trim()) {
          base.status = 'point';
          base.problem = 'This comment sits at a point rather than over words.';
        } else if (start.complex || end.complex) {
          base.status = 'complex_content';
          base.problem = 'This comment sits on a field, drawing or equation, whose words Word regenerates.';
        } else if (!model) {
          base.status = 'other_part';
          base.problem = 'This comment sits in text this round cannot address (inside a content control or a text box).';
        } else {
          base.status = 'range';
        }
      }
    } else if (refs.length === 1) {
      base.status = 'point';
      base.problem = 'This comment marks a point in the text rather than a range of words.';
      base.start = paragraph ? refs[0].offset - paragraph.textStart : null;
      base.end = base.start;
    } else if (!def) {
      base.status = 'missing_definition';
      base.problem = 'The document points at a comment that the file does not define.';
    } else {
      base.status = 'missing_anchor';
      base.problem = 'This comment has no readable range.';
    }
    comments.push(base);
  }

  comments.sort((a, b) => {
    const pa = a.paragraphId ?? 'zzzz';
    const pb = b.paragraphId ?? 'zzzz';
    if (pa !== pb) return pa < pb ? -1 : 1;
    return (a.start ?? 0) - (b.start ?? 0);
  });

  return {
    comments, paragraphs: loaded.paragraphs, documentXml: loaded.documentXml, sha256: loaded.sha256,
  };
}

function paragraphAt(story: Story, nodeStart: number): StoryParagraph | null {
  // By source offset, not text offset: two paragraphs that touch have the same
  // text offset at the join, and a comment at the start of the next paragraph
  // would otherwise be read as belonging to the one before it.
  for (const p of story.paragraphs) {
    if (nodeStart >= p.nodeStart && nodeStart < p.nodeEnd) return p;
  }
  return null;
}
