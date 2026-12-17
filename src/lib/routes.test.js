import { test } from 'node:test';
import assert from 'node:assert/strict';
import { matchRoutes } from 'react-router-dom';
import {
  PUBLISHING_ROUTE_PATHS, PUBLISHING_TABS, isPublishingPath, publishingRoute, publishingTab, publishingUrl,
} from './routes.js';

// The routes that compete for these addresses in App.jsx: the generic module
// page, the project page, and the catch-all.
const TABLE = [
  ...PUBLISHING_ROUTE_PATHS.map((path) => ({ path })),
  { path: '/module/:id' },
  { path: '/project/:id' },
  { path: '*' },
];

const resolved = (url) => {
  const [path, search = ''] = url.split('?');
  const matches = matchRoutes(TABLE, { pathname: path, search: search ? `?${search}` : '' });
  return matches && matches[0].route.path;
};

test('the canonical address of Publishing names its tab', () => {
  assert.equal(publishingUrl(), '/publishing?tab=journals');
  assert.equal(publishingUrl({ tab: 'manuscript' }), '/publishing?tab=manuscript');
  assert.equal(publishingUrl({ tab: 'tracker', projectId: 'p1' }), '/publishing?tab=tracker&project=p1');
  assert.equal(publishingUrl({ tab: 'nonsense' }), '/publishing?tab=journals');
});

test('every Publishing address reads as the right tab', () => {
  const cases = [
    ['/publishing', '', 'journals', null],
    ['/publishing', '?tab=manuscript', 'manuscript', null],
    ['/publishing', '?tab=tracker', 'tracker', null],
    ['/publishing', '?tab=nonsense', 'journals', null],
    ['/publishing/manuscript', '', 'manuscript', '/publishing?tab=manuscript'],
    ['/publishing/tracker', '?project=p1', 'tracker', '/publishing?tab=tracker&project=p1'],
    ['/module/publishing', '', 'journals', '/publishing?tab=journals'],
    ['/module/publishing', '?tool=manuscript', 'manuscript', '/publishing?tab=manuscript'],
    ['/module/publishing/tracker', '', 'tracker', '/publishing?tab=tracker'],
  ];
  for (const [path, search, tab, redirect] of cases) {
    const route = publishingRoute(path, search);
    assert.equal(route.tab, tab, `${path}${search} shows ${tab}`);
    assert.equal(route.redirect, redirect, `${path}${search} redirects to ${redirect}`);
  }
});

test('a project publishing stage keeps its project', () => {
  const route = publishingRoute('/project/p1', '?stage=publishing');
  assert.equal(route.tab, 'journals');
  assert.equal(route.projectId, 'p1');
  assert.equal(route.stage, 'publishing');
  assert.equal(route.redirect, null, 'the project page shows its own stage, so nothing redirects');
});

test('each deep link resolves to a Publishing route, not to the project or module page', () => {
  const urls = [
    ['/publishing', '/publishing'],
    ['/publishing?tab=journals', '/publishing'],
    ['/publishing?tab=manuscript', '/publishing'],
    ['/publishing?tab=tracker', '/publishing'],
    ['/publishing/journals', '/publishing/:tab'],
    ['/publishing/manuscript', '/publishing/:tab'],
    ['/module/publishing', '/module/publishing'],
    ['/module/publishing/manuscript', '/module/publishing/:tab'],
  ];
  for (const [url, expected] of urls) {
    assert.equal(resolved(url), expected, `${url} resolves to ${expected}`);
  }
  // The addresses that must keep going where they always did.
  assert.equal(resolved('/module/literature'), '/module/:id');
  assert.equal(resolved('/project/p1?stage=publishing'), '/project/:id');
});

test('Publishing paths are recognised, and other module paths are not', () => {
  assert.ok(isPublishingPath('/publishing'));
  assert.ok(isPublishingPath('/publishing/manuscript'));
  assert.ok(isPublishingPath('/module/publishing'));
  assert.ok(!isPublishingPath('/module/literature'));
  assert.ok(!isPublishingPath('/project/p1'));
  assert.deepEqual(PUBLISHING_TABS, ['journals', 'manuscript', 'tracker']);
  assert.equal(publishingTab('/publishing', '?tab=tracker'), 'tracker');
});
