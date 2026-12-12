// Applies firestore.rules and switches on email sign-in, using the CI service account.
// Run in CI with FIREBASE_SA set to the service account JSON. Prints what worked and what needs a role.
import { createSign } from 'node:crypto'
import { readFileSync } from 'node:fs'

const PROJECT = 'easy-medical-research'
const sa = JSON.parse(process.env.FIREBASE_SA || '{}')
if (!sa.private_key) { console.log('No service account given, skipping.'); process.exit(0) }

const b64 = (s) => Buffer.from(s).toString('base64url')
async function token() {
  const now = Math.floor(Date.now() / 1000)
  const head = b64(JSON.stringify({ alg: 'RS256', typ: 'JWT' }))
  const body = b64(JSON.stringify({ iss: sa.client_email, scope: 'https://www.googleapis.com/auth/cloud-platform https://www.googleapis.com/auth/firebase', aud: 'https://oauth2.googleapis.com/token', iat: now, exp: now + 3600 }))
  const sig = createSign('RSA-SHA256').update(`${head}.${body}`).sign(sa.private_key, 'base64url')
  const r = await fetch('https://oauth2.googleapis.com/token', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: `${head}.${body}.${sig}` }) })
  const j = await r.json()
  if (!j.access_token) throw new Error('Could not get a token: ' + (j.error_description || j.error))
  return j.access_token
}
const T = await token()
async function call(method, url, body) {
  const r = await fetch(url, { method, headers: { authorization: `Bearer ${T}`, 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined })
  let j = {}; try { j = await r.json() } catch {}
  return { ok: r.ok, status: r.status, j, msg: j.error ? `${j.error.status || ''} ${j.error.message || ''}`.trim() : '' }
}
console.log('Service account:', sa.client_email)
let failed = false

// 1. Firestore database
const db = await call('GET', `https://firestore.googleapis.com/v1/projects/${PROJECT}/databases/(default)`)
console.log('Firestore database:', db.ok ? `exists (${db.j.type || ''} ${db.j.locationId || ''})` : `not readable: ${db.status} ${db.msg}`)

// 2. Security rules
const RULES = 'https://firebaserules.googleapis.com/v1'
const rs = await call('POST', `${RULES}/projects/${PROJECT}/rulesets`, { source: { files: [{ name: 'firestore.rules', content: readFileSync('firestore.rules', 'utf8') }] } })
if (!rs.ok) { failed = true; console.log('Rules: could not upload:', rs.status, rs.msg) }
else {
  const release = `projects/${PROJECT}/releases/cloud.firestore`
  let rel = await call('PATCH', `${RULES}/${release}`, { release: { name: release, rulesetName: rs.j.name } })
  if (rel.status === 404) rel = await call('POST', `${RULES}/projects/${PROJECT}/releases`, { name: release, rulesetName: rs.j.name })
  if (rel.ok) console.log('Rules: published', rs.j.name)
  else { failed = true; console.log('Rules: uploaded but not published:', rel.status, rel.msg) }
}

// 3. Email/password sign-in (only if Authentication has been started in the console)
const ID = `https://identitytoolkit.googleapis.com/admin/v2/projects/${PROJECT}/config`
const cfg = await call('GET', ID)
if (!cfg.ok) console.log('Sign-in: config not readable:', cfg.status, cfg.msg)
else if (cfg.j.signIn?.email?.enabled && cfg.j.signIn.email.passwordRequired) console.log('Sign-in: email/password already on')
else {
  const up = await call('PATCH', `${ID}?updateMask=signIn.email.enabled,signIn.email.passwordRequired`, { signIn: { email: { enabled: true, passwordRequired: true } } })
  console.log('Sign-in: email/password', up.ok ? 'switched on' : `not switched on: ${up.status} ${up.msg}`)
}

// 4. Is there an owner (super user) yet? The app needs sign-in now, and the
// admin page is run by the owner. Only says yes or no: this log is public.
const owner = await call('GET', `https://firestore.googleapis.com/v1/projects/${PROJECT}/databases/(default)/documents/config/owner`)
console.log('Owner:', owner.ok ? 'set' : owner.status === 404 ? 'not set yet. Sign in to the app and press "Make me the owner" in Settings.' : `could not check: ${owner.status} ${owner.msg}`)
if (failed) process.exit(1)
