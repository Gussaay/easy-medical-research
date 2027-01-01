// node scripts/route-smoke.mjs — renders the main pages with empty, null and
// older saved data and fails if any page stops with an error.
import { build } from 'esbuild';
import { pathToFileURL } from 'node:url';
import { join } from 'node:path';

import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
const cache = join(process.cwd(), 'node_modules', '.cache');
mkdirSync(cache, { recursive: true });
const dir = mkdtempSync(join(cache, 'route-smoke-'));
process.on('exit', () => rmSync(dir, { recursive: true, force: true }));
const outfile = join(dir, 'bundle.mjs');
await build({
  entryPoints: ['scripts/route-smoke.entry.jsx'], bundle: true, platform: 'node', format: 'esm', outfile,
  jsx: 'automatic', loader: { '.css': 'empty', '.png': 'dataurl', '.svg': 'dataurl', '.jpg': 'dataurl', '.woff2': 'empty', '.woff': 'empty' },
  define: { 'import.meta.env.DEV': 'false', 'import.meta.env.PROD': 'true', 'import.meta.env.MODE': '"production"', 'import.meta.env.BASE_URL': '"/"', 'import.meta.env': '{}' },
  external: ['firebase', 'firebase/*', '@capacitor/*', '@capgo/*', '@capacitor-community/*', 'pdfjs-dist', 'pdfjs-dist/*', 'kokoro-js', 'pptxgenjs', 'xlsx'],
  banner: { js: "import { createRequire as __cr } from 'module'; const require = __cr(import.meta.url);" },
  logLevel: 'error',
});

const mem = new Map();
globalThis.localStorage = {
  getItem: (k) => (mem.has(k) ? mem.get(k) : null), setItem: (k, v) => mem.set(k, String(v)), removeItem: (k) => mem.delete(k),
  clear: () => mem.clear(), key: (i) => [...mem.keys()][i] ?? null, get length() { return mem.size; },
};
Object.defineProperty(localStorage, 'keys', { enumerable: false, value: () => [...mem.keys()] });
globalThis.window ??= globalThis;
globalThis.location ??= { href: 'https://easy-medical-research.web.app/#/', hash: '#/', search: '', pathname: '/', origin: 'https://easy-medical-research.web.app', host: 'easy-medical-research.web.app' };
globalThis.addEventListener ??= () => {}; globalThis.removeEventListener ??= () => {};
const quiet = console.error; console.error = (m, ...r) => { if (typeof m === 'string' && m.startsWith('Warning:')) return; quiet(m, ...r); };
globalThis.navigator ??= { userAgent: 'node', onLine: true, language: 'en' };

