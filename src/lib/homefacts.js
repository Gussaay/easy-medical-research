// The welcome on Home, as in the child health course monitor: a greeting by name and
// one highlight at a time from the person's own work (tap for the next), and the
// figures under it (16 Dec). Each figure names what it counts.
import { doneIn, pathwayById, positionIn, routeFor, stageById } from './pathways.js';
import { uniqueWorks } from './recordQuality.js';

// Extra copies, not "saved twice": a paper kept in three projects is two extra copies.
const extraCopies = (n) => `${n} extra ${n === 1 ? 'copy' : 'copies'}`;

const DAY = 24 * 3600 * 1000;

/** Good morning / afternoon / evening, with the first name when there is one. */
export function greeting(hour, name = '') {
  const first = String(name || '').trim().split(/\s+/)[0] || '';
  const en = hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening';
  const ar = hour < 12 ? 'صباح الخير' : 'مساء الخير';
  return { en: first ? `${en}, ${first}` : en, ar: first ? `${ar} يا ${first}` : ar };
}

function standing(x) {
  const p = pathwayById(x.pathway);
  const route = p && x.guide?.start ? routeFor(p, x.guide.start) : [];
  const at = positionIn(route, x.guide?.log);
  return { p, route, at, done: doneIn(route, x.guide?.log), step: route[at] };
}

/** The three figures under the greeting. */
export function homeKpis({ projects = [], library = [], progress = {} } = {}) {
  const all = projects.map((x) => ({ x, ...standing(x) }));
  const started = all.filter((s) => s.route.length);
  const underway = started.filter((s) => s.step).length;
  const works = uniqueWorks(library);
  const inProjects = uniqueWorks(library.filter((p) => p.projectId)).length;
  const stepsDone = started.reduce((n, s) => n + s.done, 0);
  const stepsAll = started.reduce((n, s) => n + s.route.length, 0);
  // The route share each project page shows (chapter work counts before a step is finished),
  // weighted by route length, so Home says the same as the project and the Projects list.
  const routePct = stepsAll ? Math.round(started.reduce((n, s) => {
    const kept = (progress || {})[s.x.id];
    const pct = kept && kept.total === s.route.length ? kept.pct : Math.round((s.done / s.route.length) * 100);
    return n + pct * s.route.length;
  }, 0) / stepsAll) : 0;
  const stepShare = stepsAll ? Math.round((stepsDone / stepsAll) * 100) : 0;
  const withWork = routePct !== stepShare;
  return {
    projects: { n: projects.length, en: projects.length === 1 ? 'project' : 'projects', ar: 'مشاريعك',
      subEn: `${underway} under way`, subAr: `${underway} قيد العمل` },
    papers: { n: works.length, en: works.length === 1 ? 'paper in your library' : 'papers in your library', ar: 'ورقة في مكتبتك',
      // Same words as the library's "All (82 papers · 138 copies)", so Home and the library never disagree (1.0.65 report).
      // One number on top, and the sub-line says what differs from it in words, not a second and
      // third count (testers on 1.0.68: "67 papers / 69 copies · 67 in your projects").
      subEn: [library.length > works.length ? extraCopies(library.length - works.length) : '', inProjects === works.length && works.length ? 'all in your projects' : `${inProjects} in your projects`].filter(Boolean).join(' · '),
      subAr: [library.length > works.length ? `${library.length - works.length} نسخة إضافية` : '', inProjects === works.length && works.length ? 'كلها في مشاريعك' : `${inProjects} في مشاريعك`].filter(Boolean).join(' · ') },
    steps: { n: `${stepsDone}/${stepsAll}`, en: 'steps done', ar: 'خطوات منجزة',
      subEn: started.length ? `${withWork ? `${routePct}% of the route with chapter work · ` : ''}in ${started.length} started ${started.length === 1 ? 'project' : 'projects'}` : 'no project started yet',
      subAr: started.length ? `${withWork ? `${routePct}% من المسار مع عمل الفصول · ` : ''}في ${started.length} مشاريع بدأت` : 'لم يبدأ مشروع بعد',
      routePct },
  };
}

/** Highlights from the person's own work, the most useful first. */
export function homeFacts({ projects = [], library = [], watches = [], now = Date.now() } = {}) {
  const facts = [];
  const sorted = [...projects].sort((a, b) => (b.updated || 0) - (a.updated || 0));
  const latest = sorted.find((x) => standing(x).step);
  if (latest) {
    const { step } = standing(latest);
    const st = stageById(step.stage);
    facts.push({ kind: 'next', to: `/project/${latest.id}`,
      en: `Next in ${latest.name}: ${step.en}${st ? ` (stage ${st.n})` : ''}`,
      ar: `التالي في ${latest.name}: ${step.ar}${st ? ` (المرحلة ${st.n})` : ''}` });
  }
  const week = uniqueWorks(library.filter((p) => (p.savedAt || 0) > now - 7 * DAY)).length;
  const works = uniqueWorks(library).length;
  const copies = works === library.length ? '' : ` (${extraCopies(library.length - works)})`;
  const copiesAr = works === library.length ? '' : ` (${library.length - works} نسخة إضافية)`;
  if (works) facts.push({ kind: 'library', to: '/library',
    en: week ? `${works} papers in your library${copies}, ${week} saved this week` : `${works} papers in your library${copies}`,
    ar: week ? `${works} ورقة في مكتبتك${copiesAr}، ${week} حُفظت هذا الأسبوع` : `${works} ورقة في مكتبتك${copiesAr}` });
  if (watches.length) facts.push({ kind: 'watch', to: '/alerts',
    en: `${watches.length} watched ${watches.length === 1 ? 'search brings' : 'searches bring'} you new papers`,
    ar: `${watches.length} بحث متابع يأتيك بالجديد` });
  const done = projects.filter((x) => { const s = standing(x); return s.route.length && !s.step; }).length;
  if (done) facts.push({ kind: 'done', to: '/projects', en: `${done} ${done === 1 ? 'project has' : 'projects have'} every step done`, ar: `${done} مشروع اكتملت كل خطواته` });
  if (!facts.length) facts.push({ kind: 'start', to: '/project/new', en: 'Start a project, or ask a clinical question below', ar: 'ابدأ مشروعًا، أو اسأل سؤالًا سريريًا' });
  return facts;
}
