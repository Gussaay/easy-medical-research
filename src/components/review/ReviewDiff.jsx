import { reviewDiff } from '../../lib/reviewLinkClient.js';

export default function ReviewDiff({ before, after }) {
  return <div className="rounded-xl border bg-surface p-3 text-sm leading-relaxed whitespace-pre-wrap break-words" data-review-diff dir="auto">
    {reviewDiff(before, after).map(([op,text],i) => op === '-' ? <del key={i} className="text-red-700 line-through decoration-red-700">{text}</del>
      : op === '+' ? <ins key={i} className="text-brand-700 underline decoration-brand-700">{text}</ins>
        : <span key={i}>{text}</span>)}
  </div>;
}
