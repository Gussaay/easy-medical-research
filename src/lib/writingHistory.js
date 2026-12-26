// A record of how the paper was written: every saved step with who made it
// (the author, or a change the app suggested that the author took), how many
// words came and went, and a fingerprint of the whole text after the step.
// Full drafts are kept at chosen stages. Exported, it shows the paper grew
// in the author's hands over time. Pure apart from the fingerprint, which
// uses the device's SHA-256 when there is one. Tested.
import { isAppName } from './brand.js';
import { wordDiff } from './tracked.js';

const count = (s) => (String(s || '').match(/\S+/g) || []).length;
export const MAX_LOG = 600;
export const MAX_DRAFTS = 24;

/** Who made a step: 'you' for the author's own typing or decisions, 'app' for a change the app suggested. */
export const whoOf = (by) => (!by || isAppName(by) ? 'app' : 'you');

/** Words added and removed between two versions, paragraph by paragraph: [{ before, after }]. */
export function wordsChanged(changes) {
  let added = 0;
  let removed = 0;
  for (const { before, after } of changes) {
    for (const [op, text] of wordDiff(before, after)) {
      if (op === '+') added += count(text);
      else if (op === '-') removed += count(text);
    }
  }
  return { added, removed };
}

// A short, fast fingerprint for when the device has no SHA-256.
function cyrb53(str) {
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let i = 0; i < str.length; i += 1) {
    const ch = str.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (h2 >>> 0).toString(16).padStart(8, '0') + (h1 >>> 0).toString(16).padStart(8, '0');
}

/** SHA-256 of the text, as hex, or a shorter fallback marked 'q:'. */
export async function fingerprint(text) {
  const s = String(text || '');
  try {
    const subtle = globalThis.crypto?.subtle;
    if (subtle) {
      const buf = await subtle.digest('SHA-256', new TextEncoder().encode(s));
      return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
    }
  } catch { /* fall back */ }
  return `q:${cyrb53(s)}`;
}

/** One line of the log. */
export function logEntry({ at = Date.now(), label = '', by = '', changes = [], words = 0, hash = '', stage = '' }) {
  const { added, removed } = wordsChanged(changes);
  return { at, label: String(label || '').slice(0, 140), who: stage === 'start' ? 'you' : whoOf(by), stage, added, removed, words, hash, paras: changes.length };
}

/** Keep the log within its size: the first entry always stays. */
export function pruneLog(log) {
  if (log.length <= MAX_LOG) return log;
  return [log[0], ...log.slice(log.length - MAX_LOG + 1)];
}

/** Totals for the record: how much the author wrote and how much came from the app's suggestions. */
export function logTotals(log) {
  const t = { you: { added: 0, removed: 0, steps: 0 }, app: { added: 0, removed: 0, steps: 0 }, days: 0, first: 0, last: 0 };
  const days = new Set();
  for (const e of log) {
    if (e.stage === 'start') continue;
    const side = t[e.who === 'you' ? 'you' : 'app'];
    side.added += e.added; side.removed += e.removed; side.steps += 1;
    days.add(new Date(e.at).toISOString().slice(0, 10));
  }
  t.days = days.size;
  t.first = log[0]?.at || 0;
  t.last = log[log.length - 1]?.at || 0;
  return t;
}

const when = (at) => new Date(at).toISOString().replace('T', ' ').slice(0, 16);

/**
 * The record as Markdown: totals, the saved drafts with their fingerprints,
 * every step, and the examiner panel record when there is one.
 */
export function historyMarkdown({ title = '', log = [], drafts = [], panel = '', ar = false }) {
  const T = (en, a) => (ar ? a : en);
  const t = logTotals(log);
  const lines = [`# ${T('Writing history', 'سجل الكتابة')}${title ? `: ${title}` : ''}`, ''];
  lines.push(T(
    'This record was kept by Easy Medical Research as the document was edited. Each step shows when it was saved, who made it (the author, or a change the app suggested that the author accepted into the draft), how many words came and went, and a SHA-256 fingerprint of the whole text after the step. Anyone can check a saved draft against its fingerprint.',
    'سجّل هذا السجلَّ تطبيقُ Easy Medical Research أثناء تحرير المستند. كل خطوة تبيّن وقت حفظها، ومن قام بها (الباحث، أو تعديل اقترحه التطبيق وأدخله الباحث في المسودة)، وعدد الكلمات المضافة والمحذوفة، وبصمة SHA-256 للنص كاملًا بعد الخطوة. يمكن لأي أحد مطابقة مسودة محفوظة مع بصمتها.',
  ), '');
  if (log.length) {
    lines.push(`## ${T('Summary', 'الملخص')}`, '');
    lines.push(`- ${T('From', 'من')} ${when(t.first)} ${T('to', 'إلى')} ${when(t.last)} (UTC), ${T(`on ${t.days} different days`, `في ${t.days} أيام مختلفة`)}`);
    lines.push(`- ${T('The author\'s own edits', 'تعديلات الباحث نفسه')}: ${t.you.steps} ${T('steps', 'خطوة')}, +${t.you.added} / -${t.you.removed} ${T('words', 'كلمة')}`);
    lines.push(`- ${T('Changes the app suggested and the author took', 'تعديلات اقترحها التطبيق وأخذها الباحث')}: ${t.app.steps} ${T('steps', 'خطوة')}, +${t.app.added} / -${t.app.removed} ${T('words', 'كلمة')}`);
    lines.push('');
  }
  if (drafts.length) {
    lines.push(`## ${T('Saved drafts', 'المسودات المحفوظة')}`, '');
    drafts.forEach((d, i) => lines.push(`${i + 1}. ${when(d.at)} · ${d.stage || T('Draft', 'مسودة')} · ${d.words} ${T('words', 'كلمة')} · ${d.hash}`));
    lines.push('');
  }
  if (log.length) {
    lines.push(`## ${T('Every step', 'كل الخطوات')}`, '');
    for (const e of log) {
      const who = e.stage === 'start' ? T('Start', 'البداية') : e.who === 'you' ? T('Author', 'الباحث') : T('App suggestion', 'اقتراح التطبيق');
      lines.push(`- ${when(e.at)} · ${who}${e.label ? ` · ${e.label}` : ''} · +${e.added} / -${e.removed} · ${e.words} ${T('words', 'كلمة')} · ${String(e.hash).slice(0, 16)}`);
    }
    lines.push('');
  }
  if (panel) lines.push(panel);
  return lines.join('\n');
}

/** A safe file name for a draft. */
export const draftFile = (d, i) => `${String(i + 1).padStart(2, '0')} ${new Date(d.at).toISOString().slice(0, 16).replace(/[:T]/g, '-')} ${String(d.stage || 'draft').replace(/[^\p{L}\p{N} _-]/gu, '').slice(0, 40)}.txt`;
