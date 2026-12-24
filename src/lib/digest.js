// What the researcher should look at next, worked out on the device from what
// the checks found: no AI and no key needed. The project page's assistant
// shows it as a short list, each line opening the panel that holds the tools.
import { STEP_PANEL } from './panels.js';
import { countWords } from './checkcount.js';

const ADD_DATA = { id: 'data', panel: 'results', tone: 'info', en: 'Add your data file to rerun the analysis and match it with your results.', ar: 'أضف ملف بياناتك لتعيد التحليل وتطابقه مع نتائجك.' };
const plural = (n, one, many) => (n === 1 ? one : many);

/**
 * project: the project, with its uploaded paper. review: the full review
 * (units with items). refJob: the background reference check. step: the
 * current step of the route, if any. gaps: the main gaps (planFor().main).
 * Returns [{ id, panel, en, ar, tone }], most pressing first.
 */
export function projectDigest({ project, review = null, refJob = null, step = null, gaps = [], count = null } = {}) {
  const out = [];
  const ms = project?.manuscript;
  const a = ms?.analysis;
  if (step) {
    const panel = STEP_PANEL[step.id] || '';
    out.push({ id: 'step', panel, step: true, tone: 'info',
      en: `Now: ${step.en}. ${step.say}`, ar: `الآن: ${step.ar}. ${step.sayAr || ''}`.trim() });
  }
  if (!a) return out;

  const refs = a.references || [];
  const checks = ms.checks || [];
  const checked = refs.filter((_, i) => checks[i]?.state).length;
  const bad = refs.filter((_, i) => checks[i]?.state && checks[i].state !== 'verified' && checks[i].state !== 'could-not-check').length;
  if (refs.length && checked < refs.length) {
    const running = refJob && refJob.state !== 'done' && refJob.state !== 'limit' && refJob.total;
    out.push(running
      ? { id: 'refs-running', panel: 'references', tone: 'info', en: `Your references are being checked: ${refJob.done} of ${refJob.total} so far.`, ar: `تُفحص مراجعك الآن: ${refJob.done} من ${refJob.total} حتى الآن.` }
      : { id: 'refs-check', panel: 'references', tone: 'warn', en: `Check your ${refs.length} references against the published record.`, ar: `افحص مراجعك الـ${refs.length} مقابل السجل المنشور.` });
  }
  // Once the document is checked, its one count is said, the same as on every screen (onecheck.js).
  if (count) {
    const w = countWords(count);
    if (count.open) out.push({ id: 'check', panel: 'readiness', tone: count.fix ? 'bad' : 'warn', en: `Check my document: ${w.en}.`, ar: `افحص مستندي: ${w.ar}.` });
    if (!project.dataId && a.kind !== 'proposal') out.push(ADD_DATA);
    return out;
  }
  if (bad) out.push({ id: 'refs-bad', panel: 'references', tone: 'bad', en: `${bad} ${plural(bad, 'reference needs', 'references need')} a look. Fix them in References.`, ar: `${bad} مراجع تحتاج مراجعة. أصلحها في المراجع.` });
  const st = a.referenceStats || {};
  if (st.dated >= 5 && st.recent / st.dated < 0.3) {
    out.push({ id: 'refs-old', panel: 'references', tone: 'warn', en: `Only ${st.recent} of ${st.dated} references are from the last five years. Search for newer evidence.`, ar: `${st.recent} فقط من ${st.dated} مراجع من آخر خمس سنوات. ابحث عن أدلة أحدث.` });
  }

  const units = (review?.units || []).filter((u) => u.state !== 'skipped');
  const waiting = units.flatMap((u) => u.items || []).filter((i) => !i.status || i.status === 'open').length;
  if (waiting) out.push({ id: 'review', panel: 'review', tone: 'warn', en: `${waiting} suggested ${plural(waiting, 'edit waits', 'edits wait')} in the full review. Put in the ones you agree with.`, ar: `${waiting} تعديلات مقترحة تنتظرك في المراجعة الكاملة. أضف ما توافق عليه.` });

  const high = gaps.filter((g) => g.severity === 'high');
  if (high.length) out.push({ id: 'gaps', panel: 'readiness', tone: 'bad', en: `${high.length} important ${plural(high.length, 'gap', 'gaps')} in the content, such as: ${high[0].en}`, ar: `${high.length} ثغرات مهمة في المحتوى، مثل: ${high[0].ar || high[0].en}` });

  if (!project.dataId && a.kind !== 'proposal') {
    out.push(ADD_DATA);
  }
  return out;
}
