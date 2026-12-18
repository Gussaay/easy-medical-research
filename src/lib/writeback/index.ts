// Tracked-changes write-back for a thesis a supervisor has commented on.
//
// Build a manifest from the uploaded .docx, ask the model for new text per
// paragraph id, then apply it: the result is a Word file whose changes are
// real tracked changes, each carrying the formatting of the text it replaces,
// with every comment anchor, hyperlink, field and existing revision intact and
// every other part of the package byte for byte as it came in.

export { sha256Hex } from './sha256.ts';
export { diffWords, tokenize, commonPrefixSuffix, DiffTooLargeError } from './diff.ts';
export type { Op } from './diff.ts';
export { WritebackError, refusalCodeForFrozenKind, refusalMessage } from './errors.ts';
export type { RefusalCode } from './errors.ts';
export { collectParagraphs, readParagraphs, paragraphViews, textOf } from './document.ts';
export type { ParagraphModel, Unit, RawUnit, TextUnit, Refusal } from './document.ts';
export {
  buildManifest, verifyManifest, loadDocx, paragraphXmlSha, encodePart, MANIFEST_SCHEMA,
} from './manifest.ts';
export type { WritebackManifest, ManifestParagraph, LoadedDocument } from './manifest.ts';
export {
  applyEdits, ensureNamespaces, assertNamespaces, maxRevisionId,
} from './apply.ts';
export type { Edit, ApplyResult, AppliedChange, RefusedChange } from './apply.ts';

export { readComments } from './comments.ts';
export type { WordComment, CommentsRead, CommentAnchorStatus } from './comments.ts';
export {
  runRound, checkProposal, proposalPrompt, parseProposal, ROUND_MESSAGES,
} from './round.ts';
export type {
  Decision, RoundRow, RoundResult, RoundReceipt, RoundOutcome, ProposalCheck, ProposalProblem, ParsedProposal,
} from './round.ts';
export { responseLetter } from './letter.ts';
export type { LetterMeta } from './letter.ts';
