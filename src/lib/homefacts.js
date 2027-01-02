// What Home and the projects list say about a project, worked out from what is saved:
// where it stands, the exact next task with the page that opens it, and the figures.
import { projectToolUrl } from './projectscope.js';
import { PAGE_NAMES, placeTo } from './lastplace.js';
import { doneIn, pathwayById, positionIn, routeFor, stageById, stagesFor } from './pathways.js';
import { studyOf } from './studies.js';
import { milestoneFor } from './projectMilestones.js';
import { countWords } from './checkcount.js';
import { uniqueWorks } from './recordQuality.js';

// A paper filed in two projects is not an extra copy: each project keeps its own reference numbers and checks. Only a
// second record in the same folder, or one left by a deleted project, is (report on 1.0.228, C1: 32 rose to 108 when
// the same thesis was uploaded in a second project).
const extraCopies = (n) => `${n} extra ${n === 1 ? 'copy' : 'copies'}`;

/** Good morning / afternoon / evening, with the first name when there is one. */
export function greeting(hour, name = '') {
  const first = String(name || '').trim().split(/\s+/)[0] || '';
  const en = hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening';
  const ar = hour < 12 ? 'صباح الخير' : 'مساء الخير';
  return { en: first ? `${en}, ${first}` : en, ar: first ? `${ar} يا ${first}` : ar };
}

/** Where a project stands on its route. */
export function standing(x) {
  const p = pathwayById(x?.pathway);
  const route = p && x.guide?.start ? routeFor(p, x.guide.start, studyOf(x)) : [];
  const at = positionIn(route, x?.guide?.log, x?.guide?.ahead);
  return { p, route, at, done: doneIn(route, x?.guide?.log), step: route[at] };
}

/** The share done that the project's own page shows; before it is opened, the share of steps done. */
export function projectPct(x, progress = {}) {
  const { route, done } = standing(x);
  if (!route.length) return 0;
  const kept = (progress || {})[x.id];
  return kept && kept.total === route.length && (kept.done == null || kept.done === done) ? kept.pct : Math.round((done / route.length) * 100);
}

/**
 * The next thing to do in a project, and the page that opens on it in one tap.
 * { to, stageEn, en, button, done } with the Arabic beside each. count is the project's saved
 * count from Check my document (useOneCheck.js), when it has been checked. notes is what the
 * project's work says (progresskeeper.js): what is with a journal comes first, then the page the person
 * left (stopped, lastplace.js), then the next step.
 */
export function nextTask(x, count = null, notes = null, stopped = null) {
  const { p, route, step } = standing(x);
  const to = `/project/${x.id}`;
  const none = { stageEn: '', stageAr: '', done: false };
  if (!p) return { ...none, to, en: 'Say what you have, to begin', ar: 'حدد ما لديك لتبدأ', button: 'Choose', buttonAr: 'اختر' };
  if (!route.length) {
    return ['enhance', 'publish'].includes(p.id) && !x.manuscript
      ? { ...none, to, en: 'Upload your document to begin', ar: 'ارفع مستندك لتبدأ', button: 'Upload it', buttonAr: 'ارفعه' }
      : { ...none, to, en: 'Not started yet', ar: 'لم يبدأ بعد', button: 'Begin', buttonAr: 'ابدأ' };
  }
  if (notes?.journal && !(notes.journal.to === '/portfolio' && (x.guide?.log || []).some((l) => l.step === 'portfolio'))) {
    const pub = stagesFor(route, studyOf(x)).find((y) => y.id === 'publish');
    return { ...notes.journal, to: projectToolUrl(notes.journal.to, x.id), stageEn: milestoneFor(pub)?.en || pub.en, stageAr: milestoneFor(pub)?.ar || pub.ar, done: false };
  }
  if (!step) return { ...none, to, en: 'All steps done', ar: 'اكتملت كل الخطوات', button: 'Open it', buttonAr: 'افتحه', done: true };
  const st = stagesFor(route, studyOf(x)).find((y) => y.id === step.stage);
  const place = { to: `${to}?stage=${st.id}`, stageEn: milestoneFor(st)?.en || st.en, stageAr: milestoneFor(st)?.ar || st.ar, done: false };
  // Where the person stopped comes before where the route would send them.
  const at = stopped && stagesFor(route, studyOf(x)).find((y) => y.id === stageById(stopped.stage)?.id);
  if (at && (stopped.page || at.id !== st.id)) {
    const name = PAGE_NAMES[stopped.page];
    return { to: placeTo(x.id, { ...stopped, stage: at.id }), stageEn: milestoneFor(at)?.en || at.en, stageAr: milestoneFor(at)?.ar || at.ar, done: false, en: name ? name[0] : 'Where you stopped', ar: name ? name[1] : 'حيث توقفت', button: 'Carry on', buttonAr: 'تابع' };
  }
  // An uploaded paper is improved on one page, chapter by chapter, not one check at a time.
  if (step.improve && x.manuscript?.analysis && count?.open) {
    const w = countWords(count);
    return { ...place, to: `${place.to}&open=readiness`, en: w.en, ar: w.ar, button: 'Open the list', buttonAr: 'افتح القائمة' };
  }
  if (step.improve && x.manuscript?.analysis) return { ...place, en: 'Check my document', ar: 'افحص مستندي', button: 'Open my document', buttonAr: 'افتح مستندي' };
  // A step already begun says how far it is: "Screen them: 3 to screen, 7 included".
  const note = notes?.steps?.[step.id];
  return { ...place, en: note ? `${step.en}: ${note.en}` : step.en, ar: note ? `${step.ar}: ${note.ar}` : step.ar, button: 'Carry on', buttonAr: 'تابع' };
}

