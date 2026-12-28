// The paper health report: one page a student can show a supervisor, built
// from the checks the app has already run on the paper. Four parts:
// references, originality, methods and writing. A part that has not been
// checked says so and is left out of the overall score; it never counts as
// a pass. Pure: the page is drawn by paperHealthPdf.js.
import { analyseManuscript } from './manuscript.js';
import { abstractLimit } from './abstractLimit.js';
import { chapterChecks } from './chapters.js';
import { writingQuality } from './writingQuality.js';
import { BRAND } from './brand.js';

export const APP_NAME = { en: 'Easy Medical Research', ar: BRAND.arabicName };
export const APP_URL = 'https://easy-medical-research.web.app';

/** A short fingerprint of a text, so a saved check can tell whether the paper changed since. */
export function textFingerprint(text) {
  const t = String(text || '').replace(/\s+/g, ' ').trim();
  let h = 2166136261;
  for (let i = 0; i < t.length; i += 1) { h ^= t.charCodeAt(i); h = Math.imul(h, 16777619); }
  return `${t.length}:${(h >>> 0).toString(36)}`;
}

const pct = (part, whole) => (whole ? Math.round((part / whole) * 100) : 0);
const clamp = (x) => Math.max(0, Math.min(1, x));

/** good / warn / bad / unchecked, from a 0 to 1 score. */
export function stateOf(score) {
  if (score == null) return 'unchecked';
  if (score >= 0.8) return 'good';
  if (score >= 0.55) return 'warn';
  return 'bad';
}

export const STATE_LABEL = {
  good: { en: 'Good', ar: 'جيد' },
  warn: { en: 'Needs some work', ar: 'يحتاج بعض العمل' },
  bad: { en: 'Needs attention', ar: 'يحتاج اهتمامًا' },
  unchecked: { en: 'Not checked yet', ar: 'لم يُفحص بعد' },
};

const line = (en, ar, tone = '') => ({ en, ar, tone });

function referencesPart(analysis, checks, now) {
  const refs = analysis.references || [];
  const stats = analysis.referenceStats || {};
  const lines = [];
  const part = { id: 'references', en: 'References', ar: 'المراجع', lines, score: null };
  if (!refs.length) {
    part.score = 0;
    lines.push(line('No reference list was found at the end of the paper.', 'لم يُعثر على قائمة مراجع في نهاية الورقة.', 'bad'));
    return part;
  }
  const states = refs.map((_, i) => checks?.[i]?.state).filter((s) => s && s !== 'could-not-check');
  const count = (s) => states.filter((x) => x === s).length;
  const verified = count('verified');
  const partial = count('partially-verified');
  const mismatch = count('mismatch');
  const missing = count('no-index-record');
  const audit = (analysis.auditFindings || []).length;
  const oldList = stats.dated >= 3 && stats.recent / stats.dated < 0.3;
  if (states.length) {
    // Matching the indexes carries the score; an old list and citations that
    // do not match the list take some off.
    part.score = clamp(((verified + 0.5 * partial) / refs.length) * (oldList ? 0.85 : 1) * (audit ? Math.max(0.7, 1 - 0.03 * audit) : 1));
    lines.push(line(`${verified + partial} of ${refs.length} matched to an index record`, `${verified + partial} من ${refs.length} مطابقة لسجل في قواعد البيانات`, part.score >= 0.8 ? 'good' : 'warn'));
    if (mismatch) lines.push(line(`${mismatch} with details that differ from the record`, `${mismatch} تختلف بياناتها عن السجل`, 'warn'));
    if (missing) lines.push(line(`${missing} not found in any index searched`, `${missing} لم يُعثر عليها في أي فهرس`, 'bad'));
    if (states.length < refs.length) {
      lines.push(line(`${refs.length - states.length} still to check; this part has no score until index checks are complete`, `${refs.length - states.length} لم تُفحص بعد`, 'warn'));
      part.score = null;
    }
  } else {
    lines.push(line(`${refs.length} references, not checked against the indexes yet`, `${refs.length} مرجعًا، لم تُطابق مع قواعد البيانات بعد`));
  }
  if (stats.dated) lines.push(line(`${pct(stats.recent, stats.dated)}% from the last five years (since ${now.getFullYear() - 5})`, `${pct(stats.recent, stats.dated)}% من آخر خمس سنوات (منذ ${now.getFullYear() - 5})`, oldList ? 'warn' : ''));
  if (audit) lines.push(line(`${audit} mismatches between in-text citations and the list`, `${audit} عدم تطابق بين الاستشهادات في النص والقائمة`, 'warn'));
  return part;
}

