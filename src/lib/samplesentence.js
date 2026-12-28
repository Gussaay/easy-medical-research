// The result of the sample size calculator, as a headline and as the sentence for the methods.
// Every calculator adds the people who will be lost. Pure, tested.
import { sampleSizePrevalence, sampleSizeTwoMeans, sampleSizeTwoProportions } from './proposal.js';
import { clusterSurvey, clusterTwoArm, sampleCorrelation, sampleDiagnostic, sampleNonInferiority, sampleSurvival, steppedWedge, withLoss } from './samplesize2.js';

const n1 = (x) => Number(x).toLocaleString('en');

/** calc: { kind, dropout, ... } with percentages as typed. units: what a cluster is, in the plural. */
export function sampleSentence(calc, units = 'clusters', { trial = true } = {}) {
  // Where nobody is allocated, people are compared in groups and not in arms.
  const arm = trial ? 'arm' : 'group';
  // A cluster that is one person holds that person's consultations.
  const people = /\b(?:workers?|nurses?|doctors?|midwives|staff|providers?)\b/i.test(units) && !/\bcent|\bfacilit|\bhospital|\bclinic/i.test(units) ? 'consultations' : 'participants';
  const dropout = Number(calc.dropout ?? 0) / 100;
  const loss = `${Number(calc.dropout) || 0}%`;
  const pct = (x) => Number(x) / 100;
  const means = calc.measure === 'means';
  const invalid = {text:'',headline:'Enter valid sample-size assumptions.'};
  const value = key => calc[key] === '' || calc[key] == null ? NaN : Number(calc[key]);
  const percent = key => value(key)>0 && value(key)<100;
  const props = () => percent('p1') && percent('p2') && value('p1')!==value('p2');
  const meanInputs = () => Number.isFinite(value('delta')) && value('delta')!==0 && value('sd')>0 && Number.isFinite(value('sd'));
  const clusters = () => Number.isInteger(value('clusterSize')) && value('clusterSize')>=1 && value('icc')>=0 && value('icc')<1;
  if(!Number.isFinite(dropout) || dropout<0 || dropout>=1 ||
    (calc.kind==='proportions' && !props()) ||
    (calc.kind==='means' && !meanInputs()) ||
    (calc.kind==='correlation' && !(Math.abs(value('r'))>0 && Math.abs(value('r'))<1)) ||
    (calc.kind==='diagnostic' && !(percent('sens') && percent('prev'))) ||
    (['cluster','cluster2','stepped'].includes(calc.kind) && !clusters()) ||
    (['cluster2','stepped'].includes(calc.kind) && !(means ? meanInputs() : props())) ||
    (calc.kind==='stepped' && !(Number.isInteger(value('steps')) && value('steps')>=2)) ||
    (calc.kind==='noninferiority' && !(percent('p1') && value('marginNI')>0 && value('marginNI')<value('p1'))) ||
    (calc.kind==='survival' && !(Number.isFinite(value('hr')) && value('hr')>0 && value('hr')!==1 && percent('eventProb')))) return invalid;
  switch (calc.kind) {
    case 'prevalence': {
      const r = sampleSizePrevalence({ p: pct(calc.p), margin: pct(calc.margin), dropout, population: calc.population || 0 });
      if (!r || r.impossible) return { text: '', headline: r?.impossible ? 'Recruitment exceeds the fixed population; revise assumptions.' : 'Enter valid prevalence, margin, population and loss.' };
      return { text: `Sample size: ${r.n} participants (${r.withDropout} allowing ${loss} non-response). ${r.formula}, 95% confidence; expected precision, not guaranteed.${r.flag ? ' Small/extreme expected counts or boundary overlap: use Wilson/exact planning before finalising.' : ''}`, headline: `${r.withDropout} participants` };
    }
    case 'proportions': {
      const r = sampleSizeTwoProportions({ p1: pct(calc.p1), p2: pct(calc.p2), dropout });
      return { text: `Sample size: ${r.perGroup} per group, ${r.total} total (${r.withDropout} allowing ${loss} dropout). ${r.formula}.`, headline: `${r.withDropout} total (${r.perGroup}/group)` };
    }
    case 'correlation': {
      const n = sampleCorrelation(Number(calc.r)); const all = withLoss(n, dropout);
      return { text: `Sample size: ${n} participants to detect correlation r = ${calc.r} (80% power, α = 0.05), ${all} allowing ${loss} dropout.`, headline: `${all} participants` };
    }
    case 'diagnostic': {
      const n = sampleDiagnostic({ sensitivity: pct(calc.sens), prevalence: pct(calc.prev) }); const all = withLoss(n, dropout);
      return { text: `Sample size: ${n} participants for sensitivity ${calc.sens}% ±10% at prevalence ${calc.prev}% (Buderer), ${all} allowing ${loss} dropout.`, headline: `${all} participants` };
    }
    case 'cluster': {
      const base = sampleSizePrevalence({ p: pct(calc.p), margin: pct(calc.margin), dropout: 0 });
      if (!base) return { text: '', headline: 'Enter a valid expected prevalence and margin.' };
      const r = clusterSurvey({ n: base.n, clusterSize: Number(calc.clusterSize), icc: Number(calc.icc), dropout });
      return { text: `Sample size: ${r.withDropout} participants in ${r.clusters} ${units}, allowing ${loss} non-response (${r.n} before it; ${base.n} for a simple random sample at ${calc.p}% ±${calc.margin}%, design effect ${r.deff.toFixed(2)}, cluster size ${calc.clusterSize}, ICC ${calc.icc}).`, headline: `${r.withDropout} in ${r.clusters} ${units}` };
    }
    case 'cluster2': {
      const one = means ? sampleSizeTwoMeans({ delta: Number(calc.delta), sd: Number(calc.sd) }) : sampleSizeTwoProportions({ p1: pct(calc.p1), p2: pct(calc.p2) });
      const r = clusterTwoArm({ perArm: one.perGroup, clusterSize: Number(calc.clusterSize), icc: Number(calc.icc), dropout });
      const finds = means ? `a difference of ${calc.delta} (standard deviation ${calc.sd})` : `a change from ${calc.p1}% to ${calc.p2}%`;
      return {
        text: `Sample size: ${r.clustersPerArm} ${units} per ${arm} (${r.clusters} ${units}) with ${calc.clusterSize} ${people} in each, ${n1(r.total)} ${people} in all. This approximation targets ${finds} with 80% power at a two-sided 5% level. ${one.perGroup} ${people} per ${arm} would be needed if ${trial ? 'people were allocated one by one' : people === 'participants' ? 'every person were independent of the others' : 'every consultation were independent of the others'}; an intracluster correlation of ${calc.icc} gives a design effect of 1 + (${calc.clusterSize} - 1) x ${calc.icc} = ${r.deff.toFixed(2)}, which raises this to ${r.people} per ${arm}, and ${loss} loss is added. Verify power using a design-specific method, especially with few or unequal clusters.`,
        headline: `${r.clustersPerArm} ${units} per ${arm}, ${n1(r.total)} ${people}`,
      };
    }
    case 'stepped': {
      const p = (pct(calc.p1) + pct(calc.p2)) / 2;
      const r = steppedWedge({ difference: means ? Number(calc.delta) : pct(calc.p1) - pct(calc.p2), variance: means ? Number(calc.sd) ** 2 : p * (1 - p), clusterSize: Number(calc.clusterSize), icc: Number(calc.icc), steps: Number(calc.steps), dropout });
      if (!r) return { text: '', headline: 'Too many clusters: check the numbers' };
      const finds = means ? `a difference of ${calc.delta} (standard deviation ${calc.sd})` : `a change from ${calc.p1}% to ${calc.p2}%`;
      return {
        text: `Sample size: ${r.clusters} ${units}, ${r.perStep} starting at each of ${r.steps} steps, with ${calc.clusterSize} participants measured in each of them in each of ${r.periods} periods, ${n1(r.total)} participants in all. This approximation targets ${finds} with 80% power at a two-sided 5% level, with an intracluster correlation of ${calc.icc} and ${loss} loss (Hussey and Hughes method, new participants in each period).`,
        headline: `${r.clusters} ${units}, ${n1(r.total)} participants`,
      };
    }
    case 'noninferiority': {
      const per = sampleNonInferiority({ pControl: pct(calc.p1), margin: pct(calc.marginNI) }); const all = 2*withLoss(per, dropout);
      return { text: `Sample size: ${per} per group, ${per * 2} total (${all} allowing ${loss} dropout) for non-inferiority margin ${calc.marginNI}% (one-sided α = 0.025, 80% power).`, headline: `${all} total (${per}/group)` };
    }
    case 'survival': {
      const r = sampleSurvival({ hazardRatio: Number(calc.hr), eventProbability: pct(calc.eventProb) }); const all = withLoss(r.n, dropout);
      return { text: `Sample size: ${r.n} participants (${all} allowing ${loss} dropout), to see ${r.events} events at ${calc.eventProb}% event probability (HR ${calc.hr}, Freedman).`, headline: `${all} participants, ${r.events} events` };
    }
    default: {
      const r = sampleSizeTwoMeans({ delta: Number(calc.delta), sd: Number(calc.sd), dropout });
      return { text: `Sample size: ${r.perGroup} per group, ${r.total} total (${r.withDropout} allowing ${loss} dropout). ${r.formula}.`, headline: `${r.withDropout} total (${r.perGroup}/group)` };
    }
  }
}

