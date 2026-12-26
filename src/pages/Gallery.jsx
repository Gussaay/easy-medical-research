import { useState } from 'react';
import { Download, X } from 'lucide-react';
import { Page } from '../components/ui.jsx';
import { saveToDevice } from '../lib/saveFile.js';

// Original educational infographics (our own design and wording),
// rendered as SVG so they stay crisp and downloadable.
const CARDS = [
  {
    id: 'mean-median',
    title: 'Mean ± SD or Median (IQR)?',
    subtitle: 'Summarising continuous data',
    left: { head: 'Mean ± SD', body: 'For roughly symmetric data.', example: 'Age = 45.2 ± 8.1 years' },
    right: { head: 'Median (IQR)', body: 'For skewed data or outliers.', example: 'Stay = 6 (4–10) days' },
    steps: ['Look at the distribution (histogram)', 'Check outliers and sample size', 'Never decide by one normality test'],
    remember: 'The wrong summary misrepresents your data.',
    curve: 'both',
  },
  {
    id: 'pvalue',
    title: 'What a p-value really means',
    subtitle: 'And what it does not',
    left: { head: 'It is', body: 'Probability of data this extreme if no effect existed.', example: 'p = 0.03 → 3% under the null' },
    right: { head: 'It is not', body: 'The probability your result is true, or its importance.', example: 'Small p ≠ big effect' },
    steps: ['Always report the effect size', 'Always add a 95% confidence interval', 'p = 0.000 is impossible — write p < 0.001'],
    remember: 'Significance is not importance.',
    curve: 'tail',
  },
  {
    id: 'ci',
    title: 'Reading a 95% confidence interval',
    subtitle: 'Precision at a glance',
    left: { head: 'Narrow CI', body: 'Precise estimate; larger sample.', example: 'RR 0.80 (0.72–0.89)' },
    right: { head: 'Wide CI', body: 'Imprecise; compatible with benefit and harm.', example: 'RR 0.80 (0.40–1.60)' },
    steps: ['Does it cross the null (1 or 0)?', 'Does it include a clinically important effect?', 'Width tells you the precision'],
    remember: 'The interval matters more than the p-value.',
    curve: 'forest',
  },
  {
    id: 'or-rr',
    title: 'Odds ratio vs risk ratio',
    subtitle: 'Choosing the right measure',
    left: { head: 'Risk ratio', body: 'Cohort studies and trials. Directly interpretable.', example: 'Risk 10% → 5%: RR = 0.5' },
    right: { head: 'Odds ratio', body: 'Case-control studies; logistic regression.', example: 'Exaggerates when outcome is common' },
    steps: ['Know your study design first', 'Common outcome → OR overstates', 'Report absolute risks too'],
    remember: 'Design decides the measure.',
    curve: 'bars',
  },
  {
    id: 'sens-spec',
    title: 'Sensitivity vs specificity',
    subtitle: 'Diagnostic test accuracy',
    left: { head: 'Sensitivity', body: 'Of the truly ill, how many test positive.', example: 'High sensitivity → good rule-out' },
    right: { head: 'Specificity', body: 'Of the truly well, how many test negative.', example: 'High specificity → good rule-in' },
    steps: ['SnNOUT: sensitive, negative rules out', 'SpPIN: specific, positive rules in', 'Predictive values depend on prevalence'],
    remember: 'Accuracy without prevalence misleads.',
    curve: 'roc',
  },
  {
    id: 'bias',
    title: 'Three families of bias',
    subtitle: 'Where studies go wrong',
    left: { head: 'Selection bias', body: 'Who got in differs from who should.', example: 'Hospital controls ≠ community' },
    right: { head: 'Information bias', body: 'Measurement differs between groups.', example: 'Recall bias in case-control' },
    steps: ['Confounding: a third factor explains it', 'Design prevents more than analysis fixes', 'Name your biases in limitations'],
    remember: 'Bias is systematic — bigger n does not fix it.',
    curve: 'target',
  },
  {
    id: 'imrad',
    title: 'The IMRaD structure',
    subtitle: 'Anatomy of a paper',
    left: { head: 'Introduction + Methods', body: 'Why, then how — reproducible detail.', example: 'Question → design → analysis' },
    right: { head: 'Results + Discussion', body: 'What you found, then what it means.', example: 'No new results in discussion' },
    steps: ['Write Methods and Results first', 'Abstract last, structured', 'Tables tell the story alone'],
    remember: 'Each section answers one question.',
    curve: 'steps',
  },
  {
    id: 'samplesize',
    title: 'Sample size ingredients',
    subtitle: 'What the calculation needs',
    left: { head: 'Effect + variability', body: 'Expected difference and SD or proportions.', example: 'Smaller effect → larger n' },
    right: { head: 'α, power, dropout', body: 'Usually 0.05, 80–90%, plus losses.', example: 'Add 10% for non-response' },
    steps: ['Justify every input from literature', 'State the formula used', 'Ethics committees check this first'],
    remember: 'An unjustified n weakens the whole proposal.',
    curve: 'bars',
  },
];