/** Overlap index to a score: under 15% is the usual comfort zone. */
export function originalityScore(index) {
  if (index == null) return null;
  if (index <= 15) return 1;
  if (index <= 25) return 0.7;
  if (index <= 40) return 0.4;
  return 0.1;
}

function originalityPart(result, manuscriptAt, text) {
  const lines = [];
  const part = { id: 'originality', en: 'Originality', ar: 'الأصالة', lines, score: null };
  // A result from an earlier upload of the paper does not describe this one.
  if (!result || (manuscriptAt && result.at && result.at !== manuscriptAt)) {
    lines.push(line('Run the originality check on the paper to add it here.', 'شغّل فحص الأصالة على الورقة لإضافته هنا.'));
    return part;
  }
  // Nor does one run before the text was edited.
  if (text && !result.textKey) {
    lines.push(line('Previous similarity check has no manuscript fingerprint; rerun it to establish coverage of the current text.', 'أعد الفحص للنص الحالي.', 'warn'));
    return part;
  }
  if (text && result.textKey !== textFingerprint(text)) {
    lines.push(line(`The paper changed after the last check (${result.index}% then). Run it again to add it here.`, `تغيّرت الورقة بعد آخر فحص (${result.index}% حينها). أعد الفحص لإضافته هنا.`, 'warn'));
    return part;
  }
  const c = result.coverage || {};
  const read = (c.full || 0) + (c.abstracts || 0);
  // The figure is only as good as what was read: under half the references read,
  // it gets no score, so a low figure cannot pass as "original" (owner's test, 2026-12-16).
  const thin = c.refs > 0 && read < c.refs / 2;
  part.score = thin ? null : originalityScore(result.index);
  lines.push(line(`Similarity ${result.index}% in checked sources${c.refs != null ? ` (${read} of ${c.refs} references)` : ''}`, `التشابه ${result.index}% في المصادر المفحوصة${c.refs != null ? ` (${read} من ${c.refs} مرجعًا)` : ''}`, thin ? 'warn' : stateOf(part.score)));
  if (thin) lines.push(line('Most references could not be read, so this figure says little. A low figure does not show that the paper is original.', 'تعذّرت قراءة أغلب المراجع، فهذا الرقم لا يقول الكثير. الرقم المنخفض لا يثبت أصالة الورقة.', 'warn'));
  if (c.refs != null) lines.push(line(`Also compared with ${c.similar || 0} similar papers on the topic`, `وقورن أيضًا مع ${c.similar || 0} أوراق مشابهة في الموضوع`));
  const top = (result.matches || [])[0];
  if (top?.percent) lines.push(line(`Largest single source: ${top.percent}%`, `أكبر مصدر منفرد: ${top.percent}%`, top.percent > 5 ? 'warn' : ''));
  lines.push(line('A similarity screen against open sources, not a plagiarism verdict.', 'فحص تشابه مقابل مصادر مفتوحة، وليس حكمًا بالسرقة العلمية.'));
  return part;
}

