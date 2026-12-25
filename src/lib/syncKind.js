const PATIENCE = 10 * 60_000;

/**
 * What to say about saving. Every change is on the device the moment it is made, so the sign says
 * "Saved" and stays still; going up to the account happens by itself and is not announced (phone
 * test, 25 Dec 2026: "saving banner continuously makes me anxious"). Only what the person has to
 * act on is shown as trouble: a full device, or an account copy that has failed for ten minutes.
 * kind: 'local' | 'saved' | 'offline' | 'error' | 'full'. Pure.
 */
export function syncKind({ account, cloud = {}, waiting = 0, online = true, trouble = null, now = Date.now() }) {
  if (trouble) return 'full';
  if (!account?.uid) return 'local';
  if (!online || cloud.offline) return 'offline';
  if (cloud.note || (cloud.error && now - (cloud.errorAt || now) > PATIENCE)) return 'error';
  return waiting || cloud.busy || !cloud.lastSync ? 'saved' : 'both';
}
