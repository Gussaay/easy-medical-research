import { useEffect, useState } from 'react';
import { Loader2 } from 'lucide-react';

/**
 * What is running while the AI works, and for how long, so a wait of a minute or two never looks stuck.
 * live is the run's own state: when the AI is busy it says when it asks again.
 */
export default function Waiting({ what, usual = '', live = null, L }) {
  const [t0] = useState(() => Date.now());
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t); }, []);
  const secs = Math.max(0, Math.round((now - t0) / 1000));
  const wait = live?.wait && live.wait.until > now ? Math.ceil((live.wait.until - now) / 1000) : 0;
  return (
    <p role="status" data-waiting="true" className="flex items-start gap-2 rounded-[12px] bg-surface-wash px-3 py-2 text-[13px] leading-5">
      <Loader2 size={15} className="mt-0.5 shrink-0 animate-spin" aria-hidden="true" />
      <span className="min-w-0 flex-1">
        {wait ? L(`The AI is busy. I will try again in ${wait} s.`, `الذكاء الاصطناعي مشغول. سأحاول مجددًا بعد ${wait} ث.`) : what}
        {usual && !wait && <span className="muted"> {usual}</span>}
      </span>
      <span className="muted shrink-0 tabular" aria-hidden="true">{secs} s</span>
    </p>
  );
}
