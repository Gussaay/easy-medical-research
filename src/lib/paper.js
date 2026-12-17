// The project's paper, for every tool opened from the project: title,
// abstract, keywords, methods, reference list and the whole text, taken from
// the uploaded document (as edited in the app). Tools start filled in with
// these, so nothing already in the paper is asked for twice.
import { useEffect, useMemo, useRef } from 'react';
import { useLocation } from 'react-router-dom';
import { getStore, useStore } from './store.js';
import { projectForPath } from './projects.js';
import { pickedId, usePick } from './pick.js';
import { getManuscriptText } from './manudoc.js';
import { splitSections } from './manuscript.js';

/** What the paper holds, as plain text. null when the project has no paper. */
export function paperOf(project) {
  if (!project?.manuscript?.analysis) return null;
  const text = getManuscriptText(project.id);
  if (!text) return null;
  const a = project.manuscript.analysis;
  const sections = splitSections(text);
  const body = Object.entries(sections).filter(([id]) => !['references', 'appendix', 'front', 'contents', 'dedication', 'abstractAr', 'acknowledgements'].includes(id)).map(([, v]) => v).join('\n\n');
  return {
    projectId: project.id,
    projectName: project.name,
    name: project.manuscript.name || '',
    title: a.facts?.title || project.name || '',
    abstract: (sections.abstract || '').trim(),
    keywords: a.facts?.keywords || [],
    methods: (sections.methods || '').trim(),
    references: (sections.references || '').trim(),
    body: body.trim(),
    text,
    design: a.design || null,
    kind: a.kind,
    sample: a.facts?.sample || null,
    places: a.facts?.places || [],
  };
}

/** The project a tool page was opened for: the one it was opened from, else the active project with a paper. */
export function currentProject(pathname, search) {
  const projects = getStore('projects', []) || [];
  // A project picked with "Pick from your project" on this page comes first; '' means "none".
  const picked = pickedId();
  if (picked === '') return null;
  if (picked) { const p = projects.find((x) => x.id === picked); if (p?.manuscript?.analysis) return p; }
  const from = projectForPath(pathname, search)?.project;
  if (from) return from;
  const id = getStore('activeProject', null);
  const active = id && (getStore('projects', []) || []).find((p) => p.id === id);
  return active?.manuscript?.analysis ? active : null;
}

/** The paper for the current page, or null. Re-reads when the paper is edited. */
export function usePaper() {
  const { pathname, search } = useLocation();
  const [docs] = useStore('manuscripts', []);
  const [projects] = useStore('projects', []);
  const pick = usePick();
  return useMemo(() => paperOf(currentProject(pathname, search)), [pathname, search, docs, projects, pick]);
}

/** The paper's part for a field: a name ('abstract') or a function of the paper. */
export const partOf = (paper, pick) => {
  if (!paper) return '';
  const v = typeof pick === 'function' ? pick(paper) : paper[pick];
  return Array.isArray(v) ? v.join(', ') : (v || '');
};

/**
 * Fill an empty field once with the paper's part, when the page opens for a
 * project with a paper. A field already typed in is left alone, and a field
 * that was cleared is not filled again.
 */
export function useFill(paper, value, set, pick) {
  const done = useRef('');
  useEffect(() => {
    if (!paper || done.current === paper.projectId) return;
    done.current = paper.projectId;
    const v = partOf(paper, pick);
    if (v && !String(value || '').trim()) set(v);
  }, [paper?.projectId]); // eslint-disable-line react-hooks/exhaustive-deps
}

/** Text to start a tool with: the saved value if there is one, else the paper's part. */
export const startWith = (saved, fromPaper) => (saved && String(saved).trim() ? saved : fromPaper || '');

/** Words to search with: the paper's keywords, else its title. */
export const searchTerms = (p) => (p.keywords?.length ? p.keywords.join(' ') : p.title || '');
