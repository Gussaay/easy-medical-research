// The direction of an association in the results text, held against the paper's
// own tables (Dr Qusay's review, 16 Dec 2026: figures were matched but a sentence
// saying "higher in boys" beside a table showing it higher in girls was not caught).
//
// A sentence such as "Stunting was higher among boys than girls", "X was more
// common in rural than urban children", "Mothers with no schooling had lower
// scores than those with secondary school", or in Arabic "أعلى بين الذكور مقارنة
// بالإناث" names two groups and a direction. Each group is found in a table, as a
// row or as a column, and the two figures are compared. Only a pair found with no
// doubt is checked, so a sentence the tables cannot answer is never called wrong.
// Pure, so it is tested.

const TABLE_ROW = /^\|.*\|$/;
const cellsOf = (line) => line.trim().slice(1, -1).split('|').map((c) => c.trim());

/** Tables with their heading row kept: [{ name, head: [cells], rows: [{ label, cells }] }]. */
export function headedTables(text) {
  const tables = [];
  let cur = null;
  let caption = '';
  for (const raw of String(text || '').split('\n')) {
    const line = raw.trim();
    if (TABLE_ROW.test(line) && line.length > 2) {
      const cells = cellsOf(line);
      if (/^[-:\s|]+$/.test(cells.join(''))) continue;
      if (!cur) { cur = { name: caption, head: cells, rows: [] }; tables.push(cur); continue; }
      if (cells[0]) cur.rows.push({ label: cells[0], cells: cells.slice(1) });
      continue;
    }
    cur = null;
    if (line) { const m = line.match(/^(table\s+\d+)/i); caption = m ? m[1].replace(/^t/, 'T') : ''; }
  }
  return tables.filter((t) => t.rows.length);
}

/** The figure a cell gives: its percentage when it has one ("30 (40%)" or "30 (40)"), else its first number. */
export function cellValue(raw) {
  const s = String(raw || '');
  const pct = s.match(/(-?\d+(?:\.\d+)?)\s*%/);
  if (pct) return Number(pct[1]);
  const paren = s.match(/^\s*\d+(?:\.\d+)?\s*\(\s*(\d+(?:\.\d+)?)\s*\)/);
  if (paren) return Number(paren[1]);
  const first = s.match(/-?\d+(?:\.\d+)?/);
  return first ? Number(first[0]) : null;
}

// Words that name a group in many ways, in English and Arabic.
const SAME = {
  boy: 'male', boys: 'male', male: 'male', males: 'male', men: 'male', man: 'male', ذكور: 'male', ذكر: 'male', اولاد: 'male', أولاد: 'male', رجال: 'male',
  girl: 'female', girls: 'female', female: 'female', females: 'female', women: 'female', woman: 'female', إناث: 'female', اناث: 'female', انثى: 'female', أنثى: 'female', بنات: 'female', نساء: 'female',
  urban: 'urban', حضر: 'urban', حضري: 'urban', حضرية: 'urban', مدن: 'urban',
  rural: 'rural', ريف: 'rural', ريفي: 'rural', ريفية: 'rural', قرى: 'rural',
  illiterate: 'noschool', uneducated: 'noschool', أميات: 'noschool', أمية: 'noschool', أميين: 'noschool',
};
const STOP = new Set(('the and of in on for with to a an by or was were is are from this that those these than group groups among amongst who whom which their '
  + 'children child participants patients respondents subjects cases total number mean median value values table compared versus vs '
  + 'في من على مع عن بين لدى عند وسط الذين اللاتي التي الذي هم هن كان كانت مقارنة مقارنةً').split(' '));
const DIRECTION_WORDS = /^(higher|greater|more|most|increased|increase|lower|less|least|fewer|decreased|decrease|reduced|common|frequent|prevalent|likely|significantly|slightly|much|أعلى|أكثر|أكبر|أقل|أدنى|أصغر|شيوعا|شيوعًا|انتشارا|انتشارًا)$/i;

