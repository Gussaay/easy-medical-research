// A round of supervisor comments: the student answers each comment in their
// own words, marks it done or not changed (with the reason), and sends the
// list back. Nothing here writes a reply for the student.

/** The comments of one feedback file that need an answer: section comments, then sign-off items marked to fix. */
export function commentItems(fb, signOff = []) {
  const out = (fb.comments || []).filter((c) => String(c.text || '').trim()).map((c) => ({ key: `c:${c.section}`, title: c.title, text: c.text }));
  for (const c of fb.checks || []) {
    if (c.state !== 'fix') continue;
    const item = signOff.find((s) => s.id === c.id);
    out.push({ key: `s:${c.id}`, title: item?.en || c.id, text: c.note || '' });
  }
  return out;
}

/** Round number of a feedback file: its place among files for the same project (or pack), oldest first. */
export function roundNumber(list = [], fb) {
  const same = list.filter((x) => (fb.project ? x.project === fb.project : x.packId === fb.packId));
  const sorted = [...same].sort((a, b) => String(a.at).localeCompare(String(b.at)));
  return Math.max(1, sorted.findIndex((x) => x === fb) + 1);
}

/** Counts by status. A comment with no status is still open. */
export function roundSummary(items, responses = {}) {
  const n = { open: 0, done: 0, notChanged: 0 };
  for (const i of items) n[responses[i.key]?.status || 'open'] += 1;
  return { ...n, total: items.length };
}

/** The response list to send back, in the student's own words. */
export function responseListText(fb, items, responses = {}, round = 1) {
  const mark = { done: 'DONE', notChanged: 'NOT CHANGED', open: 'STILL OPEN' };
  const lines = [`Response to comments, round ${round}${fb.project ? `: ${fb.project}` : ''}`, `Comments from ${fb.supervisor || 'supervisor'} dated ${String(fb.at || '').slice(0, 10)}`, ''];
  items.forEach((it, k) => {
    const r = responses[it.key] || {};
    lines.push(`${k + 1}. ${it.title}`);
    if (it.text) lines.push(`   Comment: ${it.text.replace(/\s+/g, ' ').trim()}`);
    lines.push(`   ${mark[r.status || 'open']}${r.reply ? `: ${r.reply.replace(/\s+/g, ' ').trim()}` : ''}`);
    lines.push('');
  });
  const s = roundSummary(items, responses);
  lines.push(`${s.done} done, ${s.notChanged} not changed with a reason, ${s.open} still open.`);
  return lines.join('\n');
}
