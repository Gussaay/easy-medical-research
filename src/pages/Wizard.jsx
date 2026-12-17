import { usePaper, searchTerms } from '../lib/paper.js';
import { FromPaper } from '../components/FromPaper.jsx';
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowLeft, ArrowRight } from 'lucide-react';
import { Page } from '../components/ui.jsx';
import { useArabic } from '../lib/lang.js';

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
  const paper = usePaper();
  const navigate = useNavigate();
  const arabic = useArabic();
  const L = (en, ar) => (arabic ? ar : en);

  const finish = () => {
    if (goal.id === 'clinical' && topic.trim()) {
      sessionStorage.setItem('era:clinical-question', topic.trim());
    }
    navigate(goal.to);
  };

  return (
    <Page pick="paper" title={L('Start my research', 'ابدأ بحثي')} subtitle={L('Step by step', 'خطوة بخطوة')}>
      <div className="flex gap-1.5">
        {[0, 1, 2].map((i) => (
          <span key={i} className={`h-2 flex-1 rounded-full ${i <= step ? 'bg-brand-700' : 'bg-slate-200'}`} />
        ))}
      </div>

      {step === 0 && (
        <section className="space-y-2.5">
          <h2 className="text-lg font-extrabold">{L('What is your goal?', 'ما هدفك؟')}</h2>
          {GOALS.map((g) => (
            <button
              key={g.id}
              className={`card w-full text-start ${goal?.id === g.id ? 'ring-2 ring-brand-700' : ''}`}
              onClick={() => { setGoal(g); setStep(1); }}
            >
              <span className="block text-[17px] font-extrabold">{arabic ? g.ar : g.en}</span>
            </button>
          ))}
        </section>
      )}

      {step === 1 && goal && (
        <section className="card space-y-3">
          <h2 className="text-lg font-extrabold">{L('Your topic', 'ما موضوعك؟')}</h2>
          <p className="muted text-sm leading-relaxed">
            {L('Write it in one sentence. For example: zinc for treating diarrhoea in children.',
              'اكتب بجملة واحدة. مثال: «الزنك لعلاج الإسهال عند الأطفال»')}
          </p>
          <FromPaper paper={paper} value={topic} set={setTopic} pick="title" what="title" whatAr="العنوان" />
          <textarea
            className="input min-h-[90px] text-[17px]"
            value={topic}
            onChange={(e) => setTopic(e.target.value)}
            placeholder={L('My topic is…', 'موضوعي هو…')}
          />
          <div className="flex gap-2">
            <button className="btn-soft px-4" onClick={() => setStep(0)}>
              <ArrowLeft size={17} className="flip-rtl" /> {L('Back', 'رجوع')}
            </button>
            <button className="btn-primary flex-1" disabled={!topic.trim()} onClick={() => setStep(2)}>
              {L('Next', 'التالي')} <ArrowRight size={17} className="flip-rtl" />
            </button>
          </div>
        </section>
      )}

      {step === 2 && goal && (
        <section className="card space-y-3">
          <h2 className="text-lg font-extrabold">{L('Ready', 'جاهز')}</h2>
          <p className="text-[15px] leading-relaxed">
            <b>{arabic ? goal.ar : goal.en}</b>
            <br />«{topic}»
          </p>
          <p className="muted text-sm leading-relaxed">
            {L('We will take you to the right tool now. Every step is explained there, and you can come back here at any time.',
              'سنأخذك الآن إلى الأداة المناسبة. كل خطوة مشروحة، ويمكنك الرجوع هنا في أي وقت.')}
          </p>
          <div className="flex gap-2">
            <button className="btn-soft px-4" onClick={() => setStep(1)}>
              <ArrowLeft size={17} className="flip-rtl" /> {L('Back', 'رجوع')}
            </button>
            <button className="btn-primary flex-1" onClick={finish}>
              {L('Start', 'ابدأ')} <ArrowRight size={17} className="flip-rtl" />
            </button>
          </div>
        </section>
      )}
    </Page>
  );
}
