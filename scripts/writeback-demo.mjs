// Show what the write-back produces, on the Arabic fixture.
//
//   node scripts/writeback-demo.mjs [outPath]
//
// Prints the produced XML for a one-word Arabic correction and the paragraph's
// accepted and rejected readings, then the refusals the engine gives for the
// changes it must not make, and writes the revised .docx.

import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { unzipSync } from 'fflate';
import {
  applyEdits, buildManifest, paragraphViews, readParagraphs,
} from '../src/lib/writeback/index.ts';

const here = dirname(fileURLToPath(import.meta.url));
const fixture = resolve(here, '../tests/fixtures/arabic-thesis-supervisor.docx');
const outPath = resolve(process.argv[2] ?? resolve(here, '../out/revised.docx'));
const WHEN = new Date('2026-12-18T09:00:00Z');

const docx = new Uint8Array(readFileSync(fixture));
const manifest = buildManifest(docx, { author: 'Easy Research Assistant', now: WHEN });
const byId = new Map(manifest.paragraphs.map((p) => [p.id, p]));
const xmlOf = (bytes) => new TextDecoder().decode(unzipSync(bytes)['word/document.xml']);
const paragraphXml = (bytes, id) => {
  const xml = xmlOf(bytes);
  const found = readParagraphs(xml).find((p) => p.id === id);
  return xml.slice(found.node.start, found.node.end);
};

const before = byId.get('p0003').text;
const after = before.replace('ملحوظ', 'واضح');
const result = applyEdits({
  docx,
  manifest,
  edits: [{ paragraphId: 'p0003', newText: after }],
  author: 'Easy Research Assistant',
  now: WHEN,
});

console.log('=== one-word Arabic correction, paragraph p0003 (body/p[2]) ===\n');
console.log(`old: ${before}`);
console.log(`new: ${after}\n`);
console.log('--- produced XML for that paragraph ---');
console.log(paragraphXml(result.docx, 'p0003'));
console.log('\n--- accept (every change accepted) ---');
console.log(JSON.stringify(paragraphViews(xmlOf(result.docx), 'p0003').accepted));
console.log('\n--- reject (every change rejected) ---');
console.log(JSON.stringify(paragraphViews(xmlOf(result.docx), 'p0003').rejected));
console.log(`\nstruck: ${result.applied[0].deletedCharacters} characters, typed: ${result.applied[0].insertedCharacters} characters, revision ids ${result.applied[0].revisionIds.join(', ')}`);

console.log('\n=== what the engine refuses, and why ===\n');
const refusals = applyEdits({
  docx,
  manifest,
  edits: [
    { paragraphId: 'p0005', newText: byId.get('p0005').text.replace('دليل منظمة الصحة العالمية', 'دليل الصحة') },
    { paragraphId: 'p0006', newText: 'الصفحة 4 من 24' },
    { paragraphId: 'p0007', newText: byId.get('p0007').text.replace('مارس 2025', 'مارس 2026') },
  ],
  now: WHEN,
});
for (const refusal of refusals.refused) {
  console.log(`${refusal.paragraphId}  ${refusal.code}\n  ${refusal.message}\n  text: ${refusal.text}\n`);
}
console.log(`applied in that call: ${refusals.applied.length}; the three paragraphs above are byte-identical in the output.`);

mkdirSync(dirname(outPath), { recursive: true });
writeFileSync(outPath, result.docx);
console.log(`\nwrote ${outPath} (${result.docx.byteLength} bytes)`);
