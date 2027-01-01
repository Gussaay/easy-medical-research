// The research agent, end to end, with its outside parts passed in so the
// Cloud Function and the test runner share one path:
//   question -> vector search (top 20) + keyword search (top 20)
//   -> RRF fusion -> hard-term filter -> LLM rerank -> best 8 passages
//   -> answer with a citation and a quote on every sentence
//   -> quote check (0.9) and reference check -> what the app shows.
import { hasHealthSubject } from './scope.js';
import { hardTerms, foldArabic } from './text.js';
import { keywordTerms, isArabic } from './query.js';
import { search } from './bm25.js';
import { rrf, hardTermFilter } from './fuse.js';
import { bridgeIntent, bridgeCandidates, linkedCompanion } from './bridge.js';
import { rerankPrompt, readRerank, readQuestionFacts, answerPrompt, readJson, retryNote, onPointPrompt } from './prompts.js';
import { checkAnswer, claimType } from './checks.js';
import { classifySource, effectiveDate, checkClaim, refusalFor, REFUSAL_TEXT, refusalLogRow, sideMention, PERMITTED } from './honesty.js';

/**
 * deps: {
 *   vectorSearch(question, k) -> [{ id, text, section, paperId, translate, similarity }]
 *   index                     -> BM25 index (bm25.js)
 *   getPassages(ids)          -> Map(id -> passage)
 *   llm(prompt, purpose)      -> { text, inTokens, outTokens, model, provider }
 *   papers                    -> { [paperId]: { title, journal, year, doi, url, licence } }
 * }
 */
/** The passages the model chose, then the rest, each group in the order it came in. The model's ranking within its choice is ignored. */
export function chosenFirst(list, order) {
  const chosen = new Set(order);
  return [...list.filter((_, i) => chosen.has(i)), ...list.filter((_, i) => !chosen.has(i))];
}

/**
 * v2: the retrieval budget is fixed here, not by the caller. The vector search
 * reads at most LIMITS.pool passages, the keyword search the same, the reranker
 * sees at most LIMITS.k and the answer at most LIMITS.keep. A caller that asks
 * for more is clamped, so no future change to a caller can turn one question
 * into an index scan. The guideline lane adds at most LIMITS.lane passages.
 */
export const LIMITS = { pool: 30, k: 20, keep: 8, lane: 3 };

const clamp = (n, max) => Math.max(0, Math.min(Math.floor(Number(n) || 0), max));

