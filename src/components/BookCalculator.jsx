import { useState } from 'react';
import { teachingCalculation } from '../lib/interactiveBook.js';

const calculationConfig={
  prevalence:{title:'Prevalence precision (normal-approximation illustration)',labels:['Expected prevalence (%)','Target half-width (percentage points)'],defaults:[20,5],source:'Section 3.4'},
  risk:{title:'Compare outcome risks in a 2×2 table',labels:['Exposed: outcomes','Exposed: no outcome','Unexposed: outcomes','Unexposed: no outcome'],defaults:[30,70,34,266],source:'Section 5.7'},
  diagnostic:{title:'Diagnostic test accuracy',labels:['True positive','False positive','False negative','True negative'],defaults:[25,10,5,60],source:'Section 6.1'},
  transfers:{title:'What-if transfer outcomes (synthetic training project)',labels:['Referred transfer deaths assumed (0–12)','Inborn transfer deaths assumed (0–8)'],defaults:[0,0],source:'Workshop 6'}
};
const percent=x=>x==null?'Undefined':(x*100).toFixed(1)+'%';
const ratio=x=>x==null?'Undefined':x.toFixed(2);
export function BookCalculator({kind,initialValues}){
  const config=calculationConfig[kind], [v,setV]=useState(initialValues || config.defaults);
  const r=teachingCalculation(kind,v);
  return <aside className="mt-5 rounded-xl border-2 border-[#123567] p-3 space-y-3" aria-label="Interactive teaching aid">
    <p className="text-xs font-bold uppercase">Optional interactive teaching aid · {config.source}</p><h3 className="text-lg font-bold">{config.title}</h3>
    <p className="text-sm">Illustrative calculations only, separate from the printed book. Do not enter identifiable patient information.</p>
    <div className="grid sm:grid-cols-2 gap-2">{config.labels.map((label,i)=><label className="text-sm font-semibold" key={label}>{label}<input aria-label={label} type="number" min={0} step={kind==='prevalence'?'any':1} max={kind==='transfers'?(i===0?12:8):undefined} className="input w-full mt-1" value={v[i]} onChange={e=>setV(x=>x.map((n,j)=>j===i?e.target.value:n))}/></label>)}</div>
    <div className="ux-book-result rounded-lg p-3 font-semibold text-sm" role="status">{!r?'Enter valid values.':kind==='prevalence'?<>Approximate n = {r.n}. {r.flag?'Warning: small/extreme expected counts or boundary overlap; use Wilson/exact planning.':'Expected margin only; not a guaranteed confidence interval width.'}</>:kind==='risk'?<>Risk (exposed): {percent(r.r1)} · Risk (unexposed): {percent(r.r0)}<br/>Risk difference: {r.rd==null?'Undefined':(100*r.rd).toFixed(1)} percentage points; risk ratio: {ratio(r.rr)}; odds ratio: {ratio(r.or)}. These are descriptive point estimates, not causal effects; report confidence intervals in formal analysis.</>:kind==='diagnostic'?<>Sensitivity {percent(r.sensitivity)} · Specificity {percent(r.specificity)}<br/>PPV {percent(r.ppv)} · NPV {percent(r.npv)}. Predictive values depend on prevalence.</>:<>Assumed risk difference {r.rd.toFixed(1)} percentage points. Extreme bounds 13.1–26.5 points. This is a sensitivity scenario, not a confidence interval, and later vital status after transfer remains unknown.{initialValues?' These assumptions do not change the observed in-unit-death endpoint.':''}</>}</div>
  </aside>;
}
export default BookCalculator;
