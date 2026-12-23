import { useMemo, useState } from 'react';
import { ListChecks, Loader2, Wand2 } from 'lucide-react';
import { layerA } from '../lib/writingLayers.js';
import { rewriteParagraph } from '../lib/fixengine.js';
import { readLayers } from '../lib/layerrun.js';
import { LAYERS } from '../lib/onecheck.js';
import { ChangePreview } from './FixKit.jsx';

const EN = (en) => en;

/** Check one paragraph only: the writing rules at once, language and study design when asked. */
export default function ParagraphCheck({ text, section = '', onUse }) {
  const [on, setOn] = useState(false);
  const [busy, setBusy] = useState(false);
  const [read, setRead] = useState(null); // { of, sentences, words }
  const [error, setError] = useState('');
  const rules = useMemo(() => {
    if (!on) return null;
    const one = rewriteParagraph(text, {});
    const two = layerA(one.text || text);
    return { text: two.text || text, why: [...new Set([...one.notes, ...two.fixes.map((f) => f.why)])] };
  }, [on, text]);
  if (!String(text || '').trim()) return null;
  if (!on) {
    return (
      <button type="button" onClick={() => setOn(true)} className="inline-flex min-h-[34px] items-center gap-1 rounded-full px-3 text-[13px] font-semibold text-brand-800 hover:bg-brand-50">
        <ListChecks size={14} aria-hidden="true" /> Check this paragraph
      </button>
    );
  }
  const ask = async () => {
    setBusy(true); setError('');
    try { const r = await readLayers([{ text, section }]); setRead({ of: text, sentences: r.sentences, words: r.words, waiting: r.waiting }); } catch (e) { setError(e.message || String(e)); }
    setBusy(false);
  };
  const changed = rules.text !== text;
  const rows = (read?.sentences || []).flatMap((s) => s.fixes.map((f) => ({ ...f, sentence: s.text })));
  return (
    <div className="w-full space-y-2 rounded-[10px] border border-line bg-white p-3 text-[13px] leading-5" data-paragraph-check="true">
      {changed ? (
        <div className="space-y-2">
          <p><b>{LAYERS.a.en}:</b> {rules.why.join('. ') || 'Spacing'}</p>
          <ChangePreview changes={[{ before: text, after: rules.text }]} L={EN} />
          <button type="button" onClick={() => onUse(rules.text)} className="btn-primary inline-flex min-h-[36px] items-center gap-1.5 px-3 text-[13px]"><Wand2 size={13} aria-hidden="true" /> Put it in</button>
        </div>
      ) : <p>The writing rules found nothing to change here.</p>}
      {rows.map((f, i) => (
        <div key={i} className="space-y-1.5 border-t border-line pt-2">
          <p><b>{LAYERS[f.layer].en}:</b> {f.why}{f.guideline ? ` Guideline: ${f.guideline}` : ''}</p>
          {f.to && text.includes(f.sentence) ? (
            <>
              <ChangePreview changes={[{ before: f.sentence, after: f.to }]} L={EN} />
              <button type="button" onClick={() => onUse(text.replace(f.sentence, () => f.to))} className="btn-primary inline-flex min-h-[36px] items-center gap-1.5 px-3 text-[13px]"><Wand2 size={13} aria-hidden="true" /> Put it in</button>
            </>
          ) : <p className="rounded-[8px] bg-slate-50 p-2" dir="auto">{f.sentence}</p>}
        </div>
      ))}
      {read && !rows.length && !read.words && <p>The language and study-design reading found nothing to change.</p>}
      {read?.words && <p className="text-amber-800">{read.words[0]}</p>}
      {error && <p className="text-red-700" role="alert">{error}</p>}
      {(!read || read.of !== text) && (
        <button type="button" onClick={ask} disabled={busy} className="btn-soft inline-flex min-h-[36px] items-center gap-1.5 px-3 text-[13px]">
          {busy && <Loader2 size={13} className="animate-spin" aria-hidden="true" />} {busy ? 'Reading…' : 'Read it for language and study design too'}
        </button>
      )}
    </div>
  );
}
