// The trust report: one page that shows how far a piece of work can be
// trusted, built only from what this device has checked. Anything not yet
// checked says so; it never counts as a pass.

import { listSummary, summaryLine } from './refFlags.js';

const pct = (part, whole) => (whole ? Math.round((part / whole) * 100) : 0);

function grade(score) {
  if (score == null) return 'unchecked';
  if (score >= 0.9) return 'good';
  if (score >= 0.6) return 'warn';
  return 'bad';
}

export const AI_USES = [
  { id: 'language', en: 'Language editing and grammar', ar: 'تحرير اللغة والقواعد' },
  { id: 'translation', en: 'Translation', ar: 'الترجمة' },
  { id: 'search', en: 'Search strategy and finding papers', ar: 'استراتيجية البحث وإيجاد الأوراق' },
  { id: 'summaries', en: 'Summarising papers', ar: 'تلخيص الأوراق' },
  { id: 'drafting', en: 'Drafting text that I then rewrote', ar: 'صياغة نص أعدت كتابته' },
  { id: 'analysis', en: 'Help with the statistical analysis', ar: 'المساعدة في التحليل الإحصائي' },
];

/** The AI-use statement journals now ask for (ICMJE asks authors to disclose it). */
export function aiDisclosure(uses = [], tool = 'Easy Research Assistant (Google Gemini)') {
  const picked = AI_USES.filter((u) => uses.includes(u.id)).map((u) => u.en.toLowerCase());
  if (!picked.length) return 'No generative AI tools were used in preparing this work.';
  const list = picked.length > 1 ? `${picked.slice(0, -1).join(', ')} and ${picked.at(-1)}` : picked[0];
  return `The authors used ${tool} for ${list}. The authors reviewed and edited all output and take full responsibility for the content of this work.`;
}

/** Share of empty cells across datasets. */
export function dataCompleteness(datasets = []) {
  let cells = 0; let empty = 0; let records = 0;
  for (const d of datasets) {
    const fields = d.fields || [];
    for (const r of d.records || []) {
      records += 1;
      for (const f of fields) {
        cells += 1;
        const v = r.values?.[f.name];
        if (v == null || String(v).trim() === '') empty += 1;
      }
    }
  }
  return { records, cells, empty, complete: cells ? 1 - empty / cells : null };
}

/**
 * The report. Inputs are what the app already stores:
 * papers (Library), verifyRun (latest reference check counts), decisions
 * (claim to source checks), datasets, aiUses (what the author ticked),
 * originality (the author's own note that they ran the check).
 */
