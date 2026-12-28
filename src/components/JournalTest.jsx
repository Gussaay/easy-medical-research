import { useMemo } from 'react';
import { CheckCircle2, Circle } from 'lucide-react';
import { journalTest, reverseOutline } from '../lib/writingModel.js';

/**
 * The last test before Submit (writing model, Dr Qusay 27 Dec 2026): the four questions a
 * journal reader asks, each answered from the paper's own text by the same reading the
 * "Check my document" findings use. A question not met says what to add; nothing is written.
 */
export default function JournalTest({ body = '', L }) {
  const t = useMemo(() => journalTest(body), [body]);
  const outline = useMemo(() => reverseOutline(body), [body]);
  const NAMES = { introduction: ['Introduction', 'المقدمة'], discussion: ['Discussion', 'المناقشة'], conclusion: ['Conclusion', 'الخلاصة'] };
  if (t.state === 'unchecked') return null;
  const met = t.questions.filter((q) => q.ok).length;
  return (
    <section className="rounded-2xl border border-slate-200 p-3 space-y-2" aria-label={L(t.en, t.ar)}>
      <h3 className="text-[15px] font-bold">{L(`The journal reader's test: ${met} of 4 met`, `اختبار قارئ المجلة: تحقق ${met} من 4`)}</h3>
      <p className="muted text-[13px]">{L('Before you press Submit, a reviewer asks these four questions. Each is read from your text.', 'قبل أن تضغط إرسال، يسأل المحكّم هذه الأسئلة الأربعة. كل منها مقروء من نصك.')}</p>
      <ul className="space-y-1.5">
        {t.questions.map((q) => (
          <li key={q.id} className="flex gap-2 text-[14px]">
            {q.ok ? <CheckCircle2 size={18} className="mt-0.5 shrink-0 text-emerald-600" aria-hidden="true" /> : <Circle size={18} className="mt-0.5 shrink-0 text-amber-600" aria-hidden="true" />}
            <span><span className="font-semibold">{L(q.en, q.ar)}</span>{!q.ok && <span className="block text-[13px] text-slate-700">{L(q.hintEn, q.hintAr)}</span>}</span>
          </li>
        ))}
      </ul>
      {outline.length > 0 && (
        // Reverse outline: each paragraph's first sentence should carry the argument, and its last should conclude or lead on.
        <details className="rounded-xl bg-slate-50 p-2">
          <summary className="cursor-pointer text-[14px] font-semibold">{L('Your paper in its first and last sentences', 'ورقتك في أول جملة وآخر جملة من كل فقرة')}</summary>
          <p className="muted mt-1 text-[13px]">{L('Read only the first sentences: they should tell the whole argument. The last sentence of each paragraph should conclude or lead to the next.', 'اقرأ الجمل الأولى وحدها: ينبغي أن تروي الحجة كلها. وآخر جملة في كل فقرة ينبغي أن تستنتج أو تقود إلى التالية.')}</p>
          {outline.map((part) => (
            <div key={part.line} className="mt-2">
              <h4 className="text-[13px] font-bold">{L(...(NAMES[part.line] || [part.line, part.line]))}</h4>
              <ol className="ms-5 list-decimal space-y-1 text-[13px]">
                {part.items.map((it, k) => <li key={k}><span className="font-semibold">{it.first}</span>{it.last && <span className="block text-slate-600">… {it.last}</span>}</li>)}
              </ol>
            </div>
          ))}
        </details>
      )}
    </section>
  );
}
