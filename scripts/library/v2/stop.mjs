// v2: the kill switch.
//
// agent/library-stop.json in the repo. Every long script re-reads it before
// each batch, so a run stops within one batch of the file appearing, keeps its
// checkpoint, writes a ledger line saying why, and exits 0. A stop is not a
// failure: the next run carries on from the checkpoint.
import { existsSync, readFileSync } from 'node:fs';

export const STOP_FILE = 'agent/library-stop.json';

export class Stopped extends Error {
  constructor(reason = 'kill switch') { super(`stopped: ${reason}`); this.name = 'Stopped'; this.reason = reason; }
}

/**
 * Is the kill switch on? Read fresh every time: a cached answer would defeat it.
 * Returns { stopped, reason }.
 */
export function stopRequested(file = process.env.LIBRARY_STOP_FILE || STOP_FILE) {
  if (!existsSync(file)) return { stopped: false, reason: '' };
  let reason = '';
  try { reason = String(JSON.parse(readFileSync(file, 'utf8'))?.reason || '').slice(0, 200); } catch { reason = 'file present, not readable as JSON'; }
  return { stopped: true, reason: reason || 'agent/library-stop.json is present' };
}

/** Throw Stopped when the switch is on. Call before each batch, inside the loop. */
export function checkStop(file) {
  const s = stopRequested(file);
  if (s.stopped) throw new Stopped(s.reason);
  return false;
}

/**
 * The body of a long loop, in one place: check the switch, run one batch,
 * record it. A Stopped thrown by checkStop is caught by the caller, which
 * writes its checkpoint and exits 0.
 */
export async function batchLoop({ items, size, onBatch, onStop }) {
  for (let i = 0; i < items.length; i += size) {
    try { checkStop(); } catch (e) { if (e instanceof Stopped) { await onStop?.(i); return { stopped: true, at: i }; } throw e; }
    await onBatch(items.slice(i, i + size), i);
  }
  return { stopped: false, at: items.length };
}
