// Chunk publication protocol. A generation stamp is an opaque numeric identifier;
// legacy clients still read the same {at, parts} pointer and numbered chunk IDs.
// The high range distinguishes versioned saves from legacy unnumbered pieces.
import { chunk, pieceId } from './syncmerge.js';

export const GENERATION_BASE = 2 ** 50;
const backupId = key => `${key}~backup`;
const allocId = key => `${key}~alloc`;
export const sameMeta = (a, b) => (!a || !b) ? !a && !b : a.at === b.at && (a.parts ?? 1) === (b.parts ?? 1);
const size = meta => meta?.parts ?? 1;
const retryError = () => Object.assign(new Error('The account copy is changing or incomplete. Your local work is kept for retry.'), { code: 'unavailable' });

export function readGeneration(io, key) { return readPointer(io, key, key); }
export function readPreviousGeneration(io, key) { return readPointer(io, key, backupId(key)); }

async function readPointer(io, key, pointer) {
  for (let attempt = 0; attempt < 3; attempt++) {
    const meta = await io.read(pointer);
    if (!meta) return { meta: null, at: null, value: null };
    if (!Number.isSafeInteger(meta.at) || !Number.isSafeInteger(size(meta)) || size(meta) < 1 || size(meta) > 10000) throw retryError();
    const readPieces = fn => Promise.all(Array.from({ length: size(meta) }, (_, i) => io.read(fn(i))));
    let pieces = await readPieces(i => pieceId(key, meta.at, i));
    // Never mix chunks or fall back to an obsolete legacy save for a new generation.
    if (meta.at < GENERATION_BASE && pieces.every(p => p == null)) pieces = await readPieces(i => `${key}~${i}`);
    if (!sameMeta(meta, await io.read(pointer)) || pieces.some(p => typeof p?.data !== 'string')) continue;
    try { const text = pieces.map(p => p.data).join(''); return { meta, at: meta.at, value: text ? JSON.parse(text) : null }; } catch { /* retry */ }
  }
  throw retryError();
}

export async function publishGeneration(io, key, expected, value, guard = async () => true) {
  const at = await io.transact(async tx => {
    const current = await tx.get(key);
    const alloc = await tx.get(allocId(key));
    if (!sameMeta(expected, current) || !await guard(tx)) return null;
    const next = Math.max(GENERATION_BASE, current?.at ?? 0, alloc?.at ?? 0) + 1024;
    if (!Number.isSafeInteger(next)) throw retryError();
    tx.set(allocId(key), { at: next });
    return next;
  });
  if (at == null) return null;
  const parts = chunk(JSON.stringify(value ?? null));
  for (let i = 0; i < parts.length; i++) await io.write(pieceId(key, at, i), { data: parts[i] });
  const result = await io.transact(async tx => {
    const current = await tx.get(key);
    const backup = await tx.get(backupId(key));
    if (!sameMeta(expected, current) || !await guard(tx)) return { ok: false };
    if (current) tx.set(backupId(key), { at: current.at, parts: size(current) });
    tx.set(key, { at, parts: parts.length });
    return { ok: true, retired: backup };
  });
  // Never delete a generation simply because a read observed a newer pointer.
  // A confirmed CAS rejection retires our own staged chunks; a confirmed publish
  // retires only the backup displaced atomically by that transaction. If a timed
  // out write might have succeeded, leave staged chunks for explicit cleanup.
  const retired = result.ok ? result.retired : { at, parts: parts.length };
  if (retired && retired.at !== expected?.at && (!result.ok || retired.at !== at)) {
    for (let i = 0; i < size(retired); i++) {
      await io.remove(pieceId(key, retired.at, i)).catch(() => {});
    }
  }
  return result.ok ? at : null;
}

// A confirmed deletion detaches current and previous pointers before removing
// chunks. Compare the authoritative projects list pointer in the same transaction.
export async function detachProjectGeneration(io, key, projectsMeta) {
  const result = await io.transact(async tx => {
    const projects = await tx.get('projects');
    const current = await tx.get(key);
    const backup = await tx.get(backupId(key));
    if (!sameMeta(projectsMeta, projects)) return null;
    tx.delete(key);
    tx.delete(backupId(key));
    return { current, backup };
  });
  if (!result) return false;
  for (const meta of [result.current, result.backup].filter(Boolean)) {
    for (let i = 0; i < size(meta); i++) {
      await io.remove(pieceId(key, meta.at, i));
      // Legacy chunks cannot be reused by new writers.
      if (meta.at < GENERATION_BASE) await io.remove(`${key}~${i}`);
    }
  }
  return true;
}
