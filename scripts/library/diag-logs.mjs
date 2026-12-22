// Read the research agent's recent error logs, so a 500 from agentSearch can be
// explained instead of guessed at.
import { token } from './gcp.mjs';

const since = new Date(Date.now() - Number(process.env.MINUTES || 30) * 60000).toISOString();
const body = {
  resourceNames: ['projects/easy-medical-research'],
  filter: `severity>=WARNING AND timestamp>="${since}"`,
  orderBy: 'timestamp desc',
  pageSize: 30,
};
const r = await fetch('https://logging.googleapis.com/v2/entries:list', {
  method: 'POST',
  headers: { authorization: `Bearer ${await token()}`, 'content-type': 'application/json' },
  body: JSON.stringify(body),
});
const j = await r.json();
if (!r.ok) { console.log(`logging ${r.status}: ${JSON.stringify(j).slice(0, 400)}`); process.exit(1); }
const entries = j.entries || [];
console.log(`${entries.length} error entries since ${since}`);
for (const e of entries) {
  const where = e.resource?.labels?.['service_name'] || e.resource?.labels?.['function_name'] || e.resource?.type || '';
  const msg = e.textPayload || (e.jsonPayload ? JSON.stringify(e.jsonPayload).slice(0, 600) : '');
  console.log(`--- ${e.timestamp} ${where} ${e.severity}`);
  console.log(String(msg).replace(/\s+/g, ' ').slice(0, 900));
}
