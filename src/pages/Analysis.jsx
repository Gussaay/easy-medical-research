import { useDataProject, usePickedDataProject } from '../components/ProjectPick.jsx';
import SureButton from '../components/SureButton.jsx';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  ClipboardList, Code2, Download, FlaskConical, Loader2, ShieldCheck, Sparkles, Trash2, Undo2, Wand2,
} from 'lucide-react';
import { Page, AiText, CopyButton, ErrorNote, NeedKeyNote, Info } from '../components/ui.jsx';
import {
  anova, chiSquare, correlation, cronbachAlpha, describe, diagnosticAccuracy,
  fisherExact, kaplanMeier, kruskalWallis, linearRegression, logRank,
  logisticRegression, mannWhitney, oddsRiskRatios, rocAuc, tTestIndependent,
  tTestPaired, wilcoxon,
} from '../lib/stats.js';
import { CLEAN_OPS, auditData, cleaningRevision, rankPlan, saidOnce, suggestPlan } from '../lib/quality.js';
import GuidedOutliers from '../components/GuidedOutliers.jsx';
import { analysisPlan, hasKey, interpretResult } from '../lib/ai.js';
import { normalizeDataset, summarize } from '../lib/datacollection.js';
import { deleteDataset, filesFor, openFirst } from '../lib/projectdata.js';
import { useRoles } from '../lib/useRoles.js';
import { clusterColumns } from '../lib/studyroles.js';
import DataFiles from '../components/DataFiles.jsx';
import { setStore, useStore } from '../lib/store.js';
import { csvFileName, datasetCsv, jmvSupported, rCodeFor } from '../lib/rcode.js';
import { saveToDevice } from '../lib/saveFile.js';
import { markdownToDocx } from '../lib/docx.js';
import { JournalExport } from '../components/JournalExport.jsx';
import { AdvancedModelsSection } from '../components/round2.jsx';
import ResultsCheck from '../components/ResultsCheck.jsx';
import { levelsOf, pText, nice, outcomePlan, resultFingerprint, runAnalysis, trajectoryIssues, unlabelledCodes } from '../lib/analysisplus.js';
import { OutcomePlanSection, ResultDetails, ResultsHistory } from '../components/AnalysisView.jsx';
import { AiUseNote } from '../components/AiLocked.jsx';

// Tests that run through the checked engine: group tables, direction in words, weight and outlier checks.
const CHECKED = new Set(['compare', 'paired', 'categorical', 'correlation', 'linear', 'logistic']);

const fmt = (v, digits = 3) => (typeof v === 'number'
  ? (Math.abs(v) < 0.001 && v !== 0 ? v.toExponential(2) : Number(v.toFixed(digits)).toString())
  : String(v));
