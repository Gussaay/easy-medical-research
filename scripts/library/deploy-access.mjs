// Read-only: which of the permissions a functions deploy needs does the CI
// service account have? Prints permission names only. Changes nothing.
// The owner gave the account these roles on 2026-12-13: Cloud Functions Admin,
// Cloud Run Admin, Cloud Build Editor, Artifact Registry Administrator, Service
// Account User, Secret Manager Admin, Service Usage Consumer, Firebase Extensions Viewer, then Service Usage Admin.
import { call, PROJECT } from './gcp.mjs';

const need = [
  'cloudfunctions.functions.create', 'cloudfunctions.functions.update', 'cloudfunctions.functions.get',
  'run.services.create', 'run.services.update', 'run.services.setIamPolicy',
  'cloudbuild.builds.create', 'artifactregistry.repositories.create',
  'iam.serviceAccounts.actAs', 'secretmanager.secrets.create', 'secretmanager.versions.add', 'secretmanager.secrets.setIamPolicy',
  'serviceusage.services.enable', 'firebaseextensions.instances.list',
];
const r = await call('POST', `https://cloudresourcemanager.googleapis.com/v1/projects/${PROJECT}:testIamPermissions`, { permissions: need });
if (!r.ok) { console.log(`could not check: ${r.status} ${r.msg}`); process.exit(0); }
const have = new Set(r.j.permissions || []);
console.log(JSON.stringify({ missing: need.filter((p) => !have.has(p)), have: [...have] }, null, 1));
