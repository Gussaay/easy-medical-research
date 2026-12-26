// The first page of a thesis or paper (university, logo, title, researcher, supervisor) and the
// acknowledgement. They are asked for once, checked by the author, kept with the document
// (doc.front) and written into the Word file; the editor shows only the text itself.
// Nothing here is guessed as fact: what is read from the document is shown to the author to check.
import { editPara, insertAfter } from './tracked.js';
import { allIds, headingName, outline } from './outline.js';
import { isFigure } from './figures.js';
import { isTableRow } from './tables.js';

const cur = (p) => p.t ?? p.o;
const ACK = /^(acknowledg|شكر|الشكر)/i;

/** The paragraphs of the first page and of the acknowledgement: { cover: [ids], ack: [ids], ackHead: id }. */
export function frontIds(doc) {
  if (!doc) return { cover: [], ack: [], ackHead: '' };
  const byId = new Map(doc.paras.map((p) => [p.id, p]));
  const tree = outline(doc);
  let cover = [];
  for (const n of tree) { if (n.kind !== 'cover') break; cover.push(...allIds(n)); }
  // A first page is short lines. Real text before the first heading is the paper itself and stays on the page.
  const long = cover.some((id) => cur(byId.get(id)).trim().split(/\s+/).length > 45 || isTableRow(cur(byId.get(id))) || isFigure(cur(byId.get(id))));
  if (long) cover = [];
  const node = tree.find((n) => ACK.test(headingName(n.title || '')));
  const ack = node ? allIds(node) : [];
  return { cover, ack, ackHead: node?.key || '' };
}

const LABEL = {
  researcher: /^(?:(?:prepared|submitted|presented|written|conducted|done)?\s*by|(?:the\s+)?(?:researcher|candidate|student|author|investigator)(?:\s+name)?|(?:إعداد|اعداد|الباحثة?|الطالبة?|مقدمة? من|اسم الباحثة?))\s*[:：\-–]?\s*/i,
  supervisor: /^(?:(?:under\s+the\s+)?supervis(?:ion\s+of|ed\s+by|ors?)(?:\s+name)?|(?:تحت\s+)?(?:إشراف|اشراف)|المشرفة?)\s*[:：\-–]?\s*/i,
};
const UNI = /universit|جامعة/i;
const FAC = /\b(faculty|college|institute|council|department|deanship)\b|\bschool of (?:medicine|public|nursing|health|pharmacy|graduate|postgraduate|dentistry|medical|science|tropical)|\b(?:medical|graduate|postgraduate|nursing) school\b|كلية|مجلس|معهد|قسم|عمادة/i;
const DEGREE = /submitted|fulfil|requirement|degree of|for the (award|degree)|\b(M\.?D\.?|MSc|PhD|master|diploma|doctor)\b|لنيل|درجة|استيفاء/i;
const DATE = /^(?:(?:january|february|march|april|may|june|july|august|september|october|november|december|jan|feb|mar|apr|jun|jul|aug|sep|sept|oct|nov|dec|يناير|فبراير|مارس|أبريل|مايو|يونيو|يوليو|أغسطس|سبتمبر|أكتوبر|نوفمبر|ديسمبر)\.?\s*[,-]?\s*)?(?:19|20)\d{2}(?:\s*[-–/]\s*(?:19|20)?\d{2})?\.?$/i;

