// Runs the literature pipeline in the background: harvest from several
// databases, AI screening suggestions, legal open-access downloads and the
// review chapter. Each pipeline is saved after every step (store key
// 'pipelines', synced to the account); abstracts stay on this device
// ('pipelineAbs'), and so do the downloaded PDFs (as readable text, in the
// reading store) and free full texts.
import { ask, hasKey } from './ai.js';
import { getStore, setStore, uid } from './store.js';
import {
  harvestEuropePmc, harvestOpenAlex, harvestPubMed, harvestSemanticScholar, openCopyOf, europePmcFullText,
  searchEuropePmc, searchPubMed,
} from './sources.js';
import { parseImport } from './importers.js';
import { askJson, addPdfData, clearStop, docs, isStopped, itemOf, patchItem, pauseItem, readingTryNow, resolve, setReadingLive, useReadingLive } from './readingrunner.js';
import { citable, dedupe, reviewFromReply, reviewPrompt, reviewText, screenFromReply, screenPrompt } from './pipeline.js';
import { withMarkers } from './reading.js';
import { supportSentences } from './cite.js';
import { savePaperForProject } from './evidenceWorkspace.js';
import { dropWork } from './useReview.js';

export { useReadingLive as usePipelineLive, readingTryNow as pipelineTryNow };

const language = () => ((getStore('settings', {}) || {}).lang === 'ar' ? 'Arabic' : 'English');

// ---------- saved pipelines ----------

export const pipelines = () => getStore('pipelines', []) || [];
export const pipelineOf = (id) => pipelines().find((x) => x.id === id) || null;
function save(p) {
  const next = { ...p, updatedAt: Date.now() };
  const list = pipelines();
  setStore('pipelines', list.some((x) => x.id === p.id) ? list.map((x) => (x.id === p.id ? next : x)) : [next, ...list]);
  return next;
}
export function patchPipeline(id, fn) {
  const p = pipelineOf(id);
  return p ? save(fn(p)) : null;
}
export function removePipeline(id) {
  pauseItem(id);
  setStore('pipelines', pipelines().filter((x) => x.id !== id));
  const abs = { ...(getStore('pipelineAbs', {}) || {}) };
  delete abs[id];
  setStore('pipelineAbs', abs);
  dropWork([id]);
}
export const abstractsOf = (id) => (getStore('pipelineAbs', {}) || {})[id] || {};
function setAbstracts(id, value) {
  setStore('pipelineAbs', { ...(getStore('pipelineAbs', {}) || {}), [id]: value });
}

export function newPipeline({ topic, query, sources, max, arabicQuery, include, exclude, projectId = null }) {
  return save({
    id: uid(), projectId, topic, query, sources, max, arabicQuery: arabicQuery || '', include: include || '', exclude: exclude || '',
    records: [], bySource: {}, identified: 0, duplicates: 0, screen: {}, oa: {}, errors: {}, state: 'harvesting', createdAt: Date.now(),
  });
}

const running = new Set();
async function once(key, fn) {
  if (running.has(key)) return;
  running.add(key);
  clearStop(key.split(':')[0]);
  try { await fn(); } finally { running.delete(key); setReadingLive(key.split(':')[0], null); }
}
export const pausePipeline = (id) => pauseItem(id);

// ---------- 1. harvest ----------

