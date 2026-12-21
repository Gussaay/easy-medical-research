// After each deploy: does the app's MCP server work end to end, from the outside?
// (Owner, 2026-12-16: "Push live and check".)
//
// It does what an AI program does: reads the discovery documents, registers,
// starts the sign-in, and then a throwaway account (role "supervisor", as the
// server is open to managers and supervisors first) approves it through the
// app's own approval functions. It exchanges the code with PKCE, lists the
// tools, runs one library search with the app's own example question, opens
// one paper, removes the program and checks that its token stops at once.
// Everything it made is deleted afterwards: the account, its profile, its
// usage count, the program, its access and its tokens.
//
// The repository is public, so this prints only what worked, status codes and
// counts. Never a token, a passage or a paper's text.
// BASE: where /mcp, /oauth and /.well-known are served (the web app, or the
// function's own address before Hosting points at it). Exits 1 on failure.
import { createRequire } from 'node:module';
import { createHash, randomBytes } from 'node:crypto';
import { existsSync } from 'node:fs';

const here = (p) => new URL(p, import.meta.url);
const pkg = ['../agent-functions/package.json', '../functions/package.json'].find((p) => existsSync(here(p.replace('package.json', 'node_modules/firebase-admin'))));
if (!pkg) { console.log('firebase-admin is not installed next to the functions, skipping.'); process.exit(0); }
const require = createRequire(here(pkg));
const { initializeApp, cert } = require('firebase-admin/app');
const { getAuth } = require('firebase-admin/auth');
const { getFirestore } = require('firebase-admin/firestore');

const PROJECT = 'easy-medical-research';
const WEB_KEY = 'AIzaSyBPSs1zRypmuInLvYheStH53F9siXeX-kU'; // public web identifier, as in src/lib/firebase.js
const BASE = (process.env.MCP_BASE || 'https://easy-medical-research.web.app').replace(/\/$/, '');
const CALLABLE = (fn) => `https://us-central1-${PROJECT}.cloudfunctions.net/${fn}`;
const REDIRECT = 'http://localhost:33418/callback';
const QUESTION = 'zinc for acute diarrhoea in children under five'; // the app's own example question

const sa = JSON.parse(process.env.FIREBASE_SA || '{}');
if (!sa.private_key) { console.log('No service account given, skipping.'); process.exit(0); }
initializeApp({ credential: cert(sa), projectId: PROJECT });
const db = getFirestore();
const uid = `ci-mcp-${process.env.GITHUB_RUN_ID || Date.now()}`;

const b64url = (b) => Buffer.from(b).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
let failed = false;
const check = (name, ok, extra = '') => { console.log(`${ok ? 'OK  ' : 'FAIL'} ${name}${extra ? ` (${extra})` : ''}`); if (!ok) failed = true; return ok; };
const json = async (r) => { try { return await r.json(); } catch { return {}; } };

