import test from 'node:test';
import assert from 'node:assert/strict';
import { MODULES, teachingRows } from './bookCourse.js';
import { CHAPTER_PRACTICE, COMPANION_TEMPLATES, companionChapter, companionPath, companionLink, chapterWorksheet, companionCounts } from './companionResources.js';

test('stable chapter deep links are limited to existing published module IDs',()=>{
  for(const m of MODULES){
    assert.equal(companionChapter(String(m.id)), m.id);
    assert.equal(companionPath(m.id), '/companion?chapter='+m.id);
    assert.equal(companionLink(m.id), 'https://easy-medical-research.web.app/companion?chapter='+m.id);
  }
  for(const invalid of [null, undefined, 0, 12, '__proto__', '5&private=true', '05', 'constructor', '../book']){
    assert.equal(companionChapter(invalid),null);
    assert.equal(companionPath(invalid), '/companion');
    assert.equal(chapterWorksheet(invalid),null);
  }
});
test('every current chapter has an output, actionable worksheet and downloadable template',()=>{
  assert.equal(Object.keys(CHAPTER_PRACTICE).length,MODULES.length);
  const ids=new Set(COMPANION_TEMPLATES.map(t=>t.id));
  assert.equal(ids.size,COMPANION_TEMPLATES.length);
  for(const m of MODULES){
    const p=CHAPTER_PRACTICE[m.id], w=chapterWorksheet(m.id);
    assert.ok(p.output && p.insight && p.checks.length>=3 && ids.has(p.template));
    assert.ok(w.content.includes('referral-focused synthetic register'));
    for(const c of p.checks) assert.ok(w.content.includes('- [ ] '+c));
  }
});
test('public counts derived from the unchanged synthetic training register',()=>{
  const rows=teachingRows(), before=JSON.stringify(rows);
  assert.deepEqual(companionCounts(rows),{total:420,deaths:64,discharges:336,transfers:20,resolved:400});
  assert.equal(JSON.stringify(rows),before);
});
