// Citation snowballing: metadata only, no model, and each source keeps its own count.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bareDoi, forwardVerdict, markInLibrary, rankRows, rowFromEuropePmc, rowFromOpenAlex, snowballHop, withoutSeen } from './snowball.js';

test('a DOI is compared bare, whichever way it arrives', () => {
    assert.equal(bareDoi('https://doi.org/10.1542/PIR.2020-001883'), '10.1542/pir.2020-001883');
    assert.equal(bareDoi('doi: 10.1542/pir.2020-001883'), '10.1542/pir.2020-001883');
    assert.equal(bareDoi(''), '');
});

test('a row keeps the source that returned it, and never borrows the other one', () => {
    const oa = rowFromOpenAlex({ id: 'https://openalex.org/W1', doi: 'https://doi.org/10.1/x', title: 'A paper', publication_year: 2021, cited_by_count: 83, primary_location: { source: { display_name: 'Archives' } } });
    assert.equal(oa.source, 'OpenAlex');
    assert.equal(oa.citedBy, 83);
    assert.equal(oa.doi, '10.1/x');
    const epmc = rowFromEuropePmc({ id: '34725219', doi: '10.1/x', title: 'A paper', pubYear: '2021', citedByCount: 36, journalAbbreviation: 'Arch' });
    assert.equal(epmc.source, 'Europe PMC');
    assert.equal(epmc.citedBy, 36);
    // The same paper with two different counts is two rows, not one averaged number.
    assert.notEqual(oa.citedBy, epmc.citedBy);
});

test('rows are ranked by citations, then by year, with the uncited last', () => {
    const rows = [
        { title: 'a', citedBy: 5, year: 2020 },
        { title: 'b', citedBy: 40, year: 2018 },
        { title: 'c', citedBy: null, year: 2024 },
        { title: 'd', citedBy: 5, year: 2022 },
    ];
    assert.deepEqual(rankRows(rows).map((r) => r.title), ['b', 'd', 'a', 'c']);
});

test('an empty forward list on a recent paper is age, not unimportance', () => {
    const recent = forwardVerdict({ seedYear: 2025, forwardCount: 0, nowYear: 2026 });
    assert.equal(recent.reason, 'recent');
    assert.match(recent.note, /recent/);
    const old = forwardVerdict({ seedYear: 2015, forwardCount: 0, nowYear: 2026 });
    assert.equal(old.reason, 'none');
    const few = forwardVerdict({ seedYear: 2025, forwardCount: 2, nowYear: 2026 });
    assert.equal(few.thin, true);
    assert.equal(few.reason, 'recent');
    const plenty = forwardVerdict({ seedYear: 2015, forwardCount: 40, nowYear: 2026 });
    assert.equal(plenty.thin, false);
    assert.equal(plenty.reason, 'plenty');
});

test('a paper already in the library is marked, by DOI or by title', () => {
    const rows = [{ doi: '10.1/x', title: 'One' }, { doi: '', title: 'Two: a subtitle' }];
    const marked = markInLibrary(rows, [{ doi: 'https://doi.org/10.1/X' }, { title: 'two a subtitle' }]);
    assert.equal(marked[0].inLibrary, true);
    assert.equal(marked[1].inLibrary, true);
    assert.equal(markInLibrary(rows, [])[0].inLibrary, false);
});

test('a second hop does not show what the first hop already showed', () => {
    const seen = new Set(['10.1/x']);
    const left = withoutSeen([{ doi: '10.1/x' }, { doi: '10.1/y' }], seen);
    assert.deepEqual(left.map((r) => r.doi), ['10.1/y']);
});

test('a source that fails leaves its own rows empty and does not sink the other one', async () => {
    const calls = [];
    const fetchImpl = async (url) => {
        calls.push(url);
        if (String(url).includes('openalex.org/works?filter=openalex:')) {
            return { ok: true, json: async () => ({ results: [{ id: 'https://openalex.org/W9', doi: 'https://doi.org/10.1/ref', title: 'A cited paper', publication_year: 2019, cited_by_count: 12 }] }) };
        }
        if (String(url).includes('filter=cites:')) return { ok: false, status: 503, json: async () => ({}) };
        if (String(url).includes('europepmc')) return { ok: false, status: 500, json: async () => ({}) };
        return { ok: true, json: async () => ({ results: [] }) };
    };
    const seed = { doi: '10.1/seed', openAlexId: 'W1', year: 2020, authors: [], referencedWorks: ['W9'] };
    const out = await snowballHop(seed, { fetchImpl });
    assert.equal(out.sources.openalex.ok, false, 'OpenAlex says it failed');
    assert.equal(out.sources.europepmc.ok, false, 'Europe PMC says it failed');
    assert.equal(out.forward.length, 0);
    assert.ok(out.forwardVerdict, 'the panel still gets a verdict on the forward list');
});

test('a rate limit is retried once before a source is called failed', async () => {
    let calls = 0;
    const fetchImpl = async () => {
        calls += 1;
        if (calls === 1) return { ok: false, status: 429, json: async () => ({}) };
        return { ok: true, json: async () => ({ results: [{ id: 'https://openalex.org/W2', title: 'Back', publication_year: 2019, cited_by_count: 7 }] }) };
    };
    const seed = { doi: '10.1/seed', openAlexId: 'W1', year: 2020, authors: [], referencedWorks: ['W2'] };
    const out = await snowballHop(seed, { fetchImpl });
    assert.equal(out.sources.openalex.ok, true, 'the second try answered, so the source is not called failed');
    assert.ok(out.backward.length >= 1);
    assert.equal(out.backward[0].citedBy, 7, 'the count comes through, so the row is not ranked as uncited');
});

test('a record with no title is not put in the lists, and never added to a library blank', async () => {
    const fetchImpl = async (url) => {
        if (String(url).includes('europepmc') && String(url).includes('/references')) {
            return { ok: true, json: async () => ({ referenceList: { reference: [
                { id: '1', title: '', doi: '10.1/blank' },
                { id: '2', title: 'A real reference', doi: '10.1/real' },
            ] } }) };
        }
        if (String(url).includes('europepmc')) return { ok: true, json: async () => ({ resultList: { result: [{ pmid: '1', citedByCount: 0 }] }, citationList: { citation: [] } }) };
        return { ok: false, status: 429, json: async () => ({}) };
    };
    const seed = { doi: '10.1/seed', openAlexId: 'W1', year: 2020, authors: [], referencedWorks: [] };
    const out = await snowballHop(seed, { fetchImpl });
    assert.deepEqual(out.backward.map((r) => r.doi), ['10.1/real']);
});
