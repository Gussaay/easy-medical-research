// The target journal's own rules, typed in by the author from its
// instructions for authors, checked one by one against the manuscript.
// Only blocking issues are listed, each tied to the rule it breaks.
// There is no score and no accept/reject guess.
import { splitSections, paperWords } from './manuscript.js';
import { parseReferenceList } from './verifier.js';

export const EMPTY_RULES = {
  journal: '', abstractWords: '', mainWords: '', titleWords: '', maxReferences: '', maxKeywords: '',
  structuredAbstract: false, numbered: '', ethics: false, funding: false, coi: false, dataAvailability: false, registration: false, contributions: false,
};

const words = (s) => (String(s || '').trim().match(/\S+/g) || []).length;
const num = (v) => (String(v ?? '').trim() && Number(v) > 0 ? Number(v) : null);

const STATEMENTS = [
  ['ethics', 'Ethics approval statement', 'بيان الموافقة الأخلاقية', /ethic(s|al) (approval|committee|review board|clearance)|\birb\b|institutional review board|informed consent|لجنة الأخلاقيات|موافقة أخلاقية/i],
  ['funding', 'Funding statement', 'بيان التمويل', /\bfund(ing|ed)\b|\bgrant\b|financial support|التمويل|منحة/i],
  ['coi', 'Competing interests statement', 'بيان تضارب المصالح', /competing interests?|conflicts? of interest|declare no|تضارب المصالح/i],
  ['dataAvailability', 'Data availability statement', 'بيان إتاحة البيانات', /data (availability|sharing|are available|is available)|available (from the|on reasonable)|إتاحة البيانات/i],
  ['registration', 'Trial or protocol registration', 'تسجيل التجربة أو البروتوكول', /clinicaltrials\.gov|NCT\d{8}|ISRCTN|PACTR\d+|PROSPERO|CRD\d{6,}|registration (number|no)|registered (at|with|on)/i],
  ['contributions', 'Author contributions', 'إسهامات المؤلفين', /author(s'?|'s)? contributions?|contributed to|CRediT|إسهامات المؤلفين/i],
];

/**
 * Blocking issues only. Each issue: { rule, ruleAr, found, foundAr }.
 * `checked` lists the rules that were set and checked, so the report says what passed.
 */
export function auditJournal(text = '', rules = {}, referencesText = '') {
  const r = { ...EMPTY_RULES, ...rules };
  const t = String(text || '');
  const sections = splitSections(t);
  const issues = [];
  const checked = [];
  const abstract = sections.abstract || '';
  const title = (t.trim().split('\n')[0] || '').trim();

  const limit = (key, en, ar, value) => {
    const max = num(r[key]);
    if (max === null) return;
    checked.push(en);
    if (value > max) issues.push({ rule: `${en}: ${max} at most`, ruleAr: `${ar}: ${max} كحد أقصى`, found: `${value}`, foundAr: `${value}` });
  };
  if (abstract.trim() || num(r.abstractWords) === null) limit('abstractWords', 'Abstract words', 'كلمات الملخص', words(abstract));
  else if (num(r.abstractWords) !== null) {
    checked.push('Abstract words');
    issues.push({ rule: `Abstract words: ${num(r.abstractWords)} at most`, ruleAr: `كلمات الملخص: ${num(r.abstractWords)} كحد أقصى`, found: 'No abstract found under an "Abstract" heading', foundAr: 'لم يُعثر على ملخص تحت عنوان «الملخص»' });
  }
  const main = ['introduction', 'methods', 'results', 'discussion', 'conclusion'].map((k) => sections[k] || '').join('\n');
  limit('mainWords', 'Main text words (introduction to conclusion)', 'كلمات النص الرئيسي (من المقدمة إلى الخلاصة)', main.trim() ? words(main) : paperWords(t));
  limit('titleWords', 'Title words', 'كلمات العنوان', words(title));
  const refs = parseReferenceList(referencesText || '');
  limit('maxReferences', 'References', 'المراجع', refs.length);
  const kw = (sections.keywords || '').split(/[;,،\n]/).map((s) => s.trim()).filter(Boolean);
  if (num(r.maxKeywords) !== null && kw.length) limit('maxKeywords', 'Keywords', 'الكلمات المفتاحية', kw.length);

  if (r.structuredAbstract) {
    checked.push('Structured abstract');
    const parts = ['background|introduction|objective', 'methods?', 'results?', 'conclusions?'].filter((p) => !new RegExp(`(^|\\n)\\s*(${p})\\s*[:\\n]`, 'i').test(abstract));
    if (parts.length) issues.push({ rule: 'Structured abstract (Background, Methods, Results, Conclusions)', ruleAr: 'ملخص منظم (الخلفية، المنهجية، النتائج، الخلاصة)', found: `Missing headings: ${parts.map((p) => p.split('|')[0].replace('?', '')).join(', ')}`, foundAr: `عناوين ناقصة: ${parts.length}` });
  }
  if (r.numbered === 'numbered' || r.numbered === 'author-year') {
    checked.push('Citation style');
    const numberedCites = (t.match(/\[\d+(?:[-–,]\s*\d+)*\]/g) || []).length;
    const authorYear = (t.match(/\([A-Z][A-Za-z'-]+(?: et al\.?| and [A-Z][A-Za-z'-]+)?,? (19|20)\d{2}[a-z]?\)/g) || []).length;
    if (r.numbered === 'numbered' && authorYear > numberedCites) issues.push({ rule: 'Numbered citations [1]', ruleAr: 'استشهادات مرقمة [1]', found: `${authorYear} author-year citations in the text`, foundAr: `${authorYear} استشهاد بالاسم والسنة في النص` });
    if (r.numbered === 'author-year' && numberedCites > authorYear) issues.push({ rule: 'Author-year citations (Name, 2020)', ruleAr: 'استشهادات بالاسم والسنة', found: `${numberedCites} numbered citations in the text`, foundAr: `${numberedCites} استشهاد مرقم في النص` });
  }
  for (const [key, en, ar, re] of STATEMENTS) {
    if (!r[key]) continue;
    checked.push(en);
    if (!re.test(t)) issues.push({ rule: `${en} required`, ruleAr: `${ar} مطلوب`, found: 'Not found in the text', foundAr: 'غير موجود في النص' });
  }
  return { issues, checked };
}

export function journalAuditText(result, rules = {}) {
  const head = `Target journal check${rules.journal ? `: ${rules.journal}` : ''}`;
  if (!result.checked.length) return `${head}\nNo rules entered yet.`;
  const lines = [head, `${result.checked.length} rules checked, ${result.issues.length} to fix before submission.`];
  for (const i of result.issues) lines.push(`- ${i.rule}. Found: ${i.found}.`);
  lines.push('Rules as typed from the journal\'s instructions for authors. Check the current instructions before you submit.');
  return lines.join('\n');
}
