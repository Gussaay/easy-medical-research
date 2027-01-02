import { requestedDatasetId, workflowToolUrl } from '../lib/workflowNavigation.js';

import { DATA_ACCEPT } from '../lib/filetypes.js';
import { useDataProject, usePickedDataProject } from '../components/ProjectPick.jsx';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { studyOf } from '../lib/studies.js';
import {
  BarChart3, Database, FileSpreadsheet, FileUp, Loader2, Pencil, Plus,
  Save, Table2, Trash2, X,
} from 'lucide-react';
import { Page, ErrorNote } from '../components/ui.jsx';
import SureButton from '../components/SureButton.jsx';
import {
  FIELD_TYPES, normalizeDataset, rowValues, slugify, summarize, toCsv,
  toSpssSyntax, validateRecord,
} from '../lib/datacollection.js';
import { DATA_PRIVACY, attachData, choicesOf, deleteDataset, fillForm, filesFor, readDataFile } from '../lib/projectdata.js';
import { saveToDevice } from '../lib/saveFile.js';
import { getStore, useStore, uid } from '../lib/store.js';
import { KoboDeidSection } from '../components/round2.jsx';

// Data collection: build a survey form, enter records on the phone,
// migrate existing data in from Excel / CSV / SPSS .sav, summarise,
// and export back out (CSV, Excel, SPSS syntax + CSV).
export default function Data() {
  const [datasets, setDatasets] = useStore('datasets', []);
  const [params] = useSearchParams();
  const [activeId, setActiveId] = useState(() => { const wanted = params.get('form'); const owner = params.get('project'); const scope = owner ? (getStore('projects', []).find(p=>p.id===owner) || {id:owner}) : null; return requestedDatasetId(datasets,wanted,scope); }); // ?form= opens one form, from the questionnaire
  const [tab, setTab] = useState('entry'); // entry | records | form | summary
  const [values, setValues] = useState({});
  const [editingId, setEditingId] = useState(null);
  const [errors, setErrors] = useState([]);
  const [error, setError] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState('');
  const [search, setSearch] = useState('');
  const fileRef = useRef(null);
  const [importPreview,setImportPreview]=useState(null);
  const [account]=useStore('account',null);
  // "Pick from your project": the picked project's data file opens here.
  const pickedData = usePickedDataProject();
  useEffect(() => { const wanted = requestedDatasetId(datasets, params.get('form'), pickedData); if (wanted || pickedData?.dataId) { setActiveId(wanted || pickedData.dataId); } }, [pickedData?.id, pickedData?.dataId, params.get('form')]); // eslint-disable-line react-hooks/exhaustive-deps

  const stored = (Array.isArray(datasets) ? datasets : []).find((d) => d && d.id === activeId) || null;
  const dataset = useMemo(() => normalizeDataset(stored), [stored]);
  const home = useDataProject();
  const [projects] = useStore('projects', []);
  const open = home?.id;
  const scopeRef = useRef(open);
  useEffect(() => { if (scopeRef.current !== open) { scopeRef.current = open; setActiveId(pickedData?.dataId || null); setValues({}); setEditingId(null);setImportPreview(null); } }, [open, pickedData?.dataId]);

  // The files of the project you came from; the others are one tap away.
  const files = useMemo(() => filesFor(open || '', datasets, projects), [open, datasets, projects]);
  const [others, setOthers] = useState(false);
  // The proposal of the project you came from is offered first.
  const proposals = [...(getStore('proposals', []) || [])].filter((p) => p && (!open || p.projectId === open || !p.projectId)).sort((a, b) => Number(Boolean(open) && b.projectId === open) - Number(Boolean(open) && a.projectId === open));

  const persist = (updated) => {
    if (updated.projectId && !getStore('projects', []).some(p => p?.id === updated.projectId)) { setError('This project is no longer available.'); return; }
    setDatasets(now => now.some((d) => d.id === updated.id)
      ? now.map((d) => (d.id === updated.id ? updated : d))
      : [updated, ...now]);
  };

  const newDataset = (name, fields, records = [], more = {}) => {
    const owner = open || more.projectId;
    if (owner && !getStore('projects', []).some(p => p?.id === owner)) { setError('This project is no longer available.'); return null; }
    if (open && more.projectId && more.projectId !== open) { setError('The selected proposal belongs to another project.'); return null; }
    const created = normalizeDataset({ id: uid(), name, fields, records, createdAt: Date.now(), ...more, ...(owner ? { projectId: owner } : {}) });
    persist(created);
    setActiveId(created.id);
    // Opened from a project with no data yet: the file belongs to it, and its data stage knows.
    const project = created.projectId && getStore('projects', []).find(p => p?.id === created.projectId);
    // An empty form gives its place in the project to the file that has the records.
    const linked = project?.dataId && datasets.find((d) => d.id === project.dataId);
    if (project && (!project.dataId || (linked && !linked.records?.length && created.records.length)) && !project.dataDeclined && studyOf(project) === 'data') {
      attachData(project, created);
      setNote(`Kept in your project “${project.name}”.`);
    }
    setTab(created.records.length ? 'records' : 'form');
    return created;
  };

  const fromProposal = (proposal) => {
    const variables = (proposal.variables || '').split('\n').map((v) => v.trim()).filter(Boolean);
    if (!variables.length) { setError('That proposal has no variables listed yet — add them in the Proposal builder.'); return; }
    // The type chosen for each variable in the proposal comes with it; one with no type yet is a number.
    const typed = new Map((proposal.chain?.f?.vars || []).map((x) => [String(x.name || '').trim(), x]));
    // Made once already and still empty: that form is opened, not a second one beside it.
    const before = datasets.find((d) => d?.proposalId === proposal.id && (!open||d.projectId===open));
    const form = variables.map((v) => {
      const x = typed.get(v); const choices = choicesOf(x);
      return { name: slugify(v), label: v, type: x?.type || 'number', role: x?.role || '', required: false, options: choices.length ? choices : /^sex$/i.test(v) && x?.type === 'choice' ? ['Male', 'Female'] : [], min: '', max: '' };
    });
    if (before) { setActiveId(before.id); setTab(before.records?.length?'records':'form'); setNote('Opened the existing form without overwriting its variables or records. Review any new proposal variables in the form builder.'); return; }
    newDataset(proposal.title || 'Study data', form, [], { proposalId: proposal.id, ...(proposal.projectId ? { projectId: proposal.projectId } : {}) });
  };

  const importFile = async (file) => {
    if(!file)return;
    const owner=account?.uid,projectId=open||null;
    setBusy('import');setError('');setNote('');setImportPreview(null);
    try{
      const created=await readDataFile(file);
      if(getStore('account',null)?.uid!==owner||scopeRef.current!==open)return;
      // Only a form belonging to the opened project can be a candidate;
      // opening another project's dataset deliberately does not import there.
      const eligible=d=>d&&!d.records?.length&&(d.projectId||null)===(projectId||null);
      const form=eligible(dataset)?dataset:files.mine.find(d=>d.proposalId&&eligible(d));
      const into=form?fillForm(normalizeDataset(form),created):null;
      setImportPreview({owner,projectId,created,form,into,fileName:file.name});
    }catch(e){setError(e.message||'Import failed — check the file and try again.');}
    finally{setBusy('');}
  };
  const confirmImport=mode=>{
    const p=importPreview;
    if(!p)return;
    if(getStore('account',null)?.uid!==p.owner||(open||null)!==p.projectId){setImportPreview(null);setError('The account or project changed. Please select the file again.');return;}
    if(mode==='map'&&p.into){
      const current=getStore('datasets',[]).find(d=>d?.id===p.form.id);
      if(!current||current.records?.length||(current.projectId||null)!==p.projectId||JSON.stringify(normalizeDataset(current).fields)!==JSON.stringify(normalizeDataset(p.form).fields)){
        setError('The form changed after this preview. Select the file again; no records were imported.');setImportPreview(null);return;
      }
      persist(p.into.dataset);setActiveId(p.into.dataset.id);setTab('records');
      const project=getStore('projects',[]).find(x=>x?.id===p.into.dataset.projectId);
      if(project&&project.dataId!==p.into.dataset.id&&!getStore('datasets',[]).find(d=>d.id===project.dataId)?.records?.length)attachData(project,p.into.dataset);
      setNote(`${p.created.records.length} records imported after confirmation. ${p.into.filled} matched variables; ${p.into.added} additional columns. Original file values retained in the source snapshot.`);
    }else{
      const created=newDataset(p.created.name,p.created.fields,p.created.records,{sourceSnapshot:p.created.sourceSnapshot});
      if(created)setNote(`Imported ${p.created.records.length} records and ${p.created.fields.length} columns as a separate dataset; the old form was not changed.`);
    }
    setImportPreview(null);
  };
  const preview=importPreview&&<section className="card space-y-3" data-import-preview>
    <h2 className="text-lg font-extrabold">Review the import</h2>
    <p className="text-sm">{importPreview.fileName} · {importPreview.created.records.length} records · {importPreview.created.fields.length} columns. No data have been saved yet.</p>
    {importPreview.into?<><p className="font-semibold">Proposed mapping into {importPreview.form.name}</p><ul className="divide-y divide-line rounded-xl border border-line px-3">{importPreview.into.mapping.map((row,i)=><li key={i} className="py-2 text-sm"><b>{row.question}</b><p>{row.source?'From: '+row.source:'Not matched — remains empty'}</p>{(row.fromType!==row.toType||row.optionsChanged)&&<p className="text-amber-800">Review schema change: {row.fromType} → {row.toType}{row.optionsChanged?' · choice options expanded':''}.</p>}</li>)}</ul>{importPreview.into.extraColumns.length>0&&<p className="text-sm">Extra columns to keep: {importPreview.into.extraColumns.join(', ')}</p>}<button className="btn-primary w-full" onClick={()=>confirmImport('map')}>Confirm mapping and import</button></>:importPreview.form?<p className="text-amber-800">Too few form questions match these columns. Import as a separate dataset rather than changing the form.</p>:null}
    <button className={importPreview.into?'btn-soft w-full':'btn-primary w-full'} onClick={()=>confirmImport('separate')}>Import as a separate dataset</button>
    <button className="btn-ghost w-full" onClick={()=>setImportPreview(null)}>Cancel import</button>
    <p className="muted text-xs">The source snapshot is retained for audit. No existing records are overwritten.</p>
  </section>;
  const saveRecord = () => {
    const problems = validateRecord(dataset.fields, values);
    setErrors(problems);
    if (problems.length) return;
    const cleaned = Object.fromEntries(dataset.fields.map((f) => {
      let value = values[f.name] ?? '';
      if ((f.type === 'number' || f.type === 'scale') && value !== '') value = Number(value);
      return [f.name, value === '' ? null : value];
    }));
    const records = editingId
      ? dataset.records.map((r) => (r.id === editingId ? { ...r, values: cleaned } : r))
      : [...dataset.records, { id: uid(), createdAt: Date.now(), values: cleaned }];
    persist({ ...dataset, records });
    setValues({});
    setEditingId(null);
    setNote(editingId ? 'Record updated.' : `Record ${records.length} saved.`);
  };

  const exportFile = async (kind) => {
    setError('');
    try {
      const base = slugify(dataset.name) || 'dataset';
      if (kind === 'csv') {
        setNote(await saveToDevice(new Blob([toCsv(dataset.fields, dataset.records)], { type: 'text/csv' }), `${base}.csv`));
      } else if (kind === 'spss') {
        setNote(await saveToDevice(new Blob([toCsv(dataset.fields, dataset.records)], { type: 'text/csv' }), `${base}.csv`));
        setNote(await saveToDevice(new Blob([toSpssSyntax(base, dataset.fields)], { type: 'text/plain' }), `${base}.sps`));
      } else {
        const XLSX = await import('xlsx');
        const rows = dataset.records.map((r) => Object.fromEntries(
          dataset.fields.map((f) => [f.label || f.name, Array.isArray(rowValues(r)[f.name]) ? rowValues(r)[f.name].join('; ') : rowValues(r)[f.name]]),
        ));
        const sheet = XLSX.utils.json_to_sheet(rows);
        const workbook = XLSX.utils.book_new();
        XLSX.utils.book_append_sheet(workbook, sheet, 'Data');
        const out = XLSX.write(workbook, { bookType: 'xlsx', type: 'array' });
        setNote(await saveToDevice(
          new Blob([out], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }),
          `${base}.xlsx`,
        ));
      }
    } catch (e) { setError(e.message); }
  };

  const visibleRecords = useMemo(() => {
    if (!dataset) return [];
    if (!search.trim()) return dataset.records;
    const term = search.toLowerCase();
    return dataset.records.filter((r) =>
      Object.values(rowValues(r)).some((v) => String(v ?? '').toLowerCase().includes(term)));
  }, [dataset, search]);

  const summary = useMemo(
    () => (dataset ? summarize(dataset.fields, dataset.records) : []),
    [dataset],
  );

  const fieldInput = (field) => {
    const value = values[field.name] ?? '';
    const set = (v) => setValues({ ...values, [field.name]: v });
    if (field.type === 'choice' || field.type === 'yesno') {
      const options = field.type === 'yesno' ? ['Yes', 'No'] : field.options;
      return (
        <div className="flex flex-wrap gap-2">
          {options.map((option) => (
            <button
              key={option}
              className={`chip ${String(value) === option ? 'bg-brand-700 text-white' : 'bg-slate-100 text-slate-600'}`}
              onClick={() => set(String(value) === option ? '' : option)}
            >
              {option}
            </button>
          ))}
        </div>
      );
    }
    if (field.type === 'multi') {
      const chosen = Array.isArray(value) ? value : [];
      return (
        <div className="flex flex-wrap gap-2">
          {field.options.map((option) => (
            <button
              key={option}
              className={`chip ${chosen.includes(option) ? 'bg-brand-700 text-white' : 'bg-slate-100 text-slate-600'}`}
              onClick={() => set(chosen.includes(option) ? chosen.filter((c) => c !== option) : [...chosen, option])}
            >
              {option}
            </button>
          ))}
        </div>
      );
    }
    if (field.type === 'scale') {
      return (
        <div className="flex gap-2">
          {[1, 2, 3, 4, 5].map((n) => (
            <button
              key={n}
              className={`chip min-w-[44px] justify-center ${Number(value) === n ? 'bg-brand-700 text-white' : 'bg-slate-100 text-slate-600'}`}
              onClick={() => set(n)}
            >
              {n}
            </button>
          ))}
        </div>
      );
    }
    return (
      <input
        className="input"
        type={field.type === 'number' ? 'number' : field.type === 'date' ? 'date' : 'text'}
        inputMode={field.type === 'number' ? 'decimal' : undefined}
        value={value}
        onChange={(e) => set(e.target.value)}
        placeholder={field.label}
      />
    );
  };

  if (!dataset) {
    return (
      <Page pick="data" title="Data collection" subtitle="Survey forms, data entry, Excel & SPSS migration">
        <p className="card bg-amber-50 text-sm font-semibold leading-relaxed text-amber-900">
          Privacy: {DATA_PRIVACY}
        </p>
        <ErrorNote error={error} />
        {preview}
        {note && <p className="text-sm font-semibold text-green-700">{note}</p>}
        <section className="card space-y-3">
          <h2 className="text-lg font-extrabold">Start a dataset</h2>
          <button
            className="btn-primary w-full"
            onClick={() => newDataset('New study data', [
              { name: 'participant_id', label: 'Participant ID', type: 'text', required: true, options: [], min: '', max: '' },
            ])}
          >
            <Plus size={18} /> Build a survey form
          </button>
          <button className="btn-soft w-full" disabled={busy === 'import'} onClick={() => fileRef.current?.click()}>
            {busy === 'import' ? <Loader2 size={18} className="animate-spin" /> : <FileUp size={18} />}
            Import from Excel / CSV / SPSS (.sav)
          </button>
          <input
            ref={fileRef}
            type="file"
            accept={DATA_ACCEPT}
            className="hidden"
            onChange={(e) => { importFile(e.target.files[0]); e.target.value = ''; }}
          />
          <p className="muted text-[13px] font-semibold leading-relaxed">
            SPSS value labels become choice options; Excel columns get their types inferred.
            If a file matches an empty proposal form, review the column mapping before deciding whether to fill it.
          </p>
          {proposals.filter((p) => p.variables?.trim()).map((p) => (
            <button key={p.id} className="btn-soft w-full justify-between px-4" onClick={() => fromProposal(p)}>
              <span className="truncate">From proposal: {p.title || 'Untitled'}</span>
              <Database size={17} className="shrink-0" />
            </button>
          ))}
        </section>

        {files.others.length > 0 && <button type="button" className="min-h-[40px] text-[13px] font-semibold text-brand-800 underline" onClick={() => setOthers(!others)}>{others ? 'Hide the other files' : `Show other files (${files.others.length})`}</button>}
        {[...files.mine, ...(others ? files.others : [])].map((d) => (
          <section key={d.id} className="card flex flex-wrap items-center gap-2">
            <div className="min-w-[45%] flex-1">
              <p className="truncate font-extrabold">{d.name}</p>
              <p className="muted text-[13px] font-semibold">
                {d.records?.length || 0} records · {d.fields?.length || 0} fields
              </p>
            </div>
            <button className="btn-primary min-h-[42px] px-4" onClick={() => { setActiveId(d.id); setTab('entry'); }}>
              Open
            </button>
            <SureButton
              className="btn-ghost min-h-[42px] px-2 text-red-500"
              question={`Delete ${d.name || 'this dataset'} and its ${(d.records || []).length} records for good? It also goes from any project that uses it.`}
              yes="Delete"
              onYes={() => deleteDataset(d.id)}
              label="Delete dataset"
            >
              <Trash2 size={18} />
            </SureButton>
          </section>
        ))}
      </Page>
    );
  }

  return (
    <Page pick="data" title={dataset.name} subtitle={`${dataset.records.length} records · ${dataset.fields.length} fields`}>
      <ErrorNote error={error} />
      {preview}
      {note && <p className="text-sm font-semibold text-green-700">{note}</p>}

      {dataset.records.length>0&&(!open||dataset.projectId===open)&&<Link className="btn-primary w-full" to={workflowToolUrl('/analysis?data='+encodeURIComponent(dataset.id),open,'data')}><BarChart3 size={18}/> Review quality and analyse</Link>}
      <div className="flex flex-wrap gap-2">
        <button className="chip bg-slate-100 text-slate-600" onClick={() => {setActiveId(null);setImportPreview(null);}}>← Datasets</button>
        {[['entry', 'Data entry'], ['records', 'Records'], ['form', 'Form builder'], ['summary', 'Summary']].map(([id, label]) => (
          <button
            key={id}
            className={`chip ${tab === id ? 'bg-brand-700 text-white' : 'bg-slate-100 text-slate-600'}`}
            onClick={() => setTab(id)}
          >
            {label}
          </button>
        ))}
      </div>

      {!dataset.records.length && (!open || (dataset.projectId||null)===open) && (
        <button className="btn-soft w-full" disabled={busy === 'import'} onClick={() => fileRef.current?.click()}>
          {busy === 'import' ? <Loader2 size={18} className="animate-spin" /> : <FileUp size={18} />}
          Fill this form from Excel / CSV / SPSS (.sav)
        </button>
      )}
      <input ref={fileRef} type="file" accept={DATA_ACCEPT} className="hidden" onChange={(e) => { importFile(e.target.files[0]); e.target.value = ''; }} />

      {tab === 'entry' && (
        <section className="card space-y-4">
          <h2 className="text-lg font-extrabold">{editingId ? 'Edit record' : `New record #${dataset.records.length + 1}`}</h2>
          {dataset.fields.map((field) => (
            <div key={field.name} className="space-y-1.5">
              <p className="text-sm font-extrabold">
                {field.label}{field.required && <span className="text-red-500"> *</span>}
              </p>
              {field.ask && field.ask !== field.label && <p className="text-[15px] leading-6" dir="auto">{field.ask}</p>}
              {fieldInput(field)}
            </div>
          ))}
          {errors.length > 0 && (
            <div className="rounded-2xl bg-red-50 p-3.5 text-sm font-semibold text-red-700">
              {errors.map((e) => <p key={e}>{e}</p>)}
            </div>
          )}
          <div className="flex gap-2">
            <button className="btn-primary flex-1" onClick={saveRecord}>
              <Save size={18} /> {editingId ? 'Save changes' : 'Save record'}
            </button>
            {editingId && (
              <button className="btn-soft px-4" onClick={() => { setEditingId(null); setValues({}); }}>
                <X size={17} /> Cancel
              </button>
            )}
          </div>
        </section>
      )}

      {tab === 'records' && (
        <section className="card space-y-3">
          <input
            className="input"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search records…"
          />
          <div>
            <table className="w-full table-fixed text-left text-sm">
              <thead>
                <tr className="border-b border-slate-200">
                  <th className="py-2 pe-2 font-extrabold">#</th>
                  {dataset.fields.slice(0, 5).map((f) => (
                    <th key={f.name} className="py-2 pe-2 font-extrabold">{f.label}</th>
                  ))}
                  <th className="py-2" />
                </tr>
              </thead>
              <tbody>
                {visibleRecords.slice(0, 100).map((record, i) => (
                  <tr key={record.id} className="border-b border-slate-100">
                    <td className="py-2 pe-2 font-bold text-slate-400">{i + 1}</td>
                    {dataset.fields.slice(0, 5).map((f) => (
                      <td key={f.name} className="max-w-[130px] truncate py-2 pe-2">
                        {Array.isArray(record.values[f.name])
                          ? record.values[f.name].join('; ')
                          : String(record.values[f.name] ?? '—')}
                      </td>
                    ))}
                    <td className="whitespace-nowrap py-2 text-right">
                      <button
                        className="btn-ghost min-h-[36px] px-2"
                        onClick={() => { setValues(record.values); setEditingId(record.id); setTab('entry'); }}
                        aria-label="Edit record"
                      >
                        <Pencil size={16} />
                      </button>
                      <SureButton
                        className="btn-ghost min-h-[36px] px-2 text-red-500"
                        question="Delete this record for good?"
                        yes="Delete"
                        onYes={() => persist({ ...dataset, records: dataset.records.filter((r) => r.id !== record.id) })}
                        label="Delete record"
                      >
                        <Trash2 size={16} />
                      </SureButton>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {visibleRecords.length > 100 && (
            <p className="muted text-[13px] font-semibold">Showing first 100 of {visibleRecords.length} — search to narrow.</p>
          )}
          <div className="flex flex-wrap gap-2">
            <button className="btn-soft px-3 text-sm" onClick={() => exportFile('csv')}>
              <Table2 size={15} /> Export CSV
            </button>
            <button className="btn-soft px-3 text-sm" onClick={() => exportFile('excel')}>
              <FileSpreadsheet size={15} /> Export Excel
            </button>
            <button className="btn-soft px-3 text-sm" onClick={() => exportFile('spss')}>
              <BarChart3 size={15} /> Export for SPSS (.sps + CSV)
            </button>
          </div>
        </section>
      )}

      {tab === 'form' && (
        <section className="card space-y-3">
          <input
            className="input font-bold"
            value={dataset.name}
            onChange={(e) => persist({ ...dataset, name: e.target.value })}
            placeholder="Dataset name"
          />
          {dataset.fields.map((field, i) => (
            <div key={i} className="space-y-2 rounded-2xl bg-slate-50 p-3">
              <div className="flex gap-2">
                <input
                  className="input flex-1"
                  value={field.label}
                  placeholder="Question / variable label"
                  onChange={(e) => persist({
                    ...dataset,
                    fields: dataset.fields.map((f, j) => (j === i ? { ...f, label: e.target.value, name: slugify(e.target.value) } : f)),
                  })}
                />
                <select
                  className="input w-36 shrink-0"
                  value={field.type}
                  onChange={(e) => persist({
                    ...dataset,
                    fields: dataset.fields.map((f, j) => (j === i ? { ...f, type: e.target.value } : f)),
                  })}
                >
                  {FIELD_TYPES.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
                </select>
                <SureButton
                  className="btn-ghost px-2 text-red-500"
                  question={`Remove ${field.label || field.name || 'this question'} from the form?`}
                  yes="Remove"
                  onYes={() => persist({ ...dataset, fields: dataset.fields.filter((_, j) => j !== i) })}
                  label="Remove field"
                >
                  <Trash2 size={17} />
                </SureButton>
              </div>
              {(field.type === 'choice' || field.type === 'multi') && (
                <input
                  className="input"
                  value={(field.options || []).join(', ')}
                  placeholder="Options, comma separated"
                  onChange={(e) => persist({
                    ...dataset,
                    fields: dataset.fields.map((f, j) => (j === i
                      ? { ...f, options: e.target.value.split(',').map((o) => o.trim()).filter(Boolean) }
                      : f)),
                  })}
                />
              )}
              <div className="flex flex-wrap items-center gap-3 text-sm font-semibold">
                <label className="flex items-center gap-1.5">
                  <input
                    type="checkbox"
                    className="h-5 w-5 accent-brand-700"
                    checked={Boolean(field.required)}
                    onChange={(e) => persist({
                      ...dataset,
                      fields: dataset.fields.map((f, j) => (j === i ? { ...f, required: e.target.checked } : f)),
                    })}
                  />
                  Required
                </label>
                {field.type === 'number' && (
                  <>
                    <label className="flex items-center gap-1">Min
                      <input type="number" className="input w-20 px-2 py-1.5" value={field.min ?? ''}
                        onChange={(e) => persist({ ...dataset, fields: dataset.fields.map((f, j) => (j === i ? { ...f, min: e.target.value } : f)) })} />
                    </label>
                    <label className="flex items-center gap-1">Max
                      <input type="number" className="input w-20 px-2 py-1.5" value={field.max ?? ''}
                        onChange={(e) => persist({ ...dataset, fields: dataset.fields.map((f, j) => (j === i ? { ...f, max: e.target.value } : f)) })} />
                    </label>
                  </>
                )}
                <span className="muted font-mono text-[12px]">{field.name}</span>
              </div>
            </div>
          ))}
          <button
            className="btn-soft w-full"
            onClick={() => persist({
              ...dataset,
              fields: [...dataset.fields, { name: `field_${dataset.fields.length + 1}`, label: '', type: 'text', required: false, options: [], min: '', max: '' }],
            })}
          >
            <Plus size={17} /> Add field
          </button>
        </section>
      )}

      {tab === 'summary' && (
        <section className="space-y-3">
          {summary.map((s) => (
            <div key={s.field.name} className="card">
              <p className="font-extrabold">{s.field.label}</p>
              <p className="muted text-[13px] font-semibold">n = {s.n}{s.missing ? ` · missing ${s.missing}` : ''}</p>
              {s.kind === 'number' && s.n > 0 && (
                <p className="mt-1.5 text-[15px] leading-relaxed">
                  Mean <b>{s.mean.toFixed(2)}</b> ± SD {s.sd.toFixed(2)} · Median {s.median} · Range {s.min}–{s.max}
                </p>
              )}
              {s.kind === 'categorical' && (
                <div className="mt-2 space-y-1.5">
                  {s.frequencies.slice(0, 10).map((f) => (
                    <div key={f.value} className="flex items-center gap-2 text-sm">
                      <span className="w-32 shrink-0 truncate font-semibold">{f.value}</span>
                      <div className="h-2.5 flex-1 overflow-hidden rounded-full bg-slate-100">
                        <div className="h-full rounded-full bg-brand-600" style={{ width: `${f.pct}%` }} />
                      </div>
                      <span className="w-20 shrink-0 text-right font-bold">{f.count} ({f.pct.toFixed(1)}%)</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          ))}
          {!dataset.records.length && <p className="card text-sm font-semibold">No records yet — enter data or import a file.</p>}
        </section>
      )}
          <KoboDeidSection dataset={dataset} onNewDataset={newDataset} />
    </Page>
  );
}
