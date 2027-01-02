// Save to device: native Documents/EasyResearch; web browser handoff.
// Every export uses the local activity ledger; it does not claim OS DownloadManager.
import { Capacitor } from '@capacitor/core';
import { tellSaved, keepFile, fileBlob } from './projectfiles.js';
import { beginExport, updateExport, endExport, exportScope, checkExportScope, rememberRetry, forgetRetry, ensureNotCancelled } from './exportActivity.js';

const FOLDER = 'EasyResearch';
const safeName = name => String(name || 'document').trim().replace(/[\\/:*?"<>|\x00-\x1f]/g, '_').replace(/^\.+/, '_').slice(0, 200) || 'document';

function blobToBase64(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(',')[1]);
    reader.onerror = reject;
    reader.readAsDataURL(blob);
  });
}

async function writeDownload(blob, name, row) {
  checkExportScope(row);
  if (!blob || !blob.size) throw new Error('The generated file is empty; nothing was downloaded.');
  if (Capacitor.isNativePlatform()) {
    const { Filesystem, Directory } = await import('@capacitor/filesystem');
    // Distinct directory per export, so a previous file/version never silently changes.
    const path = `${FOLDER}/${safeName(row.id)}/${name}`;
    const data = await blobToBase64(blob);
    checkExportScope(row);
    await Filesystem.writeFile({ path, data, directory: Directory.Documents, recursive: true });
    return { status: 'saved', path, message: `Saved to Documents/${path}` };
  }
  const url = URL.createObjectURL(blob);
  try {
    const a = document.createElement('a');
    a.href = url;
    a.download = name;
    a.click();
  } finally { setTimeout(() => URL.revokeObjectURL(url), 4000); }
  return { status: 'handed_off', message: `Download sent to browser: ${name}` };
}

/** One queue entry spans generation and actual device write/handoff. Optionally
 * retain the successful export as a versioned local project file. The producer
 * gets its exact scope and may throw if the source changed while generating. */
export async function exportDocument(filename, producer, { offer = true, projectId, artifact = '', version = '', retain = false, scope = exportScope(projectId), retryOf = '' } = {}) {
  const name = safeName(filename);
  const row = beginExport(name, scope, { artifact, version, retryOf });
  // Preserve the precise original scope, artifact and producer for an explicit retry.
  // A generated Blob itself is not persisted after failure.
  try {
    updateExport(row, { status: 'generating' });
    const blob = await producer(row);
    ensureNotCancelled(row);
    checkExportScope(row);
    updateExport(row, { status: 'writing', size: blob?.size || 0, type: blob?.type || '' });
    const result = await writeDownload(blob, name, row);
    if (!updateExport(row, result)) { endExport(row, result); return result.message; }
    let retainedId = '';
    let retentionError = '';
    if (retain && row.projectId) {
      try {
        checkExportScope(row);
        const entry = await keepFile(row.projectId, blob, name, { version: row.version, artifact: row.artifact, preserveVersion: true, expectedOwner: row.owner });
        retainedId = entry.id;
      } catch (e) { retentionError = e?.message || 'Project file could not be kept.'; }
    }
    endExport(row, { ...result, retainedId, retentionError, size: blob.size });
    // Retention failure doesn't turn a successful device export into a failed download.
    if (offer && !retainedId) { try { checkExportScope(row); tellSaved(blob, name, row); } catch { /* saved before scope switched */ } }
    forgetRetry(row);
    return result.message;
  } catch (e) {
    try { ensureNotCancelled(row); } catch (cancel) { e = cancel; }
    // If it already reached the device, a subsequent account switch need not turn it into
    // another user's error or expose it to them.
    endExport(row, { status: e?.name === 'AbortError' ? 'cancelled' : 'failed', error: String(e?.message || e).slice(0, 300) });
    if (e?.name !== 'AbortError') rememberRetry(row, () => exportDocument(name, producer, { offer, artifact, version, retain, scope, retryOf: row.id }));
    throw e;
  }
}

/** Older callers already generated a Blob, still record the real download. */
export function saveToDevice(blob, filename, opts = {}) {
  return exportDocument(filename, () => blob, opts);
}

// Actual native document opening, or a Blob URL in a browser. The browser may
// download formats it does not render, and the user can also use Share/Download.
export async function openExport(row) {
  checkExportScope(row);
  if (Capacitor.isNativePlatform() && row.path && row.status === 'saved') {
    const [{ Filesystem, Directory }, { FileOpener }] = await Promise.all([import('@capacitor/filesystem'), import('@capacitor-community/file-opener')]);
    const { uri } = await Filesystem.getUri({ path: row.path, directory: Directory.Documents });
    checkExportScope(row);
    await FileOpener.open({ filePath: uri, ...(row.type ? {contentType: row.type} : {}) });
    return;
  }
  const blob = row.retainedId ? await fileBlob(row.retainedId) : null;
  checkExportScope(row);
  if (!blob) throw new Error('There is no retained copy on this device. Open the file in your browser Downloads.');
  if (!previewableExport(row)) return saveToDevice(blob, row.name, { offer:false, projectId:row.projectId, artifact:row.artifact, version:row.version, scope:{owner:row.owner,projectId:row.projectId} });
  return openBlob(blob);
}

export const previewableExport = row => /^(application\/pdf|image\/(png|jpeg|gif|webp)|text\/plain)(;|$)/i.test(row?.type || '');

export function openBlob(blob) {
  // Never open active HTML/SVG/script content with this application's Blob origin.
  const supported = previewableExport(blob);
  const safeBlob = supported ? blob : new Blob([blob], { type: 'application/octet-stream' });
  const url = URL.createObjectURL(safeBlob);
  const a = document.createElement('a');
  a.href = url; a.target = '_blank'; a.rel = 'noopener noreferrer'; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}

export async function shareFile(blob, filename, title, { projectId, scope = exportScope(projectId) } = {}) {
  checkExportScope(scope);
  filename = safeName(filename);
  if (Capacitor.isNativePlatform()) {
    const { Filesystem, Directory } = await import('@capacitor/filesystem');
    const { Share } = await import('@capacitor/share');
    const path = `${FOLDER}/${filename}`;
    const data = await blobToBase64(blob);
    checkExportScope(scope);
    await Filesystem.writeFile({ path, data, directory: Directory.Cache, recursive: true });
    const { uri } = await Filesystem.getUri({ path, directory: Directory.Cache });
    checkExportScope(scope);
    await Share.share({ title, files: [uri] });
    return 'Shared';
  }
  checkExportScope(scope);
  const file = new File([blob], filename, { type: blob.type });
  if (navigator.canShare?.({ files: [file] })) {
    await navigator.share({ title, files: [file] });
    return 'Shared';
  }
  return saveToDevice(blob, filename, { scope });
}