export function trustReport({ papers = [], verifyRun = null, decisions = {}, datasets = [], aiUses = null, originality = null }) {
  const items = [];

  const withId = papers.filter((p) => p.doi || p.pmid).length;
  items.push({
    id: 'identifiers', en: 'References with a DOI or PubMed ID', ar: 'مراجع لها DOI أو رقم PubMed',
    value: papers.length ? `${withId} of ${papers.length} (${pct(withId, papers.length)}%)` : 'No saved references yet',
    score: papers.length ? withId / papers.length : null, to: '/library',
    fix: 'Add the DOI or PubMed ID to each reference so anyone can find it.', fixAr: 'أضف DOI أو رقم PubMed لكل مرجع ليتمكن أي شخص من إيجاده.',
  });

  const checked = papers.filter((p) => p.doi && p.retracted !== undefined);
  const retracted = papers.filter((p) => p.retracted === true);
  const withDoi = papers.filter((p) => p.doi).length;
  items.push({
    id: 'retractions', en: 'Retraction check', ar: 'فحص السحب',
    value: !checked.length ? 'Not checked yet'
      : retracted.length ? `${retracted.length} retracted paper${retracted.length === 1 ? '' : 's'} in your references`
        : `${checked.length} of ${withDoi} DOIs checked, none retracted`,
    score: retracted.length ? 0 : checked.length ? checked.length / Math.max(withDoi, 1) : null, to: '/library',
    fix: retracted.length ? 'Remove retracted papers before you submit.' : 'Run Check retractions in your Library.',
    fixAr: retracted.length ? 'احذف الأوراق المسحوبة قبل الإرسال.' : 'شغّل فحص السحب في مكتبتك.',
  });

  // Reference flags from the same OpenAlex check: preprints, non-research items, uncited older papers, median year.
  const flags = listSummary(papers);
  const flagged = flags.counts.preprint + flags.counts['non-research'] + flags.counts.uncited;
  items.push({
    id: 'flags', en: 'Reference list flags', ar: 'علامات قائمة المراجع',
    value: !flags.checked ? (papers.length ? 'Not checked yet' : 'No saved references yet') : summaryLine(flags),
    score: !flags.checked ? null : Math.max(0, 1 - flagged / Math.max(flags.checked, 1)), to: '/library',
    fix: flagged ? 'Look at each flagged reference: a preprint or an editorial may be fine, but say so or replace it with a peer-reviewed paper.' : 'Run Check retractions in your Library; it also marks preprints and non-research items.',
    fixAr: flagged ? 'راجع كل مرجع عليه علامة: قد تكون النسخة الأولية أو الافتتاحية مقبولة، لكن وضّح ذلك أو استبدلها بورقة محكّمة.' : 'شغّل فحص السحب في مكتبتك، فهو يحدد أيضاً النسخ الأولية والمواد غير البحثية.',
  });

  const counts = verifyRun?.counts || {};
  const total = Object.values(counts).reduce((a, b) => a + b, 0);
  const good = (counts.verified || 0) + 0.5 * (counts['partially-verified'] || 0);
  items.push({
    id: 'verified', en: 'References matched to the index', ar: 'مراجع مطابقة لقواعد البيانات',
    // Every state is named, so the parts add up to the total, as on Verify references (testers on 1.0.68:
    // 46 + 14 + 5 = 65 shown "of 69", the 4 partly verified left out).
    value: total ? (() => {
      const named = (counts.verified || 0) + (counts['partially-verified'] || 0) + (counts.mismatch || 0) + (counts['no-index-record'] || 0) + (counts['could-not-check'] || 0);
      const other = total - named;
      return `${counts.verified || 0} verified, ${counts['partially-verified'] || 0} partly verified, ${counts.mismatch || 0} mismatched, ${(counts['no-index-record'] || 0) + (counts['could-not-check'] || 0)} not found${other ? `, ${other} other` : ''}, of ${total}`;
    })() : 'Not checked yet',
    score: total ? good / total : null, to: '/verify',
    fix: counts.mismatch ? 'Fix the mismatched references: the details differ from the index.' : 'Paste your reference list into Verify references.',
    fixAr: counts.mismatch ? 'صحح المراجع غير المطابقة لأن تفاصيلها تختلف عن قاعدة البيانات.' : 'الصق قائمة مراجعك في التحقق من المراجع.',
  });

  const rows = Object.values(decisions || {}).filter((d) => d && d.status !== 'rejected');
  const supported = rows.filter((d) => d.status === 'supports').length;
  const against = rows.filter((d) => d.status === 'contradicts').length;
  items.push({
    id: 'claims', en: 'Claims backed by a source passage', ar: 'ادعاءات يسندها نص من مصدر',
    value: rows.length ? `${supported} of ${rows.length} supported${against ? `, ${against} contradicted` : ''}` : 'Not checked yet',
    score: rows.length ? (against ? Math.min(supported / rows.length, 0.5) : supported / rows.length) : null, to: '/evidence',
    fix: against ? 'Rewrite or re-source the claims a source contradicts.' : 'Check your claims against their sources in Claim → source.',
    fixAr: against ? 'أعد كتابة الادعاءات التي يناقضها المصدر أو غيّر مصدرها.' : 'افحص ادعاءاتك مقابل مصادرها في أداة الادعاء ومصدره.',
  });

  const data = dataCompleteness(datasets);
  items.push({
    id: 'data', en: 'Data completeness', ar: 'اكتمال البيانات',
    value: data.cells ? `${pct(data.cells - data.empty, data.cells)}% of cells filled across ${data.records} record${data.records === 1 ? '' : 's'}` : 'No data file added yet',
    score: data.complete, to: '/data',
    fix: data.cells ? 'Look at the empty cells: is the value missing, or not recorded?' : 'Add your data file in Data.',
    fixAr: data.cells ? 'راجع الخلايا الفارغة: هل القيمة مفقودة أم لم تُسجَّل؟' : 'أضف ملف بياناتك في صفحة البيانات.',
  });

  items.push({
    id: 'originality', en: 'Originality check', ar: 'فحص الأصالة',
    value: originality ? `Run on ${originality.slice(0, 10)}` : 'Not marked as run',
    score: originality ? 1 : null, to: '/studio?tab=originality',
    fix: 'Run the originality check on your draft, then mark it here.', fixAr: 'شغّل فحص الأصالة على مسودتك ثم علّمه هنا.',
  });

  items.push({
    id: 'ai', en: 'AI-use statement', ar: 'بيان استخدام الذكاء الاصطناعي',
    value: aiUses == null ? 'Not written yet' : aiUses.length ? `Written, ${aiUses.length} use${aiUses.length === 1 ? '' : 's'} declared` : 'Written: no AI used',
    score: aiUses == null ? null : 1, to: null,
    fix: 'Tick what AI helped with below to write the statement.', fixAr: 'حدد فيما ساعد الذكاء الاصطناعي أدناه لكتابة البيان.',
  });

  for (const item of items) item.state = grade(item.score);
  const scored = items.filter((i) => i.score != null);
  const overall = scored.length ? scored.reduce((a, i) => a + i.score, 0) / scored.length : null;
  return {
    items, overall, checked: scored.length, total: items.length,
    retracted: retracted.length,
    disclosure: aiUses == null ? '' : aiDisclosure(aiUses),
  };
}

