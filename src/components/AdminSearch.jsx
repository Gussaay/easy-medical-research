import { useEffect, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { ErrorNote } from './ui.jsx';
import { searchHealth, seconds } from '../lib/searchhealth.js';

// Admin > Search (managers only; the Firestore rules check again): the last 14 days of
// library searches. Opening it costs at most 14 reads.
export function SearchHealthTab({ L, load = () => import('../lib/cloud.js').then((m) => m.listSearchDays(14)) }) {
  const [days, setDays] = useState(null);
  const [error, setError] = useState('');
  useEffect(() => { load().then(setDays).catch((e) => setError(e.message)); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  if (error) return <ErrorNote error={error} />;
  if (!days) return <p className="card flex items-center gap-2 text-sm"><Loader2 size={16} className="animate-spin" aria-hidden="true" /> {L('Adding up searches…', 'أجمع عمليات البحث…')}</p>;
  const h = searchHealth(days);
  if (!h.searches) return <p className="card text-sm">{L('No library searches in the last 14 days.', 'لا توجد عمليات بحث في المكتبة خلال آخر 14 يومًا.')}</p>;
  const pct = (x) => (x == null ? '–' : `${x}%`);
  const tiles = [
    [L('Searches', 'عمليات البحث'), h.searches],
    [L('Found nothing', 'بلا نتائج'), pct(h.emptyShare)],
    [L('Average time', 'متوسط الوقت'), seconds(h.meanMs)],
    [L('Answered from memory', 'من الذاكرة مباشرة'), pct(h.cachedShare)],
  ];
  const facts = [
    [L('Understanding the question', 'فهم السؤال'), seconds(h.embedMs)],
    [L('Looking through the library', 'البحث في المكتبة'), seconds(h.retrieveMs)],
    [L('Took over 10 seconds', 'استغرقت أكثر من 10 ثوانٍ'), h.slow],
    [L('First search after a quiet period', 'أول بحث بعد فترة توقف'), h.coldStarts],
    [L('Ran on keywords only (a fault)', 'اعتمدت على الكلمات فقط (خلل)'), h.keywordOnly],
  ];
  const top = Math.max(1, ...h.rows.map((r) => r.searches));
  return (
    <section className="space-y-3">
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {tiles.map(([label, v]) => (
          <div key={label} className="card !p-3 text-center"><p className="tabular text-[22px] font-bold" dir="ltr">{v}</p><p className="muted text-[12px] leading-4">{label}</p></div>
        ))}
      </div>
      <section className="card space-y-2">
        <h3 className="text-[15px] font-bold leading-6">{L('Searches by day', 'البحث حسب اليوم')}</h3>
        <ul className="space-y-1.5">
          {h.rows.map((r) => (
            <li key={r.day} className="flex items-center gap-2 text-[13px]">
              <span className="tabular w-12 shrink-0" dir="ltr">{r.day.slice(5)}</span>
              <span className="h-2.5 flex-1 overflow-hidden rounded-full bg-black/5" aria-hidden="true">
                <span className="flex h-full overflow-hidden rounded-full" style={{ width: `${(r.searches / top) * 100}%` }}>
                  <span className="h-full" style={{ flex: Math.max(0, r.searches - r.empty), background: 'var(--brand)' }} />
                  <span className="h-full" style={{ flex: r.empty, background: '#E9A23B' }} />
                </span>
              </span>
              <span className="tabular shrink-0">{L(`${r.searches}, ${r.empty} empty`, `${r.searches}، منها ${r.empty} بلا نتائج`)}</span>
            </li>
          ))}
        </ul>
      </section>
      <dl className="card space-y-1.5 text-[13px]">
        {facts.map(([label, v]) => <div key={label} className="flex justify-between gap-3"><dt>{label}</dt><dd className="tabular font-semibold" dir="ltr">{v}</dd></div>)}
      </dl>
      <p className="muted px-1 text-[12px] leading-5">{L('Last 14 days. Only counts and times are kept, never the questions.', 'آخر 14 يومًا. تُحفظ الأعداد والأوقات فقط، ولا تُحفظ الأسئلة.')}</p>
    </section>
  );
}
