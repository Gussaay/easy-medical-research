// One document per project. A project's text used to live in two places: the uploaded paper
// (manudoc.js, with tracked changes) and the chapters of the Thesis page (thesisStore.js).
// Now the paper is the document: the chapter page shows it as an abstract, chapters and a
// reference list, and writes every edit back into it as a tracked change. A project that was
// written in the app keeps its chapters where they are until it is checked, when they become
// the document. The copy left behind is kept until the author deletes it.
// The first half is pure and tested in onedoc.test.js.
import { allIds, flatten, headingLevel, nodeTitle, outline, sectionKind } from './outline.js';
import { isTableRow, isTableRule, withoutBold } from './tables.js';
import { docText, editPara, insertAfter } from './tracked.js';
import { getStore, setStore } from './store.js';
import { analyseManuscript } from './manuscript.js';
import { ensureDoc, textKey } from './manudoc.js';
import { figuresKey } from './figures.js';
import { updateProject } from './projects.js';
import { thesisKey, thesisWords } from './thesisStore.js';

const now = (p) => (p.t === undefined ? p.o : p.t);
const squash = (s) => String(s || '').replace(/\s+/g, ' ').trim();
// The document keeps words, not marks: a heading loses its #, and **bold** its stars.
const bare = (line) => withoutBold(squash(line).replace(/^#{1,3}\s+/, ''));
const linesOf = (text) => String(text || '').split(/\n+/).map(squash).filter((l) => l && !isTableRule(l));

/** Lines as the chapter page writes them: a blank line between paragraphs, none between table rows. */
function join(lines) {
  return lines.map((l, i) => (i === 0 ? l : `${isTableRow(l) && isTableRow(lines[i - 1]) ? '\n' : '\n\n'}${l}`)).join('');
}

/** What each part of the document is made of: { abstract, references, chapters, hidden }, each with its paragraphs. */
function parts(doc) {
  const tree = outline(doc);
  const byId = new Map((doc?.paras || []).map((p) => [p.id, p]));
  const lines = (node, mark = true) => {
    const levels = new Map(flatten([node]).filter((n) => n.key !== node.key).map((n) => [n.key, n.level]));
    const ids = allIds(node);
    // The heading itself, and a "CHAPTER ONE" line above it, are not part of the text under it.
    const from = node.key === 'start' ? 0 : ids.indexOf(node.key) + 1;
    return ids.slice(from).map((id) => ({ id, text: squash(now(byId.get(id))) })).filter((x) => x.text)
      .map(({ id, text }) => ({ id, line: mark && levels.has(id) ? `${'#'.repeat(Math.min(Math.max(levels.get(id), 2), 3))} ${text}` : text }));
  };
  const out = { abstract: null, references: null, chapters: [], hidden: [] };
  for (const node of tree) {
    if (['cover', 'contents', 'front'].includes(node.kind)) out.hidden.push(node);
    else if (node.kind === 'abstract' && !node.arabic && !out.abstract) out.abstract = { node, items: lines(node, false) };
    else if (node.kind === 'references' && !out.references) out.references = { node, items: lines(node, false) };
    else out.chapters.push({ node, id: node.key, title: nodeTitle(node, tree), items: lines(node) });
  }
  return out;
}

/** The document as the chapter page shows it: { abstract, chapters: [{ id, title, body }], references, hidden }. */
export function documentParts(doc) {
  const p = parts(doc);
  return {
    abstract: p.abstract ? p.abstract.items.map((x) => x.line).join('\n\n') : '',
    chapters: p.chapters.map((c) => ({ id: c.id, title: c.title, body: join(c.items.map((x) => x.line)) })),
    references: p.references ? p.references.items.map((x) => x.line).join('\n') : '',
    hidden: p.hidden.map((n) => n.title).filter(Boolean),
  };
}

const MINE = { by: 'You', why: 'Your edit' };

function put(doc, afterId, lines, meta) {
  let d = doc;
  let after = afterId;
  for (const line of lines) {
    const r = insertAfter(d, after, bare(line), meta);
    d = r.doc;
    // insertAfter puts a paragraph with nothing before it at the end; here that means the very start.
    if (!after) d = { ...d, paras: [d.paras[d.paras.length - 1], ...d.paras.slice(0, -1)] };
    after = r.id;
  }
  return { doc: d, after };
}

/** Make the paragraphs of one part read as `next`, touching only the ones that differ. */
function sync(doc, items, next, headId, meta) {
  let a = 0;
  while (a < items.length && a < next.length && items[a].line === next[a]) a += 1;
  let z = 0;
  while (z < items.length - a && z < next.length - a && items[items.length - 1 - z].line === next[next.length - 1 - z]) z += 1;
  const old = items.slice(a, items.length - z);
  const fresh = next.slice(a, next.length - z);
  let d = doc;
  old.forEach((x, i) => { d = editPara(d, x.id, i < fresh.length ? bare(fresh[i]) : '', meta); });
  if (fresh.length > old.length) {
    const after = old.length ? old[old.length - 1].id : a ? items[a - 1].id : headId;
    d = put(d, after, fresh.slice(old.length), meta).doc;
  }
  return d;
}

const headOf = (node) => (node.key === 'start' ? null : node.key);
const lastId = (node) => { const ids = allIds(node); return ids[ids.length - 1] || null; };

/** A title that stands as a chapter of its own, not as a heading inside the one before it. */
export const chapterTitle = (title, n) => {
  const t = /^(chapter\s*\d*)?$/i.test(squash(title)) ? `Chapter ${n}: New chapter` : squash(title);
  return headingLevel(t) === 1 ? t : `Chapter ${n}: ${t}`;
};

export function writeAbstract(doc, text, meta = MINE) {
  const p = parts(doc);
  if (p.abstract) return sync(doc, p.abstract.items, linesOf(text).map(bare), headOf(p.abstract.node), meta);
  if (!linesOf(text).length) return doc;
  const before = p.hidden[p.hidden.length - 1];
  return put(doc, before ? lastId(before) : null, ['Abstract', ...linesOf(text)], meta).doc;
}

export function writeReferences(doc, text, meta = MINE) {
  const p = parts(doc);
  if (p.references) return sync(doc, p.references.items, linesOf(text), headOf(p.references.node), meta);
  if (!linesOf(text).length) return doc;
  return put(doc, doc.paras[doc.paras.length - 1]?.id || null, ['References', ...linesOf(text)], meta).doc;
}

const ORDER = ['introduction', 'literature', 'methods', 'results', 'discussion', 'conclusion'];

/** The chapters as the page now has them: text edited, renamed, added or removed. */
export function writeChapters(doc, chapters, meta = MINE) {
  const p = parts(doc);
  const keep = new Map(chapters.map((c) => [c.id, c]));
  let d = doc;
  for (const c of p.chapters) {
    const next = keep.get(c.id);
    if (!next) {
      const ids = new Set(allIds(c.node));
      for (const x of doc.paras) if (ids.has(x.id) && now(x) !== '') d = editPara(d, x.id, '', meta);
      continue;
    }
    if (headOf(c.node) && squash(next.title) && squash(next.title) !== squash(c.title)) d = editPara(d, c.id, squash(next.title), meta);
    const was = join(c.items.map((x) => x.line));
    if (next.body !== was) d = sync(d, c.items, linesOf(next.body), headOf(c.node), meta);
  }
  const have = new Set(p.chapters.map((c) => c.id));
  const added = chapters.filter((c) => !have.has(c.id));
  if (added.length) {
    const body = p.chapters.filter((c) => c.node.kind !== 'appendix');
    const last = body[body.length - 1]?.node || p.abstract?.node || p.hidden[p.hidden.length - 1];
    // The place after the last chapter, new paragraphs just put at its end included.
    let after = last ? lastId(last) : null;
    if (last) {
      const at = new Set(doc.paras.map((x) => x.id));
      let i = d.paras.findIndex((x) => x.id === after);
      while (d.paras[i + 1] && !at.has(d.paras[i + 1].id)) i += 1;
      after = d.paras[i]?.id || after;
    }
    const early = [];
    const late = [];
    for (const c of added) {
      // An Introduction written after the Results still goes before them.
      const k = ORDER.indexOf(sectionKind(c.title));
      const next = k < 0 ? null : body.find((x) => ORDER.indexOf(x.node.kind) > k);
      if (next && headOf(next.node)) early.push([c, allIds(next.node)[0]]); else late.push(c);
    }
    for (const [c, beforeId] of early) {
      const i = d.paras.findIndex((x) => x.id === beforeId);
      const n = body.findIndex((x) => allIds(x.node)[0] === beforeId) + 1;
      d = put(d, i > 0 ? d.paras[i - 1].id : null, [chapterTitle(c.title, n), ...linesOf(c.body)], meta).doc;
    }
    late.forEach((c, i) => {
      const r = put(d, after, [chapterTitle(c.title, body.length + i + 1), ...linesOf(c.body)], meta);
      d = r.doc; after = r.after;
    });
  }
  return d;
}

// ---------- the chapters written in the app become the document ----------

/** The chapters as one text, each heading one the document's outline can read. */
export function textOfChapters({ abstract = '', chapters = [], references = '' }) {
  const out = [];
  if (linesOf(abstract).length) out.push('Abstract', ...linesOf(abstract).map(bare));
  chapters.forEach((c, i) => { if (linesOf(c.body).length) out.push(chapterTitle(c.title, i + 1), ...linesOf(c.body).map(bare)); });
  if (linesOf(references).length) out.push('References', ...linesOf(references));
  return out.join('\n');
}

const list = (v) => (Array.isArray(v) ? v.filter((c) => c && typeof c === 'object') : []);
const keptOf = (projectId) => ({
  abstract: String(getStore(thesisKey('thesisAbstract', projectId), '') || ''),
  chapters: list(getStore(thesisKey('thesisChapters', projectId), [])),
  references: String(getStore(thesisKey('thesisReferences', projectId), '') || ''),
});

export const MIN_TO_CHECK = 80;

/**
 * Make the chapters written in the app the project's document, so the checks, the editor and
 * the submission read the same text. The project keeps its place; the chapters stay as a copy.
 */
export function chaptersToDocument(project) {
  const kept = keptOf(project.id);
  const text = textOfChapters(kept);
  if (text.split(/\s+/).filter(Boolean).length < MIN_TO_CHECK) throw new Error(`Write at least ${MIN_TO_CHECK} words first, so there is something to check.`);
  // A .txt name says one line is one paragraph (manudoc.getDoc).
  const name = `${squash(project.name) || 'My document'}.txt`;
  setStore(textKey(project.id), text.slice(0, 400000));
  setStore(figuresKey(project.id), {});
  const doc = ensureDoc(project.id, name);
  const analysis = analyseManuscript(text, { name });
  // The chapters carry no title of their own: it is the title page's, or the project's.
  const title = squash(getStore(thesisKey('thesisMeta', project.id), {})?.title) || squash(project.name);
  updateProject(project.id, { manuscript: { name, inApp: true, at: Date.now(), analysis: { ...analysis, facts: { ...(analysis.facts || {}), title } }, checks: null, ai: '' } });
  // Approvals and the passages kept with citations follow their chapters.
  const written = kept.chapters.filter((c) => linesOf(c.body).length);
  const made = documentParts(doc).chapters;
  if (made.length === written.length) {
    for (const part of ['thesisApprovals', 'thesisCiteSupport', 'thesisChapterSources', 'thesisThemes']) {
      const old = getStore(thesisKey(part, project.id), null);
      if (!old || typeof old !== 'object' || Array.isArray(old)) continue;
      const next = { ...old };
      written.forEach((c, i) => { if (c.id in old) next[made[i].id] = old[c.id]; });
      setStore(thesisKey(part, project.id), next);
    }
  }
  return doc;
}

/** Chapters written in the app for a project whose document is a paper, and what of them the document lacks. */
export function keptChapters(projectId, doc) {
  const kept = keptOf(projectId);
  // An abstract or a reference list alone was filled in from the paper itself.
  if (!kept.chapters.some((c) => linesOf(c.body).length)) return null;
  const words = thesisWords(projectId);
  const inDoc = new Set(docText(doc).split('\n').map((l) => squash(l).toLowerCase()));
  const missing = kept.chapters.map((c) => ({ ...c, lines: linesOf(c.body).filter((l) => !inDoc.has(bare(l).toLowerCase())) })).filter((c) => c.lines.length);
  return { words, missing, missingWords: missing.reduce((n, c) => n + c.lines.join(' ').split(/\s+/).length, 0) };
}

/** Add what the document lacks: at the end of the chapter of the same kind, else as a chapter of its own. */
export function addKept(doc, missing) {
  const now2 = documentParts(doc).chapters;
  const next = now2.map((c) => ({ ...c }));
  for (const m of missing) {
    const kind = sectionKind(m.title);
    const home = kind && next.find((c) => sectionKind(c.title) === kind);
    const text = join(m.lines);
    if (home) home.body = home.body ? `${home.body}\n\n${text}` : text;
    else next.push({ id: `kept-${m.id}`, title: m.title, body: text });
  }
  return writeChapters(doc, next, { by: 'You', why: 'From the chapters you wrote in the app' });
}

/** Delete the copy left behind. Only on the author's own word. */
export function dropKept(projectId) {
  for (const part of ['thesisChapters', 'thesisAbstract', 'thesisReferences']) setStore(thesisKey(part, projectId), null);
}
