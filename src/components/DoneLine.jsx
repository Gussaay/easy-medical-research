import { useEffect, useRef, useState } from 'react';
import { Check, Loader2, Undo2 } from 'lucide-react';
import { painted } from './ui.jsx';

/**
 * Keeps a line in sight for the moment after it appears: the card it stands in has just become shorter,
 * and what stood above may go too, which would carry it off the screen. It stops at the reader's first touch.
 */
export function useInSight(ref, want = true) {
  useEffect(() => {
    if (!want) return undefined;
    let on = true;
    const stop = () => { on = false; };
    const look = () => {
      const box = on && ref.current?.getBoundingClientRect();
      if (box && (box.top < 80 || box.bottom > window.innerHeight - 170)) window.scrollBy({ top: box.top - window.innerHeight * 0.35, behavior: 'instant' });
    };
    look();
    const later = [120, 400, 900, 1600].map((t) => setTimeout(look, t));
    const touch = ['pointerdown', 'wheel', 'touchmove', 'keydown'];
    touch.forEach((e) => window.addEventListener(e, stop, { passive: true }));
    return () => { stop(); later.forEach(clearTimeout); touch.forEach((e) => window.removeEventListener(e, stop)); };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
}

/**
 * What an action did, said where its button was, with its own Undo (phone test, 26 Dec 2026: "make it on
 * the same line of the action"). undo: a function that takes it back, or null. onBack: told once it is back.
 */
export default function DoneLine({ text, undo = null, onBack = null, L, tone = 'done' }) {
  const [busy, setBusy] = useState(false);
  const [back, setBack] = useState(false);
  const [note, setNote] = useState('');
  const line = useRef(null);
  useInSight(line);
  if (!text) return null;
  const run = async () => {
    setBusy(true); setNote('');
    await painted();
    try { await undo(); setBack(true); onBack?.(); } catch (e) { setNote(e.message || String(e)); }
    setBusy(false);
  };
  return (
    <div ref={line} role="status" data-done-line className={`rounded-[12px] border px-3 py-1.5 text-[13px] font-semibold leading-5 ${back || tone !== 'done' ? 'border-line bg-surface-wash' : 'border-emerald-300 bg-emerald-50 text-emerald-800'}`}>
      <p className="flex min-h-[34px] items-center gap-2">
        {!back && tone === 'done' && <Check size={16} className="shrink-0" aria-hidden="true" />}
        <span className="min-w-0 flex-1">{back ? L('Undone. Your words are as they were.', 'تم التراجع. كلماتك كما كانت.') : text}</span>
        {undo && !back && <button type="button" disabled={busy} onClick={run} className="btn-ghost inline-flex min-h-[40px] shrink-0 items-center gap-1 px-2 text-[13px] underline">{busy ? <Loader2 size={14} className="animate-spin" aria-hidden="true" /> : <Undo2 size={14} aria-hidden="true" />} {L('Undo', 'تراجع')}</button>}
      </p>
      {note && <p className="pb-1 font-normal text-amber-900">{note}</p>}
    </div>
  );
}
