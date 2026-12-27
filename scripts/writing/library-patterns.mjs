// How the library's papers write (Dr Qusay, 27 Dec 2026: "From all paper in the library,
// we need to build model that familiar with scientific writing").
//
// Reads the library bundle (papers.json + passages.jsonl.gz) line by line and counts, per
// section: sentence length, hedging, first person, citations and numbers; how a paragraph
// opens and closes (a passage is cut at paragraph ends, so its first and last sentences are
// a paragraph's); the problem -> gap -> aim moves of an introduction and their order; and in
// a discussion, whether paragraphs interpret (explain, compare, draw an implication) or only
// describe. Sentence-opening frames are counted once per paper and printed only when 40 or
// more papers use them: formulaic phrases, never a passage. No network, no AI, no cost.
//
//   BUNDLE=out/library RUN=agent/writing-model-run.json node scripts/writing/library-patterns.mjs
import { readFileSync, existsSync, createReadStream } from 'node:fs';
import { createGunzip } from 'node:zlib';
import { createInterface } from 'node:readline';

const BUNDLE = process.env.BUNDLE || 'out/library';
const RUN = existsSync(process.env.RUN || '') ? JSON.parse(readFileSync(process.env.RUN, 'utf8')) : {};
const LIMIT = Number(RUN.limit) || Infinity;
const MIN_PAPERS = Number(RUN.minPapers) || 40;

const t0 = Date.now();
const papersFile = `${BUNDLE}/papers.json`;
const papers = existsSync(papersFile) ? (JSON.parse(readFileSync(papersFile, 'utf8')).papers || []) : [];
console.log(`papers.json: ${papers.length} papers`);
const passagesFile = ['passages.jsonl.gz', 'passages.jsonl'].map((f) => `${BUNDLE}/${f}`).find(existsSync);
if (!passagesFile) { console.log('no passages file in the bundle'); process.exit(1); }
const input = passagesFile.endsWith('.gz') ? createReadStream(passagesFile).pipe(createGunzip()) : createReadStream(passagesFile);
const lines = createInterface({ input, crlfDelay: Infinity });

// ------------------------------------------------------------------ probe: shape only
if (RUN.probe) {
  let n = 0; let withText = 0; let keys = null; const types = {}; const textKeys = {};
  let contiguous = 0; let last = null; const seen = new Set();
  for await (const line of lines) {
    if (!line) continue;
    const r = JSON.parse(line);
    if (!keys) keys = Object.keys(r).sort();
    for (const k of Object.keys(r)) if (typeof r[k] === 'string' && r[k].length > 200) textKeys[k] = (textKeys[k] || 0) + 1;
    if (typeof r.text === 'string' && r.text.length > 40) withText += 1;
    types[r.sectionType || 'none'] = (types[r.sectionType || 'none'] || 0) + 1;
    if (r.paperId !== last) { if (seen.has(r.paperId)) contiguous += 1; seen.add(r.paperId); last = r.paperId; }
    n += 1;
    if (n >= 50000) break;
  }
  console.log(`PROBE ${JSON.stringify({ file: passagesFile, read: n, withText, keys, longStringKeys: textKeys, sectionTypes: types, papersSeenTwiceApart: contiguous, paperKeys: papers[0] ? Object.keys(papers[0]).sort() : [] })}`);
  process.exit(0);
}

