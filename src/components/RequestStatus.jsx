import { statusOf } from '../lib/services.js';

const LOOK = { new: 'bg-amber-100 text-amber-900', open: 'bg-brand-100 text-brand-800', done: 'bg-green-100 text-green-800', closed: 'bg-slate-100 text-slate-600' };

/** Where a service request stands, as a small label. mine: what the person sees; the team sees "New" instead of "Sent". */
export default function RequestStatus({ status, L, mine = false }) {
  const s = statusOf(status);
  return (
    <span className={`shrink-0 rounded-full px-2.5 py-0.5 text-[13px] font-semibold leading-5 ${LOOK[s.tone]}`}>
      {s.id === 'new' && !mine ? L('New', 'جديد') : L(s.en, s.ar)}
    </span>
  );
}
