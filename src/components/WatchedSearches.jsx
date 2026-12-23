import { useEffect, useState } from 'react';
import { BellRing, Loader2 } from 'lucide-react';
import { getStore, setStore, useStore } from '../lib/store.js';
import { searchPubMed, searchSemanticScholar } from '../lib/sources.js';
import { PaperCard } from './ui.jsx';

/** The searches being watched, checked once a day when Find opens, with what is new under them. */
export default function WatchedSearches({ L }) {
  const [watches, setWatches] = useStore('watches', []);
  const [library] = useStore('library', []);
  const [fresh, setFresh] = useState([]);
  const [checking, setChecking] = useState(false);

  const check = async () => {
    const current = getStore('watches', []);
    if (!current.length) return;
    setChecking(true);
    const found = [];
    const updated = [];
    for (const watch of current) {
      try {
        const papers = watch.source === 'scholar'
          ? await searchSemanticScholar(watch.query, 10)
          : await searchPubMed(watch.query, 10);
        const seen = new Set(watch.seenIds || []);
        papers.filter((p) => !seen.has(p.id)).forEach((p) => found.push({ paper: p, query: watch.query }));
        updated.push({ ...watch, lastChecked: Date.now(), seenIds: [...seen, ...papers.map((p) => p.id)].slice(-200) });
      } catch {
        updated.push(watch);
      }
    }
    // One added or stopped while the check ran is kept as it is now.
    const byId = new Map(updated.map((w) => [w.id, w]));
    setStore('watches', getStore('watches', []).map((w) => byId.get(w.id) || w));
    setFresh(found);
    setChecking(false);
  };

  useEffect(() => {
    if (getStore('watches', []).some((w) => Date.now() - (w.lastChecked || 0) > 20 * 3600 * 1000)) check();
  }, []);

  if (!watches.length) return null;
  return (
    <section className="card space-y-3">
      <div className="flex items-center justify-between gap-2">
        <h2 className="flex items-center gap-2 text-[17px] font-semibold">
          <BellRing size={20} className="text-brand-700" /> {L(`Watched searches (${watches.length})`, `عمليات بحث متابعة (${watches.length})`)}
        </h2>
        <button type="button" className="btn-soft min-h-[38px] px-3 text-sm" disabled={checking} onClick={check}>
          {checking ? <Loader2 size={15} className="animate-spin" /> : null} {L('Check now', 'تحقق الآن')}
        </button>
      </div>
      {watches.map((w) => (
        <div key={w.id} className="flex items-center gap-2 text-sm">
          <p className="min-w-0 flex-1 truncate font-semibold">{w.query}</p>
          <button type="button" className="shrink-0 font-bold text-red-500" onClick={() => setWatches(watches.filter((x) => x.id !== w.id))}>
            {L('Stop', 'إيقاف')}
          </button>
        </div>
      ))}
      {fresh.length > 0 && (
        <div className="space-y-3">
          <p className="eyebrow">{L(`${fresh.length} new paper${fresh.length === 1 ? '' : 's'} since last check`, `${fresh.length} ورقة جديدة منذ آخر فحص`)}</p>
          {fresh.slice(0, 6).map(({ paper, query }) => (
            <div key={paper.id} className="space-y-1">
              <p className="px-1 text-[13px] font-bold text-slate-500">{L('from', 'من')} “{query}”</p>
              <PaperCard paper={paper} saved={library.some((p) => p.id === paper.id)} hideRelated />
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
