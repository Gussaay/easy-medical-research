// Writes src/lib/writingModel.data.js from the library's writing numbers, at build time only.
// The numbers live in the private library store (Dr Qusay, 28 Dec 2026: "Keep numbers private");
// the public code carries an empty shape. Nothing is printed but the counts of what was written.
//   node scripts/writing/norms-to-data.mjs out/writing-norms/norms.json src/lib/writingModel.data.js
import { readFileSync, writeFileSync } from 'node:fs';

const [from, to = 'src/lib/writingModel.data.js'] = process.argv.slice(2);
const n = JSON.parse(readFileSync(from, 'utf8'));
if (!n?.source?.papers || !n.introduction || !n.discussion || !n.sections) { console.log('norms file has not the expected shape: nothing written'); process.exit(1); }
writeFileSync(to, `// Written at build time from the private library store by scripts/writing/norms-to-data.mjs. Do not commit.\nexport const NORMS = ${JSON.stringify(n)};\n`);
console.log(`writing numbers written: ${Object.keys(n.sections).length} sections, from ${n.source.papers} papers (run ${n.source.run})`);