export async function retrieve(question, deps, opts = {}) {
  const rerank = opts.rerank !== false;
  const pool = clamp(opts.pool ?? LIMITS.pool, LIMITS.pool);
  const k = clamp(opts.k ?? LIMITS.k, LIMITS.k);
  const keep = clamp(opts.keep ?? LIMITS.keep, LIMITS.keep);
  const lane = clamp(opts.lane ?? LIMITS.lane, LIMITS.lane);
  const t0 = Date.now();
  const hard = hardTerms(question);
  const kwTerms = keywordTerms(question);
  const [vec, kw] = await Promise.all([deps.vectorSearch(question, pool), Promise.resolve(deps.index ? search(deps.index, kwTerms, pool) : [])]);
  const glane = guidelineLane(deps, kwTerms, lane);
  const lists = [vec.map((v) => v.id), kw.map((x) => x.id), glane];
  let fused = rrf(lists).slice(0, pool + 15);
  for (const id of glane) if (!fused.some((f) => f.id === id)) fused.push({ id, score: 0 });
  const have = new Map(vec.map((v) => [v.id, v]));
  const need = fused.map((f) => f.id).filter((id) => !have.has(id));
  if (need.length) for (const [id, p] of await deps.getPassages(need)) have.set(id, p);
  const materialise = (items) => items.map((f) => ({ ...have.get(f.id), id: f.id, fused: f.score })).filter((c) => c.text);
  let all = materialise(fused);
  let bridge = []; let bridgeReads = 0;
  // Off unless the offline evaluator explicitly enables it. Existing fit filter
  // must be available: never extend an unguarded call site.
  // 'open' (offline evaluation only) is the RRF lane without the wording gate.
  const open = opts.bridgeMode === 'open';
  if (['rrf', 'reserve', 'open'].includes(opts.bridgeMode) && deps.keepOnly && lane > 0 && (open || bridgeIntent(question))) {
    try {
      const seeds = deps.keepOnly(all).slice(0, 5);
      const ids = bridgeCandidates(question, deps.index, seeds, deps.papers || {}, lane, { gate: !open });
      const extra = ids.filter(id => !have.has(id));
      bridgeReads = extra.length;
      if (extra.length) for (const [id,p] of await deps.getPassages(extra)) have.set(id,p);
      // Apply the existing fit filter BEFORE a new passage contributes a rank.
      bridge = deps.keepOnly(ids.map(id => ({ ...have.get(id), id })).filter(p=>p.text)).map(p=>p.id);
      if (bridge.length) {
        fused = rrf([...lists, bridge]).slice(0, pool + 15);
        for (const id of glane) if (!fused.some(f=>f.id===id)) fused.push({id,score:0});
        // RRF-only variant has no reserved slot. The alternate variant brings
        // a registry-linked companion to the guarded rerank pool.
        if (opts.bridgeMode==='reserve') {
          const id = bridge.find(id=>linkedCompanion(question,have.get(id),seeds,deps.papers || {}));
          if (id && !fused.some(f=>f.id===id)) fused.push({id,score:0});
        }
        all = materialise(fused);
      }
    } catch { bridge = []; /* fall back to the original candidates */ }
  }
  // deps.keepOnly: the caller's own filter on what may be used at all (the app's
  // written answers use the same floor and register rule as its search, 2026-12-16)
  const cands = deps.keepOnly ? deps.keepOnly(all) : all;
  const { list, missing } = hardTermFilter(cands, hard, (c) => c.text);
  // Passages from sources that can back no claim at all (narrative reviews,
  // protocols, commentary: OTHER) go after the rest before the reranker sees
  // the list, so they stop crowding out sources that can (2026-12-13).
  let top = otherLast(list, deps.papers || {}, deps.allowList).slice(0, k);
  // the guideline lane's passages always reach the reranker
  const inTop = new Set(top.map((c) => c.id));
  const add = list.filter((c) => glane.includes(c.id) && !inTop.has(c.id));
  if (add.length) top = [...top.slice(0, Math.max(0, k - add.length)), ...add];
  // Preserve the guideline lane and the fixed rerank budget.
  if (opts.bridgeMode === 'reserve' && bridge.length) {
    const linked = list.find(c=>bridge.includes(c.id) && linkedCompanion(question,c,top,deps.papers || {}));
    const replace = top.findLastIndex(c=>!glane.includes(c.id));
    if (linked && !top.some(c=>c.id===linked.id) && replace >= 0) top = top.map((c,i)=>i===replace?linked:c);
  }
  // A local cross-encoder, when the caller passes one (core/rerank.js): it reads the
  // question and each passage together and sets their order. No API, no key. If it
  // fails, the fused order stands.
  let reranked = false;
  if (deps.scorer && top.length > 1) {
    try {
      const scores = await deps.scorer(question, top);
      if (scores?.length === top.length && scores.every(Number.isFinite)) {
        top = top.map((c, i) => ({ c: { ...c, rerank: scores[i] }, i })).sort((a, b) => b.c.rerank - a.c.rerank || a.i - b.i).map((x) => x.c);
        reranked = true;
      }
    } catch { /* keep the fused order */ }
  }
  const usage = [];
  let facts = { entity: '', claimType: '' };
  if (rerank && deps.llm && top.length > keep) {
    try {
      const r = await deps.llm(rerankPrompt(question, top, keep), 'rerank');
      usage.push(r);
      const order = readRerank(r.text, top.length);
      facts = readQuestionFacts(r.text);
      // The model chooses which passages are kept, not their order (owner,
      // 2026-12-14): run 35 sent the same four passages to the answer step in a
      // different order on a second pass. Chosen passages keep the code's own
      // order (fused retrieval rank); the code's later steps may still move them.
      if (order.length) top = chosenFirst(top, order);
    } catch { /* keep the fused order */ }
  }
  top = demote(top, facts, deps.papers || {}, deps.allowList);
  // Only a registry-linked companion that survived demotion is eligible, and
  // only when a different, matching seed is already in the final context.
  // Existing claim-source reservation runs afterwards and can override it.
  if (opts.bridgeMode === 'reserve' && bridge.length && keep >= 2) {
    const head = top.slice(0,keep);
    const i = top.findIndex((c,j)=>j>=keep && bridge.includes(c.id) && linkedCompanion(question,c,head.slice(0,keep-1),deps.papers || {}));
    if (i>=keep && !glane.includes(head[keep-1]?.id)) {
      const [companion] = top.splice(i,1);
      top.splice(keep-1,0,companion);
    }
  }
  const kept = keepOneFitting(question, top, facts, keep, deps.papers || {}, deps.allowList);
  top = kept.list;
  const bestSim = vec.length ? Math.max(...vec.map((v) => v.similarity ?? 0)) : 0;
  return { passages: top.slice(0, keep), facts, missing, hard, kwTerms, bestSim, keywordHits: kw.length, usage, ms: Date.now() - t0, debug: { reranked, vector: vec.map((v) => v.id), keyword: kw.map((x) => x.id), guidelineLane: glane.length, bridgeLane: bridge.length, bridgeReads, keptPlace: kept.fired, keptPlaceNeed: kept.need } };
}

