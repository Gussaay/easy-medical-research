// Point-by-point response to reviewer or examiner comments. The app splits the
// pasted comments into points and lays out the user's own answers; it writes no
// answer itself. A point marked "not changed" must say why.

const HEAD = /^\s*(reviewer|referee|examiner|editor)\s*#?\s*(\d+|[ivx]+)?\s*[:.)-]?\s*$/i;
const ITEM = /^\s*(?:\(?\d{1,3}[.)]|[-•*▪●]|comment\s*\d+\s*[:.)-])\s*/i;

/** Pasted comments → [{ id, who, text }]. Headings like "Reviewer 2" set who. */
export function splitComments(raw = '') {
  const lines = String(raw).replace(/\r/g, '').split('\n');
  const out = [];
  let who = '';
  let cur = null;
  const push = () => { if (cur && cur.text.trim()) out.push({ ...cur, text: cur.text.trim() }); cur = null; };
  for (const line of lines) {
    if (HEAD.test(line)) { push(); who = line.trim().replace(/[:.)-]+$/, ''); continue; }
    if (!line.trim()) { push(); continue; }
    if (ITEM.test(line)) { push(); cur = { who, text: line.replace(ITEM, '') }; continue; }
    if (!cur) cur = { who, text: '' };
    cur.text += `${cur.text ? ' ' : ''}${line.trim()}`;
  }
  push();
  return out.map((c, i) => ({ id: `c${i + 1}`, ...c }));
}

export const STATES = { changed: 'Changed', partly: 'Partly changed', notChanged: 'Not changed', open: 'Still open' };

/** Points that still need work before the letter can go. */
export function responseGaps(points = [], answers = {}) {
  const out = [];
  points.forEach((p, i) => {
    const a = answers[p.id] || {};
    if (!a.state || a.state === 'open') out.push(`Point ${i + 1} has no decision yet.`);
    else if (!String(a.reply || '').trim()) out.push(`Point ${i + 1} has no reply yet.`);
    else if (a.state === 'notChanged' && String(a.reply).trim().split(/\s+/).length < 6) out.push(`Point ${i + 1} is not changed: say why in a full sentence.`);
    if ((a.state === 'changed' || a.state === 'partly') && !String(a.where || '').trim()) out.push(`Point ${i + 1}: say where the change is (page, section or line).`);
  });
  return out;
}

/** The letter as text. */
export function responseLetter(points = [], answers = {}, { title = '', opening = '' } = {}) {
  const parts = [];
  parts.push(title.trim() ? `Response to the comments on "${title.trim()}"` : 'Response to the comments');
  if (opening.trim()) parts.push(opening.trim());
  let who = null;
  points.forEach((p, i) => {
    if (p.who !== who) { who = p.who; if (who) parts.push(who); }
    const a = answers[p.id] || {};
    const lines = [`Comment ${i + 1}: ${p.text}`, `Response: ${String(a.reply || '').trim() || '[to be written]'}`];
    if (a.state && a.state !== 'open') lines.push(`Status: ${STATES[a.state]}${String(a.where || '').trim() ? `, ${a.where.trim()}` : ''}`);
    parts.push(lines.join('\n'));
  });
  return parts.join('\n\n');
}
