// One supervisor round: every comment gets a decision, and the decisions become
// a tracked Word file plus the rows of the response letter.
//
// Nothing here writes prose. An edit arrives either from the person or from a
// proposal they accepted, and it is applied through the hash-gated write-back.
// A comment with no edit and no reason stays open, and a comment whose
// paragraph the engine refuses keeps the engine's reason.

import { applyEdits } from './apply.ts';
import type { AppliedChange, RefusedChange } from './apply.ts';
import type { WritebackManifest } from './manifest.ts';
import type { WordComment } from './comments.ts';
import { sha256Hex } from './sha256.ts';

export type Decision = {
  /** the revised paragraph, when the comment is being applied */
  newText?: string;
  /** why it is not applied, in the person's own words */
  reason?: string;
};

export type RoundOutcome = 'applied' | 'refused' | 'reason' | 'open';

export type RoundRow = {
  number: number;
  comment: WordComment;
  outcome: RoundOutcome;
  /** the paragraph as it will read once the change is accepted */
  newText: string | null;
  reason: string | null;
  /** refusal code from the write-back, when it refused */
  code: string | null;
  message: string | null;
};

export type RoundReceipt = {
  /** SHA-256 of the file as uploaded: the receipt the letter carries */
  before: string;
  /** SHA-256 of the delivered file, or null when nothing was written */
  after: string | null;
  comments: number;
  applied: number;
  refused: number;
  reasons: number;
  open: number;
};

export type RoundResult = {
  docx: Uint8Array | null;
  rows: RoundRow[];
  applied: AppliedChange[];
  refused: RefusedChange[];
  receipt: RoundReceipt;
};

const SAME_PARAGRAPH = 'ANOTHER_COMMENT_CHANGED_THIS_PARAGRAPH';

export const ROUND_MESSAGES: Record<string, string> = {
  [SAME_PARAGRAPH]: 'Another comment already changed this paragraph in this round, so this one was not applied. Apply it on its own after accepting the first.',
  NOT_IN_BODY: 'This comment is not anchored in the main text, so there is no paragraph here to revise.',
};

/**
 * Apply the decisions of one round.
 *
 * Two comments on the same paragraph cannot both be applied in one pass: each
 * edit replaces the whole paragraph, so the second would overwrite the first.
 * The first is applied and the second is reported, rather than one silently
 * winning.
 */
export function runRound(input: {
  docx: Uint8Array;
  manifest: WritebackManifest;
  comments: WordComment[];
  decisions: Record<string, Decision>;
  author?: string;
  now?: Date;
}): RoundResult {
  const {
    docx, manifest, comments, decisions,
  } = input;
  const edits: { paragraphId: string; newText: string }[] = [];
  const refused: RefusedChange[] = [];
  const rows: RoundRow[] = [];
  const claimed = new Map<string, string>();
  const refusedByParagraph = new Map<string, { code: string; message: string }>();

  for (const comment of comments) {
    const decision = decisions[comment.id] ?? {};
    const reason = String(decision.reason ?? '').trim();
    const newText = typeof decision.newText === 'string' ? decision.newText : '';
    const row: RoundRow = {
      number: rows.length + 1,
      comment,
      outcome: 'open',
      newText: null,
      reason: reason || null,
      code: null,
      message: null,
    };

    if (newText.trim()) {
      if (!comment.paragraphId) {
        row.outcome = 'refused';
        row.code = 'NOT_IN_BODY';
        row.message = ROUND_MESSAGES.NOT_IN_BODY;
      } else if (claimed.has(comment.paragraphId)) {
        row.outcome = 'refused';
        row.code = SAME_PARAGRAPH;
        row.message = ROUND_MESSAGES[SAME_PARAGRAPH];
      } else {
        claimed.set(comment.paragraphId, comment.id);
        edits.push({ paragraphId: comment.paragraphId, newText });
        row.newText = newText;
      }
    } else if (reason) {
      row.outcome = 'reason';
    }
    rows.push(row);
  }

  let out: Uint8Array | null = null;
  let applied: AppliedChange[] = [];
  if (edits.length) {
    const result = applyEdits({
      docx,
      manifest,
      edits,
      author: input.author,
      now: input.now,
    });
    applied = result.applied;
    refused.push(...result.refused);
    // A package whose every edit was refused is not a deliverable: the file the
    // person downloads must be one where something actually changed.
    out = applied.length ? result.docx : null;
    for (const refusal of result.refused) {
      refusedByParagraph.set(refusal.paragraphId, { code: refusal.code, message: refusal.message });
    }
  }

  const appliedByParagraph = new Map(applied.map((a) => [a.paragraphId, a]));
  for (const row of rows) {
    const paragraphId = row.comment.paragraphId;
    if (!paragraphId) continue;
    const done = appliedByParagraph.get(paragraphId);
    if (done && row.newText) {
      row.outcome = 'applied';
      row.newText = done.newText;
      continue;
    }
    const refusal = refusedByParagraph.get(paragraphId);
    if (refusal && row.outcome !== 'reason') {
      row.outcome = 'refused';
      row.code = refusal.code;
      row.message = refusal.message;
      row.newText = null;
    }
  }

  const count = (outcome: RoundOutcome): number => rows.filter((r) => r.outcome === outcome).length;
  return {
    docx: out,
    rows,
    applied,
    refused,
    receipt: {
      before: manifest.source.sha256,
      after: out ? sha256Hex(out) : null,
      comments: rows.length,
      applied: count('applied'),
      refused: count('refused'),
      reasons: count('reason'),
      open: count('open'),
    },
  };
}

