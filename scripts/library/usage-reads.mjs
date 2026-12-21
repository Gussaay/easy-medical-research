// Where did 188M document reads come from? Ask Cloud Monitoring for the operation counts
// rather than guessing from the code. This reads the metrics API only: it costs no
// Firestore reads, which is the whole point.
//
//   FIREBASE_SA=... node scripts/library/usage-reads.mjs
import { token } from './gcp.mjs';

const PROJECT = 'easy-medical-research';
const HOURS = Number(process.env.HOURS || 48);
const ALIGN = Number(process.env.ALIGN_SECONDS || 3600);
const METRICS = (process.env.METRICS || [
  'firestore.googleapis.com/document/read_count',
  'firestore.googleapis.com/document/read_ops_count',
  'firestore.googleapis.com/document/index/read_count',
].join(',')).split(',');

const end = new Date();
const start = new Date(end.getTime() - HOURS * 3600 * 1000);
const tok = await token();

for (const metric of METRICS) {
  const filter = `metric.type="${metric}"`;
  const params = new URLSearchParams({
    filter,
    'interval.startTime': start.toISOString(),
    'interval.endTime': end.toISOString(),
    'aggregation.alignmentPeriod': `${ALIGN}s`,
    'aggregation.perSeriesAligner': 'ALIGN_SUM',
    'aggregation.crossSeriesReducer': 'REDUCE_SUM',
    'aggregation.groupByFields': 'metric.label.type',
  });
  const r = await fetch(`https://monitoring.googleapis.com/v3/projects/${PROJECT}/timeSeries?${params}`, {
    headers: { authorization: `Bearer ${tok}` },
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) { console.log(`MONITORING ${metric} ${r.status} ${String(j.error?.message || JSON.stringify(j)).slice(0, 300)}`); continue; }
  const series = j.timeSeries || [];
  console.log(`METRIC ${metric} series=${series.length}`);
  for (const s of series) {
    const labels = Object.entries(s.metric?.labels || {}).map(([k, v]) => `${k}=${v}`).join(' ');
    const points = (s.points || []).map((p) => ({ t: p.interval?.endTime, v: Number(p.value?.int64Value ?? p.value?.doubleValue ?? 0) }));
    const total = points.reduce((n, p) => n + p.v, 0);
    console.log(`SERIES ${labels} total=${total}`);
    for (const p of points.filter((x) => x.v > 0)) console.log(`  ${p.t} ${p.v}`);
  }
}
