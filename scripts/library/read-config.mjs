// Read config/agent, the document the agent functions consult on every call.
import { call } from './gcp.mjs';

const r = await call('GET', '/documents/config/agent');
if (!r.ok) { console.log(`config/agent: ${r.status} ${r.msg}`); process.exit(1); }
const f = (r.j && r.j.fields) || {};
const val = (v) => (v.booleanValue ?? v.integerValue ?? v.doubleValue ?? v.stringValue ?? v.timestampValue ?? Object.keys(v)[0]);
console.log('config/agent:', JSON.stringify(Object.fromEntries(Object.entries(f).map(([k, v]) => [k, val(v)]))));

const lib = await call('GET', '/documents/libraries/child-core-v1');
const lf = (lib.j && lib.j.fields) || {};
console.log('libraries/child-core-v1:', JSON.stringify(Object.fromEntries(Object.entries(lf).map(([k, v]) => [k, val(v)]))));