function Curve({ kind, x, y, color }) {
  if (kind === 'both' || kind === 'tail') {
    return (
      <g transform={`translate(${x},${y})`}>
        <path d="M0,60 C20,60 30,5 55,5 C80,5 90,60 110,60" fill={color} opacity="0.25" stroke={color} strokeWidth="2.5" />
        <line x1="55" y1="5" x2="55" y2="60" stroke={color} strokeDasharray="4 3" />
      </g>
    );
  }
  if (kind === 'forest') {
    return (
      <g transform={`translate(${x},${y})`} stroke={color} strokeWidth="3">
        <line x1="55" y1="0" x2="55" y2="65" stroke="#94A3B8" strokeDasharray="4 3" />
        <line x1="25" y1="18" x2="70" y2="18" /><circle cx="45" cy="18" r="5" fill={color} />
        <line x1="10" y1="45" x2="100" y2="45" /><circle cx="45" cy="45" r="5" fill={color} />
      </g>
    );
  }
  if (kind === 'roc') {
    return (
      <g transform={`translate(${x},${y})`}>
        <rect x="0" y="0" width="100" height="65" fill="none" stroke="#CBD5E1" />
        <line x1="0" y1="65" x2="100" y2="0" stroke="#94A3B8" strokeDasharray="4 3" />
        <path d="M0,65 C25,20 60,5 100,0" fill="none" stroke={color} strokeWidth="3" />
      </g>
    );
  }
  if (kind === 'target') {
    return (
      <g transform={`translate(${x + 55},${y + 32})`}>
        {[30, 20, 10].map((r) => <circle key={r} r={r} fill="none" stroke={color} strokeWidth="2.5" opacity={0.4 + (30 - r) / 40} />)}
        <circle cx="14" cy="-10" r="4" fill="#DC2626" />
        <circle cx="18" cy="-6" r="4" fill="#DC2626" />
        <circle cx="10" cy="-14" r="4" fill="#DC2626" />
      </g>
    );
  }
  if (kind === 'steps') {
    return (
      <g transform={`translate(${x},${y})`}>
        {[0, 1, 2, 3].map((i) => (
          <rect key={i} x={i * 28} y={48 - i * 14} width="24" height={14 + i * 14} rx="3" fill={color} opacity={0.35 + i * 0.2} />
        ))}
      </g>
    );
  }
  return (
    <g transform={`translate(${x},${y})`}>
      {[18, 38, 58, 30, 48].map((h, i) => (
        <rect key={i} x={i * 23} y={65 - h} width="17" height={h} rx="3" fill={color} opacity={0.45 + i * 0.12} />
      ))}
    </g>
  );
}

function wrap(text, max) {
  const words = text.split(' ');
  const lines = [];
  let line = '';
  for (const word of words) {
    if ((line + ' ' + word).trim().length > max) { lines.push(line.trim()); line = word; }
    else line += ' ' + word;
  }
  if (line.trim()) lines.push(line.trim());
  return lines;
}

