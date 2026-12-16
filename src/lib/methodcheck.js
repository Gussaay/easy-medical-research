// Methodology checks that read the text alone (Malaz thesis test, 2026-12-16,
// recommendations 6 to 10). They look at numbers, dates, wording and design,
// never at clinical content. Each finding says where it is and what to check.

import { directionAgainstTables } from './direction.js';

const sentences = (text) => String(text || '').replace(/\b\d{1,4}\s*\|\s*P\s?a\s?g\s?e\b/gi, '. ').replace(/\s+/g, ' ').split(/(?<=[.!?])\s+(?=[A-Z(])/);
const near = (text, i, span = 120) => text.slice(Math.max(0, i - span), i + span);
const fmt = (x) => (Math.round(x * 10) / 10).toFixed(1);

/** Wilson 95% interval for a proportion, as percentages with one decimal. */
export function wilson(a, n, z = 1.96) {
  if (!(n > 0) || a < 0 || a > n) return null;
  const p = a / n;
  const d = 1 + (z * z) / n;
  const centre = (p + (z * z) / (2 * n)) / d;
  const half = (z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n))) / d;
  return { p: p * 100, low: Math.max(0, centre - half) * 100, high: Math.min(1, centre + half) * 100 };
}

/** "45/70 (64.3%)" and "45 of 70 (64.3%)" where the percent does not match. */
export function percentMismatches(text) {
  const out = [];
  const re = /\b(\d{1,5})\s*(?:\/|out of|of)\s*(\d{1,5})\s*\(\s*(\d{1,3}(?:\.\d+)?)\s*%\s*\)/gi;
  for (const m of String(text || '').matchAll(re)) {
    const [whole, a, n, p] = m;
    const real = (Number(a) / Number(n)) * 100;
    if (Number(n) > 0 && Number(a) <= Number(n) && Math.abs(real - Number(p)) > 0.6) out.push({ text: whole, stated: Number(p), real: Number(fmt(real)) });
  }
  return out;
}

// ---------- the results text against the paper's own tables (review 1.0.55) ----------
const TABLE_ROW = /^\|.*\|$/;
const cellsOf = (line) => line.trim().slice(1, -1).split('|').map((c) => c.trim());
const LABEL_STOP = new Set('the and of in on for with to a an by or was were is are from this that total number mean median yes no other none all not variable variables characteristic characteristics frequency percentage percent value values table'.split(' '));
const labelWords = (s) => String(s || '').toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((w) => w.length >= 3 && !LABEL_STOP.has(w) && !/^\d+$/.test(w));
const valuesIn = (s) => (String(s || '').match(/\d+(?:\.\d+)?/g) || []).map(Number);
const same = (stated, inTable) => Math.abs(stated - inTable) <= 0.15 || (Number.isInteger(stated) && Math.round(inTable) === stated && Math.abs(stated - inTable) < 0.5);

/**
 * The tables in the text (rows written "| a | b |"), with their captions:
 * [{ name: 'Table 2' | '', rows: [{ label, values: [numbers] }] }]. The first
 * row of each table is its heading and is not checked.
 */
export function paperTables(text) {
  const lines = String(text || '').split('\n');
  const tables = [];
  let cur = null;
  let caption = '';
  for (const raw of lines) {
    const line = raw.trim();
    if (TABLE_ROW.test(line) && line.length > 2) {
      if (!cur) { cur = { name: caption, rows: [], head: true }; tables.push(cur); }
      const cells = cellsOf(line);
      if (cur.head) { cur.head = false; continue; }
      if (/^[-:\s|]+$/.test(cells.join(''))) continue;
      const values = valuesIn(cells.slice(1).join(' '));
      if (cells[0] && values.length) cur.rows.push({ label: cells[0], values });
      continue;
    }
    cur = null;
    if (line) { const m = line.match(/^(table\s+\d+)/i); caption = m ? m[1].replace(/^t/, 'T') : ''; }
  }
  return tables.filter((t) => t.rows.length);
}

/**
 * Each percentage the results text gives for a row of a table, held against
 * that row: [{ sentence, stated, table, row, values }] where they differ.
 * Only a figure whose sentence names the row (and its table, when it says
 * "Table N") is checked, so a figure the tables do not hold is never called wrong.
 */
