import { useEffect, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { useArabic } from '../lib/lang.js';
import { useWorking } from '../lib/working.js';

/** A small sign at the foot of the screen while something a tap asked for is still on its way. */
export default function WorkingSign() {
  const on = useWorking();
  const arabic = useArabic();
  const [show, setShow] = useState(false);
  // Shown only when it takes a moment, and kept through the short gap between two requests.
  useEffect(() => { const t = setTimeout(() => setShow(on), on ? 450 : 350); return () => clearTimeout(t); }, [on]);
  if (!show) return null;
  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-[calc(5.75rem+env(safe-area-inset-bottom))] z-[60] flex justify-center" role="status" data-working>
      <span className="inline-flex min-h-[40px] items-center gap-2 rounded-full bg-slate-900 px-4 text-[14px] font-semibold text-white shadow-lg">
        <Loader2 size={16} className="animate-spin" aria-hidden="true" /> {arabic ? 'أعمل…' : 'Working…'}
      </span>
    </div>
  );
}
