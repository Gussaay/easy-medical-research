// Expected normal-approximation precision under simple random sampling.
// FPC is appropriate only for sampling without replacement from a fixed population.
export function prevalencePlan({ p, margin, z = 1.96, dropout = 0, population = 0 }) {
  const N = Number(population || 0);
  if (!(Number.isFinite(p) && p > 0 && p < 1 && Number.isFinite(margin) && margin > 0 && margin < 1
    && Number.isFinite(z) && z > 0 && dropout >= 0 && dropout < 1
    && Number.isInteger(N) && N >= 0)) return null;
  const raw = z * z * p * (1 - p) / (margin * margin);
  const n = Math.ceil(N ? raw / (1 + (raw - 1) / N) : raw);
  const withDropout = Math.ceil(n / (1 - dropout));
  return { n, withDropout, flag: n * p < 10 || n * (1 - p) < 10 || p - margin <= 0 || p + margin >= 1,
    impossible: N > 0 && withDropout > N };
}
