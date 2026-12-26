// Manuscript consistency checker (Trinka/Paperpal idea) — rule-based,
// offline. Pure — tested.

export const US_UK = [
  ['randomized', 'randomised'], ['organized', 'organised'], ['behavior', 'behaviour'],
  ['center', 'centre'], ['labor', 'labour'], ['utilize', 'utilise'],
  ['analyzed', 'analysed'], ['program', 'programme'], ['fetus', 'foetus'],
  ['anemia', 'anaemia'], ['diarrhea', 'diarrhoea'], ['edema', 'oedema'],
  ['pediatric', 'paediatric'], ['estrogen', 'oestrogen'], ['leukemia', 'leukaemia'],
];

export function consistencyCheck(text) {
  const issues = [];
  const lower = ` ${text.toLowerCase()} `;
  const count = (word) => (lower.match(new RegExp(`\\b${word}\\b`, 'g')) || []).length;

  for (const [us, uk] of US_UK) {
    const a = count(us);
    const b = count(uk);
    if (a && b) {
      issues.push({
        type: 'spelling',
        detail: `Mixed spelling: "${us}" ×${a} and "${uk}" ×${b} — pick one system.`,
      });
    }
  }

  // Abbreviations used before definition: ALL-CAPS tokens 2-6 letters
  const abbrevs = new Map();
  const tokens = text.match(/\b[A-Z][A-Z0-9]{1,5}\b/g) || [];
  for (const token of tokens) abbrevs.set(token, (abbrevs.get(token) || 0) + 1);
  for (const [abbr, times] of abbrevs) {
    if (['I', 'A'].includes(abbr)) continue;
    const defined = new RegExp(`\\(${abbr}\\)`).test(text);
    if (!defined && times >= 2) {
      issues.push({
        type: 'abbreviation',
        detail: `"${abbr}" used ${times} times but never defined in brackets at first use.`,
      });
    }
  }

  // P-value formats
  const pStyles = new Set();
  // A small p in one place and a capital P in another; "p-value" in a sentence is not a second style.
  // Each is said with the paper's own figure.
  for (const style of [/\bp\s*[<=>≤]\s*0?\.\d+/, /\bP\s*[<=>≤]\s*0?\.\d+/]) { const m = text.match(style); if (m) pStyles.add(m[0]); }
  if (pStyles.size > 1) {
    issues.push({ type: 'pvalue', detail: `P-values written more than one way: ${[...pStyles].join(', ')}.` });
  }
  if (/p\s*=\s*0\.000/i.test(text)) {
    issues.push({ type: 'pvalue', detail: '"p = 0.000" is impossible — write p < 0.001.' });
  }

  // Figure / Fig. / Table naming
  const figLong = (text.match(/\bFigure\s+\d/g) || []).length;
  const figShort = (text.match(/\bFig\.\s*\d/g) || []).length;
  if (figLong && figShort) {
    issues.push({ type: 'figure', detail: `Mixed "Figure" ×${figLong} and "Fig." ×${figShort}.` });
  }

  // Number style: percent formats
  const pctSymbol = (text.match(/\d\s*%/g) || []).length;
  const pctWord = (text.match(/\d\s+percent/gi) || []).length;
  if (pctSymbol && pctWord) {
    issues.push({ type: 'number', detail: `Mixed "%" ×${pctSymbol} and "percent" ×${pctWord}.` });
  }

  // Double spaces and spacing before punctuation
  if (/ {2,}/.test(text)) issues.push({ type: 'spacing', detail: 'Double spaces found.' });
  if (/\s+[.,;]/.test(text)) issues.push({ type: 'spacing', detail: 'Space before punctuation found.' });

  return issues;
}
