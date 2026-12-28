// Explicit URLs identify a project; session/active defaults never override them.
export function explicitScope(pathname = '', search = '') {
  const path = /^\/project\/([^/]+)\/?$/.exec(pathname);
  if (path && path[1] !== 'new') {
    try { return { id: decodeURIComponent(path[1]) }; } catch { return { id: '' }; }
  }
  const params = new URLSearchParams(search);
  if (params.has('project')) return { id: params.get('project') || '' };
  if (params.get('text') === '1') return { id: null };
  return null;
}

// A known but unavailable project is not a reason to open another project.
export function resolveScope({ pathname, search, projects = [], picked = null, origin = null, active = null, first = false } = {}) {
  const explicit = explicitScope(pathname, search);
  projects = Array.isArray(projects) ? projects : [];
  const found = id => projects.find(p => p?.id === id) || null;
  if (explicit) return explicit.id === null ? { project: null, source: 'standalone' } : { project: found(explicit.id), source: 'url', missing: !found(explicit.id) };
  if (picked !== null) return { project: picked ? found(picked) : null, source: 'pick', missing: Boolean(picked && !found(picked)) };
  if (origin) return { project: found(origin), source: 'origin', missing: !found(origin) };
  if (active) return { project: found(active), source: 'active', missing: !found(active) };
  return { project: first ? projects.find(Boolean) || null : null, source: 'default' };
}

/** Project guide links carry an actual ID so a copied link/reload cannot open another project. */
export function projectToolUrl(to, id) {
  if (!id || typeof to !== 'string' || !to.startsWith('/') || to.startsWith('//') || /^\/(project|projects)(\/|\?|$)/.test(to)) return to;
  const [path, query = ''] = to.split('?');
  const params = new URLSearchParams(query);
  params.delete('text');
  params.set('project', id);
  return path + '?' + params.toString();
}