function methodsPart(analysis, text) {
  const lines = [];
  const part = { id: 'methods', en: 'Methods', ar: 'المنهجية', lines, score: null };
  const d = analysis.design;
  lines.push(d ? line(`Design: ${d.en}`, `التصميم: ${d.ar}`) : line('The study design is not named clearly', 'نوع الدراسة غير مذكور بوضوح', 'warn'));
  if (!text) return part;
  const ch = chapterChecks('methods', text, analysis);
  const items = ch.items || [];
  const list = ch.checklist || [];
  if (!ch.present && !list.length) {
    part.score = 0;
    lines.push(line('No methods section was found.', 'لم يُعثر على قسم للمنهجية.', 'bad'));
    return part;
  }
  // A keyword match counts only as a screen, never a confirmed item.
  // Do not blend overlapping official reporting cues and core-part checks
  // into an apparent quality percentage.
  part.score = items.length ? (items.filter(i => i.ok).length / items.length) * (d ? 1 : 0.85) : null;
  if (list.length) {
    const found = list.filter((i) => i.found).length;
    lines.push(line(`${ch.guideline}: ${found} of ${list.length} method reporting cues have possible matches (not compliance)`, `${ch.guideline}: ${found} من ${list.length} بنود إبلاغ موجودة`, found / list.length >= 0.8 ? 'good' : 'warn'));
  }
  const missing = items.filter((i) => !i.ok);
  if (items.length) lines.push(line(`${items.length - missing.length} of ${items.length} core parts in place`, `${items.length - missing.length} من ${items.length} عناصر أساسية موجودة`, missing.length ? 'warn' : 'good'));
  for (const m of missing.slice(0, 2)) lines.push(line(`Missing: ${m.en}`, `ناقص: ${m.ar}`, 'warn'));
  return part;
}

function writingPart(analysis, text, checks, review) {
  const lines = [];
  const part = { id: 'writing', en: 'Writing', ar: 'الكتابة', lines, score: null };
  const r = analysis.readiness;
  if (r?.total) lines.push(line(`${r.passed} of ${r.total} expected parts present (ethics, funding, limitations...)`, `${r.passed} من ${r.total} أجزاء متوقعة موجودة (الأخلاقيات، التمويل، الحدود...)`, r.passed / r.total >= 0.8 ? 'good' : 'warn'));
  if (!text) { part.score = r?.total ? r.passed / r.total : null; return part; }
  const q = writingQuality({ text, references: analysis.references || [], checks: checks || [] });
  const c = q.counts || {};
  const leftover = c.leftover || 0;
  const loose = (c.empty || 0) + (c.style || 0);
  const per1000 = q.words ? (loose / q.words) * 1000 : 0;
  const base = r?.total ? r.passed / r.total : 1;
  part.score = clamp(base - 0.12 * leftover - Math.min(0.3, per1000 * 0.05));
  lines.push(leftover
    ? line(`${leftover} pieces of text left over from a chat tool`, `${leftover} مقاطع متبقية من أداة محادثة`, 'bad')
    : line('No text left over from chat tools', 'لا نصوص متبقية من أدوات المحادثة', 'good'));
  lines.push(loose
    ? line(`${loose} phrases that say little or read as formula`, `${loose} عبارات قليلة المعنى أو قالبية`, per1000 > 3 ? 'warn' : '')
    : line('No empty or formula wording found', 'لا صياغات فارغة أو قالبية', 'good'));
  // Cited sentences worded more strongly than a study can carry: shown, not scored.
  if (c.claims) lines.push(line(`${c.claims} cited ${c.claims === 1 ? 'sentence' : 'sentences'} worded more strongly than a study can carry ("proves", "causes")`, `${c.claims} جمل مستشهد بها بصياغة أقوى مما تحتمله الدراسة ("يثبت"، "يسبب")`, 'warn'));
  const units = (review?.units || []).filter((u) => u.state !== 'skipped');
  if (units.length) {
    const read = units.filter((u) => u.state === 'done').length;
    lines.push(line(`Language review: ${read} of ${units.length} parts read`, `مراجعة اللغة: قُرئ ${read} من ${units.length} أجزاء`));
  }
  return part;
}

