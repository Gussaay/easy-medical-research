// Turn the app free AI tier (Tier 1) on or off in config/agent.
//   FIREBASE_SA=... FREE_ON=true node scripts/library/agent-switch.mjs
import { call, fsValue } from './gcp.mjs';

const freeOn = process.env.FREE_ON === 'true';
const fields = { freeOn: fsValue(freeOn), paidOn: fsValue(false), corpusVersion: fsValue(process.env.CORPUS || 'child-core-v1'), switchedAt: fsValue(new Date()) };
const mask = Object.keys(fields).map((f) => `updateMask.fieldPaths=${f}`).join('&');
const r = await call('PATCH', `/documents/config/agent?${mask}`, { fields });
console.log(r.ok ? `config/agent: freeOn ${freeOn}, paidOn false` : `failed: ${r.status} ${r.msg}`);
if (!r.ok) process.exit(1);
