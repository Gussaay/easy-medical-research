// Two writing plans (waiting list, 17 Dec). A six-day plan for a proposal's
// first draft, and a one-day research sprint. Both are honest about what
// they give: a first draft, not a finished or submittable document. The
// sprint's checks are gates: they read whether the check was actually run
// in the app, and cannot be ticked by hand.

export const SIX_DAY = [
  { day: 1, en: 'Question and gap', ar: 'السؤال والفجوة', to: '/literature', tasks: [
    ['Write the research question in one sentence (PICO where it fits).', 'اكتب سؤال البحث في جملة واحدة (PICO حيث يناسب).'],
    ['Search and save the 10 to 20 closest papers to your library.', 'ابحث واحفظ أقرب 10 إلى 20 ورقة في مكتبتك.'],
    ['Find the gap in your library and write it in one sentence.', 'استخرج الفجوة من مكتبتك واكتبها في جملة واحدة.'],
  ] },
  { day: 2, en: 'Literature review', ar: 'مراجعة الأدبيات', to: '/library', tasks: [
    ['Build the synthesis matrix of the papers.', 'ابنِ مصفوفة التجميع للأوراق.'],
    ['Draft the review section by section from your papers, and approve each section.', 'اكتب المراجعة قسمًا قسمًا من أوراقك، واعتمد كل قسم.'],
  ] },
  { day: 3, en: 'Framework and objectives', ar: 'الإطار والأهداف', to: '/proposal', tasks: [
    ['Compare the theories or models your papers use and pick one.', 'قارن النظريات أو النماذج في أوراقك واختر واحدًا.'],
    ['Write the general and specific objectives so each follows from the gap.', 'اكتب الهدف العام والأهداف المحددة بحيث يتبع كل منها الفجوة.'],
  ] },
  { day: 4, en: 'Methodology', ar: 'المنهجية', to: '/proposal', tasks: [
    ['Choose the design, setting, population and sampling.', 'اختر التصميم والمكان والفئة وطريقة اختيار العينة.'],
    ['Calculate the sample size and record every input.', 'احسب حجم العينة وسجّل كل المدخلات.'],
    ['Write the variables, data collection and analysis plan.', 'اكتب المتغيرات وجمع البيانات وخطة التحليل.'],
  ] },
  { day: 5, en: 'Ethics, timeline and budget', ar: 'الأخلاقيات والجدول والميزانية', to: '/proposal', tasks: [
    ['Write the ethics and consent section.', 'اكتب قسم الأخلاقيات والموافقة.'],
    ['Fill in the timeline and the budget.', 'املأ الجدول الزمني والميزانية.'],
  ] },
  { day: 6, en: 'Check and send to your supervisor', ar: 'الفحص والإرسال للمشرف', to: '/check', tasks: [
    ['Check every reference against the index.', 'افحص كل مرجع مقابل الفهرس.'],
    ['Run the examiner panel on the draft and answer its questions.', 'شغّل لجنة المناقشة على المسودة وأجب عن أسئلتها.'],
    ['Export to Word and send to your supervisor.', 'صدّر إلى Word وأرسله لمشرفك.'],
  ] },
];

/** Progress of the six-day plan: { done, total, percent, today } where today is the first day not finished. */
export function sixDayProgress(ticks = {}) {
  let done = 0; let total = 0; let today = null;
  for (const d of SIX_DAY) {
    const dayDone = d.tasks.every((_, i) => ticks[`${d.day}.${i}`]);
    d.tasks.forEach((_, i) => { total += 1; if (ticks[`${d.day}.${i}`]) done += 1; });
    if (!dayDone && today === null) today = d.day;
  }
  return { done, total, percent: total ? Math.round((done / total) * 100) : 0, today };
}

const pad = (n) => String(n).padStart(2, '0');
const icsDate = (d) => `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}`;
const esc = (s) => String(s).replace(/[\\;,]/g, (c) => `\\${c}`).replace(/\n/g, '\\n');