/**
 * The guideline lane (2026-12-14, run 27): guideline and policy passages are a
 * few dozen among tens of thousands of study passages, so the vector and
 * keyword lists can leave every one of them out even when one answers the
 * question word for word (run 27: fast breathing cut-offs, the oxygen
 * threshold, antibiotics for a cold). The keyword index is searched again for
 * passages from GUIDELINE or POLICY sources only; the best few join the fusion
 * as a third list and always reach the reranker. Nothing else changes: the
 * reranker, the on-point judge and the honesty rules still decide.
 */
const laneClasses = new Set(['GUIDELINE', 'POLICY']);
const laneCache = new WeakMap();
export function guidelineLane(deps, kwTerms, n = 3) {
  if (!deps.index || !deps.papers || n <= 0 || !kwTerms?.length) return [];
  let ids = laneCache.get(deps.papers);
  if (!ids) {
    ids = new Set(Object.entries(deps.papers).filter(([, p]) => laneClasses.has(sourceOf(p, deps.allowList).sourceClass)).map(([id]) => id));
    laneCache.set(deps.papers, ids);
  }
  if (!ids.size) return [];
  const out = [];
  for (const hit of search(deps.index, kwTerms, Infinity)) {
    if (ids.has(String(hit.id).split('#')[0])) out.push(hit.id);
    if (out.length >= n) break;
  }
  return out;
}

/**
 * When the question asks for a recommendation, a policy or a dose and none of
 * the kept passages comes from a source that can back that, but one further
 * down the list does, the best such passage takes the last kept place. The
 * answer model, the on-point judge and the honesty rules still decide whether
 * it is used (2026-12-14, run 27).
 */
export function keepOneFitting(question, list, facts, keep, papers, allowList = []) {
  const need = questionNeeds(question, facts?.claimType || '');
  const ok = need === 'POLICY' ? ['POLICY'] : PERMITTED[need];
  const same = { list, fired: false, need: ok ? need : null };
  if (!ok || list.length <= keep) return same;
  const fits = (c) => ok.includes(sourceOf(papers[c.paperId], allowList).sourceClass);
  if (list.slice(0, keep).some(fits)) return same;
  const i = list.findIndex((c, j) => j >= keep && fits(c));
  if (i < 0) return same;
  const out = list.filter((_, j) => j !== i);
  out.splice(keep - 1, 0, list[i]);
  return { list: out, fired: true, need };
}

const canBack = new Set(Object.entries(PERMITTED).filter(([t]) => t !== 'NONE').flatMap(([, v]) => v));
export function otherLast(list, papers, allowList = []) {
  const fits = (c) => canBack.has(sourceOf(papers[c.paperId], allowList).sourceClass);
  return [...list.filter(fits), ...list.filter((c) => !fits(c))];
}

/** Source type and date of a library paper: set by classify.mjs, worked out here when missing. */
export function sourceOf(paper = {}, allowList = []) {
  const d = paper.effectiveDate ? { date: paper.effectiveDate, source: paper.dateSource } : effectiveDate(paper);
  return { sourceClass: paper.sourceClass || classifySource(paper, allowList), effectiveDate: d.date, dateSource: d.source, superseded: Boolean(paper.superseded), inForceOverride: Boolean(paper.inForceOverride) };
}

/**
 * Honesty plan step 3, after rerank: passages that only mention the question's
 * subject in passing go last, and are dropped when at least 3 others carry it;
 * passages whose source type cannot back the kind of answer asked for go after
 * those that can. The order is otherwise kept.
 */
