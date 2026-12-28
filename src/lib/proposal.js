// Research proposal engine: templates with word targets, section
// completeness detection, real sample-size formulas, timeline and
// document assembly. Pure functions — tested.

import { prevalencePlan } from './sampleplanning.js';

export const TEMPLATES = [
  {
    id: 'thesis',
    name: 'Thesis proposal (MSc / PhD)',
    ar: 'مقترح رسالة',
    sections: [
      { id: 'title', name: 'Title', hint: 'Specific, searchable, names population and outcome', words: 25 },
      { id: 'background', name: 'Background & rationale', hint: 'The problem, its size, why now, why here', words: 400 },
      { id: 'gap', name: 'Research gap', hint: 'What is not known — the sentence your study exists for', words: 120 },
      { id: 'question', name: 'Research question & objectives', hint: 'One primary question (PICO for interventions, PECO for exposures, or another suitable framework), specific objectives under it', words: 150 },
      { id: 'litreview', name: 'Literature review', hint: 'Thematic synthesis of what is known, ending at the gap', words: 800 },
      { id: 'methods', name: 'Methodology', hint: 'Design, setting, population, sampling, variables, tools, analysis', words: 700 },
      { id: 'ethics', name: 'Ethical considerations', hint: 'Consent, confidentiality, approvals, vulnerable groups', words: 150 },
      { id: 'significance', name: 'Expected significance', hint: 'Who benefits and how practice or policy changes', words: 120 },
    ],
  },
  {
    id: 'sr',
    name: 'Systematic review protocol (PRISMA-P)',
    ar: 'بروتوكول مراجعة منهجية',
    sections: [
      { id: 'title', name: 'Title', hint: 'Identify it as a systematic review protocol', words: 25 },
      { id: 'rationale', name: 'Rationale', hint: 'Why this review, why now, what previous reviews missed', words: 300 },
      { id: 'question', name: 'Review question (appropriate framework)', hint: 'Population, intervention/exposure, comparator, outcomes', words: 120 },
      { id: 'eligibility', name: 'Eligibility criteria', hint: 'Designs, populations, interventions, outcomes, languages, dates', words: 250 },
      { id: 'sources', name: 'Information sources & search', hint: 'Databases, grey literature, draft strategy for one database', words: 250 },
      { id: 'selection', name: 'Selection & data extraction', hint: 'Dual screening, conflict resolution, extraction fields', words: 250 },
      { id: 'rob', name: 'Risk of bias & certainty', hint: 'RoB 2 / ROBINS-I / Newcastle-Ottawa; GRADE', words: 150 },
      { id: 'synthesis', name: 'Synthesis plan', hint: 'Narrative vs meta-analysis, subgroups, sensitivity analyses', words: 250 },
      { id: 'registration', name: 'Registration & amendments', hint: 'PROSPERO/OSF before screening; how amendments are logged', words: 80 },
    ],
  },
  {
    id: 'clinical',
    name: 'Clinical study protocol (SPIRIT-lite)',
    ar: 'بروتوكول دراسة سريرية',
    sections: [
      { id: 'title', name: 'Title', hint: 'Design, intervention, population in one line', words: 25 },
      { id: 'background', name: 'Background & justification', hint: 'Burden, current practice, equipoise', words: 400 },
      { id: 'objectives', name: 'Objectives & outcomes', hint: 'Primary outcome first, measured how and when', words: 200 },
      { id: 'design', name: 'Trial design & setting', hint: 'Parallel/crossover, sites, recruitment period', words: 200 },
      { id: 'participants', name: 'Participants', hint: 'Inclusion/exclusion, recruitment, consent', words: 250 },
      { id: 'intervention', name: 'Intervention & comparator', hint: 'Exact dose, duration, adherence, co-interventions', words: 250 },
      { id: 'samplesize', name: 'Sample size', hint: 'Assumptions stated so a reviewer can reproduce the number', words: 120 },
      { id: 'analysis', name: 'Statistical analysis', hint: 'Populations, models, missing data, interim analyses', words: 250 },
      { id: 'ethics', name: 'Ethics & safety', hint: 'Approvals, adverse events, stopping rules', words: 200 },
    ],
  },
  {
    id: 'grant',
    name: 'Grant proposal',
    ar: 'مقترح تمويل',
    sections: [
      { id: 'title', name: 'Title', hint: 'Memorable and precise', words: 20 },
      { id: 'summary', name: 'Lay summary', hint: 'For a non-specialist reviewer: problem, plan, payoff', words: 250 },
      { id: 'need', name: 'Need & context', hint: 'Evidence of the problem and who it affects', words: 400 },
      { id: 'aims', name: 'Aims & work packages', hint: 'Numbered aims, each with deliverables', words: 400 },
      { id: 'methods', name: 'Approach', hint: 'Methods per work package, risks and mitigations', words: 600 },
      { id: 'impact', name: 'Impact & dissemination', hint: 'Pathways to practice, policy, and the community', words: 250 },
      { id: 'team', name: 'Team & feasibility', hint: 'Why this team, why now, track record', words: 200 },
    ],
  },
];

