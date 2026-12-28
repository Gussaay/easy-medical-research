import { useRef, useState } from 'react';
import { Info } from './ui.jsx';
import { Download, Loader2, ShieldCheck, Upload } from 'lucide-react';
import {
  deidentify, findIdentifiers, kAnonymity, xlsformToFields, koboSubmissions,
} from '../lib/round2.js';
import { rowValues } from '../lib/datacollection.js';
import { toXlsform } from '../lib/questionnaire.js';
import {
  cohenKappa, coxRegression, friedmanTest, icc, poissonRates, repeatedMeasuresAnova,
} from '../lib/stats2.js';
import { saveToDevice } from '../lib/saveFile.js';

/** KoBoToolbox/ODK XLSForm import-export + submission pull, and
 *  de-identification with k-anonymity check. */
export function KoboDeidSection({ dataset, onNewDataset }) {
  const [token, setToken] = useState('');
  const [assetUid, setAssetUid] = useState('');
  const [busy, setBusy] = useState('');
  const [note, setNote] = useState('');
  const [drop, setDrop] = useState([]);
  const [dobField, setDobField] = useState('');
  const [quasi, setQuasi] = useState([]);
  const fileRef = useRef(null);

  const importXlsform = async (file) => {
    if (!file) return;
    setBusy('xlsform'); setNote('');
    try {
      const XLSX = await import('xlsx');
      const workbook = XLSX.read(await file.arrayBuffer());
      const sheet = workbook.Sheets.survey || workbook.Sheets[workbook.SheetNames[0]];
      const rows = XLSX.utils.sheet_to_json(sheet);
      const choices = workbook.Sheets.choices ? XLSX.utils.sheet_to_json(workbook.Sheets.choices) : [];
      const fields = xlsformToFields(rows, choices);
      if (!fields.length) throw new Error('No survey questions found — is this an XLSForm with a "survey" sheet?');
      onNewDataset(file.name.replace(/\.[^.]+$/, ''), fields);
      setNote(`Imported ${fields.length} questions from XLSForm.`);
    } catch (e) {
      setNote(e.message);
    }
    setBusy('');
  };

  const exportXlsform = async () => {
    if (!dataset) return;
    const XLSX = await import('xlsx');
    const workbook = XLSX.utils.book_new();
    // Each question with choices names its list; without that Kobo showed it as a box to type in.
    const sheets = toXlsform(dataset.name, dataset.fields);
    for (const id of ['survey', 'choices', 'settings']) XLSX.utils.book_append_sheet(workbook, XLSX.utils.json_to_sheet(sheets[id]), id);
    const buffer = XLSX.write(workbook, { type: 'array', bookType: 'xlsx' });
    await saveToDevice(new Blob([buffer]), `${dataset.name}-xlsform.xlsx`);
  };

  const pullSubmissions = async () => {
    if (!token.trim() || !assetUid.trim()) return;
    setBusy('kobo'); setNote('');
    try {
      const response = await fetch(
        `https://kf.kobotoolbox.org/api/v2/assets/${encodeURIComponent(assetUid.trim())}/data.json?limit=10000`,
        { headers: { Authorization: `Token ${token.trim()}` } },
      );
      if (!response.ok) throw new Error(`KoBo returned ${response.status} — check token and project UID.`);
      const data = await response.json();
      const rows = data.results || [];
      if (!rows.length) throw new Error('No submissions in that project yet.');
      // Never silently import a partial server page as the complete dataset.
      if (data.next || (Number.isFinite(data.count) && data.count > rows.length)) throw new Error('The server returned only part of this dataset. Export all submissions from Kobo as CSV or Excel, then import that file.');
      let content = {};
      try {
        const asset = await fetch(`https://kf.kobotoolbox.org/api/v2/assets/${encodeURIComponent(assetUid.trim())}/`, {headers:{Authorization:`Token ${token.trim()}`}});
        if (asset.ok) content = (await asset.json()).content || {};
      } catch { /* Keep the import possible with conservative inference and explicit notice. */ }
      const {fields,records,inferred} = koboSubmissions(rows,content.survey,content.choices);
      onNewDataset('KoBo submissions', fields, records);
      setNote(`Pulled ${rows.length} submissions. ${inferred ? `${inferred} field type(s) inferred; review their types before analysis. ` : 'Field types taken from the form schema. '}Your token was not stored.`);

    } catch (e) {
      setNote(e.message);
    }
    setBusy('');
  };

  const findings = dataset ? findIdentifiers(dataset) : [];
  const kCheck = dataset && quasi.length ? kAnonymity(dataset, quasi) : null;

  return (
    <>
      <section className="card space-y-3">
        <h3 className="flex items-center gap-1 font-extrabold">KoBoToolbox / ODK<Info title="KoBoToolbox / ODK">Import an XLSForm into the builder, export this form as XLSForm for
          KoBo/ODK, or pull submissions with your own KoBo API token
          (used only for import, never stored).</Info></h3>
        <input ref={fileRef} type="file" accept=".xlsx,.xls" className="hidden"
          onChange={(e) => importXlsform(e.target.files[0])} />
        <div className="grid grid-cols-2 gap-2">
          <button className="btn-soft" onClick={() => fileRef.current.click()}>
            {busy === 'xlsform' ? <Loader2 size={17} className="animate-spin" /> : <Upload size={17} />}
            Import XLSForm
          </button>
          <button className="btn-soft" disabled={!dataset} onClick={exportXlsform}>
            <Download size={17} /> Export XLSForm
          </button>
        </div>
        <input className="input" placeholder="KoBo project UID (asset uid)"
          value={assetUid} onChange={(e) => setAssetUid(e.target.value)} />
        <input className="input" type="password" placeholder="Your KoBo API token"
          value={token} onChange={(e) => setToken(e.target.value)} />
        <button className="btn-primary w-full" disabled={!token.trim() || !assetUid.trim() || busy === 'kobo'}
          onClick={pullSubmissions}>
          {busy === 'kobo' ? <Loader2 size={17} className="animate-spin" /> : null}
          Pull submissions
        </button>
        {note && <p className="text-sm font-semibold">{note}</p>}
      </section>

      {dataset && (
        <section className="card space-y-3">
          <h3 className="flex items-center gap-2 font-extrabold">
            <ShieldCheck size={18} className="text-emerald-600" /> De-identification
          </h3>
          {findings.length ? (
            <div className="space-y-1.5 text-sm font-semibold">
              <p className="text-amber-700">Possible identifiers found:</p>
              {findings.map((finding) => (
                <label key={finding.field} className="flex items-start gap-2">
                  <input type="checkbox" className="mt-1" checked={drop.includes(finding.field)}
                    onChange={(e) => setDrop(e.target.checked
                      ? [...drop, finding.field]
                      : drop.filter((f) => f !== finding.field))} />
                  <span>{finding.field} <span className="muted">({finding.reasons.join('; ')})</span></span>
                </label>
              ))}
            </div>
          ) : <p className="muted text-sm font-semibold">No obvious identifiers detected.</p>}
          <label className="block">
            <span className="muted text-[12px] font-bold">Date-of-birth field → convert to age</span>
            <select className="input mt-0.5" value={dobField} onChange={(e) => setDobField(e.target.value)}>
              <option value="">None</option>
              {dataset.fields.map((f) => <option key={f.name} value={f.name}>{f.label || f.name}</option>)}
            </select>
          </label>
          <div>
            <p className="muted text-[12px] font-bold">k-anonymity on quasi-identifiers</p>
            <div className="mt-1 flex flex-wrap gap-1.5">
              {dataset.fields.map((f) => (
                <button key={f.name}
                  className={`chip ${quasi.includes(f.name) ? 'bg-brand-700 text-white' : 'bg-slate-100 text-slate-600'}`}
                  onClick={() => setQuasi(quasi.includes(f.name)
                    ? quasi.filter((q) => q !== f.name) : [...quasi, f.name])}>
                  {f.label || f.name}
                </button>
              ))}
            </div>
            {kCheck && (
              <p className={`mt-2 text-sm font-bold ${kCheck.safe ? 'text-emerald-700' : 'text-amber-700'}`}>
                k = {kCheck.k} across {kCheck.groups} groups
                {kCheck.singletons ? `, ${kCheck.singletons} unique combinations` : ''}
                {kCheck.safe ? ' — meets k ≥ 5' : ' — below k ≥ 5, generalise or drop variables'}
              </p>
            )}
          </div>
          <button className="btn-primary w-full"
            onClick={() => onNewDataset(`${dataset.name} (de-identified)`,
              deidentify(dataset, { dropFields: drop, dobField: dobField || null }).fields,
              deidentify(dataset, { dropFields: drop, dobField: dobField || null }).records)}>
            Create de-identified copy
          </button>
        </section>
      )}
    </>
  );
}

