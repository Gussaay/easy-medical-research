import { useEffect, useRef, useState } from 'react';
import { BellPlus, BookmarkPlus, Download, ExternalLink, Loader2, RefreshCw, ThumbsDown, ThumbsUp, Trash2 } from 'lucide-react';
import { Page, CopyButton } from '../components/ui.jsx';
import { useStore, uid, getStore, setStore } from '../lib/store.js';
import { saveToDevice } from '../lib/saveFile.js';
import { plainText } from '../lib/plainText.js';
import { searchEuropePmc, searchPubMed, searchTrials, tryTwice } from '../lib/sources.js';
import { afterCheck, isDue, itemKey, ledgerText, sinceYear } from '../lib/alerts.js';
import { rankFeed, titleWords } from '../lib/feedRank.js';

// Alerts: saved topics checked for new papers and new trials, on this device.
// One page holds the new-trials digest, the interest feed, the reading list and
// the ledger of every check. No AI and no server job.
async function runCheck(alert) {
  const q = alert.query || alert.topic;
  const since = sinceYear();
  const jobs = [
    ['PubMed', () => tryTwice(() => searchPubMed(`(${q}) AND ("${since}"[dp] : "3000"[dp])`, 20))],
    ['Europe PMC', () => tryTwice(() => searchEuropePmc(q, 20, since))],
    ['ClinicalTrials.gov', () => tryTwice(() => searchTrials(q))],
  ];
  const settled = await Promise.allSettled(jobs.map(([, run]) => run()));
  const failed = jobs.filter((_, i) => settled[i].status === 'rejected').map(([name]) => name);
  const value = (i) => (settled[i].status === 'fulfilled' ? settled[i].value : []);
  return { papers: [...value(0), ...value(1)], trials: value(2), failed };
}

