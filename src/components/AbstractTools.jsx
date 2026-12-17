import { ErrorReport } from './ui.jsx';
import { useEffect, useRef, useState } from 'react';
import { Languages, Loader2, Pause, Play, SkipBack, SkipForward, Square, Volume2 } from 'lucide-react';
import { SPEEDS, speechLang, speechSentences } from '../lib/abstractAudio.js';
import { translateAbstract } from '../lib/ai.js';

const canSpeak = () => typeof window !== 'undefined' && 'speechSynthesis' in window;

/** The abstract read aloud, one sentence at a time, with the sentence shown as it is read. */
export function AbstractPlayer({ title, text, ar, onClose }) {
  const sentences = speechSentences(title, text);
  const [at, setAt] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState(1);
  const run = useRef(0);
  const L = (en, a) => (ar ? a : en);

  const speak = (i) => {
    if (!canSpeak() || i >= sentences.length) { setPlaying(false); return; }
    const token = run.current;
    const u = new SpeechSynthesisUtterance(sentences[i]);
    u.lang = speechLang(sentences[i]);
    u.rate = speed;
    u.onend = () => { if (run.current === token) { setAt(i + 1); speak(i + 1); } };
    u.onerror = () => { if (run.current === token) setPlaying(false); };
    setAt(i);
    speechSynthesis.speak(u);
  };
  const stop = () => { run.current += 1; if (canSpeak()) speechSynthesis.cancel(); setPlaying(false); };
  const play = (i = at >= sentences.length ? 0 : at) => { stop(); setPlaying(true); speak(i); };
  useEffect(() => () => { run.current += 1; if (canSpeak()) speechSynthesis.cancel(); }, []);

  if (!canSpeak()) return <p className="muted text-[13px] font-semibold">{L('This device has no voice for reading aloud.', 'لا يوجد صوت للقراءة بصوت عالٍ على هذا الجهاز.')}</p>;
  const current = sentences[Math.min(at, sentences.length - 1)] || '';
  return (
    <div className="mt-2 space-y-2 rounded-2xl bg-brand-50/60 p-3">
      <p className="eyebrow">{L(`Sentence ${Math.min(at + 1, sentences.length)} of ${sentences.length}`, `الجملة ${Math.min(at + 1, sentences.length)} من ${sentences.length}`)}</p>
      <p className="text-[14px] font-semibold leading-relaxed" dir="auto" aria-live="polite">{current}</p>
      <div className="flex flex-wrap items-center gap-2">
        <button className="btn-soft min-h-[40px] px-3" aria-label={L('Previous sentence', 'الجملة السابقة')} onClick={() => play(Math.max(0, at - 1))}><SkipBack size={16} /></button>
        <button className="btn-primary min-h-[40px] px-3 text-sm" onClick={() => (playing ? stop() : play())}>
          {playing ? <Pause size={16} /> : <Play size={16} />} {playing ? L('Pause', 'إيقاف مؤقت') : L('Play', 'تشغيل')}
        </button>
        <button className="btn-soft min-h-[40px] px-3" aria-label={L('Next sentence', 'الجملة التالية')} onClick={() => play(Math.min(sentences.length - 1, at + 1))}><SkipForward size={16} /></button>
        <select className="input !min-h-[40px] !w-auto !py-1 text-sm" value={speed} aria-label={L('Speed', 'السرعة')}
          onChange={(e) => { setSpeed(Number(e.target.value)); stop(); }}>
          {SPEEDS.map((s) => <option key={s} value={s}>{s}×</option>)}
        </select>
        <button className="btn-soft min-h-[40px] px-3 text-sm" onClick={() => { stop(); onClose?.(); }}><Square size={15} /> {L('Close', 'إغلاق')}</button>
      </div>
    </div>
  );
}

/** Under an abstract: listen to it, or translate it (English ↔ Arabic) beside the original. */
export default function AbstractTools({ paper, ar }) {
  const [player, setPlayer] = useState('');
  const [translation, setTranslation] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const L = (en, a) => (ar ? a : en);
  const abstractArabic = /[؀-ۿ]/.test(paper.abstract || '');
  const target = abstractArabic ? 'English' : 'Arabic';
  if (!paper.abstract) return null;
  return (
    <div className="mt-1">
      <div className="flex flex-wrap gap-3">
        <button className="inline-flex items-center gap-1 text-sm font-bold text-brand-700" onClick={() => setPlayer(player === 'abstract' ? '' : 'abstract')}>
          <Volume2 size={15} /> {L('Listen to abstract', 'استمع إلى الملخص')}
        </button>
        <button className="inline-flex items-center gap-1 text-sm font-bold text-brand-700" disabled={busy} onClick={async () => {
          if (translation) { setTranslation(''); return; }
          setBusy(true); setError('');
          try { setTranslation(await translateAbstract(paper.abstract, target)); } catch (e) { setError(e.message); }
          setBusy(false);
        }}>
          {busy ? <Loader2 size={15} className="animate-spin" /> : <Languages size={15} />}
          {translation ? L('Hide translation', 'أخفِ الترجمة') : target === 'Arabic' ? L('Translate to Arabic', 'ترجم إلى العربية') : L('Translate to English', 'ترجم إلى الإنجليزية')}
        </button>
      </div>
      {player === 'abstract' && <AbstractPlayer title={paper.title} text={paper.abstract} ar={ar} onClose={() => setPlayer('')} />}
      <ErrorReport error={error} />
      {error && <p role="alert" className="mt-1 text-[13px] font-semibold text-red-700">{error}</p>}
      {translation && (
        <div className="mt-2 rounded-2xl bg-surface-wash p-3">
          <p className="eyebrow">{L(`AI translation into ${target}. Check numbers and terms against the original before citing.`, `ترجمة بالذكاء الاصطناعي إلى ${target === 'Arabic' ? 'العربية' : 'الإنجليزية'}. راجع الأرقام والمصطلحات مقابل الأصل قبل الاستشهاد.`)}</p>
          <p className="mt-1 whitespace-pre-wrap text-sm leading-relaxed" dir="auto">{translation}</p>
          <div className="mt-2 flex flex-wrap gap-3">
            <button className="inline-flex items-center gap-1 text-sm font-bold text-brand-700" onClick={() => setPlayer(player === 'translation' ? '' : 'translation')}>
              <Volume2 size={15} /> {L('Listen to the translation', 'استمع إلى الترجمة')}
            </button>
          </div>
          {player === 'translation' && <AbstractPlayer title="" text={translation} ar={ar} onClose={() => setPlayer('')} />}
        </div>
      )}
    </div>
  );
}
