import { test } from 'node:test';
import assert from 'node:assert/strict';
import { figureCounts } from './papertext.js';

test('figure and table labels do not count the patient count that follows a singular reference', () => {
  const text = 'Results\nAs shown in Table 2, 24 children had a known outcome.\nTable 2: Admission outcomes\nFigure 3.1: Mortality\nFigure 3 shows the trend.\nReferences\nA paper with Figure 99.';
  assert.deepEqual(figureCounts(text), { figures: 1,tables: 1 });
});
test('inclusive ranges and explicit plural lists are counted without double counting repeats', () => {
  const text = 'Results\nFigures 1–3 describe the outcomes.\nFigure 2 repeats the result.\nTables 2, 3 and 4 are provided.\nTable 4 provides details.';
  assert.deepEqual(figureCounts(text), { figures: 3, tables: 3 });
});
test('separate chapter-numbered captions are legitimate separate objects',()=>{
  const text='Results\nFigure 2.1: A\nFigure 2.2: B\nTable 3: C\nTable 3.1: D';
  assert.deepEqual(figureCounts(text),{figures:2,tables:2});
});