const stem = (w) => {
  let x = w.toLowerCase();
  if (/^[؀-ۿ]/.test(x)) {
    x = x.replace(/^[وبلف](?=ال)/, '').replace(/^ال(?=..)/, '');
    return SAME[x] || x;
  }
  if (SAME[x]) return SAME[x];
  if (x.length > 5) x = x.replace(/(ing|ed)$/, '');
  if (x.length > 3) x = x.replace(/s$/, '');
  return SAME[x] || x;
};
/** The words of a phrase, as compared: numbers kept (age bands), stop words out. */
// A cut-off in a group's name ("more than 2.5 kg", "< 12 months") is part of the name: it is
// kept as "gt"/"lt" so the groups on either side of it stay apart (writing pipeline test, 22 Dec 2026).
const CUT_UP = /\b(?:more|greater|higher|above|over)\s+than\s+(?=\d)|\b(?:above|over)\s+(?=\d)|>\s*=?\s*(?=\d)|≥\s*(?=\d)/g;
const CUT_DOWN = /\b(?:less|fewer|lower|below|under)\s+than\s+(?=\d)|\b(?:below|under)\s+(?=\d)|<\s*=?\s*(?=\d)|≤\s*(?=\d)/g;
export function tokens(s) {
  return String(s || '').toLowerCase().replace(CUT_UP, ' gt ').replace(CUT_DOWN, ' lt ').replace(/[<>≤≥–—-]/g, ' ').split(/[^\p{L}\p{N}.]+/u)
    .map((w) => w.replace(/^\.+|\.+$/g, ''))
    .filter((w) => w && !STOP.has(w) && !DIRECTION_WORDS.test(w) && (w.length >= 2 || /\d/.test(w)))
    .map(stem);
}
const dice = (a, b) => {
  if (!a.length || !b.length) return 0;
  const B = new Set(b);
  const shared = new Set(a.filter((w) => B.has(w))).size;
  return (2 * shared) / (new Set(a).size + B.size);
};
const NEGATED = /\b(not|no|non|without|normal|negative|absent)\b|^لا|غير|بدون|طبيعي/i;
const NOT_DATA = /^(p\b|p[\s-]?value|sig|χ|chi|x2|df|or\b|aor|cor|odds|ci\b|95|total|overall|n$|المجموع|الإجمالي|الكلي|القيمة الاحتمالية)/i;

/** The one label that fits a group best, or null when two fit as well. */
function bestOf(group, labels, min = 0.5) {
  const scored = labels.map((l, i) => ({ i, s: dice(group, tokens(l)) })).sort((x, y) => y.s - x.s);
  if (!scored.length || scored[0].s < min) return null;
  if (scored[1] && scored[1].s === scored[0].s) return null;
  return scored[0].i;
}

const UP_EN = /^(higher|greater|more|increased)/i;
const UP_AR = /^(أعلى|أكثر|أكبر)/;
const END = '(?=\\s*(?:[,;:)]|\\.(?!\\d))|\\s+\\(|\\s+and\\b|\\s+which\\b|\\s+who\\b|\\s+with\\s+(?:a|an|the)?\\s*(?:p|significant|statistic)|$)';
const PATTERNS = [
  // "higher among boys than girls", "more common in rural than in urban children"
  new RegExp(`\\b(higher|greater|more(?:\\s+(?:common|frequent|prevalent|likely))?|increased|lower|less(?:\\s+(?:common|frequent|prevalent|likely))?|fewer|decreased|reduced)\\s+(?:among|amongst|in|for|with)\\s+(.{2,60}?)\\s*(?:\\([^)]*\\)\\s*)?(?:than|compared\\s+(?:with|to)|versus|vs)\\s+(?:in\\s+|among\\s+|amongst\\s+|for\\s+|with\\s+|those\\s+|the\\s+)*(.{2,60}?)${END}`, 'gi'),
  // "Boys had higher rates than girls", "mothers with no schooling had lower scores than those who ..."
  new RegExp(`((?:[^\\s,;.]+\\s+){0,5}[^\\s,;.]+)\\s+(?:had|showed|reported|recorded|scored|were|was)\\s+(?:a\\s+|an\\s+|the\\s+|significantly\\s+|slightly\\s+|much\\s+)*(higher|greater|lower|more|less|fewer)\\b[^.;]{0,50}?\\bthan\\s+(?:did\\s+|were\\s+|the\\s+|those\\s+|in\\s+|among\\s+)*(.{2,60}?)${END}`, 'gi'),
];
const PATTERN_AR = /(أعلى|أكثر|أكبر|أقل|أدنى|أصغر)\s+(?:شيوع[ًا]+\s+|انتشار[ًا]+\s+)?(?:في|بين|لدى|عند|وسط)\s+(.{2,50}?)\s*(?:\([^)]*\)\s*)?(?:مقارنة[ًً]?\s*(?:ب|مع)\s*|من\s+(?:نظرائهم\s+|نظيراتهن\s+)?(?:في\s+|بين\s+|لدى\s+|عند\s+)?|عن\s+)(.{2,50}?)(?=\s*[،,.؛:)(]|$)/g;

