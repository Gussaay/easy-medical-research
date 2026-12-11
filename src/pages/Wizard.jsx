import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowLeft, ArrowRight } from 'lucide-react';
import { Page } from '../components/ui.jsx';

// Guided journey for doctors new to research/apps: one decision per
// screen, defaults pre-chosen, ends inside the right module.
const GOALS = [
  { id: 'clinical', ar: 'عندي سؤال سريري', en: 'I have a clinical question', to: '/clinical' },
  { id: 'thesis', ar: 'أعمل رسالة / بحث تخرج', en: 'Thesis or graduation research', to: '/proposal' },
  { id: 'paper', ar: 'أريد نشر ورقة علمية', en: 'Publish a paper', to: '/publishing' },
  { id: 'case', ar: 'عندي حالة مثيرة للنشر', en: 'An interesting case to publish', to: '/case-report' },
  { id: 'review', ar: 'مراجعة منهجية / تحليل تلوي', en: 'Systematic review / meta-analysis', to: '/screening' },
  { id: 'data', ar: 'عندي بيانات وأريد تحليلها', en: 'I have data to analyse', to: '/data' },
];

export default function Wizard() {
  const [step, setStep] = useState(0);
  const [goal, setGoal] = useState(null);
  const [topic, setTopic] = useState('');
  const navigate = useNavigate();

  const finish = () => {
    if (goal.id === 'clinical' && topic.trim()) {
      sessionStorage.setItem('era:clinical-question', topic.trim());
    }
    navigate(goal.to);
  };

  return (
    <Page title="ابدأ بحثي" subtitle="Start my research — step by step">
      <div className="flex gap-1.5">
        {[0, 1, 2].map((i) => (
          <span key={i} className={`h-2 flex-1 rounded-full ${i <= step ? 'bg-brand-700' : 'bg-slate-200'}`} />
        ))}
      </div>

      {step === 0 && (
        <section className="space-y-2.5">
          <h2 className="text-lg font-extrabold">ما هدفك؟ · What is your goal?</h2>
          {GOALS.map((g) => (
            <button
              key={g.id}
              className={`card w-full text-start ${goal?.id === g.id ? 'ring-2 ring-brand-700' : ''}`}
              onClick={() => { setGoal(g); setStep(1); }}
            >
              <span className="block text-[17px] font-extrabold">{g.ar}</span>
              <span className="muted text-sm font-semibold">{g.en}</span>
            </button>
          ))}
        </section>
      )}

      {step === 1 && goal && (
        <section className="card space-y-3">
          <h2 className="text-lg font-extrabold">ما موضوعك؟ · Your topic</h2>
          <p className="muted text-sm leading-relaxed">
            اكتب بجملة واحدة، بالعربي أو الإنجليزي. مثال: «الزنك لعلاج الإسهال عند الأطفال»
            — one sentence, Arabic or English.
          </p>
          <textarea
            className="input min-h-[90px] text-[17px]"
            value={topic}
            onChange={(e) => setTopic(e.target.value)}
            placeholder="موضوعي هو… / My topic is…"
          />
          <div className="flex gap-2">
            <button className="btn-soft px-4" onClick={() => setStep(0)}>
              <ArrowLeft size={17} /> رجوع
            </button>
            <button className="btn-primary flex-1" disabled={!topic.trim()} onClick={() => setStep(2)}>
              التالي <ArrowRight size={17} />
            </button>
          </div>
        </section>
      )}

      {step === 2 && goal && (
        <section className="card space-y-3">
          <h2 className="text-lg font-extrabold">جاهز · Ready</h2>
          <p className="text-[15px] leading-relaxed">
            <b>{goal.ar}</b> — {goal.en}
            <br />«{topic}»
          </p>
          <p className="muted text-sm leading-relaxed">
            سنأخذك الآن إلى الأداة المناسبة. كل خطوة مشروحة، ويمكنك الرجوع هنا في أي وقت.
            We will take you to the right tool now; every step is explained there.
          </p>
          <div className="flex gap-2">
            <button className="btn-soft px-4" onClick={() => setStep(1)}>
              <ArrowLeft size={17} /> رجوع
            </button>
            <button className="btn-primary flex-1" onClick={finish}>
              ابدأ · Start <ArrowRight size={17} />
            </button>
          </div>
        </section>
      )}
    </Page>
  );
}
