import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PRISMA_EXAMPLE, isPrismaExample, prismaGaps, prismaMarkdown } from './prismaflow.js';

test('the example numbers are told apart from the user\'s own', () => {
  assert.equal(isPrismaExample({ ...PRISMA_EXAMPLE }), true);
  assert.equal(isPrismaExample({ ...PRISMA_EXAMPLE, included: 15 }), false);
});

test('the example flow adds up box to box', () => {
  assert.deepEqual(prismaGaps(PRISMA_EXAMPLE), []);
});

test('a box that does not follow from the one before is named', () => {
  const gaps = prismaGaps({ ...PRISMA_EXAMPLE, included: 20 });
  assert.equal(gaps.length, 1);
  assert.match(gaps[0], /Studies included is 20, but assessed minus excluded is 16/);
});

test('the Word text carries every box', () => {
  const md = prismaMarkdown(PRISMA_EXAMPLE);
  for (const v of Object.values(PRISMA_EXAMPLE)) assert.ok(md.includes(`(n = ${v})`));
});
