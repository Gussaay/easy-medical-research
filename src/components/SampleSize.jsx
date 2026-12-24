import { useState } from 'react';
import { Calculator } from 'lucide-react';
import { CopyButton } from './ui.jsx';
import { sampleSizePrevalence, sampleSizeTwoMeans, sampleSizeTwoProportions } from '../lib/proposal.js';
import { sampleCorrelation, sampleDiagnostic, clusterInflate, sampleNonInferiority, sampleSurvival } from '../lib/samplesize2.js';

// The sample size calculator: inside a proposal (onUse puts the sentence into it) and
// on its own page, where the sentence is copied.
export default function SampleSize({ saved = '', onUse = null, start = 'prevalence' }) {
  const [calc, setCalc] = useState({ kind: start, p: 50, margin: 5, p1: 30, p2: 20, delta: 5, sd: 10, dropout: 10, r: 0.3, sens: 90, prev: 10, clusterSize: 20, icc: 0.05, marginNI: 5, hr: 0.7, eventProb: 30 });

  const calcResult = () => {
    const dropout = (Number(calc.dropout) || 0) / 100;
    if (calc.kind === 'prevalence') {
      const r = sampleSizePrevalence({ p: calc.p / 100, margin: calc.margin / 100, dropout });
      return { text: `Sample size: ${r.n} participants (${r.withDropout} allowing ${calc.dropout}% non-response). ${r.formula}, 95% confidence.`, headline: `${r.withDropout} participants` };
    }
    if (calc.kind === 'proportions') {
      const r = sampleSizeTwoProportions({ p1: calc.p1 / 100, p2: calc.p2 / 100, dropout });
      return { text: `Sample size: ${r.perGroup} per group, ${r.total} total (${r.withDropout} allowing ${calc.dropout}% dropout). ${r.formula}.`, headline: `${r.withDropout} total (${r.perGroup}/group)` };
    }
    if (calc.kind === 'correlation') {
      const n = sampleCorrelation(Number(calc.r));
      return { text: `Sample size: ${n} participants to detect correlation r = ${calc.r} (80% power, α = 0.05).`, headline: `${n} participants` };
    }
    if (calc.kind === 'diagnostic') {
      const n = sampleDiagnostic({ sensitivity: calc.sens / 100, prevalence: calc.prev / 100 });
      return { text: `Sample size: ${n} participants for sensitivity ${calc.sens}% ±10% at prevalence ${calc.prev}% (Buderer).`, headline: `${n} participants` };
    }
    if (calc.kind === 'cluster') {
      const base = sampleSizePrevalence({ p: calc.p / 100, margin: calc.margin / 100, dropout: 0 });
      const r = clusterInflate(base.n, Number(calc.clusterSize), Number(calc.icc));
      return { text: `Sample size: ${r.n} participants in ${r.clusters} clusters (design effect ${r.deff.toFixed(2)}, cluster size ${calc.clusterSize}, ICC ${calc.icc}).`, headline: `${r.n} in ${r.clusters} clusters` };
    }
    if (calc.kind === 'noninferiority') {
      const perGroup = sampleNonInferiority({ pControl: calc.p1 / 100, margin: calc.marginNI / 100 });
      return { text: `Sample size: ${perGroup} per group (${perGroup * 2} total) for non-inferiority margin ${calc.marginNI}% (one-sided α = 0.025, 80% power).`, headline: `${perGroup * 2} total (${perGroup}/group)` };
    }
    if (calc.kind === 'survival') {
      const r = sampleSurvival({ hazardRatio: Number(calc.hr), eventProbability: calc.eventProb / 100 });
      return { text: `Sample size: ${r.events} events required; ${r.n} participants at ${calc.eventProb}% event probability (HR ${calc.hr}, Freedman).`, headline: `${r.n} participants, ${r.events} events` };
    }
    const r = sampleSizeTwoMeans({ delta: Number(calc.delta), sd: Number(calc.sd), dropout });
    return { text: `Sample size: ${r.perGroup} per group, ${r.total} total (${r.withDropout} allowing ${calc.dropout}% dropout). ${r.formula}.`, headline: `${r.withDropout} total (${r.perGroup}/group)` };
  };

  return (
      <section className="card space-y-3">
        <h3 className="flex items-center gap-2 font-extrabold">
          <Calculator size={18} className="text-brand-700" /> Sample size calculator
        </h3>
        <div className="flex flex-wrap gap-2">
          {[['prevalence', 'Prevalence'], ['proportions', 'Two proportions'], ['means', 'Two means'], ['correlation', 'Correlation'], ['diagnostic', 'Diagnostic accuracy'], ['cluster', 'Cluster'], ['noninferiority', 'Non-inferiority'], ['survival', 'Survival']].map(([id, label]) => (
            <button
              key={id}
              className={`chip ${calc.kind === id ? 'bg-brand-700 text-white' : 'bg-slate-100 text-slate-600'}`}
              onClick={() => setCalc({ ...calc, kind: id })}
            >
              {label}
            </button>
          ))}
        </div>
        <div className="grid grid-cols-3 gap-2">
          {calc.kind === 'prevalence' && (
            <>
              <label className="text-[13px] font-bold">Expected %<input type="number" className="input mt-1" value={calc.p} onChange={(e) => setCalc({ ...calc, p: e.target.value })} /></label>
              <label className="text-[13px] font-bold">Margin %<input type="number" className="input mt-1" value={calc.margin} onChange={(e) => setCalc({ ...calc, margin: e.target.value })} /></label>
            </>
          )}
          {calc.kind === 'proportions' && (
            <>
              <label className="text-[13px] font-bold">Group 1 %<input type="number" className="input mt-1" value={calc.p1} onChange={(e) => setCalc({ ...calc, p1: e.target.value })} /></label>
              <label className="text-[13px] font-bold">Group 2 %<input type="number" className="input mt-1" value={calc.p2} onChange={(e) => setCalc({ ...calc, p2: e.target.value })} /></label>
            </>
          )}
          {calc.kind === 'means' && (
            <>
              <label className="text-[13px] font-bold">Difference Δ<input type="number" className="input mt-1" value={calc.delta} onChange={(e) => setCalc({ ...calc, delta: e.target.value })} /></label>
              <label className="text-[13px] font-bold">SD σ<input type="number" className="input mt-1" value={calc.sd} onChange={(e) => setCalc({ ...calc, sd: e.target.value })} /></label>
            </>
          )}
          {calc.kind === 'correlation' && (
            <label className="text-[13px] font-bold">Expected r<input type="number" step="0.05" className="input mt-1" value={calc.r} onChange={(e) => setCalc({ ...calc, r: e.target.value })} /></label>
          )}
          {calc.kind === 'diagnostic' && (<>
            <label className="text-[13px] font-bold">Sensitivity %<input type="number" className="input mt-1" value={calc.sens} onChange={(e) => setCalc({ ...calc, sens: e.target.value })} /></label>
            <label className="text-[13px] font-bold">Prevalence %<input type="number" className="input mt-1" value={calc.prev} onChange={(e) => setCalc({ ...calc, prev: e.target.value })} /></label>
          </>)}
          {calc.kind === 'cluster' && (<>
            <label className="text-[13px] font-bold">Expected %<input type="number" className="input mt-1" value={calc.p} onChange={(e) => setCalc({ ...calc, p: e.target.value })} /></label>
            <label className="text-[13px] font-bold">Cluster size<input type="number" className="input mt-1" value={calc.clusterSize} onChange={(e) => setCalc({ ...calc, clusterSize: e.target.value })} /></label>
            <label className="text-[13px] font-bold">ICC<input type="number" step="0.01" className="input mt-1" value={calc.icc} onChange={(e) => setCalc({ ...calc, icc: e.target.value })} /></label>
          </>)}
          {calc.kind === 'noninferiority' && (<>
            <label className="text-[13px] font-bold">Control %<input type="number" className="input mt-1" value={calc.p1} onChange={(e) => setCalc({ ...calc, p1: e.target.value })} /></label>
            <label className="text-[13px] font-bold">NI margin %<input type="number" className="input mt-1" value={calc.marginNI} onChange={(e) => setCalc({ ...calc, marginNI: e.target.value })} /></label>
          </>)}
          {calc.kind === 'survival' && (<>
            <label className="text-[13px] font-bold">Hazard ratio<input type="number" step="0.05" className="input mt-1" value={calc.hr} onChange={(e) => setCalc({ ...calc, hr: e.target.value })} /></label>
            <label className="text-[13px] font-bold">Event prob. %<input type="number" className="input mt-1" value={calc.eventProb} onChange={(e) => setCalc({ ...calc, eventProb: e.target.value })} /></label>
          </>)}
          <label className="text-[13px] font-bold">Dropout %<input type="number" className="input mt-1" value={calc.dropout} onChange={(e) => setCalc({ ...calc, dropout: e.target.value })} /></label>
        </div>
        <div className="flex items-center gap-3">
          <p className="text-lg font-extrabold text-brand-800">{calcResult().headline}</p>
          {onUse
            ? <button type="button" className="btn-soft px-3 text-sm" onClick={() => onUse(calcResult().text)}>Insert into proposal</button>
            : <CopyButton text={calcResult().text} />}
        </div>
        {(onUse ? saved : calcResult().text) && <p className="muted text-sm font-semibold">{onUse ? saved : calcResult().text}</p>}
    </section>
  );
}
