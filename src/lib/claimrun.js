// Compare a cited factual clause to its evidence. Keep each completed batch even
// if another one fails. Local exact-text recognition and lexical passage retrieval
// do not need a generative model; semantic entailment still does.
import { askJson, clearStop, setReadingLive, isStopped, resolve } from './readingrunner.js';
import { claimPrompt, claimVerdicts, claimsToAsk, exactLocalVerdict, checkedClaim, splitGapClaim, evidenceExcerpts, claimSourceText, sourceSignature, currentVerdict } from './proposalclaims.js';
import { europePmcOpenText } from './sources.js';
import { getStore } from './store.js';

const key = (p) => p.id || p.doi || p.pmid || p.title;
const name = (p) => p.title || p.ref || p.id || 'Unresolved reference';
const status = (p) => p.retracted ? 'retracted' : String(p.abstract || '').trim() ? 'abstract-ready' : 'no-abstract';
const failure = (c, reason) => ({ text: c.text, checkedText: checkedClaim(c), gap: splitGapClaim(c.text)?.gap || '', sourceSignature:sourceSignature(c), verdict: 'unread', quote: '', why: '', reason });

/** onStep reports completed (not submitted) sentences; onProgress also identifies
 * the active source and every completed/failed item. An explicit retry may fetch
 * authorized full text by publication ID, not transmit the user's research question. */
export async function checkClaims({ liveId, text, sources, kept = null, onStep = () => {}, onProgress = () => {}, onPartial = () => {}, askFor = askJson, retryOpen = false, localOnly = false, openText = europePmcOpenText }) {
  const owner = getStore('account', null)?.uid || 'local';
  const check = () => { if ((getStore('account', null)?.uid || 'local') !== owner || isStopped(liveId)) throw new Error('stopped'); };
  clearStop(liveId);
  const previous = new Map((kept?.rows || []).map((r) => [r.text, r]));
  const claims = claimsToAsk(text, sources);
  const todo = claims.filter((c) => {
    const r = previous.get(c.text);
    return !currentVerdict(r,c) || r.verdict === 'unread' || (retryOpen && ['no','partly'].includes(r.verdict));
  });
  const known = new Map(previous);
  const paperRows = new Map(todo.flatMap(c => c.papers).map(p => [key(p), { id: key(p), title: name(p), year: p.year, status: status(p), total: 0, checked: 0, failed: 0 }]));
  for (const c of todo) for (const p of c.papers) paperRows.get(key(p)).total++;
  let completed = 0;
  const report = (stage, current = '') => {
    check();
    onStep(completed, todo.length);
    onProgress({ stage, current, done: completed, total: todo.length, papers: [...paperRows.values()].map(r => ({...r})) });
  };
  const snapshot = () => ({ rows: [...known.values()].slice(-400), ok: kept?.ok || [], at: Date.now() });
  const record = (c, row) => {
    check();
    known.set(c.text, row);
    completed++;
    for (const p of c.papers) {
      const r=paperRows.get(key(p));
      const status=row.paperResults?.find(x=>x.id===key(p))?.status;
      row.verdict === 'unread'||status==='no-source-text' ? r.failed++ : r.checked++;
      if (r.failed+r.checked>=r.total) r.status=r.failed ? (r.checked ? 'partial' : 'unverified') : 'compared';
      else r.status='checking';
    }
    onPartial(snapshot());
    report('checking');
  };
  const openCache = new Map();
  try {
    report('prepare');
    const queue=[];
    for (const c of todo) {
      check();
      if (c.papers.some(p=>p.retracted)) { record(c,failure(c,'retracted-source')); continue; }
      const local=exactLocalVerdict(c);
      if (local) { record(c,local);continue; }
      const prepared=[];
      for (const p of c.papers) {
        const r=paperRows.get(key(p));
        let source=p;
        // Reuse local full text previously opened in the reading tool. Otherwise
        // only look for lawful open text on a requested retry or missing abstract.
        if (!localOnly && ((retryOpen && (!previous.get(c.text)||['unread','no','partly'].includes(previous.get(c.text)?.verdict))) || !String(p.abstract||'').trim())) {
          r.status='looking-for-open-text';report('retrieve',name(p));
          let open = openCache.get(key(p));
          if (!open) {
            try {
              const cached=resolve('lib:'+p.id);
              open=cached?.kind==='full' ? {status:'open-text', text: cached.pages.join('\n')} : openCache.size>=6 ? {status:'lookup-limit',text:''} : await openText(p, 6000);
            } catch { open={status:'access-failed',text:''}; }
            openCache.set(key(p),open);
          }
          check();
          const evidence=open?.status==='open-text' ? evidenceExcerpts(p,c,open.text) : '';
          if (evidence) source={...p,claimEvidence:evidence};
          r.status=evidence?'open-excerpts-ready':String(p.abstract||'').trim()?'abstract-ready':open?.status==='access-failed'?'access-failed':'no-accessible-text';
          r.access=open?.status||'unknown';
        }
        prepared.push(source);
      }
      if (!prepared.some(p=>claimSourceText(p).length>40)) { record(c,failure(c,prepared.some(p=>paperRows.get(key(p)).access==='access-failed')?'access-failed':'no-source-text'));continue; }
      if(localOnly){record(c,failure(c,'meaning-needs-review'));continue;}
      queue.push({...c,papers:prepared});
    }
    for (let i=0;i<queue.length;i+=5) {
      check();
      const some=queue.slice(i,i+5);
      const active=[...new Set(some.flatMap(c=>c.papers.map(name)))];
      for(const c of some) for(const p of c.papers) paperRows.get(key(p)).status='checking';
      report('checking',active.join(' · '));
      try {
        const reply=await askFor(liveId,()=>claimPrompt(some),'claims',{maxAttempts:2});
        check();
        const rows=claimVerdicts(reply,some);
        some.forEach((c,j)=>{const row=rows[j];record(c,row.verdict==='no'&&c.papers.some(p=>!claimSourceText(p))?failure(c,'no-source-text'):row);});
      } catch(e) {
        check();
        if(e?.message==='stopped')throw e;
        const msg=String(e?.message||'');
        if(/consent|not approved sending|nothing was sent|permission|subscription|identifiable patient|not have the AI tools|key|allowance|quota/i.test(msg)){
          queue.slice(i).forEach(c=>record(c,failure(c,'comparison-blocked')));break;
        }
        // Do not discard earlier verified batches or say papers were read.
        some.forEach(c=>record(c,failure(c,'comparison-failed')));
      }
    }
    report('done');
    return snapshot();
  } finally { setReadingLive(liveId,null); }
}