const P = 'p1';
const KEYS = ['projects', 'library', 'settings', 'account', 'datasets', 'manuscripts', 'proposals', 'figures', 'checkRuns', 'trust', 'evidenceDecisions', 'thesisReferences', 'thesisChapters', 'thesisMeta', 'councilSessions', 'specificAims', 'teamRuns', 'supervisorFeedback', 'watches', 'cloud', 'syncState', 'activeProject', 'refs', 'submissions', `inserted:${P}`, `manuscript:${P}`, `review:${P}`];
const cases = {
  empty: {},
  'all null': Object.fromEntries(KEYS.map((k) => [k, null])),
  'objects where lists go': Object.fromEntries(KEYS.filter((k) => !['settings', 'account', 'cloud', 'syncState', 'activeProject', 'trust', `inserted:${P}`].includes(k)).map((k) => [k, { a: 1 }])),
  'older data': {
    projects: { 0: { id: P, title: 'Failure to thrive', kind: 'thesis' }, 1: null },
    library: [null, { id: 'r1' }, { id: 'r2', title: null, authors: null, year: null, projectIds: null, tags: null }],
    activeProject: P, datasets: [{ projectId: P, rows: null, columns: null }], manuscripts: [{ projectId: P, id: 'm1', text: null, sections: null }],
    checkRuns: [null], trust: null, [`inserted:${P}`]: null,
  },
  'project with null parts': {
    projects: [{ id: P, title: 'x', kind: 'thesis', steps: null, chapters: null, members: null, files: null, refIds: null, notes: null }],
    activeProject: P, library: [{ id: 'r1', projectIds: [P], authors: [], title: 'A' }],
  },
};
let bad = 0;
for (const [name, data] of Object.entries(cases)) {
  mem.clear();
  for (const [k, v] of Object.entries(data)) mem.set(`era:${k}`, JSON.stringify(v));
  // A fresh copy of the app for each case, so nothing is remembered from the case before.
  const { renderAll } = await import(`${pathToFileURL(outfile).href}?case=${encodeURIComponent(name)}`);
  for (const [url, err] of renderAll(P)) if (err) { bad++; console.log(`FAIL [${name}] ${url}: ${err}`); }
}
// Publishing is reachable by several addresses; each one must come up on the
// tab it names rather than falling through to another page.
const { renderPublishing, renderCourseFeatures, renderUxShell } = await import(pathToFileURL(outfile).href);
const tabCases = [
  ['/publishing', 'Journal finder'],
  ['/publishing?tab=journals', 'Journal finder'],
  ['/publishing?tab=manuscript', 'Submission pack'],
  ['/publishing?tab=tracker', 'Tracker'],
  ['/publishing/manuscript', 'Submission pack'],
  ['/publishing/tracker', 'Tracker'],
];
for (const [url, expected] of tabCases) {
  const { active, error } = renderPublishing(url);
  if (error) { bad++; console.log(`FAIL ${url}: ${error}`); continue; }
  if (active !== expected) { bad++; console.log(`FAIL ${url}: showing "${active}", expected "${expected}"`); }
}
const courseChecks=renderCourseFeatures();
for(const [name,ok] of Object.entries(courseChecks))if(!ok){bad++;console.log('FAIL course render: '+name);}
for(const [name,ok] of Object.entries(renderUxShell()))if(!ok){bad++;console.log('FAIL UX shell: '+name);}
// Two invented projects: stale session selection must not beat the URL on real tool routes.
mem.clear();
const alpha = {id:'a',name:'Alpha project',pathway:'develop'};
const beta = {id:'b',name:'Beta project',pathway:'develop'};
mem.set('era:projects',JSON.stringify([alpha,beta]));
mem.set('era:activeProject',JSON.stringify('a'));
mem.set('era:library',JSON.stringify([{id:'ra',title:'Alpha only publication',projectId:'a',authors:[]},{id:'rb',title:'Beta only publication',projectId:'b',authors:[]}]));
const session = new Map([['era:from','project:a'],['era:pick','a']]);
globalThis.sessionStorage = {getItem:k=>session.get(k)??null,setItem:(k,v)=>session.set(k,String(v)),removeItem:k=>session.delete(k)};
const reviewFixture={records:[],screen:{},oa:{},errors:{},bySource:{},sources:[],identified:0,duplicates:0,max:100,state:'ready',query:''};
mem.set('era:pipelines',JSON.stringify([{...reviewFixture,id:'ra',projectId:'a',topic:'Alpha review unique'},{...reviewFixture,id:'rb',projectId:'b',topic:'Beta review unique'}]));
mem.set('era:thesisChapters:a',JSON.stringify([{id:'a1',title:'AlphaOnly',body:'Alpha body '.repeat(40)}]));
mem.set('era:thesisChapters:b',JSON.stringify([{id:'b1',title:'BetaOnly',body:'Beta body '.repeat(40)}]));
const {renderProjectScope} = await import(`${pathToFileURL(outfile).href}?projectscope`);
const scopeCases=[
 ['/thesis?project=b', h=>h.includes('data-thesis-of="b"')&&!h.includes('AlphaOnly')],
 ['/check?project=b', h=>h.includes('BetaOnly')&&!h.includes('AlphaOnly')],
 ['/thesis?text=1', h=>h.includes('data-thesis-of=""')&&!h.includes('AlphaOnly')],
 ['/thesis?project=gone', h=>h.includes('data-project-unavailable')&&!h.includes('data-thesis-of=')],
 ['/check?project=gone', h=>h.includes('data-project-unavailable')&&!h.includes('AlphaOnly')],
 ['/library?project=b', h=>h.includes('aria-label="Tick Beta only publication"')&&!h.includes('aria-label="Tick Alpha only publication"')],
 ['/studies?project=b&review=ra', h=>h.includes('data-review-unavailable')&&!h.includes('Alpha review unique')],
 ['/studies?project=b&review=rb', h=>h.includes('Beta review unique')&&!h.includes('Alpha review unique')],
 ['/studies?text=1', h=>!h.includes('Alpha review unique')&&!h.includes('Beta review unique')],
];
for(const [url,ok] of scopeCases){try{const html=renderProjectScope(url);if(!ok(html)){bad++;console.log('FAIL project scope: '+url);}}catch(e){bad++;console.log('FAIL project scope: '+url+': '+e.message);}}
session.set('era:pick','gone');
if(!renderProjectScope('/thesis').includes('data-project-unavailable')) {bad++;console.log('FAIL project scope: stale picked project opened a writable route');}
console.log(bad ? `${bad} page renders stopped with an error` : 'all pages rendered with every kind of saved data, and every Publishing address opens its own tab');
process.exitCode = bad ? 1 : 0;
