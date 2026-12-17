import { Link } from 'react-router-dom';
import { Gauge } from 'lucide-react';
import { meterById, useMeter } from '../lib/limits.js';
import { useArabic } from '../lib/lang.js';

// The amber meter for a free allowance: "2 of 3 free reference checks this month".
// Hidden when limits are off or the plan has none. In the beta (preview) it
// says the checks stay free for now; once limits are on it says when you have
// run out and points to Plans.
const AMBER = '#E9A23B';

export default function UsageMeter({ id, className = '' }) {
  const arabic = useArabic();
  const L = (en, ar) => (arabic ? ar : en);
  const s = useMeter(id);
  const m = meterById(id);
  if (!s.shown || !m) return null;
  const per = s.per === 'day' ? L('today', 'اليوم') : L('this month', 'هذا الشهر');
  const noun = m.en[s.limit === 1 ? 0 : 1];
  const shownUsed = Math.min(s.used, s.limit);
  const share = s.limit ? Math.min(1, s.used / s.limit) : 1;
  // In the beta nothing is limited, so the meter counts uses and shows no allowance: "3 of 3" beside
  // "Free and unlimited" read as a limit already reached (testers on 1.0.68).
  const beta = s.mode === 'preview';
  const usedNoun = m.en[s.used === 1 ? 0 : 1];
  const line = beta
    ? L(`${s.used} ${usedNoun} used ${per}`, `استُخدم ${s.used} من ${m.ar} ${per}`)
    : L(`${shownUsed} of ${s.limit} free ${noun} ${per}`, `${shownUsed} من ${s.limit} ${m.ar} المجانية ${per}`);
  let note = '';
  // During the beta the Plans page says once that nothing is stopped; repeating it
  // under every meter read as a contradiction beside a limit line (owner, 18 Dec 2026).
  if (s.blocked) note = L(`You have used all ${s.limit}. They start again next ${s.per === 'day' ? 'day' : 'month'}, or see Plans.`, `استخدمتها كلها. تتجدد ${s.per === 'day' ? 'غدًا' : 'الشهر القادم'}، أو اطّلع على الخطط.`);
  else if (s.left === 1) note = L('1 left.', 'بقي واحد.');
  return (
    <div className={`rounded-[14px] border px-3 py-2 ${className}`} style={{ borderColor: `${AMBER}66`, background: `${AMBER}14` }}
      role="status" aria-label={line}>
      <div className="flex items-center gap-2 text-[13px] font-semibold">
        <Gauge size={15} style={{ color: AMBER }} aria-hidden="true" />
        <span className="min-w-0 flex-1">{line}</span>
        {(s.blocked || s.mode === 'on') && <Link to="/plans" className="shrink-0 underline">{L('Plans', 'الخطط')}</Link>}
      </div>
      {!beta && (
        <div className="mt-1.5 h-1.5 overflow-hidden rounded-full" style={{ background: `${AMBER}33` }}>
          <div className="h-full rounded-full transition-[width] duration-base" style={{ width: `${Math.round(share * 100)}%`, background: AMBER }} />
        </div>
      )}
      {note && <p className="muted mt-1 text-[12px] leading-4">{note}</p>}
    </div>
  );
}

/** The meters together, for the Plans page. */
export function AllMeters({ ids }) {
  return <div className="space-y-2">{ids.map((id) => <UsageMeter key={id} id={id} />)}</div>;
}