/** Suggests Arabic search words for a topic. */
export async function arabicWords(topic) {
  const out = await ask(`Give 3 to 6 short Arabic search terms a researcher would type into an Arabic journal database to find studies on: ${topic}
Use the standard Arabic medical terms (as used in Arab journals). Reply with the terms only, separated by " OR ", no explanation.`);
  return out.replace(/["\n]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 300);
}

const HARVEST = {
  pubmed: (p, max, on) => harvestPubMed(p.query, max, on),
  europepmc: (p, max, on) => harvestEuropePmc(p.query, max, on),
  openalex: (p, max, on) => harvestOpenAlex(p.query, max, on),
  s2: (p, max, on) => harvestSemanticScholar(p.query, max, on),
  pubmed_ar: (p, max, on) => harvestPubMed(`(${p.query}) AND arabic[la]`, max, on),
  europepmc_ar: (p, max, on) => harvestEuropePmc(`(${p.query}) AND LANG:"ara"`, max, on),
  openalex_ar: async (p, max, on) => {
    const a = p.arabicQuery ? await harvestOpenAlex(p.arabicQuery.replace(/\s+OR\s+/g, ' | '), Math.ceil(max / 2), on, { filter: 'language:ar' }) : { records: [] };
    const b = await harvestOpenAlex(p.query, max - a.records.length, (n, t) => on(a.records.length + n, t), { filter: 'language:ar' });
    return { records: [...a.records, ...b.records], total: (a.total || 0) + (b.total || 0), error: a.error || b.error };
  },
};

export function runHarvest(id) {
  return once(`${id}:harvest`, async () => {
    clearStop(id);
    let p = patchPipeline(id, (x) => ({ ...x, state: 'harvesting', errors: {} }));
    if (!p) return;
    const counts = {};
    const show = () => setReadingLive(id, { step: `harvest:${Object.entries(counts).map(([k, v]) => `${k}=${v}`).join(',')}`, counts: { ...counts }, wait: null });
    const results = await Promise.all(p.sources.map(async (src) => {
      counts[src] = 0;
      show();
      const fn = HARVEST[src];
      if (!fn) return [src, { records: [] }];
      // A stop ends each source at its next page, keeping what it has found.
      const out = await fn(p, p.max, (n) => { if (isStopped(id)) throw new Error('stopped'); counts[src] = n; show(); });
      counts[src] = out.records.length;
      show();
      return [src, out];
    }));
    const lists = Object.fromEntries(results.map(([src, out]) => [src, out.records]));
    const errors = Object.fromEntries(results.filter(([, out]) => out.error).map(([src, out]) => [src, out.error]));
    const totals = Object.fromEntries(results.map(([src, out]) => [src, out.total || out.records.length]));
    const merged = dedupe(lists);
    setAbstracts(id, merged.abstracts);
    p = patchPipeline(id, (x) => ({
      ...x, records: merged.records, bySource: merged.bySource, identified: merged.identified, duplicates: merged.duplicates,
      totals, errors, screen: {}, oa: {}, review: null, state: 'harvested', harvestedAt: Date.now(),
    }));
  });
}

/** Adds records exported from another database (RIS or BibTeX), merged without duplicates. */
export function importInto(id, text) {
  const list = parseImport(text);
  if (!list.length) return 0;
  const p = pipelineOf(id);
  const before = p.records.length;
  const merged = dedupe({ import: list }, { records: p.records, abstracts: abstractsOf(id), bySource: p.bySource, identified: p.identified });
  setAbstracts(id, merged.abstracts);
  patchPipeline(id, (x) => ({ ...x, records: merged.records, bySource: merged.bySource, identified: merged.identified, duplicates: merged.duplicates }));
  return { added: merged.records.length - before, read: list.length };
}

// ---------- 2. screening ----------

export function runScreen(id) {
  return once(`${id}:screen`, async () => {
    if (!hasKey()) return;
    let p = patchPipeline(id, (x) => ({ ...x, screening: 'working', screenError: '' }));
    const abstracts = abstractsOf(id);
    try {
      for (;;) {
        if (isStopped(id)) break;
        p = pipelineOf(id);
        if (!p) return;
        const todo = p.records.filter((r) => !p.screen[r.id]?.ai);
        if (!todo.length) break;
        const batch = todo.slice(0, 20);
        const done = p.records.length - todo.length;
        const reply = await askJson(id, (scale) => screenPrompt({
          topic: p.topic, include: p.include, exclude: p.exclude, records: batch, abstracts, language: language(),
          abstractLimit: Math.round(1400 * scale),
        }), `screen:${done + 1}:${p.records.length}`);
        const got = screenFromReply(reply, batch);
        p = patchPipeline(id, (x) => {
          const screen = { ...x.screen };
          for (const [rid, s] of Object.entries(got)) screen[rid] = { ...(screen[rid] || {}), ai: s.ai, aiReason: s.reason };
          return { ...x, screen };
        });
      }
      patchPipeline(id, (x) => ({ ...x, screening: isStopped(id) ? 'paused' : 'done' }));
    } catch (e) {
      patchPipeline(id, (x) => ({ ...x, screening: e.message === 'stopped' ? 'paused' : 'error', screenError: e.message === 'stopped' ? '' : (e?.message || String(e)) }));
    }
  });
}

/** The researcher's own decision on one record (null clears it). */
export function decide(id, rid, decision, reason) {
  patchPipeline(id, (x) => {
    const s = { ...(x.screen[rid] || {}) };
    if (decision) { s.decision = decision; s.reason = reason ?? s.aiReason ?? ''; s.at = Date.now(); } else { delete s.decision; delete s.reason; delete s.at; }
    return { ...x, screen: { ...x.screen, [rid]: s } };
  });
}
/** Accepts every include or exclude suggestion that has no decision yet ("unsure" stays for the researcher). */
export function acceptSuggestions(id) {
  patchPipeline(id, (x) => {
    const screen = { ...x.screen };
    for (const [rid, s] of Object.entries(screen)) if (!s.decision && (s.ai === 'include' || s.ai === 'exclude')) screen[rid] = { ...s, decision: s.ai, reason: s.aiReason || '', at: Date.now() };
    return { ...x, screen };
  });
}
/** Exclusion after reading the full text, with its reason (null puts it back). */
export function fullTextDecision(id, rid, exclude, reason = '') {
  patchPipeline(id, (x) => {
    const s = { ...(x.screen[rid] || {}) };
    if (exclude) { s.fullText = 'exclude'; s.fullReason = reason; } else { delete s.fullText; delete s.fullReason; }
    return { ...x, screen: { ...x.screen, [rid]: s } };
  });
}

/** You have the full text and read it, wherever it came from: it counts as retrieved. */
export function fullTextRead(id, rid, yes) {
  patchPipeline(id, (x) => {
    const s = { ...(x.screen[rid] || {}) };
    if (yes) s.fullText = 'read'; else delete s.fullText;
    return { ...x, screen: { ...x.screen, [rid]: s } };
  });
}

/** A review started from an export alone, with no database searched by the app. */
export function reviewFromExport({ topic, text, projectId = null }) {
  if (!parseImport(text).length) return null;
  const p = newPipeline({ topic, query: '', sources: [], max: 0, projectId });
  const out = importInto(p.id, text);
  patchPipeline(p.id, (x) => ({ ...x, state: 'harvested', harvestedAt: Date.now() }));
  return { id: p.id, ...out };
}

export const included = (p) => p.records.filter((r) => p.screen[r.id]?.decision === 'include');
export const kept = (p) => included(p).filter((r) => p.screen[r.id]?.fullText !== 'exclude');

// ---------- 3. open-access PDFs ----------

/** The PDFs downloaded while the app is open, for the ZIP (bytes are not kept after it closes). */
export const sessionPdfs = new Map();

async function fetchPdf(url) {
  const cap = typeof window !== 'undefined' ? window.Capacitor : null;
  if (cap?.isNativePlatform?.()) {
    const { CapacitorHttp } = await import('@capacitor/core');
    const res = await CapacitorHttp.request({ url, method: 'GET', responseType: 'blob', connectTimeout: 20000, readTimeout: 40000 });
    if (res.status < 200 || res.status >= 300) throw new Error(`HTTP ${res.status}`);
    const bin = atob(String(res.data || ''));
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i += 1) bytes[i] = bin.charCodeAt(i);
    return bytes;
  }
  const res = await fetch(url, { redirect: 'follow' });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return new Uint8Array(await res.arrayBuffer());
}
const isPdf = (b) => b && b.length > 1000 && b[0] === 0x25 && b[1] === 0x50 && b[2] === 0x44 && b[3] === 0x46;
const safeName = (r) => `${(r.authors[0]?.family || 'paper').replace(/[^\p{L}\p{N}]+/gu, '')}_${r.year || ''}_${String(r.title).replace(/[^\p{L}\p{N}]+/gu, '_').slice(0, 50)}.pdf`;

/**
 * For every included paper: finds a legal open copy (OpenAlex's open
 * location, Semantic Scholar's open PDF, or Europe PMC's open-access
 * subset), downloads the PDF where the publisher allows it, and keeps its
 * text on the device. Status per paper: pdf, text (open full text read
 * from Europe PMC), link (an open copy exists but could not be downloaded
 * here, so it opens in the browser), none (no open copy), error.
 */
export function runDownloads(id) {
  return once(`${id}:oa`, async () => {
    let p = patchPipeline(id, (x) => ({ ...x, downloading: 'working' }));
    const list = kept(p).filter((r) => !['pdf', 'text', 'none'].includes(p.oa[r.id]?.status));
    let n = 0;
    for (const r of list) {
      if (isStopped(id)) break;
      n += 1;
      setReadingLive(id, { step: `oa:${n}:${list.length}`, wait: null });
      let entry = { status: 'none', at: Date.now() };
      try {
        const where = r.oaPdf ? { pdf: r.oaPdf, page: r.oaUrl, pmcid: r.pmcid } : await openCopyOf(r);
        const pmcid = where?.pmcid || r.pmcid;
        if (where?.pdf) {
          try {
            const bytes = await fetchPdf(where.pdf);
            if (!isPdf(bytes)) throw new Error('not a PDF');
            const name = safeName(r);
            const doc = await addPdfData(bytes, name, { pipeline: id, record: r.id, year: r.year });
            sessionPdfs.set(`${id}:${r.id}`, { name, bytes });
            entry = { status: 'pdf', docId: doc.id, url: where.pdf, at: Date.now() };
          } catch { entry = { status: 'link', url: where.pdf, at: Date.now() }; }
        }
        if (entry.status !== 'pdf' && (r.pmid || r.doi)) {
          const full = await europePmcFullText({ pmid: r.pmid, doi: r.doi }).catch(() => null);
          if (full) {
            const texts = { ...(getStore('readingText', {}) || {}) };
            texts[`pl:${r.id}`] = { text: full.slice(0, 60000), kind: 'full', at: Date.now() };
            setStore('readingText', texts);
            entry = { ...entry, status: 'text', url: entry.url || (pmcid ? `https://europepmc.org/article/PMC/${pmcid}` : '') };
          }
        }
        if (entry.status === 'none' && (where?.page || where?.pdf)) entry = { status: 'link', url: where.pdf || where.page, at: Date.now() };
      } catch (e) {
        entry = { status: 'error', error: e?.message || String(e), at: Date.now() };
      }
      p = patchPipeline(id, (x) => ({ ...x, oa: { ...x.oa, [r.id]: entry } }));
      if (!p) return;
    }
    patchPipeline(id, (x) => ({ ...x, downloading: isStopped(id) ? 'paused' : 'done' }));
  });
}

/** A PDF the researcher adds by hand for a paper with no downloadable copy. */
export async function attachPdf(id, rid, file) {
  const doc = await addPdfData(await file.arrayBuffer(), file.name, { pipeline: id, record: rid });
  patchPipeline(id, (x) => ({ ...x, oa: { ...x.oa, [rid]: { status: 'pdf', docId: doc.id, own: true, at: Date.now() } } }));
}

/** A ZIP of the PDFs downloaded in this session. */
export async function pdfZip(id) {
  const { zipSync } = await import('fflate');
  const files = {};
  for (const [k, v] of sessionPdfs) if (k.startsWith(`${id}:`)) files[v.name] = v.bytes;
  if (!Object.keys(files).length) return null;
  return new Blob([zipSync(files, { level: 0 })], { type: 'application/zip' });
}

/** Adds the kept papers to the Library (in a folder), skipping ones already there. */
export function addToLibrary(id, projectId = null) {
  const p=pipelineOf(id);
  if(!p)return {added:0,ids:[]};
  if(p.projectId&&projectId!==p.projectId)throw Error('This review belongs to another project.');
  if(projectId&&!getStore('projects',[]).some(x=>x.id===projectId))throw Error('This project is no longer available.');
  const abstracts=abstractsOf(id);
  let library=getStore('library',[])||[];
  const texts={...getStore('readingText',{})},ids=[];
  let added=0,textChanged=false;
  for(const r of kept(p)){
    const paper={id:uid(),title:r.title,authors:r.authors,year:r.year,journal:r.journal,volume:r.volume,issue:r.issue,pages:r.pages,
      doi:r.doi,pmid:r.pmid,abstract:abstracts[r.id]||'',url:r.doi?`https://doi.org/${r.doi}`:r.pmid?`https://pubmed.ncbi.nlm.nih.gov/${r.pmid}/`:'',source:'Studies'};
    const result=savePaperForProject(paper,projectId,library,uid);
    library=result.library;ids.push(result.paper.id);if(result.inserted)added+=1;
    const full=p.oa?.[r.id]?.status==='text'?texts[`pl:${r.id}`]:null;
    if(full?.kind==='full'&&full.text&&!texts['lib:'+result.paper.id]){texts['lib:'+result.paper.id]=full;textChanged=true;}
  }
  if(added)setStore('library',library);
  if(textChanged)setStore('readingText',texts);
  return {added,ids:[...new Set(ids)]};
}

// ---------- 4. the review, from the kept papers only ----------

/** What the AI reads for each paper: the PDF's pages, the open full text, or the abstract. */
function sourcesFor(p, records, perPaper, abstracts) {
  const allDocs = docs();
  const texts = getStore('readingText', {}) || {};
  return records.map((r) => {
    const first = r.authors[0]?.family || '';
    const cite = `${first}${r.authors.length > 1 ? ' et al.' : ''}, ${r.year || 'n.d.'}`;
    const o = p.oa?.[r.id];
    const doc = o?.status === 'pdf' ? allDocs.find((d) => d.id === o.docId) : null;
    if (doc) {
      const pages = [];
      let used = 0;
      for (const pg of doc.pages) { if (used >= perPaper) break; const piece = pg.slice(0, perPaper - used); pages.push(piece); used += piece.length; }
      return { key: r.id, cite, title: r.title, pages, text: withMarkers(pages), record: r, kind: 'pdf' };
    }
    const full = o?.status === 'text' ? texts[`pl:${r.id}`]?.text || '' : '';
    const text = [abstracts[r.id] || '', full].filter(Boolean).join('\n\n').slice(0, perPaper);
    return { key: r.id, cite, title: r.title, pages: [text], text, record: r, kind: full ? 'full' : 'abstract' };
  }).filter((s) => s.text.split(/\s+/).length > 30);
}

async function writeReview(liveId, { topic, sources: build, words, kind, onSources = () => {}, maxAttempts = 6 }) {
  let used = [];
  const reply = await askJson(liveId, (scale) => {
    used = build(scale);
    onSources(used);
    return reviewPrompt({ topic, sources: used, language: language(), words, kind });
  }, 'review', { maxAttempts });
  const review = reviewFromReply(reply, used);
  const out = reviewText(review, used);
  const sentences = review.sections.flatMap((s) => s.sentences);
  return {
    ...out,
    sections: review.sections,
    papers: used.length,
    checked: sentences.filter((s) => s.supported).length,
    unsupported: sentences.filter((s) => s.needs && !s.supported).length,
  };
}

export function runReview(id, { words = 900, max = 30 } = {}) {
  return once(`${id}:review`, async () => {
    if (!hasKey()) return;
    patchPipeline(id, (x) => ({ ...x, reviewing: 'working', reviewError: '' }));
    try {
      const p = pipelineOf(id);
      const abstracts = abstractsOf(id);
      const rank = { pdf: 0, text: 1 };
      const pool = kept(p).filter(citable).sort((a, b) => (rank[p.oa[a.id]?.status] ?? 2) - (rank[p.oa[b.id]?.status] ?? 2) || (b.year || 0) - (a.year || 0)).slice(0, max);
      if (!pool.length) throw new Error('nothing-kept');
      const out = await writeReview(id, { topic: p.topic, words, kind: 'chapter', sources: (scale) => sourcesFor(p, pool, Math.round(3500 * scale), abstracts) });
      patchPipeline(id, (x) => ({
        ...x, reviewing: 'done',
        review: { text: out.text, refLines: out.refLines, dropped: out.dropped, papers: out.papers, checked: out.checked, unsupported: out.unsupported, at: Date.now() },
      }));
    } catch (e) {
      patchPipeline(id, (x) => ({ ...x, reviewing: e.message === 'stopped' ? 'paused' : 'error', reviewError: e.message === 'stopped' ? '' : (e?.message || String(e)) }));
    }
  });
}

/** On start-up, carry on with any harvest-free step that was still running. */
export function resumePipelines() {
  if (!hasKey()) return;
  for (const p of pipelines()) {
    if (p.screening === 'working') runScreen(p.id);
    if (p.downloading === 'working') runDownloads(p.id);
  }
}

// ---------- the proposal's literature review ----------

/**
 * Drafts a proposal's literature review only from real papers found on
 * PubMed and Europe PMC by its title. Papers with no DOI or PubMed ID are
 * rejected; every sentence names its paper and the words it rests on are
 * checked in that paper's abstract; sentences whose words are not found
 * are left out. Returns { text, refLines, references, found, rejected, papers, dropped }.
 */
export async function proposalReview({ liveId, title, words = 800, onStep = () => {}, onProgress = () => {}, papers = null }) {
  clearStop(liveId);
  if (papers) return reviewOfPapers({ liveId, title, words, onStep, onProgress, papers });
  onStep('search');
  const [pm, ep] = await Promise.all([
    searchPubMed(title, 25).catch(() => []),
    searchEuropePmc(title, 25).catch(() => []),
  ]);
  const merged = dedupe({ pubmed: pm, europepmc: ep });
  const withIds = merged.records.filter(citable);
  const rejected = merged.records.length - withIds.length;
  const usable = withIds.filter((r) => String(merged.abstracts[r.id] || '').split(/\s+/).length > 40).slice(0, 20);
  if (!usable.length) throw new Error('no-papers');
  onStep('write');
  const p = { oa: {} };
  try {
    const out = await writeReview(liveId, { topic: title, words, kind: 'proposal', sources: (scale) => sourcesFor(p, usable, Math.round(2500 * scale), merged.abstracts) });
    return { ...out, found: merged.records.length, rejected };
  } finally {
    setReadingLive(liveId, null);
  }
}

/** The same review from the papers a person kept for the proposal, with the same check of every sentence. */
async function reviewOfPapers({ liveId, title, words, onStep, onProgress, papers }) {
  const valid = r => !r.retracted && citable(r) && String(r.abstract || '').trim().split(/\s+/).length > 40;
  const usable = papers.filter(valid).slice(0, 20).map((r) => ({ ...r, authors: r.authors || [] }));
  const rows = papers.map(p => ({ id:p.id, title:p.title, year:p.year, doi:p.doi||'', pmid:p.pmid||'', snippet:valid(p)?supportSentences(p.abstract,title,1,2).join(' ').slice(0,600):'', status:usable.some(r=>r.id===p.id)?'abstract-ready':p.retracted?'retracted':!citable(p)?'missing-identifier':!valid(p)?'no-abstract':'limit' }));
  const report=(stage,current='',done=0)=>onProgress({stage,current,done,total:rows.length,papers:rows.map(r=>({...r}))});
  report('prepare');
  if (!usable.length) { setReadingLive(liveId,null); throw new Error('no-papers'); }
  const abstracts = Object.fromEntries(usable.map((r) => [r.id, r.abstract]));
  onStep('write');
  try {
    const out = await writeReview(liveId, { topic: title, words, kind: 'proposal', maxAttempts: 2, sources: (scale) => sourcesFor({ oa: {} }, usable, Math.round(2500 * scale), abstracts),
      onSources(used) {
        for(const r of rows) if(usable.some(p=>p.id===r.id))r.status=used.some(p=>p.key===r.id)?'submitted':'not-submitted';
        report('draft', ''); // submitted is not proof the model has read a source
      } });
    const cited = new Set(out.sections.flatMap(s=>s.sentences.flatMap(s=>s.cites.filter(c=>c.check==='found').map(c=>c.key))));
    const sent = rows.filter(r=>r.status==='submitted');
    for(const r of sent)r.status=cited.has(r.id)?'quote-verified':'no-quote-used';
    report('draft-ready','',rows.length);
    if(!out.text.trim() || !out.checked)throw new Error('No source-backed draft was returned. Review the source list, keep your previous draft, and retry.');
    return { ...out, found: papers.length, rejected: papers.length - usable.length, paperStatus: rows };
  } catch(error) {
    for(const r of rows)if(r.status==='submitted')r.status='generation-failed';
    report('failed','',rows.filter(r=>r.status!=='submitted').length);
    throw error;
  } finally {
    setReadingLive(liveId, null);
  }
}

// ---------- the review chapter from an extraction table ----------

/** The reference details of a paper in a table: the Library entry, or the pipeline record a downloaded PDF came from. */
function recordFor(key, source) {
  if (key.startsWith('lib:')) {
    const p = (getStore('library', []) || []).find((x) => x.id === key.slice(4));
    if (p) return p;
  }
  if (key.startsWith('doc:')) {
    const d = docs().find((x) => x.id === key.slice(4));
    const r = d?.pipeline ? pipelineOf(d.pipeline)?.records?.find((x) => x.id === d.record) : null;
    if (r) return r;
  }
  return { title: source.title || source.cite, authors: [], year: source.year || '', doi: source.doi || '' };
}

/**
 * Writes the review chapter from the papers in an extraction table, with the
 * same claim-to-source check as the pipeline's chapter. Papers the table
 * marked as not answering the question are left out. Saved on the table.
 */
export function runTableReview(tableId, { words = 900 } = {}) {
  const liveId = `${tableId}:review`;
  return once(liveId, async () => {
    if (!hasKey()) return;
    clearStop(liveId);
    patchItem(tableId, (x) => ({ ...x, reviewing: 'working', reviewError: '' }));
    try {
      const t = itemOf(tableId);
      const keys = (t?.rows || []).filter((r) => r.rel !== 'no' && r.read !== false).map((r) => r.key);
      const papers = keys.map((k) => { const s = resolve(k); return s && s.kind !== 'none' ? { key: k, s } : null; }).filter(Boolean).slice(0, 30);
      if (!papers.length) throw new Error('nothing-kept');
      const build = (scale) => {
        const per = Math.round(3500 * scale);
        return papers.map(({ key, s }) => {
          const pages = [];
          let used = 0;
          for (const pg of s.pages || []) { if (used >= per) break; const piece = String(pg).slice(0, per - used); pages.push(piece); used += piece.length; }
          const text = s.kind === 'pdf' ? withMarkers(pages) : pages.join('\n');
          return { key, cite: s.cite, title: s.title, pages, text, record: recordFor(key, s), kind: s.kind };
        }).filter((x) => x.text.split(/\s+/).length > 30);
      };
      const out = await writeReview(liveId, { topic: t.question, words, kind: 'chapter', sources: build });
      patchItem(tableId, (x) => ({
        ...x, reviewing: 'done',
        review: { text: out.text, refLines: out.refLines, dropped: out.dropped, papers: out.papers, checked: out.checked, unsupported: out.unsupported, at: Date.now() },
      }));
    } catch (e) {
      const stopped = e.message === 'stopped';
      patchItem(tableId, (x) => ({ ...x, reviewing: stopped ? 'paused' : 'error', reviewError: stopped ? '' : (e?.message || String(e)) }));
    } finally {
      setReadingLive(liveId, null);
    }
  });
}
export const stopTableReview = (tableId) => pauseItem(`${tableId}:review`);