/** The comparisons a sentence makes: [{ up, a, b, text }]. */
export function comparisons(sentence) {
  const out = [];
  // A group named by a cut-off ("more than 2.5 kg") holds a "than" of its own: it is kept out of
  // the comparison patterns and put back in the group names (writing pipeline test, 22 Dec 2026:
  // no sentence about groups named this way was ever checked).
  const s = String(sentence || '').replace(/\bvs\./gi, 'vs').replace(/\b(more|less|greater|fewer|lower|higher)\s+than\s+(?=[<>≤≥]?\s*\d)/gi, '$1\u2060than\u2060');
  const back = (x) => x.replace(/\u2060than\u2060/g, ' than ');
  // The figure in brackets after the second group goes with the comparison: "than urban (35%)".
  const whole = (m) => m[0] + ((s.slice(m.index + m[0].length).match(/^\s*\([^)]*\)/) || [''])[0]);
  for (const re of PATTERNS) {
    // "higher among boys than girls" also reads as "<subject> was higher … than girls": take the first reading only.
    if (re === PATTERNS[1] && out.length) break;
    for (const m of s.matchAll(re)) {
      const firstIsWord = re === PATTERNS[0];
      const word = firstIsWord ? m[1] : m[2];
      const a = firstIsWord ? m[2] : m[1];
      out.push({ up: UP_EN.test(word), a: back(a).trim(), b: back(m[3]).trim(), text: back(whole(m)) });
    }
  }
  for (const m of s.matchAll(PATTERN_AR)) out.push({ up: UP_AR.test(m[1]), a: m[2].trim(), b: m[3].trim(), text: whole(m) });
  return out;
}

