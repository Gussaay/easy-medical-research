// Which state the originality check is in, decided in one place.
//
// A check in flight outranks a saved record: a report from an earlier run is not evidence that
// nothing is happening now. Tester on 1.0.175 pressed "Read the rest" on a project at 6 of 69 and
// the page did not change for ten seconds, because the thin panel after a partial check is itself
// a saved record, so testing for that first made the running state unreachable on every project
// that had ever been checked, which is every project that needs it.
export function originalityState({ saved = false, running = false, failure = false } = {}) {
  if (running) return 'running';
  if (saved) return 'done';
  if (failure) return 'stopped';
  return 'waiting';
}
