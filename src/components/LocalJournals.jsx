import { ErrorReport } from './ui.jsx';
import { useState } from 'react';
import { ExternalLink, FileText, MapPin, Plus, Trash2 } from 'lucide-react';
import { useStore } from '../lib/store.js';
import { ScopusNote, useScopusIndex } from './ScopusWarning.jsx';
import { findJournal } from '../lib/scopus.js';
import { CHECKED_ON, FIELDS, LOCAL_JOURNALS, REGIONS, filterJournals, makeOwnJournal } from '../lib/localJournals.js';

// Journals from Sudan, Egypt, the Arab region and Africa, plus any the person adds.
export function LocalJournals({ onPrepare = null }) {
  const [own, setOwn] = useStore('myJournals', []);
  const [region, setRegion] = useState('');
  const [field, setField] = useState('');
  const [query, setQuery] = useState('');
  const [adding, setAdding] = useState(false);
  const [form, setForm] = useState({ name: '', country: '', field: 'general', url: '' });
  const [error, setError] = useState('');
  const scopus = useScopusIndex();
  const list = filterJournals([...own, ...LOCAL_JOURNALS], { region: region === 'own' ? '' : region, field, query })
    .filter((j) => region !== 'own' || j.own);

  const add = () => {
    const j = makeOwnJournal(form);
    if (!j) { setError('Add a name and the journal’s web address, starting with https://'); return; }
    setOwn([j, ...own]); setForm({ name: '', country: '', field: 'general', url: '' }); setAdding(false); setError('');
  };

  return (
    <details className="card space-y-3">
      <summary className="flex cursor-pointer items-center gap-2 text-lg font-extrabold">
        <MapPin size={20} className="text-brand-700" /> Local and regional journals
      </summary>
      <p className="muted text-sm leading-relaxed">
        Journals from Sudan, Egypt, the Arab region and Africa that publish child health and general medicine. Websites
        and listings were checked on {new Date(CHECKED_ON).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })}.
        Fees and indexing change, so confirm both on the journal’s own site before you submit.
      </p>
      <div className="flex flex-wrap gap-1.5">
        {[{ id: '', en: 'All regions' }, ...REGIONS, ...(own.length ? [{ id: 'own', en: 'Added by me' }] : [])].map((r) => (
          <button key={r.id || 'all'} className={`chip ${region === r.id ? 'bg-brand-700 text-white' : 'bg-slate-100 text-slate-600'}`} onClick={() => setRegion(r.id)}>{r.en}</button>
        ))}
      </div>
      <div className="flex gap-2">
        <select className="input" value={field} onChange={(e) => setField(e.target.value)}>
          <option value="">All fields</option>
          {FIELDS.map((f) => <option key={f.id} value={f.id}>{f.en}</option>)}
        </select>
        <input className="input" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search by name" />
      </div>
      <ul className="space-y-2">
        {list.map((j) => (
          <li key={j.id} className="flex items-start justify-between gap-2 rounded-2xl border border-line p-3">
            <div className="min-w-0">
              <a href={j.url} target="_blank" rel="noopener noreferrer" className="flex items-center gap-1 font-bold text-brand-800 underline-offset-2 hover:underline">
                {j.name} <ExternalLink size={14} />
              </a>
              <p className="muted text-[13px]">
                {[j.country, FIELDS.find((f) => f.id === j.field)?.en, j.publisher].filter(Boolean).join(' · ')}
              </p>
              {j.seenIn.length > 0 && <p className="text-[12px] font-semibold text-green-800">Listed in {j.seenIn.join(', ')}</p>}
              {j.own && <p className="text-[12px] font-semibold text-slate-600">Added by you</p>}
              {onPrepare && <button type="button" data-prepare={j.id} onClick={() => onPrepare(j)} className="mod-solid mt-2 inline-flex min-h-[44px] items-center gap-1.5 rounded-full px-3.5 text-[13.5px] font-semibold"><FileText size={14} aria-hidden="true" /> Prepare for this journal</button>}
              {findJournal(scopus, { title: j.name, issns: j.issns || [] }) && <div className="mt-1"><ScopusNote hit={findJournal(scopus, { title: j.name, issns: j.issns || [] })} choosing /></div>}
            </div>
            {j.own && (
              <button className="btn-soft px-2" aria-label={`Remove ${j.name}`} onClick={() => setOwn(own.filter((x) => x.id !== j.id))}><Trash2 size={16} /></button>
            )}
          </li>
        ))}
        {!list.length && <li className="muted text-sm">No journal matches. Try another region or field.</li>}
      </ul>
      {adding ? (
        <div className="space-y-2 rounded-2xl bg-slate-50 p-3">
          <input className="input" placeholder="Journal name" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
          <input className="input" placeholder="Country" value={form.country} onChange={(e) => setForm({ ...form, country: e.target.value })} />
          <select className="input" value={form.field} onChange={(e) => setForm({ ...form, field: e.target.value })}>
            {FIELDS.map((f) => <option key={f.id} value={f.id}>{f.en}</option>)}
          </select>
          <input className="input" placeholder="https://" value={form.url} onChange={(e) => setForm({ ...form, url: e.target.value })} />
          <ErrorReport error={error} />
          {error && <p className="text-sm font-semibold text-red-700">{error}</p>}
          <div className="flex gap-2"><button className="btn-primary" onClick={add}>Add</button><button className="btn-soft" onClick={() => setAdding(false)}>Cancel</button></div>
        </div>
      ) : (
        <button className="btn-soft" onClick={() => setAdding(true)}><Plus size={16} /> Add a journal you know</button>
      )}
    </details>
  );
}
