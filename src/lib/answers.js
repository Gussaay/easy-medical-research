// Evidence answers: the pure parts of "Ask the evidence".
// Search results from PubMed, Semantic Scholar and OpenAlex are merged,
// labelled by study type and ranked so the strongest evidence leads.
// The AI then reads only those papers; this file turns its reply into a
// consensus meter and a per-paper finding. Nothing here invents a paper.

export const KINDS = [
  { id: 'guideline', en: 'Guideline', ar: 'دليل إرشادي', level: 1 },
  { id: 'meta', en: 'Meta-analysis', ar: 'تحليل تجميعي', level: 1 },
  { id: 'sr', en: 'Systematic review', ar: 'مراجعة منهجية', level: 1 },
  { id: 'rct', en: 'Randomised trial', ar: 'تجربة معشاة', level: 2 },
  { id: 'cohort', en: 'Cohort', ar: 'دراسة أترابية', level: 3 },
  { id: 'case-control', en: 'Case-control', ar: 'دراسة حالات وشواهد', level: 3 },
  { id: 'cross-sectional', en: 'Cross-sectional', ar: 'دراسة مقطعية', level: 4 },
  { id: 'case', en: 'Case report', ar: 'تقرير حالة', level: 5 },
  { id: 'protocol', en: 'Study protocol (no results)', ar: 'بروتوكول دراسة (بلا نتائج)', level: 5 },
  { id: 'review', en: 'Narrative review', ar: 'مراجعة سردية', level: 5 },
  { id: 'other', en: 'Other study', ar: 'دراسة أخرى', level: 5 },
];

const kindById = Object.fromEntries(KINDS.map((k) => [k.id, k]));

/** The study type, from the database's own labels first, then the words. */
export function studyKind(paper = {}) {
  // "ClinicalTrial" and "MetaAnalysis" (Semantic Scholar's labels) read as "clinical trial" and "meta analysis"
  const types = (paper.types || []).join(' ').replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase();
  const title = (paper.title || '').toLowerCase();
  const text = `${title} ${(paper.abstract || '').slice(0, 1500)}`.toLowerCase();
  const has = (re) => re.test(types) || re.test(text);
  // A protocol describes a study still to be done, so it has no results (Dr Qusay's retest, 2026-12-16:
  // "Protocol for an Open-Label Randomized Controlled Trial" showed as a guideline).
  if (/\bstudy protocol|trial protocol|clinical trial protocol/.test(types) || /^(a |the )?(study |trial )?protocol\b|\bprotocol (for|of) (an? |the )?(open-label |pilot |multi-?cent(er|re) |cluster )*(randomi[sz]ed|controlled|clinical|cohort|prospective|study|trial)|: (a |the )?(study |trial )?protocol\b/.test(title)) return 'protocol';
  // A Cochrane review, or a title that names a systematic review or meta-analysis, is one,
  // whatever other label a database put on it (Dr Qusay's retest, 2026-12-16: a Cochrane review
  // showed as a randomised trial).
  const journal = (paper.journal || '').toLowerCase();
  if (/meta-?\s?analys/.test(title)) return 'meta';
  if (/cochrane database|cochrane review/.test(`${journal} ${title}`) || /systematic (literature )?review/.test(title)) return 'sr';
  // A title that calls the paper a review, scoping or narrative, is a review, even when its
  // abstract talks about meta-analyses (a literature review showed as a meta-analysis).
  if (/\b(narrative|literature|scoping|state-of-the-art|clinical|an? (updated? )?|brief) review\b|\breview of\b|: (a )?review\b|\boverview\b/.test(title)) return 'review';
  // The database's own label for the paper's design comes next.
  if (/practice guideline|(^|\s)guideline\b|consensus statement/.test(types)) return 'guideline';
  if (/meta-?\s?analys/.test(types)) return 'meta';
  if (/systematic review/.test(types)) return 'sr';
  // A study that only drew its children from a trial is not the trial (Dr Qusay's live test, 2026-12-16:
  // "This observational study was part of a randomized … trial" showed as a randomised trial).
  const fromATrial = !/randomi[sz]|\btrial\b/.test(title) && /\b(this|the present|our|the current) (observational|cross-sectional|cohort|case-control|prospective|retrospective) (study|analysis)\b|\b(secondary|post[- ]hoc|ancillary|nested) (analysis|analyses|study)\b|\b(was|were) (part of|nested (in|within)|conducted within|embedded in) (a|an|the) [^.]{0,80}(randomi[sz]ed|trial)\b|\bdata (from|of) (a|an|the) [^.]{0,60}(randomi[sz]ed|trial)\b/.test(text);
  if (!fromATrial && /randomi[sz]ed controlled trial|clinical trial/.test(types)) return 'rct';
  // A guideline names itself in its title. A trial's abstract often says it followed
  // "WHO recommendations for…", which made trials show as guidelines (Dr Qusay's retest, 2026-12-16).
  if (/\b(clinical practice guideline|guidelines? (for|on)|recommendations? (for|from|on)|consensus statement)\b/.test(title)) return 'guideline';
  // From the abstract only what the authors say they did, not a mention of others' meta-analyses.
  const did = (what) => new RegExp(`\\b(we|this|our|the present|the current) (study |paper )?(conducted|performed|undertook|did|carried out|report|present|is) (a|an|the)? ?(updated )?${what}|\\b${what} (was|were) (conducted|performed|undertaken|carried out)|^[^.]{0,80}\\b${what} (and|of)\\b`, 'i').test(text);
  if (did('(systematic review and )?meta-?analys[ie]s')) return 'meta';
  if (did('systematic (literature )?review') || /cochrane/.test(types)) return 'sr';
  if (/\breview\b/.test(types)) return 'review';
  if (!fromATrial && /\brandomi[sz]ed\b|\brandomly (assigned|allocated)\b/.test(text)) return 'rct';
  if (/\bcohort\b|\bprospective(ly)? (study|followed)|\blongitudinal\b/.test(text)) return 'cohort';
  if (/case-control|case control/.test(text)) return 'case-control';
  if (/cross-sectional|cross sectional|\bsurvey\b|prevalence study/.test(text)) return 'cross-sectional';
  if (/case report|case reports/.test(types) || /\b(we|here we) (report|describe|present) (a|an|the) (case|\d+-(year|month|day)-old)/.test(text)) return 'case';
  if (/\breview\b/.test(types) || /\b(narrative|literature) review\b/.test(text)) return 'review';
  return 'other';
}