// ---------------------------------------------------------------- proposals

/** Arabic-Indic and Persian digits to Latin, so numbers compare as numbers. */
function latinDigits(text: string): string {
  return String(text ?? '')
    .replace(/[\u0660-\u0669]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[\u06F0-\u06F9]/g, (d) => String(d.charCodeAt(0) - 0x06f0));
}

const NUMBER = /\d+(?:[.,]\d+)?%?/g;
const CITATION = /\bet al\b|\bdoi:|\bhttps?:\/\/|\b(?:19|20)\d{2}\b/gi;

function tokensOf(text: string): Set<string> {
  const latin = latinDigits(text).toLowerCase();
  const out = new Set<string>();
  for (const m of latin.match(NUMBER) ?? []) out.add(m.replace(',', '.'));
  for (const m of latin.match(CITATION) ?? []) out.add(m.replace(/\s+/g, ' ').trim());
  return out;
}

export type ProposalProblem = {
  code: string;
  message: string;
  /** block: never offer it. warn: offer it, but say what is new in it. */
  severity: 'block' | 'warn';
};

export type ProposalCheck = { ok: boolean; problems: ProposalProblem[] };

const PROPOSAL_MESSAGES: Record<string, string> = {
  EMPTY: 'The proposal came back empty.',
  UNCHANGED: 'The proposal leaves the paragraph as it is.',
  TOO_LONG: 'The proposal is much longer than the paragraph it replaces, so it is not a revision of this paragraph.',
  ADDS_NUMBER: 'The proposal adds a number that is in neither the paragraph nor the comment.',
  ADDS_CITATION: 'The proposal adds a reference or a year that is in neither the paragraph nor the comment.',
  NO_EDIT: 'This comment cannot be answered by editing the paragraph.',
};

/**
 * Guard a proposed edit before it is offered for applying.
 *
 * The one thing this round must never do is invent evidence: a revised
 * paragraph may not bring in a number, a year or a citation that the paragraph
 * or the comment does not already contain. A proposal that does is refused here,
 * with the reason, so the row asks the person instead.
 */