const SECTION_SIGNALS = {
  title: ['title'],
  background: ['background', 'introduction', 'rationale', 'burden'],
  gap: ['gap', 'not known', 'unknown', 'limited evidence', 'no studies'],
  question: ['research question', 'objective', 'aim', 'pico', 'peco', 'hypothesis'],
  litreview: ['literature review', 'previous studies', 'evidence'],
  methods: ['methodology', 'methods', 'study design', 'sampling', 'data collection'],
  ethics: ['ethic', 'consent', 'confidential', 'approval'],
  significance: ['significance', 'impact', 'benefit'],
  eligibility: ['eligibility', 'inclusion criteria', 'exclusion'],
  sources: ['database', 'pubmed', 'search strategy', 'information sources'],
  selection: ['screening', 'data extraction', 'selection'],
  rob: ['risk of bias', 'grade', 'quality assessment'],
  synthesis: ['meta-analysis', 'synthesis', 'heterogeneity'],
  registration: ['prospero', 'registration', 'osf'],
  objectives: ['objective', 'primary outcome'],
  design: ['trial design', 'randomi', 'setting'],
  participants: ['participants', 'inclusion', 'recruitment'],
  intervention: ['intervention', 'comparator', 'control group'],
  samplesize: ['sample size', 'power', 'alpha'],
  analysis: ['statistical analysis', 'analysis plan', 'regression'],
  summary: ['summary', 'abstract'],
  need: ['need', 'context', 'problem'],
  aims: ['aims', 'work package', 'deliverable'],
  impact: ['impact', 'dissemination'],
  team: ['team', 'investigator', 'feasibility'],
  rationale: ['rationale', 'background'],
};

/** Which template sections a pasted proposal already covers. */
export function detectSections(text, template) {
  const lower = ` ${String(text).toLowerCase()} `;
  return template.sections.map((section) => {
    const signals = SECTION_SIGNALS[section.id] || [section.name.toLowerCase()];
    return { ...section, present: signals.some((s) => lower.includes(s)) };
  });
}

const Z_ALPHA = { 90: 1.645, 95: 1.96, 99: 2.576 };
// Keep full quantile precision for power, especially near integer boundaries.
const Z_BETA = { 80: 0.8416212335729143, 90: 1.2815515655446004 };
const Z_POWER_ALPHA = { 90: 1.6448536269514722, 95: 1.959963984540054, 99: 2.5758293035489004 };

