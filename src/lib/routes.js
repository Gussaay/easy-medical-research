// One address per screen.
//
// Publishing is the screen people link to, bookmark and reload, and it has had
// several addresses over time: /publishing?tab=journals (what the module links
// to), /publishing/manuscript, /module/publishing, and a project's own stage
// page /project/<id>?stage=publishing. Only the first was a route, so the
// others fell through to whatever page happened to be mounted, which read as
// "Publishing is not reachable".
//
// This module decides one canonical address for a Publishing surface and says
// when an old one should be replaced by it. Pure: no router, no storage.

export const PUBLISHING_TABS = ['journals', 'manuscript', 'tracker'];

/** The canonical address of a Publishing surface. */
export function publishingUrl({ tab = 'journals', projectId = null } = {}) {
  const t = PUBLISHING_TABS.includes(tab) ? tab : 'journals';
  const query = new URLSearchParams({ tab: t });
  if (projectId) query.set('project', String(projectId));
  return `/publishing?${query.toString()}`;
}

/** The journal profiles page, which sits beside Publishing. */
export const JOURNAL_FIT_PATH = '/journal-fit';

const tabOf = (value) => (PUBLISHING_TABS.includes(String(value || '')) ? String(value) : null);

/**
 * Read any address for Publishing into one canonical route.
 * Returns { path, tab, projectId, redirect }: `redirect` is the canonical
 * address to replace the current one with, or null when it already is one.
 */
export function publishingRoute(pathname = '', search = '') {
  const path = String(pathname || '');
  const params = new URLSearchParams(String(search || '').replace(/^\?/, ''));
  const projectId = params.get('project') || null;

  if (path === '/publishing') {
    const tab = tabOf(params.get('tab')) || 'journals';
    return { path: '/publishing', tab, projectId, redirect: null };
  }

  // /publishing/manuscript and friends: the tab in the path, not the query.
  const inPath = path.match(/^\/publishing\/([a-z-]+)\/?$/i);
  if (inPath) {
    const tab = tabOf(inPath[1]) || 'journals';
    return { path: '/publishing', tab, projectId, redirect: publishingUrl({ tab, projectId }) };
  }

  // The module page for Publishing: its own links carry ?tool= or ?tab=.
  const module = path.match(/^\/module\/publishing(?:\/([a-z-]+))?\/?$/i);
  if (module) {
    const tab = tabOf(module[1]) || tabOf(params.get('tab')) || tabOf(params.get('tool')) || 'journals';
    return { path: '/publishing', tab, projectId, redirect: publishingUrl({ tab, projectId }) };
  }

  // A project's publishing stage: the project page shows it in place, and the
  // surface inside it is the journal finder.
  const stage = path.match(/^\/project\/([^/]+)\/?$/);
  if (stage && params.get('stage') === 'publishing') {
    const tab = tabOf(params.get('tab')) || 'journals';
    return { path: `/project/${stage[1]}`, tab, projectId: stage[1], stage: 'publishing', redirect: null };
  }

  return { path, tab: 'journals', projectId, redirect: null };
}

/** The Publishing tab a page is showing, from its path and query. */
export function publishingTab(pathname = '', search = '') {
  return publishingRoute(pathname, search).tab;
}

/** True when this path is one of the addresses Publishing answers to. */
export function isPublishingPath(pathname = '') {
  return /^\/(publishing|module\/publishing)(\/[a-z-]+)?\/?$/i.test(String(pathname || ''));
}

/**
 * The paths App renders Publishing at. A test checks each of them resolves to
 * Publishing rather than to the project page or the generic module page.
 */
export const PUBLISHING_ROUTE_PATHS = ['/publishing', '/publishing/:tab', '/module/publishing', '/module/publishing/:tab'];