export function resultsAgainstTables(results, tables) {
  if (!tables.length) return { checked: 0, differ: [] };
  // One line is one paragraph: end each with a stop, and leave out table rows and
  // captions, so "See table (8)" and the next caption never run into the next sentence.
  const prose = String(results || '').split('\n').map((l) => l.trim())
    .filter((l) => l && !TABLE_ROW.test(l) && !/^(table|figure|fig\.)\s*\d+/i.test(l))
    .map((l) => (/[.!?:]$/.test(l) ? l : `${l}.`)).join(' ');
  const all = tables.flatMap((t) => t.rows.map((r) => ({ ...r, table: t.name })));
  const anyTable = all.flatMap((r) => r.values);
  const differ = [];
  let checked = 0;
  for (const sentence of sentences(prose)) {
    const stated = [...sentence.matchAll(/(\d{1,3}(?:\.\d+)?)\s?%/g)].filter((m) => !/95\s?%$/.test(sentence.slice(0, m.index + m[0].length)) || !/ci|confidence/i.test(sentence.slice(m.index, m.index + 40))).map((m) => Number(m[1]));
    if (!stated.length) continue;
    const named = sentence.match(/\bTable\s+(\d+)/i);
    const pool = named ? all.filter((r) => r.table.toLowerCase() === `table ${named[1]}`) : all;
    const words = new Set(labelWords(sentence));
    let best = 0;
    let rows = [];
    for (const r of pool) {
      const lw = labelWords(r.label);
      const score = lw.filter((w) => words.has(w)).length;
      if (!lw.length || !score) continue;
      if (score > best) { best = score; rows = [r]; } else if (score === best) rows.push(r);
    }
    if (!rows.length) continue;
    for (const v of stated) {
      if (v === 100 || v === 0) continue;
      checked += 1;
      if (rows.some((r) => r.values.some((x) => same(v, x)))) continue;
      // Held in another row the sentence may also mean: not called wrong. A table
      // can put the groups in its columns and the dates in its rows (his Table 6),
      // so a figure held anywhere in the tables it may mean is never called wrong.
      if (rows.length > 1 || pool.some((r) => r.values.some((x) => same(v, x))) || (!named && anyTable.some((x) => same(v, x)))) continue;
      differ.push({ sentence: sentence.trim(), stated: v, table: rows[0].table, row: rows[0].label, values: rows[0].values });
    }
  }
  return { checked, differ };
}

const PEOPLE = '(?:children|child|participants|patients|respondents|mothers|caregivers|infants|neonates|newborns|students|subjects|cases|households|women|orphans)';

/** Every place the text states how many took part, with the number. */
export function sampleStatements(text) {
  const t = String(text || '');
  const out = [];
  const res = [
    /sample size (?:was|of|is|=)\s*(?:calculated (?:to be|as)\s*)?(\d{2,5})/gi,
    new RegExp(`\\ba total of (\\d{2,5}) ${PEOPLE}`, 'gi'),
    new RegExp(`\\b(\\d{2,5}) ${PEOPLE} (?:were|was) (?:included|enrolled|recruited|studied|interviewed|examined)`, 'gi'),
    new RegExp(`\\b(?:studied|included|enrolled|recruited) (\\d{2,5}) ${PEOPLE}`, 'gi'),
  ];
  for (const re of res) for (const m of t.matchAll(re)) out.push({ n: Number(m[1]), text: m[0], at: m.index });
  return out.sort((x, y) => x.at - y.at);
}

const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
const DAYS = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
const monthOf = (w) => MONTHS.findIndex((m) => m.startsWith(String(w).toLowerCase().slice(0, 3)));