/** Cochran prevalence sample size. p and margin as proportions. */
export function sampleSizePrevalence({ p = 0.5, margin = 0.05, confidence = 95, dropout = 0, population = 0 } = {}) {
  const z = Z_ALPHA[confidence] || 1.96;
  const result = prevalencePlan({ p, margin, z, dropout, population });
  if (!result) return null;
  return { ...result, formula: `n = Z²·p(1−p)/d² = ${z}²·${p}·${(1 - p).toFixed(2)}/${margin}²${Number(population) > 0 ? `; FPC: n₀/[1+(n₀−1)/${Number(population)}]` : ''}` };
}

/** Two independent proportions, per group. */
export function sampleSizeTwoProportions({ p1, p2, confidence = 95, power = 80, dropout = 0 } = {}) {
  if (!(p1>0 && p1<1 && p2>0 && p2<1 && p1!==p2 && dropout>=0 && dropout<1)) return null;
  const za = Z_POWER_ALPHA[confidence] || Z_POWER_ALPHA[95];
  const zb = Z_BETA[power] || Z_BETA[80];
  const pbar = (p1 + p2) / 2;
  const numerator = (za * Math.sqrt(2 * pbar * (1 - pbar)) + zb * Math.sqrt(p1 * (1 - p1) + p2 * (1 - p2))) ** 2;
  const perGroup = Math.ceil(numerator / ((p1 - p2) ** 2));
  return {
    perGroup,
    total: perGroup * 2,
    withDropout: Math.ceil(perGroup / (1 - dropout)) * 2,
    formula: `per group = [Zα/2√(2p̄q̄) + Zβ√(p₁q₁+p₂q₂)]²/(p₁−p₂)², α=${100 - confidence}%, power=${power}%`,
  };
}

/** Two independent means, per group. */
export function sampleSizeTwoMeans({ delta, sd, confidence = 95, power = 80, dropout = 0 } = {}) {
  if (!(Number.isFinite(delta) && delta!==0 && Number.isFinite(sd) && sd>0 && dropout>=0 && dropout<1)) return null;
  const za = Z_POWER_ALPHA[confidence] || Z_POWER_ALPHA[95];
  const zb = Z_BETA[power] || Z_BETA[80];
  const perGroup = Math.ceil((2 * sd * sd * (za + zb) ** 2) / (delta * delta));
  return {
    perGroup,
    total: perGroup * 2,
    withDropout: Math.ceil(perGroup / (1 - dropout)) * 2,
    formula: `per group = 2σ²(Zα/2+Zβ)²/Δ², σ=${sd}, Δ=${delta}, power=${power}%`,
  };
}

export const DEFAULT_PHASES = [
  { name: 'Literature & protocol finalisation', months: 1 },
  { name: 'Ethics approval', months: 1 },
  { name: 'Recruitment & data collection', months: 4 },
  { name: 'Data entry & cleaning', months: 1 },
  { name: 'Analysis', months: 1 },
  { name: 'Writing & dissemination', months: 2 },
];

/** Sequential phases → dated tasks from a start date. */
export function buildTimeline(phases, startDate = new Date()) {
  let cursor = new Date(startDate);
  return phases.map((phase) => {
    const start = new Date(cursor);
    const end = new Date(cursor);
    end.setMonth(end.getMonth() + phase.months);
    cursor = new Date(end);
    return { ...phase, start, end };
  });
}

/** The last month a phase covers: a phase of one month that starts in April ends in April. */
export function endMonth(phase = {}) {
  const t = new Date(phase.start);
  if (Number.isNaN(t.getTime())) return null;
  return new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth() + Math.max(1, Number(phase.months) || 1) - 1, 1, 12));
}
const monthYear = (x) => { const t = new Date(x); return Number.isNaN(t.getTime()) ? '' : t.toLocaleDateString('en-GB', { month: 'short', year: 'numeric', timeZone: 'UTC' }); };

/** The currencies a budget can be in. */
export const CURRENCIES = ['USD', 'EUR', 'GBP', 'SDG', 'EGP', 'SAR', 'AED', 'QAR', 'KWD', 'JOD', 'LYD', 'SSP', 'ETB', 'KES', 'UGX', 'TZS', 'RWF', 'NGN', 'GHS', 'ZAR', 'INR', 'PKR', 'BDT', 'CAD', 'AUD'];
/** An amount with its currency, when one is chosen. */
export const money = (n, currency = '') => `${currency ? `${currency} ` : ''}${Number(n || 0).toLocaleString('en')}`;