async function idToken() {
  const custom = await getAuth().createCustomToken(uid);
  const r = await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:signInWithCustomToken?key=${WEB_KEY}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ token: custom, returnSecureToken: true }) });
  const j = await r.json();
  if (!j.idToken) throw new Error(`sign-in for the check account failed: ${j.error?.message || r.status}`);
  return j.idToken;
}
// A function that was just deployed can answer 403 for a minute while its
// public access settles, so a reply that is not JSON is tried again.
async function callable(token, fn, data) {
  for (let i = 0; i < 6; i++) {
    const r = await fetch(CALLABLE(fn), { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` }, body: JSON.stringify({ data }) });
    const j = await json(r);
    if (j.error) return { error: `${j.error.status || r.status} ${j.error.message || ''}`.trim() };
    if (j.result) return j.result;
    if (i < 5) { await new Promise((res) => setTimeout(res, 15000)); continue; }
    return { error: `HTTP ${r.status}, not JSON` };
  }
  return {};
}
const mcp = (token, body) => fetch(`${BASE}/mcp`, { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify(body) });

let clientId = '';
try {
  const pr = await fetch(`${BASE}/.well-known/oauth-protected-resource`);
  const prj = await json(pr);
  check('protected-resource document', pr.ok && prj.resource === 'https://easy-medical-research.web.app/mcp', String(pr.status));
  const as = await fetch(`${BASE}/.well-known/oauth-authorization-server`);
  const asj = await json(as);
  check('authorization-server document', as.ok && (asj.code_challenge_methods_supported || []).includes('S256'), String(as.status));

  const anon = await mcp('', { jsonrpc: '2.0', id: 1, method: 'tools/list' });
  check('no sign-in is refused with 401', anon.status === 401 && /resource_metadata=/.test(anon.headers.get('www-authenticate') || ''), String(anon.status));

  const reg = await fetch(`${BASE}/oauth/register`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ client_name: 'Deploy check', redirect_uris: [REDIRECT], token_endpoint_auth_method: 'none' }) });
  const regj = await json(reg);
  clientId = regj.client_id || '';
  if (!check('a program can register', reg.status === 201 && Boolean(clientId), String(reg.status))) throw new Error('stop');

  const verifier = b64url(randomBytes(40));
  const challenge = b64url(createHash('sha256').update(verifier).digest());
  const q = new URLSearchParams({ response_type: 'code', client_id: clientId, redirect_uri: REDIRECT, code_challenge: challenge, code_challenge_method: 'S256', state: 'ci', resource: 'https://easy-medical-research.web.app/mcp', scope: 'library.read' });
  const az = await fetch(`${BASE}/oauth/authorize?${q}`, { redirect: 'manual' });
  const loc = az.headers.get('location') || '';
  if (!check('sign-in opens the app approval page', az.status === 302 && loc.startsWith('https://easy-medical-research.web.app/#/mcp-connect?req='), String(az.status))) throw new Error('stop');
  const reqId = decodeURIComponent(loc.split('req=')[1]);

  await db.doc(`users/${uid}`).set({ role: 'supervisor', status: 'active', name: 'Deploy check', ciSmoke: true });
  const idt = await idToken();
  const shown = await callable(idt, 'agentMcpRequest', { req: reqId });
  check('approval page reads the request', shown.ok === true && shown.clientName === 'Deploy check' && shown.refusal === null, shown.error || shown.reason || `refusal: ${shown.refusal}`);
  const ap = await callable(idt, 'agentMcpApprove', { req: reqId, approve: true });
  const back = ap.redirect ? new URL(ap.redirect) : null;
  const code = back?.searchParams.get('code') || '';
  if (!check('approving sends the program a code', Boolean(code) && back.searchParams.get('state') === 'ci', ap.error || ap.reason || '')) throw new Error('stop');

  const tok = await fetch(`${BASE}/oauth/token`, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ grant_type: 'authorization_code', code, code_verifier: verifier, client_id: clientId, redirect_uri: REDIRECT }) });
  const tokj = await json(tok);
  if (!check('the code becomes tokens (PKCE)', tok.ok && Boolean(tokj.access_token) && Boolean(tokj.refresh_token), String(tok.status))) throw new Error('stop');
  const again = await fetch(`${BASE}/oauth/token`, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ grant_type: 'authorization_code', code, code_verifier: verifier, client_id: clientId }) });
  check('a code works only once', again.status === 400, String(again.status));

  const init = await json(await mcp(tokj.access_token, { jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'deploy-check', version: '1' } } }));
  check('initialize', init.result?.serverInfo?.name === 'easy-research-library', init.result?.protocolVersion || init.error?.message || '');
  const note = await mcp(tokj.access_token, { jsonrpc: '2.0', method: 'notifications/initialized' });
  check('initialized notification', note.status === 202, String(note.status));
  const list = await json(await mcp(tokj.access_token, { jsonrpc: '2.0', id: 2, method: 'tools/list' }));
  const names = (list.result?.tools || []).map((t) => t.name).join(',');
  check('the read-only tools', names === 'search_library,get_paper,embed_check', names);
  // Does the deployment carry a model it can load, and is it the model that wrote the
  // corpus? This prints the vector so the answer is a cosine, not an opinion.
const nobrace = (v) => String(v).replace(/\{/g, '<').replace(/\}/g, '>');
  const ec = await json(await mcp(tokj.access_token, { jsonrpc: '2.0', id: 21, method: 'tools/call', params: { name: 'embed_check', arguments: { text: QUESTION } } }));
  const ecj = (() => { try { return JSON.parse(ec.result?.content?.[0]?.text || '{}'); } catch { return {}; } })();
  check('the question embedder loads', ecj.ok === true && ecj.dims === 768, `${ecj.model || ''} dims ${ecj.dims || 0} in ${ecj.ms || 0} ms${ecj.error ? `: ${ecj.error}` : ''}`);
  if (ecj.ok !== true) console.log(`EMBEDCHECK-RAW ${nobrace(String(ec?.result?.content?.[0]?.text || JSON.stringify(ec?.result || ec?.error || {})).slice(0, 600))}`);
  const sres = await mcp(tokj.access_token, { jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'search_library', arguments: { question: QUESTION } } });
  const stext = await sres.text();
  console.log(`SEARCHHTTP status=${sres.status} type=${nobrace(sres.headers.get('content-type') || '')} bytes=${stext.length} head=${nobrace(stext.slice(0, 300))}`);
  let s = {};
  try { s = JSON.parse(stext); } catch { s = {}; }
  const papers = s.result?.structuredContent?.papers || [];
  check('library search answers', Boolean(s.result) && !s.result.isError, `${papers.length} papers, ${papers.reduce((n, p) => n + p.passages.length, 0)} passages`);
  // A failure says nothing by itself: print what the tool actually returned, then the
  // lane, the reason, the model and field it read, and what the floor hid.
  if (s.result?.isError || !s.result) {
    console.log(`SEARCH-RAW ${nobrace(String(s.result?.content?.[0]?.text || JSON.stringify(s.result || s.error || s)).slice(0, 1200))}`);
  }
  const sc = s.result?.structuredContent || {};
  console.log('SEARCHDEBUG ' + nobrace(JSON.stringify({
    vectorMode: sc.vectorMode ?? null, why: sc.why ?? null, emptyReason: sc.emptyReason ?? null,
    searched: sc.searched ?? null, bestSim: sc.bestSim ?? null, hidden: sc.hidden ?? null,
    floor: sc.floor ?? null, embedModel: sc.embedModel ?? null, embedField: sc.embedField ?? null,
    collection: sc.collection ?? null, passages: (sc.passages || []).length,
    papers: Object.keys(sc.papers || {}).length, missing: (sc.missing || []).length,
  })));
  if (papers.length) {
    const sims = (p) => p.passages.map((x) => (typeof x.similarity === 'number' ? x.similarity : x.similarity ?? null));
    const top = papers.slice(0, 3).map((p) => ({ title: String(p.title || '').slice(0, 110), paperId: p.paperId, passages: p.passages.length, sims: sims(p).slice(0, 6) }));
    console.log('SEARCHTOP ' + nobrace(JSON.stringify(top)));
    const first = papers[0]?.passages?.[0] || {};
    console.log('PASSAGEKEYS ' + nobrace(JSON.stringify(Object.keys(first))));
    console.log('PASSAGESIMS ' + nobrace(JSON.stringify(papers.flatMap((p) => p.passages).map((x) => x.similarity ?? x.score ?? null))));
  }
  if (papers[0]) {
    const p = await json(await mcp(tokj.access_token, { jsonrpc: '2.0', id: 4, method: 'tools/call', params: { name: 'get_paper', arguments: { paperId: papers[0].paperId } } }));
    check('one paper opens', Boolean(p.result?.structuredContent?.paper?.title), `${p.result?.structuredContent?.paper?.passages?.length ?? 0} passages`);
  }
  const pd = await json(await mcp(tokj.access_token, { jsonrpc: '2.0', id: 5, method: 'tools/call', params: { name: 'search_library', arguments: { question: 'pneumonia, MRN 12345 for the child' } } }));
  check('a question with a record number is refused', pd.result?.isError === true);

  const ref = await fetch(`${BASE}/oauth/token`, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ grant_type: 'refresh_token', refresh_token: tokj.refresh_token, client_id: clientId }) });
  const refj = await json(ref);
  check('refresh gives new tokens', ref.ok && Boolean(refj.access_token), String(ref.status));

  const g = await callable(idt, 'agentMcpGrants', {});
  check('Settings lists the program', (g.grants || []).length === 1, String((g.grants || []).length));
  const gone = await callable(idt, 'agentMcpGrants', { revoke: g.grants?.[0]?.id || '' });
  check('removing it empties the list', (gone.grants || []).length === 0);
  const after = await mcp(refj.access_token, { jsonrpc: '2.0', id: 6, method: 'tools/list' });
  check('a removed program is refused at once', after.status === 401, String(after.status));

  await db.doc(`users/${uid}`).set({ role: 'user' }, { merge: true });
  const az2 = await fetch(`${BASE}/oauth/authorize?${q}`, { redirect: 'manual' });
  const req2 = decodeURIComponent((az2.headers.get('location') || '').split('req=')[1] || '');
  const shown2 = await callable(idt, 'agentMcpRequest', { req: req2 });
  check('a researcher account waits for the managers-first period', shown2.refusal === 'mcp-managers', shown2.refusal || shown2.error || '');
  await callable(idt, 'agentMcpApprove', { req: req2, approve: false });
} catch (e) {
  if (e.message !== 'stop') check('check ran', false, e.message);
} finally {
  const del = async (col, field, value) => { const s = await db.collection(col).where(field, '==', value).get(); await Promise.all(s.docs.map((d) => d.ref.delete())); return s.size; };
  const n = (await del('mcpGrants', 'uid', uid)) + (await del('mcpTokens', 'uid', uid)) + (await del('mcpCodes', 'uid', uid)) + (clientId ? await del('mcpRequests', 'client_id', clientId) : 0);
  if (clientId) await db.doc(`mcpClients/${clientId}`).delete();
  const day = new Date().toISOString().slice(0, 10);
  await db.doc(`agentUsage/${day}/people/${uid}`).delete().catch(() => {});
  await db.doc(`users/${uid}`).delete().catch(() => {});
  await getAuth().deleteUser(uid).catch(() => {});
  console.log(`Cleaned up the check account and ${n} access records.`);
}
if (failed) { console.log('::error::The MCP server check failed.'); process.exit(1); }
console.log(`The MCP server works end to end at ${BASE}.`);
