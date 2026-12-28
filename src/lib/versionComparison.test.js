import test from 'node:test';
import assert from 'node:assert/strict';
import { compareVersions, sectionWordDiff, appendVersion, readVersionText, versionKey } from './versionComparison.js';
test('reports exact section changes and added/removed sections; reconstructs both versions', () => {
  const a='A study\nMethods\nWe included 120 children.\nResults\n12 died.\nDiscussion\nReview needed.';
  const b='A study\nMethods\nWe included 125 children.\nResults\n12 died.\nConclusion\nReview completed.';
  const c=compareVersions(a,b);
  assert.equal(c.changed,3);
  assert.deepEqual(c.sections.map(s=>s.status), ['same','changed','same','added','removed']);
  for (const s of c.sections) {
    const d=sectionWordDiff(s.before,s.after);
    assert.equal(d.ops.filter(([op])=>op!=='+').map(([,t])=>t).join(''),s.before);
    assert.equal(d.ops.filter(([op])=>op!=='-').map(([,t])=>t).join(''),s.after);
  }
  const methods=c.sections.find(s=>s.title==='Methods');
  assert.deepEqual(sectionWordDiff(methods.before,methods.after).ops.filter(([op])=>op!=='='), [['-','120'],['+','125']]);
});
test('new section does not mark reorder, actual reorder does', ()=>{
  assert.equal(compareVersions('Methods\nA.\nResults\nB.','Introduction\nC.\nMethods\nA.\nResults\nB.').orderChanged,false);
  assert.equal(compareVersions('Methods\nA.\nResults\nB.','Results\nB.\nMethods\nA.').orderChanged,true);
});
test('repeated headings do not collapse or omit sections', ()=>{
  const c=compareVersions('Methods\nOne.\nMethods\nTwo.','Methods\nOne.\nMethods\nThird.');
  assert.equal(c.sections.length,2);
  assert.equal(c.sections[0].status,'same');
  assert.equal(c.sections[1].status,'changed');
});
test('large sections distinguish unchanged boundaries and disclose coarse diff', ()=>{
  const a='Heading\n'+('old '.repeat(800))+'End', b='Heading\n'+('new '.repeat(800))+'End';
  const d=sectionWordDiff(a,b);
  assert.equal(d.coarse,true);
  assert.equal(d.ops.filter(([op])=>op!=='+').map(([,t])=>t).join(''),a);
  assert.equal(d.ops.filter(([op])=>op!=='-').map(([,t])=>t).join(''),b);
  const x='same '.repeat(4000);
  assert.equal(sectionWordDiff(x+'old',x+'new').coarse,false);
});
test('named snapshots are never discarded automatically, old ones can be selected', ()=>{
  const a={stage:'Uploaded',hash:'a',at:1}, b={stage:'Named',hash:'b',at:2}, c={stage:'Automatic save',hash:'c',at:3}, d={stage:'Named next',hash:'d',at:4,id:'new'};
  assert.deepEqual(appendVersion([a,b,c],d,3),[a,b,d]);
  assert.equal(appendVersion([a,b,d],c,3),null);
  assert.throws(()=>appendVersion([a,b,d],{stage:'Another'},3),/limit reached/);
  assert.equal(versionKey(d,2),'new');
  assert.equal(versionKey(a,0),'legacy:1:a:0');
});

test('reads only local Word XML, retains table rows and figure markers', async ()=>{
  const {zipSync,strToU8}=await import('fflate');
  const xml='<w:document><w:body><w:p><w:r><w:t>Methods</w:t></w:r></w:p><w:tbl><w:tr><w:tc><w:p><w:r><w:t>A</w:t></w:r></w:p></w:tc><w:tc><w:p><w:r><w:t>12</w:t></w:r></w:p></w:tc></w:tr></w:tbl><w:p><w:r><a:blip r:embed="rId1"/></w:r></w:p></w:body></w:document>';
  const bytes=zipSync({'word/document.xml':strToU8(xml),'word/media/private.png':new Uint8Array(100)});
  const text=await readVersionText({name:'local.docx',arrayBuffer:async()=>bytes});
  assert.match(text,/Methods\n\| A \| 12 \|\n\[\[figure:1\]\]/);
  await assert.rejects(readVersionText({name:'legacy.doc',arrayBuffer:async()=>bytes}),/Choose a DOCX/);
});
