// Keeps every project's marks in step with its saved work, whichever page changed it.
// The evidence for each mark is kept on this device ('workNotes'), so Home and the project
// page can say why a step is done without reading the work again.
import { getStore, onStoreChange, setStore } from './store.js';
import { pathwayById, routeFor } from './pathways.js';
import { studyOf } from './studies.js';
import { factsOf, markedGuide, submissionTask, workSigns } from './worksigns.js';
import { thesisWords } from './thesisStore.js';

const READS = ['projects', 'library', 'proposals', 'datasets', 'analysisHistory', 'pipelines', 'reviewWork', 'checkCounts', 'submissions', 'supervisorFeedback', 'reviewPacks'];

export function keepProgress() {
  const stores = Object.fromEntries(READS.map((k) => [k, getStore(k, null)]));
  const projects = Array.isArray(stores.projects) ? stores.projects : [];
  const notes = {};
  const marks = new Map();
  for (const x of projects) {
    const path = pathwayById(x?.pathway);
    if (!x?.id || !path || !x.guide?.start) continue;
    const facts = factsOf(x, { ...stores, chapterWords: thesisWords(x.id) });
    const signs = workSigns(facts);
    const route = routeFor(path, x.guide.start, studyOf(x));
    const steps = Object.fromEntries(route.filter((s) => signs[s.id]).map((s) => [s.id, { en: signs[s.id].en, ar: signs[s.id].ar }]));
    // A data file with a fault in it, in a project whose route has no data stage: every screen says the same of it.
    const aside = signs.clean?.done === false && !route.some((s) => s.stage === 'data') ? { data: { en: signs.clean.en, ar: signs.clean.ar } } : null;
    notes[x.id] = { steps, journal: submissionTask(facts), ...(aside ? { aside } : {}) };
    const guide = markedGuide(x.guide, route, signs);
    if (guide) marks.set(x.id, guide);
  }
  if (JSON.stringify(notes) !== JSON.stringify(getStore('workNotes', {}))) setStore('workNotes', notes);
  // The time of your last change is yours: a mark made here does not move a project up the list.
  if (marks.size) setStore('projects', (getStore('projects', []) || []).map((p) => (marks.has(p?.id) ? { ...p, guide: marks.get(p.id) } : p)));
  return marks.size;
}

let started = false;
export function startProgress() {
  if (started) return;
  started = true;
  let t = null;
  const soon = () => { clearTimeout(t); t = setTimeout(() => { try { keepProgress(); } catch { /* a mark is a help: it never stops the app */ } }, 400); };
  onStoreChange((key) => { if (READS.includes(key) || key.startsWith('thesisChapters:')) soon(); });
  soon();
}