/** Cox, Poisson, Friedman, RM-ANOVA, kappa, ICC on the active dataset. */
export function AdvancedModelsSection({ dataset }) {
  const [timeField, setTimeField] = useState('');
  const [eventField, setEventField] = useState('');
  const [predictors, setPredictors] = useState([]);
  const [result, setResult] = useState('');
  const [manual, setManual] = useState({ e1: '', t1: '', e2: '', t2: '' });
  if (!dataset) return null;
  const numeric = dataset.fields.filter((f) => f.type === 'number');
  const columns = (name) => dataset.records.map((r) => Number(rowValues(r)[name])).filter(Number.isFinite);

  const runCox = () => {
    const rows = dataset.records.filter((r) => Number.isFinite(Number(rowValues(r)[timeField]))
      && predictors.every((p) => Number.isFinite(Number(rowValues(r)[p]))));
    const fitted = coxRegression(
      rows.map((r) => Number(rowValues(r)[timeField])),
      rows.map((r) => (Number(rowValues(r)[eventField]) ? 1 : 0)),
      predictors.map((p) => rows.map((r) => Number(rowValues(r)[p]))),
    );
    setResult(fitted
      ? `Cox model (n=${fitted.n}, events=${fitted.events}):\n`
        + fitted.coefficients.map((c, i) => `${predictors[i]}: HR ${c.hazardRatio.toFixed(2)} `
          + `(95% CI ${c.lower.toFixed(2)}–${c.upper.toFixed(2)})`).join('\n')
        + '\nCheck proportional hazards before publishing.'
      : 'Cox model did not converge — check separation and event coding (1 = event).');
  };

  const runMatrix = (kind) => {
    const fields = predictors;
    if (kind === 'kappa') {
      if (fields.length !== 2) { setResult('Pick exactly two columns of nominal ratings.'); return; }
      const r = cohenKappa(
        dataset.records.map(row => rowValues(row)[fields[0]]),
        dataset.records.map(row => rowValues(row)[fields[1]]),
      );
      setResult(!r ? 'No complete paired ratings.' : `Cohen κ = ${r.kappa == null ? 'undefined (one category only)' : r.kappa.toFixed(3)}; raw agreement ${(r.observed*100).toFixed(1)}%, n=${r.n}, incomplete pairs excluded=${r.omitted}.${r.kappa == null ? '' : ` Approximate 95% CI ${r.low.toFixed(3)}–${r.high.toFixed(3)}.`}`);
      return;
    }
    const matrix = dataset.records
      .map((r) => fields.map((f) => { const v = rowValues(r)[f]; return v == null || v === '' ? NaN : Number(v); }))
      .filter((row) => row.every(Number.isFinite));
    if (matrix.length < 3 || fields.length < 2) {
      setResult('Pick at least two numeric columns with complete rows.');
      return;
    }
    if (kind === 'friedman') {
      const r = friedmanTest(matrix);
      setResult(`Friedman χ² = ${r.statistic.toFixed(2)}, df ${r.df}, p = ${r.p.toFixed(4)} (n=${matrix.length})`);
    } else if (kind === 'rmanova') {
      const r = repeatedMeasuresAnova(matrix);
      setResult(`Repeated-measures ANOVA F(${r.dfCondition}, ${r.dfError}) = ${r.f.toFixed(2)}, p = ${r.p.toFixed(4)}`);
    } else if (kind === 'icc') {
      const r = icc(matrix);
      setResult(`ICC(2,1) = ${r.icc.toFixed(3)} (${r.n} subjects, ${r.raters} raters)`);

    }
  };

  return (
    <section className="card space-y-3">
      <h3 className="font-extrabold">Advanced models</h3>
      <div className="grid grid-cols-2 gap-2">
        <label><span className="muted text-[12px] font-bold">Time field</span>
          <select className="input mt-0.5" value={timeField} onChange={(e) => setTimeField(e.target.value)}>
            <option value="">Choose</option>
            {numeric.map((f) => <option key={f.name} value={f.name}>{f.label || f.name}</option>)}
          </select></label>
        <label><span className="muted text-[12px] font-bold">Event field (1 = event)</span>
          <select className="input mt-0.5" value={eventField} onChange={(e) => setEventField(e.target.value)}>
            <option value="">Choose</option>
            {dataset.fields.map((f) => <option key={f.name} value={f.name}>{f.label || f.name}</option>)}
          </select></label>
      </div>
      <div>
        <p className="muted text-[12px] font-bold">Predictors / repeated columns / raters</p>
        <div className="mt-1 flex flex-wrap gap-1.5">
          {dataset.fields.map((f) => (
            <button key={f.name}
              className={`chip ${predictors.includes(f.name) ? 'bg-brand-700 text-white' : 'bg-slate-100 text-slate-600'}`}
              onClick={() => setPredictors(predictors.includes(f.name)
                ? predictors.filter((p) => p !== f.name) : [...predictors, f.name])}>
              {f.label || f.name}
            </button>
          ))}
        </div>
      </div>
      <div className="flex flex-wrap gap-2">
        <button className="btn-soft" disabled={!timeField || !eventField || !predictors.length} onClick={runCox}>Cox regression</button>
        <button className="btn-soft" onClick={() => runMatrix('friedman')}>Friedman</button>
        <button className="btn-soft" onClick={() => runMatrix('rmanova')}>RM-ANOVA</button>
        <button className="btn-soft" onClick={() => runMatrix('kappa')}>Kappa</button>
        <button className="btn-soft" onClick={() => runMatrix('icc')}>ICC</button>
      </div>
      <div className="rounded-2xl bg-slate-50 p-3">
        <p className="text-sm font-extrabold">Poisson rate comparison</p>
        <div className="mt-2 grid grid-cols-4 gap-2">
          {[['e1', 'Events 1'], ['t1', 'Person-time 1'], ['e2', 'Events 2'], ['t2', 'Person-time 2']].map(([key, label]) => (
            <label key={key}><span className="muted text-[11px] font-bold">{label}</span>
              <input type="number" className="input mt-0.5" value={manual[key]}
                onChange={(e) => setManual({ ...manual, [key]: e.target.value })} /></label>
          ))}
        </div>
        <button className="btn-soft mt-2" onClick={() => {
          const r = poissonRates(+manual.e1, +manual.t1, +manual.e2, +manual.t2);
          setResult(`Rate 1 ${(r.rate1 * 1000).toFixed(1)}/1000, rate 2 ${(r.rate2 * 1000).toFixed(1)}/1000, `
            + `IRR ${r.irr.toFixed(2)} (95% CI ${r.lower.toFixed(2)}–${r.upper.toFixed(2)})`);
        }}>Compare rates</button>
      </div>
      {result && <p className="whitespace-pre-line text-sm font-semibold">{result}</p>}
      <p className="muted text-[13px]">{columns.length ? '' : ''}Models run on-device; verify against R/SPSS for publication.</p>
    </section>
  );
}
