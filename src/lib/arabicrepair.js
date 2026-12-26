// Arabic read out of a PDF comes with one fault that repeats: the joined letter lam-alef is
// stored the wrong way round, so "الأطفال" arrives as "األطفال", with words stuck together and
// spaces on the wrong side of the punctuation. The order "ا أ ل" never occurs in real Arabic, so
// where it is seen the text has this fault, and only then is anything here changed.
// Letters are put back in order; no word is added, taken out or reworded. Pure functions, tested.
const L = '\u0621-\u064A';
const FAULT = /ا[أإآا]ل/;
export const arabicFaulty = (text) => FAULT.test(String(text || ''));

// The same fault inside a word, where the swapped order could be a word of its own: only words that are not.
const WORDS = {
  الخالصة: 'الخلاصة', خالصة: 'خلاصة', خالل: 'خلال', عالقة: 'علاقة', العالقة: 'العلاقة', عالج: 'علاج', العالج: 'العلاج', عالجية: 'علاجية',
  إال: 'إلا', معدالت: 'معدلات', المعدالت: 'المعدلات', داللة: 'دلالة', الداللة: 'الدلالة', مالحظة: 'ملاحظة', المالحظة: 'الملاحظة',
  الوالية: 'الولاية', والية: 'ولاية', الواليات: 'الولايات', السالمة: 'السلامة', المالريا: 'الملاريا', مالريا: 'ملاريا', كالهما: 'كلاهما',
  الثالثة: 'الثلاثة', سالالت: 'سلالات', التحليالت: 'التحليلات', تحليالت: 'تحليلات', المقابالت: 'المقابلات', مقابالت: 'مقابلات', العامالت: 'العاملات',
  الطالب: 'الطلاب', طالب: 'طلاب', السجالت: 'السجلات', سجالت: 'سجلات', المشكالت: 'المشكلات', مشكالت: 'مشكلات', عائالت: 'عائلات', العائالت: 'العائلات',
  المؤهالت: 'المؤهلات', إحصائياالت: 'إحصائيات', االختالف: 'الاختلاف', اختالف: 'اختلاف', اختالفات: 'اختلافات', بالغ: 'بالغ',
};
// These are words both ways round ("طالب" is a student, "الثالثة" the third), so they are left to the author.
['الطالب', 'طالب', 'الثالثة', 'بالغ'].forEach((w) => delete WORDS[w]);
const PREFIX = /^([وفبكل]{0,2})(.+)$/;

const wordsOf = (text) => String(text || '').match(new RegExp(`[${L}\u064B-\u0652]+`, 'g')) || [];
const swap = (s) => s.replace(/ا([أإآا])ل/g, 'ال$1');

/** How often each word stands on its own, after the sure repairs. */
export function vocabulary(text) {
  const out = new Map();
  wordsOf(swap(String(text || ''))).forEach((w) => out.set(w, (out.get(w) || 0) + 1));
  return out;
}

function word(w, seen) {
  let x = swap(w);
  const m = x.match(PREFIX);
  for (const [pre, stem] of [['', x], m && m[1] ? [m[1], m[2]] : null].filter(Boolean)) if (WORDS[stem]) return pre + WORDS[stem];
  // "لألطفال" is "للأطفال"; "ألطفال" is "لأطفال". Short ones ("لألم", for pain) can be right as they are.
  x = x.replace(new RegExp(`^([وف]?)ل([أإآا])ل([${L}]{4,})$`), (all, a, h, rest) => (seen.has(`ال${h}${rest}`) || seen.has(`${h}${rest}`) || rest.length >= 5 ? `${a}لل${h}${rest}` : all));
  x = x.replace(new RegExp(`^([وف]?)([أإ])ل([${L}]{3,})$`), (all, a, h, rest) => (seen.has(`ال${h}${rest}`) || seen.has(`${h}${rest}`) ? `${a}ل${h}${rest}` : all));
  return x;
}

/** Words stuck together, taken apart only where both halves are words of the same document. */
function apart(w, seen) {
  if (w.length < 6 || (seen.get(w) || 0) > 1) return w;
  // A word ends at ة and ى.
  const end = w.match(new RegExp(`^([${L}]*[ةى])([${L}]{2,})$`));
  if (end) return `${end[1]} ${end[2]}`;
  const tail = w.match(/^(ال.{3,}ون)(في|من|على|إلى|عن)$/);
  if (tail) return `${tail[1]} ${tail[2]}`;
  for (let i = w.length - 3; i >= 3; i -= 1) {
    const a = w.slice(0, i);
    const b = w.slice(i);
    if (seen.has(a) && (seen.has(b) || seen.has(word(b, seen)))) return `${a} ${word(b, seen)}`;
  }
  // The second word starts with a swapped "للأ": "النمولألطفال".
  const joined = w.match(new RegExp(`^([${L}]{3,}?)(ل[أإآ]ل[${L}]{4,})$`));
  if (joined) return `${joined[1]} ${word(joined[2], seen)}`;
  return w;
}

/** One paragraph repaired. seen: the vocabulary of the whole document. */
export function repairArabicLine(line, seen) {
  const s = String(line || '');
  if (!/[\u0621-\u064A]{2}/.test(s)) return s;
  const A = `[${L}]`;
  return s
    .replace(new RegExp(`[${L}\u064B-\u0652]+`, 'g'), (w) => word(apart(swap(w), seen), seen))
    // "الأهداف :تهدف" and "جنسه.يكون": the space goes after the mark, not before it.
    .replace(new RegExp(`(${A})\\s*([:؛،.؟])(?=${A}{2})`, 'g'), '$1$2 ')
    .replace(new RegExp(`(${A})\\s+([:؛،])(?=\\s|$)`, 'g'), '$1$2')
    // "من٦شهور"
    .replace(new RegExp(`(${A}{2})([0-9٠-٩])`, 'g'), '$1 $2')
    .replace(new RegExp(`([0-9٠-٩])(${A}{2})`, 'g'), '$1 $2');
}

/** A whole text, line by line; the same text back when it does not have the fault. */
export function repairArabicText(text) {
  const s = String(text || '');
  if (!arabicFaulty(s)) return s;
  const seen = vocabulary(s);
  return s.split('\n').map((l) => repairArabicLine(l, seen)).join('\n');
}

/**
 * A document read before this repair was there. From a PDF or a text: the reading itself is put
 * right. From a Word file the words are the author's own, so the repair is a tracked change.
 * Returns { doc, count }.
 */
export function repairArabicDoc(doc, { tracked = false, why = '' } = {}) {
  const text = (doc?.paras || []).map((p) => p.t ?? p.o).join('\n');
  if (!arabicFaulty(text)) return { doc, count: 0 };
  const seen = vocabulary(text);
  let count = 0;
  const at = Date.now();
  const paras = doc.paras.map((p) => {
    const now = p.t ?? p.o;
    const next = repairArabicLine(now, seen);
    if (next === now) return p;
    count += 1;
    if (tracked) return { ...p, t: next, by: 'Easy Medical Research', why, at };
    const q = { ...p, o: repairArabicLine(p.o, seen), ...(p.t !== undefined ? { t: next } : {}) };
    delete q.chain;
    return q;
  });
  return count ? { doc: { ...doc, paras, at }, count } : { doc, count };
}
