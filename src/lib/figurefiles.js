// The paper's figures as picture files for the Word download: a picture as
// it came, a chart drawn from its (possibly edited) data. Runs in the browser.
import { getStore } from './store.js';
import { chartSvg, figuresKey, showable } from './figures.js';
import { docBlob } from './manudoc.js';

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
export async function figureFiles(projectId) {
  const figs = getStore(figuresKey(projectId), {}) || {};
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

/** The Word file of the document, with its figures in place. */
export async function docFile(projectId, doc, opts = {}) {
  return docBlob(doc, { ...opts, figures: await figureFiles(projectId) });
}