/** Dates that cannot exist, and study periods that end before they start. */
export function dateProblems(text) {
  const t = String(text || '');
  const out = [];
  for (const m of t.matchAll(/\b(\d{1,2})[/.-](\d{1,2})[/.-]((?:19|20)\d{2})\b/g)) {
    const d = Number(m[1]); const mo = Number(m[2]);
    if (mo > 12 && d <= 12) continue; // month/day order; can't tell
    if (mo < 1 || mo > 12 || d < 1 || d > DAYS[mo - 1] || (mo === 2 && d === 29 && Number(m[3]) % 4)) out.push({ text: m[0], why: 'impossible' });
  }
  for (const m of t.matchAll(/\b(\d{1,2})(?:st|nd|rd|th)?\s+(January|February|March|April|May|June|July|August|September|October|November|December)\b/gi)) {
    const mo = monthOf(m[2]);
    if (Number(m[1]) < 1 || Number(m[1]) > DAYS[mo]) out.push({ text: m[0], why: 'impossible' });
  }
  const ranges = studyPeriods(t);
  for (const r of ranges) if (r.end < r.start) out.push({ text: r.text, why: 'backwards' });
  const distinct = [...new Set(ranges.filter((r) => r.end >= r.start).map((r) => r.key))];
  if (distinct.length > 1) out.push({ text: [...new Set(ranges.map((r) => r.text))].join('; '), why: 'differ' });
  // A dated record far outside every stated study period (more than two months).
  const good = ranges.filter((r) => r.end >= r.start);
  if (good.length) {
    const lo = Math.min(...good.map((r) => r.start)); const hi = Math.max(...good.map((r) => r.end));
    for (const m of t.matchAll(/\b(\d{1,2})(?:st|nd|rd|th)?\s+(January|February|March|April|May|June|July|August|September|October|November|December)\s+((?:19|20)\d{2})\b/gi)) {
      const at = Number(m[3]) * 12 + monthOf(m[2]);
      if (at > hi + 2 || at < lo - 2) { if (!/cited|accessed|available|retrieved|\[internet\]/i.test(near(t, m.index, 80))) out.push({ text: m[0], why: 'outside' }); }
    }
  }
  return out;
}

const M = '(January|February|March|April|May|June|July|August|September|October|November|December)';
/** Study periods stated in the text, as month counts (year * 12 + month). */
export function studyPeriods(text) {
  const t = String(text || '');
  const out = [];
  const push = (m1, y1, m2, y2, text) => { const start = Number(y1) * 12 + monthOf(m1); const end = Number(y2) * 12 + monthOf(m2); out.push({ start, end, text: text.trim(), key: `${start}-${end}` }); };
  const cue = '(?:conducted|carried out|collected|study (?:period|was)|period|ran|done|performed|enrolled|recruited)[^.]{0,40}?';
  for (const m of t.matchAll(new RegExp(`${cue}\\b(?:from|between)\\s+(?:\\d{1,2}(?:st|nd|rd|th)?\\s+)?${M}\\s*((?:19|20)\\d{2})?\\s+(?:to|until|till|through|and)\\s+(?:\\d{1,2}(?:st|nd|rd|th)?\\s+)?${M}\\s+((?:19|20)\\d{2})`, 'gi'))) push(m[1], m[2] || m[4], m[3], m[4], m[0].replace(/^[\s\S]*?\b(from|between)\b/i, '$1'));
  for (const m of t.matchAll(new RegExp(`${cue}\\b(?:in|during)\\s+${M}\\s+(?:and|to|-|–)\\s+${M}\\s+((?:19|20)\\d{2})`, 'gi'))) push(m[1], m[3], m[2], m[3], m[0].replace(/^[\s\S]*?\b(in|during)\b/i, '$1'));
  for (const m of t.matchAll(new RegExp(`${cue}\\b(?:in|during)\\s+${M}\\s+((?:19|20)\\d{2})\\b(?!\\s*(?:and|to|-|–))`, 'gi'))) push(m[1], m[2], m[1], m[2], m[0].replace(/^[\s\S]*?\b(in|during)\b/i, '$1'));
  return out;
}

