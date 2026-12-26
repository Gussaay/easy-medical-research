// The paper's figures as picture files for the Word download: a picture as
// it came, a chart drawn from its (possibly edited) data. Runs in the browser.
import { getStore } from './store.js';
import { chartSvg, figuresKey, showable } from './figures.js';
import { docBlob } from './manudoc.js';
import { layoutParts } from './layoutdoc.js';
import { getOriginal } from './originalfile.js';
import { lookIntoParts } from './doclook.js';

const EXT = { 'image/png': 'png', 'image/jpeg': 'jpeg', 'image/gif': 'gif' };

function load(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('The picture could not be read.'));
    img.src = src;
  });
}

async function toPng(src, w, h) {
  const img = await load(src);
  const canvas = document.createElement('canvas');
  canvas.width = (w || img.naturalWidth) * 2;
  canvas.height = (h || img.naturalHeight) * 2;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
  const blob = await new Promise((resolve) => { canvas.toBlob(resolve, 'image/png'); });
  return { bytes: new Uint8Array(await blob.arrayBuffer()), ext: 'png', w: canvas.width / 2, h: canvas.height / 2 };
}

const fromDataUrl = (src) => {
  const raw = atob(String(src).split(',')[1] || '');
  const out = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i += 1) out[i] = raw.charCodeAt(i);
  return out;
};

/** { [n]: { bytes, ext, w, h } } for every figure that can be drawn. */
export async function figureFiles(projectId, { edited = false } = {}) {
  const figs = Object.fromEntries(Object.entries(getStore(figuresKey(projectId), {}) || {}).filter(([, f]) => !edited || f.edited));
  const out = {};
  for (const [n, f] of Object.entries(figs)) {
    try {
      if (f.kind === 'chart') {
        const svg = chartSvg(f);
        out[n] = await toPng(`data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`, 640, 400);
      } else if (f.kind === 'image' && f.src && showable(f.mime)) {
        const img = await load(f.src);
        out[n] = EXT[f.mime]
          ? { bytes: fromDataUrl(f.src), ext: EXT[f.mime], w: img.naturalWidth, h: img.naturalHeight }
          : await toPng(f.src, img.naturalWidth, img.naturalHeight);
      }
    } catch { /* left as [Figure n] in the file */ }
  }
  return out;
}

const WORD = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';

/**
 * The author's own Word file with the edits written into it: the cover page,
 * fonts, tables and page setup stay as uploaded. null when the project has no
 * Word file, or the file and the paper are not the same document.
 */
export async function layoutFile(projectId, doc, { clean = false } = {}) {
  const name = (getStore('projects', []) || []).find((p) => p.id === projectId)?.manuscript?.name;
  const bytes = await getOriginal(projectId, name);
  if (!bytes) return null;
  const { unzipSync, zipSync } = await import('fflate');
  const parts = layoutParts(unzipSync(bytes), doc, { mode: clean ? 'clean' : 'tracked', pictures: await figureFiles(projectId, { edited: true }) });
  if (!parts) return null;
  // A look chosen in the editor goes over the file's own; a file it cannot be written into keeps its own.
  let out = parts;
  if (doc.look) try { out = lookIntoParts({ ...parts }, doc.look); } catch (e) { console.warn('The look was not written into the file.', e); }
  return new Blob([zipSync(out, { level: 6 })], { type: WORD });
}

/** The Word file of the document: in the author's own layout when the uploaded file is there, else made afresh. */
export async function docFile(projectId, doc, opts = {}) {
  try {
    const own = await layoutFile(projectId, doc, opts);
    if (own) return own;
  } catch (e) { console.warn('The uploaded layout could not be used, so a plain Word file was made.', e); }
  let logoFile = null;
  if (doc.front?.logo) try { const img = await load(doc.front.logo); logoFile = { bytes: fromDataUrl(doc.front.logo), ext: /^data:image\/jpeg/.test(doc.front.logo) ? 'jpeg' : 'png', w: img.naturalWidth, h: img.naturalHeight }; } catch { /* the page goes without its logo */ }
  return docBlob(doc, { ...opts, figures: await figureFiles(projectId), logoFile });
}
