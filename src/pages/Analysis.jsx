import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ClipboardList, FlaskConical, Loader2, ShieldCheck, Sparkles, Undo2, Wand2,
} from 'lucide-react';
import { Page, AiText, CopyButton, ErrorNote, NeedKeyNote } from '../components/ui.jsx';
import {
  anova, chiSquare, correlation, cronbachAlpha, describe, diagnosticAccuracy,
  fisherExact, kaplanMeier, kruskalWallis, linearRegression, logRank,
  logisticRegression, mannWhitney, oddsRiskRatios, rocAuc, tTestIndependent,
  tTestPaired, wilcoxon,
} from '../lib/stats.js';
import { CLEAN_OPS, auditData, cleanData, suggestPlan } from '../lib/quality.js';
import { analysisPlan, hasKey, interpretResult } from '../lib/ai.js';
import { summarize } from '../lib/datacollection.js';
import { useStore } from '../lib/store.js';
import { AdvancedModelsSection } from '../components/round2.jsx';

const fmt = (v, digits = 3) => (typeof v === 'number'
  ? (Math.abs(v) < 0.001 && v !== 0 ? v.toExponential(2) : Number(v.toFixed(digits)).toString())
  : String(v));
const fmtP = (p) => (p < 0.001 ? 'p < 0.001' : `p = ${p.toFixed(3)}`);

function resultLines(result) {
  const lines = [];
  if (result.test) lines.push(`**${result.test}**`);
  if (result.statistic !== undefined) lines.push(`Statistic = ${fmt(result.statistic)}${result.df !== undefined ? `, df = ${Array.isArray(result.df) ? result.df.join(', ') : fmt(result.df, 1)}` : ''}${result.z !== undefined ? `, z = ${fmt(result.z)}` : ''}`);
  if (result.p !== undefined) lines.push(fmtP(result.p));
  if (result.meanDifference !== undefined) lines.push(`Mean difference = ${fmt(result.meanDifference)} (95% CI ${fmt(result.ci95[0])} to ${fmt(result.ci95[1])})`);
  if (result.cohensD !== undefined) lines.push(`Cohen's d = ${fmt(result.cohensD)}`);
  if (result.rankBiserial !== undefined) lines.push(`Rank-biserial r = ${fmt(result.rankBiserial)}; medians ${result.medians.join(' vs ')}`);
  if (result.etaSquared !== undefined) lines.push(`η² = ${fmt(result.etaSquared)}`);
  if (result.cramersV !== undefined) lines.push(`Cramér's V = ${fmt(result.cramersV)}`);
  if (result.warning) lines.push(`⚠ ${result.warning}`);
  if (result.oddsRatio !== undefined && result.ci95) lines.push(`Odds ratio = ${fmt(result.oddsRatio)} (95% CI ${fmt(result.ci95[0])} to ${fmt(result.ci95[1])})`);
  if (result.r !== undefined) lines.push(`r = ${fmt(result.r)} (95% CI ${fmt(result.ci95[0])} to ${fmt(result.ci95[1])}), n = ${result.n}`);
  if (result.terms) {
    for (const term of result.terms) {
      lines.push(term.oddsRatio !== undefined
        ? `${term.name}: OR = ${fmt(term.oddsRatio)} (95% CI ${fmt(term.ci95[0])} to ${fmt(term.ci95[1])}), ${fmtP(term.p)}`
        : `${term.name}: β = ${fmt(term.coef)} (95% CI ${fmt(term.ci95[0])} to ${fmt(term.ci95[1])}), ${fmtP(term.p)}`);
    }
  }
  if (result.r2 !== undefined) lines.push(`R² = ${fmt(result.r2)}, adjusted R² = ${fmt(result.adjR2)}, model F ${fmtP(result.fP)}, n = ${result.n}`);
  if (result.pseudoR2 !== undefined) lines.push(`Pseudo-R² = ${fmt(result.pseudoR2)}, AUC = ${fmt(result.auc)}, n = ${result.n}`);
  if (result.alpha !== undefined) lines.push(`α = ${fmt(result.alpha)} (${result.items} items, n = ${result.n})`);
  if (result.auc !== undefined && result.nPos !== undefined) lines.push(`AUC = ${fmt(result.auc)} (${result.nPos} positive, ${result.nNeg} negative)`);
  if (result.sensitivity !== undefined) {
    lines.push(`Sensitivity ${fmt(result.sensitivity * 100, 1)}% · Specificity ${fmt(result.specificity * 100, 1)}% · PPV ${fmt(result.ppv * 100, 1)}% · NPV ${fmt(result.npv * 100, 1)}%`);
    lines.push(`LR+ = ${fmt(result.lrPlus)}, LR− = ${fmt(result.lrMinus)}, accuracy ${fmt(result.accuracy * 100, 1)}%`);
  }
  if (result.medianSurvival !== undefined) {
    lines.push(`Median survival: ${result.medianSurvival ?? 'not reached'} (n = ${result.n})`);
    for (const step of result.steps.slice(0, 12)) {
      lines.push(`t=${step.time}: at risk ${step.atRisk}, events ${step.deaths}, survival ${fmt(step.survival)}`);
    }
  }
  if (result.groupSummaries) {
    result.groupSummaries.forEach((g, i) => {
      lines.push(`Group ${i + 1}: n=${g.n}, mean ${fmt(g.mean)} ± ${fmt(g.sd)}, median ${fmt(g.median)} (IQR ${fmt(g.q1)}–${fmt(g.q3)})`);
    });
  }
  return lines.join('\n');
}