/** Prevalence figures reported without a confidence interval nearby. */
export function prevalenceWithoutCi(text) {
  const t = String(text || '');
  const out = [];
  const re = /prevalence[^.]{0,80}?\b(\d{1,5})\s*(?:\/|out of|of)\s*(\d{1,5})\b|prevalence[^.]{0,80}?\(\s*(\d{1,5})\s*\/\s*(\d{1,5})\s*\)/gi;
  for (const m of t.matchAll(re)) {
    const a = Number(m[1] ?? m[3]); const n = Number(m[2] ?? m[4]);
    if (!(n >= 10) || a > n) continue;
    if (/95\s*%|confidence interval|\bci\b/i.test(near(t, m.index, 160))) continue;
    const ci = wilson(a, n);
    out.push({ a, n, ...ci });
  }
  // "we found that 45 (64.3%) had …" near a prevalence, with the study's own number.
  const ns = sampleStatements(t).map((x) => x.n);
  const n = ns.sort((x, y) => ns.filter((v) => v === y).length - ns.filter((v) => v === x).length)[0];
  if (n >= 10) {
    for (const m of t.matchAll(/prevalence/gi)) {
      const win = t.slice(m.index, m.index + 400);
      const hit = win.match(/\b(\d{1,5})\s*\(\s*(\d{1,3}(?:\.\d+)?)\s*%\s*\)/);
      if (!hit) continue;
      const a = Number(hit[1]);
      if (a > n || Math.abs((a / n) * 100 - Number(hit[2])) > 0.6) continue;
      if (/95\s*%|confidence interval|\bci\b/i.test(win)) continue;
      out.push({ a, n, ...wilson(a, n) });
    }
  }
  const seen = new Set();
  return out.filter((x) => (seen.has(`${x.a}/${x.n}`) ? false : seen.add(`${x.a}/${x.n}`)));
}

const CAUSAL = /\b(caused|leads? to|led to|resulted in|results in|the effect of|effects? of [a-z ]{2,30} on|increases the risk|protects? against|prevents?)\b/i;

/**
 * The checks, as gaps. `design` is the id from detectDesign, `kind` is
 * 'draft' or 'proposal', `sections` comes from splitSections.
 */