/**
 * The report. analysis and checks come from project.manuscript; text is the
 * paper's current text (with the student's edits); originality is the saved
 * originality result; review is the full review entry, if one was run.
 */
export function paperHealth({ project, text = '', originality = null, review = null, now = new Date() }) {
  const ms = project?.manuscript || {};
  if (!ms.analysis) return null;
  const saved = ms.analysis;
  const limit = abstractLimit(project?.id);
  const a = text.trim() ? analyseManuscript(text, { now, name: ms.name || '', abstractMax: limit.limit, journal: limit.journal }) : saved;
  // Match only unique unchanged reference text to its previous verification.
  // A fresh list in a different order must not inherit another record's result.
  const previous = saved.references || [];
  const current = a.references || [];
  const checks = current.map(r => {
    const matches = previous.map((p, index) => p.raw === r.raw && p.doi === r.doi ? index : -1).filter(i => i >= 0);
    return matches.length === 1 && current.filter(p => p.raw === r.raw && p.doi === r.doi).length === 1 ? ms.checks?.[matches[0]] : null;
  });
  const parts = [
    referencesPart(a, checks, now),
    originalityPart(originality, ms.at, text),
    methodsPart(a, text),
    writingPart(a, text, checks, review),
  ];
  for (const p of parts) { if (p.score != null) p.percent = Math.round(p.score * 100); p.state = stateOf(p.percent == null ? null : p.percent / 100); }
  const scored = parts.filter((p) => p.score != null);
  const overall = scored.length ? Math.round((scored.reduce((s, p) => s + p.score, 0) / scored.length) * 100) : null;
  const ranOriginality = parts[1].score != null;
  const next = (a.gaps || [])
    .filter((g) => g.severity !== 'low' && !(ranOriginality && g.id === 'originality'))
    .slice(0, 3)
    .map((g) => ({ en: g.en, ar: g.ar, severity: g.severity }));
  return {
    title: a.facts?.title || ms.name || project.name || '',
    kind: a.kind === 'proposal' ? { en: 'Research proposal', ar: 'مقترح بحثي' } : { en: 'Manuscript or thesis', ar: 'مخطوطة أو رسالة' },
    design: a.design ? { en: a.design.en, ar: a.design.ar } : null,
    words: a.words || 0,
    date: now.toISOString().slice(0, 10),
    parts,
    overall,
    overallState: stateOf(overall == null ? null : overall / 100),
    checked: scored.length, total: parts.length,
    next,
  };
}

/** Plain text of the report, for copying into a message. */
export function paperHealthText(report, lang = 'en') {
  const t = (o) => (lang === 'ar' ? o.ar : o.en);
  const mark = { good: '✓', warn: '!', bad: '✗', unchecked: '–' };
  const out = [
    lang === 'ar' ? `تقرير صحة الورقة: ${report.title}` : `Paper health report: ${report.title}`,
    lang === 'ar' ? `${report.overall == null ? 'لم تُفحص بعد' : `${report.overall}/100`} · ${report.checked} من ${report.total || report.parts.length} فحوص أُجريت` : `${report.overall == null ? 'Not checked yet' : `${report.overall}/100`} · ${report.checked} of ${report.total || report.parts.length} scored screening parts`,
    'Screening indicator only, not peer review, publication readiness, or proof of scientific validity.',
    '',
  ];
  for (const p of report.parts) {
    out.push(`${mark[p.state]} ${t(p)}: ${p.percent != null ? `${p.percent}/100` : t(STATE_LABEL.unchecked)}`);
    for (const l of p.lines) out.push(`   ${t(l)}`);
  }
  if (report.next.length) {
    out.push('', lang === 'ar' ? 'الخطوات التالية:' : 'Next steps:');
    report.next.forEach((n, i) => out.push(`${i + 1}. ${t(n)}`));
  }
  out.push('', lang === 'ar' ? `فُحص بـ${APP_NAME.ar} · ${APP_URL}` : `Checked with ${APP_NAME.en} · ${APP_URL}`);
  return out.join('\n');
}
