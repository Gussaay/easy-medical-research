// Evidence map for a yes-or-no question (waiting list, Dec 2026): the papers
// the AI read, set out in three columns by what each one found. It uses the
// same per-paper verdicts as the consensus meter, and each paper shows the
// sentence from its own abstract, so the reader checks the AI's reading.

import { closestSentence } from './sentenceSplit.js';
import { designGrade, kindInfo } from './answers.js';

export const COLUMNS = [
  { id: 'supported', verdicts: ['yes'], en: 'Supported', ar: 'مدعوم', hint: ['Papers that answer yes', 'أوراق تجيب بنعم'] },
  { id: 'contested', verdicts: ['no', 'mixed'], en: 'Contested', ar: 'مختلف عليه', hint: ['Papers that answer no, or find mixed results', 'أوراق تجيب بلا أو بنتائج متباينة'] },
  { id: 'open', verdicts: ['possibly', 'unclear'], en: 'Open', ar: 'غير محسوم', hint: ['Papers that only suggest it, or do not answer it', 'أوراق تشير إليه فقط أو لا تجيب عنه'] },
];

/** The overall state of the question from the papers read. */
export function mapState(columns) {
  const yes = columns.supported.length;
  const against = columns.contested.length;
  if (yes >= 2 && against === 0) return 'supported';
  if (yes >= 1 && against >= 1) return 'contested';
  if (against >= 2 && yes === 0) return 'against';
  return 'open';
}

export const STATE_TEXT = {
  supported: ['The papers read support it, with none against.', 'الأوراق المقروءة تدعمه، ولا ورقة ضده.'],
  contested: ['The papers read disagree. Look at the designs before deciding.', 'الأوراق المقروءة مختلفة. انظر في التصاميم قبل أن تقرر.'],
  against: ['The papers read do not support it.', 'الأوراق المقروءة لا تدعمه.'],
  open: ['Still open: too few papers give a clear answer.', 'غير محسوم: أوراق قليلة تعطي إجابة واضحة.'],
};

/**
 * findings: the parsed per-paper verdicts ({ index: { verdict, finding } });
 * read: the papers the AI read, in the same order. Papers in each column are
 * ordered by design grade, strongest first.
 */
export function evidenceMap({ question = '', findings = {}, read = [] }) {
  const columns = { supported: [], contested: [], open: [] };
  read.forEach((paper, i) => {
    const f = findings[i];
    if (!f) return;
    const col = COLUMNS.find((c) => c.verdicts.includes(f.verdict));
    if (!col) return;
    columns[col.id].push({
      paper,
      verdict: f.verdict,
      finding: f.finding,
      grade: designGrade(paper),
      level: kindInfo(paper.kind).level,
      quote: paper.abstract ? closestSentence(`${question} ${f.finding}`, paper.abstract) : '',
    });
  });
  for (const k of Object.keys(columns)) columns[k].sort((a, b) => a.level - b.level);
  return { columns, state: mapState(columns), total: Object.values(columns).reduce((n, c) => n + c.length, 0) };
}