export default function Analysis() {
  const [datasets, setDatasets] = useStore('datasets', []);
  const [activeId, setActiveId] = useState(null);
  const [tab, setTab] = useState('plan');
  const [error, setError] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState('');
  const [aiOut, setAiOut] = useState('');
  const [undo, setUndo] = useState(null);
  const [cleanLog, setCleanLog] = useState([]);
  const [test, setTest] = useState('compare');
  const [varA, setVarA] = useState('');
  const [varB, setVarB] = useState('');
  const [predictors, setPredictors] = useState(() => new Set());
  const [result, setResult] = useState(null);
  const [diag, setDiag] = useState({ tp: '', fp: '', fn: '', tn: '' });

  const dataset = datasets.find((d) => d.id === activeId) || datasets[0] || null;
  const numericFields = dataset?.fields.filter((f) => f.type === 'number' || f.type === 'scale') || [];
  const catFields = dataset?.fields.filter((f) => ['choice', 'yesno', 'multi'].includes(f.type)) || [];

  const audit = useMemo(
    () => (dataset ? auditData(dataset.fields, dataset.records) : null),
    [dataset],
  );
  const plan = useMemo(
    () => (dataset ? suggestPlan(dataset.fields, dataset.records) : []),
    [dataset],
  );

  const column = (name) => dataset.records.map((r) => r.values[name]);
  const groupsOf = (numericName, groupName) => {
    const groups = new Map();
    for (const record of dataset.records) {
      const key = String(record.values[groupName] ?? '');
      if (!key) continue;
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(record.values[numericName]);
    }
    return [...groups.entries()];
  };

  const run = () => {
    setError(''); setResult(null);
    try {
      let out = null;
      if (test === 'compare') {
        const groups = groupsOf(varA, varB);
        if (groups.length < 2) throw new Error('Pick a numeric outcome and a grouping variable with at least two groups.');
        const values = groups.map(([, v]) => v);
        const normal = describe(values.flat()).normality.normal;
        out = groups.length === 2
          ? (normal ? tTestIndependent(values[0], values[1]) : mannWhitney(values[0], values[1]))
          : (normal ? anova(values) : kruskalWallis(values));
        out = { ...out, _note: `Groups: ${groups.map(([k, v]) => `${k} (n=${v.length})`).join(', ')}. ${normal ? 'Approximately normal → parametric test.' : 'Non-normal → rank-based test.'}` };
      } else if (test === 'paired') {
        const diffs = column(varA).map((v, i) => Number(v) - Number(column(varB)[i])).filter((v) => !Number.isNaN(v));
        out = describe(diffs).normality.normal
          ? tTestPaired(column(varA), column(varB))
          : wilcoxon(column(varA), column(varB));
      } else if (test === 'categorical') {
        const rowLevels = [...new Set(column(varA).map(String).filter((v) => v && v !== 'null'))];
        const colLevels = [...new Set(column(varB).map(String).filter((v) => v && v !== 'null'))];
        const table = rowLevels.map((r) => colLevels.map((c) =>
          dataset.records.filter((rec) => String(rec.values[varA]) === r && String(rec.values[varB]) === c).length));
        out = chiSquare(table);
        if (rowLevels.length === 2 && colLevels.length === 2) {
          const fisher = fisherExact(table);
          const ratios = oddsRiskRatios(table);
          out = {
            ...out,
            _note: `Table ${JSON.stringify(table)} (${rowLevels.join('/')} × ${colLevels.join('/')}). Fisher exact ${fmtP(fisher.p)}. OR = ${fmt(ratios.oddsRatio)} (95% CI ${fmt(ratios.orCi95[0])}–${fmt(ratios.orCi95[1])}), RR = ${fmt(ratios.riskRatio)} (95% CI ${fmt(ratios.rrCi95[0])}–${fmt(ratios.rrCi95[1])}), NNT ≈ ${fmt(ratios.nnt, 1)}.`,
          };
        }
      } else if (test === 'correlation') {
        const normal = describe(column(varA)).normality.normal && describe(column(varB)).normality.normal;
        out = correlation(column(varA), column(varB), normal ? 'pearson' : 'spearman');
      } else if (test === 'linear' || test === 'logistic') {
        const chosen = [...predictors];
        if (!chosen.length) throw new Error('Tick at least one predictor.');
        const X = chosen.map((name) => column(name).map(Number));
        if (test === 'linear') {
          out = linearRegression(column(varA), X, chosen);
        } else {
          const levels = [...new Set(column(varA).map(String).filter((v) => v && v !== 'null'))];
          if (levels.length !== 2) throw new Error('Logistic outcome must have exactly two levels.');
          const y = column(varA).map((v) => (String(v) === levels[1] ? 1 : String(v) === levels[0] ? 0 : NaN));
          out = { ...logisticRegression(y, X, chosen), _note: `Outcome modelled: ${varA} = ${levels[1]} (vs ${levels[0]}).` };
        }
      } else if (test === 'alpha') {
        const chosen = [...predictors];
        if (chosen.length < 2) throw new Error('Tick at least two scale items.');
        out = cronbachAlpha(chosen.map((name) => column(name)));
      } else if (test === 'roc') {
        const levels = [...new Set(column(varA).map(String).filter((v) => v && v !== 'null'))];
        if (levels.length !== 2) throw new Error('Outcome must have exactly two levels.');
        const y = column(varA).map((v) => (String(v) === levels[1] ? 1 : 0));
        out = { test: 'ROC analysis', ...rocAuc(y, column(varB)), _note: `Positive class: ${levels[1]}; score: ${varB}.` };
      } else if (test === 'diagnostic') {
        out = {
          test: 'Diagnostic accuracy',
          ...diagnosticAccuracy(Number(diag.tp), Number(diag.fp), Number(diag.fn), Number(diag.tn)),
        };
      } else if (test === 'survival') {
        const chosen = [...predictors];
        if (chosen.length) {
          const groups = new Map();
          for (const record of dataset.records) {
            const key = String(record.values[chosen[0]] ?? '');
            if (!key) continue;
            if (!groups.has(key)) groups.set(key, { times: [], events: [] });
            groups.get(key).times.push(record.values[varA]);
            groups.get(key).events.push(record.values[varB]);
          }
          const [g1, g2] = [...groups.values()];
          if (!g2) throw new Error('Grouping variable needs two groups for log-rank.');
          out = {
            ...logRank(g1.times, g1.events, g2.times, g2.events),
            _note: `Groups: ${[...groups.keys()].join(' vs ')}. Time = ${varA}, event (1=yes) = ${varB}.`,
          };
        } else {
          out = { test: 'Kaplan–Meier', ...kaplanMeier(column(varA), column(varB)) };
        }
      }
      setResult(out);
    } catch (e) {
      setError(e.message);
    }
  };

  const applyClean = (opId) => {
    const { records, log } = cleanData(dataset.fields, dataset.records, opId);
    setUndo(dataset.records);
    setDatasets(datasets.map((d) => (d.id === dataset.id ? { ...d, records } : d)));
    setCleanLog([...log, ...cleanLog]);
    setNote(`${log.join('; ')}. Undo is available.`);
  };

  const fieldSelect = (value, setValue, fields, placeholder) => (
    <select className="input flex-1" value={value} onChange={(e) => setValue(e.target.value)}>
      <option value="">{placeholder}</option>
      {fields.map((f) => <option key={f.name} value={f.name}>{f.label}</option>)}
    </select>
  );

  if (!dataset) {
    return (
      <Page title="Analysis" subtitle="Plan, quality, cleaning, advanced statistics">
        <section className="card space-y-3">
          <p className="text-[15px] leading-relaxed">
            No dataset yet. Build a form or import Excel/SPSS data in{' '}
            <Link className="font-bold text-brand-800 underline" to="/data">Data collection</Link>{' '}
            first — then analysis happens here.
          </p>
        </section>
      </Page>
    );
  }

  const TESTS = [
    ['compare', 'Compare groups'],
    ['paired', 'Paired / before–after'],
    ['categorical', 'Categorical × categorical'],
    ['correlation', 'Correlation'],
    ['linear', 'Linear regression'],
    ['logistic', 'Logistic regression'],
    ['alpha', "Cronbach's alpha"],
    ['roc', 'ROC / AUC'],
    ['diagnostic', 'Diagnostic accuracy'],
    ['survival', 'Survival (Kaplan–Meier)'],
  ];

  return (
    <Page title="Analysis" subtitle={`${dataset.name} · ${dataset.records.length} records`}>
      {!hasKey() && <NeedKeyNote />}
      <ErrorNote error={error} />
      {note && <p className="text-sm font-semibold text-green-700">{note}</p>}

      {datasets.length > 1 && (
        <select className="input" value={dataset.id} onChange={(e) => setActiveId(e.target.value)}>
          {datasets.map((d) => <option key={d.id} value={d.id}>{d.name} ({d.records.length})</option>)}
        </select>
      )}

      <div className="flex flex-wrap gap-2">
        {[['plan', 'Analysis plan'], ['quality', 'Data quality'], ['clean', 'Clean data'], ['analyse', 'Analyse'], ['tables', 'Tables & figures']].map(([id, label]) => (
          <button
            key={id}
            className={`chip ${tab === id ? 'bg-brand-700 text-white' : 'bg-slate-100 text-slate-600'}`}
            onClick={() => setTab(id)}
          >
            {label}
          </button>
        ))}
      </div>

      {tab === 'plan' && (
        <section className="card space-y-3">
          <h2 className="flex items-center gap-2 text-lg font-extrabold">
            <ClipboardList size={20} className="text-brand-700" /> Suggested analysis plan
          </h2>
          {plan.map((step, i) => (
            <div key={step.step} className="rounded-2xl bg-slate-50 p-3.5">
              <p className="font-extrabold">{i + 1}. {step.step}</p>
              <p className="muted mt-0.5 text-sm leading-relaxed">{step.detail}</p>
            </div>
          ))}
          <button
            className="btn-primary w-full"
            disabled={Boolean(busy)}
            onClick={async () => {
              setBusy('plan'); setError(''); setAiOut('');
              try {
                const fieldsSummary = summarize(dataset.fields, dataset.records)
                  .map((s) => `${s.field.label} (${s.field.type}, n=${s.n}, missing=${s.missing})`)
                  .join('\n');
                setAiOut(await analysisPlan({
                  datasetName: dataset.name, fieldsSummary, planSteps: plan,
                }));
              } catch (e) { setError(e.message); }
              setBusy('');
            }}
          >
            {busy === 'plan' ? <Loader2 size={18} className="animate-spin" /> : <Sparkles size={18} />}
            Write it as a methods-ready plan (AI)
          </button>
        </section>
      )}

      {tab === 'quality' && audit && (
        <section className="card space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="flex items-center gap-2 text-lg font-extrabold">
              <ShieldCheck size={20} className="text-brand-700" /> Data quality
            </h2>
            <span className={`chip ${audit.score >= 85 ? 'bg-green-100 text-green-800' : audit.score >= 60 ? 'bg-amber-100 text-amber-800' : 'bg-red-50 text-red-600'}`}>
              Score {audit.score}/100
            </span>
          </div>
          {!audit.issues.length && <p className="text-sm font-semibold text-green-700">No issues found — clean dataset. 🎉</p>}
          {audit.issues.map((issue, i) => (
            <p
              key={i}
              className={`rounded-2xl p-3.5 text-sm font-semibold leading-relaxed ${
                issue.severity === 'high' ? 'bg-red-50 text-red-700' : 'bg-amber-50 text-amber-800'}`}
            >
              {issue.severity === 'high' ? '🔴' : '🟠'} {issue.message}
            </p>
          ))}
          <button className="btn-soft w-full" onClick={() => setTab('clean')}>
            <Wand2 size={17} /> Clean it
          </button>
        </section>
      )}

      {tab === 'clean' && (
        <section className="card space-y-3">
          <h2 className="flex items-center gap-2 text-lg font-extrabold">
            <Wand2 size={20} className="text-brand-700" /> Clean data
          </h2>
          <p className="muted text-sm font-semibold leading-relaxed">
            Each operation applies immediately and can be undone. Report what you did in your
            methods — the log below is your audit trail.
          </p>
          {CLEAN_OPS.map((op) => (
            <button key={op.id} className="btn-soft w-full justify-between px-4" onClick={() => applyClean(op.id)}>
              <span>{op.name}</span>
            </button>
          ))}
          {undo && (
            <button
              className="btn-ghost w-full"
              onClick={() => {
                setDatasets(datasets.map((d) => (d.id === dataset.id ? { ...d, records: undo } : d)));
                setUndo(null);
                setNote('Cleaning undone.');
              }}
            >
              <Undo2 size={17} /> Undo last cleaning
            </button>
          )}
          {cleanLog.length > 0 && (
            <div className="rounded-2xl bg-slate-50 p-3.5">
              <p className="eyebrow">Cleaning log</p>
              {cleanLog.map((line, i) => <p key={i} className="mt-1 text-sm font-semibold">• {line}</p>)}
              <div className="mt-2"><CopyButton text={cleanLog.join('\n')} label="Copy log" /></div>
            </div>
          )}
        </section>
      )}

      {tab === 'analyse' && (
        <section className="card space-y-3">
          <h2 className="flex items-center gap-2 text-lg font-extrabold">
            <FlaskConical size={20} className="text-brand-700" /> Advanced statistics
          </h2>
          <div className="flex flex-wrap gap-1.5">
            {TESTS.map(([id, label]) => (
              <button
                key={id}
                className={`chip ${test === id ? 'bg-brand-700 text-white' : 'bg-slate-100 text-slate-600'}`}
                onClick={() => { setTest(id); setResult(null); }}
              >
                {label}
              </button>
            ))}
          </div>

          {(test === 'compare') && (
            <div className="flex gap-2">
              {fieldSelect(varA, setVarA, numericFields, 'Numeric outcome')}
              {fieldSelect(varB, setVarB, catFields, 'Grouping variable')}
            </div>
          )}
          {(test === 'paired' || test === 'correlation') && (
            <div className="flex gap-2">
              {fieldSelect(varA, setVarA, numericFields, 'First variable')}
              {fieldSelect(varB, setVarB, numericFields, 'Second variable')}
            </div>
          )}
          {test === 'categorical' && (
            <div className="flex gap-2">
              {fieldSelect(varA, setVarA, catFields, 'Rows')}
              {fieldSelect(varB, setVarB, catFields, 'Columns')}
            </div>
          )}
          {(test === 'linear' || test === 'logistic' || test === 'roc') && (
            <div className="flex gap-2">
              {fieldSelect(varA, setVarA, test === 'linear' ? numericFields : catFields, 'Outcome')}
              {test === 'roc' && fieldSelect(varB, setVarB, numericFields, 'Score / marker')}
            </div>
          )}
          {test === 'survival' && (
            <div className="flex gap-2">
              {fieldSelect(varA, setVarA, numericFields, 'Time to event')}
              {fieldSelect(varB, setVarB, numericFields, 'Event (1 = yes, 0 = censored)')}
            </div>
          )}
          {(test === 'linear' || test === 'logistic' || test === 'alpha' || test === 'survival') && (
            <div>
              <p className="eyebrow mb-1.5">
                {test === 'alpha' ? 'Scale items' : test === 'survival' ? 'Group (optional, for log-rank)' : 'Predictors'}
              </p>
              <div className="flex flex-wrap gap-1.5">
                {(test === 'survival' ? catFields : numericFields).map((f) => (
                  <button
                    key={f.name}
                    className={`chip ${predictors.has(f.name) ? 'bg-brand-700 text-white' : 'bg-slate-100 text-slate-600'}`}
                    onClick={() => {
                      const next = new Set(predictors);
                      if (next.has(f.name)) next.delete(f.name); else next.add(f.name);
                      setPredictors(next);
                    }}
                  >
                    {f.label}
                  </button>
                ))}
              </div>
            </div>
          )}
          {test === 'diagnostic' && (
            <div className="grid grid-cols-4 gap-2">
              {[['tp', 'True +'], ['fp', 'False +'], ['fn', 'False −'], ['tn', 'True −']].map(([key, label]) => (
                <label key={key} className="text-[13px] font-bold">{label}
                  <input
                    type="number" className="input mt-1" value={diag[key]}
                    onChange={(e) => setDiag({ ...diag, [key]: e.target.value })}
                  />
                </label>
              ))}
            </div>
          )}

          <button className="btn-primary w-full" onClick={run}>
            <FlaskConical size={18} /> Run analysis
          </button>

          {result && (
            <div className="rounded-2xl bg-brand-50 p-3.5">
              {result._note && <p className="muted mb-1.5 text-[13px] font-semibold leading-relaxed">{result._note}</p>}
              <AiText text={resultLines(result)} />
              <div className="mt-2 flex flex-wrap gap-2">
                <CopyButton text={`${result._note ? `${result._note}\n` : ''}${resultLines(result).replace(/\*\*/g, '')}`} label="Copy result" />
                <button
                  className="btn-soft px-3 text-sm"
                  disabled={Boolean(busy)}
                  onClick={async () => {
                    setBusy('interpret'); setError('');
                    try { setAiOut(await interpretResult(resultLines(result), dataset.name)); }
                    catch (e) { setError(e.message); }
                    setBusy('');
                  }}
                >
                  {busy === 'interpret' ? <Loader2 size={15} className="animate-spin" /> : <Sparkles size={15} />}
                  Interpret (AI)
                </button>
              </div>
            </div>
          )}
        </section>
      )}

      {tab === 'tables' && dataset && (
        <section className="card space-y-3">
          <h2 className="text-lg font-extrabold">Publication-ready Table 1</h2>
          <p className="muted text-sm">
            Baseline characteristics: mean ± SD for symmetric variables,
            median (IQR) for skewed, n (%) for categories — chosen per variable.
          </p>
          {(() => {
            const lines = [];
            for (const field of numericFields) {
              const values = column(field.name).map(Number).filter(Number.isFinite);
              if (values.length < 3) continue;
              const d = describe(values);
              lines.push(d.normality.normal
                ? `${field.name}: ${d.mean.toFixed(1)} ± ${d.sd.toFixed(1)} (n=${d.n})`
                : `${field.name}: ${d.median} (${d.q1}–${d.q3}) (n=${d.n})`);
            }
            for (const field of catFields) {
              const values = column(field.name).filter((v) => v !== '' && v != null);
              const counts = {};
              values.forEach((v) => { counts[v] = (counts[v] || 0) + 1; });
              for (const [level, count] of Object.entries(counts)) {
                lines.push(`${field.name} — ${level}: ${count} (${(count / values.length * 100).toFixed(1)}%)`);
              }
            }
            return (
              <>
                {lines.map((line) => (
                  <p key={line} className="rounded-2xl bg-slate-50 p-3 text-sm font-semibold">{line}</p>
                ))}
                {!lines.length && <p className="muted text-sm font-semibold">No summarisable variables in this dataset.</p>}
                <div className="flex flex-wrap gap-2">
                  <CopyButton label="Copy Table 1" text={lines.join('\n')} />
                  <button className="btn-soft" onClick={() => downloadDocx(
                    'table-1.docx',
                    `# Table 1. Baseline characteristics (n=${dataset.records.length})\n\n${lines.join('\n\n')}`,
                  )}>Download Word</button>
                </div>
              </>
            );
          })()}
          {catFields[0] && (() => {
            const field = catFields[0];
            const values = column(field.name).filter((v) => v !== '' && v != null);
            const counts = {};
            values.forEach((v) => { counts[v] = (counts[v] || 0) + 1; });
            const max = Math.max(...Object.values(counts), 1);
            return (
              <div>
                <h3 className="font-extrabold">Figure: {field.name}</h3>
                <div className="mt-2 flex h-32 items-end gap-2">
                  {Object.entries(counts).map(([level, count]) => (
                    <div key={level} className="flex flex-1 flex-col items-center gap-1">
                      <span className="text-[12px] font-extrabold">{count}</span>
                      <div className="w-full rounded-t-xl bg-brand-600" style={{ height: `${(count / max) * 90}px` }} />
                      <span className="text-[11px] font-bold text-slate-500">{level}</span>
                    </div>
                  ))}
                </div>
              </div>
            );
          })()}
        </section>
      )}

      {aiOut && (
        <section className="card">
          <p className="eyebrow mb-1.5">{tab === 'plan' ? 'Methods-ready analysis plan' : 'Interpretation'}</p>
          <AiText text={aiOut} />
          <div className="mt-2"><CopyButton text={aiOut} label="Copy" /></div>
        </section>
      )}
          <AdvancedModelsSection dataset={dataset} />
    </Page>
  );
}
