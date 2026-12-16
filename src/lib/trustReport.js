// The trust report: one page that shows how far a piece of work can be
// trusted, built only from what this device has checked. Anything not yet
// checked says so; it never counts as a pass.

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

  const counts = verifyRun?.counts || {};
  const total = Object.values(counts).reduce((a, b) => a + b, 0);
  const good = (counts.verified || 0) + 0.5 * (counts['partially-verified'] || 0);
  items.push({
    id: 'verified', en: 'References matched to the index', ar: 'مراجع مطابقة لقواعد البيانات',
    value: total ? `${counts.verified || 0} verified, ${counts.mismatch || 0} mismatched, ${(counts['no-index-record'] || 0) + (counts['could-not-check'] || 0)} not found, of ${total}` : 'Not checked yet',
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
