import { useDraft } from '../../lib/toolwork.js';
import { certaintyOf } from '../../lib/grade.js';
import { useMemo, useRef, useState } from 'react';
import { Download, Loader2, Plus, Sparkles, Trash2 } from 'lucide-react';
import { AiText, CopyButton, ErrorNote, NeedKeyNote, Info } from '../ui.jsx';
import { binaryEffect, continuousEffect, genericEffect, metaAnalyse } from '../../lib/meta.js';
import { poolPrevalence, subgroupAnalysis, metaRegression, hartungKnapp, trimAndFill } from '../../lib/meta2.js';
import { medianIqrToMeanSd, medianRangeToMeanSd, ciToSd, combineGroups, orToSmd } from '../../lib/converters.js';
import { riskDifferenceEffect, remlTau2, poolWithTau2, dtaMeta, trialSequential, networkMeta } from '../../lib/meta3.js';
import { extractStudy, hasKey } from '../../lib/ai.js';
import { extractByRules, fieldsNeedingModel } from '../../lib/studyextract.js';
import { downloadDocx } from '../../lib/docx.js';
import { uid } from '../../lib/store.js';
import { useReviewPart } from '../../lib/useReview.js';
import { missingRows } from '../../lib/studies.js';
import { PdfExtractionSection } from '../round2b.jsx';
import { JournalExport } from '../JournalExport.jsx';
import { PRISMA_EXAMPLE, PRISMA_EMPTY, isPrismaExample, prismaGaps, prismaMarkdown } from '../../lib/prismaflow.js';

// Systematic-review completion suite: meta-analysis with forest and
// funnel plots, PRISMA 2020 flow, risk of bias, GRADE, extraction.
const ROB_TOOLS = {
  'RoB 2 (randomised trials)': ['Randomisation process', 'Deviations from intended interventions', 'Missing outcome data', 'Measurement of the outcome', 'Selection of the reported result'],
  'ROBINS-I (non-randomised)': ['Confounding', 'Selection of participants', 'Classification of interventions', 'Deviations from interventions', 'Missing data', 'Measurement of outcomes', 'Selection of reported result'],
  'Newcastle–Ottawa (cohort/case-control)': ['Selection', 'Comparability', 'Outcome / exposure'],
};
const JUDGEMENTS = ['Low', 'Some concerns', 'High'];
const JCOLOR = { Low: '#2F6B4F', 'Some concerns': '#B7791F', High: '#B3261E' };
const EXTRACT_FIELDS = ['Design', 'Country/setting', 'Population', 'Sample size', 'Intervention', 'Comparator', 'Outcome', 'Effect estimate with CI', 'Follow-up'];

const BLANK_ROW = () => ({ id: uid(), label: '', a: '', n1: '', c: '', n2: '', m1: '', sd1: '', m2: '', sd2: '', est: '', lo: '', hi: '' });
const NEEDS = { OR: ['a', 'n1', 'c', 'n2'], RR: ['a', 'n1', 'c', 'n2'], RD: ['a', 'n1', 'c', 'n2'], MD: ['m1', 'sd1', 'n1', 'm2', 'sd2', 'n2'], SMD: ['m1', 'sd1', 'n1', 'm2', 'sd2', 'n2'], GEN: ['est', 'lo', 'hi'], PROP: ['a', 'n1'] };
// An empty box is not a zero: a study with a number missing is left out of the pooled result.
const complete = (row, measure) => NEEDS[measure].every((k) => String(row[k] ?? '').trim() !== '');

/**
 * The numbers of a review: extraction, risk of bias and GRADE, meta-analysis, PRISMA typed by hand,
 * and the advanced analyses. show says which one; kept are the review's included studies, so their
 * names are never typed again. The values are kept with the review (useReview.js).
 */
