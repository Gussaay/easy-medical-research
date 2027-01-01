import { projectToolUrl } from './projectscope.js';
import { publishingRoute } from './routes.js';

/** Scope belongs to the destination, not to the browser's previously active project. */
export function workflowToolUrl(to, projectId = null, stage = '') {
  if (typeof to !== 'string' || !to.startsWith('/') || to.startsWith('//')) return to;
  const [path, query = ''] = to.split('?');
  if (/^\/(project|projects|learn|book|education|companion|gallery|settings|plans|hub|mcp-connect|limits)(\/|$)/.test(path)) return to;
  if (!projectId) {
    const params = new URLSearchParams(query);
    params.delete('project'); params.delete('fromStage'); params.set('text', '1');
    return `${path}?${params.toString()}`;
  }
  const [scopedPath, scopedQuery = ''] = projectToolUrl(to, projectId).split('?');
  const params = new URLSearchParams(scopedQuery);
  if (stage) params.set('fromStage', stage);
  return `${scopedPath}?${params.toString()}`;
}

/** Identity of a tool's surface, not the order of query keys or its project scope. */
export function workflowToolKey(to = '') {
  const [path, query = ''] = String(to).split('?');
  const published = publishingRoute(path, query);
  if (published.path === '/publishing') return `/publishing?tab=${published.tab}`;
  const params = new URLSearchParams(query);
  for (const key of ['project', 'text', 'fromStage']) params.delete(key);
  // The first subpage on combine is meta-analysis, not a separate tool.
  if (path === '/studies' && params.get('at') === 'combine' && !params.has('show')) params.set('show', 'meta');
  params.sort();
  return `${path}${params.size ? '?' + params.toString() : ''}`;
}

/** Keep the first, most contextual label and action for duplicate destinations. */
export function uniqueWorkflowTools(tools = [], excluded = []) {
  const used = new Set(excluded.map(workflowToolKey));
  // The review's generic entry resumes its current part. A contextual step already
  // opens the same workspace, so don't show a duplicate generic entry beside it.
  if ([...used].some(key => key.startsWith('/studies?at='))) used.add('/studies');
  const seen = [];
  for (const tool of tools) {
    const key = workflowToolKey(tool?.to);
    if (!tool?.to || used.has(key)) continue;
    used.add(key); seen.push(tool);
  }
  return seen;
}

/** Explicit stage browsing doesn't change the route's recommended step. */
export function viewedStepIndex(route = [], log = [], recommendedIndex = 0, view = null) {
  if (!view || route[recommendedIndex]?.stage === view) return recommendedIndex;
  const visited = new Set((log || []).map(row => row?.step));
  const local = route.findIndex(step => step.stage === view && !visited.has(step.id));
  return local < 0 ? recommendedIndex : local;
}

/** Match only reviews belonging to the stage's project; no implicit cross-project fallback. */
export function reviewsForProject(list, projectId = '') {
  const all = (Array.isArray(list) ? list : []).filter(row => row?.id);
  return projectId === null ? all.filter(row => !row.projectId) : projectId ? all.filter(row => row.projectId === projectId) : all;
}
export function reviewFor(list, { asked = '', projectId = '', fresh = false } = {}) {
  if (fresh) return '';
  const available = reviewsForProject(list, projectId);
  if (asked) return available.some(row => row.id === asked) ? asked : '';
  return available[0]?.id || '';
}

/** Requested data handoffs must not be replaced by another file or by stale active state. */
export function requestedDatasetId(datasets = [], wanted = '', project = null) {
  if (!wanted) return null;
  const file = datasets.find(d => d?.id === wanted);
  if (!file) return null;
  if (!project) return wanted;
  return file.projectId === project.id || (!file.projectId && wanted === project.dataId) ? wanted : null;
}

/** Project links read only the selected project's prior paper picks. */
export function scopedReadingPick(library = [], picked = [], projectId = '') {
  return projectId ? picked.filter(id => library.some(p => p?.id === id && p.projectId === projectId)) : picked;
}
