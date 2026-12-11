import test from 'node:test';
import assert from 'node:assert/strict';
import { validDoi, validIsbn, writingQuality } from './writingQuality.js';

const kinds = (r) => r.flags.map((f) => f.kind);

test('chat leftovers are found, with a fix where it is mechanical', () => {
  const text = [
    'Certainly! Here is a revised version of your introduction.',
    'Malaria remains common in Sudan [1].',
    'As of my last knowledge update, no national survey existed.',
    'Prevalence was [insert figure] in 2020.',
    'Coverage rose after the campaign :contentReference[oaicite:2]{index=2}.',
    'See https://who.int/report?utm_source=chatgpt.com for details.',
    'بالتأكيد! إليك نسخة محسنة من الفقرة.',
  ].join('\n');
  const r = writingQuality({ text });
  const k = kinds(r);
  assert.ok(k.filter((x) => x === 'reply').length >= 2, k.join());
  assert.ok(k.includes('disclaimer'));
  assert.ok(k.includes('placeholder'));
  const marks = r.flags.find((f) => f.kind === 'marks');
  assert.equal(marks.fix.text, 'Coverage rose after the campaign.');
  const utm = r.flags.find((f) => f.kind === 'utm');
  assert.equal(utm.fix.text, 'See https://who.int/report for details.');
  assert.equal(r.flags.find((f) => f.kind === 'reply').fix.text, '');
});

test('empty wording, in English and Arabic; a cited claim is not vague', () => {
  const text = [
    'Breastfeeding plays a crucial role in child survival.',
    'Studies have shown that zinc shortens diarrhoea.',
    'Studies have shown that zinc shortens diarrhoea [4].',
    'It is important to note that the sample was small.',
    'تلعب الرضاعة الطبيعية دورًا محوريًا في بقاء الطفل.',
    'أشارت الدراسات إلى أن الزنك يقصر مدة الإسهال.',
  ].join('\n');
  const r = writingQuality({ text });
  assert.equal(r.flags.filter((f) => f.kind === 'vague').length, 2);
  assert.equal(r.flags.filter((f) => f.kind === 'importance').length, 2);
  const filler = r.flags.find((f) => f.kind === 'filler');
  assert.equal(filler.fix.text, 'The sample was small.');
});

test('dashes in bulk get flagged with comma fixes', () => {
  const s = 'The rate — as expected — fell in the dry season.';
  const r = writingQuality({ text: Array(8).fill(s).join(' ') });
  assert.ok(kinds(r).includes('dashes'));
  assert.equal(r.flags.find((f) => f.kind === 'dash').fix.text, 'The rate, as expected, fell in the dry season.');
});

test('references: DOI and ISBN forms, unfound records, uncited entries', () => {
  assert.equal(validDoi('10.1016/S0140-6736(20)30183-5'), true);
  assert.equal(validDoi('10.12/abc'), false);
  assert.equal(validIsbn('978-0-306-40615-7'), true);
  assert.equal(validIsbn('978-0-306-40615-8'), false);
  assert.equal(validIsbn('0-306-40615-2'), true);
  const references = [
    { number: 1, raw: 'Ali A. Malaria in Sudan. Lancet. 2020. doi:10.12/abc' },
    { number: 2, raw: 'Omer B. Child health. Khartoum Press; 2019. ISBN 978-0-306-40615-8' },
  ];
  const text = 'Malaria is common [1].\n\nReferences\n1. Ali A. Malaria in Sudan. Lancet. 2020. doi:10.12/abc\n2. Omer B. Child health. Khartoum Press; 2019. ISBN 978-0-306-40615-8';
  const refText = '1. Ali A. Malaria in Sudan. Lancet. 2020. doi:10.12/abc\n2. Omer B. Child health. Khartoum Press; 2019. ISBN 978-0-306-40615-8';
  const r = writingQuality({ text, references, checks: [{ state: 'no-index-record' }, { state: 'verified' }], refText });
  const k = kinds(r);
  assert.ok(k.includes('ref-missing'));
  assert.ok(k.includes('bad-doi'));
  assert.ok(k.includes('bad-isbn'));
  assert.ok(k.includes('listed-not-cited'), k.join());
  assert.equal(r.counts.refs, 4);
});

test('a chapter written in a different style stands out', () => {
  const plain = 'We measured weight and height in each child at the clinic. Mothers answered a short form about feeding. ';
  const odd = 'This pivotal chapter delves into the intricate tapestry of feeding, showcasing a vibrant and multifaceted landscape that underscores the paramount interplay of culture and care in a seamless and holistic manner across the realm of nutrition. ';
  const sections = [
    { title: 'Methods', text: plain.repeat(20) },
    { title: 'Results', text: plain.repeat(20) },
    { title: 'Discussion', text: plain.repeat(20) },
    { title: 'Literature review', text: odd.repeat(8) },
  ];
  const r = writingQuality({ text: sections.map((s) => s.text).join('\n'), sections });
  const shift = r.flags.filter((f) => f.kind === 'shift');
  assert.equal(shift.length, 1);
  assert.equal(shift[0].section, 'Literature review');
});