/** The three figures at the top of the projects page. */
export function homeKpis({ projects = [], library = [], progress = {} } = {}) {
  const started = projects.map((x) => ({ x, ...standing(x) })).filter((s) => s.route.length);
  const underway = started.filter((s) => s.step).length;
  const works = uniqueWorks(library);
  const inProjects = uniqueWorks(library.filter((p) => p.projectId)).length;
  const live = new Set(projects.map((x) => x?.id));
  const folders = new Map();
  for (const p of library) { const k = p?.projectId && live.has(p.projectId) ? p.projectId : ''; folders.set(k, [...(folders.get(k) || []), p]); }
  const inLive = uniqueWorks([...folders].filter(([k]) => k).flatMap(([, x]) => x)).length;
  // Loose records of a paper that a project also holds are copies too.
  const loose = uniqueWorks([...(folders.get('') || [])]).length;
  const extra = library.length - [...folders].filter(([k]) => k).reduce((n, [, x]) => n + uniqueWorks(x).length, 0) - Math.max(0, Math.min(loose, works.length - inLive));
  const stepsDone = started.reduce((n, s) => n + s.done, 0);
  const stepsAll = started.reduce((n, s) => n + s.route.length, 0);
  // The share each project page shows (chapter work counts before a step is finished),
  // weighted by route length, so every screen says the same.
  const routePct = stepsAll ? Math.round(started.reduce((n, s) => n + projectPct(s.x, progress) * s.route.length, 0) / stepsAll) : 0;
  const stepShare = stepsAll ? Math.round((stepsDone / stepsAll) * 100) : 0;
  const withWork = routePct !== stepShare;
  return {
    projects: { n: projects.length, en: projects.length === 1 ? 'project' : 'projects', ar: 'مشاريعك',
      subEn: `${underway} under way`, subAr: `${underway} قيد العمل` },
    papers: { n: works.length, en: works.length === 1 ? 'paper in your library' : 'papers in your library', ar: 'ورقة في مكتبتك',
      // One number on top, and the sub-line says what differs from it in words, not a second and
      // third count (testers on 1.0.68: "67 papers / 69 copies · 67 in your projects").
      subEn: [extra > 0 ? extraCopies(extra) : '', inProjects === works.length && works.length ? 'all in your projects' : `${inProjects} in your projects`].filter(Boolean).join(' · '),
      subAr: [extra > 0 ? `${extra} نسخة إضافية` : '', inProjects === works.length && works.length ? 'كلها في مشاريعك' : `${inProjects} في مشاريعك`].filter(Boolean).join(' · ') },
    steps: { n: `${stepsDone}/${stepsAll}`, en: 'steps done', ar: 'خطوات منجزة',
      subEn: started.length ? `${withWork ? `${routePct}% of the route with chapter work · ` : ''}in ${started.length} started ${started.length === 1 ? 'project' : 'projects'}` : 'no project started yet',
      subAr: started.length ? `${withWork ? `${routePct}% من المسار مع عمل الفصول · ` : ''}في ${started.length} مشاريع بدأت` : 'لم يبدأ مشروع بعد',
      routePct },
  };
}
