import { useMemo, useState } from 'react';
import { Page } from '../components/ui.jsx';
import { MCH_INDICATORS, growthZScores, interpretZ } from '../lib/growth.js';

// Child-health tools for MCH students and programme staff: WHO 2006
// z-scores and indicator definitions.
const LABELS = {
  weightForAge: 'Weight-for-age',
  lengthForAge: 'Length/height-for-age',
  weightForLength: 'Weight-for-length/height',
  bmiForAge: 'BMI-for-age',
  headForAge: 'Head circumference-for-age',
};

export default function ChildHealth() {
  const [sex, setSex] = useState('male');
  const [ageMonths, setAgeMonths] = useState('12');
  const [weightKg, setWeightKg] = useState('');
  const [lengthCm, setLengthCm] = useState('');
  const [headCm, setHeadCm] = useState('');
  const [muac, setMuac] = useState('');
  const [query, setQuery] = useState('');

  const scores = useMemo(() => growthZScores({
    sex,
    ageMonths: Number(ageMonths) || 0,
    weightKg: Number(weightKg) || null,
    lengthCm: Number(lengthCm) || null,
    headCm: Number(headCm) || null,
  }), [sex, ageMonths, weightKg, lengthCm, headCm]);

  const muacValue = Number(muac);
  const muacReading = muacValue > 0
    ? muacValue < 11.5
      ? '🔴 MUAC < 11.5 cm — severe acute malnutrition (6–59 months), refer/treat per protocol'
      : muacValue < 12.5
        ? '🟠 MUAC 11.5–12.4 cm — moderate acute malnutrition'
        : '🟢 MUAC ≥ 12.5 cm — normal'
    : '';

  const field = (label, value, set, step = 'any') => (
    <label className="block">
      <span className="muted text-[12px] font-bold">{label}</span>
      <input type="number" step={step} className="input mt-0.5" value={value}
        onChange={(e) => set(e.target.value)} />
    </label>
  );

  return (
    <Page title="Child health tools" subtitle="WHO growth z-scores · MCH indicators">
      <section className="card space-y-3">
        <h3 className="font-extrabold">Growth z-scores (WHO 2006, 0–5 years)</h3>
        <div className="flex gap-2">
          {[['male', 'Boy · ولد'], ['female', 'Girl · بنت']].map(([id, label]) => (
            <button key={id} className={`chip ${sex === id ? 'bg-brand-700 text-white' : 'bg-slate-100 text-slate-600'}`}
              onClick={() => setSex(id)}>
              {label}
            </button>
          ))}
        </div>
        <div className="grid grid-cols-2 gap-3">
          {field('Age (months)', ageMonths, setAgeMonths, '1')}
          {field('Weight (kg)', weightKg, setWeightKg)}
          {field('Length/height (cm)', lengthCm, setLengthCm)}
          {field('Head circumference (cm)', headCm, setHeadCm)}
          {field('MUAC (cm)', muac, setMuac)}
        </div>
        {Object.entries(scores).filter(([, z]) => z !== null && z !== undefined).map(([kind, z]) => (
          <p key={kind} className="flex items-center justify-between rounded-2xl bg-slate-50 p-3 text-sm font-semibold">
            <span>{LABELS[kind]}</span>
            <span className={z < -2 || z > 2 ? 'font-extrabold text-red-600' : 'font-extrabold text-green-700'}>
              z = {z.toFixed(2)} · {interpretZ(z, kind)}
            </span>
          </p>
        ))}
        {muacReading && <p className="rounded-2xl bg-slate-50 p-3 text-sm font-bold">{muacReading}</p>}
        <p className="muted text-[12px] leading-relaxed">
          Official WHO Child Growth Standards LMS tables, sampled monthly — for study and
          programme work; confirm clinical decisions against the full charts/protocol.
          Length is used under 24 months, height from 24 months.
        </p>
      </section>

      <section className="card space-y-2">
        <h3 className="font-extrabold">MCH indicator definitions</h3>
        <input className="input" value={query} onChange={(e) => setQuery(e.target.value)}
          placeholder="Search indicators (e.g. mortality, breastfeeding)…" />
        {MCH_INDICATORS
          .filter(([name, def]) => `${name} ${def}`.toLowerCase().includes(query.toLowerCase()))
          .map(([name, def]) => (
            <p key={name} className="border-b border-slate-100 py-2 text-sm">
              <b>{name}</b> — <span className="text-slate-600">{def}</span>
            </p>
          ))}
      </section>
    </Page>
  );
}
