import test from 'node:test';
import assert from 'node:assert/strict';
import { checklistSplit, checklistPrompt, checklistMerge, checklistLine, parseVerdicts, stabilityOf, stateMap, runChecklistReview } from './checklistpass.js';

const MANUSCRIPT = `Title: Growth of infants in an orphanage: a cross-sectional study

Abstract
We measured 210 infants.

Methods
Inclusion criteria were age under five. Statistical analysis used SPSS.

Results
Weight rose in 45% of infants (95% CI 1.2 to 3.4).

Discussion
Limitations include the single site.
Funding: none.`;

test('the rules pass splits found from not found, with quotes', () => {
  const s = checklistSplit('STROBE', MANUSCRIPT, null);
  assert.ok(s.found.length > 0);
  assert.equal(s.found.length + s.missing.length, s.items.length);
  for (const it of s.found) assert.ok(it.where, `${it.n} carries its quote`);
});

test('the model is asked about every item, and a found item is not treated as a pass', () => {
  const s = checklistSplit('STROBE', MANUSCRIPT, null);
  const prompt = checklistPrompt('STROBE', s);
  assert.match(prompt, /the words being present is not the same as the item being met/i);
  assert.match(prompt, /partial — "the quote" — missing:/);
  for (const it of s.found) assert.ok(prompt.includes(it.en), `${it.n} is put to the model with its quote`);
  assert.ok(!prompt.includes('undefined'), 'no item reaches the prompt without its wording');
});

test('a model can say a quote is there but does not meet the item', () => {
  const s = checklistSplit('STROBE', MANUSCRIPT, null);
  const target = s.found[0];
  // the element must come from the item's own wording (owner, 19 Dec 2026)
  const element = (target.en.toLowerCase().match(/[a-z][a-z-]{3,}/g) || [])[0];
  const merged = checklistMerge(s, `${target.n}. partial — "${target.where}" — missing: ${element}`, 'gemini-2.5-pro');
  const line = merged.find((i) => i.n === target.n);
  assert.equal(line.verdict, 'partial');
  assert.equal(line.decidedBy, 'model');
  assert.equal(line.model, 'gemini-2.5-pro');
  const text = checklistLine(line);
  assert.ok(text.startsWith('~'), 'partial has its own mark, not a tick');
  assert.match(text, /does not say what the item asks/);
  assert.match(text, new RegExp(element), 'the line names the element that is missing');
  assert.match(text, /gemini-2\.5-pro/);
});

test('a partial with no element of the item is not accepted, and says so', () => {
  const s = checklistSplit('STROBE', MANUSCRIPT, null);
  const target = s.found[0];
  const merged = checklistMerge(s, `${target.n}. partial — "${target.where}" — the sentence does not say what the item asks`, 'gemini-2.5-pro');
  const line = merged.find((i) => i.n === target.n);
  assert.equal(line.verdict, 'unclear', 'an opinion without an element is not a state');
  assert.equal(line.rejected, 'partial-without-element');
  assert.match(checklistLine(line), /named no element/);
  // an element that is not in the item's wording is no better
  const wrong = checklistMerge(s, `${target.n}. partial — "${target.where}" — missing: zebra migration patterns`, 'gemini-2.5-pro');
  assert.equal(wrong.find((i) => i.n === target.n).verdict, 'unclear');
});

test('the same text and the same answer give the same states every run', () => {
  const s = checklistSplit('STROBE', MANUSCRIPT, null);
  const target = s.found[0];
  const element = (target.en.toLowerCase().match(/[a-z][a-z-]{3,}/g) || [])[0];
  const answer = `${target.n}. partial — "${target.where}" — missing: ${element}`;
  const first = stateMap(checklistMerge(s, answer, 'gemini-2.5-pro'));
  const second = stateMap(checklistMerge(s, answer, 'gemini-2.5-pro'));
  assert.deepEqual(first, second, 'the same input must give the same states');
  assert.equal(stabilityOf(first, second).stable, true);
  // a state that flips between runs is what the log has to show
  const flipped = { ...first, [String(target.n)]: 'adequate' };
  const st = stabilityOf(first, flipped);
  assert.equal(st.stable, false);
  assert.equal(st.flips[0].n, String(target.n));
});

