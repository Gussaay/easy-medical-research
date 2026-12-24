// Save to device: on Android (Capacitor) writes into
// Documents/EasyResearch so episodes survive in the phone's files;
// on web it is a normal download. Share uses the native sheet.
import { Capacitor } from '@capacitor/core';

import { tellSaved } from './projectfiles.js';

const FOLDER = 'EasyResearch';

function blobToBase64(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(',')[1]);
    reader.onerror = reject;
    reader.readAsDataURL(blob);
  });
}

/** offer: the app then offers to keep the same file in the project (SavedFile.jsx). */
export async function saveToDevice(blob, filename, { offer = true } = {}) {
  if (Capacitor.isNativePlatform()) {
    const { Filesystem, Directory } = await import('@capacitor/filesystem');
    const path = `${FOLDER}/${filename}`;
    await Filesystem.writeFile({
      path,
      data: await blobToBase64(blob),
      directory: Directory.Documents,
      recursive: true,
    });
    if (offer) tellSaved(blob, filename);
    return `Saved to Documents/${path}`;
  }
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
  if (offer) tellSaved(blob, filename);
  return `Downloaded ${filename}`;
}

export async function shareFile(blob, filename, title) {
  if (Capacitor.isNativePlatform()) {
    const { Filesystem, Directory } = await import('@capacitor/filesystem');
    const { Share } = await import('@capacitor/share');
    const path = `${FOLDER}/${filename}`;
    await Filesystem.writeFile({
      path,
      data: await blobToBase64(blob),
      directory: Directory.Cache,
      recursive: true,
    });
    const { uri } = await Filesystem.getUri({ path, directory: Directory.Cache });
    await Share.share({ title, files: [uri] });
    return 'Shared';
  }
  const file = new File([blob], filename, { type: blob.type });
  if (navigator.canShare?.({ files: [file] })) {
    await navigator.share({ title, files: [file] });
    return 'Shared';
  }
  return saveToDevice(blob, filename);
}
