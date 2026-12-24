import { useState } from 'react';
import { Loader2 } from 'lucide-react';
import { AiText } from './ui.jsx';
import { askPdf, hasKey } from '../lib/ai.js';
import { useDraft } from '../lib/toolwork.js';

/** A passage from any paper, explained in simple Arabic, with nothing added that is not in it. */
export default function ExplainInArabic() {
  const [explainText, setExplainText] = useDraft('pdf:explain');
  const [explainOut, setExplainOut] = useState('');
  const [explainBusy, setExplainBusy] = useState(false);
  const explainArabic = async () => {
    if (!explainText.trim()) return;
    setExplainBusy(true); setExplainOut('');
    try {
      const out = await askPdf(
        'اشرح هذا النص من ورقة بحثية بالعربية البسيطة: ما معناه، وما المصطلحات الصعبة فيه، '
        + 'وماذا يعني عملياً للطبيب. لا تضف معلومات غير موجودة في النص.',
        explainText.trim(),
      );
      setExplainOut(out);
    } catch (e) { setExplainOut(e.message); }
    setExplainBusy(false);
  };

  return (
    <div className="space-y-3">
        <textarea className="input min-h-24" value={explainText}
          placeholder="Paste a sentence, paragraph or table from the paper…"
          onChange={(e) => setExplainText(e.target.value)} />
        <button className="btn-primary w-full" disabled={!hasKey() || explainBusy || !explainText.trim()} onClick={explainArabic}>
          {explainBusy ? <Loader2 size={18} className="animate-spin" /> : null} Explain in Arabic
        </button>
        {explainOut && <div className="rounded-2xl bg-brand-50 p-3.5"><AiText text={explainOut} save label="Explained in Arabic" /></div>}
    </div>
  );
}
