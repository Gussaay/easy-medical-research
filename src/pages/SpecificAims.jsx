import { Plus, Trash2, Download } from 'lucide-react';
import { useState } from 'react';
import { useLocation } from 'react-router-dom';
import { Page, CopyButton } from '../components/ui.jsx';
import { useStore } from '../lib/store.js';
import { projectForPath } from '../lib/projects.js';
import { aimsPage } from '../lib/proposalchain.js';
import { saveToDevice } from '../lib/saveFile.js';
import { AIM_PARTS, aimsGaps, aimsText, emptyAim } from '../lib/specificAims.js';

// Specific aims page: the user writes each part, the app lays out the page and
// names what is missing. It writes nothing for the user.
export default function SpecificAims() {
  const [state, setState] = useStore('specificAims', { title: '', parts: {}, aims: [emptyAim(), emptyAim()] });
  const [note, setNote] = useState('');
  const { pathname, search } = useLocation();
  const [proposals] = useStore('proposals', []);
  const project = projectForPath(pathname, search)?.project || null;
  const steps = (Array.isArray(proposals) ? proposals : []).find((x) => x?.chain && project && x.projectId === project.id) || null;
  const { title = '', parts = {}, aims = [] } = state;
  const set = (patch) => setState({ ...state, ...patch });
  const setPart = (id, v) => set({ parts: { ...parts, [id]: v } });
  const setAim = (i, patch) => set({ aims: aims.map((a, j) => (j === i ? { ...a, ...patch } : a)) });
  const gaps = aimsGaps(parts, aims);
  const text = aimsText(parts, aims, title);
  const words = text.split(/\s+/).filter(Boolean).length;

  return (
    <Page title="Specific aims page">
      <section className="card space-y-3">
        {steps && (
          <button type="button" className="btn-soft min-h-[44px] w-full px-3 text-[14px]" onClick={() => { if (!text || window.confirm('Replace what is on this page with your proposal?')) setState(aimsPage(steps)); }}>Fill it from my proposal</button>
        )}
        <p className="muted text-[13px]">Write each part in your own words. The page is laid out for you below, in the usual order, and the app says what is still missing. It adds nothing of its own.</p>
        <label className="block text-[13px] font-semibold">Study title
          <input className="input mt-1 w-full" dir="auto" value={title} onChange={(e) => set({ title: e.target.value })} />
        </label>
        {AIM_PARTS.map((p) => (
          <label key={p.id} className="block text-[13px] font-semibold">{p.label}{p.need ? '' : ' (optional)'}
            <textarea className="input mt-1 w-full" rows={2} dir="auto" value={parts[p.id] || ''} onChange={(e) => setPart(p.id, e.target.value)} placeholder={p.hint} />
          </label>
        ))}
      </section>

      <section className="card space-y-3">
        <p className="text-[15px] font-bold">Aims</p>
        {aims.map((a, i) => (
          <div key={i} className="space-y-2 rounded-2xl bg-surface-wash p-3">
            <div className="flex items-center justify-between">
              <p className="text-[13px] font-bold">Aim {i + 1}</p>
              {aims.length > 1 && <button type="button" className="text-slate-500" aria-label={`Remove aim ${i + 1}`} onClick={() => set({ aims: aims.filter((_, j) => j !== i) })}><Trash2 size={16} /></button>}
            </div>
            <input className="input w-full" dir="auto" value={a.title} onChange={(e) => setAim(i, { title: e.target.value })} placeholder="What this aim will find out" />
            <textarea className="input w-full" rows={2} dir="auto" value={a.approach} onChange={(e) => setAim(i, { approach: e.target.value })} placeholder="How: design, participants, main measure" />
          </div>
        ))}
        {aims.length < 4 && <button type="button" className="btn-soft inline-flex min-h-[40px] items-center gap-1 px-3 text-[13px]" onClick={() => set({ aims: [...aims, emptyAim()] })}><Plus size={14} /> Add an aim</button>}
      </section>

      <section className="card space-y-2">
        <p className="text-[15px] font-bold">Still missing</p>
        {gaps.length ? <ul className="list-disc space-y-1 ps-5 text-[13px] text-amber-800">{gaps.map((g) => <li key={g}>{g}</li>)}</ul> : <p className="text-[13px] font-semibold text-green-700">Every part is filled in.</p>}
      </section>

      <section className="card space-y-2">
        <div className="flex items-center justify-between"><p className="text-[15px] font-bold">Your page</p><span className="muted text-[12px]">{words} words{words > 550 ? ' (most fit one page under about 550)' : ''}</span></div>
        {text ? <div className="whitespace-pre-wrap rounded-2xl bg-surface-wash p-3 text-[14px] leading-6" dir="auto">{text}</div> : <p className="muted text-[13px]">Start writing above and the page appears here.</p>}
        {text && (
          <div className="flex flex-wrap gap-2">
            <CopyButton text={text} label="Copy the page" />
            <button type="button" className="btn-soft inline-flex min-h-[40px] items-center gap-1 px-3 text-[13px]" onClick={async () => setNote(await saveToDevice(new Blob([text], { type: 'text/plain' }), 'specific-aims.txt'))}><Download size={14} /> Save as a file</button>
          </div>
        )}
        {note && <p className="muted text-[12px]">{note}</p>}
      </section>
    </Page>
  );
}