export function methodChecks(text, { sections = {}, design = null, kind = 'draft' } = {}) {
  const clean = String(text || '');
  const methods = sections.methods || '';
  const results = sections.results || '';
  const tail = [sections.discussion, sections.conclusion, sections.conclusions, sections.abstract].filter(Boolean).join('\n');
  const found = [];
  const add = (id, severity, en, ar, to) => found.push({ id, severity, en, ar, to });

  // 6. Operational definitions.
  const outcomes = (clean.match(/\b(malnutrition|undernutrition|stunting|wasting|underweight|anaemia|anemia|obesity|overweight|knowledge|practice|adherence|compliance|satisfaction|good practice|poor knowledge|delay)\b/gi) || []).map((w) => w.toLowerCase());
  const defined = /defined as|definition|was considered|were considered|classified as|cut-?off|z-?score|according to (the )?(who|world health)/i.test(methods || clean);
  if (outcomes.length >= 3 && !defined) {
    const top = [...new Set(outcomes)].slice(0, 3).join(', ');
    add('method-definitions', 'medium', `The methods do not define the main outcomes (${top}). Say how each was measured and the cut-off used.`, `المنهجية لا تعرّف النتائج الرئيسية (${top}). اذكر كيف قيس كل منها والحد الفاصل المستخدم.`, 'appraise');
  }

  // 7. Direction of association in a cross-sectional design.
  if (design === 'cross-sectional' && tail) {
    const s = sentences(tail).find((x) => CAUSAL.test(x) && /associat|factor|related|significant/i.test(x));
    const assoc = sentences(tail).find((x) => /significant(ly)? associat|associated with|association between/i.test(x));
    // Quote the paper's own sentence, and stay quiet when the paper already says the direction is unknown
    // (review 1.0.55: the same fixed sentence came up for every cross-sectional paper).
    const said = /\b(direction|temporal(ity)?|reverse causation|causal (relationship|inference|association)s? cannot|cannot (establish|determine|infer|show) (a )?(caus|the direction|temporal)|cross-sectional (nature|design) (of|does|cannot|limits|precludes))/i.test(clean);
    if (!s && assoc && !said) {
      const q = assoc.length > 160 ? `${assoc.slice(0, 157)}…` : assoc;
      add('method-direction', 'low', `This is a cross-sectional study, so it cannot tell which came first. This sentence reports an association: "${q}". Say that the direction is unknown, and whether one may have caused the other the other way round.`, `هذه دراسة مقطعية، فلا يمكنها تحديد أيهما سبق الآخر. هذه الجملة تذكر ارتباطًا: "${q}". وضّح أن الاتجاه غير معروف، وهل يمكن أن يكون السبب في الاتجاه المعاكس.`, 'appraise');
    }
    if (s) { const i = s.search(CAUSAL); const q = (i > 80 ? '…' : '') + s.slice(Math.max(0, i - 80), i + 80).trim() + (i + 80 < s.length ? '…' : ''); add('method-causal', 'medium', `A cross-sectional study cannot show cause or direction, but this sentence reads as cause: "${q}". Write "was associated with" instead.`, `الدراسة المقطعية لا تثبت السبب ولا الاتجاه، وهذه الجملة تقرأ كأنها سبب: "${q}". اكتب "ارتبط بـ" بدلًا من ذلك.`, 'appraise'); }
  }

  // 8a. The results text against the paper's own tables (review 1.0.55).
  if (kind === 'draft' && results) {
    const tabs = paperTables(clean);
    const cmp = resultsAgainstTables(results, tabs);
    if (cmp.differ.length) {
      const d = cmp.differ[0];
      const where = d.table || 'the table';
      const whereAr = d.table ? d.table.replace(/Table/i, 'الجدول') : 'الجدول';
      const quote = d.sentence.length > 160 ? `${d.sentence.slice(0, 157)}…` : d.sentence;
      add('results-table', 'high', `${cmp.differ.length === 1 ? 'A figure in the results text does' : `${cmp.differ.length} figures in the results text do`} not match the table row ${cmp.differ.length === 1 ? 'it describes' : 'they describe'}. For example, "${quote}" gives ${d.stated}%, but ${where}, row "${d.row}", gives ${d.values.join(', ')}. Check which is right.`,
        `${cmp.differ.length === 1 ? 'رقم في نص النتائج لا يطابق' : `${cmp.differ.length} أرقام في نص النتائج لا تطابق`} صف الجدول الذي ${cmp.differ.length === 1 ? 'يصفه' : 'تصفه'}. مثلًا: "${quote}" يذكر ${d.stated}٪، لكن ${whereAr}، صف "${d.row}"، يذكر ${d.values.join('، ')}. تحقق أيهما الصحيح.`, 'analysis');
    }
  }

  // 8b. The direction of each comparison in the results against the tables (Dr Qusay, 16 Dec 2026).
  if (kind === 'draft' && results) {
    const dir = directionAgainstTables(results, clean);
    if (dir.differ.length) {
      const d = dir.differ[0];
      const quote = d.sentence.length > 160 ? `${d.sentence.slice(0, 157)}…` : d.sentence;
      const word = d.up ? 'higher' : 'lower';
      const wordAr = d.up ? 'أعلى' : 'أقل';
      const many = dir.differ.length > 1;
      const en = d.from === 'sentence'
        ? `${many ? `${dir.differ.length} sentences in the results say` : 'A sentence in the results says'} the opposite of ${many ? 'their' : 'its'} own figures. For example, "${quote}" puts "${d.a}" ${word} than "${d.b}", but gives ${d.aValue}% and ${d.bValue}%. Check which is right.`
        : `${many ? `${dir.differ.length} sentences in the results give` : 'A sentence in the results gives'} the opposite direction to the table. For example, "${quote}" puts "${d.a}" ${word} than "${d.b}", but ${d.table || 'the table'}, ${d.whereKind} "${d.where}", gives ${d.aLabel} ${d.aValue} and ${d.bLabel} ${d.bValue}. Check which is right.`;
      const ar = d.from === 'sentence'
        ? `${many ? `${dir.differ.length} جمل في النتائج تقول` : 'جملة في النتائج تقول'} عكس أرقامها. مثلًا: "${quote}" تضع "${d.a}" ${wordAr} من "${d.b}"، لكنها تذكر ${d.aValue}٪ و${d.bValue}٪. تحقق أيهما الصحيح.`
        : `${many ? `${dir.differ.length} جمل في النتائج تعطي` : 'جملة في النتائج تعطي'} اتجاهًا عكس الجدول. مثلًا: "${quote}" تضع "${d.a}" ${wordAr} من "${d.b}"، لكن ${d.table ? d.table.replace(/Table/i, 'الجدول') : 'الجدول'}، ${d.whereKind === 'row' ? 'الصف' : 'العمود'} "${d.where}"، يعطي ${d.aLabel} ${d.aValue} و${d.bLabel} ${d.bValue}. تحقق أيهما الصحيح.`;
      add('results-direction', 'high', en, ar, 'analysis');
    }
  }

  // 8. Contradictions inside the text.
  const pm = percentMismatches(clean);
  if (pm.length) add('method-percent', 'high', `${pm.length === 1 ? 'A percentage does' : `${pm.length} percentages do`} not match its numbers, for example ${pm[0].text}, where the numbers give ${pm[0].real}%.`, `${pm.length === 1 ? 'نسبة لا تطابق أرقامها' : `${pm.length} نسب لا تطابق أرقامها`}، مثل ${pm[0].text} حيث تعطي الأرقام ${pm[0].real}٪.`, 'analysis');
  const sizes = [...new Set(sampleStatements(clean).map((s) => s.n))];
  if (sizes.length > 1) add('method-sample-differs', 'high', `The text gives different numbers of participants: ${sizes.join(', ')}. Make them agree, or say where the difference went.`, `النص يذكر أعدادًا مختلفة للمشاركين: ${sizes.join('، ')}. وحّدها، أو وضّح أين ذهب الفرق.`, 'analysis');
  if (/\b(census|total coverage|all (?:the )?(?:eligible )?\w+ (?:were|was) included|comprehensive sampling)\b/i.test(clean) && /sample size (?:was )?(?:calculated|determined)|power calculation/i.test(clean)) add('method-census', 'medium', 'The methods say both that everyone was included and that a sample size was calculated. Keep the one that is true.', 'المنهجية تقول إن الجميع شُمل وإن حجم العينة حُسب في آن واحد. أبقِ الصحيح منهما.', 'appraise');
  const dates = dateProblems(clean);
  const bad = dates.filter((d) => d.why === 'impossible' || d.why === 'backwards');
  const outside = dates.filter((d) => d.why === 'outside');
  if (bad.length) add('method-dates', 'high', `${bad.length === 1 ? 'A date' : `${bad.length} dates`} cannot be right, for example "${bad[0].text}"${bad[0].why === 'backwards' ? ', which ends before it starts' : ''}.`, `${bad.length === 1 ? 'تاريخ لا يمكن أن يكون صحيحًا' : `${bad.length} تواريخ لا يمكن أن تكون صحيحة`}، مثل "${bad[0].text}"${bad[0].why === 'backwards' ? '، وهي تنتهي قبل أن تبدأ' : ''}.`, 'appraise');
  if (outside.length) add('method-date-outside', 'medium', `${outside.length === 1 ? 'A date falls' : `${outside.length} dates fall`} well outside the study period, for example "${outside[0].text}". Check whether the year is right.`, `${outside.length === 1 ? 'تاريخ يقع' : `${outside.length} تواريخ تقع`} بعيدًا خارج فترة الدراسة، مثل "${outside[0].text}". تحقق من صحة السنة.`, 'appraise');
  const differ = dates.find((d) => d.why === 'differ');
  if (differ) add('method-period-differs', 'medium', `The study period is given in different ways: ${differ.text}. Use one period everywhere.`, `فترة الدراسة مذكورة بطرق مختلفة: ${differ.text}. استخدم فترة واحدة في كل مكان.`, 'appraise');

  if (kind !== 'draft') return found;

  // 9. Statistics.
  if (/chi-?square|χ2|χ²/i.test(clean) && !/fisher/i.test(clean)) {
    const small = [...(results || clean).matchAll(/\(\s*n\s*=\s*(\d)\s*\)|\b(\d)\s*\(\s*\d{1,2}(?:\.\d)?\s*%\s*\)/gi)].length;
    if (small >= 2) add('method-fisher', 'medium', `Chi-square is used and ${small} groups have fewer than 5. Where an expected count is under 5, use Fisher's exact test.`, `استُخدم مربع كاي وفيه ${small} مجموعات أقل من 5. حيث يقل العدد المتوقع عن 5 استخدم اختبار فيشر الدقيق.`, 'analysis');
  }
  if (/p[- ]?values?\s*\(?[^.)]{0,20}(probability|chance|likelihood) (that|of) (the )?(result|finding|hypothesis|null hypothesis|association|difference)s? (is|are|being) (true|correct|real|right)/i.test(clean)) add('method-p-meaning', 'medium', 'The p value is defined as the chance that the result is true. It is the chance of seeing data at least this extreme if there were no real difference. Reword the definition.', 'عُرّفت قيمة p بأنها احتمال أن تكون النتيجة صحيحة. هي احتمال ظهور بيانات بهذا التطرف أو أكثر لو لم يكن هناك فرق حقيقي. أعد صياغة التعريف.', 'analysis');
  if (/\bp\s*[<=>≤]\s*0?\.\d/i.test(clean) && !/(<|less than|≤|below|under)\s*0?\.05[^.]{0,60}(considered|taken|regarded|significan)|significan[^.]{0,60}(<|less than|≤|below|under)\s*0?\.05/i.test(clean)) add('method-p', 'low', 'P values are reported, but the methods do not say what counts as significant. Add, for example, "a p value under 0.05 was considered significant".', 'قيم p مذكورة، لكن المنهجية لا تحدد ما يُعد دالًا. أضف مثلًا: "اعتُبرت قيمة p أقل من 0.05 دالة".', 'analysis');
  const prev = prevalenceWithoutCi(clean);
  if (prev.length) { const x = prev[0]; add('method-prevalence-ci', 'medium', `A prevalence of ${x.a}/${x.n} is given without a confidence interval. It would read ${x.a}/${x.n} = ${fmt(x.p)}%, 95% CI ${fmt(x.low)} to ${fmt(x.high)}% (Wilson).`, `ذُكر انتشار ${x.a}/${x.n} بلا فترة ثقة. يصبح ${x.a}/${x.n} = ${fmt(x.p)}٪، فترة ثقة 95٪ من ${fmt(x.low)} إلى ${fmt(x.high)}٪ (ويلسون).`, 'analysis'); }
  if (/\b(single|one) (centre|center|hospital|site|facility|orphanage|institution)\b|\bwas conducted (in|at) (the )?[A-Z][\w' ]{2,40}(hospital|orphanage|centre|center)\b/.test(clean) && !/generali[sz]/i.test(clean)) add('method-single-site', 'low', 'The study comes from one site. Say in the limitations how far the results apply beyond it.', 'الدراسة من موقع واحد. اذكر في القيود إلى أي حد تنطبق النتائج خارجه.', 'appraise');

  // 10. Reporting completeness.
  if (sections.results && !/\b(were excluded|was excluded|non-?response|response rate|refused (to take part|to participate|consent)|declined (to take part|to participate|participation)|were approached|were screened|lost to follow|missing (data|values|records)|(were|was) missing|died|deaths?|discharged|were adopted|transferred)\b/i.test(clean)) add('method-flow', 'low', 'The text does not say how many were approached, excluded, left, died or had missing data. Add the participant flow, even in one sentence.', 'النص لا يذكر كم شخصًا دُعي أو استُبعد أو غادر أو توفي أو فُقدت بياناته. أضف مسار المشاركين ولو في جملة.', 'checklists');
  const words = stigmaWords(clean);
  if (words.length) add('method-language', 'low', `Some wording can stigmatise the people studied: ${words.map((w) => `"${w.found}" (try "${w.en}")`).join(', ')}.`, `بعض الألفاظ قد تَصِم المشاركين: ${words.map((w) => `"${w.found}" (جرّب "${w.ar}")`).join('، ')}.`, 'voice');
  return found;
}

const STIGMA = [
  [/\billegitimate (pregnanc(?:y|ies)|births?|child(?:ren)?|infants?)/i, 'births outside marriage', 'ولادات خارج إطار الزواج'],
  [/\b(mentally )?retarded\b/i, 'with intellectual disability', 'ذوو الإعاقة الذهنية'],
  [/\bhandicapped\b/i, 'with a disability', 'ذوو الإعاقة'],
  [/\bbastards?\b/i, 'children born outside marriage', 'أطفال مولودون خارج إطار الزواج'],
  [/\bunwanted (child(?:ren)?|infants?|babies)\b/i, 'children placed in care', 'أطفال في الرعاية المؤسسية'],
  [/\bdefective (child(?:ren)?|infants?)\b/i, 'children with a condition', 'أطفال لديهم حالة صحية'],
];

/** Stigmatising terms in the author's own text (the reference list left out). */
export function stigmaWords(text) {
  const own = String(text || '').split(/\n\s*(references?|bibliography)\s*\n/i)[0];
  const out = [];
  for (const [re, en, ar] of STIGMA) { const m = own.match(re); if (m) out.push({ found: m[0], en, ar }); }
  return out;
}