const splitSentences = (prose) => String(prose || '').replace(/\bvs\./gi, 'vs').replace(/\s+/g, ' ')
  .split(/(?<=[.!?؟])\s+(?=[A-Z(؀-ۿ])/);

/**
 * Each comparison in the results whose direction the tables (or the sentence's
 * own two figures) contradict:
 * [{ sentence, up, a, b, aValue, bValue, table, where, from: 'table' | 'sentence' }].
 */
export function directionAgainstTables(results, text) {
  const tables = headedTables(text);
  const prose = String(results || '').split('\n').map((l) => l.trim())
    .filter((l) => l && !TABLE_ROW.test(l) && !/^(table|figure|fig\.|الجدول|جدول|الشكل)\s*\d+/i.test(l))
    .map((l) => (/[.!?:؟]$/.test(l) ? l : `${l}.`)).join(' ');
  const differ = [];
  let checked = 0;
  for (const sentence of splitSentences(prose)) {
    for (const c of comparisons(sentence)) {
      const ga = tokens(c.a);
      const gb = tokens(c.b);
      if (!ga.length || !gb.length) continue;
      const wrong = (x, y) => x !== y && (c.up ? x < y : x > y);
      // The sentence's own figures, when it gives one for each group: "higher in boys (40%) than girls (25%)".
      const own = [...c.text.matchAll(/(\d+(?:\.\d+)?)\s*%/g)].map((m) => Number(m[1]));
      if (own.length === 2) {
        checked += 1;
        if (wrong(own[0], own[1])) differ.push({ sentence: sentence.trim(), up: c.up, a: c.a, b: c.b, aValue: own[0], bValue: own[1], table: '', where: '', from: 'sentence' });
        continue;
      }
      const named = sentence.match(/\bTable\s+(\d+)|الجدول\s*(?:رقم\s*)?\(?(\d+)/i);
      const pool = named ? tables.filter((t) => t.name.toLowerCase() === `table ${named[1] || named[2]}`) : tables;
      const outcome = tokens(sentence).filter((w) => !ga.includes(w) && !gb.includes(w));
      const found = [];
      for (const t of pool) {
        const labels = t.rows.map((r) => r.label);
        const ia = bestOf(ga, labels);
        const ib = bestOf(gb, labels);
        // The groups as rows: compare them in the column the outcome names, else the first data column.
        if (ia != null && ib != null && ia !== ib) {
          const cols = t.head.slice(1).map((h, j) => ({ h, j })).filter(({ h }) => !NOT_DATA.test(h));
          const usable = cols.filter(({ j }) => cellValue(t.rows[ia].cells[j]) != null && cellValue(t.rows[ib].cells[j]) != null);
          const wantsNot = outcome.some((w) => /^(not|no|non|without|غير|بدون)$/.test(w));
          let pick = null;
          if (usable.length) {
            const scored = usable.map((u) => ({ ...u, s: dice(outcome, tokens(u.h)) - (NEGATED.test(u.h) && !wantsNot ? 1 : 0) })).sort((x, y) => y.s - x.s);
            if (scored[0].s > 0 && !(scored[1] && scored[1].s === scored[0].s)) pick = scored[0];
            else if (usable.filter((u) => !NEGATED.test(u.h)).length >= 1) pick = usable.find((u) => !NEGATED.test(u.h));
          }
          if (pick) found.push({ t, where: pick.h, whereKind: 'column', aLabel: t.rows[ia].label, bLabel: t.rows[ib].label, aValue: cellValue(t.rows[ia].cells[pick.j]), bValue: cellValue(t.rows[ib].cells[pick.j]) });
          continue;
        }
        // The groups as columns: compare them in the row the outcome names.
        const heads = t.head.slice(1);
        const ca = bestOf(ga, heads);
        const cb = bestOf(gb, heads);
        if (ca != null && cb != null && ca !== cb && outcome.length) {
          const ir = bestOf(outcome, labels, 0.34);
          if (ir != null) {
            const va = cellValue(t.rows[ir].cells[ca]);
            const vb = cellValue(t.rows[ir].cells[cb]);
            if (va != null && vb != null) found.push({ t, where: t.rows[ir].label, whereKind: 'row', aLabel: heads[ca], bLabel: heads[cb], aValue: va, bValue: vb });
          }
        }
      }
      // Only one table may answer it. When several do (the same groups in tables of several
      // variables), the one whose variable the sentence names answers; a tie is left alone.
      let f = found.length === 1 ? found[0] : null;
      if (found.length > 1) {
        const words = tokens(sentence);
        const ranked = found.map((x) => ({ x, s: dice(words, tokens(x.t.head.join(' '))) })).sort((p, q) => q.s - p.s);
        if (ranked[0].s > 0 && ranked[0].s > ranked[1].s) f = ranked[0].x;
      }
      if (!f) continue;
      checked += 1;
      if (wrong(f.aValue, f.bValue)) differ.push({ sentence: sentence.trim(), up: c.up, a: c.a, b: c.b, aValue: f.aValue, bValue: f.bValue, aLabel: f.aLabel, bLabel: f.bLabel, table: f.t.name, where: f.where, whereKind: f.whereKind, from: 'table' });
    }
  }
  return { checked, differ };
}