const fmtP = pText;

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
      if (term.name === '(Intercept)' && term.oddsRatio !== undefined) continue;
      lines.push(term.oddsRatio !== undefined
        ? `${term.name}: OR = ${fmt(term.oddsRatio)} (95% CI ${fmt(term.ci95[0])} to ${fmt(term.ci95[1])}), ${fmtP(term.p)}`
        : `${term.name}: β = ${fmt(term.coef)} (95% CI ${fmt(term.ci95[0])} to ${fmt(term.ci95[1])}), ${fmtP(term.p)}`);
    }
  }
  if (result.r2 !== undefined) lines.push(`R² = ${fmt(result.r2)}, adjusted R² = ${fmt(result.adjR2)}, model F ${fmtP(result.fP)}, n = ${result.n}`);
  if (result.clusters !== undefined) lines.push(`${result.clusters} groups of records, correlation inside a group ${fmt(result.icc)}, n = ${result.n}`);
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
  const [params] = useSearchParams();
  // A project's "Analyse it from the start" opens here with its data chosen.
  const [activeId, setActiveId] = useState(() => { const wanted = params.get('data'); const owner = params.get('project'); return !owner || datasets.some(d => d?.id === wanted && d.projectId === owner) ? wanted : null; });
  const [tab, setTab] = useState('plan');
  const [error, setError] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState('');
  const [aiOut, setAiOut] = useState('');
  const [undo, setUndo] = useState(null);
  const [cleanReason, setCleanReason] = useState('');
  const [aiPermission, setAiPermission] = useState(false);
  const [test, setTest] = useState('compare');
  const [varA, setVarA] = useState('');
  const [varB, setVarB] = useState('');
  const [predictors, setPredictors] = useState(() => new Set());
  const [result, setResult] = useState(null);
  const [diag, setDiag] = useState({ tp: '', fp: '', fn: '', tn: '' });
  const [pending, setPending] = useState(0);
  const [event, setEvent] = useState('');
  // The column that groups the records in the test on this page: the study's own until it is changed here.
  const [grouped, setGrouped] = useState(null);
  const [histories, setHistories] = useStore('analysisHistory', {});
  // "Pick from your project": the picked project's data file opens here.
  const pickedData = usePickedDataProject();
  useEffect(() => { if (pickedData?.dataId) { setActiveId(pickedData.dataId); setResult(null); } }, [pickedData?.id, pickedData?.dataId]); // eslint-disable-line react-hooks/exhaustive-deps

  const home = useDataProject();
  const [priorScope, setPriorScope] = useState(home?.id);
  if (priorScope !== home?.id) { setPriorScope(home?.id); setActiveId(pickedData?.dataId || null); setResult(null); }
  const [projects] = useStore('projects', []);
  const files = useMemo(() => filesFor(home?.id || '', datasets, projects), [home?.id, datasets, projects]);
  // The one chosen, or the first of the project that has records: never an empty form beside a full file.
  const [byHand, setByHand] = useState(false);
  const every = [...files.mine, ...files.others];
  const storedSet = (byHand && every.find((d) => d.id === activeId)) || openFirst(files.mine.some((d) => d.id === activeId) || !activeId ? files.mine : every, activeId);
  const dataset = useMemo(() => normalizeDataset(storedSet), [storedSet]);
  useEffect(()=>{ setAiPermission(false); setCleanReason(''); setUndo(null); },[dataset?.id]);
  const maySend = !!dataset?.syntheticTeaching || aiPermission;
  const cleanLog = (dataset?.cleaningAudit || []).map(entry => entry.at+' · '+entry.operation+' · '+entry.detail+' · '+entry.reason);
  const numericFields = dataset?.fields.filter((f) => f.type === 'number' || f.type === 'scale') || [];
  const catFields = dataset?.fields.filter((f) => ['choice', 'yesno', 'multi'].includes(f.type)) || [];

  const audit = useMemo(
    () => { if (!dataset) return null; const a = auditData(dataset.fields, dataset.records); return { ...a, issues: saidOnce(a.issues, unlabelledCodes(dataset)) }; },
    [dataset],
  );
  const column = (name) => dataset.records.map((r) => r.values[name]);
  // The outcome and the exposure the person chose, else the proposal's, else what the data suggest, so
  // the plan is there without asking. The place or person whose records are alike goes with them.
  const [roles, setRole, outcomeChosen] = useRoles(dataset);
  const outcome = roles.outcome;
  const cluster = grouped ?? roles.cluster;
  // The model in the plan is of the main outcome, so the plan changes with it.
  const plan = useMemo(
    () => (dataset ? suggestPlan(dataset.fields, dataset.records, outcome, roles) : []),
    [dataset, outcome, roles],
  );
  const history = (dataset && histories && Array.isArray(histories[dataset.id]) ? histories[dataset.id] : []);
  const setHistory = (items) => setHistories({ ...(histories || {}), [dataset.id]: items.slice(0, 30) });
  const extraIssues = useMemo(() => {
    if (!dataset) return [];
    const out = trajectoryIssues(dataset.fields, dataset.records).map((t) => ({ severity: 'high', message: t.message }));
    for (const u of unlabelledCodes(dataset)) out.push({ severity: 'medium', message: u.message });
    return out;
  }, [dataset]);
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

  const usesGroups = Boolean(cluster) && ['compare', 'categorical', 'linear', 'logistic'].includes(test) && ![varA, varB, ...predictors].includes(cluster);
  const run = () => {
    setError(''); setResult(null);
    try {
      let out = null;
      if (CHECKED.has(test)) {
        if (!varA || (['compare', 'paired', 'categorical', 'correlation'].includes(test) && !varB)) throw new Error('Pick both variables first.');
        out = runAnalysis(dataset, { test, varA, varB, predictors: [...predictors], event, ...(usesGroups ? { cluster, outcome } : {}) });
      } else if (test === 'compare') {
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
            _note: `Table ${JSON.stringify(table)} (${rowLevels.join('/')} × ${colLevels.join('/')}). Fisher exact ${fmtP(fisher.p)}. OR = ${fmt(ratios.oddsRatio)} (95% CI ${fmt(ratios.orCi95[0])}–${fmt(ratios.orCi95[1])}), RR = ${fmt(ratios.riskRatio)} (95% CI ${fmt(ratios.rrCi95[0])}–${fmt(ratios.rrCi95[1])})${ratios.haldane ? ' (one cell is zero, so 0.5 was added to every cell (Haldane correction) for OR and RR)' : ''}. Risk/prevalence measures depend on design; NNT/NNH requires a causal estimate.`,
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
      const levelList = (name) => levelsOf(dataset, name).levels;
      out = {
        ...out,
        _spec: {
          test, ran: out.test || '', varA, varB, predictors: [...predictors], diag, event, ...(usesGroups ? { cluster } : {}),
          // [reference, event], so the R code models the same event as the app.
          levels: test === 'logistic' && out.event ? [out.reference, out.event] : test === 'logistic' || test === 'roc' ? levelList(varA) : [],
        },
      };
      // Same data and same choice, same codes: two runs or two people can compare at a glance.
      out._fp = resultFingerprint(dataset, out._spec, out);
      setResult(out);
      // Kept by name for this dataset, so the result is still here after a reload.
      if (test !== 'diagnostic') {
        const label = (name) => dataset.fields.find((f) => f.name === name)?.label || name;
        const name = [label(varA), varB && label(varB), [...predictors].map(label).join(', ')].filter(Boolean).join(test === 'compare' ? ' by ' : ' × ');
        const key = JSON.stringify([test, varA, varB, [...predictors].sort(), event, ...(usesGroups ? [cluster] : [])]);
        const brief = out.view?.cluster?.p !== undefined ? `${out.view.cluster.test}, ${fmtP(out.view.cluster.p)}` : `${out.test || test}${out.p === undefined ? '' : `, ${fmtP(out.p)}`}`;
        setHistory([{ id: key, name, summary: brief, spec: { test, varA, varB, predictors: [...predictors], event, ...(usesGroups ? { cluster } : {}) }, at: Date.now() }, ...history.filter((h) => h.id !== key)]);
      }
      // The graphical abstract builder offers this as the key result.
      const summary = out.view?.cluster?.direction || resultLines(out).replace(/\*\*/g, '').split('\n').filter(Boolean).slice(0, 2).join('. ');
      setStore('lastResult', { line: summary, test: out.test || test, dataset: dataset?.name || '', projectId: dataset?.projectId || (projects.find(p => p?.dataId === dataset?.id)?.id || null), at: Date.now() });
    } catch (e) {
      setError(e.message);
    }
  };

  // A suggestion from the plan sets the test and its variables, then runs it.
  const runSuggested = (r) => {
    setTest(r.test); setVarA(r.a ?? r.varA ?? ''); setVarB(r.b ?? r.varB ?? ''); setPredictors(new Set(r.predictors || []));
    setEvent(r.event || ''); setGrouped(r.cluster ?? null); setTab('analyse');
    setResult(null); setPending((x) => x + 1);
  };
  useEffect(() => { if (pending) run(); }, [pending]); // eslint-disable-line react-hooks/exhaustive-deps

  const applyClean = (opId) => {
    try {
      const revised = cleaningRevision(dataset, opId, cleanReason);
      setUndo({ id:dataset.id, records:dataset.records });
      setDatasets(datasets.map(d=>d.id===dataset.id?revised:d));
      setNote('Applied with audit trail. Source snapshot retained.');
      setCleanReason('');
    } catch(e){setError(e.message);}
  };

  const fieldSelect = (value, setValue, fields, placeholder) => (
    <select className="input flex-1" value={value} onChange={(e) => setValue(e.target.value)}>
      <option value="">{placeholder}</option>
      {fields.map((f) => <option key={f.name} value={f.name}>{f.label}</option>)}
    </select>
  );

  if (!dataset) {
    return (
      <Page pick="data" title="Analysis" subtitle="Plan, quality, cleaning, advanced statistics">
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

  const suggestions = (() => {
    if (outcome) {
      try {
        return outcomePlan(dataset, outcome, roles).plan.sort((a, b) => Number(b.field.name === roles.exposure) - Number(a.field.name === roles.exposure)).map(({ field, spec }) => ({
          step: field.label, detail: spec.test === 'categorical' ? 'Cross-table with the outcome' : spec.test === 'compare' ? 'Compare the outcome groups' : 'Correlation with the outcome',
          run: { test: spec.test, a: spec.varA, b: spec.varB },
        }));
      } catch { /* fall back to the general plan */ }
    }
    return plan.filter((s) => s.run);
  })();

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
    <Page pick="data" title="Analysis" subtitle={`${dataset.name} · ${dataset.records.length} records`}>
      {!hasKey() && <NeedKeyNote />}
      <ErrorNote error={error} />
      {note && <p className="text-sm font-semibold text-green-700">{note}</p>}

      <div className="flex items-center gap-2">
        {files.mine.length > 1 || files.others.length ? (
          <DataFiles files={files} value={dataset.id} onChange={(id) => { setActiveId(id); setByHand(true); setResult(null); setGrouped(null); }} />
        ) : <p className="min-w-0 flex-1 truncate text-sm font-semibold">{dataset.name}</p>}
        {/* A data file can be deleted from here too (1.0.65 report). */}
        <SureButton className="btn-ghost inline-flex min-h-[42px] shrink-0 items-center gap-1.5 px-3 text-[13px] text-red-600"
          question={`Delete the data file ${dataset.name} for good? It goes from Data too, and from any project that uses it.`} yes="Delete"
          onYes={() => { deleteDataset(dataset.id); setActiveId(null); setByHand(false); setResult(null); }}>
          <Trash2 size={15} aria-hidden="true" /> Delete file
        </SureButton>
      </div>

      {!dataset.records.length && (
        <section className="card space-y-3" data-testid="no-data-yet">
          <p className="text-[15px] font-bold leading-relaxed">There is no data in {dataset.name || 'this form'} yet.</p>
          <p className="muted text-[14px] leading-relaxed">The form is ready, but no record has been entered. Enter your records or import your file, and the analysis plan will be here.</p>
          <Link to="/data" className="btn-primary min-h-[48px] w-full">Enter or import the data</Link>
        </section>
      )}

      {dataset.records.length > 0 && <div className="flex flex-wrap gap-2">
        {[['plan', 'Analysis plan'], ['compare', 'Compare with my results'], ['quality', 'Data quality'], ['clean', 'Clean data'], ['analyse', 'Add new analysis'], ['tables', 'Tables & figures']].map(([id, label]) => (
          <button
            key={id}
            className={`chip ${tab === id ? 'bg-brand-700 text-white' : 'bg-slate-100 text-slate-600'}`}
            onClick={() => setTab(id)}
          >
            {label}
          </button>
        ))}
      </div>}

      {tab === 'plan' && dataset.records.length > 0 && (
        <OutcomePlanSection dataset={dataset} roles={roles} setRole={setRole} chosen={outcomeChosen} onOpen={runSuggested} />
      )}

      {tab === 'plan' && dataset.records.length > 0 && (
        <section className="card space-y-3">
          <h2 className="flex items-center gap-2 text-lg font-extrabold">
            <ClipboardList size={20} className="text-brand-700" /> Suggested analysis plan
          </h2>
          {(() => {
            const ranked = rankPlan(plan, outcome);
            const outcomeLabel = dataset.fields.find((f) => f.name === outcome)?.label || outcome;
            const heads = {
              main: outcome ? `Main analyses: ${outcomeLabel}` : 'Main analyses',
              model: 'Models',
              secondary: 'Secondary comparisons',
            };
            const shown = ranked.filter((s) => s.tier !== 'explore');
            const explore = ranked.filter((s) => s.tier === 'explore');
            const card = (step, n) => (
              <div key={step.step} className="rounded-2xl bg-slate-50 p-3.5">
                <p className="font-extrabold">{n}. {step.step}</p>
                <p className="muted mt-0.5 text-sm leading-relaxed">{step.detail}</p>
              </div>
            );
            let n = 0;
            return (
              <>
                <p className="muted text-sm">
                  {plan.length} analyses, in order of importance{outcome ? ` for ${outcomeLabel}` : ''}. Change the main outcome above and the order follows it.
                </p>
                {shown.map((step, i) => {
                  n += 1;
                  const head = heads[step.tier] && step.tier !== shown[i - 1]?.tier ? heads[step.tier] : '';
                  return (
                    <div key={step.step} className="space-y-2">
                      {head && <p className="eyebrow pt-1">{head}</p>}
                      {card(step, n)}
                    </div>
                  );
                })}
                {explore.length > 0 && (
                  <details className="rounded-2xl border border-slate-200 p-3">
                    <summary className="cursor-pointer font-bold">
                      {explore.length} exploratory pairings of two other variables
                    </summary>
                    <p className="muted mt-1 text-sm">These don't involve the main outcome. Report them only if your protocol planned them, and correct for multiple testing.</p>
                    <div className="mt-2 space-y-2">{explore.map((step) => { n += 1; return card(step, n); })}</div>
                  </details>
                )}
              </>
            );
          })()}
          <AiUseNote/>
          {!dataset.syntheticTeaching && <label className="flex items-start gap-2 text-xs"><input type="checkbox" checked={aiPermission} onChange={e=>setAiPermission(e.target.checked)}/> I confirm selected variable labels, summaries and results contain no identifying or sensitive information and my institution authorises this AI processing.</label>}
          <button
            className="btn-primary w-full"
            disabled={Boolean(busy)||!maySend}
            onClick={async () => {
              if(!maySend)return;
              setBusy('plan'); setError(''); setAiOut('');
              try {
                const fieldsSummary = summarize(dataset.fields, dataset.records)
                  .map((s) => `${s.field.label} (${s.field.type}, n=${s.n}, missing=${s.missing})`)
                  .join('\n');
                setAiOut(await analysisPlan({
                  datasetName: dataset.syntheticTeaching ? 'Synthetic teaching dataset' : 'Research dataset', fieldsSummary, planSteps: rankPlan(plan, outcome),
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

      {tab === 'compare' && <ResultsCheck dataset={dataset} plan={plan} />}

      {tab === 'quality' && audit && (
        <section className="card space-y-3">
          {dataset.records.length > 0 && dataset.fields.length > 0 && dataset.fields.every((f) => dataset.records.every((r) => [null, undefined, ''].includes(r.values[f.name]))) && (
            <p className="rounded-2xl bg-red-50 p-3.5 text-sm font-semibold leading-relaxed text-red-700">
              Every value in {dataset.name || 'this dataset'} is empty, so nothing can be analysed. The file was probably read by an older version of the app: open <Link to="/data" className="underline">Data</Link>, delete this dataset and import the file again.
            </p>
          )}
          <div className="flex items-center justify-between">
            <h2 className="flex items-center gap-2 text-lg font-extrabold">
              <ShieldCheck size={20} className="text-brand-700" /> Data quality
            </h2>
            <span className={`chip ${audit.score >= 85 ? 'bg-green-100 text-green-800' : audit.score >= 60 ? 'bg-amber-100 text-amber-800' : 'bg-red-50 text-red-600'}`}>
              Score {audit.score}/100
            </span>
          </div>
          {!audit.issues.length && !extraIssues.length && <p className="text-sm font-semibold text-green-700">No issues found — clean dataset. 🎉</p>}
          {audit.issues.map((issue, i) => (
            <p
              key={i}
              className={`rounded-2xl p-3.5 text-sm font-semibold leading-relaxed ${
                issue.severity === 'high' ? 'bg-red-50 text-red-700' : 'bg-amber-50 text-amber-800'}`}
            >
              {issue.severity === 'high' ? '🔴' : '🟠'} {issue.message}
            </p>
          ))}
          {extraIssues.map((issue, i) => (
            <p
              key={`x${i}`}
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
          <p className="muted text-sm leading-relaxed">
            Investigate implausible values against the source, retain real extremes and record missingness by group.
            This tool does not bulk-impute values, winsorise outliers or delete incomplete records. Use guided
            review and prespecified sensitivity analysis. A snapshot of the original imported or pre-cleaning records is retained.
          </p>
          <label className="block text-sm font-semibold">Reason verified against the source / protocol
            <textarea className="input mt-1 w-full" value={cleanReason} onChange={e=>setCleanReason(e.target.value)} placeholder="Explain the verified reason before making a change."/>
          </label>
          {CLEAN_OPS.map(op=>cleanReason.trim() ?
            <SureButton key={op.id} className="btn-soft w-full justify-between px-4" question={op.name+'? Change the working copy only; keep the source and document why.'} yes="Confirm change" no="Cancel" onYes={()=>applyClean(op.id)}>{op.name}</SureButton> :
            <button key={op.id} className="btn-soft w-full opacity-60" disabled>{op.name}</button>)}
          {dataset.sourceSnapshot && <button className="btn-soft w-full" onClick={async()=>{try{setNote(await saveToDevice(new Blob([datasetCsv(dataset.sourceSnapshot)],{type:'text/csv'}),'source-'+csvFileName(dataset),{offer:false}));}catch(e){setError(e.message);}}}><Download size={17}/> Download preserved source snapshot</button>}
          {undo?.id===dataset.id && (
            <button className="btn-ghost w-full" onClick={()=>{
              const entry={at:new Date().toISOString(),operation:'undo',reason:'User reversed last cleaning',detail:'Restored prior working records',before:dataset.records.length,after:undo.records.length};
              setDatasets(datasets.map(d=>d.id===dataset.id?{...d,records:undo.records,cleaningAudit:[...(d.cleaningAudit||[]),entry]}:d));
              setUndo(null);setNote('Cleaning undone; original snapshot and audit retained.');
            }}><Undo2 size={17}/> Undo last cleaning</button>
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
      {tab === 'quality' && numericFields.length > 0 && <GuidedOutliers dataset={dataset} fields={numericFields} />}


      {tab === 'analyse' && (
        <section className="card space-y-3">
          <h2 className="flex items-center gap-2 text-lg font-extrabold">
            <FlaskConical size={20} className="text-brand-700" /> Add new analysis
          </h2>
          {dataset.syntheticTeaching && <div className="rounded-xl bg-brand-50 p-3 text-sm space-y-2">
            <p className="font-bold">Book workshop · synthetic teaching data</p>
            <p>Outgoing transfers have blank derived death status. Inspect all 420 exit-status records before analysing the 400 resolved outcomes.</p>
            <button className="btn-soft w-full" onClick={()=>runSuggested({test:'categorical',a:'referred',b:'exit_status'})}>1. Count all exit statuses</button>
            <button className="btn-soft w-full" onClick={()=>runSuggested({test:'categorical',a:'referred',b:'death'})}>2. Compare resolved mortality</button>
            <button className="btn-soft w-full" onClick={()=>runSuggested({test:'logistic',a:'death',predictors:['referred','low_bw'],event:'1'})}>3. Adjust for low birth weight</button>
          </div>}
          {suggestions.length > 0 && (
            <div className="space-y-1.5">
              <p className="eyebrow">{outcome ? `Suggested for ${dataset.fields.find((f) => f.name === outcome)?.label || outcome}` : 'Suggested from your analysis plan'}</p>
              {suggestions.slice(0, 10).map((s) => (
                <div key={s.step} className="flex items-center gap-2 rounded-2xl bg-slate-50 p-2.5">
                  <p className="min-w-0 flex-1 text-sm leading-snug"><span className="font-semibold">{s.step}</span><span className="muted block text-xs">{s.detail.split(':')[0].split(';')[0]}</span></p>
                  <button type="button" className="btn-soft shrink-0 !min-h-[36px] px-3 text-xs" onClick={() => runSuggested(s.run)}>
                    <FlaskConical size={14} /> Run
                  </button>
                </div>
              ))}
              <p className="eyebrow pt-2">Or choose a test</p>
            </div>
          )}
          <div className="flex flex-wrap gap-1.5">
            {TESTS.map(([id, label]) => (
              <button
                key={id}
                className={`chip ${test === id ? 'bg-brand-700 text-white' : 'bg-slate-100 text-slate-600'}`}
                onClick={() => { setTest(id); setResult(null); setEvent(''); }}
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
          {test === 'logistic' && varA && levelsOf(dataset, varA).levels.length === 2 && (
            <label className="block text-[13px] font-bold">Event to model (odds of)
              <select className="input mt-1" value={event || levelsOf(dataset, varA).levels[1]} onChange={(e) => setEvent(e.target.value)}>
                {levelsOf(dataset, varA).levels.map((l) => <option key={l} value={l}>{l}</option>)}
              </select>
            </label>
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
                {(test === 'survival' ? catFields : test === 'linear' || test === 'logistic' ? [...numericFields, ...catFields].filter((f) => f.name !== varA) : numericFields).map((f) => (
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
          {['compare', 'categorical', 'linear', 'logistic'].includes(test) && clusterColumns(dataset).length > 0 && (
            <label className="block text-[13px] font-bold">Records that belong together
              <select className="input mt-1" value={cluster} onChange={(e) => { setGrouped(e.target.value); setResult(null); }}>
                <option value="">Every record is separate</option>
                {clusterColumns(dataset).map(({ field, groups }) => <option key={field.name} value={field.name}>{`${field.label} (${groups} groups)`}</option>)}
              </select>
              <span className="muted mt-1 block font-normal leading-5">Patients of one centre, or visits of one worker, are alike. The model takes it into account.</span>
            </label>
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
              <AiText text={resultLines(result)} save label="Test result" />
              <ResultDetails view={result.view} />
              {result._fp && (
                <p className="muted mt-2 text-[12px] leading-5" data-testid="result-fingerprint">
                  Result fingerprint {result._fp.input}-{result._fp.result} · statistics v{result._fp.version} · fixed seed {result._fp.seed} · {result._fp.records} records. The same data and the same choice always give this fingerprint.
                </p>
              )}
              <div className="mt-2 flex flex-wrap gap-2">
                <CopyButton text={[result._note, result.view?.direction, resultLines(result).replace(/\*\*/g, ''), ...(result.view?.notes || []), result.view?.adjusted?.message, result._fp && `Result fingerprint ${result._fp.input}-${result._fp.result} (statistics v${result._fp.version}, seed ${result._fp.seed}, ${result._fp.records} records)`].filter(Boolean).join('\n')} label="Copy result" />
                <AiUseNote/>
                {!dataset.syntheticTeaching && <label className="flex items-start gap-2 text-xs"><input type="checkbox" checked={aiPermission} onChange={e=>setAiPermission(e.target.checked)}/> I confirm these summaries are non-identifying and the AI processing is authorised.</label>}
                <button
                  className="btn-soft px-3 text-sm"
                  disabled={Boolean(busy)||!maySend}
                  onClick={async () => {
                    if(!maySend)return;
                    setBusy('interpret'); setError('');
                    try { setAiOut(await interpretResult([resultLines(result),...(result.view?.notes||[])].join('\n'), dataset.syntheticTeaching ? 'Synthetic teaching data' : 'Research dataset')); }
                    catch (e) { setError(e.message); }
                    setBusy('');
                  }}
                >
                  {busy === 'interpret' ? <Loader2 size={15} className="animate-spin" /> : <Sparkles size={15} />}
                  Interpret (AI)
                </button>
              </div>
              {result._spec && <RCode spec={result._spec} dataset={dataset} />}
            </div>
          )}
        </section>
      )}

      {tab === 'analyse' && (
        <ResultsHistory items={history} onOpen={runSuggested} onRemove={(id) => setHistory(history.filter((h) => h.id !== id))} />
      )}

      {tab === 'tables' && dataset && (
        <section className="card space-y-3">
          <h2 className="flex items-center gap-1 text-lg font-extrabold">Publication-ready Table 1<Info title="Publication-ready Table 1">Baseline characteristics: mean ± SD for symmetric variables,
            median (IQR) for skewed, n (%) for categories — chosen per variable.</Info></h2>
          {(() => {
            const lines = [];
            for (const field of numericFields) {
              const values = column(field.name).map(Number).filter(Number.isFinite);
              if (values.length < 3) continue;
              const d = describe(values);
              lines.push(d.normality.normal
                ? `${field.label || field.name}: ${nice(d.mean)} ± ${nice(d.sd)} (n=${d.n})`
                : `${field.label || field.name}: ${nice(d.median)} (${nice(d.q1)}–${nice(d.q3)}) (n=${d.n})`);
            }
            for (const field of catFields) {
              const values = column(field.name).filter((v) => v !== '' && v != null).map(String);
              // In the order the file gives the codes, not the order they first appear.
              for (const level of levelsOf(dataset, field.name).levels) {
                const count = values.filter((v) => v === level).length;
                lines.push(`${field.label || field.name}: ${level}, ${count} (${nice(count / values.length * 100, 1)}%)`);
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
                  <button className="btn-soft" onClick={() => saveToDevice(
                    markdownToDocx(`# Table 1. Baseline characteristics (n=${dataset.records.length})\n\n${lines.join('\n\n')}`, 'Table 1'),
                    'table-1.docx',
                  )}>Download Word</button>
                </div>
              </>
            );
          })()}
          {catFields[0] && <CountFigure field={catFields[0]} values={column(catFields[0].name)} />}
        </section>
      )}

      {aiOut && (
        <section className="card">
          <p className="eyebrow mb-1.5">{tab === 'plan' ? 'Methods-ready analysis plan' : 'Interpretation'}</p>
          <AiText text={aiOut} save />
          <div className="mt-2"><CopyButton text={aiOut} label="Copy" /></div>
        </section>
      )}
          {dataset.records.length > 0 && <AdvancedModelsSection dataset={dataset} />}
    </Page>
  );
}

// A bar chart of the first categorical variable, drawn as SVG so it can be saved for a journal.
function CountFigure({ field, values }) {
  const ref = useRef(null);
  const counts = {};
  values.filter((v) => v !== '' && v != null).forEach((v) => { counts[v] = (counts[v] || 0) + 1; });
  const entries = Object.entries(counts);
  if (!entries.length) return null;
  const max = Math.max(...entries.map(([, c]) => c), 1);
  const width = 520; const height = 280; const left = 44; const bottom = 236; const top = 24;
  const slot = (width - left - 12) / entries.length;
  const bar = Math.min(70, slot * 0.62);
  const ticks = [0, Math.ceil(max / 2), max];
  return (
    <div>
      <h3 className="font-extrabold">Figure: {field.label || field.name}</h3>
      <svg ref={ref} viewBox={`0 0 ${width} ${height}`} className="mt-2 w-full" role="img" aria-label={`Bar chart of ${field.name}`}>
        {ticks.map((t) => {
          const y = bottom - (t / max) * (bottom - top);
          return (
            <g key={t}>
              <line x1={left} y1={y} x2={width - 8} y2={y} stroke="var(--line-strong)" strokeWidth="0.8" strokeDasharray={t ? '3 3' : ''} />
              <text x={left - 8} y={y + 4} fontSize="12" textAnchor="end" fill="var(--ink-muted)">{t}</text>
            </g>
          );
        })}
        {entries.map(([level, count], i) => {
          const h = (count / max) * (bottom - top);
          const x = left + 6 + i * slot + (slot - bar) / 2;
          return (
            <g key={level}>
              <rect x={x} y={bottom - h} width={bar} height={h} fill="var(--brand)" />
              <text x={x + bar / 2} y={bottom - h - 6} fontSize="12" fontWeight="700" textAnchor="middle" fill="currentColor">{count}</text>
              <text x={x + bar / 2} y={bottom + 18} fontSize="12" textAnchor="middle" fill="currentColor">{String(level).slice(0, 14)}</text>
            </g>
          );
        })}
        <text x={14} y={(top + bottom) / 2} fontSize="12" textAnchor="middle" fill="var(--ink-muted)" transform={`rotate(-90 14 ${(top + bottom) / 2})`}>Count</text>
      </svg>
      <div className="mt-2"><JournalExport getSvg={() => ref.current} name={`figure-${field.name}`} /></div>
    </div>
  );
}

// "Show the R code": the same analysis written for R, with the data as a CSV beside it.
function RCode({ spec, dataset }) {
  const [open, setOpen] = useState(false);
  const [dialect, setDialect] = useState('base');
  const [note, setNote] = useState('');
  const file = csvFileName(dataset);
  const code = rCodeFor({ ...spec, file, rowLevels: spec.varA ? levelsOf(dataset, spec.varA).levels : [], colLevels: spec.varB ? levelsOf(dataset, spec.varB).levels : [] }, dialect);
  if (!open) {
    return (
      <button className="btn-soft mt-2 px-3 text-sm" onClick={() => setOpen(true)}>
        <Code2 size={15} /> Show the R code
      </button>
    );
  }
  return (
    <div className="mt-3 space-y-2 rounded-2xl border border-line bg-paper p-3">
      <div className="flex flex-wrap items-center gap-2">
        <p className="flex-1 text-sm font-extrabold">The same analysis in R</p>
        {jmvSupported(spec.test) && [['base', 'Base R'], ['jmv', 'jamovi (jmv)']].map(([id, label]) => (
          <button key={id} className={`chip ${dialect === id ? 'bg-brand-700 text-white' : 'bg-slate-100 text-slate-600'}`} onClick={() => setDialect(id)}>{label}</button>
        ))}
      </div>
      <pre className="whitespace-pre-wrap [overflow-wrap:anywhere] rounded-xl bg-slate-900 p-3 text-[12px] leading-relaxed text-slate-100" dir="ltr"><code>{code}</code></pre>
      <div className="flex flex-wrap gap-2">
        <CopyButton text={code} label="Copy R code" />
        {spec.test !== 'diagnostic' && dataset && (
          <button
            className="btn-soft px-3 text-sm"
            onClick={async () => {
              try { setNote(await saveToDevice(new Blob([datasetCsv(dataset)], { type: 'text/csv' }), file)); }
              catch (e) { setNote(e.message); }
            }}
          >
            <Download size={15} /> Save the data as CSV
          </button>
        )}
        <button className="btn-soft px-3 text-sm" onClick={() => setOpen(false)}>Hide</button>
      </div>
      {note && <p className="text-[13px] font-semibold text-brand-800">{note}</p>}
      <p className="muted text-[12px]">R may differ from the app in the last decimal place, and R's chi-square here has no continuity correction, like the app.</p>
    </div>
  );
}
