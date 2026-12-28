import { useMemo, useState } from 'react';
import { CircleCheck, CircleDashed, CircleX, Download } from 'lucide-react';
import { useStore } from '../lib/store.js';
import { saveToDevice } from '../lib/saveFile.js';
import { markdownToDocx } from '../lib/docx.js';
import { checklistFor, reportingInfo, reportingOptions, officialReportingSource } from '../lib/fixes.js';
import { confirmedFor, reportingRows, reportingMarkdown, prismaSummary } from '../lib/prismaChecklist.js';
import { textPrint } from './IntegrityGate.jsx';

// Shared reporting-screen used by the manuscript submission pack. Author
// confirmations are bound to this manuscript version, checklist and passage.
export default function ReportingChecklist({ text = '', title = '', scope = 'paste', guideline = 'PRISMA 2020' }) {
  const [selected, setSelected] = useState('');
  const name = selected || checklistFor(guideline) || '';
  const rows = useMemo(() => name ? reportingRows(name, text) : [], [text, name]);
  const s = prismaSummary(rows);
  const print = textPrint(text);
  const [account] = useStore('account', null);
  const [stored, setStored] = useStore(`reportingConfirmed:${scope}`, null);
  const owner = account?.uid || 'local';
  const valid = stored?.owner === owner && stored?.scope === scope;
  const saved = valid ? stored.guidelines?.[name] : null;
  const confirmed = confirmedFor(rows, saved, print);
  const [open, setOpen] = useState(false);
  const [note, setNote] = useState('');
  const toggle = (row) => {
    const passages = Object.fromEntries(rows.filter(r => confirmed.has(r.n)).map(r => [String(r.n), r.quote]));
    if (confirmed.has(row.n)) delete passages[String(row.n)];
    else if (row.found) passages[String(row.n)] = row.quote;
    setStored({ owner, scope, guidelines: { ...(valid ? stored.guidelines : {}), [name]: { print, passages } } });
  };
  if (!String(text).trim()) return null;
  const meta = reportingInfo(name);
  return (
    <section className="card space-y-2">
      <h2 className="text-[17px] font-extrabold">Reporting checklist</h2>
      <select className="input" aria-label="Submission reporting guideline" value={name} onChange={e => { setSelected(e.target.value); setNote(''); }}>
        {!name && <option value="">Select a reporting guideline</option>}
        {reportingOptions().map(o => <option key={o.id} value={o.id}>{o.label}</option>)}
      </select>
      {!name ? <p className="muted text-sm">No matching supported checklist detected{guideline ? ` for ${guideline}` : ''}. Select one manually or consult the <a href={officialReportingSource(guideline)} target="_blank" rel="noreferrer" className="underline">official guideline</a> for this design.</p> : <>
        <p className="muted text-xs">{meta.scope} <a href={meta.source} target="_blank" rel="noreferrer" className="underline">Official source</a></p>
        <p className="text-sm">{s.found} of {s.total} screening cues have possible text matches; {confirmed.size} author-confirmed; {s.missing} no text match. References and appendices are not screened.</p>
        {saved && saved.print !== print && <p className="text-amber-800 text-sm">Text changed. Prior confirmations no longer apply.</p>}
        <button className="btn-soft" onClick={() => setOpen(!open)}>{open ? 'Hide screening items' : `Show ${s.total} screening items`}</button>
        {open && <ol className="space-y-1.5">
          {rows.map(r => {
            const Icon = !r.found ? CircleX : confirmed.has(r.n) ? CircleCheck : CircleDashed;
            const colour = !r.found ? 'text-red-700' : confirmed.has(r.n) ? 'text-green-700' : 'text-amber-700';
            return <li key={r.n} className="rounded-lg border border-slate-200 p-2 text-[13px]">
              <p className="flex items-center gap-1.5 font-bold"><Icon size={16} className={colour} /> {r.n}. {r.en} <span className="muted font-normal">· {r.section}</span></p>
              {r.note && <p className="muted">{r.note}</p>}
              {r.found ? <>
                <p className="mt-1 border-s-2 border-brand-300 ps-2" dir="auto">“{r.quote}”</p>
                <label className="mt-1 flex items-center gap-1.5 font-semibold">
                  <input type="checkbox" checked={confirmed.has(r.n)} onChange={() => toggle(r)} />
                  I checked the official item and this passage reports it.
                </label>
              </> : <p className="mt-1 font-semibold text-amber-800">No text match; check manually or explain why it does not apply.</p>}
            </li>;
          })}
        </ol>}
        <button className="btn-soft" onClick={async () => {
          try { setNote(await saveToDevice(markdownToDocx(reportingMarkdown(name, rows, confirmed, title), `${name} screening`), `${name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-screening.docx`)); } catch (e) { setNote(e.message); }
        }}><Download size={16} /> Save reporting screening (Word)</button>
        {note && <p className="text-sm font-semibold text-brand-900">{note}</p>}
        <p className="muted text-[12px]">This is a screening aid, not official compliance or quality certification. Check all details and applicable extensions independently.</p>
      </>}
    </section>
  );
}
