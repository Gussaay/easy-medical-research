import { ErrorReport } from './ui.jsx';
import { useMemo, useState } from 'react';
import { Download, FileUp, Users } from 'lucide-react';
import { useStore } from '../lib/store.js';
import { saveToDevice } from '../lib/saveFile.js';
import { compareDecisions, decisionsFile, finalDecisions, parseDecisionsFile } from '../lib/agreement.js';

// Second reviewer: each person screens on their own phone, swaps a decisions
// file, and the app shows agreement (Cohen's kappa) and the records to settle.
export function DualScreening({ labelled, topic }) {
  const [settings, setSettings] = useStore('settings', {});
  const [other, setOther] = useState(null);
  const [error, setError] = useState('');
  const [note, setNote] = useState('');
  const [resolutions, setResolutions] = useState({});

  const mine = useMemo(() => decisionsFile(labelled, settings.myName || '', topic).decisions, [labelled, settings.myName, topic]);
  const cmp = useMemo(() => (other ? compareDecisions(mine, other.decisions) : null), [mine, other]);
  const fin = cmp ? finalDecisions(cmp, resolutions) : null;
  const s = cmp?.stats;

  const exportMine = async () => {
    try {
      setNote(await saveToDevice(new Blob([JSON.stringify(decisionsFile(labelled, settings.myName || '', topic), null, 2)], { type: 'application/json' }),
        `screening-${(settings.myName || 'reviewer').toLowerCase().replace(/[^a-z0-9]+/g, '-')}.json`));
    } catch (e) { setNote(e.message); }
  };
  const open = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try { setOther(parseDecisionsFile(await file.text())); setResolutions({}); setError(''); } catch (err) { setError(err.message); }
  };
  const exportFinal = async () => {
    const esc = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const titles = new Map([...mine, ...other.decisions].map((d) => [d.key, d.title]));
    const lines = [['Record', 'Title', 'Final decision', 'How'], ...fin.decisions.map((d) => [d.key, titles.get(d.key), d.label, d.how])];
    try { setNote(await saveToDevice(new Blob([lines.map((r) => r.map(esc).join(',')).join('\n')], { type: 'text/csv' }), 'screening-final-decisions.csv')); } catch (err) { setNote(err.message); }
  };

  return (
    <details className="card space-y-3">
      <summary className="flex cursor-pointer items-center gap-2 text-lg font-extrabold">
        <Users size={20} className="text-brand-700" /> Second reviewer and agreement (kappa)
      </summary>
      <p className="muted text-sm leading-relaxed">
        Systematic reviews ask for two people to screen on their own. Screen here, save your decisions and send the file to
        your co-reviewer. When theirs comes back, open it to see how far you agree and which records to settle together.
      </p>
      <label className="block text-sm font-semibold">Your name
        <input className="input mt-1" value={settings.myName || ''} onChange={(e) => setSettings({ ...settings, myName: e.target.value })} />
      </label>
      <div className="grid gap-2 sm:grid-cols-2">
        <button className="btn-soft" disabled={!labelled.length} onClick={exportMine}>
          <Download size={18} /> Save my {labelled.length} decisions
        </button>
        <label className="btn-soft cursor-pointer justify-center">
          <FileUp size={18} /> Open the other reviewer&apos;s file
          <input type="file" accept=".json,application/json" className="hidden" onChange={open} />
        </label>
      </div>
      {note && <p className="rounded-2xl bg-brand-50 p-3 text-sm font-semibold text-brand-900">{note}</p>}
      <ErrorReport error={error} />
      {error && <p className="rounded-2xl bg-red-50 p-3 text-sm font-semibold text-red-700">{error}</p>}
      {cmp && (
        <div className="space-y-3">
          <p className="text-sm">
            Comparing your decisions with <b>{other.reviewer}</b>: {cmp.pairs.length} records screened by both
            {cmp.onlyMine.length ? `, ${cmp.onlyMine.length} only by you` : ''}
            {cmp.onlyTheirs.length ? `, ${cmp.onlyTheirs.length} only by ${other.reviewer}` : ''}.
          </p>
          {s && (
            <div className="grid grid-cols-3 gap-2 text-center">
              <div className="rounded-2xl bg-slate-50 p-3"><p className="text-2xl font-extrabold">{s.kappa == null ? '–' : s.kappa.toFixed(2)}</p><p className="muted text-xs">Cohen&apos;s kappa</p></div>
              <div className="rounded-2xl bg-slate-50 p-3"><p className="text-2xl font-extrabold">{Math.round(s.po * 100)}%</p><p className="muted text-xs">Raw agreement</p></div>
              <div className="rounded-2xl bg-slate-50 p-3"><p className="text-2xl font-extrabold">{cmp.conflicts.length}</p><p className="muted text-xs">To settle</p></div>
            </div>
          )}
          {s?.kappa != null && (
            <p className="text-sm">
              <b>{s.label}</b> agreement (approximate 95% CI {s.low.toFixed(2)} to {s.high.toFixed(2)}, n = {s.n}).
              {s.kappa < 0.6 ? ' Below 0.6 usually means the two of you read the criteria differently: talk them through before you go on.' : ''}
            </p>
          )}
          {s && <p className="rounded-2xl bg-slate-50 p-3 text-[13px]">For your methods: “Two reviewers independently screened {s.n} titles and abstracts; agreement was {s.kappa == null ? 'complete (κ undefined because all ratings used one category)' : `κ = ${s.kappa.toFixed(2)} (approximate 95% CI ${s.low.toFixed(2)} to ${s.high.toFixed(2)})`}. Disagreements were resolved by discussion.”</p>}
          {cmp.conflicts.map((c) => (
            <div key={c.key} className="space-y-1.5 rounded-2xl border border-line p-3">
              <p className="text-sm font-semibold">{c.title}</p>
              <p className="muted text-xs">You: {c.mine.label}{c.mine.reason ? ` (${c.mine.reason})` : ''} · {other.reviewer}: {c.theirs.label}{c.theirs.reason ? ` (${c.theirs.reason})` : ''}</p>
              <div className="flex gap-1.5">
                {['include', 'exclude'].map((label) => (
                  <button key={label} className={`chip ${resolutions[c.key] === label ? 'bg-brand-700 text-white' : 'bg-slate-100 text-slate-600'}`}
                    onClick={() => setResolutions({ ...resolutions, [c.key]: label })}>Agreed: {label}</button>
                ))}
              </div>
            </div>
          ))}
          {fin && (
            <button className="btn-primary w-full" disabled={fin.open > 0} onClick={exportFinal}>
              <Download size={18} /> {fin.open ? `${fin.open} records still to settle` : 'Save the final decisions (CSV)'}
            </button>
          )}
        </div>
      )}
    </details>
  );
}