/**
 * A calendar file with one all-day reminder for each day of the plan,
 * starting on `start`. The researcher adds it to their own calendar; the
 * app sends nothing and keeps no server job.
 */
export function sixDayCalendar(start = new Date(), { arabic = false, title = '' } = {}) {
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Easy Medical Research//Six-day proposal plan//EN', 'CALSCALE:GREGORIAN'];
  SIX_DAY.forEach((d, i) => {
    const day = new Date(start.getFullYear(), start.getMonth(), start.getDate() + i);
    const next = new Date(day.getFullYear(), day.getMonth(), day.getDate() + 1);
    const summary = `${arabic ? `اليوم ${d.day}` : `Day ${d.day}`}: ${arabic ? d.ar : d.en}${title ? ` (${title})` : ''}`;
    const desc = d.tasks.map(([en, ar]) => `- ${arabic ? ar : en}`).join('\n');
    lines.push('BEGIN:VEVENT', `UID:easy-research-six-day-${icsDate(start)}-${d.day}@easy-research`, `DTSTAMP:${icsDate(new Date())}T000000Z`,
      `DTSTART;VALUE=DATE:${icsDate(day)}`, `DTEND;VALUE=DATE:${icsDate(next)}`, `SUMMARY:${esc(summary)}`, `DESCRIPTION:${esc(desc)}`,
      'BEGIN:VALARM', 'ACTION:DISPLAY', 'TRIGGER:PT9H', `DESCRIPTION:${esc(summary)}`, 'END:VALARM', 'END:VEVENT');
  });
  lines.push('END:VCALENDAR');
  return lines.join('\r\n');
}

// The one-day sprint: stages with a time budget. Gates are read from the app.
export const SPRINT = [
  { id: 'question', minutes: 30, en: 'Topic and question', ar: 'الموضوع والسؤال', to: '/literature' },
  { id: 'harvest', minutes: 60, en: 'Search, save and remove duplicates', ar: 'البحث والحفظ وإزالة التكرار', to: '/literature', gate: 'library' },
  { id: 'screen', minutes: 60, en: 'Screen the papers', ar: 'فرز الأوراق', to: '/studies?at=screen' },
  { id: 'outline', minutes: 30, en: 'Approve the outline', ar: 'اعتماد المخطط', to: '/library' },
  { id: 'draft', minutes: 240, en: 'Draft section by section from the library', ar: 'الكتابة قسمًا قسمًا من المكتبة', to: '/library' },
  { id: 'critique', minutes: 60, en: 'Examiner questions and reference check', ar: 'أسئلة الممتحن وفحص المراجع', to: '/verify', gate: 'references' },
  { id: 'similarity', minutes: 30, en: 'Similarity self-check', ar: 'الفحص الذاتي للتشابه', to: '/studio?tab=originality', gate: 'originality' },
  { id: 'export', minutes: 30, en: 'Export to Word', ar: 'التصدير إلى Word', to: '/check' },
];

/**
 * Whether each gate has been met since the sprint started, read from what the app holds:
 * library: at least 5 papers saved; references: a reference check run since the start;
 * originality: an originality result since the start.
 */
export function sprintGates({ startedAt = 0, library = [], checkRuns = [], originalityAt = 0 } = {}) {
  return {
    library: (library || []).length >= 5,
    references: (checkRuns || []).some((r) => (Date.parse(r.at || r.checkedAt || 0) || Number(r.at) || 0) >= startedAt),
    originality: Number(originalityAt) >= startedAt && Number(originalityAt) > 0,
  };
}

/** Where the sprint stands: the stage due now by the clock, and minutes left in the day's budget. */
export function sprintClock(startedAt, now = Date.now()) {
  const elapsed = Math.max(0, Math.round((now - startedAt) / 60000));
  let t = 0;
  for (const s of SPRINT) {
    t += s.minutes;
    if (elapsed < t) return { stage: s.id, elapsed, left: SPRINT.reduce((n, x) => n + x.minutes, 0) - elapsed };
  }
  return { stage: 'export', elapsed, left: 0 };
}