export default function Alerts() {
  const [allAlerts, setAlerts] = useStore('alerts', []);
  const alerts = allAlerts.filter(a => a.kind !== 'project-quality-watch');
  const [reading, setReading] = useStore('readingList', []);
  const [topic, setTopic] = useState('');
  const [query, setQuery] = useState('');
  const [busy, setBusy] = useState('');
  const [fresh, setFresh] = useState({});
  const [note, setNote] = useState('');
  const auto = useRef(false);

  const check = async (id) => {
    const alert = getStore('alerts', []).find((a) => a.id === id && a.kind !== 'project-quality-watch');
    if (!alert) return;
    setBusy(id);
    const owner = getStore('account', null)?.uid;
    const found = await runCheck(alert);
    if (getStore('account', null)?.uid !== owner || !getStore('alerts', []).some(a => a.id === id && a.kind !== 'project-quality-watch')) { setBusy(''); return; }
    const done = afterCheck(alert, found);
    setAlerts(getStore('alerts', []).map((a) => (a.id === id ? done.alert : a)));
    setFresh((f) => ({ ...f, [id]: { ...done.fresh, first: done.first, failed: found.failed } }));
    setBusy('');
  };

  // Alerts not checked for a week are checked when the page opens, one at a time.
  useEffect(() => {
    if (auto.current) return;
    auto.current = true;
    (async () => { for (const a of getStore('alerts', []).filter((x) => x.kind !== 'project-quality-watch' && isDue(x))) await check(a.id); })();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Testers on 1.0.68: "Save the alert" cleared the field and nothing was there afterwards, with no
  // message. Now the alert is read back from the store before the field is cleared; if it is not
  // there, the words stay and the page says so, and on success it says the alert is saved.
  const [saved, setSaved] = useState(null);
  const add = () => {
    if (!topic.trim()) return;
    const a = { id: uid(), topic: topic.trim(), query: query.trim(), made: new Date().toISOString() };
    try {
      setStore('alerts', [a, ...getStore('alerts', []).filter((x) => x && x.id !== a.id)]);
    } catch { /* checked just below */ }
    if (!getStore('alerts', []).some((x) => x?.id === a.id)) {
      setSaved({ ok: false, text: 'The alert was not saved. Your words are still here: try again, and if it fails again, free some space in your library.' });
      return;
    }
    setSaved({ ok: true, text: `Saved "${a.topic}". Checking it now; the first check learns what is already published.` });
    setTopic(''); setQuery('');
    check(a.id);
  };
  const [watches, setWatches] = useStore('watches', []);
  const keep = (x, from) => {
    if (reading.some((r) => itemKey(r) === itemKey(x))) return;
    setReading([{ ...x, from, added: new Date().toISOString().slice(0, 10) }, ...reading].slice(0, 300));
  };
  const inReading = (x) => reading.some((r) => itemKey(r) === itemKey(x));
  const rawFeed = Object.entries(fresh).flatMap(([id, f]) => (f.papers || []).map((p) => ({ ...p, alert: alerts.find((a) => a.id === id)?.topic })));
  // Relevant / Not relevant presses stay on this device and reorder the feed.
  const [feedback, setFeedback] = useStore('feedFeedback', {});
  const marks = feedback && typeof feedback === 'object' ? feedback : {};
  const feed = rankFeed(rawFeed, marks, itemKey);
  const mark = (p, v) => {
    const k = itemKey(p);
    const next = { ...marks };
    if (next[k]?.v === v) delete next[k]; else next[k] = { v, words: titleWords(p.title) };
    setFeedback(Object.fromEntries(Object.entries(next).slice(-400)));
  };

  return (
    <Page title="Alerts">
      <section className="card space-y-2.5">
        <p className="muted text-[13px]">Save a topic and the app looks for new papers (PubMed and Europe PMC, this year and last) and trials (ClinicalTrials.gov). It checks each topic when you open this page if a week has passed, or when you press Check now. The first check only learns what is already published; later checks show what is new. Nothing is sent anywhere and no AI is used.</p>
        <label className="block text-[13px] font-semibold">Topic
          <input className="input mt-1 w-full" dir="auto" value={topic} onChange={(e) => { setTopic(e.target.value); setSaved(null); }} onKeyDown={(e) => { if (e.key === 'Enter') add(); }} enterKeyHint="done" placeholder="Zinc for diarrhoea in children" />
        </label>
        <label className="block text-[13px] font-semibold">Search words (optional, English)
          <input className="input mt-1 w-full" dir="ltr" value={query} onChange={(e) => setQuery(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') add(); }} enterKeyHint="done" placeholder="Left empty, the topic is used" />
        </label>
        <button type="button" className="btn-primary" disabled={!topic.trim()} onClick={add}><BellPlus size={16} /> Save the alert</button>
        {!topic.trim() && query.trim() && <p className="muted text-[12px]">Write a topic first; the search words alone cannot be saved.</p>}
        {saved && <p role="status" className={`text-[13px] font-semibold ${saved.ok ? 'text-emerald-700' : 'text-red-700'}`}>{saved.text}</p>}
      </section>

      {/* Searches watched from Find or a proposal: they are listed here too. */}
      {watches.length > 0 && (
        <section className="card space-y-2">
          <p className="text-[15px] font-bold">Watched searches ({watches.length})</p>
          <p className="muted text-[12px]">Saved from Find with Watch. Find checks them once a day and shows the new papers.</p>
          <ul className="space-y-1.5">
            {watches.map((w) => (
              <li key={w.id} className="flex items-start gap-2 text-[13px]">
                <span className="min-w-0 flex-1" dir="auto"><b>{w.query}</b> <span className="muted">{[w.author ? 'author' : '', w.source, w.lastChecked ? `checked ${new Date(w.lastChecked).toISOString().slice(0, 10)}` : ''].filter(Boolean).join(' · ')}</span></span>
                <button type="button" className="text-slate-500" aria-label={`Stop watching ${w.query}`} onClick={() => setWatches(getStore('watches', []).filter((x) => x.id !== w.id))}><Trash2 size={14} /></button>
              </li>
            ))}
          </ul>
        </section>
      )}

      {feed.length > 0 && (
        <section className="space-y-2">
          <p className="eyebrow px-1">New since your last check: {feed.length}</p>
          <p className="muted px-1 text-[12px]">Press Relevant or Not relevant and the papers that share their words move up or down next time. This stays on this device.</p>
          <ul className="space-y-2">
            {feed.map((p) => (
              <li key={itemKey(p)} className="card space-y-1">
                <p className="text-[14px] font-semibold" dir="auto">{plainText(p.title)}</p>
                <p className="muted text-[12px]">{[p.journal, p.year].filter(Boolean).join(' · ')}</p>
                {p.alert && <p className="text-[12px] font-semibold text-brand-800" dir="auto">Because you follow {p.alert}</p>}
                <div className="flex flex-wrap gap-2 pt-1">
                  {p.url && <a className="btn-soft inline-flex min-h-[36px] items-center gap-1 px-3 text-[13px]" href={p.url} target="_blank" rel="noreferrer">Open <ExternalLink size={13} /></a>}
                  <button type="button" className="btn-soft inline-flex min-h-[36px] items-center gap-1 px-3 text-[13px]" disabled={inReading(p)} onClick={() => keep(p, p.alert)}><BookmarkPlus size={14} /> {inReading(p) ? 'In your reading list' : 'Reading list'}</button>
                  <button type="button" aria-pressed={p.mark === 1} className={`btn-soft inline-flex min-h-[36px] items-center gap-1 px-3 text-[13px] ${p.mark === 1 ? 'chip-on' : ''}`} onClick={() => mark(p, 1)}><ThumbsUp size={14} /> Relevant</button>
                  <button type="button" aria-pressed={p.mark === -1} className={`btn-soft inline-flex min-h-[36px] items-center gap-1 px-3 text-[13px] ${p.mark === -1 ? 'chip-on' : ''}`} onClick={() => mark(p, -1)}><ThumbsDown size={14} /> Not relevant</button>
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}

      {alerts.length > 0 && (
        <section className="space-y-2.5">
          <p className="eyebrow px-1">Your alerts</p>
          {alerts.map((a) => {
            const f = fresh[a.id];
            const last = a.ledger?.[0];
            return (
              <div key={a.id} className="card space-y-2">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-[15px] font-bold" dir="auto">{a.topic}</p>
                    <p className="muted text-[12px]">{last ? `Last checked ${last.at.slice(0, 10)}: ${last.papers} papers and ${last.trials} trials found` : 'Not checked yet'}</p>
                  </div>
                  <button type="button" className="text-slate-500" aria-label={`Delete the alert ${a.topic}`} onClick={() => setAlerts(getStore('alerts', []).filter((x) => x.id !== a.id))}><Trash2 size={16} /></button>
                </div>
                {f && (
                  <p className="text-[13px]">
                    {f.first ? 'First check done: what is already published is now known, so the next check shows only new items.' : `${f.papers.length} new papers, ${f.trials.length} new trials.`}
                    {f.failed?.length ? <span className="text-amber-800"> {f.failed.join(', ')} did not answer, so this check may have missed some.</span> : null}
                  </p>
                )}
                {f?.trials?.length > 0 && (
                  <ul className="space-y-1">
                    {f.trials.map((t) => (
                      <li key={t.nctId} className="rounded-2xl bg-surface-wash p-2.5 text-[13px]">
                        <b>{t.title}</b> <span className="muted">({[t.nctId, t.status, t.phase].filter(Boolean).join(', ')})</span>{' '}
                        <a className="font-semibold text-brand-700 underline" href={`https://clinicaltrials.gov/study/${t.nctId}`} target="_blank" rel="noreferrer">Open</a>{' '}
                        <button type="button" className="font-semibold text-brand-700 underline" disabled={inReading(t)} onClick={() => keep({ ...t, url: `https://clinicaltrials.gov/study/${t.nctId}` }, a.topic)}>{inReading(t) ? 'In reading list' : 'Reading list'}</button>
                      </li>
                    ))}
                  </ul>
                )}
                <div className="flex flex-wrap gap-2">
                  <button type="button" className="btn-soft inline-flex min-h-[38px] items-center gap-1 px-3 text-[13px]" disabled={Boolean(busy)} onClick={() => check(a.id)}>{busy === a.id ? <Loader2 size={14} className="animate-spin" /> : <RefreshCw size={14} />} Check now</button>
                  {a.ledger?.length > 0 && <CopyButton text={ledgerText(a)} label="Copy the ledger" />}
                </div>
                {a.ledger?.length > 0 && (
                  <details className="text-[12px]">
                    <summary className="cursor-pointer font-semibold">Ledger: {a.ledger.length} checks</summary>
                    <ul className="mt-1 space-y-0.5">
                      {a.ledger.map((l) => <li key={l.at}>{l.at.slice(0, 10)}: {l.newPapers} new papers, {l.newTrials} new trials{l.failed?.length ? ` (${l.failed.join(', ')} did not answer)` : ''}</li>)}
                    </ul>
                  </details>
                )}
              </div>
            );
          })}
        </section>
      )}

      <section className="card space-y-2">
        <p className="text-[15px] font-bold">Reading list ({reading.length})</p>
        {reading.length ? (
          <ul className="space-y-1.5">
            {reading.map((r) => (
              <li key={itemKey(r)} className="flex items-start gap-2 text-[13px]">
                <span className="min-w-0 flex-1" dir="auto">{r.url ? <a className="font-semibold text-brand-700 underline" href={r.url} target="_blank" rel="noreferrer">{plainText(r.title)}</a> : plainText(r.title)} <span className="muted">{[r.year, r.from].filter(Boolean).join(' · ')}</span></span>
                <button type="button" className="text-slate-500" aria-label="Remove from the reading list" onClick={() => setReading(reading.filter((x) => itemKey(x) !== itemKey(r)))}><Trash2 size={14} /></button>
              </li>
            ))}
          </ul>
        ) : <p className="muted text-[13px]">Items you keep from your alerts appear here.</p>}
        {reading.length > 0 && <button type="button" className="btn-soft inline-flex min-h-[38px] items-center gap-1 px-3 text-[13px]" onClick={async () => setNote(await saveToDevice(new Blob([reading.map((r) => `${plainText(r.title)}${r.year ? ` (${r.year})` : ''}${r.doi ? ` https://doi.org/${r.doi}` : r.url ? ` ${r.url}` : ''}`).join('\n')], { type: 'text/plain' }), 'reading-list.txt'))}><Download size={14} /> Save the list</button>}
        {note && <p className="muted text-[12px]">{note}</p>}
      </section>
    </Page>
  );
}