test('an item the model did not address keeps the rules answer', () => {
  const s = checklistSplit('STROBE', MANUSCRIPT, null);
  const merged = checklistMerge(s, 'nothing parseable here', 'groq');
  for (const it of merged) {
    assert.equal(it.decidedBy, 'rules');
    assert.equal(it.verdict, 'not_checked');
  }
});

test('only the agreed line format is read', () => {
  const v = parseVerdicts('12. adequate — "we randomised" \n 13. missing — methods\nrandom prose');
  assert.equal(v['12'].verdict, 'adequate');
  assert.equal(v['13'].verdict, 'missing');
  assert.equal(Object.keys(v).length, 2);
});

test('CONSORT and SPIRIT use the current source-mapped items; unsupported names do not fall back', () => {
  const trial = checklistSplit('CONSORT (randomised trial)', MANUSCRIPT);
  const protocol = checklistSplit('SPIRIT (trial protocol)', MANUSCRIPT);
  assert.equal(trial.guideline, 'CONSORT 2025');
  assert.equal(checklistSplit('CONSORT 2010', MANUSCRIPT).guideline, 'CONSORT 2025');
  assert.equal(trial.items.length, 42);
  assert.equal(new Set(trial.items.map(i => parseInt(i.n))).size, 30);
  assert.equal(protocol.items.length, 53);
  assert.equal(new Set(protocol.items.map(i => parseInt(i.n))).size, 34);
  assert.equal(protocol.guideline, 'SPIRIT 2025');
  assert.match(trial.items.find(i => i.n === '18').en, /assignments/i);
  assert.match(protocol.items.find(i => i.n === '22').en, /conceal/i);
  assert.equal(checklistSplit('PRISMA-P', MANUSCRIPT).items.length, 0);
  assert.throws(() => checklistPrompt('PRISMA-P', checklistSplit('PRISMA-P', MANUSCRIPT)), /supported/);
});
test('quotes must occur in the actual manuscript; unspecified rows are not checked', () => {
  const s = checklistSplit('STROBE', MANUSCRIPT);
  const merged = checklistMerge(s, '10. adequate — "We recruited 5000 children."\n11. unclear — no conclusion');
  assert.equal(merged.find(i => i.n === '10').verdict, 'unverified');
  assert.equal(merged.find(i => i.n === '11').verdict, 'unclear');
  assert.equal(merged.find(i => i.n === '12').verdict, 'not_checked');
});
test('actual complete manuscript reaches the mocked judge in bounded parts', async () => {
  const text = 'filler '.repeat(1800) + 'FINAL recruitment evidence here';
  const s = checklistSplit('STROBE', text);
  const prompts = [];
  const r = await runChecklistReview(s, async prompt => {
    prompts.push(prompt);
    const evidence = prompt.includes('FINAL recruitment evidence here');
    return { text: s.items.map(i => i.n === '10' && evidence ? '10. adequate — "FINAL recruitment evidence here"' : `${i.n}. missing — absent here`).join('\n') };
  }, 'mock');
  assert.ok(r.parts > 1);
  assert.ok(prompts.every(p => p.split('BEGIN MANUSCRIPT PART\n')[1].split('\nEND MANUSCRIPT PART')[0].length <= 10000));
  assert.equal(r.items.find(i => i.n === '10').verdict, 'adequate');
  assert.equal(r.items.find(i => i.n === '5').verdict, 'missing');
});

test('PRISMA deep screening matches all 27 main item IDs and hits in publication view', async () => {
  const { checkPrisma } = await import('./prismaChecklist.js');
  const { splitSections } = await import('./manuscript.js');
  const text = 'A systematic review\n\nMethods\nWe searched PubMed. Two reviewers screened records.\n\nResults\nThree studies were included.';
  const a = checklistSplit('PRISMA 2020 (systematic review)', text, splitSections).items;
  const b = checkPrisma(text);
  assert.equal(a.length, 27);
  assert.deepEqual(a.map(i => [Number(i.n), i.found]), b.map(i => [i.n, i.found]));
});

