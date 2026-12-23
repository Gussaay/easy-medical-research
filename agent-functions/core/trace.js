// Where a search spends its time and how it went: the course's Langfuse step, kept
// inside the counts this app already writes (agentUsage/{day}), so it adds no
// document writes and no outside service. Numbers only: no question, no answer, no
// passage text.
export const LATENCY_BUCKETS = [[1000, 'lat1s'], [3000, 'lat3s'], [10000, 'lat10s'], [Infinity, 'latSlow']];
export const STEPS = ['embed', 'retrieve', 'rerank', 'write'];

export function tracer(now = Date.now) {
  const t0 = now();
  const steps = {};
  return {
    /** Time one step; a step that throws is still timed. */
    async step(name, fn) {
      const s = now();
      try { return await fn(); } finally { steps[name] = (steps[name] || 0) + (now() - s); }
    },
    steps: () => ({ ...steps }),
    ms: () => now() - t0,
  };
}

export const latencyBucket = (ms) => LATENCY_BUCKETS.find(([top]) => ms < top)[1];

/** The counters one finished search adds to its day. */
export function searchCounts(tr, { cached = false, keywordOnly = false, shown = 0, cold = false, reranked = false } = {}) {
  const ms = tr.ms();
  const out = { timed: 1, msTotal: ms, [latencyBucket(ms)]: 1, shownPassages: shown };
  for (const [k, v] of Object.entries(tr.steps())) out[`ms_${k}`] = v;
  if (cached) out.searchCacheHits = 1;
  if (keywordOnly) out.keywordOnly = 1;
  if (cold) out.coldStarts = 1;
  if (reranked) out.reranked = 1;
  return out;
}