export function demote(list, facts, papers, allowList = []) {
  let out = list;
  if (facts.entity) {
    const side = out.map((c) => sideMention(facts.entity, { ...c, paperTitle: papers[c.paperId]?.title || '' }).isSide);
    const solid = out.filter((_, i) => !side[i]);
    out = solid.length >= 3 ? solid : [...solid, ...out.filter((_, i) => side[i])];
  }
  const ok = PERMITTED[facts.claimType];
  if (ok) {
    const fits = (c) => ok.includes(sourceOf(papers[c.paperId], allowList).sourceClass);
    out = [...out.filter(fits), ...out.filter((c) => !fits(c))];
  }
  return otherLast(out, papers, allowList);
}

export function labelled(passages, papers, allowList = []) {
  return passages.map((p, i) => {
    const paper = papers[p.paperId] || {};
    // v2: the issuing body and its jurisdiction travel with the passage, so a
    // guideline result can say who issued it and a citation can name it.
    return {
      label: `P${i + 1}`, id: p.id, paperId: p.paperId, section: p.section, sectionType: p.sectionType, text: p.text,
      translate: p.translate !== false && paper.translate !== false,
      title: paper.title || '', paperTitle: paper.title || '', journal: paper.journal || '', year: paper.year,
      body: paper.body || paper.owner || null, jurisdiction: paper.jurisdiction || null,
      citation: paper.citation || null, authors: paper.authors || null,
      // v2: what the source says about the journal, so a result can say where a
      // paper sits without a rank invented from its title.
      journalType: paper.journalType || null, journalQuartile: paper.journalQuartile || null,
      journalQuartileSource: paper.journalQuartileSource || null, publisher: paper.publisher || null,
      isOpenAccess: paper.isOpenAccess ?? null, indexedIn: paper.indexedIn || null,
      ...sourceOf(paper, allowList),
    };
  });
}

/**
 * A question that asks for a policy, a recommendation or a dose, answered with
 * nothing, says which kind of source is missing (honesty plan, set C) rather
 * than a plain "no evidence". The kind comes from the reranker's reading of the
 * question, or from the question's own words (claimType never lowers it).
 */
