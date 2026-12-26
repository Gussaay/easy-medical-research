// A sentence is suggested once, goes in once and stands once (Dr Qusay's report on 1.0.224: a correction put in
// twice, two suggestions on one sentence that together double it, one added and asked for again). Pure.
import { inWords as flat, stands } from './handled.js';

const parts = (s) => String(s || '').split(/(?<=[^\d\s][.!?][)"”’]?)\s+(?=["“(]?[\p{Lu}\d[])/u);
const LONG = 40; // shorter ones ("See Table 2.") may well stand twice
const long = (s) => flat(s).length >= LONG && /\p{L}/u.test(s);

/**
 * Words with no sentence in them twice, and none that the paragraph has already outside the words they replace.
 * before: what they replace; para: the paragraph as it reads now.
 */
export function onceEach(words, { before = '', para = '' } = {}) {
  const text = String(words || '');
  const at = before ? String(para).indexOf(before) : -1;
  const round = para && (at >= 0 || !before) ? flat(at >= 0 ? `${para.slice(0, at)} | ${para.slice(at + before.length)}` : para) : '';
  const own = flat(before);
  const seen = new Set();
  let cut = false;
  const lines = text.split('\n').map((line) => parts(line).filter((s) => {
    if (!long(s)) return true;
    const k = flat(s);
    if (seen.has(k) || (round.includes(k) && !own.includes(k))) { cut = true; return false; }
    seen.add(k);
    return true;
  }).join(' '));
  return cut ? lines.filter((l, i) => l || !text.split('\n')[i]).join('\n').trim() : text;
}

/** Paragraphs that say a sentence again: [{ p, sentence, text }], where text is the paragraph without it. groups: lists of paragraphs read together (one chapter each). */
export function saidTwice(groups, cur) {
  const out = [];
  for (const list of groups) {
    const seen = new Set();
    for (const p of list) {
      const keep = [];
      const again = [];
      for (const s of parts(cur(p))) {
        const k = flat(s);
        // A caption or a heading may stand twice; a whole sentence may not.
        if (long(s) && k.split(' ').length >= 8 && /[.!?][)"”’]?$/.test(s.trim())) {
          if (seen.has(k)) { again.push(s.trim()); continue; }
          seen.add(k);
        }
        keep.push(s);
      }
      if (again.length) out.push({ p, sentence: again[0], text: keep.join(' ') });
    }
  }
  return out;
}

const wordsIn = (f) => (f.kind === 'review' ? f.add || f.after || '' : f.fix?.text || '');
/** Is this finding about something a row put in already, whose words still stand? */
export function alreadyIn(f, rows, text) {
  return rows.some((r) => {
    if (!r.words || !stands(r, text)) return false;
    if (r.id === f.id && !['order', 'reference', 'claim'].includes(f.kind)) return true;
    // Another reading of a sentence its author has just settled: only a mistake in it is worth asking again.
    if (!['review', 'layer'].includes(f.kind) || f.level === 'fix' || !f.quote) return false;
    const q = flat(f.quote); const w = flat(r.words);
    return q.length > 25 && w.length > 25 && r.check !== 'references' && !['rule', 'claim'].includes(r.kind) && (w.includes(q) || q.includes(w));
  });
}

// Which of two suggestions on one sentence is shown: what the data say first, then the reading of the chapter, then the language layer.
const RANK = (f) => (f.check === 'results' ? 0 : f.kind === 'review' ? (f.level === 'fix' ? 1 : 2) : f.kind === 'layer' ? 3 : -1);
/** One suggestion for one sentence, and nothing that a rule changes already. findings carry check, quote and their words. */
export function onePerSentence(findings) {
  const rules = findings.filter((f) => f.kind === 'rule' && f.fix?.text && !f.left);
  const list = findings.filter((f) => !f.left && f.quote && RANK(f) >= 0 && wordsIn(f)).sort((a, b) => RANK(a) - RANK(b));
  const gone = new Set();
  const kept = [];
  for (const f of list) {
    const q = flat(f.quote);
    const to = flat(wordsIn(f));
    if (q.length < 25) continue;
    // The rule makes the same change in the whole paragraph.
    if (rules.some((r) => String(r.quote).includes(f.quote) && !r.fix.text.includes(f.quote) && flat(r.fix.text).includes(to))) { gone.add(f); continue; }
    const same = kept.some((k) => { const o = flat(k.quote); return o.includes(q) || q.includes(o); });
    if (same) { gone.add(f); continue; }
    kept.push(f);
  }
  return gone.size ? findings.filter((f) => !gone.has(f)) : findings;
}