export const kindInfo = (id) => kindById[id] || kindById.other;

/** The number of people studied, when the abstract says it plainly. */
export function sampleSize(abstract = '') {
  const text = abstract.replace(/,(\d{3})/g, '$1');
  const candidates = [];
  for (const m of text.matchAll(/\b[nN]\s*=\s*(\d{2,7})\b/g)) candidates.push(Number(m[1]));
  for (const m of text.matchAll(/\b(\d{2,7})\s+(?:\w+\s){0,2}(?:children|patients|participants|infants|neonates|newborns|adults|women|men|subjects|individuals|cases|mothers|adolescents|students|households|people)\b/gi)) candidates.push(Number(m[1]));
  for (const m of text.matchAll(/\b(\d{1,4})\s+(?:randomi[sz]ed (?:controlled )?trials|studies|trials)\b/gi)) candidates.push(-Number(m[1]));
  const people = candidates.filter((n) => n > 0 && n < 5_000_000 && !(n >= 1900 && n <= 2100));
  const studies = candidates.filter((n) => n < 0).map((n) => -n);
  return {
    people: people.length ? Math.max(...people) : null,
    studies: studies.length ? Math.max(...studies) : null,
  };
}

const norm = (s = '') => s.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

/** One list from several sources: the same paper found twice is kept once, with the richer copy. */
export function mergePapers(lists) {
  const byKey = new Map();
  for (const paper of lists.flat()) {
    if (!paper?.title) continue;
    const key = paper.doi ? `doi:${paper.doi.toLowerCase()}` : paper.pmid ? `pmid:${paper.pmid}` : `t:${norm(paper.title).slice(0, 90)}`;
    const altKey = `t:${norm(paper.title).slice(0, 90)}`;
    const existing = byKey.get(key) || byKey.get(altKey);
    if (!existing) {
      byKey.set(key, paper);
      byKey.set(altKey, paper);
      continue;
    }
    for (const field of ['abstract', 'doi', 'pmid', 'journal', 'url']) {
      if (!existing[field] && paper[field]) existing[field] = paper[field];
    }
    if ((paper.citations ?? -1) > (existing.citations ?? -1)) {
      if (!existing.citationsFrom) existing.citationsFrom = existing.source;
      existing.citations = paper.citations;
      existing.citationsFrom = paper.citationsFrom || paper.source;
    }
    existing.types = [...new Set([...(existing.types || []), ...(paper.types || [])])];
  }
  return [...new Set(byKey.values())];
}

