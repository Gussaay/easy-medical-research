import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {BOOK_DISTRIBUTION_PAUSED} from './bookDistribution.js';
test('KDP publishing trial has matching frontend and backend gates',()=>{
  for(const name of ['firestore.rules','storage.rules']){
    const rules=readFileSync(new URL('../../'+name,import.meta.url),'utf8');
    assert.match(rules,new RegExp('function bookDistributionOpen\\(\\) \\{ return '+(!BOOK_DISTRIBUTION_PAUSED)+'; \\}'));
  }
  assert.match(readFileSync(new URL('./fullBookCourseStore.js',import.meta.url),'utf8'),/if\(BOOK_DISTRIBUTION_PAUSED\)return null;/);
});