/** What the first page says, read from its lines. A part that is not there stays ''. */
export function readFront(lines) {
  const out = { university: '', faculty: '', title: '', degree: '', researcher: '', supervisor: '', date: '' };
  const left = [];
  const list = lines.map((l) => String(l || '').trim()).filter(Boolean);
  let want = '';
  for (const l of list) {
    if (DATE.test(l)) { out.date ||= l.replace(/\.$/, ''); want = ''; continue; }
    const who = Object.keys(LABEL).find((k) => LABEL[k].test(l) && (l.replace(LABEL[k], '') === '' || /[:：]/.test(l) || l.split(/\s+/).length <= 9));
    if (who) {
      const name = l.replace(LABEL[who], '').trim();
      if (name) { out[who] ||= name; want = ''; } else want = who;
      continue;
    }
    if (UNI.test(l) && l.split(/\s+/).length <= 10 && !DEGREE.test(l)) { out.university ||= l; want = ''; continue; }
    if (FAC.test(l) && l.split(/\s+/).length <= 14 && !DEGREE.test(l)) { out.faculty = out.faculty ? `${out.faculty}, ${l}` : l; want = ''; continue; }
    if (want) { if (!out[want]) { out[want] = l; continue; } if (/^(M\.?B|MB|MD|Dr|Prof|MRCP|FRCP|Associate|Assistant|Consultant)/i.test(l)) { out[want] += `, ${l}`; continue; } want = ''; }
    if (DEGREE.test(l)) { out.degree = out.degree ? `${out.degree} ${l}` : l; continue; }
    left.push(l);
  }
  // The title is the longest run of what is left, never a single name-like line of two words.
  let best = '';
  left.forEach((l) => { if (l.length > best.length) best = l; });
  if (best.split(/\s+/).length >= 4) {
    out.title = best;
    // A title set on two lines.
    const i = left.indexOf(best);
    const next = left[i + 1];
    if (next && /\b(of|in|and|the|for|among|with|to|on|at|by)$/i.test(best)) out.title = `${best} ${next}`;
  }
  return out;
}

export const FRONT_FIELDS = [
  ['university', 'University', 'الجامعة'],
  ['faculty', 'Faculty and department', 'الكلية والقسم'],
  ['title', 'Research title', 'عنوان البحث'],
  ['degree', 'Submitted for (degree)', 'مقدَّم لنيل (الدرجة)'],
  ['researcher', 'Researcher', 'الباحث'],
  ['supervisor', 'Supervisor', 'المشرف'],
  ['date', 'Month and year', 'الشهر والسنة'],
];

/** What the first-page form opens with: what the author kept, else what the document says. */
export function frontOf(doc, project) {
  if (!doc) return {};
  const byId = new Map(doc.paras.map((p) => [p.id, cur(p)]));
  const ids = frontIds(doc);
  const read = readFront(ids.cover.map((id) => byId.get(id)));
  const ack = ids.ack.filter((id) => id !== ids.ackHead).map((id) => byId.get(id)).filter(Boolean).join('\n');
  const kept = doc.front || {};
  return { ...read, title: read.title || project?.manuscript?.analysis?.title || '', ack, ...kept };
}

/** Whether a first page is written into the Word file: only after the author checked it. */
export const hasCover = (front) => Boolean(front?.ok && FRONT_FIELDS.some(([k]) => String(front[k] || '').trim()));

/** The paragraphs the Word file leaves out because the checked first page and acknowledgement take their place. */
export function replacedByFront(doc) {
  const out = new Set();
  if (!doc?.front) return out;
  const ids = frontIds(doc);
  if (hasCover(doc.front)) ids.cover.forEach((id) => out.add(id));
  if (doc.front.ack !== undefined) ids.ack.forEach((id) => out.add(id));
  return out;
}

/** New words for lines of the document, as tracked changes: values { id: text }. */
export function writeLines(doc, values, meta) {
  let d = doc;
  for (const [id, text] of Object.entries(values)) {
    const p = d.paras.find((x) => x.id === id);
    if (p && cur(p) !== text) d = editPara(d, id, text.replace(/\s+/g, ' ').trim(), meta);
  }
  return d;
}

/** The acknowledgement written into the document itself, for a paper that keeps its own Word file. */
export function writeAck(doc, text, meta) {
  const lines = String(text || '').split(/\n+/).map((l) => l.trim()).filter(Boolean);
  const { ack, ackHead, cover } = frontIds(doc);
  const ids = ack.filter((id) => id !== ackHead);
  let d = doc;
  ids.forEach((id, i) => { const p = d.paras.find((x) => x.id === id); const next = lines[i] || ''; if (cur(p) !== next) d = editPara(d, id, next, meta); });
  let after = ids[ids.length - 1] || ackHead;
  if (!after) {
    if (!lines.length) return d;
    const h = insertAfter(d, cover[cover.length - 1] || null, 'Acknowledgement', meta);
    d = h.doc; after = h.id;
  }
  for (const l of lines.slice(ids.length)) { const r = insertAfter(d, after, l, meta); d = r.doc; after = r.id; }
  return d;
}
