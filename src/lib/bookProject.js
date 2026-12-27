import { BOOK_COURSE_ID, BOOK_CASE, teachingData } from './bookCourse.js';
import { createProject, EMPTY_GUIDE, setActiveProject } from './projects.js';
import { attachData } from './projectdata.js';
import { getStore, setStore, uid } from './store.js';

// Explicit user action only; never alters an existing research project or dataset.
export function openTeachingProject() {
  const projects = getStore('projects', []);
  const datasets = getStore('datasets', []);
  const existing = projects.find(p => p?.syntheticTeaching === BOOK_COURSE_ID &&
    datasets.some(d => d?.id === p.dataId && d.syntheticTeaching === BOOK_COURSE_ID));
  if (existing) { setActiveProject(existing.id); return existing; }
  const project = createProject(BOOK_CASE + ' — practice only', 'develop', { ...EMPTY_GUIDE, start:'topic' },
    { syntheticTeaching: BOOK_COURSE_ID, study:'data' });
  const data = teachingData(uid());
  attachData(project, { ...data, createdAt:Date.now(), sourceSnapshot:{fields:JSON.parse(JSON.stringify(data.fields)),records:JSON.parse(JSON.stringify(data.records))} });
  setStore('analysisOutcome', { ...getStore('analysisOutcome', {}), [data.id]:'death' });
  setStore('analysisRoles', { ...getStore('analysisRoles', {}), [data.id]:{exposure:'referred', cluster:''} });
  return { ...project, dataId:data.id };
}
