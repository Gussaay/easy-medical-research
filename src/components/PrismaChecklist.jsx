import { useMemo, useState } from 'react';
import { CircleCheck, CircleDashed, CircleX, Download } from 'lucide-react';
import { useArabic } from '../lib/lang.js';
import { useStore } from '../lib/store.js';
import { saveToDevice } from '../lib/saveFile.js';
import { markdownToDocx } from '../lib/docx.js';
import { checkPrisma, prismaMarkdown, prismaSummary } from '../lib/prismaChecklist.js';

// PRISMA 2020's 27 items, each shown with the passage of the manuscript that
// seems to report it. The author confirms each one; nothing is ticked for them.
export default function PrismaChecklist({ text = '', title = '', scope = 'paste' }) {
  const arabic = useArabic();
  const L = (en, ar) => (arabic ? ar : en);
  const rows = useMemo(() => checkPrisma(text), [text]);
  const s = prismaSummary(rows);
  const [saved, setSaved] = useStore(`prismaConfirmed:${scope}`, []);
  const confirmed = new Set(Array.isArray(saved) ? saved : []);
  const [open, setOpen] = useState(false);
  const [note, setNote] = useState('');
  const toggle = (n) => setSaved(confirmed.has(n) ? [...confirmed].filter((x) => x !== n) : [...confirmed, n]);
  if (!String(text).trim()) return null;
  const missing = rows.filter((r) => !r.found);
  return (
    <section className="card space-y-2">
      <h2 className="text-[17px] font-extrabold">{L('PRISMA 2020 checklist', 'قائمة PRISMA 2020')}</h2>
      <p className="text-sm">{L(
        `${s.found} of 27 items have a passage that seems to report them, ${confirmed.size} confirmed by you. ${s.missing} not found.`,
        `${s.found} من 27 بندًا لها فقرة تبدو أنها تغطيها، أكدتَ ${confirmed.size} منها. ${s.missing} غير موجودة.`)}</p>
      {missing.length > 0 && (
        <p className="rounded-lg bg-amber-50 p-2 text-[13px] text-amber-900">{L('Before you submit, add text for: ', 'قبل الإرسال، أضف نصًا لـ: ')}
          {missing.map((r) => `${r.n}. ${L(r.en, r.ar)}`).join(L('; ', '، '))}{L('. Or say in the checklist why the item does not apply.', '. أو اذكر في القائمة لماذا لا ينطبق البند.')}</p>
      )}
      <button className="btn-soft" onClick={() => setOpen(!open)}>{open ? L('Hide the 27 items', 'أخفِ البنود الـ27') : L('Show the 27 items', 'اعرض البنود الـ27')}</button>
      {open && (
        <ol className="space-y-1.5">
          {rows.map((r) => {
            const Icon = !r.found ? CircleX : confirmed.has(r.n) ? CircleCheck : CircleDashed;
            const colour = !r.found ? 'text-red-700' : confirmed.has(r.n) ? 'text-green-700' : 'text-amber-700';
            return (
              <li key={r.n} className="rounded-lg border border-slate-200 p-2 text-[13px]">
                <p className="flex items-center gap-1.5 font-bold"><Icon size={16} className={colour} /> {r.n}. {L(r.en, r.ar)} <span className="muted font-normal">· {r.section}</span></p>
                <p className="muted">{r.note}</p>
                {r.found ? (
                  <>
                    <p className="mt-1 border-s-2 border-brand-300 ps-2" dir="auto">“{r.quote}”</p>
                    <label className="mt-1 flex items-center gap-1.5 font-semibold">
                      <input type="checkbox" checked={confirmed.has(r.n)} onChange={() => toggle(r.n)} />
                      {L('This passage reports the item', 'هذه الفقرة تغطي البند')}
                    </label>
                  </>
                ) : <p className="mt-1 font-semibold text-red-700">{L('Not found in the text.', 'غير موجود في النص.')}</p>}
              </li>
            );
          })}
        </ol>
      )}
      <button className="btn-soft" onClick={async () => {
        try { setNote(await saveToDevice(markdownToDocx(prismaMarkdown(rows, confirmed, title), 'PRISMA 2020 checklist'), 'prisma-2020-checklist.docx')); } catch (e) { setNote(e.message); }
      }}><Download size={16} /> {L('Save the compliance table (Word)', 'احفظ جدول الامتثال (Word)')}</button>
      {note && <p className="text-sm font-semibold text-brand-900">{note}</p>}
      <p className="muted text-[12px]">{L('A passage found is a suggestion from the wording, not proof the item is reported. Only items you confirm show as reported in the table.', 'الفقرة المقترحة مأخوذة من الصياغة وليست دليلًا على تغطية البند. فقط البنود التي تؤكدها تظهر كمغطاة في الجدول.')}</p>
    </section>
  );
}
