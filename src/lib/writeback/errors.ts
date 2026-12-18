// Errors and refusal codes for the tracked-changes write-back.
//
// Two kinds of failure, kept apart on purpose:
//  - WritebackError: a gate refused the write. Nothing was produced.
//  - Refusal (a plain object): one paragraph could not be revised safely while
//    the rest of the file still can be. The caller shows it; it is never a
//    silent skip.

export class WritebackError extends Error {
  readonly code: string;

  readonly detail: Record<string, unknown>;

  constructor(code: string, message: string, detail: Record<string, unknown> = {}) {
    super(message);
    this.name = 'WritebackError';
    this.code = code;
    this.detail = detail;
  }
}

export type RefusalCode =
  | 'PARAGRAPH_MARK_TRACKED'
  | 'NO_TEXT'
  | 'PARAGRAPH_CHANGED'
  | 'PARAGRAPH_REFUSED'
  | 'UNKNOWN_PARAGRAPH'
  | 'EMPTY_REPLACEMENT'
  | 'PARAGRAPH_TOO_LONG'
  | 'NO_RUN_PROPERTIES'
  | 'CHANGE_TOUCHES_TRACKED_INSERTION'
  | 'CHANGE_TOUCHES_TRACKED_DELETION'
  | 'CHANGE_TOUCHES_HYPERLINK'
  | 'CHANGE_TOUCHES_FIELD'
  | 'CHANGE_TOUCHES_CONTENT_CONTROL'
  | 'CHANGE_TOUCHES_MATH'
  | 'CHANGE_TOUCHES_DRAWING'
  | 'CHANGE_TOUCHES_COMMENT_REFERENCE'
  | 'CHANGE_TOUCHES_RUN_STRUCTURE'
  | 'CHANGE_TOUCHES_BREAK'
  | 'CHANGE_TOUCHES_STRUCTURE'
  | 'CHANGE_TOUCHES_UNKNOWN';

/** Turn a frozen-span kind into the refusal code the UI shows. */
export function refusalCodeForFrozenKind(kind: string): RefusalCode {
  switch (kind) {
    case 'tracked-insertion': return 'CHANGE_TOUCHES_TRACKED_INSERTION';
    case 'tracked-deletion': return 'CHANGE_TOUCHES_TRACKED_DELETION';
    case 'hyperlink': return 'CHANGE_TOUCHES_HYPERLINK';
    case 'field': return 'CHANGE_TOUCHES_FIELD';
    case 'content-control': return 'CHANGE_TOUCHES_CONTENT_CONTROL';
    case 'math': return 'CHANGE_TOUCHES_MATH';
    case 'drawing': return 'CHANGE_TOUCHES_DRAWING';
    case 'comment-reference': return 'CHANGE_TOUCHES_COMMENT_REFERENCE';
    case 'break': return 'CHANGE_TOUCHES_BREAK';
    case 'run-structure': return 'CHANGE_TOUCHES_RUN_STRUCTURE';
    case 'unknown': return 'CHANGE_TOUCHES_UNKNOWN';
    default: return 'CHANGE_TOUCHES_STRUCTURE';
  }
}

/** A sentence the UI can show next to the paragraph it refused. */
export function refusalMessage(code: RefusalCode | string, kind?: string): string {
  switch (code) {
    case 'PARAGRAPH_MARK_TRACKED':
      return 'The paragraph mark itself carries a tracked change, so this paragraph is left untouched. Accept or reject that change in Word first.';
    case 'NO_TEXT':
      return 'This paragraph has no editable text.';
    case 'PARAGRAPH_CHANGED':
      return 'This paragraph changed after the manifest was made, so the revision was not applied. Read the document again.';
    case 'PARAGRAPH_REFUSED':
      return 'This paragraph cannot be revised safely.';
    case 'UNKNOWN_PARAGRAPH':
      return 'This paragraph is not in the manifest for this document.';
    case 'EMPTY_REPLACEMENT':
      return 'An empty replacement would delete the paragraph. Deleting a paragraph is not part of this round.';
    case 'PARAGRAPH_TOO_LONG':
      return 'This paragraph is too long to compare word by word. Split it first.';
    case 'NO_RUN_PROPERTIES':
      return 'This paragraph has no run to take Arabic and font properties from, so inserted text would have no formatting.';
    case 'CHANGE_TOUCHES_TRACKED_INSERTION':
      return 'The change falls inside text that someone else already inserted and has not accepted yet. Accept or reject that insertion in Word first.';
    case 'CHANGE_TOUCHES_TRACKED_DELETION':
      return 'The change falls inside text that is already marked as deleted. Accept or reject that deletion in Word first.';
    case 'CHANGE_TOUCHES_HYPERLINK':
      return 'The change falls inside a hyperlink. Revise the link text in Word.';
    case 'CHANGE_TOUCHES_FIELD':
      return 'The change falls inside a Word field, whose text Word regenerates. Revise it in Word.';
    case 'CHANGE_TOUCHES_CONTENT_CONTROL':
      return 'The change falls inside a content control. Revise it in Word.';
    case 'CHANGE_TOUCHES_MATH':
      return 'The change falls inside an equation. Revise it in Word.';
    case 'CHANGE_TOUCHES_DRAWING':
      return 'The change falls inside a drawing or text box. Revise it in Word.';
    case 'CHANGE_TOUCHES_COMMENT_REFERENCE':
      return 'The change falls on a run that carries a comment reference. Revise it in Word.';
    case 'CHANGE_TOUCHES_BREAK':
      return 'The change removes a line or page break. Revise it in Word.';
    case 'CHANGE_TOUCHES_RUN_STRUCTURE':
      return 'The change falls on a run that carries more than text, so its formatting cannot be split safely. Revise it in Word.';
    case 'CHANGE_TOUCHES_UNKNOWN':
      return 'The change falls on markup this engine does not rewrite. Revise it in Word.';
    case 'CHANGE_TOUCHES_STRUCTURE':
      return 'The change falls on a structural marker that must not be destroyed.';
    default:
      return kind ? `The change falls on ${kind}.` : 'This change cannot be applied safely.';
  }
}