const UNIT = '(?:clusters?|cent(?:re|er)s?|hospitals?|wards?|clinics?|facilities|facility|schools?|villages?|units?|participants?|children|patients?|people|women|mothers|infants?|newborns?|workers?|nurses|doctors|students|households|interviews|observations|consultations|visits|records|per (?:arm|group)|total|in all)';
/** The numbers of a sample size paragraph, short enough for a summary: its sentence that gives the final count. */
export function sampleHeadline(text) {
  const t = String(text || '').replace(/^\s*Sample size:\s*/i, '').replace(/\s+/g, ' ').trim();
  if (!t) return '';
  // "45% vs. 60%" and "approx. 37" do not end a sentence.
  const all = t.replace(/\b(vs|approx|e\.g|i\.e|cf|no|ca|resp|al)\.\s+/gi, '$1.\u0001').split(/(?<=[.!?])\s+(?=[A-Z0-9])/).map((x) => x.replace(/\u0001/g, ' '));
  const score = (s) => (s.match(new RegExp(`\\d[\\d,]*\\s+(?:[a-z-]+\\s+){0,3}${UNIT}\\b`, 'gi')) || []).length
    + (/\b(in all|in total|total|will be (?:enrolled|recruited|included|needed)|allowing)\b/i.test(s) ? 1 : 0) + (/\b(cent(?:re|er)s|clusters|per arm|per group)\b/i.test(s) && /\d/.test(s) ? 0.5 : 0);
  const best = all.map((s, i) => ({ s, k: score(s) + i * 0.01 })).filter((x) => x.k >= 1).sort((a, b) => b.k - a.k)[0]?.s || all.find((s) => /\d/.test(s)) || all[0];
  const whole = best.replace(/\s*\.$/, '');
  if (whole.length <= 140 && /^[A-Z0-9]/.test(whole)) return whole;
  // Too long for a table cell: its counts alone, each with what it counts.
  const counts = [...whole.matchAll(new RegExp(`(?<![\\d.]|\\d,|[=x×%] ?)\\b(\\d[\\d,]*)\\s+((?:[a-z-]+\\s+){0,3}?${UNIT})(\\s*\\(\\d[^()]{0,40}\\))?`, 'gi'))]
    .filter((m) => !/^\s*(?:in|per|from|at|for) each\b/i.test(whole.slice(m.index + m[0].length)))
    .map((m) => m[0].replace(/\s+/g, ' ').trim());
  const said = [...new Set(counts)].slice(0, 4).join(', ');
  return said || `${whole.slice(0, 140).replace(/\s+\S*$/, '')}…`;
}
