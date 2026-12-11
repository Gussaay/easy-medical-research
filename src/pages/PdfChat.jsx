import { useState } from 'react';
import { FileUp, Loader2, MessageCircleQuestion } from 'lucide-react';
import { Page, AiText, ErrorNote, NeedKeyNote, Info } from '../components/ui.jsx';
import { askPdf, hasKey } from '../lib/ai.js';

// Chat with an uploaded PDF: text extracted on-device (pdf.js,
// lazy-loaded), answers grounded in the document with quotes.
export default function PdfChat() {
  const [doc, setDoc] = useState(null);
  const [question, setQuestion] = useState('');
  const [explainText, setExplainText] = useState('');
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
  const [chat, setChat] = useState([]);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');

  const loadPdf = async (file) => {
    if (!file) return;
    setBusy('load'); setError(''); setChat([]);
    try {
      const pdfjs = await import('pdfjs-dist');
      const worker = await import('pdfjs-dist/build/pdf.worker.min.mjs?url');
      pdfjs.GlobalWorkerOptions.workerSrc = worker.default;
      const data = await file.arrayBuffer();
      const pdf = await pdfjs.getDocument({ data }).promise;
      let text = '';
      for (let pageNo = 1; pageNo <= pdf.numPages; pageNo += 1) {
        const page = await pdf.getPage(pageNo);
        const content = await page.getTextContent();
        text += `\n--- Page ${pageNo} ---\n${content.items.map((item) => item.str).join(' ')}`;
      }
      if (text.trim().length < 200) {
        throw new Error('Almost no text found — this may be a scanned PDF (image only).');
      }
      setDoc({ name: file.name, pages: pdf.numPages, text });
    } catch (e) { setError(e.message); }
    setBusy('');
  };

  const ask = async () => {
    if (!doc || !question.trim()) return;
    const q = question.trim();
    setQuestion(''); setBusy('ask'); setError('');
    try {
      const answer = await askPdf(q, doc.text);
      setChat([...chat, { q, answer }]);
    } catch (e) { setError(e.message); }
    setBusy('');
  };

  return (
    <Page title="Chat with PDF" subtitle="Upload a paper, ask it anything">
      {!hasKey() && <NeedKeyNote />}
      <ErrorNote error={error} />
      <section className="card space-y-3">
        <label className="btn-soft w-full cursor-pointer">
          {busy === 'load' ? <Loader2 size={18} className="animate-spin" /> : <FileUp size={18} />}
          {doc ? `${doc.name} · ${doc.pages} pages — tap to replace` : 'Choose a PDF'}
          <input type="file" accept="application/pdf" className="hidden"
            onChange={(e) => loadPdf(e.target.files?.[0])} />
        </label>
        {doc && (
          <div className="flex gap-2">
            <input
              className="input flex-1" value={question}
              onChange={(e) => setQuestion(e.target.value)}
              placeholder="What was the primary outcome? Sample size? Limitations?"
              onKeyDown={(e) => e.key === 'Enter' && ask()}
            />
            <button className="btn-primary shrink-0 px-4" disabled={busy === 'ask' || !question.trim()} onClick={ask}>
              {busy === 'ask' ? <Loader2 size={18} className="animate-spin" /> : <MessageCircleQuestion size={18} />} Ask
            </button>
          </div>
        )}
        <p className="muted text-[13px]">
          The PDF is read on your device; only its text goes to your own AI key with your question.
        </p>
      </section>
      <section className="card space-y-3">
        <h2 className="flex items-center gap-1 text-lg font-extrabold">Explain it in Arabic<Info title="Explain it in Arabic">Paste a sentence, paragraph or table from any paper and get a plain explanation in Arabic.</Info></h2>
        <textarea className="input min-h-24" value={explainText}
          placeholder="Paste a sentence, paragraph or table from the paper…"
          onChange={(e) => setExplainText(e.target.value)} />
        <button className="btn-primary w-full" disabled={explainBusy || !explainText.trim()} onClick={explainArabic}>
          {explainBusy ? <Loader2 size={18} className="animate-spin" /> : null} Explain in Arabic
        </button>
        {explainOut && <div className="rounded-2xl bg-brand-50 p-3.5"><AiText text={explainOut} /></div>}
      </section>
      {[...chat].reverse().map((entry, i) => (
        <section key={i} className="card">
          <p className="font-extrabold">{entry.q}</p>
          <div className="mt-1.5"><AiText text={entry.answer} /></div>
        </section>
      ))}
    </Page>
  );
}