/** Plain text version to attach to a submission or send to a supervisor. */
export function trustReportText(report, title = '') {
  const mark = { good: '[OK]', warn: '[CHECK]', bad: '[FIX]', unchecked: '[NOT CHECKED]' };
  const lines = [`Trust report${title ? `: ${title}` : ''}`, `Made with Easy Research Assistant on ${new Date().toISOString().slice(0, 10)}`, ''];
  for (const i of report.items) lines.push(`${mark[i.state]} ${i.en}: ${i.value}`);
  lines.push('', `${report.checked} of ${report.total} checks run.`);
  if (report.disclosure) lines.push('', 'AI-use statement:', report.disclosure);
  lines.push('', 'Each line reflects checks run on this device; a check not run is shown as not checked, never as passed.');
  return lines.join('\n');
}

const STATUS_EN = { supports: 'Supports', contradicts: 'Contradicts', insufficient: 'Not enough to support it', rejected: 'Not the right passage' };

/**
 * The transparency pack: one document a researcher can attach to a
 * submission to show how the work was made. It joins what the app already
 * keeps: the trust report, the AI-use statement, how many words the author
 * wrote and how many came from changes the app suggested (from the writing
 * history), and the claim-to-source decisions with their quoted passages.
 * Only what this device recorded goes in; a part with no record says so.
 * Markdown, for the Word export. Pure — tested.
 */
export function transparencyPack({ title = '', report, totals = null, decisions = {}, date = new Date() }) {
  const day = date.toISOString().slice(0, 10);
  const mark = { good: 'OK', warn: 'Check', bad: 'Fix', unchecked: 'Not checked' };
  const out = [`# Transparency pack${title ? `: ${title}` : ''}`, '',
    `Made with Easy Research Assistant on ${day}. It records how this work was checked and written, from what this device kept. A check that was not run is shown as not checked, never as passed.`, ''];

  out.push('## 1. Checks run', '');
  for (const i of report?.items || []) out.push(`- **${i.en}** (${mark[i.state]}): ${i.value}`);
  out.push('', `${report?.checked || 0} of ${report?.total || 0} checks run.`, '');

  out.push('## 2. AI-use statement', '');
  out.push(report?.disclosure || 'Not written yet. Tick what AI helped with on the Trust report page.', '');

  out.push('## 3. Who wrote the words', '');
  const you = totals?.you?.added || 0;
  const app = totals?.app?.added || 0;
  if (!totals || you + app === 0) {
    out.push('No writing history on this device for this work. The history starts when the paper is opened in the app\'s editor.', '');
  } else {
    const share = Math.round((you / (you + app)) * 100);
    out.push(`- Words the author wrote: ${you}, in ${totals.you.steps} saved steps`);
    out.push(`- Words from changes the app suggested and the author accepted: ${app}, in ${totals.app.steps} steps`);
    out.push(`- The author's share of the words added: ${share}%`);
    if (totals.days) out.push(`- Written on ${totals.days} different ${totals.days === 1 ? 'day' : 'days'}`);
    out.push('', 'The full step-by-step record, with a SHA-256 fingerprint of each saved draft, is in the writing history export.', '');
  }

  out.push('## 4. Claims checked against their sources', '');
  const rows = Object.values(decisions || {}).filter((d) => d && d.status && d.status !== 'rejected');
  if (!rows.length) {
    out.push('No claims were checked against their sources on this device.', '');
  } else {
    const n = (s) => rows.filter((d) => d.status === s).length;
    out.push(`${rows.length} decisions by the author: ${n('supports')} supports, ${n('contradicts')} contradicts, ${n('insufficient')} not enough to support it. Each passage below was matched word for word in the source text before the author decided.`, '');
    for (const d of rows.filter((x) => x.claim).slice(0, 60)) {
      out.push(`- **${STATUS_EN[d.status] || d.status}**: ${d.claim}`);
      if (d.passage) out.push(`  - Source${d.source ? ` (${d.source})` : ''}: "${d.passage}"`);
    }
    const older = rows.filter((x) => !x.claim).length;
    if (older) out.push(`- ${older} earlier ${older === 1 ? 'decision was' : 'decisions were'} saved before the claim text was kept with them, so only the count is shown.`);
    out.push('');
  }

  out.push('## How to read this pack', '');
  out.push('Every line comes from a check or a record made in Easy Research Assistant on the author\'s device. The app suggests; the author decides. Nothing in this pack is a verdict on the quality of the research.');
  return out.join('\n');
}