export default function ReviewNumbers({ show: tab, kept = [] }) {
  const forestRef = useRef(null);
  const funnelRef = useRef(null);
  const [measure, setMeasure] = useReviewPart('metaMeasure', 'OR');
  const [rows, setRows] = useReviewPart('metaStudies', [
    { id: uid(), label: 'Study A 2020', a: 10, n1: 100, c: 20, n2: 100, m1: '', sd1: '', m2: '', sd2: '', est: '', lo: '', hi: '' },
    { id: uid(), label: 'Study B 2022', a: 15, n1: 120, c: 22, n2: 118, m1: '', sd1: '', m2: '', sd2: '', est: '', lo: '', hi: '' },
  ], []);
  const [prisma, setPrisma] = useReviewPart('prisma', PRISMA_EXAMPLE, PRISMA_EMPTY);
  const [robTool, setRobTool] = useState(Object.keys(ROB_TOOLS)[0]);
  const [rob, setRob] = useReviewPart('robAssessments', []);
  const [grade, setGrade] = useReviewPart('gradeRows', [
    { id: uid(), outcome: 'Mortality', studies: 6, design: 'RCT', rob: 'Not serious', inconsistency: 'Not serious', indirectness: 'Not serious', imprecision: 'Serious', effect: 'RR 0.82 (0.70–0.96)' },
  ], []);
  const [extractions, setExtractions] = useReviewPart('extractions', []);
  const [extractText, setExtractText] = useDraft('meta:extract');
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [aiOut, setAiOut] = useState('');
  const [conv, setConv] = useState({ q1: '', median: '', q3: '', n: '', min: '', max: '', lo: '', hi: '', or: '' });
  const [graphImg, setGraphImg] = useState('');
  const [graphPoints, setGraphPoints] = useState([]);
  const [calib, setCalib] = useState({ x0: 0, x1: 100, y0: 0, y1: 100 });
  const [dtaRows, setDtaRows] = useReviewPart('dtaStudies', [
    { id: uid(), label: 'Study A', tp: 80, fn: 20, fp: 10, tn: 90 },
    { id: uid(), label: 'Study B', tp: 45, fn: 5, fp: 8, tn: 42 },
  ], []);
  const [contrasts, setContrasts] = useReviewPart('networkContrasts', [
    { id: uid(), treat1: 'Placebo', treat2: 'Drug A', effect: 0.5, se: 0.1 },
    { id: uid(), treat1: 'Placebo', treat2: 'Drug B', effect: 0.2, se: 0.1 },
    { id: uid(), treat1: 'Drug A', treat2: 'Drug B', effect: -0.3, se: 0.12 },
  ], []);

  const ratio = ['OR', 'RR'].includes(measure);
  const binary = ratio || measure === 'RD';
  const result = useMemo(() => {
    try {
      const studies = rows.filter((row) => measure !== 'PROP' && complete(row, measure)).map((row) => {
        let effect;
        if (measure === 'RD') effect = riskDifferenceEffect({ a: +row.a, n1: +row.n1, c: +row.c, n2: +row.n2 });
        else if (ratio) effect = binaryEffect({ a: +row.a, n1: +row.n1, c: +row.c, n2: +row.n2 }, measure);
        else if (measure === 'GEN') effect = genericEffect(+row.est, +row.lo, +row.hi, true);
        else effect = continuousEffect({ m1: +row.m1, sd1: +row.sd1, n1: +row.n1, m2: +row.m2, sd2: +row.sd2, n2: +row.n2 }, measure);
        return { label: row.label || 'Study', ...effect };
      }).filter((s) => Number.isFinite(s.yi) && s.vi > 0);
      return studies.length >= 2 ? metaAnalyse(studies) : null;
    } catch { return null; }
  }, [rows, measure, ratio]);

  const studiesForExtras = useMemo(() => {
    try {
      return rows.filter((row) => complete(row, measure)).map((row) => {
        let effect;
        if (measure === 'PROP') return null;
        if (measure === 'RD') effect = riskDifferenceEffect({ a: +row.a, n1: +row.n1, c: +row.c, n2: +row.n2 });
        else if (ratio) effect = binaryEffect({ a: +row.a, n1: +row.n1, c: +row.c, n2: +row.n2 }, measure);
        else if (measure === 'GEN') effect = genericEffect(+row.est, +row.lo, +row.hi, true);
        else effect = continuousEffect({ m1: +row.m1, sd1: +row.sd1, n1: +row.n1, m2: +row.m2, sd2: +row.sd2, n2: +row.n2 }, measure);
        return { label: row.label || 'Study', group: row.group || 'All', year: +row.year, n: (+row.n1 || 0) + (+row.n2 || 0), ...effect };
      }).filter((x) => x && Number.isFinite(x.yi) && x.vi > 0);
    } catch { return []; }
  }, [rows, measure, ratio]);
  const prevalence = useMemo(() => {
    if (measure !== 'PROP') return null;
    const studies = rows.filter((row) => complete(row, measure))
      .map((row) => ({ label: row.label || 'Study', events: +row.a, n: +row.n1 }))
      .filter((x) => x.n > 0 && x.events >= 0);
    return studies.length >= 2 ? poolPrevalence(studies) : null;
  }, [rows, measure]);
  const fmt = (value) => (ratio || measure === 'GEN'
    ? Math.exp(value).toFixed(2) : value.toFixed(2));

  const forest = () => {
    if (!result) return null;
    const all = [...result.studies, { label: 'Random effects', yi: result.random.estimate, lower: result.random.lower, upper: result.random.upper, weightRandom: 100 }];
    const lo = Math.min(...all.map((s) => s.lower));
    const hi = Math.max(...all.map((s) => s.upper));
    const nullValue = 0;
    const width = 640; const rowH = 30; const height = all.length * rowH + 46;
    const x0 = 210; const x1 = 470;
    const scale = (v) => x0 + ((v - lo) / (hi - lo || 1)) * (x1 - x0);
    return (
      <svg ref={forestRef} viewBox={`0 0 ${width} ${height}`} className="w-full" role="img" aria-label="Forest plot">
        <line x1={scale(nullValue)} y1={8} x2={scale(nullValue)} y2={height - 30} stroke="var(--line-strong)" strokeDasharray="4 3" />
        {all.map((s, i) => {
          const y = 22 + i * rowH;
          const pooled = i === all.length - 1;
          const size = pooled ? 9 : 4 + (s.weightRandom / 100) * 9;
          return (
            <g key={s.label + i}>
              <text x={4} y={y + 4} fontSize="12" fontWeight={pooled ? 800 : 600} fill="currentColor">{s.label.slice(0, 26)}</text>
              <line x1={scale(s.lower)} y1={y} x2={scale(s.upper)} y2={y} stroke={pooled ? 'var(--brand)' : 'var(--ink-muted)'} strokeWidth={pooled ? 2.5 : 1.6} />
              {pooled
                ? <polygon points={`${scale(s.lower)},${y} ${scale(s.yi)},${y - 8} ${scale(s.upper)},${y} ${scale(s.yi)},${y + 8}`} fill="var(--brand)" />
                : <rect x={scale(s.yi) - size / 2} y={y - size / 2} width={size} height={size} fill="var(--ink)" />}
              <text x={x1 + 10} y={y + 4} fontSize="12" fontWeight={pooled ? 800 : 500} fill="currentColor">
                {fmt(s.yi)} ({fmt(s.lower)}–{fmt(s.upper)})
              </text>
            </g>
          );
        })}
        <text x={x0} y={height - 8} fontSize="11" fill="var(--ink-muted)">{fmt(lo)}</text>
        <text x={scale(nullValue) - 8} y={height - 8} fontSize="11" fill="var(--ink-muted)">{ratio || measure === 'GEN' ? '1' : '0'}</text>
        <text x={x1 - 20} y={height - 8} fontSize="11" fill="var(--ink-muted)">{fmt(hi)}</text>
      </svg>
    );
  };

  const funnel = () => {
    if (!result || result.k < 3) return null;
    const width = 360; const height = 260;
    const ses = result.studies.map((s) => s.se);
    const maxSe = Math.max(...ses) * 1.15;
    const centre = result.random.estimate;
    const span = Math.max(...result.studies.map((s) => Math.abs(s.yi - centre))) * 1.3 || 1;
    const x = (v) => width / 2 + ((v - centre) / span) * (width / 2 - 24);
    const y = (se) => 16 + (se / maxSe) * (height - 44);
    return (
      <svg ref={funnelRef} viewBox={`0 0 ${width} ${height}`} className="mx-auto w-full max-w-sm" role="img" aria-label="Funnel plot">
        <polygon points={`${x(centre)},16 ${x(centre - 1.96 * maxSe)},${height - 28} ${x(centre + 1.96 * maxSe)},${height - 28}`} fill="var(--surface-wash)" opacity="0.6" />
        <line x1={x(centre)} y1={12} x2={x(centre)} y2={height - 28} stroke="var(--brand)" strokeDasharray="4 3" />
        {result.studies.map((s) => (
          <circle key={s.label} cx={x(s.yi)} cy={y(s.se)} r="5" fill="var(--ink)" />
        ))}
        <text x={width / 2 - 30} y={height - 8} fontSize="11" fill="var(--ink-muted)">Effect →</text>
        <text x={4} y={20} fontSize="11" fill="var(--ink-muted)">SE ↓</text>
      </svg>
    );
  };

  const prismaBox = (title, lines, accent = false) => (
    <div className={`mx-auto w-full max-w-sm rounded-2xl border-2 p-3 text-center ${accent ? 'border-brand-700 bg-brand-50' : 'border-slate-300 bg-white'}`}>
      <p className="text-sm font-extrabold">{title}</p>
      {lines.map((line) => <p key={line} className="text-[13px] font-semibold text-slate-600">{line}</p>)}
    </div>
  );
  const arrow = <p className="text-center text-lg font-extrabold text-slate-400">↓</p>;

  const numField = (label, key) => (
    <label className="block">
      <span className="muted text-[12px] font-bold">{label}</span>
      <input
        type="number" className="input mt-0.5" value={prisma[key]}
        onChange={(e) => setPrisma({ ...prisma, [key]: +e.target.value })}
      />
    </label>
  );

  const runExtraction = async () => {
    setBusy('extract'); setError(''); setAiOut('');
    try {
      // Numbers already in the text are read by rule; the model is asked only
      // for the fields rules could not settle (18 Dec 2026).
      const found = extractByRules(extractText, EXTRACT_FIELDS);
      const left = fieldsNeedingModel(extractText, EXTRACT_FIELDS);
      const ruled = Object.entries(found).map(([k, v]) => `${k}: ${v.value}  [in the text: "${v.evidence}"]`).join('\n');
      const out = left.length
        ? await extractStudy(extractText, left, found)
        : 'Every field asked for was found in the text by rule, so no model was called.';
      setAiOut(ruled ? `${ruled}\n\n${out}` : out);
      setExtractions([{ id: uid(), text: out, date: new Date().toISOString().slice(0, 10) }, ...extractions]);
    } catch (e) { setError(e.message); }
    setBusy('');
  };

  const newRows = missingRows(rows, kept, BLANK_ROW);
  const newRob = missingRows(rob, kept, () => ({ id: uid(), study: '', tool: robTool, domains: ROB_TOOLS[robTool].map(() => '') }), 'study');

  const setRow = (id, patch) => setRows(rows.map((r) => (r.id === id ? { ...r, ...patch } : r)));

  return (
    <>
      {!hasKey() && tab === 'extract' && <NeedKeyNote />}
      <ErrorNote error={error} />

      {tab === 'meta' && (
        <>
          <section className="card space-y-3">
            <div className="flex flex-wrap gap-1.5">
              {[['OR', 'Odds ratio'], ['RR', 'Risk ratio'], ['RD', 'Risk difference'], ['MD', 'Mean difference'], ['SMD', 'Std. mean diff.'], ['GEN', 'Estimate + CI'], ['PROP', 'Prevalence (single proportion)']].map(([id, label]) => (
                <button key={id} className={`chip ${measure === id ? 'bg-brand-700 text-white' : 'bg-slate-100 text-slate-600'}`} onClick={() => setMeasure(id)}>
                  {label}
                </button>
              ))}
            </div>
            {rows.map((row) => (
              <div key={row.id} className="rounded-2xl bg-slate-50 p-3">
                <div className="flex gap-2">
                  <input className="input flex-1 font-bold" value={row.label} placeholder="Study (Author Year)"
                    onChange={(e) => setRow(row.id, { label: e.target.value })} />
                  <button className="btn-ghost px-2 text-red-500" aria-label="Remove study"
                    onClick={() => setRows(rows.filter((r) => r.id !== row.id))}>
                    <Trash2 size={17} />
                  </button>
                </div>
                {binary && (
                  <div className="mt-2 grid grid-cols-4 items-end gap-2">
                    {[['a', 'Events (int.)'], ['n1', 'Total (int.)'], ['c', 'Events (ctrl)'], ['n2', 'Total (ctrl)']].map(([key, label]) => (
                      <label key={key}><span className="muted text-[11px] font-bold">{label}</span>
                        <input type="number" className="input mt-0.5" value={row[key]} onChange={(e) => setRow(row.id, { [key]: e.target.value })} /></label>
                    ))}
                  </div>
                )}
                {['MD', 'SMD'].includes(measure) && (
                  <div className="mt-2 grid grid-cols-3 gap-2">
                    {[['m1', 'Mean int.'], ['sd1', 'SD int.'], ['n1', 'N int.'], ['m2', 'Mean ctrl'], ['sd2', 'SD ctrl'], ['n2', 'N ctrl']].map(([key, label]) => (
                      <label key={key}><span className="muted text-[11px] font-bold">{label}</span>
                        <input type="number" className="input mt-0.5" value={row[key]} onChange={(e) => setRow(row.id, { [key]: e.target.value })} /></label>
                    ))}
                  </div>
                )}
                {measure === 'PROP' && (
                  <div className="mt-2 grid grid-cols-2 gap-2">
                    {[['a', 'Events / cases'], ['n1', 'Total sample']].map(([key, label]) => (
                      <label key={key}><span className="muted text-[11px] font-bold">{label}</span>
                        <input type="number" className="input mt-0.5" value={row[key]} onChange={(e) => setRow(row.id, { [key]: e.target.value })} /></label>
                    ))}
                  </div>
                )}
                <div className="mt-2 grid grid-cols-2 gap-2">
                  <label><span className="muted text-[11px] font-bold">Subgroup (optional)</span>
                    <input className="input mt-0.5" value={row.group || ''} placeholder="e.g. Sudan / Egypt"
                      onChange={(e) => setRow(row.id, { group: e.target.value })} /></label>
                  <label><span className="muted text-[11px] font-bold">Year (meta-regression)</span>
                    <input type="number" className="input mt-0.5" value={row.year || ''}
                      onChange={(e) => setRow(row.id, { year: e.target.value })} /></label>
                </div>
                {measure === 'GEN' && (
                  <div className="mt-2 grid grid-cols-3 gap-2">
                    {[['est', 'Estimate'], ['lo', 'CI lower'], ['hi', 'CI upper']].map(([key, label]) => (
                      <label key={key}><span className="muted text-[11px] font-bold">{label}</span>
                        <input type="number" step="any" className="input mt-0.5" value={row[key]} onChange={(e) => setRow(row.id, { [key]: e.target.value })} /></label>
                    ))}
                  </div>
                )}
              </div>
            ))}
            {rows.some((row) => ['Study A 2020', 'Study B 2022'].includes(row.label)) && (
              <p className="rounded-2xl bg-amber-50 p-3 text-[13px] font-semibold text-amber-900">These are example numbers. Type your own, or remove them.</p>
            )}
            <AddKept n={newRows.length} onAdd={() => setRows([...rows, ...newRows])} />
            {rows.length > 0 && rows.some((row) => !complete(row, measure)) && (
              <p className="muted text-[13px]">{rows.filter((row) => complete(row, measure)).length} of {rows.length} studies have every number. The rest are not pooled.</p>
            )}
            <button className="btn-soft w-full" onClick={() => setRows([...rows, BLANK_ROW()])}>
              <Plus size={17} /> Add study
            </button>
          </section>

          {result ? (
            <section className="card space-y-3">
              <h3 className="font-extrabold">Forest plot</h3>
              {forest()}
              <JournalExport getSvg={() => forestRef.current} name="forest-plot" defaultWidth="double" />
              <div className="grid grid-cols-2 gap-2 text-sm font-semibold">
                <p className="rounded-2xl bg-slate-50 p-3">
                  Random effects: <b>{fmt(result.random.estimate)}</b> ({fmt(result.random.lower)}–{fmt(result.random.upper)})
                </p>
                <p className="rounded-2xl bg-slate-50 p-3">
                  Fixed effect: <b>{fmt(result.fixed.estimate)}</b> ({fmt(result.fixed.lower)}–{fmt(result.fixed.upper)})
                </p>
                <p className="rounded-2xl bg-slate-50 p-3">
                  Heterogeneity: I² = <b>{result.i2.toFixed(0)}%</b>, τ² = {result.tau2.toFixed(3)}, Q = {result.q.toFixed(2)} (df {result.df})
                </p>
                <p className="rounded-2xl bg-slate-50 p-3">
                  {result.egger
                    ? <>Egger intercept {result.egger.intercept.toFixed(2)} (t = {result.egger.t.toFixed(2)}, df {result.egger.df}){result.k < 10 ? ' — underpowered under 10 studies' : ''}</>
                    : 'Egger test needs ≥3 studies'}
                </p>
              </div>
              {result.prediction && (
                <p className="muted text-sm font-semibold">
                  95% prediction interval: {fmt(result.prediction.lower)}–{fmt(result.prediction.upper)} — where a future study's effect may fall.
                </p>
              )}
              {funnel() && (
                <>
                  <h3 className="font-extrabold">Funnel plot</h3>
                  {funnel()}
                  <JournalExport getSvg={() => funnelRef.current} name="funnel-plot" />
                </>
              )}
              <div>
                <h3 className="font-extrabold">Leave-one-out sensitivity</h3>
                {result.leaveOneOut.map((loo) => (
                  <p key={loo.omitted} className="text-sm font-semibold">
                    Without {loo.omitted}: {loo.estimate === null ? '—' : `${fmt(loo.estimate)} (${fmt(loo.lower)}–${fmt(loo.upper)})`}
                  </p>
                ))}
              </div>
              <CopyButton
                label="Copy results paragraph"
                text={`Meta-analysis of ${result.k} studies (random effects, DerSimonian–Laird): pooled ${measure === 'GEN' ? 'estimate' : measure} ${fmt(result.random.estimate)} (95% CI ${fmt(result.random.lower)} to ${fmt(result.random.upper)}). Heterogeneity: I² = ${result.i2.toFixed(0)}%, τ² = ${result.tau2.toFixed(3)}, Q = ${result.q.toFixed(2)} (df = ${result.df}).`}
              />
            </section>
          ) : measure === 'PROP' ? (
            prevalence ? (
              <section className="card space-y-2">
                <h3 className="font-extrabold">Pooled prevalence</h3>
                <p className="text-[28px] font-extrabold text-brand-800">
                  {(prevalence.pooled * 100).toFixed(1)}%
                  <span className="text-base font-bold text-slate-500">
                    {' '}(95% CI {(prevalence.pooledLower * 100).toFixed(1)}–{(prevalence.pooledUpper * 100).toFixed(1)}%)
                  </span>
                </p>
                <p className="muted text-sm font-semibold">
                  Logit random effects, {prevalence.k} studies, I² = {prevalence.i2.toFixed(0)}%.
                </p>
                <CopyButton label="Copy results paragraph"
                  text={`Pooled prevalence across ${prevalence.k} studies was ${(prevalence.pooled * 100).toFixed(1)}% (95% CI ${(prevalence.pooledLower * 100).toFixed(1)} to ${(prevalence.pooledUpper * 100).toFixed(1)}; random effects, I² = ${prevalence.i2.toFixed(0)}%).`} />
              </section>
            ) : <p className="card text-sm font-semibold">Enter events and total for at least two studies.</p>
          ) : (
            <p className="card text-sm font-semibold">Enter at least two complete studies to pool.</p>
          )}

          {result && studiesForExtras.length >= 2 && (
            <section className="card space-y-2">
              <h3 className="font-extrabold">More models</h3>
              {(() => {
                const hk = hartungKnapp(studiesForExtras, result);
                const tf = trimAndFill(studiesForExtras);
                const sub = studiesForExtras.some((x) => x.group !== 'All')
                  ? subgroupAnalysis(studiesForExtras) : null;
                const reg = studiesForExtras.every((x) => x.year > 1900)
                  ? metaRegression(studiesForExtras, 'year') : null;
                return (
                  <div className="space-y-1.5 text-sm font-semibold">
                    {(() => { const tau2 = remlTau2(studiesForExtras); const pooled = poolWithTau2(studiesForExtras, tau2);
                      return <p>REML: τ² = {tau2.toFixed(3)}; pooled {fmt(pooled.estimate)} ({fmt(pooled.lower)}–{fmt(pooled.upper)})</p>; })()}
                    {hk && <p>Modified Hartung–Knapp CI: {fmt(hk.lower)}–{fmt(hk.upper)} (uses Student’s t and a variance multiplier of at least 1)</p>}
                    {tf && <p>Trim-and-fill: {tf.filled} imputed {tf.filled === 1 ? 'study' : 'studies'}; adjusted {fmt(tf.adjusted.estimate)} ({fmt(tf.adjusted.lower)}–{fmt(tf.adjusted.upper)})</p>}
                    {sub && sub.subgroups.map((group) => (
                      <p key={group.name}>Subgroup {group.name} ({group.k}): {group.result
                        ? `${fmt(group.result.random.estimate)} (${fmt(group.result.random.lower)}–${fmt(group.result.random.upper)})`
                        : 'single study'}</p>
                    ))}
                    {sub && <p className="muted">Test for subgroup differences: Q = {sub.qBetween.toFixed(2)} (df {sub.dfBetween})</p>}
                    {reg && <p>Meta-regression on year: slope {reg.slope.toFixed(3)} per year (95% CI {reg.lower.toFixed(3)}–{reg.upper.toFixed(3)})</p>}
                    {!sub && <p className="muted">Add subgroup names to studies for subgroup analysis; years for meta-regression.</p>}
                  </div>
                );
              })()}
            </section>
          )}

          <section className="card space-y-3">
            <h3 className="flex items-center gap-1 font-extrabold">Data converters<Info title="Data converters">For studies reporting medians or CIs instead of mean ± SD (Wan 2014 formulas).</Info></h3>
            <div className="grid grid-cols-4 items-end gap-2">
              {[['q1', 'Q1'], ['median', 'Median'], ['q3', 'Q3'], ['n', 'N']].map(([key, label]) => (
                <label key={key}><span className="muted text-[11px] font-bold">{label}</span>
                  <input type="number" className="input mt-0.5" value={conv[key]}
                    onChange={(e) => setConv({ ...conv, [key]: e.target.value })} /></label>
              ))}
            </div>
            {conv.q1 && conv.median && conv.q3 && conv.n && (() => {
              const out = medianIqrToMeanSd({ q1: +conv.q1, median: +conv.median, q3: +conv.q3, n: +conv.n });
              return <p className="text-sm font-bold">Mean ≈ {out.mean.toFixed(2)}, SD ≈ {out.sd.toFixed(2)}</p>;
            })()}
            <div className="grid grid-cols-3 gap-2">
              {[['lo', 'CI lower'], ['hi', 'CI upper'], ['or', 'Odds ratio → SMD']].map(([key, label]) => (
                <label key={key}><span className="muted text-[11px] font-bold">{label}</span>
                  <input type="number" step="any" className="input mt-0.5" value={conv[key]}
                    onChange={(e) => setConv({ ...conv, [key]: e.target.value })} /></label>
              ))}
            </div>
            {conv.lo && conv.hi && conv.n && (
              <p className="text-sm font-bold">SD from CI ≈ {ciToSd({ lower: +conv.lo, upper: +conv.hi, n: +conv.n }).sd.toFixed(2)}</p>
            )}
            {conv.or && <p className="text-sm font-bold">SMD ≈ {orToSmd(+conv.or).toFixed(3)}</p>}
          </section>

          <section className="card space-y-3">
            <h3 className="flex items-center gap-1 font-extrabold">Graph data extractor<Info title="Graph data extractor">Upload a published chart, set the axis values at the image edges, then tap points
              to read their values (WebPlotDigitizer idea, our own code).</Info></h3>
            <input type="file" accept="image/*" className="text-sm"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) { setGraphImg(URL.createObjectURL(file)); setGraphPoints([]); }
              }} />
            <div className="grid grid-cols-4 items-end gap-2">
              {[['x0', 'X left'], ['x1', 'X right'], ['y0', 'Y bottom'], ['y1', 'Y top']].map(([key, label]) => (
                <label key={key}><span className="muted text-[11px] font-bold">{label}</span>
                  <input type="number" step="any" className="input mt-0.5" value={calib[key]}
                    onChange={(e) => setCalib({ ...calib, [key]: +e.target.value })} /></label>
              ))}
            </div>
            {graphImg && (
              <div className="relative">
                <img src={graphImg} alt="Chart to extract" className="w-full rounded-2xl"
                  onClick={(e) => {
                    const rect = e.currentTarget.getBoundingClientRect();
                    const fx = (e.clientX - rect.left) / rect.width;
                    const fy = (e.clientY - rect.top) / rect.height;
                    setGraphPoints([...graphPoints, {
                      fx, fy,
                      x: calib.x0 + fx * (calib.x1 - calib.x0),
                      y: calib.y0 + (1 - fy) * (calib.y1 - calib.y0),
                    }]);
                  }} />
                {graphPoints.map((point, i) => (
                  <span key={i} className="absolute h-3 w-3 -translate-x-1/2 -translate-y-1/2 rounded-full bg-red-500 ring-2 ring-white"
                    style={{ left: `${point.fx * 100}%`, top: `${point.fy * 100}%` }} />
                ))}
              </div>
            )}
            {graphPoints.length > 0 && (
              <>
                {graphPoints.map((point, i) => (
                  <p key={i} className="text-sm font-semibold">Point {i + 1}: x = {point.x.toFixed(2)}, y = {point.y.toFixed(2)}</p>
                ))}
                <div className="flex gap-2">
                  <CopyButton label="Copy points as CSV"
                    text={['x,y', ...graphPoints.map((p) => `${p.x.toFixed(3)},${p.y.toFixed(3)}`)].join('\n')} />
                  <button className="btn-ghost" onClick={() => setGraphPoints([])}>Clear</button>
                </div>
              </>
            )}
          </section>
        </>
      )}

      {tab === 'advanced' && (
        <>
          <section className="card space-y-3">
            <h3 className="font-extrabold">Diagnostic accuracy meta-analysis</h3>
            {dtaRows.map((row) => (
              <div key={row.id} className="rounded-2xl bg-slate-50 p-3">
                <div className="flex gap-2">
                  <input className="input flex-1 font-bold" value={row.label}
                    onChange={(e) => setDtaRows(dtaRows.map((r) => r.id === row.id ? { ...r, label: e.target.value } : r))} />
                  <button className="btn-ghost px-2 text-red-500" aria-label="Remove"
                    onClick={() => setDtaRows(dtaRows.filter((r) => r.id !== row.id))}><Trash2 size={17} /></button>
                </div>
                <div className="mt-2 grid grid-cols-4 items-end gap-2">
                  {[['tp', 'TP'], ['fn', 'FN'], ['fp', 'FP'], ['tn', 'TN']].map(([key, label]) => (
                    <label key={key}><span className="muted text-[11px] font-bold">{label}</span>
                      <input type="number" className="input mt-0.5" value={row[key]}
                        onChange={(e) => setDtaRows(dtaRows.map((r) => r.id === row.id ? { ...r, [key]: e.target.value } : r))} /></label>
                  ))}
                </div>
              </div>
            ))}
            <button className="btn-soft w-full" onClick={() => setDtaRows([...dtaRows, { id: uid(), label: '', tp: '', fn: '', fp: '', tn: '' }])}>
              <Plus size={17} /> Add study
            </button>
            {(() => {
              const studies = dtaRows.map((r) => ({ label: r.label, tp: +r.tp, fn: +r.fn, fp: +r.fp, tn: +r.tn }))
                .filter((r) => r.tp + r.fn > 0 && r.tn + r.fp > 0);
              if (studies.length < 2) return <p className="muted text-sm font-semibold">Enter at least two complete studies.</p>;
              const result = dtaMeta(studies);
              return (
                <div className="space-y-1.5 text-sm font-semibold">
                  <p>Sensitivity: {(result.sensitivity.pooled * 100).toFixed(1)}% ({(result.sensitivity.lower * 100).toFixed(1)}–{(result.sensitivity.upper * 100).toFixed(1)}), I² {result.sensitivity.i2.toFixed(0)}%</p>
                  <p>Specificity: {(result.specificity.pooled * 100).toFixed(1)}% ({(result.specificity.lower * 100).toFixed(1)}–{(result.specificity.upper * 100).toFixed(1)}), I² {result.specificity.i2.toFixed(0)}%</p>
                  <p>Diagnostic OR: {result.dor.pooled.toFixed(1)} ({result.dor.lower.toFixed(1)}–{result.dor.upper.toFixed(1)})</p>
                  <p className="muted text-[13px]">{result.note}</p>
                </div>
              );
            })()}
          </section>

          <section className="card space-y-2">
            <h3 className="flex items-center gap-1 font-extrabold">Trial sequential analysis<Info title="Trial sequential analysis">Uses the studies in the Meta-analysis tab, in entry order.</Info></h3>
            {studiesForExtras.length >= 2 ? (() => {
              const tsa = trialSequential(studiesForExtras);
              return (
                <div className="space-y-1.5 text-sm font-semibold">
                  <p>Required information size: {tsa.ris.toLocaleString()} participants
                    (diversity {(tsa.diversity * 100).toFixed(0)}%) — {tsa.reachedRis ? 'reached' : 'not yet reached'}</p>
                  {tsa.cumulative.map((row) => (
                    <p key={row.label}>
                      {row.label}: accrued {row.accrued}, cumulative Z = {row.z.toFixed(2)},
                      boundary ±{Number.isFinite(row.boundary) ? row.boundary.toFixed(2) : '—'}
                      {row.crossed ? ' — crossed ✓' : ''}
                    </p>
                  ))}
                  <p className="muted text-[13px]">{tsa.note}</p>
                </div>
              );
            })() : <p className="muted text-sm font-semibold">Add studies in the Meta-analysis tab first.</p>}
          </section>

          <section className="card space-y-3">
            <h3 className="flex items-center gap-1 font-extrabold">Network meta-analysis (frequentist)<Info title="Network meta-analysis (frequentist)">Enter pairwise contrasts (effect of treatment 2 vs treatment 1, with SE).
              Higher effect is ranked better in P-scores — check your outcome direction.</Info></h3>
            {contrasts.map((row) => (
              <div key={row.id} className="grid grid-cols-[1fr_1fr_70px_70px_36px] items-end gap-2">
                <label><span className="muted text-[11px] font-bold">Treatment 1</span>
                  <input className="input mt-0.5" value={row.treat1}
                    onChange={(e) => setContrasts(contrasts.map((r) => r.id === row.id ? { ...r, treat1: e.target.value } : r))} /></label>
                <label><span className="muted text-[11px] font-bold">Treatment 2</span>
                  <input className="input mt-0.5" value={row.treat2}
                    onChange={(e) => setContrasts(contrasts.map((r) => r.id === row.id ? { ...r, treat2: e.target.value } : r))} /></label>
                <label><span className="muted text-[11px] font-bold">Effect</span>
                  <input type="number" step="any" className="input mt-0.5" value={row.effect}
                    onChange={(e) => setContrasts(contrasts.map((r) => r.id === row.id ? { ...r, effect: e.target.value } : r))} /></label>
                <label><span className="muted text-[11px] font-bold">SE</span>
                  <input type="number" step="any" className="input mt-0.5" value={row.se}
                    onChange={(e) => setContrasts(contrasts.map((r) => r.id === row.id ? { ...r, se: e.target.value } : r))} /></label>
                <button className="btn-ghost px-2 text-red-500" aria-label="Remove"
                  onClick={() => setContrasts(contrasts.filter((r) => r.id !== row.id))}><Trash2 size={17} /></button>
              </div>
            ))}
            <button className="btn-soft w-full" onClick={() => setContrasts([...contrasts, { id: uid(), treat1: '', treat2: '', effect: '', se: '' }])}>
              <Plus size={17} /> Add contrast
            </button>
            {(() => {
              const clean = contrasts
                .map((r) => ({ treat1: r.treat1.trim(), treat2: r.treat2.trim(), effect: +r.effect, se: +r.se }))
                .filter((r) => r.treat1 && r.treat2 && r.se > 0 && Number.isFinite(r.effect));
              const result = clean.length >= 2 ? networkMeta(clean) : null;
              if (!result) return <p className="muted text-sm font-semibold">Needs at least 3 treatments in a connected network.</p>;
              return (
                <div className="space-y-2 text-sm font-semibold">
                  <p className="eyebrow">Ranking (P-score, higher = better)</p>
                  {result.pScores.map((entry, i) => (
                    <p key={entry.treatment}>{i + 1}. {entry.treatment} — P = {entry.pScore.toFixed(2)}</p>
                  ))}
                  <p className="eyebrow pt-1">League table (column vs row)</p>
                  <div>
                    <table className="w-full table-fixed text-[13px]">
                      <thead><tr><th className="p-1.5 text-start" />
                        {result.treatments.map((t) => <th key={t} className="p-1.5 text-start">{t}</th>)}</tr></thead>
                      <tbody>
                        {result.treatments.map((rowT, i) => (
                          <tr key={rowT}>
                            <th className="p-1.5 text-start">{rowT}</th>
                            {result.league[i].map((cell, j) => (
                              <td key={j} className="p-1.5">
                                {cell ? `${cell.effect.toFixed(2)} (${cell.lower.toFixed(2)}–${cell.upper.toFixed(2)})` : '—'}
                              </td>
                            ))}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  <p className="muted text-[13px]">
                    Fixed-effect contrast model; check consistency and heterogeneity
                    before publishing — no Bayesian model here.
                  </p>
                </div>
              );
            })()}
          </section>
        </>
      )}

      {tab === 'prisma' && (
        <>
          {isPrismaExample(prisma) && (
            <section className="card border-2 border-amber-300 bg-amber-50 space-y-2">
              <p className="text-sm font-extrabold text-amber-900">These are example numbers, not your review's.</p>
              <p className="text-[13px] text-amber-900">Type your own numbers below, or start from zero. Don't put these in your manuscript.</p>
              <button className="btn-soft" onClick={() => setPrisma({ ...PRISMA_EMPTY })}>Start from zero</button>
            </section>
          )}
          <section className="card grid grid-cols-2 gap-3">
            {numField('Records from databases', 'databases')}
            {numField('Records from registers', 'registers')}
            {numField('Records from other sources', 'other')}
            {numField('Duplicates removed', 'duplicates')}
            {numField('Records screened', 'screened')}
            {numField('Excluded at screening', 'excludedScreen')}
            {numField('Reports sought', 'sought')}
            {numField('Reports not retrieved', 'notRetrieved')}
            {numField('Reports assessed', 'assessed')}
            {numField('Excluded at full text', 'excludedFull')}
            {numField('Studies included', 'included')}
          </section>
          <section className="card space-y-1">
            <h3 className="mb-2 text-center font-extrabold">PRISMA 2020 flow</h3>
            {prismaBox('Identification', [
              `Databases (n = ${prisma.databases}) · Registers (n = ${prisma.registers})`,
              `Other sources (n = ${prisma.other})`,
              `Duplicates removed (n = ${prisma.duplicates})`,
            ])}
            {arrow}
            {prismaBox('Screening', [
              `Records screened (n = ${prisma.screened})`,
              `Excluded (n = ${prisma.excludedScreen})`,
              `Reports sought (n = ${prisma.sought}) · Not retrieved (n = ${prisma.notRetrieved})`,
            ])}
            {arrow}
            {prismaBox('Eligibility', [
              `Reports assessed (n = ${prisma.assessed})`,
              `Excluded with reasons (n = ${prisma.excludedFull})`,
            ])}
            {arrow}
            {prismaBox('Included', [`Studies included in review (n = ${prisma.included})`], true)}
            {prismaGaps(prisma).length > 0 && !isPrismaExample(prisma) && (
              <div className="mx-auto mt-2 max-w-sm rounded-2xl bg-amber-50 p-3 text-[13px] text-amber-900">
                <p className="font-extrabold">Check these boxes:</p>
                {prismaGaps(prisma).map((gap) => <p key={gap}>{gap}</p>)}
              </div>
            )}
            <div className="flex flex-wrap justify-center gap-2 pt-2">
              <button
                className="btn-soft"
                disabled={isPrismaExample(prisma)}
                onClick={() => downloadDocx(prismaMarkdown(prisma), 'prisma-flow', 'PRISMA 2020 flow diagram')}
              >
                <Download size={17} /> Download as Word
              </button>
              {!isPrismaExample(prisma) && <CopyButton text={prismaMarkdown(prisma)} />}
            </div>
            <p className="muted pt-2 text-center text-[13px]">
              {isPrismaExample(prisma) ? 'Download opens once the numbers are your own.' : 'Download the flow as Word, or copy the numbers into the PRISMA template.'}
            </p>
          </section>
        </>
      )}

      {tab === 'rob' && (
        <>
          <section className="card space-y-3">
            <select className="input" value={robTool} onChange={(e) => setRobTool(e.target.value)}>
              {Object.keys(ROB_TOOLS).map((tool) => <option key={tool} value={tool}>{tool}</option>)}
            </select>
            <AddKept n={newRob.length} onAdd={() => setRob([...rob, ...newRob])} />
            <button className="btn-soft w-full" onClick={() => setRob([...rob, { id: uid(), study: '', tool: robTool, domains: ROB_TOOLS[robTool].map(() => '') }])}>
              <Plus size={17} /> Add a study by name
            </button>
            {rob.filter((r) => r.tool === robTool).map((assessment) => (
              <div key={assessment.id} className="rounded-2xl bg-slate-50 p-3">
                <div className="flex gap-2">
                  <input className="input flex-1 font-bold" value={assessment.study} placeholder="Study (Author Year)"
                    onChange={(e) => setRob(rob.map((r) => (r.id === assessment.id ? { ...r, study: e.target.value } : r)))} />
                  <button className="btn-ghost px-2 text-red-500" aria-label="Delete"
                    onClick={() => setRob(rob.filter((r) => r.id !== assessment.id))}><Trash2 size={17} /></button>
                </div>
                {ROB_TOOLS[robTool].map((domain, i) => (
                  <div key={domain} className="mt-2 flex items-center justify-between gap-2">
                    <span className="text-sm font-semibold">{domain}</span>
                    <div className="flex gap-1">
                      {JUDGEMENTS.map((j) => (
                        <button
                          key={j}
                          className="chip text-white"
                          style={{ background: assessment.domains[i] === j ? JCOLOR[j] : 'var(--line)' }}
                          onClick={() => setRob(rob.map((r) => (r.id === assessment.id
                            ? { ...r, domains: r.domains.map((d, di) => (di === i ? j : d)) } : r)))}
                        >
                          {j === 'Some concerns' ? 'Some' : j}
                        </button>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            ))}
            {rob.filter((r) => r.tool === robTool).length > 0 && (
              <div>
                <h3 className="mb-2 font-extrabold">Traffic-light summary</h3>
                <table className="w-full table-fixed text-sm">
                  <thead>
                    <tr><th className="text-left">Study</th>
                      {ROB_TOOLS[robTool].map((d, i) => <th key={d} title={d}>D{i + 1}</th>)}
                      <th>Overall</th></tr>
                  </thead>
                  <tbody>
                    {rob.filter((r) => r.tool === robTool).map((assessment) => {
                      // An assessment with any domain unjudged is not rated: calling it Low is a judgement nobody made.
                      const overall = assessment.domains.some((d) => !d) ? 'Not rated'
                        : assessment.domains.includes('High') ? 'High'
                          : assessment.domains.includes('Some concerns') ? 'Some concerns' : 'Low';
                      return (
                        <tr key={assessment.id} className="border-t border-slate-100">
                          <td className="py-1.5 font-semibold">{assessment.study || <span className="muted">Unnamed study</span>}</td>
                          {assessment.domains.map((d, i) => (
                            <td key={i} className="text-center">
                              <span className="inline-block h-4 w-4 rounded-full" style={{ background: JCOLOR[d] || 'var(--line)' }} title={d || 'not rated'} />
                            </td>
                          ))}
                          <td className="text-center">
                            <span className="inline-block h-4 w-4 rounded-full" style={{ background: JCOLOR[overall] || 'var(--line)' }} title={overall} />
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
                <p className="muted mt-1 text-[12px]">{ROB_TOOLS[robTool].map((d, i) => `D${i + 1} ${d}`).join(' · ')}</p>
              </div>
            )}
          </section>

          <section className="card space-y-3">
            <h3 className="font-extrabold">GRADE summary of findings</h3>
            {grade.map((row) => (
              <div key={row.id} className="rounded-2xl bg-slate-50 p-3">
                <div className="flex gap-2">
                  <input className="input flex-1 font-bold" value={row.outcome} placeholder="Outcome"
                    onChange={(e) => setGrade(grade.map((g) => (g.id === row.id ? { ...g, outcome: e.target.value } : g)))} />
                  <button className="btn-ghost px-2 text-red-500" aria-label="Delete"
                    onClick={() => setGrade(grade.filter((g) => g.id !== row.id))}><Trash2 size={17} /></button>
                </div>
                <div className="mt-2 grid grid-cols-2 gap-2">
                  {[['studies', 'No. of studies'], ['design', 'Design'], ['rob', 'Risk of bias'], ['inconsistency', 'Inconsistency'], ['indirectness', 'Indirectness'], ['imprecision', 'Imprecision'], ['effect', 'Pooled effect (95% CI)']].map(([key, label]) => (
                    <label key={key}><span className="muted text-[11px] font-bold">{label}</span>
                      <input className="input mt-0.5" value={row[key]}
                        onChange={(e) => setGrade(grade.map((g) => (g.id === row.id ? { ...g, [key]: e.target.value } : g)))} /></label>
                  ))}
                </div>
                <p className="mt-2 text-sm font-bold">
                  {(() => {
                    const c = certaintyOf(row);
                    // A blank row claims nothing: "High" on an empty line reads as a judgement nobody made.
                    return c ? `Certainty: ${c}` : <span className="muted">Certainty: not rated yet</span>;
                  })()}
                </p>
              </div>
            ))}
            <button className="btn-soft w-full" onClick={() => setGrade([...grade, { id: uid(), outcome: '', studies: '', design: 'RCT', rob: 'Not serious', inconsistency: 'Not serious', indirectness: 'Not serious', imprecision: 'Not serious', effect: '' }])}>
              <Plus size={17} /> Add outcome
            </button>
            <button
              className="btn-soft w-full"
              onClick={() => downloadDocx(
                [
                  '# Risk of bias and GRADE',
                  '',
                  '## Risk of bias',
                  '',
                  '| Study | Tool | ' + ROB_TOOLS[robTool].map((d, i) => `D${i + 1}`).join(' | ') + ' | Overall |',
                  '| --- | --- | ' + ROB_TOOLS[robTool].map(() => '---').join(' | ') + ' | --- |',
                  ...rob.filter((r) => r.tool === robTool).map((r) => {
                    const overall = r.domains.some((d) => !d) ? 'Not rated'
                      : r.domains.includes('High') ? 'High' : r.domains.includes('Some concerns') ? 'Some concerns' : 'Low';
                    return `| ${r.study || 'Unnamed study'} | ${robTool} | ${r.domains.map((d) => d || 'not rated').join(' | ')} | ${overall} |`;
                  }),
                  '',
                  '## GRADE summary of findings',
                  '',
                  ...grade.filter((g) => String(g.outcome || '').trim()).map((g) => {
                    const c = certaintyOf(g);
                    return `### ${g.outcome}\n- Studies: ${g.studies} (${g.design})\n- Risk of bias: ${g.rob}; Inconsistency: ${g.inconsistency}; Indirectness: ${g.indirectness}; Imprecision: ${g.imprecision}\n- Effect: ${g.effect}\n- Certainty: ${c || 'not rated yet'}`;
                  }),
                ].join('\n'),
                'grade-summary', 'GRADE Summary of Findings',
              )}
            >
              <Download size={17} /> Download as Word
            </button>
          </section>
        </>
      )}

      {tab === 'extract' && (
        <>
          <section className="card space-y-3">
            <p className="muted text-sm leading-relaxed">
              Paste a study's abstract or full text — AI pre-fills the extraction form
              ({EXTRACT_FIELDS.join(', ')}). "Not reported" is written rather than guessed;
              always verify against the paper.
            </p>
            <textarea className="input min-h-[160px]" value={extractText}
              onChange={(e) => setExtractText(e.target.value)} placeholder="Paste abstract or full text…" />
            <button className="btn-primary w-full" disabled={extractText.trim().length < 100 || busy === 'extract'} onClick={runExtraction}>
              {busy === 'extract' ? <Loader2 size={18} className="animate-spin" /> : <Sparkles size={18} />}
              Extract data
            </button>
          </section>
          {extractions.map((extraction) => (
            <section key={extraction.id} className="card">
              <p className="eyebrow mb-1.5">Extracted {extraction.date}</p>
              <AiText text={extraction.text} save label="Extraction" />
              <div className="mt-2 flex gap-2">
                <CopyButton text={extraction.text} label="Copy" />
                <button className="btn-ghost px-2 text-red-500" aria-label="Delete"
                  onClick={() => setExtractions(extractions.filter((e) => e.id !== extraction.id))}><Trash2 size={17} /></button>
              </div>
            </section>
          ))}
        </>
      )}

      {aiOut && tab !== 'extract' && (
        <section className="card"><AiText text={aiOut} save /></section>
      )}
      {tab === 'extract' && <PdfExtractionSection />}
    </>
  );
}

/** The included studies that are not in this list yet, added by name in one tap. */
function AddKept({ n, onAdd }) {
  if (!n) return null;
  return (
    <button type="button" className="mod-solid inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-full px-4 text-[14px] font-semibold" onClick={onAdd}>
      <Plus size={17} aria-hidden="true" /> {n === 1 ? 'Add the included study' : `Add the ${n} included studies`}
    </button>
  );
}