export function Infographic({ card, idSuffix = '' }) {
  const navy = '#12294A';
  const teal = '#0E7490';
  return (
    <svg viewBox="0 0 640 760" className="w-full rounded-3xl" role="img"
      aria-label={card.title} id={`infographic-${card.id}${idSuffix}`}>
      <rect width="640" height="760" fill="#F7F3EA" />
      <rect width="640" height="14" fill="#C99A22" />
      <text x="36" y="58" fontSize="17" fontWeight="800" fill={teal} letterSpacing="2">EASY MEDICAL RESEARCH</text>
      <text x="604" y="58" fontSize="14" fill="#64748B" textAnchor="end">Learn · Apply · Publish</text>
      {wrap(card.title, 30).map((line, i) => (
        <text key={i} x="36" y={108 + i * 40} fontSize="36" fontWeight="800" fill={navy}>{line}</text>
      ))}
      <rect x="36" y="150" width="180" height="6" rx="3" fill="#C99A22" />
      <text x="36" y="188" fontSize="19" fill="#475569">{card.subtitle}</text>

      {[['left', 36, navy], ['right', 332, teal]].map(([side, x, color]) => (
        <g key={side}>
          <rect x={x} y="215" width="272" height="235" rx="18" fill="#FFFFFF" />
          <rect x={x + 18} y="233" width={card[side].head.length * 11 + 28} height="36" rx="18" fill={color} />
          <text x={x + 32} y="257" fontSize="19" fontWeight="800" fill="#FFFFFF">{card[side].head}</text>
          {wrap(card[side].body, 30).map((line, i) => (
            <text key={i} x={x + 18} y={298 + i * 23} fontSize="17" fill="#334155">{line}</text>
          ))}
          <Curve kind={card.curve} x={x + 78} y={345} color={color} />
          <rect x={x + 18} y="415" width="236" height="24" rx="8" fill="#EFF6FF" />
          <text x={x + 28} y="432" fontSize="14.5" fontWeight="700" fill={navy}>{card[side].example}</text>
        </g>
      ))}

      <text x="36" y="505" fontSize="24" fontWeight="800" fill={navy}>How do you decide?</text>
      {card.steps.map((step, i) => (
        <g key={i}>
          <circle cx={58 + i * 205} cy="545" r="17" fill={['#24497A', '#0E7490', '#7A4A8C'][i]} />
          <text x={58 + i * 205} y="552" fontSize="18" fontWeight="800" fill="#FFFFFF" textAnchor="middle">{i + 1}</text>
          {wrap(step, 22).map((line, j) => (
            <text key={j} x={36 + i * 205} y={590 + j * 21} fontSize="15.5" fontWeight="600" fill="#334155">{line}</text>
          ))}
        </g>
      ))}

      <rect x="36" y="660" width="568" height="58" rx="14" fill="#FEF2F2" />
      <text x="58" y="696" fontSize="22" fontWeight="800" fill="#DC2626">!</text>
      <text x="84" y="696" fontSize="17" fontWeight="700" fill="#991B1B">
        Remember: {card.remember}
      </text>
      <text x="36" y="742" fontSize="13.5" fill="#64748B">
        Easy Medical Research · original teaching card · free to share with attribution
      </text>
    </svg>
  );
}

export default function Gallery() {
  const [open, setOpen] = useState(null);

  const download = async (card) => {
    const node = document.getElementById(`infographic-${card.id}-full`);
    if (!node) return;
    const svg = new XMLSerializer().serializeToString(node);
    await saveToDevice(new Blob([svg], { type: 'image/svg+xml' }), `${card.id}.svg`);
  };

  return (
    <Page title="Illustration gallery" subtitle="Research concepts as shareable teaching cards">
      <div className="grid grid-cols-2 gap-3">
        {CARDS.map((card) => (
          <button key={card.id} className="text-start" onClick={() => setOpen(card)}>
            <Infographic card={card} />
            <p className="mt-1.5 px-1 text-sm font-extrabold leading-snug">{card.title}</p>
          </button>
        ))}
      </div>

      {open && (
        <div className="fixed inset-0 z-40 overflow-y-auto bg-black/70 p-4" onClick={() => setOpen(null)}>
          <div className="mx-auto max-w-lg" onClick={(e) => e.stopPropagation()}>
            <div className="mb-3 flex items-center justify-between">
              <p className="font-extrabold text-white">{open.title}</p>
              <button className="btn-ghost bg-white" onClick={() => setOpen(null)} aria-label="Close">
                <X size={18} />
              </button>
            </div>
            <Infographic card={open} idSuffix="-full" />
            <button className="btn-primary mt-3 w-full" onClick={() => download(open)}>
              <Download size={17} /> Download card (SVG)
            </button>
            <p className="mt-2 text-center text-[13px] font-semibold text-white/80">
              Original Easy Medical Research design — share freely with attribution.
            </p>
          </div>
        </div>
      )}
    </Page>
  );
}
