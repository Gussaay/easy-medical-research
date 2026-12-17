import { GraduationCap } from 'lucide-react';
import { useArabic } from '../lib/lang.js';

// Paraphrase integrity coach (waiting list, 17 Dec): how to paraphrase
// properly, taught step by step. Education only: it never rewrites text for
// you, never aims at a similarity number and never promises a percentage.
const STEPS = [
  ['Understand, then close the source', 'Read the passage until you can explain it aloud. Then close it and write the idea from memory, in your own sentence.', 'افهم ثم أغلق المصدر', 'اقرأ الفقرة حتى تستطيع شرحها بصوت عالٍ، ثم أغلقها واكتب الفكرة من ذاكرتك بجملتك أنت.'],
  ['Change the structure, not only the words', 'Swapping words for synonyms while keeping the order is patchwriting. Start from a different point: the finding first, or the population, or the comparison.', 'غيّر البنية لا الكلمات فقط', 'استبدال الكلمات بمرادفات مع الإبقاء على ترتيبها هو «ترقيع». ابدأ من نقطة مختلفة: النتيجة أولًا، أو الفئة، أو المقارنة.'],
  ['Bring several sources together', 'One source per paragraph turns into a summary of that source. Put two or three studies side by side and say where they agree and differ.', 'اجمع أكثر من مصدر', 'مصدر واحد في كل فقرة يصبح تلخيصًا له. ضع دراستين أو ثلاثًا جنبًا إلى جنب وقل أين تتفق وأين تختلف.'],
  ['Add your own analysis', 'Say what the evidence means for your question: its design, its setting, what it leaves out. That sentence is yours and needs no citation.', 'أضف تحليلك', 'قل ماذا تعني الأدلة لسؤالك: تصميمها، مكانها، ما الذي تغفله. تلك الجملة لك ولا تحتاج إلى استشهاد.'],
  ['Cite, and quote what you keep', 'A paraphrase still needs its citation. Any phrase you keep word for word goes in quote marks with the page.', 'وثّق واقتبس ما تبقيه', 'إعادة الصياغة ما زالت تحتاج إلى استشهاد. وأي عبارة تبقيها حرفيًا تضعها بين علامتي تنصيص مع الصفحة.'],
];

export default function ParaphraseCoach() {
  const arabic = useArabic();
  const L = (en, ar) => (arabic ? ar : en);
  return (
    <details className="card">
      <summary className="flex cursor-pointer items-center gap-1.5 font-extrabold"><GraduationCap size={18} aria-hidden="true" /> {L('How to paraphrase with integrity', 'كيف تعيد الصياغة بأمانة')}</summary>
      <ol className="mt-2 space-y-1.5 text-[14px]">
        {STEPS.map(([en, enBody, ar, arBody], i) => (
          <li key={en}><b>{i + 1}. {L(en, ar)}.</b> {L(enBody, arBody)}</li>
        ))}
      </ol>
      <p className="muted mt-2 text-[12px]">{L('This is about writing properly, not about a similarity number. No method guarantees a percentage, and a similarity score is never a plagiarism verdict.', 'الهدف هو الكتابة السليمة، لا رقم التشابه. لا توجد طريقة تضمن نسبة، ونسبة التشابه ليست حكمًا بالانتحال.')}</p>
    </details>
  );
}
