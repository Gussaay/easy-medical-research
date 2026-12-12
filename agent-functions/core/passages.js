// Papers into passages of about 500 tokens (~375 words), kept inside one
// section so a citation points to a part of the paper a reader can find.
// Passages that look like bad text extraction (OCR noise, broken encoding)
// go to quarantine instead of the library.

export const TARGET_WORDS = 375;
const MIN_WORDS = 40;

const wc = (s) => (String(s).match(/\S+/g) || []).length;

/** Split a long paragraph at sentence ends. */
function sentences(p) {
  return p.match(/[^.!?]+(?:[.!?]+(?=\s+[A-Z(\d"']|$)|$)/g)?.map((s) => s.trim()).filter(Boolean) || [p];
}

function pack(paras, target) {
  const out = [];
  let cur = [];
  let n = 0;
  const flush = () => { if (cur.length) out.push(cur.join(' ')); cur = []; n = 0; };
  for (const para of paras) {
    const w = wc(para);
    if (w > target * 1.3) {
      flush();
      let buf = [];
      let bn = 0;
      for (const s of sentences(para)) {
        const sw = wc(s);
        if (bn + sw > target && bn) { out.push(buf.join(' ')); buf = []; bn = 0; }
        buf.push(s); bn += sw;
      }
      if (buf.length) { cur = buf; n = bn; }
      continue;
    }
    if (n + w > target && n) flush();
    cur.push(para); n += w;
  }
  flush();
  // fold a tiny tail into the passage before it
  if (out.length > 1 && wc(out[out.length - 1]) < MIN_WORDS) out[out.length - 2] += ` ${out.pop()}`;
  return out;
}

/**
 * Signs of text that did not come out of the file cleanly. Returns a reason,
 * or '' for good text.
 */
export function noise(textIn) {
  const t = String(textIn || '');
  const chars = t.replace(/\s/g, '');
  if (!chars.length) return 'empty';
  if (/�/.test(t)) return 'replacement characters';
  const letters = (chars.match(/\p{L}/gu) || []).length;
  if (letters / chars.length < 0.6) return 'too few letters';
  const ws = t.split(/\s+/).filter(Boolean);
  const long = ws.filter((w) => w.length > 30 && !/^https?:/.test(w)).length;
  if (long / ws.length > 0.05) return 'run-together words';
  const vowelless = ws.filter((w) => /^[a-z]{4,}$/i.test(w) && !/[aeiouy]/i.test(w)).length;
  if (vowelless / ws.length > 0.08) return 'garbled words';
  const single = ws.filter((w) => /^[a-z]$/i.test(w) && !/^[aAI]$/.test(w)).length;
  if (single / ws.length > 0.15) return 'broken-up letters';
  return '';
}

/**
 * One paper -> { passages, quarantined }. paper: { id, abstract[], sections[], abstractOnly }.
 * Passage ids are `${paper.id}#${n}`, stable for a given text.
 */
export function toPassages(paper, target = TARGET_WORDS) {
  const blocks = [];
  if (paper.abstract?.length) blocks.push({ title: 'Abstract', type: 'abstract', paragraphs: paper.abstract });
  if (!paper.abstractOnly) for (const s of paper.sections || []) blocks.push(s);
  const passages = [];
  const quarantined = [];
  let n = 0;
  for (const b of blocks) {
    for (const t of pack(b.paragraphs, target)) {
      n += 1;
      const p = { id: `${paper.id}#${n}`, paperId: paper.id, section: b.title || '', sectionType: b.type || 'other', text: t, words: wc(t) };
      const why = noise(t);
      if (why) quarantined.push({ ...p, reason: why });
      else if (p.words >= 12) passages.push(p);
    }
  }
  return { passages, quarantined };
}