test('chunked checklist judgment uses one registered consent scope through the real gateway', async () => {
  const { reviewScope } = await import('./reviewEvidence.js');
  const { onFreeAiAsk, answerFreeAiAsk } = await import('./aiconsent.js');
  const { askPinnedTool } = await import('./ai.js');
  const { getStore, setStore } = await import('./store.js');
  const priorAccount = getStore('account', null);
  const priorSettings = getStore('settings', {});
  const realFetch = globalThis.fetch;
  const questions = [];
  const sent = [];
  const text = 'synthetic filler '.repeat(1000) + 'FINAL recruitment evidence here';
  const split = checklistSplit('STROBE', text);
  setStore('account', null);
  setStore('settings', { aiProvider: 'groq', groqKey: 'gsk_SYNTHETIC_TEST_ONLY' });
  const off = onFreeAiAsk(q => {
    if (q) {
      questions.push(q);
      answerFreeAiAsk('yes');
    }
  });
  globalThis.fetch = async (url, request) => {
    assert.match(String(url), /^https:\/\/api\.groq\.com\//, 'only the fake personal-key transport may be reached');
    const prompt = JSON.parse(request.body).messages[0].content;
    sent.push(prompt);
    const answer = split.items.map(i => i.n === '10' && prompt.includes('FINAL recruitment evidence here')
      ? '10. adequate — "FINAL recruitment evidence here"'
      : `${i.n}. missing — absent here`).join('\n');
    return new Response(JSON.stringify({ model: 'openai/gpt-oss-120b', choices: [{ message: { content: answer } }] }), { status: 200 });
  };
  try {
    const scope = reviewScope();
    const plan = { provider: 'groq', model: 'openai/gpt-oss-120b' };
    const result = await runChecklistReview(split, prompt => askPinnedTool(prompt, plan, scope), plan.model);
    assert.ok(result.parts > 1);
    assert.equal(sent.length, result.parts);
    assert.equal(questions.length, 1, 'one permission covers exactly this review operation');
    assert.equal(questions[0].projectId, scope + ':own');
    assert.equal(result.items.find(i => i.n === '10').verdict, 'adequate');
  } finally {
    off();
    globalThis.fetch = realFetch;
    setStore('account', priorAccount);
    setStore('settings', priorSettings);
  }
});


test('manual publication and AI screening share the current item IDs and evidence for every supported guideline', async () => {
  const { reportingRows, confirmedFor } = await import('./prismaChecklist.js');
  const { reportingOptions, runChecklist } = await import('./fixes.js');
  const { splitSections } = await import('./manuscript.js');
  for (const {id,source} of reportingOptions()) {
    assert.match(source, /^https:/);
    const a = runChecklist(id, MANUSCRIPT, splitSections);
    const b = reportingRows(id, MANUSCRIPT);
    assert.deepEqual(a.map(i => [i.n, i.found, i.where]), b.map(i => [String(i.n), i.found, i.quote]), id);
    const found = b.find(i => i.found);
    if (found) {
      const saved = { print: 'one', passages: { [found.n]: found.quote } };
      assert.ok(confirmedFor(b,saved,'one').has(found.n));
      assert.equal(confirmedFor(b,saved,'two').size, 0);
      assert.equal(confirmedFor(b,{...saved,passages:{[found.n]:'other quote'}},'one').size,0);
    }
  }
});
test('bibliography citations cannot become PRISMA evidence', async () => {
  const { splitSections } = await import('./manuscript.js');
  const r = checklistSplit('PRISMA 2020','A systematic review\nMethods\nWe assessed outcomes.\nReferences\n1. Example. Funding and competing interests and data availability. 2020.', splitSections);
  assert.equal(r.items.find(i => i.n === '25').found,false);
  assert.equal(r.items.find(i => i.n === '26').found,false);
});
