import { useMemo, useRef, useState } from 'react';
import {
  BarChart3, Database, FileSpreadsheet, FileUp, Loader2, Pencil, Plus,
  Save, Table2, Trash2, X,
} from 'lucide-react';
import { Page, ErrorNote } from '../components/ui.jsx';
import {
  FIELD_TYPES, inferField, normalizeDataset, normalizeRecords, rowValues, slugify, summarize, toCsv,
  toSpssSyntax, validateRecord,
} from '../lib/datacollection.js';
import { parseSav } from '../lib/spss.js';
import { saveToDevice } from '../lib/saveFile.js';
import { getStore, useStore, uid } from '../lib/store.js';
import { KoboDeidSection } from '../components/round2.jsx';

// Data collection: build a survey form, enter records on the phone,
// migrate existing data in from Excel / CSV / SPSS .sav, summarise,
// and export back out (CSV, Excel, SPSS syntax + CSV).
export default function Data() {
  const [datasets, setDatasets] = useStore('datasets', []);
  const [activeId, setActiveId] = useState(null);
  const [tab, setTab] = useState('entry'); // entry | records | form | summary
  const [values, setValues] = useState({});
  const [editingId, setEditingId] = useState(null);
  const [errors, setErrors] = useState([]);
  const [error, setError] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState('');
  const [search, setSearch] = useState('');
  const fileRef = useRef(null);

  const stored = (Array.isArray(datasets) ? datasets : []).find((d) => d && d.id === activeId) || null;
  const dataset = useMemo(() => normalizeDataset(stored), [stored]);
  const proposals = getStore('proposals', []);

  const persist = (updated) => {
    setDatasets(datasets.some((d) => d.id === updated.id)
      ? datasets.map((d) => (d.id === updated.id ? updated : d))
      : [updated, ...datasets]);
  };

  const newDataset = (name, fields, records = []) => {
    const created = normalizeDataset({ id: uid(), name, fields, records, createdAt: Date.now() });
    persist(created);
    setActiveId(created.id);
    setTab(created.records.length ? 'records' : 'form');
    return created;
  };

  const fromProposal = (proposal) => {
    const variables = (proposal.variables || '').split('\n').map((v) => v.trim()).filter(Boolean);
    if (!variables.length) { setError('That proposal has no variables listed yet — add them in the Proposal builder.'); return; }
    newDataset(proposal.title || 'Study data', variables.map((v) => ({
      name: slugify(v), label: v, type: 'number', required: false, options: [], min: '', max: '',
    })));
  };

  const importFile = async (file) => {
    if (!file) return;
    setBusy('import'); setError(''); setNote('');
    try {
      const name = file.name.replace(/\.[^.]+$/, '');
      if (/\.sav$/i.test(file.name)) {
        const { variables, rows } = parseSav(await file.arrayBuffer());
        const fields = variables.map((v) => {
          const field = inferField(v.name, rows.map((r) => r[v.name]), v.valueLabels);
          return { ...field, name: slugify(v.name), label: v.label || v.name, type: v.isDate ? 'date' : field.type };
        });
        const records = rows.map((row) => ({
          id: uid(),
          createdAt: Date.now(),
          values: Object.fromEntries(variables.map((v, i) => {
            const raw = row[v.name];
            const labelled = v.valueLabels.find((l) => l.value === raw);
            return [fields[i].name, labelled ? labelled.label : raw];
          })),
        }));
        newDataset(name, fields, records);
        setNote(`Imported ${records.length} records and ${fields.length} variables from SPSS, value labels kept as choices.`);
      } else {
        const XLSX = await import('xlsx');
        const workbook = XLSX.read(await file.arrayBuffer(), { type: 'array', cellDates: true });
        const sheet = workbook.Sheets[workbook.SheetNames[0]];
        const rows = XLSX.utils.sheet_to_json(sheet, { defval: null });
        if (!rows.length) throw new Error('No rows found in the first sheet.');
        const headers = Object.keys(rows[0]);
        const fields = headers.map((h) => inferField(h, rows.map((r) => r[h])));
        const records = rows.map((row) => ({
          id: uid(),
          createdAt: Date.now(),
          values: Object.fromEntries(headers.map((h, i) => {
            let value = row[h];
            if (value instanceof Date) value = value.toISOString().slice(0, 10);
            return [fields[i].name, value];
          })),
        }));
        newDataset(name, fields, records);
        setNote(`Imported ${records.length} records and ${fields.length} columns from ${file.name}.`);
      }
    } catch (e) {
      setError(e.message || 'Import failed — check the file and try again.');
    }
    setBusy('');
  };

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
      <Page title="Data collection" subtitle="Survey forms, data entry, Excel & SPSS migration">
        <p className="card bg-amber-50 text-sm font-semibold leading-relaxed text-amber-900">
          Privacy: remove patient identifiers (names, phone numbers, hospital numbers)
          before importing or entering data. Use study IDs instead. Data stays on this
          device in this version.
        </p>
        <ErrorNote error={error} />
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
            accept=".xlsx,.xls,.csv,.sav"
            className="hidden"
            onChange={(e) => { importFile(e.target.files[0]); e.target.value = ''; }}
          />
          <p className="muted text-[13px] font-semibold leading-relaxed">
            SPSS value labels become choice options; Excel columns get their types inferred.
            Everything stays on this device.
          </p>
          {proposals.filter((p) => p.variables?.trim()).map((p) => (
            <button key={p.id} className="btn-soft w-full justify-between px-4" onClick={() => fromProposal(p)}>
              <span className="truncate">From proposal: {p.title || 'Untitled'}</span>
              <Database size={17} className="shrink-0" />
            </button>
          ))}
        </section>

        {(Array.isArray(datasets) ? datasets : []).filter(Boolean).map((d) => (
          <section key={d.id} className="card flex items-center gap-2">
            <div className="min-w-0 flex-1">
              <p className="truncate font-extrabold">{d.name}</p>
              <p className="muted text-[13px] font-semibold">
                {d.records?.length || 0} records · {d.fields?.length || 0} fields
              </p>
            </div>
            <button className="btn-primary min-h-[42px] px-4" onClick={() => { setActiveId(d.id); setTab('entry'); }}>
              Open
            </button>
            <button
              className="btn-ghost min-h-[42px] px-2 text-red-500"
              onClick={() => setDatasets(datasets.filter((x) => x.id !== d.id))}
              aria-label="Delete dataset"
            >
              <Trash2 size={18} />
            </button>
          </section>
        ))}
      </Page>
    );
  }

  return (
    <Page title={dataset.name} subtitle={`${dataset.records.length} records · ${dataset.fields.length} fields`}>
      <ErrorNote error={error} />
      {note && <p className="text-sm font-semibold text-green-700">{note}</p>}

      <div className="flex flex-wrap gap-2">
        <button className="chip bg-slate-100 text-slate-600" onClick={() => setActiveId(null)}>← Datasets</button>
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

      {tab === 'entry' && (
        <section className="card space-y-4">
          <h2 className="text-lg font-extrabold">{editingId ? 'Edit record' : `New record #${dataset.records.length + 1}`}</h2>
          {dataset.fields.map((field) => (
            <div key={field.name} className="space-y-1.5">
              <p className="text-sm font-extrabold">
                {field.label}{field.required && <span className="text-red-500"> *</span>}
              </p>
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
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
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
                      <button
                        className="btn-ghost min-h-[36px] px-2 text-red-500"
                        onClick={() => persist({ ...dataset, records: dataset.records.filter((r) => r.id !== record.id) })}
                        aria-label="Delete record"
                      >
                        <Trash2 size={16} />
                      </button>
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
                <button
                  className="btn-ghost px-2 text-red-500"
                  onClick={() => persist({ ...dataset, fields: dataset.fields.filter((_, j) => j !== i) })}
                  aria-label="Remove field"
                >
                  <Trash2 size={17} />
                </button>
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
