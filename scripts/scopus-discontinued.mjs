// Refreshes public/data/scopus-discontinued.json from Elsevier's official
// list of titles discontinued from Scopus. Elsevier links the list (an
// Excel file it updates every month) from its Scopus content policy page.
// Run by .github/workflows/scopus-list.yml; journal metadata only.
import { writeFileSync, readFileSync, existsSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import XLSX from 'xlsx';
import { fileMonth, markListed, parseDiscontinued } from '../src/lib/scopusParse.js';

const PAGE = 'https://www.elsevier.com/products/scopus/content/content-policy-and-selection';
const OUT = 'public/data/scopus-discontinued.json';
const UA = { 'user-agent': 'Mozilla/5.0 (compatible; easy-research-list-refresh)' };

const pageRes = await fetch(PAGE, { headers: UA });
if (!pageRes.ok) throw new Error(`Content policy page: HTTP ${pageRes.status}`);
// The page may write its links inside script data, with escaped slashes.
const html = (await pageRes.text()).replace(/\\u002F/gi, '/').replace(/\\\//g, '/').replace(/&amp;/g, '&');
const links = [...new Set([...html.matchAll(/(?:https:)?\/\/[a-z.]*ctfassets\.net\/[^"'\s<>\\]+?\.xlsx/gi)].map((m) => (m[0].startsWith('//') ? `https:${m[0]}` : m[0])))];
console.log('Page:', html.length, 'characters;', links.length, 'Excel links');
const link = links.find((u) => /ext_list|discontinu/i.test(u)) || links[0];
if (!link) console.log('Title:', (html.match(/<title>[^<]*/i) || [''])[0], '| xlsx mentions:', (html.match(/xlsx/gi) || []).length, '| discontinu mentions:', (html.match(/discontinu/gi) || []).length);
if (!link) throw new Error('No Excel link found on the content policy page');
console.log('List file:', link.split('/').pop());

const fileRes = await fetch(link, { headers: UA });
if (!fileRes.ok) throw new Error(`List file: HTTP ${fileRes.status}`);
const book = XLSX.read(Buffer.from(await fileRes.arrayBuffer()), { type: 'buffer', cellDates: true });
console.log('Sheets:', book.SheetNames.join(' | '));
const sheets = book.SheetNames.map((name) => ({
  name,
  rows: XLSX.utils.sheet_to_json(book.Sheets[name], { header: 1, raw: false, defval: '' }),
}));
if (process.env.PROBE) {
  for (const s of sheets) console.log(`--- ${s.name} (${s.rows.length} rows)\n` + s.rows.slice(0, 6).map((r) => JSON.stringify(r.slice(0, 14))).join('\n'));
}
const result = parseDiscontinued(sheets);
console.log('Sheet used:', result.sheet, '| columns:', JSON.stringify(result.columns), '| titles:', result.items.length);
if (result.items.length < 50) throw new Error('Too few titles found; the file layout may have changed');

const file = link.split('/').pop();
const old = existsSync(OUT) ? JSON.parse(readFileSync(OUT, 'utf8')) : null;
// The first time, the older list can come from a link given by hand
// (PREV_URL), so this month's new titles are known from the start.
let older = old?.items || null;
if (!older && process.env.PREV_URL) {
  const prev = XLSX.read(Buffer.from(await (await fetch(process.env.PREV_URL, { headers: UA })).arrayBuffer()), { type: 'buffer' });
  older = parseDiscontinued(prev.SheetNames.map((name) => ({ name, rows: XLSX.utils.sheet_to_json(prev.Sheets[name], { header: 1, raw: false, defval: '' }) }))).items;
  console.log('Older list:', older.length, 'titles');
}
const month = fileMonth(file);
const items = markListed(result.items, older, month);
console.log('New this month:', items.filter((x) => x[7] === month).map((x) => x[0]).join(' | '));
const data = {
  source: 'Elsevier, Scopus content policy and selection: list of discontinued titles',
  page: PAGE,
  file,
  month,
  checked: new Date().toISOString().slice(0, 10),
  count: result.items.length,
  // [title, print ISSN, e-ISSN, publisher, last year in Scopus, change (when not a plain
  //  discontinuation), last volume and issue in Scopus, month first seen on the list]
  items,
};
if (old && old.file === data.file && JSON.stringify(old.items) === JSON.stringify(data.items)) {
  console.log('No change since', old.checked);
} else {
  mkdirSync(dirname(OUT), { recursive: true });
  writeFileSync(OUT, JSON.stringify(data));
  console.log('Written', OUT);
}
