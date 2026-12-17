import { useMemo } from 'react';
import { CircleAlert, CircleCheck } from 'lucide-react';
import { useArabic } from '../lib/lang.js';
import { useStore } from '../lib/store.js';
import { CopyButton } from './ui.jsx';
import { EMPTY_RULES, auditJournal, journalAuditText } from '../lib/journalRules.js';

const LIMITS = [
  ['abstractWords', 'Abstract words, at most', 'كلمات الملخص كحد أقصى'],
  ['mainWords', 'Main text words, at most', 'كلمات النص الرئيسي كحد أقصى'],
  ['titleWords', 'Title words, at most', 'كلمات العنوان كحد أقصى'],
  ['maxReferences', 'References, at most', 'عدد المراجع كحد أقصى'],
  ['maxKeywords', 'Keywords, at most', 'الكلمات المفتاحية كحد أقصى'],
];
const NEEDS = [
  ['structuredAbstract', 'Structured abstract', 'ملخص منظم'],
  ['ethics', 'Ethics approval statement', 'بيان الموافقة الأخلاقية'],
  ['funding', 'Funding statement', 'بيان التمويل'],
  ['coi', 'Competing interests statement', 'بيان تضارب المصالح'],
  ['dataAvailability', 'Data availability statement', 'بيان إتاحة البيانات'],
  ['registration', 'Trial or protocol registration', 'تسجيل التجربة أو البروتوكول'],
  ['contributions', 'Author contributions', 'إسهامات المؤلفين'],
];

// The target journal's rules, typed from its instructions for authors, checked
// one by one. Blocking issues only, each tied to its rule. No score.
export default function JournalAudit({ text = '', references = '' }) {
  const arabic = useArabic();
  const L = (en, ar) => (arabic ? ar : en);
  const [saved, setSaved] = useStore('targetJournalRules', EMPTY_RULES);
  const rules = { ...EMPTY_RULES, ...(saved && typeof saved === 'object' ? saved : {}) };
  const set = (patch) => setSaved({ ...rules, ...patch });
  const result = useMemo(() => auditJournal(text, rules, references), [text, references, saved]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <section className="card space-y-2">
      <h2 className="text-[17px] font-extrabold">{L('Target journal rules', 'قواعد المجلة المستهدفة')}</h2>
      <p className="muted text-[13px]">{L('Type the rules from the journal\'s instructions for authors. Each one is checked against your text, and only what breaks a rule is listed.', 'اكتب القواعد من تعليمات المجلة للمؤلفين. تُفحص كل قاعدة مقابل نصك، ولا يُذكر إلا ما يخالف قاعدة.')}</p>
      <input className="input" dir="auto" value={rules.journal} onChange={(e) => set({ journal: e.target.value })} placeholder={L('Journal name', 'اسم المجلة')} />
      <div className="grid grid-cols-2 gap-2">
        {LIMITS.map(([k, en, ar]) => (
          <label key={k} className="text-[13px] font-semibold">{L(en, ar)}
            <input className="input mt-0.5" inputMode="numeric" value={rules[k]} onChange={(e) => set({ [k]: e.target.value.replace(/\D/g, '') })} />
          </label>
        ))}
        <label className="text-[13px] font-semibold">{L('Citation style in the text', 'نمط الاستشهاد في النص')}
          <select className="input mt-0.5" value={rules.numbered} onChange={(e) => set({ numbered: e.target.value })}>
            <option value="">{L('Not set', 'غير محدد')}</option>
            <option value="numbered">{L('Numbered [1]', 'مرقم [1]')}</option>
            <option value="author-year">{L('Author-year (Name, 2020)', 'الاسم والسنة')}</option>
          </select>
        </label>
      </div>
      <div className="flex flex-wrap gap-x-4 gap-y-1">
        {NEEDS.map(([k, en, ar]) => (
          <label key={k} className="flex items-center gap-1.5 text-[13px] font-semibold">
            <input type="checkbox" checked={Boolean(rules[k])} onChange={(e) => set({ [k]: e.target.checked })} /> {L(en, ar)}
          </label>
        ))}
      </div>
      {result.checked.length > 0 && (
        <>
          <p className="flex items-center gap-1.5 font-bold">
            {result.issues.length ? <CircleAlert size={18} className="text-amber-700" /> : <CircleCheck size={18} className="text-green-700" />}
            {L(`${result.checked.length} rules checked, ${result.issues.length} to fix`, `فُحصت ${result.checked.length} قواعد، ${result.issues.length} للإصلاح`)}
          </p>
          <ul className="space-y-1 text-[13px]">
            {result.issues.map((i) => (
              <li key={i.rule} className="rounded-lg bg-amber-50 p-2" dir="auto"><b>{L(i.rule, i.ruleAr)}.</b> {L('Found:', 'الموجود:')} {L(i.found, i.foundAr)}.</li>
            ))}
          </ul>
          <CopyButton text={journalAuditText(result, rules)} label={L('Copy the list', 'انسخ القائمة')} />
        </>
      )}
      <p className="muted text-[12px]">{L('Rules change. Check the journal\'s current instructions before you submit.', 'القواعد تتغير. راجع تعليمات المجلة الحالية قبل الإرسال.')}</p>
    </section>
  );
}