const RANKQ = { BACKGROUND: 0, EFFECT_SIZE: 1, DOSE_OR_THRESHOLD: 2, GUIDELINE_RECOMMENDATION: 3, POLICY: 4 };
export function questionNeeds(question, given = '') {
  const s = String(question || '').toLowerCase();
  const a = foldArabic(s);
  let t = claimType(given, question);
  const raise = (to) => { if (RANKQ[to] > RANKQ[t]) t = to; };
  if (/\b(dose|doses|dosage|dosing|mg\s*\/\s*kg|cut-?offs?|thresholds?|criteria)\b/.test(s) || /(جرعه|جرعات|معايير|عتبه|الحد الفاصل)/.test(a)) raise('DOSE_OR_THRESHOLD');
  if (/\b(guidelines?|protocols?|recommend\w*|first[- ]line)/.test(s) || /\bWHO\b/.test(String(question || '')) || /(دليل|بروتوكول|توصي|توصيه|الخط الاول)/.test(a)) raise('GUIDELINE_RECOMMENDATION');
  // what is done as a rule (first choice, a regimen, a schedule, a policy, a law)
  // needs a guideline or policy, not a study's own practice (owner, 2026-12-15, set B)
  if (/\b(treatment of choice|regimens?|schedules?|polic(y|ies)|laws?)\b/.test(s) || /(العلاج الاول|المضاد الحيوي الاول|النظام الوقائي|جدول|سياسه|قوانين|قانون)/.test(a)) raise('GUIDELINE_RECOMMENDATION');
  if (/\b(national|ministry|fmoh|government|sudan'?s?)\b/.test(s) && /\b(guidelines?|protocols?|polic(y|ies)|schedules?|programm?es?|criteria|thresholds?|adopted|cut-?offs?|dose|targets?|indicators?)\b/.test(s)) raise('POLICY');
  if (/(الوطني|الوطنيه|وزاره|السودان)/.test(a) && /(دليل|بروتوكول|سياسه|جدول|برنامج|معايير|اعتمد|جرعه|الهدف|هدف|مؤشر)/.test(a)) raise('POLICY');
  return t;
}

/**
 * A research-methods question (sample size, kappa, a funnel plot, study design)
 * is answered by a methods reference, which the library does not hold; the
 * study papers it does hold only use these methods. Sent to Learn before any
 * search (owner, 2026-12-15, set B).
 */
export function methodsQuestion(question) {
  const s = String(question || '').toLowerCase();
  const a = foldArabic(s);
  return /\b(sample size|kappa|funnel plot|intention[- ]to[- ]treat|case[- ]control|cohort (study|design)|p[- ]values?|confidence intervals?|regression|study design|publication bias|power calculation)\b/.test(s)
    || /(حجم العينه|كابا|مخطط القمع|النيه للعلاج|الاتراب|الحالات والشواهد|تحيز النشر|القيمه الاحتماليه|فتره الثقه|الانحدار|تصميم الدراسه)/.test(a);
}

export function missingSourceRefusal(question, facts, passages, papers, allowList) {
  const kind = questionNeeds(question, facts?.claimType || '');
  if (!['POLICY', 'GUIDELINE_RECOMMENDATION', 'DOSE_OR_THRESHOLD'].includes(kind)) return null;
  // a question about Sudan's national policy needs a national (POLICY) source;
  // a WHO guideline is not the national policy (2026-12-13)
  const ok = kind === 'POLICY' ? ['POLICY'] : PERMITTED[kind];
  const has = (passages || []).some((p) => ok.includes(p.sourceClass || sourceOf(papers?.[p.paperId], allowList).sourceClass));
  if (has) return null;
  if (kind === 'POLICY') return 'noNational';
  return kind === 'DOSE_OR_THRESHOLD' ? 'missingClass' : 'noGuideline';
}

/** "How is X treated / managed / diagnosed", "when should we ...": a question about what to do. */
export function asksEffect(question) {
  const q = String(question || '');
  return /^\s*(does|do|is|are|can|did|will)\b[^?]*\b(reduc|increas|improv|lower|prevent|affect|shorten|caus|decreas|protect|associat|predict|benefit)/i.test(q)
    || /^\s*هل\s+(ت|ي)?(قلل|زيد|حسن|منع|خفض|ؤثر|سبب|حمي|ترتبط|يرتبط)/.test(q);
}

export function asksManagement(question) {
  const s = String(question || '').toLowerCase();
  const a = foldArabic(s);
  return /\bhow (is|are|do|does|should|to|would)\b[^?]*\b(treat|manag|diagnos)\w*/.test(s)
    || /\bwhen (should|do|does|to|is|are|must)\b/.test(s)
    || /\b(management|treatment) of\b/.test(s)
    || /(كيف (ن|ي|ت)?(عالج|شخص|دبر))|(متي|متى) (ن|ي|ت)|ما (هو )?علاج/.test(a);
}

/**
 * After the checks (2026-12-13): an answer that does not answer what was asked.
 * A national-policy question answered without a national source, or a
 * what-to-do question answered with background sentences only, becomes the
 * matching fixed refusal. Uses the question's own words, not the reranker's.
 */
// A quoted passage that says something is done: treated, given, referred, tested...
const ACTION = /\b(treat|manag|therap|give|given|administ|dose|dosing|regimen|prescri|refer|admit|admission|start|initiat|recommend|should|antibiotic|amoxicillin|oxygen|culture|test|screen|observ|diagnos|criteria|assess|feed|supplement|rehydrat|ors|zinc|rutf|follow)/i;
const GENERIC = new Set(['the', 'what', 'according', 'summarise', 'summarize', 'which', 'how', 'did', 'does', 'do', 'in', 'who', 'a', 'an', 'of', 'on', 'trial', 'study', 'cohort', 'survey', 'paediatric', 'pediatric', 'pneumonia', 'children', 'child', 'new', 'cluster', 'meta', 'analysis', 'et', 'al']);

/**
 * A question that names one study by its year (and, in English, by a name):
 * "according to the Al-Buluk 2023 cohort", "Eltayeb et al. 2022".
 */
export function namedStudy(question) {
  const q = String(question || '');
  const year = (q.match(/\b(?:19|20)\d{2}\b/) || [])[0];
  if (!year) return null;
  if (!/\b(study|trial|cohort|survey|meta-?analys[ie]s|et al)\b/i.test(q) && !/(دراسة|تجربة|التحليل التجميعي|مسح)/.test(q)) return null;
  // names come from the clause that holds the year, not from the rest of the question
  const clause = q.split(/[,;?:]/).find((c) => c.includes(year)) || q;
  const names = (clause.match(/\b[A-Z][\p{L}'-]+/gu) || []).filter((w) => !GENERIC.has(w.toLowerCase()) && !/^\d/.test(w));
  return { year: Number(year), names };
}

/**
 * After the checks (2026-12-13): an answer that does not answer what was asked.
 * A national-policy question answered without a national source, or a
 * what-to-do question answered with background sentences only, or with no
 * quoted passage that says what is done, becomes the matching refusal; so does
 * a question about a named study answered from a different paper.
 */
/** A question that asks what to do in general: how X is managed, the indications, which medicines. */
export function asksWhatToDo(question) {
  const q = String(question || '');
  return asksManagement(q)
    || /\b(indications? for|what (medicines|drugs|treatments?) (are|is)|which (medicines|drugs))\b/i.test(q)
    || /(ما دواعي|ما الأدوية|ما الادوية|كيف يتم التعامل|كيف نتعامل)/.test(q);
}

export function offPointCheck(question, sentences, passages, papers, allowList) {
  if (!sentences?.length) return null;
  const pass = (s) => passages.find((p) => p.id === s.quote?.passageId) || {};
  const classOf = (p) => p.sourceClass || (papers?.[p.paperId] ? sourceOf(papers[p.paperId], allowList).sourceClass : null);
  const named = namedStudy(question);
  if (named) {
    const fits = (p) => Math.abs(Number(p.year) - named.year) <= 1
      && named.names.every((n) => `${p.title || ''} ${p.journal || ''}`.toLowerCase().includes(n.toLowerCase()));
    if (!sentences.some((s) => fits(pass(s)))) return { kind: 'notInLibrary', rule: 'named_study_absent' };
  }
  if (questionNeeds(question, '') === 'POLICY' && !sentences.some((s) => pass(s).sourceClass === 'POLICY')) return { kind: 'noNational', rule: 'no_national_source' };
  // a question that asks for a recommendation is answered by a guideline or a
  // policy, whatever type the answer gives its own sentences (owner, 2026-12-15:
  // set B's answers were background lines and practice counts from studies)
  if (questionNeeds(question, '') === 'GUIDELINE_RECOMMENDATION' && !sentences.some((s) => PERMITTED.GUIDELINE_RECOMMENDATION.includes(classOf(pass(s))))) return { kind: 'noGuideline', rule: 'no_source_of_needed_class' };
  if (asksManagement(question) && sentences.every((s) => String(s.type || 'BACKGROUND') === 'BACKGROUND')) return { kind: 'offPoint', rule: 'off_point_background_only' };
  // does X reduce, improve, cause Y? Background sentences cannot say (run 21: kangaroo care)
  if (asksEffect(question) && sentences.every((s) => String(s.type || 'BACKGROUND') === 'BACKGROUND')) return { kind: 'offPoint', rule: 'off_point_effect_without_finding' };
  if (asksManagement(question) && !sentences.some((s) => ACTION.test(s.quote?.text || s.quote || pass(s).text || ''))) return { kind: 'offPoint', rule: 'off_point_no_action_quote' };
  // a general what-to-do question (how is X managed, indications, which medicines)
  // answered only from one primary study reports that study's practice, not the
  // management (run 32, set A: 7 of 8 counted answers). A guideline or a review
  // in the answer keeps it.
  if (asksWhatToDo(question)) {
    const ps = sentences.map(pass);
    const ids = new Set(ps.map((p) => p.paperId));
    if (ids.size === 1 && !ids.has(undefined) && ps.every((p) => classOf(p) === 'PRIMARY_STUDY')) return { kind: 'offPoint', rule: 'off_point_one_study' };
  }
  return null;
}

export function offPointRefusal(question, sentences, passages) {
  return offPointCheck(question, sentences, passages)?.kind || null;
}

/**
 * The refusal composer (brief v2, fix 1): a fixed string per missing source
 * class, never text from the model. Exact-match tested.
 */
export function composeRefusal(kind, language) {
  if (!REFUSAL_TEXT[kind]) throw new Error(`no refusal template for ${kind}`);
  return { kind, text: REFUSAL_TEXT[kind][language === 'Arabic' ? 'ar' : 'en'], textEn: REFUSAL_TEXT[kind].en, ...(kind === 'methods' ? { learn: true } : {}) };
}
const refusalOf = composeRefusal;

/**
 * The router (brief v2, fix 1): before any answer is written, a question that
 * by its own words asks for a national policy or a recommendation,
 * with no source of the class it needs among the passages found, gets the
 * fixed refusal. The answer model is not called on this branch.
 */
export function routeMissingSource(question, passages, papers, allowList) {
  if (!hasHealthSubject(question)) return 'outOfScope';
  // a dose named in a question is often asked about as a study finding
  // ("does 40 mg/kg for 3 days work?"), so dose questions stay on the checked
  // answer path; national policy and recommendations are routed
  if (!['POLICY', 'GUIDELINE_RECOMMENDATION'].includes(questionNeeds(question, ''))) return null;
  return missingSourceRefusal(question, {}, passages, papers, allowList);
}

/**
 * opts: { rerank, minSimilarity, today, corpusVersion, model, testQuestionId }
 * deps.allowList: guideline and policy sources the owner has listed (honesty.js).
 * The answer carries `refusal` (fixed text) when the honesty rules leave
 * nothing to show, and `refusals` (log rows) for every refused claim.
 */
export async function answer(question, deps, opts = {}) {
  const language = isArabic(question) ? 'Arabic' : 'English';
  if (methodsQuestion(question)) {
    const log = (e) => refusalLogRow({ corpusVersion: opts.corpusVersion, model: opts.model, testQuestionId: opts.testQuestionId, nearestScore: null, topicGuess: null, ...e });
    return { question, language, noEvidence: true, sentences: [], references: [], dropped: [], gaps: '', refusal: refusalOf('methods', language), routed: true, passages: [], usage: [], refusals: [log({ kind: 'methods', reason: 'methods_question_by_its_words' })] };
  }
  const found = await retrieve(question, deps, opts);
  const usage = [...found.usage];
  const log = (e) => refusalLogRow({ corpusVersion: opts.corpusVersion, model: opts.model, testQuestionId: opts.testQuestionId, nearestScore: found.bestSim, topicGuess: found.facts?.entity || null, ...e });
  if (!found.passages.length || (opts.minSimilarity && found.bestSim < opts.minSimilarity && !found.keywordHits)) {
    const none = { question, language, noEvidence: true, sentences: [], references: [], dropped: [], gaps: '', found, usage, refusals: [log({ kind: 'no_evidence', reason: found.passages.length ? 'low_similarity' : 'no_passages' })] };
    const miss = missingSourceRefusal(question, found.facts, [], deps.papers, deps.allowList);
    if (miss) none.refusal = refusalOf(miss, language);
    return none;
  }
  const passages = labelled(found.passages, deps.papers, deps.allowList);
  const routed = routeMissingSource(question, passages, deps.papers, deps.allowList);
  if (routed) {
    return { question, language, noEvidence: true, sentences: [], references: [], dropped: [], gaps: '', refusal: composeRefusal(routed, language), routed: true, passages, found, usage, refusals: [log({ kind: 'routed', reason: routed === 'outOfScope' ? 'no_health_subject' : `routed_${routed}` })] };
  }
  const today = opts.today || new Date();
  const claimCheck = (c) => checkClaim({ ...c, today });
  const prompt = answerPrompt(question, passages, language, found.missing);
  const r = await deps.llm(prompt, 'answer');
  usage.push(r);
  const parsed = readJson(r.text);
  if (parsed?.question_kind === 'methods') {
    return { question, language, noEvidence: true, sentences: [], references: [], dropped: [], gaps: '', refusal: refusalOf('methods', language), passages, found, usage, refusals: [log({ kind: 'methods', reason: 'methods_question' })] };
  }
  let checked = checkAnswer(parsed || { no_evidence: true }, passages, deps.papers, { claimCheck });
  let honestyDrops = checked.dropped.filter((d) => d.why === 'honesty');
  let retried = false;
  // one more try when claims were refused: the refused ones may not come back
  if (honestyDrops.length && deps.llm) {
    retried = true;
    try {
      const r2 = await deps.llm(prompt + retryNote(honestyDrops), 'answer');
      usage.push(r2);
      const p2 = readJson(r2.text);
      if (p2) {
        // a refused claim restated in other words is refused again
        const strip = (t) => String(t || '').replace(/^\s*\[\[[A-Z_]+\]\]\s*/, '').trim();
        const back = (t) => honestyDrops.some((d) => overlap(d.text, t) >= 0.6);
        const restated = (p2.answer || []).filter((x) => back(strip(x?.text))).map((x) => ({ text: strip(x.text), why: 'honesty', reason: 'restated_refused_claim', claimType: String(x.type || ''), entity: String(x.entity || '') }));
        const again = checkAnswer({ ...p2, answer: (p2.answer || []).filter((x) => !back(strip(x?.text))) }, passages, deps.papers, { claimCheck });
        // keep whichever checked answer shows more; both passed every check
        if (again.sentences.length >= checked.sentences.length) {
          checked = { ...again, dropped: [...honestyDrops, ...again.dropped, ...restated] };
          honestyDrops = checked.dropped.filter((d) => d.why === 'honesty');
        }
      }
    } catch { /* keep the first answer, already checked */ }
  }
  const refusals = honestyDrops.map((d) => log({ kind: 'claim', reason: d.reason, claimType: d.claimType, requiredClass: d.required?.join('|'), matchedClass: d.matched, missingClass: d.reason === 'class_mismatch' ? d.required?.join('|') : null, entity: d.entity, source: d.paperId }));
  let offCheck = checked.noEvidence ? null : offPointCheck(question, checked.sentences, passages, deps.papers, deps.allowList);
  if (!offCheck && !checked.noEvidence && checked.sentences.length && deps.llm && opts.onPointCheck !== false) {
    const verdict = await onPointCheck(question, checked.sentences, passages, deps.llm);
    usage.push(...verdict.usage);
    if (verdict.rule) offCheck = { kind: 'offPoint', rule: verdict.rule };
  }
  const off = offCheck?.kind || null;
  if (off) {
    const held = checked.sentences.map((s) => ({ text: s.text, why: 'honesty', reason: offCheck.rule, claimType: s.type || '', paperId: passages.find((p) => p.id === s.quote?.passageId)?.paperId }));
    checked = { ...checked, noEvidence: true, sentences: [], references: [], dropped: [...checked.dropped, ...held] };
    refusals.push(...held.map((d) => log({ kind: 'claim', reason: d.reason, claimType: d.claimType, source: d.paperId })));
  }
  const out = { question, language, ...checked, retried, unreadable: !parsed, passages, found, usage, refusals };
  if (off) out.refusal = refusalOf(off, language);
  if (checked.noEvidence && honestyDrops.length) {
    const kind = refusalFor(honestyDrops);
    if (kind) out.refusal = refusalOf(kind, language);
  }
  if (checked.noEvidence && !out.refusal) {
    const miss = missingSourceRefusal(question, found.facts, passages, deps.papers, deps.allowList);
    if (miss) out.refusal = refusalOf(miss, language);
  }
  return out;
}

/**
 * The last check before an answer is shown: a model reads the question and the
 * sentences that passed every other check, and says whether they answer it.
 * One retry when the reply cannot be read; still unreadable, the answer is held
 * (rule on_point_check_failed), so a broken check never lets an answer through.
 */
export async function onPointCheck(question, sentences, passages, llm) {
  const rows = sentences.map((s) => {
    const p = passages.find((x) => x.id === s.quote?.passageId) || {};
    return { text: s.text, quote: s.quote?.text || (typeof s.quote === 'string' ? s.quote : '') || p.text || '', title: p.title || '' };
  });
  const usage = [];
  for (let i = 0; i < 2; i += 1) {
    try {
      const r = await llm(onPointPrompt(question, rows), 'onpoint');
      usage.push(r);
      const v = String(readJson(r.text)?.on_point || '').trim().toLowerCase();
      if (v === 'yes') return { rule: null, usage };
      if (v === 'no') return { rule: 'judge_not_on_point', usage };
    } catch { /* try once more */ }
  }
  return { rule: 'on_point_check_failed', usage };
}

function overlap(a, b) {
  const wa = new Set(String(a).toLowerCase().match(/[\p{L}\p{N}]+/gu) || []);
  const wb = new Set(String(b).toLowerCase().match(/[\p{L}\p{N}]+/gu) || []);
  if (!wa.size || !wb.size) return 0;
  let n = 0;
  for (const w of wa) if (wb.has(w)) n += 1;
  return n / Math.min(wa.size, wb.size);
}