export const wordCount = (text = '') => String(text).trim().split(/\s+/).filter(Boolean).length;

/** Assemble the full proposal document as markdown. */
/** The section a template uses for the literature review (its own name for it). */
export function litSectionOf(template) {
  const ids = ['litreview', 'background', 'rationale', 'need'];
  for (const id of ids) { const sec = template?.sections?.find((x) => x.id === id); if (sec) return sec; }
  return null;
}

export function assembleDocument(proposal, references = []) {
  const template = TEMPLATES.find((t) => t.id === proposal.templateId) || TEMPLATES[0];
  const lines = [`# ${proposal.title || 'Research Proposal'}`, ''];
  if (proposal.pico?.population) {
    const { population, intervention, comparator, outcome } = proposal.pico;
    // The saved four slots are shared by legacy intervention/exposure questions.
    // Use an explicit framework or known design; do not infer it from a title.
    const explicit = String(proposal.pico.framework || proposal.framework || '').toUpperCase();
    const design = proposal.chain?.f?.design || proposal.design;
    const trial = ['rct', 'crct', 'stepped', 'beforeafter'].includes(design);
    const exposure = ['cohort', 'casecontrol', 'cross'].includes(design) && intervention && comparator;
    const framework = ['PICO', 'PECO'].includes(explicit) ? explicit
      : explicit ? 'Question elements'
        : trial || (!design && template.id === 'clinical') ? 'PICO'
          : exposure ? 'PECO' : !design && intervention && comparator ? 'PICO/PECO (as appropriate)' : 'Question elements';
    const measure = framework === 'PICO' ? 'Intervention' : framework === 'PECO' ? 'Exposure' : 'Intervention/Exposure';
    const entries = [`Population: ${population}`, intervention && `${measure}: ${intervention}`, comparator && `Comparator: ${comparator}`, outcome && `Outcome: ${outcome}`].filter(Boolean);
    lines.push(`**${framework}** — ${entries.join('; ')}`, '');
  }
  for (const section of template.sections) {
    const body = proposal.sections?.[section.id]?.trim();
    if (!body) continue;
    lines.push(`## ${section.name}`, '', body, '');
  }
  if (proposal.sampleSizeText) lines.push('## Sample size calculation', '', proposal.sampleSizeText, '');
  if (proposal.timeline?.length) {
    lines.push('## Timeline', '');
    for (const phase of proposal.timeline) {
      lines.push(`- ${phase.name}: ${phase.months} month${phase.months === 1 ? '' : 's'} (${monthYear(phase.start)} to ${monthYear(endMonth(phase))})`);
    }
    lines.push('');
  }
  if (proposal.budget?.length) {
    lines.push('## Budget', '');
    let total = 0;
    for (const item of proposal.budget) {
      const lineTotal = (Number(item.qty) || 1) * (Number(item.cost) || 0);
      total += lineTotal;
      lines.push(`- ${item.name}: ${item.qty} × ${item.cost} = ${money(lineTotal, proposal.currency)}`);
    }
    lines.push(`- **Total: ${money(total, proposal.currency)}**`, '');
  }
  // The literature review drafted from real papers brings its own numbered list:
  // only the papers its sentences cite. Library papers cited by name elsewhere follow it.
  if (proposal.litRefs?.length) {
    lines.push('## References', '', ...proposal.litRefs, '');
    if (references.length) lines.push('## Other sources from your Library', '', ...references.map((r) => `- ${r}`), '');
  } else if (references.length) {
    lines.push('## References', '', ...references.map((r, i) => `${i + 1}. ${r}`), '');
  }
  return lines.join('\n');
}
