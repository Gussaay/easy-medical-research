// The provenance line, in one place: a reading shown from a kept record says
// which model read it, the date it was read, and that it is a replay, and a kept
// reference verdict says the date it was checked and that it is kept from that
// check. Every surface that shows a stored reading or a stored verdict uses
// these two, so the words are the same on the project's review panel, in Read
// papers with AI, in the paper's references panel and in the Library
// (developer review, 17 Dec 2026: a replay that looks fresh is the defect).
import { useState } from 'react';
import { History, RefreshCw } from 'lucide-react';
import { CHECK_AGAIN, READ_AGAIN, keptVerdictWords, readWords, replayWords } from '../lib/shared.js';

/**
 * A reading, with the date and the model that made it, and the control that makes
 * a new one. `fresh` is for a reading made in this sitting: it says "Read by X on
 * <date>." instead of passing a kept one for a new read. `onAgain` is the
 * button's action; without it only the line is shown.
 *
 * The confirmation belongs to the button, not to a section somewhere else. It
 * used to set a flag in the review panel, whose confirmation renders inside the
 * chapter-by-chapter section; when that section was collapsed the button looked
 * available and did nothing at all (round 1, 1.0.141, 18 Dec 2026). A control
 * answers where it is.
 */
export function ReadingProvenance({ record, L, fresh = false, onAgain = null, againLabel = READ_AGAIN, busy = false, note = '', className = '' }) {
  const [confirm, setConfirm] = useState(false);
  const words = fresh ? readWords(record) : replayWords(record);
  if (!words.en) return null;
  return (
    <div className={`flex flex-wrap items-start gap-x-2 gap-y-1 text-[12px] leading-4 ${className}`}>
      <p className="min-w-0 flex-1 font-semibold text-brand-800 [overflow-wrap:anywhere]" data-provenance={fresh ? 'fresh' : 'replay'}>
        <History size={13} className="me-1 inline-block align-[-2px]" aria-hidden="true" />
        {L(words.en, words.ar)}
      </p>
      {note && <span className="muted w-full">{note}</span>}
      {onAgain && (
        // A button that is disabled because the review is still running must say
        // so. It used to be disabled with no word beside it, so pressing it did
        // nothing and the app looked as if it had ignored him (round 1, 18 Dec).
        <button
          type="button"
          disabled={busy}
          onClick={() => setConfirm(true)}
          title={busy ? L('The review is still running. You can read the whole document again when it finishes.', 'المراجعة ما زالت تعمل. يمكنك قراءة المستند كله مجددًا عند انتهائها.') : undefined}
          className="btn-ghost inline-flex min-h-[32px] shrink-0 items-center gap-1 px-2 text-[12px] font-semibold disabled:opacity-60"
        >
          <RefreshCw size={12} className={busy ? 'animate-spin' : ''} aria-hidden="true" /> {L(againLabel.en, againLabel.ar)}
          {busy ? L(' (when the review finishes)', ' (عند انتهاء المراجعة)') : ''}
        </button>
      )}
      {onAgain && confirm && !busy && (
        <span className="flex flex-wrap items-center gap-2 text-[12px]">
          {L('Read the whole document again? What is already in your document stays.', 'أقرأ المستند كله مجددًا؟ ما أُضيف إلى مستندك يبقى.')}
          <button type="button" onClick={() => { setConfirm(false); onAgain(); }} className="btn-soft min-h-[32px] px-2 text-[12px]">{L('Yes, again', 'نعم، مجددًا')}</button>
          <button type="button" onClick={() => setConfirm(false)} className="btn-ghost min-h-[32px] px-2 text-[12px]">{L('Cancel', 'إلغاء')}</button>
        </span>
      )}
    </div>
  );
}

/**
 * A reference verdict kept from an earlier check, with the control that checks
 * this one reference again now. `verdict` carries `checkedAt` (and `state`).
 */
export function VerdictProvenance({ verdict, L, onAgain = null, busy = false, className = '' }) {
  const words = keptVerdictWords(verdict);
  return (
    <div className={`flex flex-wrap items-center gap-x-2 gap-y-1 text-[12px] leading-4 ${className}`}>
      <p className="min-w-0 flex-1 font-semibold text-brand-800 [overflow-wrap:anywhere]" data-provenance="verdict">
        <History size={13} className="me-1 inline-block align-[-2px]" aria-hidden="true" />
        {L(words.en, words.ar)}
      </p>
      {onAgain && (
        <button type="button" disabled={busy} onClick={onAgain}
          className="btn-ghost inline-flex min-h-[32px] shrink-0 items-center gap-1 px-2 text-[12px] font-semibold">
          <RefreshCw size={12} className={busy ? 'animate-spin' : ''} aria-hidden="true" /> {L(CHECK_AGAIN.en, CHECK_AGAIN.ar)}
        </button>
      )}
    </div>
  );
}
