import { useEffect, useState } from 'react';
import { ExternalLink, Loader2, Mic, Search, Stethoscope } from 'lucide-react';
import { Page, AiText, CopyButton, ErrorNote, NeedKeyNote, PaperCard } from '../components/ui.jsx';
import { searchPubMed } from '../lib/sources.js';
import { clinicalAnswer, hasKey } from '../lib/ai.js';

// Point-of-care clinical Q&A: ask in Arabic or English, by voice or
// text; answer grounded only in fetched PubMed papers, every claim
// cited. The daily-use hook beside the research tools.
export default function Clinical() {
  const [question, setQuestion] = useState('');
  const [papers, setPapers] = useState([]);
  const [answer, setAnswer] = useState('');
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [listening, setListening] = useState(false);

  useEffect(() => {
    const pending = sessionStorage.getItem('era:clinical-question');
    if (pending) {
      sessionStorage.removeItem('era:clinical-question');
      setQuestion(pending);
    }
  }, []);

  const listen = () => {
    const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!Recognition) { setError('Voice input is not available in this browser — type your question.'); return; }
    const recognition = new Recognition();
    recognition.lang = 'ar-EG';
    recognition.interimResults = false;
    setListening(true);
    recognition.onresult = (event) => {
      setQuestion(event.results[0][0].transcript);
      setListening(false);
    };
    recognition.onerror = () => setListening(false);
    recognition.onend = () => setListening(false);
    recognition.start();
  };

  const askQuestion = async () => {
    if (!question.trim()) return;
    setBusy('search'); setError(''); setAnswer(''); setPapers([]);
    try {
      // Arabic questions search PubMed poorly; keep medical terms as typed
      // and let the answer explain in the question's language.
      const found = await searchPubMed(question, 12);
      const usable = found.filter((p) => p.abstract);
      if (!usable.length) {
        setError('No papers with abstracts found — try adding English medical terms (e.g. "zinc diarrhoea children").');
        setBusy('');
        return;
      }
      setPapers(usable);
      setBusy('answer');
      setAnswer(await clinicalAnswer(question, usable.slice(0, 8)));
    } catch (e) { setError(e.message); }
    setBusy('');
  };

  return (
    <Page title="Clinical Q&A" subtitle="Ask a clinical question, get cited answers from the literature">
      {!hasKey() && <NeedKeyNote />}
      <ErrorNote error={error} />
      <section className="card space-y-3">
        <div className="flex gap-2">
          <button
            className={`btn-soft shrink-0 px-4 ${listening ? 'bg-red-100 text-red-600' : ''}`}
            onClick={listen} aria-label="Ask by voice"
          >
            <Mic size={20} />
          </button>
          <input
            className="input flex-1"
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            placeholder="e.g. Does zinc shorten diarrhoea in children under five?"
            onKeyDown={(e) => e.key === 'Enter' && askQuestion()}
          />
          <button className="btn-primary shrink-0 px-4" disabled={Boolean(busy) || !question.trim()} onClick={askQuestion}>
            {busy ? <Loader2 size={18} className="animate-spin" /> : <Search size={18} />} Ask
          </button>
        </div>
        <p className="muted text-[13px] leading-relaxed">
          {listening ? 'Listening… speak now (Arabic or English).'
            : 'Answers come only from the papers fetched below — every claim cited, nothing invented. For guidelines, also check:'}
        </p>
        <div className="flex flex-wrap gap-2">
          <a className="btn-soft min-h-[38px] px-3 text-sm" target="_blank" rel="noreferrer"
            href={`https://www.nice.org.uk/guidance/published?ngt=Guidelines&ps=10&q=${encodeURIComponent(question)}`}>
            NICE guidelines <ExternalLink size={14} />
          </a>
          <a className="btn-soft min-h-[38px] px-3 text-sm" target="_blank" rel="noreferrer"
            href={`https://www.who.int/publications/i?searchQuery=${encodeURIComponent(question)}`}>
            WHO publications <ExternalLink size={14} />
          </a>
        </div>
      </section>

      {busy === 'answer' && (
        <p className="card flex items-center gap-2 text-sm font-semibold">
          <Loader2 size={17} className="animate-spin" /> Reading {papers.length} papers…
        </p>
      )}
      {answer && (
        <section className="card">
          <p className="eyebrow mb-1.5 flex items-center gap-1.5"><Stethoscope size={14} /> Answer</p>
          <AiText text={answer} />
          <div className="mt-2"><CopyButton text={answer} label="Copy answer" /></div>
          <p className="mt-2 rounded-2xl bg-amber-50 p-3 text-[13px] font-semibold text-amber-900">
            For research and learning — not patient care. This answer summarises the
            papers below; it is not medical advice for an individual patient and does
            not replace clinical judgement or local guidelines. Sources: PubMed.
          </p>
        </section>
      )}
      {papers.map((paper) => <PaperCard key={paper.id} paper={paper} />)}
    </Page>
  );
}
