import { useState } from 'react';
import { Calculator } from 'lucide-react';
import { CopyButton } from './ui.jsx';
import { sampleSentence } from '../lib/samplesentence.js';

// The sample size calculator: inside a proposal (onUse puts the sentence into it) and
// on its own page, where the sentence is copied.
export default function SampleSize({ saved = '', onUse = null, start = 'prevalence', measure = 'proportions', units = '', onUnits = null, randomised = true }) {
  // A cluster trial compares two groups of clusters; its cluster is a health centre, a ward or a school.
  const trial = start === 'cluster2' || start === 'stepped';
  const [calc, setCalc] = useState({ kind: start, p: 50, margin: 5, population: '', p1: 30, p2: 20, delta: 5, sd: 10, dropout: 10, r: 0.3, sens: 90, prev: 10, clusterSize: trial ? 10 : 20, icc: 0.05, steps: 4, measure, marginNI: 5, hr: 0.7, eventProb: 30 });

  // What one cluster is. A health worker seen many times is a cluster of consultations.
  const [name, setName] = useState(units);
  const calcResult = () => sampleSentence(calc, String(name).trim() || undefined, { trial: randomised });
  const field = (label, key, step) => <label key={key} className="text-[13px] font-bold">{label}<input type="number" step={step} className="input mt-1" value={calc[key]} onChange={(e) => setCalc({ ...calc, [key]: e.target.value })} /></label>;

  return (
      <section className="card space-y-3">
        <h3 className="flex items-center gap-2 font-extrabold">
          <Calculator size={18} className="text-brand-700" /> Sample size calculator
        </h3>
        <div className="flex flex-wrap gap-2">
          {[['prevalence', 'Prevalence'], ['proportions', 'Two proportions'], ['means', 'Two means'], ['correlation', 'Correlation'], ['diagnostic', 'Diagnostic accuracy'], ['cluster', 'Cluster survey'], ['cluster2', randomised ? 'Cluster trial, two arms' : 'Two groups of clusters'], ['stepped', 'Stepped-wedge trial'], ['noninferiority', 'Non-inferiority'], ['survival', 'Survival']].map(([id, label]) => (
            <button
              key={id}
              className={`chip ${calc.kind === id ? 'bg-brand-700 text-white' : 'bg-slate-100 text-slate-600'}`}
              onClick={() => setCalc({ ...calc, kind: id })}
            >
              {label}
            </button>
          ))}
        </div>
        {(calc.kind === 'cluster2' || calc.kind === 'stepped') && (
          <>
            <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="What is compared">
              {[['proportions', 'Two percentages'], ['means', 'Two means']].map(([id, label]) => <button key={id} type="button" role="radio" aria-checked={calc.measure === id} className={`chip ${calc.measure === id ? 'chip-on' : ''}`} onClick={() => setCalc({ ...calc, measure: id })}>{label}</button>)}
            </div>
            <label className="block text-[13px] font-bold">What one cluster is, in the plural<input className="input mt-1" value={name} placeholder="health centres, wards, health workers" onChange={(e) => { setName(e.target.value); onUnits?.(e.target.value); }} /></label>
            <p className="muted text-[13px] leading-5">The ICC says how alike people in one cluster are. Take it from a study like yours. It is often below 0.05 for what happens to patients, and 0.05 to 0.15 or more for what health workers do.</p>
          </>
        )}
        <div className="grid grid-cols-3 items-end gap-2">
          {calc.kind === 'prevalence' && (
            <>
              <label className="text-[13px] font-bold">Expected %<input type="number" className="input mt-1" value={calc.p} onChange={(e) => setCalc({ ...calc, p: e.target.value })} /></label>
              <label className="text-[13px] font-bold">Margin %<input type="number" className="input mt-1" value={calc.margin} onChange={(e) => setCalc({ ...calc, margin: e.target.value })} /></label>
              {field('Fixed population N (optional)', 'population', 1)}
              <p className="col-span-3 muted text-[13px]">Use N only for sampling without replacement from a fixed group (e.g., a closed register), not future admissions.</p>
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
          {calc.kind === 'cluster' && [field('Expected %', 'p'), field('Margin %', 'margin'), field('Cluster size', 'clusterSize'), field('ICC', 'icc', '0.01')]}
          {(calc.kind === 'cluster2' || calc.kind === 'stepped') && [
            ...(calc.measure === 'means' ? [field('Difference Δ', 'delta'), field('SD σ', 'sd')] : [field(randomised ? 'Without it %' : 'Group 1 %', 'p1'), field(randomised ? 'With it %' : 'Group 2 %', 'p2')]),
            field(calc.kind === 'stepped' ? 'People in each, each period' : /worker|nurse|doctor|staff/i.test(name) ? 'Consultations of each' : 'People in each cluster', 'clusterSize'), field('ICC', 'icc', '0.01'),
            ...(calc.kind === 'stepped' ? [field('Steps', 'steps')] : []),
          ]}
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
            ? <button type="button" className="btn-soft px-3 text-sm" disabled={!calcResult().text} onClick={() => onUse(calcResult().text)}>Insert into proposal</button>
            : calcResult().text && <CopyButton text={calcResult().text} />}
        </div>
        {(onUse ? saved : calcResult().text) && <p className="muted text-sm font-semibold">{onUse ? saved : calcResult().text}</p>}
    </section>
  );
}
