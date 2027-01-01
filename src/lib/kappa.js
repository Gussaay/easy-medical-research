// Unweighted Cohen agreement on complete paired nominal ratings.
// Delta method on multinomial cell proportions; normal CI is approximate.
export function kappaLabel(k) {
  if (k == null || !Number.isFinite(k)) return '';
  if (k < 0) return 'Poor (worse than chance)';
  if (k <= 0.2) return 'Slight';
  if (k <= 0.4) return 'Fair';
  if (k <= 0.6) return 'Moderate';
  if (k <= 0.8) return 'Substantial';
  return 'Almost perfect';
}
const valid = v => v !== null && v !== undefined && !(typeof v === 'string' && !v.trim()) && !(typeof v === 'number' && !Number.isFinite(v));
export function pairedKappa(pairs) {
  const complete = pairs.filter(({ a,b }) => valid(a) && valid(b));
  const n = complete.length;
  if (!n) return null;
  const omitted = pairs.length - n;
  const cats = [...new Set(complete.flatMap(p => [p.a,p.b]))];
  const index = new Map(cats.map((c,i)=>[c,i]));
  const p = cats.map(()=>cats.map(()=>0));
  for(const {a,b} of complete) p[index.get(a)][index.get(b)] += 1/n;
  const row = p.map(r=>r.reduce((s,v)=>s+v,0));
  const col = p.map((_,j)=>p.reduce((s,r)=>s+r[j],0));
  const po = p.reduce((s,r,i)=>s+r[i],0);
  const pe = row.reduce((s,v,i)=>s+v*col[i],0);
  if (pe >= 1 - 1e-12) return { n, omitted, po, pe, kappa:null, se:null, low:null, high:null, label:'Not defined: every decision was the same' };
  const kappa = (po-pe)/(1-pe);
  let m1=0, m2=0;
  for(let i=0;i<cats.length;i++) for(let j=0;j<cats.length;j++) {
    const g = Number(i===j)/(1-pe) + (po-1)*(row[j]+col[i])/(1-pe)**2;
    m1 += p[i][j]*g; m2 += p[i][j]*g*g;
  }
  const se = Math.sqrt(Math.max(0,m2-m1*m1)/n);
  return {n,omitted,po,pe,kappa,se,low:Math.max(-1,kappa-1.96*se),high:Math.min(1,kappa+1.96*se),label:kappaLabel(kappa)};
}
