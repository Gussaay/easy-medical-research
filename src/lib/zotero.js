// Zotero import: reads the person's own Zotero library through the Zotero Web API
// (version 3) with a read-only key they make on zotero.org. Nothing is written back.
// The key stays on this device, in the app's settings, like the other keys.

const API = 'https://api.zotero.org';

const headers = (key) => ({ 'Zotero-API-Key': key, 'Zotero-API-Version': '3' });

async function getJson(url, key) {
  const response = await fetch(url, { headers: headers(key) });
  if (response.status === 403) throw new Error('Zotero refused the key. Check that it is right and that it can read your library.');
  if (!response.ok) throw new Error(`Zotero answered ${response.status}.`);
  return { data: await response.json(), total: Number(response.headers.get('Total-Results')) || null };
}

// Which library the key belongs to, and which group libraries it can read.
export async function zoteroWhoAmI(key) {
  const { data } = await getJson(`${API}/keys/current`, key);
  const groups = [];
  try {
    const list = await getJson(`${API}/users/${data.userID}/groups?limit=100`, key);
    for (const g of list.data || []) groups.push({ id: g.id, name: g.data?.name || `Group ${g.id}` });
  } catch { /* groups are optional */ }
  return { userID: data.userID, username: data.username || '', groups };
}

export const libraryPath = (library) => (library.type === 'group' ? `/groups/${library.id}` : `/users/${library.id}`);

async function getAll(path, key, onProgress) {
  const all = [];
  for (let start = 0; start < 10000; start += 100) {
    const sep = path.includes('?') ? '&' : '?';
    const { data, total } = await getJson(`${API}${path}${sep}limit=100&start=${start}&format=json`, key);
    all.push(...data);
    onProgress?.(all.length, total);
    if (data.length < 100 || (total !== null && all.length >= total)) break;
  }
  return all;
}

export async function zoteroCollections(library, key) {
  const raw = await getAll(`${libraryPath(library)}/collections`, key);
  return raw.map((c) => ({ key: c.key, name: c.data?.name || c.key, parent: c.data?.parentCollection || null }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

// Every item (with its notes) in the library, or in one collection.
export async function zoteroItems(library, key, collectionKey, onProgress) {
  const base = libraryPath(library);
  const path = collectionKey ? `${base}/collections/${collectionKey}/items` : `${base}/items`;
  return getAll(path, key, onProgress);
}

// ---- Mapping (pure, tested) ----

const SKIP = new Set(['note', 'attachment', 'annotation']);

export function stripHtml(html) {
  return String(html || '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|li|h\d)>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function fromExtra(extra, label) {
  const match = String(extra || '').match(new RegExp(`^\\s*${label}\\s*:\\s*(\\S+)`, 'im'));
  return match ? match[1] : '';
}

// Zotero items (raw API objects or their .data) to the app's paper shape.
// collectionNames maps a collection key to its name; notes are attached by parent key.
export function mapZoteroItems(rawItems, collectionNames = {}) {
  const items = rawItems.map((r) => r.data || r);
  const notes = new Map();
  for (const it of items) {
    if (it.itemType === 'note' && it.parentItem) {
      if (!notes.has(it.parentItem)) notes.set(it.parentItem, []);
      const text = stripHtml(it.note);
      if (text) notes.get(it.parentItem).push(text);
    }
  }
  const papers = [];
  for (const it of items) {
    if (SKIP.has(it.itemType)) continue;
    const authors = (it.creators || [])
      .filter((c) => !c.creatorType || ['author', 'editor', 'contributor'].includes(c.creatorType))
      .map((c) => (c.name ? { family: c.name, given: '' } : { family: c.lastName || '', given: c.firstName || '' }))
      .filter((a) => a.family || a.given);
    const year = (String(it.date || '').match(/\b(1[5-9]\d\d|20\d\d)\b/) || [])[1] || '';
    const doi = (it.DOI || fromExtra(it.extra, 'DOI') || '').replace(/^https?:\/\/(dx\.)?doi\.org\//i, '');
    const tags = [
      ...(it.tags || []).map((t) => t.tag).filter(Boolean),
      ...(it.collections || []).map((k) => collectionNames[k]).filter(Boolean),
    ];
    papers.push({
      title: stripHtml(it.title) || '(untitled)',
      authors,
      year,
      journal: it.publicationTitle || it.journalAbbreviation || it.bookTitle || it.proceedingsTitle || it.websiteTitle || it.publisher || '',
      volume: it.volume || '',
      issue: it.issue || '',
      pages: it.pages || '',
      doi,
      pmid: fromExtra(it.extra, 'PMID'),
      abstract: it.abstractNote || '',
      url: it.url || '',
      notes: (notes.get(it.key) || []).join('\n\n'),
      tags: [...new Set(tags)],
      source: 'Zotero',
      zoteroKey: it.key,
    });
  }
  return papers;
}

// Papers not already in the library (by DOI, PMID, Zotero key or exact title).
export function newPapersOnly(papers, library) {
  const seen = new Set();
  for (const p of library) {
    if (p.doi) seen.add(`doi:${p.doi.toLowerCase()}`);
    if (p.pmid) seen.add(`pmid:${p.pmid}`);
    if (p.zoteroKey) seen.add(`z:${p.zoteroKey}`);
    if (p.title) seen.add(`t:${p.title.toLowerCase().trim()}`);
  }
  return papers.filter((p) => {
    const keys = [p.doi && `doi:${p.doi.toLowerCase()}`, p.pmid && `pmid:${p.pmid}`, p.zoteroKey && `z:${p.zoteroKey}`, `t:${p.title.toLowerCase().trim()}`].filter(Boolean);
    if (keys.some((k) => seen.has(k))) return false;
    keys.forEach((k) => seen.add(k));
    return true;
  });
}