// ------------------------------------------------------------------ the lexicon
const SECTIONS = ['abstract', 'introduction', 'methods', 'results', 'discussion', 'conclusion', 'other'];
const rx = (words) => new RegExp(`\\b(?:${words.join('|')})\\b`, 'i');
const MOVES = {
  problem: rx(['leading causes? of', 'major (?:public health|cause|contributor|problem|concern)', 'public health (?:problem|concern|priority|challenge)', 'burden of', 'remains? (?:a|an|the) (?:major|leading|important|significant|common)', 'account(?:s|ed)? for \\d', 'responsible for', 'high(?:er)? (?:rates?|prevalence|risk|mortality|morbidity)']),
  gap: rx(['little is known', 'less is known', 'remains? (?:unclear|unknown|poorly understood|uncertain|limited|scarce)', 'limited (?:data|evidence|information|research|studies)', 'few (?:studies|data|reports|trials)', 'no (?:previous |prior )?stud(?:y|ies) (?:has|have)', 'has not been (?:studied|investigated|examined|assessed|evaluated|reported|described)', 'have not been (?:studied|investigated|examined|assessed|evaluated|reported|described)', 'is lacking', 'are lacking', 'to (?:the best of )?our knowledge', 'data (?:are|is|remain) (?:scarce|limited|lacking|sparse)', 'evidence (?:is|remains) (?:limited|scarce|lacking|inconsistent|conflicting)', 'gap in', 'knowledge gap', 'not well (?:understood|established|documented|described)']),
  aim: rx(['(?:this|the present|the current|our) (?:study|analysis|review|trial|paper) (?:aimed|aims|sought|seeks|was designed|is designed|set out|examined|examines|assessed|assesses|investigated|investigates|evaluated|evaluates|describes|described|explored|explores)', 'we aimed', 'we sought', 'we set out', 'we hypothesi[sz]ed', 'the (?:aim|aims|objective|objectives|purpose|goal) of (?:this|the present|the current|our)', 'in this (?:study|paper|analysis|review), we', 'here,? we (?:report|describe|examine|assess|present|investigate|evaluate)']),
  main: rx(['(?:this|the present|the current|our) (?:study|analysis|trial|review) (?:found|showed|shows|demonstrated|demonstrates|revealed|reveals|indicates|indicated|suggests|suggested|is the first|provides)', '(?:our|these|the present) (?:findings|results|data) (?:show|showed|suggest|suggested|indicate|indicated|demonstrate|demonstrated|reveal|revealed|confirm|confirmed|highlight|support)', 'we found', 'in this (?:study|cohort|sample|population|trial|analysis)', 'the main finding', 'the principal finding', 'the key finding']),
  compare: rx(['consistent with', 'in line with', 'in keeping with', 'in agreement with', 'agree(?:s|d)? with', 'similar to (?:those|that|what|previous|other|findings|results|studies)', 'comparable (?:to|with)', 'in contrast', 'contrary to', 'unlike (?:previous|other|earlier|studies|the)', 'differ(?:s|ed)? from', 'previous(?:ly)? (?:studies|reports|research|reported|shown|found)', 'other studies', 'earlier studies', 'prior studies', 'as reported']),
  explain: rx(['(?:may|might|could|can) (?:be explained|reflect|be attributed|be due|be related|result from|be a result)', '(?:possible|potential|plausible|likely|one|an alternative|another) explanations?', 'this (?:may|might|could) (?:be|reflect|indicate|suggest|explain)', 'attributed to', 'explained by', 'reason(?:s)? for (?:this|these|the)', 'because', 'owing to', 'is likely (?:due|related|because|to reflect)', 'mechanism', 'this finding (?:may|might|could|suggests|reflects)', 'this suggests', 'which suggests', 'suggesting that', 'indicating that']),
  imply: rx(['implications?', 'these findings (?:suggest|highlight|underscore|emphasi[sz]e|support|indicate|call)', 'highlights? the (?:need|importance|role|value)', 'underscores? the', 'emphasi[sz]es? the (?:need|importance)', 'should be (?:considered|prioriti[sz]ed|targeted|implemented|included|encouraged|strengthened)', 'policy', 'programmes?', 'programs?', 'clinicians?', 'practitioners?', 'interventions? (?:should|could|that)', 'need(?:s|ed)? to be']),
  limit: rx(['limitations?', 'strengths?', 'should be interpreted with caution', 'interpreted with caution', 'cannot (?:establish|determine|infer|rule out|exclude)', 'causal(?:ity)? (?:cannot|could not)', 'cross-sectional (?:nature|design)', 'recall bias', 'selection bias', 'residual confounding', 'generali[sz]ab']),
  future: rx(['further (?:research|studies|work|investigation|trials)', 'future (?:research|studies|work|trials|investigations)', '(?:research|studies) (?:is|are) needed', 'warrant(?:s|ed)? further', 'should (?:be explored|explore|examine|investigate|assess)']),
};
const HEDGE = rx(['may', 'might', 'could', 'possibly', 'perhaps', 'likely', 'unlikely', 'suggests?', 'suggested', 'appears?', 'appeared', 'seems?', 'potentially', 'probably', 'indicates?']);
const BOOST = rx(['clearly', 'undoubtedly', 'obviously', 'proves?', 'proved', 'definitely', 'certainly', 'always', 'never', 'conclusively', 'strongly demonstrates?']);
const FIRST = /\b(?:we|our|us)\b/i;
const PASSIVE = /\b(?:was|were|is|are|been|being)\s+(?:\w+ed|done|seen|taken|given|found|shown|made|known|chosen|drawn|kept|held|run|sent|told|led|built|written|undertaken)\b/i;
const NUMBER = /\d/;
const STAT = /\b(?:p\s*[<=>≤]|95%|CI\b|OR\b|aOR\b|RR\b|HR\b|SD\b|IQR\b)|%/;
const DATA_FIRST = /^(?:\(?\d|table|figure|fig\.|supplementary)/i;
const LINK_CLOSE = rx(['thus', 'therefore', 'hence', 'together', 'taken together', 'overall', 'in summary', 'in conclusion', 'these (?:findings|results|data|observations)', 'this (?:finding|suggests|highlights|indicates|underscores|means|is important)', 'highlight', 'underscore', 'suggest', 'implications?', 'further', 'future', 'need', 'important', 'may', 'could', 'should']);
const TRANS = rx(['however', 'moreover', 'furthermore', 'in addition', 'additionally', 'therefore', 'thus', 'consequently', 'similarly', 'in contrast', 'conversely', 'nevertheless', 'notably', 'importantly', 'overall', 'finally', 'first', 'second', 'third', 'indeed', 'specifically', 'for example', 'for instance', 'in particular', 'taken together']);
const STOCK = rx(['it is (?:worth|important to) (?:noting|note|mention|mentioning) that', 'it should be noted that', 'plays? (?:a|an) (?:crucial|vital|pivotal|key|important|significant) role', 'in today\'s', 'in recent years', 'a growing body of', 'delve', 'tapestry', 'cornerstone', 'paramount', 'in the realm of', 'needless to say', 'due to the fact that', 'in order to', 'a total of', 'it is well known that', 'it is evident that']);

// ------------------------------------------------------------------ counters
const blank = () => ({ passages: 0, papers: 0, sentences: 0, words: 0, sLen: [0, 0, 0, 0, 0], hedge: 0, boost: 0, first: 0, passive: 0, number: 0, stat: 0, cite: 0, trans: 0, stock: 0,
  open: { n: 0, dataFirst: 0, hasNumber: 0, hasCite: 0, short: 0, long: 0, words: 0, trans: 0 },
  close: { n: 0, hasNumber: 0, hasCite: 0, link: 0, hedge: 0, endsCite: 0 },
  moves: Object.fromEntries(Object.keys(MOVES).map((k) => [k, 0])), movePassages: Object.fromEntries(Object.keys(MOVES).map((k) => [k, 0])),
  paraSentences: [0, 0, 0, 0, 0, 0] });
const sec = Object.fromEntries(SECTIONS.map((s) => [s, blank()]));
const frames = Object.fromEntries(SECTIONS.map((s) => [s, { open: new Map(), close: new Map(), any: new Map() }]));
const discussion = { passages: 0, describeOnly: 0, explain: 0, compare: 0, imply: 0, interpretShare: 0, allThree: 0 };
const paperFacts = { papers: 0, withIntro: 0, withDiscussion: 0, introProblem: 0, introGap: 0, introAim: 0, introAll: 0, introOrdered: 0, aimInLastIntroPassage: 0, gapBeforeAim: 0,
  discMainFirst: 0, discLimit: 0, discFuture: 0, discLimitLate: 0, discAll5: 0, abstractWords: [], introWords: [], discWords: [] };

// Sentences: the same cut the library uses for passages, after the citation marks are taken out.
const CITE_MARK = /\u0000|\[\s*\d[\d,\s–-]*\]|\((?:[A-Z][A-Za-z'’-]+(?: et al\.?| and [A-Z][A-Za-z'’-]+)?,? \d{4}[a-z]?(?:; ?)?)+\)/g;
const sentencesOf = (text) => (text.match(/[^.!?]+(?:[.!?]+(?=\s+[A-Z(\d"']|$)|$)/g) || [text]).map((s) => s.trim()).filter((s) => s.split(/\s+/).length >= 3);
const wc = (s) => (s.match(/\S+/g) || []).length;
const frameOf = (s, n) => s.toLowerCase().replace(/[^a-z\s-]/g, ' ').trim().split(/\s+/).slice(0, n).join(' ');
const bucket = (w) => (w <= 15 ? 0 : w <= 25 ? 1 : w <= 35 ? 2 : w <= 50 ? 3 : 4);

let paperId = null;
let paper = null;
const flushPaper = () => {
  if (!paper) return;
  paperFacts.papers += 1;
  for (const s of SECTIONS) {
    if (!paper.sections.has(s)) continue;
    sec[s].papers += 1;
    for (const kind of ['open', 'close', 'any']) for (const f of paper.frames[s]?.[kind] || []) frames[s][kind].set(f, (frames[s][kind].get(f) || 0) + 1);
  }
  const intro = paper.intro;
  if (intro.length) {
    paperFacts.withIntro += 1;
    paperFacts.introWords.push(paper.words.introduction || 0);
    const pos = (k) => intro.findIndex((p) => p[k]);
    const [pp, gg, aa] = [pos('problem'), pos('gap'), pos('aim')];
    if (pp >= 0) paperFacts.introProblem += 1;
    if (gg >= 0) paperFacts.introGap += 1;
    if (aa >= 0) paperFacts.introAim += 1;
    if (pp >= 0 && gg >= 0 && aa >= 0) { paperFacts.introAll += 1; if (pp <= gg && gg <= aa) paperFacts.introOrdered += 1; }
    if (gg >= 0 && aa >= 0 && gg <= aa) paperFacts.gapBeforeAim += 1;
    if (aa >= 0 && aa === intro.length - 1) paperFacts.aimInLastIntroPassage += 1;
  }
  const disc = paper.disc;
  if (disc.length) {
    paperFacts.withDiscussion += 1;
    paperFacts.discWords.push(paper.words.discussion || 0);
    if (disc[0].main) paperFacts.discMainFirst += 1;
    const li = disc.findIndex((p) => p.limit);
    if (li >= 0) { paperFacts.discLimit += 1; if (li >= Math.floor(disc.length / 2)) paperFacts.discLimitLate += 1; }
    if (disc.some((p) => p.future)) paperFacts.discFuture += 1;
    if (['main', 'compare', 'explain', 'limit', 'imply'].every((k) => disc.some((p) => p[k]))) paperFacts.discAll5 += 1;
  }
  if (paper.words.abstract) paperFacts.abstractWords.push(paper.words.abstract);
};

let n = 0;
let withText = 0;
for await (const line of lines) {
  if (!line) continue;
  if (n >= LIMIT) break;
  n += 1;
  const r = JSON.parse(line);
  const raw = typeof r.text === 'string' ? r.text : '';
  if (raw.length < 40) continue;
  withText += 1;
  if (r.paperId !== paperId) {
    flushPaper();
    paperId = r.paperId;
    paper = { sections: new Set(), frames: {}, intro: [], disc: [], words: {} };
  }
  const s = SECTIONS.includes(r.sectionType) ? r.sectionType : 'other';
  const c = sec[s];
  const text = raw.replace(/\s+/g, ' ');
  const plain = text.replace(CITE_MARK, ' ').replace(/\s+/g, ' ');
  const sents = sentencesOf(plain);
  if (!sents.length) continue;
  paper.sections.add(s);
  paper.words[s] = (paper.words[s] || 0) + wc(plain);
  const pf = (paper.frames[s] ||= { open: new Set(), close: new Set(), any: new Set() });
  c.passages += 1;
  c.paraSentences[Math.min(sents.length, 6) - 1] += 1;
  const hasCiteRaw = (frag) => /\u0000|\[\s*\d/.test(frag) || /\([A-Z][A-Za-z'’-]+(?: et al\.?)?,? \d{4}/.test(frag);
  // The raw sentences, to tell where citations stood.
  const rawSents = sentencesOf(text.replace(/\u0000/g, ' [0] '));
  sents.forEach((t, i) => {
    const w = wc(t);
    c.sentences += 1; c.words += w; c.sLen[bucket(w)] += 1;
    if (HEDGE.test(t)) c.hedge += 1;
    if (BOOST.test(t)) c.boost += 1;
    if (FIRST.test(t)) c.first += 1;
    if (PASSIVE.test(t)) c.passive += 1;
    if (NUMBER.test(t)) c.number += 1;
    if (STAT.test(t)) c.stat += 1;
    if (TRANS.test(t.split(/\s+/).slice(0, 4).join(' '))) c.trans += 1;
    if (STOCK.test(t)) c.stock += 1;
    if (rawSents[i] && hasCiteRaw(rawSents[i])) c.cite += 1;
    for (const [k, re] of Object.entries(MOVES)) if (re.test(t)) c.moves[k] += 1;
    const f2 = frameOf(t, 2);
    if (f2.split(' ').length === 2) pf.any.add(f2);
  });
  const first = sents[0];
  const last = sents[sents.length - 1];
  const fw = wc(first);
  c.open.n += 1; c.open.words += fw;
  if (DATA_FIRST.test(first)) c.open.dataFirst += 1;
  if (NUMBER.test(first)) c.open.hasNumber += 1;
  if (rawSents[0] && hasCiteRaw(rawSents[0])) c.open.hasCite += 1;
  if (fw <= 12) c.open.short += 1;
  if (fw > 35) c.open.long += 1;
  if (TRANS.test(first.split(/\s+/).slice(0, 4).join(' '))) c.open.trans += 1;
  const f3 = frameOf(first, 3);
  if (f3.split(' ').length === 3) pf.open.add(f3);
  if (sents.length > 1) {
    c.close.n += 1;
    if (NUMBER.test(last)) c.close.hasNumber += 1;
    const rl = rawSents[rawSents.length - 1] || '';
    if (hasCiteRaw(rl)) c.close.hasCite += 1;
    if (/\[0\]\s*[.!?]?\s*$|\]\s*[.!?]?\s*$|\d{4}[a-z]?\)\s*[.!?]?\s*$/.test(rl)) c.close.endsCite += 1;
    if (LINK_CLOSE.test(last)) c.close.link += 1;
    if (HEDGE.test(last)) c.close.hedge += 1;
    const l3 = frameOf(last, 3);
    if (l3.split(' ').length === 3) pf.close.add(l3);
  }
  const has = Object.fromEntries(Object.entries(MOVES).map(([k, re]) => [k, re.test(plain)]));
  for (const k of Object.keys(MOVES)) if (has[k]) c.movePassages[k] += 1;
  if (s === 'introduction') paper.intro.push(has);
  if (s === 'discussion') {
    paper.disc.push(has);
    discussion.passages += 1;
    const interp = has.explain || has.compare || has.imply;
    if (!interp && sents.some((t) => NUMBER.test(t))) discussion.describeOnly += 1;
    if (has.explain) discussion.explain += 1;
    if (has.compare) discussion.compare += 1;
    if (has.imply) discussion.imply += 1;
    if (has.explain && has.compare) discussion.allThree += 1;
  }
  if (n % 200000 === 0) console.log(`read ${n} passages (${withText} with text), ${Math.round((Date.now() - t0) / 1000)} s`);
}
flushPaper();

// ------------------------------------------------------------------ the report
const pct = (a, b) => (b ? Math.round((1000 * a) / b) / 10 : null);
const median = (xs) => { if (!xs.length) return null; const a = [...xs].sort((x, y) => x - y); return a[Math.floor(a.length / 2)]; };
const q = (xs, p) => { if (!xs.length) return null; const a = [...xs].sort((x, y) => x - y); return a[Math.floor((a.length - 1) * p)]; };
const top = (m, k = 25) => [...m.entries()].filter(([, v]) => v >= MIN_PAPERS).sort((a, b) => b[1] - a[1]).slice(0, k);
const sections = {};
for (const s of SECTIONS) {
  const c = sec[s];
  if (!c.passages) continue;
  sections[s] = {
    papers: c.papers, passages: c.passages, sentences: c.sentences,
    meanSentenceWords: Math.round((10 * c.words) / c.sentences) / 10,
    sentenceWords: { upTo15: pct(c.sLen[0], c.sentences), '16to25': pct(c.sLen[1], c.sentences), '26to35': pct(c.sLen[2], c.sentences), '36to50': pct(c.sLen[3], c.sentences), over50: pct(c.sLen[4], c.sentences) },
    perSentence: { hedge: pct(c.hedge, c.sentences), boost: pct(c.boost, c.sentences), firstPerson: pct(c.first, c.sentences), passive: pct(c.passive, c.sentences), number: pct(c.number, c.sentences), stat: pct(c.stat, c.sentences), cited: pct(c.cite, c.sentences), opensWithTransition: pct(c.trans, c.sentences), stockPhrase: pct(c.stock, c.sentences) },
    paragraphOpen: { meanWords: Math.round((10 * c.open.words) / c.open.n) / 10, dataFirst: pct(c.open.dataFirst, c.open.n), hasNumber: pct(c.open.hasNumber, c.open.n), hasCitation: pct(c.open.hasCite, c.open.n), upTo12Words: pct(c.open.short, c.open.n), over35Words: pct(c.open.long, c.open.n), opensWithTransition: pct(c.open.trans, c.open.n) },
    paragraphClose: { hasNumber: pct(c.close.hasNumber, c.close.n), hasCitation: pct(c.close.hasCite, c.close.n), endsOnCitation: pct(c.close.endsCite, c.close.n), linkOrInterpret: pct(c.close.link, c.close.n), hedged: pct(c.close.hedge, c.close.n) },
    movesPer1000Sentences: Object.fromEntries(Object.entries(c.moves).map(([k, v]) => [k, Math.round((10000 * v) / c.sentences) / 10])),
    passagesWithMove: Object.fromEntries(Object.entries(c.movePassages).map(([k, v]) => [k, pct(v, c.passages)])),
    framesOpen: top(frames[s].open), framesClose: top(frames[s].close, 15), framesAny: top(frames[s].any, 30),
  };
}
const P = paperFacts;
const types = {};
for (const x of papers) types[x.type || x.sourceClass || 'none'] = (types[x.type || x.sourceClass || 'none'] || 0) + 1;
const report = {
  run: RUN.run || null, paperTypes: types,
  read: n, withText, papersWithText: P.papers, seconds: Math.round((Date.now() - t0) / 1000), minPapersForAFrame: MIN_PAPERS,
  introduction: { papers: P.withIntro, medianWords: median(P.introWords), q1Words: q(P.introWords, 0.25), q3Words: q(P.introWords, 0.75), problem: pct(P.introProblem, P.withIntro), gap: pct(P.introGap, P.withIntro), aim: pct(P.introAim, P.withIntro), allThree: pct(P.introAll, P.withIntro), inOrderOfThoseWithAll: pct(P.introOrdered, P.introAll), gapBeforeAim: pct(P.gapBeforeAim, P.withIntro), aimInLastPart: pct(P.aimInLastIntroPassage, P.introAim) },
  discussion: { papers: P.withDiscussion, medianWords: median(P.discWords), q1Words: q(P.discWords, 0.25), q3Words: q(P.discWords, 0.75), opensWithMainFinding: pct(P.discMainFirst, P.withDiscussion), limitations: pct(P.discLimit, P.withDiscussion), limitationsInSecondHalf: pct(P.discLimitLate, P.discLimit), futureResearch: pct(P.discFuture, P.withDiscussion), allFiveMoves: pct(P.discAll5, P.withDiscussion),
    passages: discussion.passages, describeOnlyPassages: pct(discussion.describeOnly, discussion.passages), explainPassages: pct(discussion.explain, discussion.passages), comparePassages: pct(discussion.compare, discussion.passages), implyPassages: pct(discussion.imply, discussion.passages), explainAndCompare: pct(discussion.allThree, discussion.passages) },
  abstract: { papers: P.abstractWords.length, medianWords: median(P.abstractWords), q1Words: q(P.abstractWords, 0.25), q3Words: q(P.abstractWords, 0.75) },
  sections,
};
console.log('WRITING_MODEL_BEGIN');
console.log(JSON.stringify(report));
console.log('WRITING_MODEL_END');
console.log(`done in ${report.seconds} s`);