export function checkProposal(input: { original: string; proposed: string; comment: string }): ProposalCheck {
  const original = String(input.original ?? '');
  const proposed = String(input.proposed ?? '').trim();
  const comment = String(input.comment ?? '');
  const problems: ProposalProblem[] = [];
  const fail = (code: string, severity: ProposalProblem['severity'] = 'block'): void => {
    problems.push({ code, message: PROPOSAL_MESSAGES[code] ?? code, severity });
  };

  if (!proposed) fail('EMPTY');
  else if (/\bNO_EDIT\b/i.test(proposed)) fail('NO_EDIT');
  else if (proposed === original.trim()) fail('UNCHANGED');
  else if (proposed.length > original.length * 2.2 + 120) fail('TOO_LONG');

  if (proposed && !problems.length) {
    const allowed = tokensOf(`${original} ${comment}`);
    const found = tokensOf(proposed);
    const extra = [...found].filter((t) => !allowed.has(t));
    // A reference or a year can never be computed, so adding one is fabrication
    // and blocks the proposal. A number can be a legitimate recomputation the
    // supervisor asked for, so it is shown to the person rather than refused.
    if (extra.some((t) => /[a-z]/.test(t) || /^(?:19|20)\d{2}$/.test(t))) fail('ADDS_CITATION');
    if (extra.some((t) => /\d/.test(t) && !/^(?:19|20)\d{2}$/.test(t))) fail('ADDS_NUMBER', 'warn');
  }

  return { ok: problems.every((p) => p.severity === 'warn'), problems };
}

/** The instruction that asks for a revised paragraph, and nothing else. */
export function proposalPrompt(input: {
  comment: string;
  anchoredText: string;
  paragraphText: string;
  language: 'ar' | 'en';
}): string {
  const arabic = input.language === 'ar';
  const rules = arabic
    ? [
      'عدّل فقرة واحدة فقط من رسالة علمية حسب ملاحظة المشرف.',
      'أعد نص الفقرة المعدّلة فقط، دون أي شرح أو مقدمة أو علامات تنسيق.',
      'لا تضف رقمًا أو سنة أو مرجعًا أو ادعاءً جديدًا. الأرقام والمراجع تبقى كما هي إلا إذا طلبت الملاحظة تغييرها صراحةً.',
      'حافظ على لغة الفقرة ومصطلحاتها واتجاه الكتابة كما هي.',
      'إذا كانت الملاحظة سؤالًا أو طلبًا لبيانات أو قرارًا يحتاج المؤلف، أو لا يمكن تنفيذها بتعديل هذه الفقرة، فأعد الكلمة NO_EDIT فقط.',
    ]
    : [
      'Revise one paragraph of a thesis according to one supervisor comment.',
      'Return only the revised paragraph text, with no explanation, preamble or formatting marks.',
      'Do not add any number, year, reference or claim that is not already there. Numbers and citations stay as they are unless the comment explicitly asks to change them.',
      'Keep the paragraph language, terminology and direction as they are.',
      'If the comment is a question, a request for data or a decision the author must make, or cannot be carried out by editing this paragraph, reply with exactly: NO_EDIT',
    ];
  return [
    ...rules.map((r, i) => `${i + 1}. ${r}`),
    '',
    arabic ? 'الملاحظة:' : 'Comment:',
    input.comment,
    '',
    arabic ? 'النص الذي تشير إليه الملاحظة:' : 'Text the comment points at:',
    input.anchoredText || (arabic ? '(لا يوجد)' : '(none)'),
    '',
    arabic ? 'الفقرة الحالية:' : 'Current paragraph:',
    input.paragraphText,
  ].join('\n');
}

export type ParsedProposal = { kind: 'edit'; text: string } | { kind: 'none' } | { kind: 'invalid' };

/** Read what the model returned as an edit, a refusal, or something unusable. */
export function parseProposal(raw: string): ParsedProposal {
  let text = String(raw ?? '').trim();
  if (!text) return { kind: 'none' };
  if (/^NO_EDIT\b/i.test(text)) return { kind: 'none' };
  text = text
    .replace(/^```[a-z]*\s*/i, '')
    .replace(/\s*```$/, '')
    .replace(/^["'«“](.*)["'»”]$/s, '$1')
    .trim();
  if (!text || /^NO_EDIT\b/i.test(text)) return { kind: 'none' };
  if (text.length > 6000) return { kind: 'invalid' };
  return { kind: 'edit', text };
}
