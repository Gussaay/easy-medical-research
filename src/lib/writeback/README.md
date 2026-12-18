# Tracked-changes write-back

The supervisor round uploads a commented thesis and expects a Word file back
whose changes the author can accept or reject one by one. This module does the
writing half of that: it turns "this paragraph should read like this" into real
`w:del` / `w:ins` revisions, and refuses anything it cannot do safely.

```js
import { applyEdits, buildManifest } from './writeback/index.ts';

const manifest = buildManifest(uploadedBytes);        // hash the file and every paragraph
const result = applyEdits({
  docx: uploadedBytes,
  manifest,
  edits: [{ paragraphId: 'p0012', newText: '...' }],
});
// result.docx     the revised package
// result.applied  what was revised, with the old and new text
// result.refused  what was not, with a code and a sentence the UI can show
```

## The gate

A revision is only applied against a manifest, and the manifest records the
SHA-256 of the whole file and of every paragraph (its XML and the text it reads
as). If the file changed after the manifest was made the write is refused
(`FILE_CHANGED`); if one paragraph changed, that paragraph is refused by name
(`PARAGRAPH_CHANGED`) and the rest still apply. The model can never edit outside
the authorised scope, because a paragraph it was not given has no id.

## What it refuses, instead of doing quietly

| Situation | Result |
| --- | --- |
| The change falls inside a hyperlink, field, content control, equation, drawing, tab or line break | refused, with the paragraph named and a sentence for the UI |
| The change falls inside an existing tracked insertion or deletion | refused: someone else's revision is not ours to rewrite |
| The paragraph mark itself carries a tracked change | refused |
| The replacement is empty | refused: deleting a paragraph is a different operation |
| The file or a paragraph moved underneath the manifest | refused |

A comment is not a refusal. Its anchor is copied through as the exact bytes it
came in as, so words inside a commented range are revised in place and the
comment stays attached to them; words added after the range leave the comment
anchored to what it commented on.

## Why the output is safe in Word

- Word-level `w:del` / `w:ins`: a one-word correction is one word struck and
  one word typed, not the paragraph retyped.
- Run properties are taken per segment, from the run the text belongs to, so a
  bold lead-in does not turn the paragraph bold and an Arabic insertion keeps
  its font, size, `w:rtl` and complex-script size.
- Everything that is not plain run text is written back as the bytes it came in
  as: comment anchors, bookmarks, hyperlinks, fields, drawings, existing
  revisions, and the paragraph properties (`w:bidi`, `w:jc`, `w:numPr`,
  `w:tblPr` / `w:bidiVisual`). Every other part of the package is byte-identical.
- Namespaces are never re-serialised. Declarations are only ever added, for a
  prefix the part uses or `mc:Ignorable` names but never declared, which is the
  usual cause of Word's repair prompt.
- Before the package is returned it is re-read: accepting every change must give
  exactly the requested text and rejecting every change must give exactly what
  the paragraph said before, or nothing is written (`ROUNDTRIP_FAILED`).

## Tests

```sh
npm test            # includes src/lib/writeback.test.ts
npm run typecheck   # strict, erasable syntax only (node runs the .ts directly)
node scripts/writeback-demo.mjs   # prints the produced XML and accept/reject
```

The fixture `tests/fixtures/arabic-thesis-supervisor.docx` is built by
`scripts/make-writeback-fixture.mjs`: right-to-left paragraphs with embedded
English and Latin numbers, a numbered heading, a bidiVisual table with captions,
two tracked changes that are already in the file, a hyperlink, a PAGE field, a
Word comment with a real range anchor, and a reference list.

Not wired into a screen yet: this is the engine and its tests.
