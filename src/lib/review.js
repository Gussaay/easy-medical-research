// Supervisor mode. A student sends a review pack (a JSON file) by WhatsApp or
// email; the supervisor opens it in the app, comments on each section, ticks the
// sign-off list and sends back a feedback file. Nothing passes through a server.

export const PACK_KIND = 'era-review-pack';
export const FEEDBACK_KIND = 'era-review-feedback';

export const SIGN_OFF = [
  { id: 'question', en: 'The research question is clear and answerable', ar: 'سؤال البحث واضح ويمكن الإجابة عنه' },
  { id: 'design', en: 'The study design fits the question', ar: 'تصميم الدراسة يناسب السؤال' },
  { id: 'sample', en: 'The sample size is justified', ar: 'حجم العينة مبرر' },
  { id: 'ethics', en: 'Ethics approval and consent are planned', ar: 'الموافقة الأخلاقية والموافقة المستنيرة مخطط لهما' },
  { id: 'analysis', en: 'The analysis plan matches the objectives', ar: 'خطة التحليل تطابق الأهداف' },
  { id: 'references', en: 'References are real, recent and relevant', ar: 'المراجع حقيقية وحديثة وذات صلة' },
  { id: 'writing', en: 'The writing is ready for the next stage', ar: 'الكتابة جاهزة للمرحلة التالية' },
];

const clip = (text, max = 20000) => String(text ?? '').slice(0, max);

/** Builds the pack from what is on the student's device. */
export function buildReviewPack({ student = '', note = '', project = null, proposalText = null, progress = [], papers = [], datasets = [], figures = [], formatRef = (p) => p.title, now = new Date() }) {
  const sections = [];
  if (proposalText != null) {
    sections.push({ id: 'proposal', title: 'Proposal', text: clip(proposalText).trim() || 'The proposal is empty so far.' });
  }
  if (papers.length) {
    sections.push({
      id: 'references', title: `References (${papers.length})`,
      text: clip(papers.slice(0, 150).map((p, i) => `${i + 1}. ${formatRef(p)}${p.retracted ? '  [RETRACTED]' : ''}`).join('\n')),
    });
  }
  if (datasets.length) {
    sections.push({
      id: 'data', title: 'Data collected',
      text: clip(datasets.map((d) => `${d.name}: ${(d.records || []).length} records, ${(d.fields || []).length} variables (${(d.fields || []).slice(0, 25).map((f) => f.label || f.name).join(', ')})`).join('\n')),
    });
  }
  if (figures.length) {
    sections.push({ id: 'figures', title: 'Figures', text: clip(figures.map((f) => `${f.name} (${f.kind === 'abstract' ? 'graphical abstract' : f.template || 'diagram'})`).join('\n')) });
  }
  if (progress.length) {
    sections.push({ id: 'progress', title: 'Progress so far', text: clip(progress.join('\n')) });
  }
  return {
    kind: PACK_KIND, version: 1,
    id: `${now.getTime().toString(36)}${Math.random().toString(36).slice(2, 6)}`,
    createdAt: now.toISOString(),
    student: clip(student, 120), note: clip(note, 2000),
    project: project ? { name: clip(project.name, 200), pathway: project.pathway || '' } : null,
    sections,
  };
}

function parseJson(text, kind, what) {
  let data;
  try { data = JSON.parse(text); } catch { throw new Error(`That file is not a ${what}.`); }
  if (data?.kind !== kind) throw new Error(`That file is not a ${what}.`);
  return data;
}

/** Reads a pack, keeping only plain text, so a file cannot carry anything else. */
export function parseReviewPack(text) {
  const data = parseJson(text, PACK_KIND, 'review pack');
  const sections = (Array.isArray(data.sections) ? data.sections : [])
    .filter((s) => s && typeof s.id === 'string')
    .slice(0, 20)
    .map((s) => ({ id: s.id.slice(0, 40), title: clip(s.title, 120), text: clip(s.text) }));
  return {
    kind: PACK_KIND, id: clip(data.id, 40), createdAt: clip(data.createdAt, 40),
    student: clip(data.student, 120), note: clip(data.note, 2000),
    project: data.project ? { name: clip(data.project.name, 200), pathway: clip(data.project.pathway, 20) } : null,
    sections,
  };
}

/** The supervisor's reply. */
export function buildFeedback(pack, { supervisor = '', comments = {}, checks = {}, overall = '', decision = 'revise', now = new Date() }) {
  return {
    kind: FEEDBACK_KIND, version: 1, packId: pack.id, project: pack.project?.name || '',
    supervisor: clip(supervisor, 120), at: now.toISOString(),
    decision: ['approve', 'revise'].includes(decision) ? decision : 'revise',
    overall: clip(overall, 5000),
    comments: pack.sections.filter((s) => comments[s.id]?.trim()).map((s) => ({ section: s.id, title: s.title, text: clip(comments[s.id], 5000) })),
    checks: SIGN_OFF.map((item) => ({ id: item.id, state: ['ok', 'fix'].includes(checks[item.id]) ? checks[item.id] : '' })),
  };
}

export function parseFeedback(text) {
  const data = parseJson(text, FEEDBACK_KIND, 'feedback file');
  return {
    kind: FEEDBACK_KIND, packId: clip(data.packId, 40), project: clip(data.project, 200),
    supervisor: clip(data.supervisor, 120), at: clip(data.at, 40),
    decision: data.decision === 'approve' ? 'approve' : 'revise', overall: clip(data.overall, 5000),
    comments: (Array.isArray(data.comments) ? data.comments : []).slice(0, 20).map((c) => ({ section: clip(c.section, 40), title: clip(c.title, 120), text: clip(c.text, 5000) })),
    checks: SIGN_OFF.map((item) => {
      const found = (Array.isArray(data.checks) ? data.checks : []).find((c) => c?.id === item.id);
      return { id: item.id, state: ['ok', 'fix'].includes(found?.state) ? found.state : '' };
    }),
  };
}

/** How far the sign-off list has got. */
export function signOffSummary(checks) {
  const ok = checks.filter((c) => c.state === 'ok').length;
  const fix = checks.filter((c) => c.state === 'fix').length;
  return { ok, fix, open: checks.length - ok - fix, total: checks.length, complete: ok === checks.length };
}