/**
 * Strongest first: study design, then whether there is an abstract to read,
 * then how recent, then how often it is cited.
 */
export function rankPapers(papers, { now = new Date().getFullYear(), clinical = false } = {}) {
  return papers
    .map((p) => {
      const kind = studyKind(p);
      const info = kindInfo(kind);
      const age = p.year ? Math.max(0, now - p.year) : 15;
      const score = (6 - info.level) * 10
        + (p.abstract ? 8 : -20)
        + Math.max(0, 10 - age) * (clinical ? 1.2 : 0.6)
        + Math.min(10, Math.log10((p.citations || 0) + 1) * 4)
        + (clinical && kind === 'guideline' ? 12 : 0);
      return { ...p, kind, level: info.level, n: sampleSize(p.abstract), score };
    })
    .sort((a, b) => b.score - a.score);
}

/** How many papers sit at each level of the evidence pyramid. */
/**
 * A grade from the study design alone (Musa's package, C6): A for guidelines, systematic
 * reviews and meta-analyses, B for randomised trials, C for cohort and case-control
 * studies, D for the rest. A protocol has no results, so it gets no grade.
 * It says nothing about how well a study was done.
 */
export function designGrade(paper = {}) {
  const kind = paper.kind || studyKind(paper);
  if (kind === 'protocol') return '';
  return ['', 'A', 'B', 'C', 'D', 'D'][kindInfo(kind).level] || 'D';
}

export function pyramid(papers) {
  const counts = {};
  for (const p of papers) counts[p.kind || studyKind(p)] = (counts[p.kind || studyKind(p)] || 0) + 1;
  return KINDS.filter((k) => counts[k.id]).map((k) => ({ ...k, count: counts[k.id] }));
}

export const VERDICTS = ['yes', 'possibly', 'mixed', 'no'];

/**
 * Read the AI's reply. It is asked for lines like
 *   P3: YES | Zinc shortened diarrhoea by about a day
 * then a line "SUMMARY:" and the written answer. A reply that is not a
 * yes/no question says "TYPE: OPEN" and gets no meter.
 */
export function parseConsensus(text = '', count = 0) {
  const findings = {};
  const lines = text.split('\n');
  let summaryAt = lines.findIndex((l) => /^\s*\**\s*SUMMARY\s*:?\s*\**\s*$/i.test(l) || /^\s*\**SUMMARY\**\s*:/i.test(l));
  for (const line of lines.slice(0, summaryAt < 0 ? lines.length : summaryAt)) {
    const m = line.match(/^\s*[-*]?\s*\**P(?:aper)?\s*(\d{1,2})\**\s*[:.)-]\s*\**(YES|NO|POSSIBLY|MIXED|UNCLEAR|N\/?A|NOT RELEVANT)\**\s*[|:—–-]?\s*(.*)$/i);
    if (!m) continue;
    const index = Number(m[1]) - 1;
    if (index < 0 || (count && index >= count)) continue;
    const raw = m[2].toLowerCase().replace(/\s+/g, ' ');
    const verdict = raw === 'yes' ? 'yes' : raw === 'no' ? 'no' : raw === 'possibly' ? 'possibly' : raw === 'mixed' ? 'mixed' : 'unclear';
    findings[index] = { verdict, finding: m[3].replace(/\*+/g, '').trim() };
  }
  const open = /TYPE:\s*OPEN/i.test(text);
  let summary = '';
  if (summaryAt >= 0) {
    const first = lines[summaryAt].replace(/^\s*\**SUMMARY\**\s*:?\s*\**/i, '').trim();
    summary = [first, ...lines.slice(summaryAt + 1)].join('\n').trim();
  } else {
    summary = lines.filter((l) => !/^\s*[-*]?\s*\**P(?:aper)?\s*\d{1,2}\**\s*[:.)-]/i.test(l) && !/TYPE:\s*(OPEN|YESNO)/i.test(l)).join('\n').trim();
  }
  const counted = Object.values(findings).filter((f) => VERDICTS.includes(f.verdict));
  const meter = open || counted.length < 2 ? null : Object.fromEntries(VERDICTS.map((v) => [v, Math.round((counted.filter((f) => f.verdict === v).length / counted.length) * 100)]));
  return { findings, summary, meter, counted: counted.length };
}

/** Is the question one that a yes or a no can answer? Used before asking. */
export function isYesNo(question = '') {
  return /^\s*(does|do|is|are|can|could|should|will|would|has|have|did|was|were|may|might)\b/i.test(question)
    || /^\s*(هل|أ)/.test(question);
}
