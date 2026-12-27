// Journal profiles: what one journal's own author guidelines say, stored as
// data the app can check a manuscript against, with the page each fact came
// from and the date it was checked. A profile is a record of what was read,
// never a guess: a field the guidelines do not state is left empty and the
// app says so instead of filling it in.
//
// Seeded with the five journals shortlisted for the orphanage-infant growth
// study. Every field below was read on 17 December 2026 from the page named
// in its `src`; prices, limits and policies change, so the app shows the date
// and the link next to what it says.
//
// Also here: ranking a manuscript against profiles (with the reason for the
// order), preparing a journal-specific version of the manuscript, and reading
// a journal's guidelines page the user pasted to build a profile for a journal
// the app did not suggest.
//
// Pure functions apart from fetchGuidelines, which needs the network.

import { detectDesign, sectionSpans, splitSections, unmatchedHeadings } from './manuscript.js';
import { STATEMENT_TESTS, bodyLines, figureCounts, needsRegistration, paperTitle, statementsIn, stripPageMarks } from './papertext.js';
import { abstractBody, paperCounts } from './wordcount.js';
import { correctText } from './suggestguard.js';
import { layerA } from './writingLayers.js';
import { parseReferenceList } from './verifier.js';
import { statementDrafts, suggestKeywords } from './fixes.js';

import {
  CHECKED_ON, SEEDED_PROFILES, STATEMENT_KEYS, emptyProfile,
} from './journalProfiles.data.js';

export { CHECKED_ON, SEEDED_PROFILES, STATEMENT_KEYS, STATEMENT_TESTS, emptyProfile };

/** One fact with its source page, as the profiles in the data file use it. */
const f = (v, src, note = '') => ({ v, src, ...(note ? { note } : {}) });


/**
 * A journal of the regional list as a profile: its name and address, and nothing said of its limits, because
 * its guidelines were not read. It is prepared like any other, and the author fills in what its page says.
 */
export function localProfile(j) {
  const known = SEEDED_PROFILES.find((p) => p.id === j.id || p.name.toLowerCase() === j.name.toLowerCase());
  return known || {
    ...emptyProfile(), id: `local-${j.id}`, name: j.name, short: j.name, publisher: j.publisher || '', guidelinesUrl: j.url, local: true,
    articleTypes: [{ id: 'research', name: 'Research article', words: null, abstractWords: null }],
    indexing: (j.seenIn || []).filter((n) => n !== 'PubMed Central').map((name) => ({ name, verified: false })),
    notes: ['The limits of this journal have not been read yet: open its page, or add its guidelines below, and they are checked too.'],
  };
}

/** Every profile on the device: the seeded ones, then any the author added. */
export function allProfiles(own = []) {
  const seeded = SEEDED_PROFILES;
  const seen = new Set(seeded.map((p) => p.id));
  return [...seeded, ...(own || []).filter((p) => p && p.id && !seen.has(p.id))];
}

/** The article type a paper is written as, or the profile's first type. */
export function articleTypeOf(profile, id = 'research') {
  return (profile?.articleTypes || []).find((t) => t.id === id) || profile?.articleTypes?.[0] || null;
}

/** The journal's charge in a few words. A fee whose amount was not on the page is still a fee. */
export function feeWords(apc) {
  if (!apc) return 'Fee not stated';
  if (apc.usd === 0) return 'Free';
  if (apc.usd != null) return `$${Number(apc.usd).toLocaleString()}`;
  return apc.short || 'Fee charged, amount not read';
}

/** A profile field's value, whether it is a plain fact record or a bare value. */
export const valueOf = (field) => (field && typeof field === 'object' && 'v' in field ? field.v : field);

// ---------------------------------------------------------------- ranking

import { countWords } from './wordcount.js';

/**
 * What the manuscript is, for fitting it against a journal.
 *
 * The word count is the one the app shows everywhere else: every word before
 * the reference list, from paperWords(), the same number the editor and the
 * project header show. A count the user cannot check against another screen is
 * worse than no count, so the basis is named and returned with the number.
 *
 * The main text is the Introduction to the Conclusion when the paper's headings
 * are recognised. When they are not (a thesis with numbered chapters, say), the
 * app does not quietly add up the parts it happened to find: it falls back to
 * every word except the abstract and the references, says so, and names the
 * sections it could not find.
 *
 * `project` is what the project already knows about the paper ({ title, design }),
 * so this page and the project header name the same title and the same study design.
 */
export function paperFacts(text, project = {}) {
  const t = stripPageMarks(String(text || '').replace(/\r/g, ''));
  const sections = splitSections(t);
  // One counter, one definition each: see src/lib/wordcount.js. The headline
  // number is the words before the reference list, the same number the project
  // header, the editor and the journal fit page show.
  const counts = paperCounts(t);
  const total = counts.withoutReferences;
  const parts = ['introduction', 'methods', 'results', 'discussion', 'conclusion'];
  const found = parts.filter((k) => String(sections[k] || '').trim().length > 0);
  const missing = parts.filter((k) => !found.includes(k));
  const complete = missing.length === 0;
  // The heading the app actually used for each section, and the headings it
  // could not place, so a paper it does not recognise says so by name.
  const headingOf = {};
  for (const span of sectionSpans(t)) if (span.heading) headingOf[span.id] = span.heading.trim();
  const unmatched = unmatchedHeadings(t);
  const abstract = abstractBody(t);
  const abstractWords = counts.abstract;
  const mainWords = counts.mainText;
  const refs = parseReferenceList(sections.references || '');
  // Keywords are one line under the abstract. When the headings after them are
  // not recognised the section swallows the body, so only the first line counts
  // and a list longer than a journal would allow is treated as unknown.
  const kwLine = String(sections.keywords || '').split('\n').map((l) => l.trim()).find(Boolean) || '';
  const kwList = kwLine.split(/[;,،]/).map((s) => s.trim()).filter(Boolean);
  const keywords = kwList.length <= 20 ? kwList : [];
  const { figures, tables } = figureCounts(t);
  const title = String(project?.title || '').trim() || paperTitle(t);
  const design = project?.design || detectDesign(t, [title, sections.abstract, sections.methods, sections.front, bodyLines(t)]);
  return {
    title,
    abstract,
    abstractWords,
    words: total,
    mainWords,
    mainBasis: 'main text: every word before the references, except the abstract',
    counts,
    sectionsFound: found,
    sectionsMissing: missing,
    headings: headingOf,
    unmatchedHeadings: unmatched,
    sectionsComplete: complete,
    references: refs.length,
    keywords,
    figures,
    tables,
    statements: statementsIn(t),
    // Registration is asked of trials and systematic reviews only.
    notNeeded: needsRegistration(design?.id) ? [] : ['registration'],
    design: design?.id || 'study',
    designName: design?.en || 'Study design not named',
    terms: suggestKeywords({ title, abstract, text: t.slice(0, 20000) }),
  };
}

/** The abstract alone: a keywords line under it ends it. */
function abstractOnly(sectionText) {
  const out = [];
  for (const raw of String(sectionText || '').split('\n')) {
    const line = raw.trim();
    if (/^key\s*words?\s*[:：-]/i.test(line)) break;
    out.push(raw);
  }
  return out.join('\n').trim();
}

/**
 * How well a journal's scope covers this manuscript, 0–100, with a reason that
 * quotes the journal's own scope and says which of the paper's terms it covers:
 * "health" on its own justifies nothing.
 */
export function scopeFit(profile, facts) {
  const stated = String(valueOf(profile?.scope) || '');
  const scope = stated.toLowerCase();
  if (!scope) return { score: 50, reason: 'The journal states no scope on the page checked.', matched: [], terms: 0 };
  // One word at a time: a MeSH term such as "Child, Institutionalized" has to
  // be able to meet the word "children" in a journal's scope.
  const words = [...new Set([
    ...(facts.terms || []).flatMap((term) => String(term).toLowerCase().split(/[^a-z]+/)),
    ...String(facts.title || '').toLowerCase().split(/[^a-z]+/),
  ])].filter((w) => w && w.length > 3);
  if (!words.length) return { score: 50, reason: 'Not enough of the paper was read to compare it with the scope.', matched: [], terms: 0 };
  const matched = words.filter((w) => scope.includes(w.slice(0, 6)));
  const quote = stated.length > 170 ? `${stated.slice(0, 167).trim()}…` : stated;
  const score = Math.round(Math.min(100, 40 + (matched.length / words.length) * 120));
  const reason = matched.length
    ? `The journal's scope: "${quote}" It names ${matched.length} of the paper's ${words.length} main terms: ${matched.slice(0, 5).join(', ')}.`
    : `The journal's scope: "${quote}" None of the paper's ${words.length} main terms appear in it as written.`;
  return { score, reason, matched, terms: words.length };
}

/**
 * Fit, price and quality for one journal, with the reasons behind the order.
 * `budget` is the most the author will pay in US dollars (null for no limit).
 */
export function fitProfile(profile, facts, { budget = null, wantIndexing = [] } = {}) {
  const type = articleTypeOf(profile);
  const reasons = [];
  let score = 0;

  const scope = scopeFit(profile, facts);
  score += scope.score * 0.45;
  reasons.push({ kind: 'fit', text: `Scope: ${scope.reason}`, weight: scope.score });

  const maxWords = Number(valueOf(type?.words)) || null;
  const counted = Number(facts.mainWords ?? facts.words) || 0;
  if (maxWords && counted) {
    if (counted <= maxWords) {
      score += 15;
      reasons.push({ kind: 'fit', text: `Length: ${counted.toLocaleString()} words (${facts.mainBasis}) fits the ${maxWords.toLocaleString()}-word limit.`, weight: 15 });
    } else {
      const over = counted - maxWords;
      score -= Math.min(20, Math.round((over / maxWords) * 40));
      reasons.push({ kind: 'fit', text: `Length: ${over.toLocaleString()} words over the ${maxWords.toLocaleString()}-word limit (${counted.toLocaleString()} words, ${facts.mainBasis}), so it would need cutting.`, weight: -10 });
    }
    if (!facts.sectionsComplete) {
      reasons.push({ kind: 'fit', text: `Counted on the whole text because these headings were not found: ${facts.sectionsMissing.join(', ')}. That is the stricter count.` });
    }
  } else {
    reasons.push({ kind: 'fit', text: 'Length: the journal sets no main-text limit for this article type on the page checked.' });
  }

  const maxAbstract = Number(valueOf(type?.abstractWords)) || null;
  if (maxAbstract && facts.abstractWords) {
    if (facts.abstractWords <= maxAbstract) {
      score += 8;
      reasons.push({ kind: 'fit', text: `Abstract: ${facts.abstractWords} words fits the ${maxAbstract}-word limit.`, weight: 8 });
    } else {
      score -= 8;
      reasons.push({ kind: 'fit', text: `Abstract: ${facts.abstractWords} words is ${facts.abstractWords - maxAbstract} over the ${maxAbstract}-word limit.`, weight: -8 });
    }
  }

  const style = profile.referenceStyle?.id;
  if (style === 'vancouver' && /\b[A-Z][a-z]+ et al\.?,? \(?\d{4}\)/.test(facts.abstract + facts.title) === false) {
    reasons.push({ kind: 'fit', text: `References: ${profile.referenceStyle.name}.` });
  } else if (profile.referenceStyle) {
    reasons.push({ kind: 'fit', text: `References: ${profile.referenceStyle.name}.` });
  }

  const required = (profile.statements || []).filter((s) => s.required && !(facts.notNeeded || []).includes(s.key)).map((s) => s.key);
  const missing = required.filter((k) => !facts.statements[k]);
  if (required.length) {
    const have = required.length - missing.length;
    score += (have / required.length) * 10;
    reasons.push({
      kind: 'fit',
      text: missing.length
        ? `Statements: ${have} of ${required.length} required declarations are in the paper; missing ${missing.join(', ')}.`
        : `Statements: all ${required.length} required declarations are in the paper.`,
      weight: 10,
    });
  }

  const apc = profile.apc?.usd ?? null;
  if (apc === 0) {
    score += 18;
    reasons.push({ kind: 'price', text: 'Price: no article processing charge.' });
  } else if (apc != null) {
    if (budget != null) {
      if (apc <= budget) {
        score += 12;
        reasons.push({ kind: 'price', text: `Price: $${apc.toLocaleString()} is within your $${budget.toLocaleString()} budget.` });
      } else {
        score -= 25;
        reasons.push({ kind: 'price', text: `Price: $${apc.toLocaleString()} is above your $${budget.toLocaleString()} budget.` });
      }
    } else {
      score += apc <= 1000 ? 8 : apc <= 2000 ? 4 : 0;
      reasons.push({ kind: 'price', text: `Price: $${apc.toLocaleString()} (${profile.apc.band || 'as published'}).` });
    }
  } else {
    reasons.push({ kind: 'price', text: profile.apc ? `Price: ${feeWords(profile.apc).replace(/^F/, 'f')}. ${valueOf(profile.apc.text) || ''}`.trim() : 'Price: the journal does not state a charge on the page checked.' });
  }

  const indexed = (profile.indexing || []).filter((i) => i.verified).map((i) => i.name);
  if (indexed.length) {
    score += Math.min(10, indexed.length * 3);
    reasons.push({ kind: 'quality', text: `Indexed in: ${indexed.join(', ')} (checked ${profile.checkedOn}).`, weight: indexed.length * 3 });
  }
  const wanted = (wantIndexing || []).filter(Boolean);
  const hasWanted = wanted.filter((w) => indexed.some((n) => n.toLowerCase().includes(w.toLowerCase())));
  if (wanted.length) {
    reasons.push({
      kind: 'quality',
      text: hasWanted.length === wanted.length
        ? `Indexed where you asked: ${hasWanted.join(', ')}.`
        : `Not indexed where you asked (${wanted.filter((w) => !hasWanted.includes(w)).join(', ')}), as far as the pages checked say.`,
    });
  }
  if (profile.review) reasons.push({ kind: 'quality', text: `Review: ${valueOf(profile.review)}` });

  return { profile, score: Math.round(Math.max(0, Math.min(100, score))), reasons, apc, indexed, missing };
}

/**
 * Journals in the order that fits this manuscript, each with its reasons.
 * Filters drop a journal rather than reorder it, so the list never shows
 * something the author ruled out.
 */
export function rankProfiles(profiles, facts, { budget = null, wantIndexing = [], maxApc = null, freeOnly = false, articleType = 'research' } = {}) {
  const list = [];
  for (const profile of profiles || []) {
    const apc = profile.apc?.usd ?? null;
    if (freeOnly && apc !== 0) continue;
    if (maxApc != null && apc != null && apc > maxApc) continue;
    if (articleType && !(profile.articleTypes || []).some((t) => t.id === articleType)) continue;
    list.push(fitProfile(profile, facts, { budget, wantIndexing }));
  }
  return list.sort((a, b) => b.score - a.score || (a.apc ?? 1e9) - (b.apc ?? 1e9));
}

// ---------------------------------------------------------------- preparing the paper

const trimTo = (text, max) => {
  const sentences = String(text || '').split(/(?<=[.!?])\s+/).filter(Boolean);
  let out = '';
  for (const s of sentences) {
    if (countWords(`${out} ${s}`) > max) break;
    out = `${out} ${s}`.trim();
  }
  return out || sentences[0] || '';
};

/**
 * The paper's abstract in the shape this journal asks for. The app does not
 * rewrite the science: it moves the paper's own sentences under the headings
 * the journal requires, and says how the word count stands. When the abstract
 * is over the limit it offers a shorter version built from the paper's own
 * sentences, as a change the author sees before using it.
 */
export function shapeAbstract(abstract, profile, articleType = 'research', { ownLimit = 0 } = {}) {
  const type = articleTypeOf(profile, articleType);
  const style = valueOf(type?.abstractStyle) || 'unstructured';
  const stated = Number(valueOf(type?.abstractWords)) || null;
  // The limit the author read on the journal's page counts when the app could not read one.
  const limit = stated || Number(ownLimit) || null;
  const text = String(abstract || '').trim();
  const words = countWords(text);
  const out = { style, limit, unread: !stated, words, over: limit ? Math.max(0, words - limit) : 0, text, shaped: text, changes: [] };
  if (!text) return out;

  // The paper's labels, whether each starts a line or sits inside a paragraph.
  const labels = text.match(/(?:^|[\n.])\s*(background|introduction|objectives?|aims?|methods?|materials and methods|results?|findings|conclusions?)\s*[:：]/gi) || [];
  const alreadyStructured = labels.length >= 3;
  // The headings this journal asks for, in its own words: EMHJ says Aims, PAMJ says Conclusion.
  const asked = type?.abstractSections?.length >= 4 ? type.abstractSections : ['Background', 'Methods', 'Results', 'Conclusions'];
  const headed = (key) => asked.find((x) => (key === 'Aims' ? /^(aims?|objectives?)$/i : new RegExp(`^${key.slice(0, 6)}`, 'i')).test(x)) || (key === 'Aims' ? headed('Background') : key);
  const aimsApart = headed('Aims') !== headed('Background');
  const AIM = /\b(?:aim(?:s|ed)?|objectives?|purpose|sought|set out)\b|^(?:we|this study|the study) (?:assess|examin|determin|investigat|estimat|evaluat|measur)\w*\b/i;
  const under = (groups) => {
    const parts = {};
    for (const [key, words1] of Object.entries(groups)) { const h = headed(key); if (words1) parts[h] = `${parts[h] || ''} ${words1}`.trim(); }
    // The aim, said in the background, stands under the heading the journal gives it.
    for (const from of aimsApart ? [headed('Background'), headed('Methods')] : []) {
      if (!parts[from] || parts[headed('Aims')]) continue;
      const all = parts[from].split(/(?<=[.!?])\s+/);
      const aims = all.filter((x) => AIM.test(x));
      if (aims.length && aims.length < all.length) { parts[from] = all.filter((x) => !aims.includes(x)).join(' '); parts[headed('Aims')] = aims.join(' '); }
    }
    return asked.filter((h) => parts[h]).map((h) => [h, parts[h]]);
  };
  let parted = null;
  const print = (rows) => rows.map(([h, x]) => `${h}: ${x}`).join('\n');

  if (style === 'structured') {
    if (alreadyStructured) {
      // The paper's own labels are read wherever they sit, in one line or
      // several, and each part keeps the paper's words without the label.
      const map = { background: 'Background', introduction: 'Background', objective: 'Aims', objectives: 'Aims', aim: 'Aims', aims: 'Aims', method: 'Methods', methods: 'Methods', 'materials and methods': 'Methods', result: 'Results', results: 'Results', findings: 'Results', conclusion: 'Conclusions', conclusions: 'Conclusions' };
      const LABEL = /(?:^|\s)(background|introduction|objectives?|aims?|methods?|materials and methods|results?|findings|conclusions?)\s*[:：]\s*/gi;
      const marks = [...text.matchAll(LABEL)];
      const parts = {};
      marks.forEach((m, i) => {
        const key = map[m[1].trim().toLowerCase()];
        const from = m.index + m[0].length;
        const to = i + 1 < marks.length ? marks[i + 1].index : text.length;
        const body = text.slice(from, to).trim();
        if (key && body) parts[key] = `${parts[key] || ''} ${body}`.trim();
      });
      parted = under(parts);
      out.shaped = print(parted);
      out.changes.push({ what: 'Abstract headings', note: `Kept the paper's own sentences under ${parted.map(([h]) => h).join(', ')}.` });
    } else {
      // One paragraph: put the paper's own sentences under the headings the journal wants.
      const sentences = text.split(/(?<=[.!?])\s+/).filter(Boolean);
      const n = sentences.length;
      const cut = (from, to) => sentences.slice(from, to).join(' ');
      // One sentence at least per heading, and the closing sentence kept for
      // the conclusion, so no heading is left empty while another holds all of it.
      const b = Math.max(1, Math.min(Math.round(n * 0.2), n - 3));
      const m = Math.max(b + 1, Math.min(Math.round(n * 0.5), n - 2));
      const r = Math.max(m + 1, Math.min(Math.round(n * 0.9), n - 1));
      const groups = n >= 4
        ? { Background: cut(0, b), Methods: cut(b, m), Results: cut(m, r), Conclusions: cut(r, n) }
        : { Background: cut(0, 1), Methods: cut(1, Math.max(1, n - 1)), Conclusions: cut(Math.max(1, n - 1), n) };
      const bare = (v) => String(v || '').replace(/^\s*(background|introduction|objectives?|aims?|methods?|results?|findings|conclusions?)\s*[:：]\s*/i, '').trim();
      parted = under(Object.fromEntries(Object.entries(groups).map(([k, x]) => [k, bare(x)])));
      out.shaped = print(parted);
      out.changes.push({
        what: 'Abstract structure',
        note: `The abstract was one paragraph. The app placed its own sentences under the headings the journal asks for: check that each sentence sits under the right one${n < 4 ? ', and write a Results sentence if the paper has one' : ''}.`,
      });
    }
  } else if (alreadyStructured) {
    out.shaped = text.replace(/(?:^|\n)\s*(background|introduction|objectives?|aims?|methods?|results?|conclusions?)\s*[:：]\s*/gi, ' ').replace(/\s+/g, ' ').trim();
    out.changes.push({ what: 'Abstract structure', note: 'The journal asks for an unstructured abstract: the headings were taken out and the sentences kept.' });
  }

  // The writing rules the language check uses, on the words the journal will read first: Zscores is Z-scores.
  const tidy = layerA(out.shaped.replace(/\n/g, ' \u2029 '));
  if (tidy.fixes.length) {
    out.shaped = tidy.text.replace(/ ?\u2029 ?/g, '\n');
    if (parted) parted = parted.map(([h, x]) => [h, layerA(x).text]);
    out.changes.push({ what: 'Abstract wording', note: `Put right by the writing rules: ${[...new Set(tidy.fixes.filter((x) => x.rule !== 'double-space').map((x) => `${x.from.trim()} to ${x.to.trim()}`))].slice(0, 6).join(', ')}.` });
  }

  // The shaped abstract is what the copy carries, so the count that decides the
  // limit is the count of the shaped text, not of the text that went in. A
  // structured abstract is longer than its source by the headings it gained, and
  // a limit checked against the source let 656 words through against a 250-word
  // limit while the note said it had stopped at the limit.
  out.words = countWords(out.shaped);
  out.over = limit ? Math.max(0, out.words - limit) : 0;
  // Sentences go one by one, from the longest part, and every heading the journal asks for stays.
  if (limit && out.over > 0 && parted?.length) {
    const rows = parted.map(([h, x]) => [h, x.split(/(?<=[.!?])\s+/).filter(Boolean)]);
    const count = () => countWords(print(rows.map(([h, x]) => [h, x.join(' ')])));
    // The first sentence of a part and any with the main p value or interval go last.
    const weight = (s, i) => (i === 0 ? 4 : 0) + (/\bp\s*[=<>]|\bCI\b|\d%/i.test(s) ? 2 : 0);
    while (count() > limit) {
      const options = rows.flatMap(([, x], r) => (x.length > 1 ? x.map((s, i) => ({ r, i, w: weight(s, i), size: countWords(x.join(' ')) })) : []));
      if (!options.length) break;
      const go = options.sort((a, b) => a.w - b.w || b.size - a.size || b.i - a.i)[0];
      rows[go.r][1].splice(go.i, 1);
    }
    if (count() <= limit) {
      const was = out.words;
      out.shaped = print(rows.map(([h, x]) => [h, x.join(' ')]));
      out.trimmed = out.shaped; out.words = countWords(out.shaped); out.over = 0;
      out.changes.push({ what: 'Abstract length', note: `${was} words against a ${limit}-word limit. Whole sentences were left out, the least needed first, and it now has ${out.words} words under every heading: read it before using it, because something will be missing.` });
    }
  }
  if (limit && out.over > 0) {
    const trimmed = trimTo(out.shaped.replace(/^(Background|Aims?|Objectives?|Methods|Results|Conclusions?): /gm, ''), limit);
    const trimmedWords = countWords(trimmed);
    if (trimmedWords > 0 && trimmedWords <= limit) {
      // The cut version is the copy's abstract, and the note says what it did.
      out.trimmed = trimmed;
      out.shaped = trimmed;
      out.words = trimmedWords;
      out.over = 0;
      out.changes.push({
        what: 'Abstract length',
        note: `${words} words against a ${limit}-word limit. The version below keeps the paper's own opening sentences and stops at ${trimmedWords} words${out.style === 'structured' ? ', with the headings dropped so the length fits' : ''}: read it before using it, because something will be missing.`,
      });
    } else {
      // It cannot cut without losing a sentence it would have to keep, so it says
      // so instead of claiming a limit it did not meet.
      out.changes.push({
        what: 'Abstract length',
        note: `This abstract is ${out.words} words against a ${limit}-word limit, and the app could not cut it to the limit without dropping a sentence from the middle. The abstract below is the paper's own, at its real length: shorten it yourself before you submit.`,
      });
    }
  }
  return out;
}

// The copy's abstract, when a journal limit made it a different length from the
// author's. Named as the copy's, so the two numbers cannot be read as one.
function replaceAbstractNote(abstract, facts) {
  const words = Number(abstract && abstract.words);
  if (!Number.isFinite(words) || words === facts.abstractWords) return '';
  // Two facts, said as two facts: the author's abstract, and this copy's. It does
  // not claim the copy met the journal's limit, because whether it did is the
  // shaper's business and not this line's.
  const how = words < facts.abstractWords ? 'shorter' : 'longer';
  return `Abstract in this copy: ${words} words (the author's abstract is ${facts.abstractWords}; this copy's is ${how})`;
}

/**
 * A statement the paper does not make is offered, never stated: the author confirms it.
 * The copy carries it in brackets until then (24 Dec 2026).
 */
// An approval or a consent is never worded for the author: the copy asks for the facts.
const ASKED_OF_AUTHOR = {
  ethics: '[Name the ethics committee, the approval number and the date, or say why no approval was needed.]',
  consent: '[Say who gave consent and how, or why none was asked.]',
};
const ifTrue = (draft) => (/\[/.test(draft) ? `[Add if true] ${draft}` : `[Add if true: ${draft}]`);

/** Which tables and figures a journal with a low limit should see: who took part, then those that name what the title names. */
export function tablesToKeep(text, title = '', most = 5) {
  const seen = new Set();
  const all = String(text || '').split('\n').map((l) => l.trim().match(/^((?:Table|Figure)\s*\(?\d+(?:\.\d+)?\)?)\s*[:.\-–]?\s*(\S.{4,140})/i)).filter(Boolean)
    .map((m) => ({ id: m[1].replace(/\s+/g, ' '), says: m[2].replace(/\s*\|.*$/, '').replace(/[.\s]+$/, '') }))
    // The list of tables on the first pages gives each caption with its page number.
    .filter((x) => !/\.{3,}|\s\d{1,3}$/.test(x.says)).filter((x) => { const k = x.id.toLowerCase(); if (seen.has(k)) return false; seen.add(k); return true; });
  const main = new Set(String(title).toLowerCase().match(/[a-z]{5,}/g)?.map((w) => w.slice(0, 6)) || []);
  const score = (x) => (/characteristic|participants|demographic|socio/i.test(x.says) ? 1 : 0) + (x.says.toLowerCase().match(/[a-z]{5,}/g) || []).filter((w) => main.has(w.slice(0, 6))).length + (/regression|adjusted|associat|predict|factor/i.test(x.says) ? 1 : 0);
  const best = all.map((x, i) => ({ ...x, i, s: score(x) })).sort((a, b) => b.s - a.s || a.i - b.i).slice(0, most).sort((a, b) => a.i - b.i);
  return { total: all.length, keep: best.map((x) => `${x.id}, ${x.says.slice(0, 70)}`) };
}

/**
 * The journal-specific version of the manuscript: what to send, and what changes.
 *
 * The title page states the author's own document, never the copy it is stapled
 * to. A number about the research is measured on the research; the copy's added
 * title page, keywords line and declarations are the app's words, not the
 * author's, and they must never enter a count a journal reads as a declaration
 * about the manuscript. When the copy's abstract is trimmed for a journal limit,
 * that is a different fact and it is labelled as the copy's, beside the
 * document's own abstract count.
 */
export function prepareForJournal(text, profile, { articleType = 'research', thesis = false, project = {}, corrections = [], ownLimit = 0 } = {}) {
  const t = stripPageMarks(String(text || '').replace(/\r/g, ''));
  const facts = paperFacts(t, project);
  const type = articleTypeOf(profile, articleType);
  const sections = splitSections(t);
  // The abstract never says more than the corrected results do (24 Dec 2026).
  const held = correctText(facts.abstract, corrections);
  const abstract = shapeAbstract(held.text, profile, articleType, { ownLimit });
  abstract.corrected = held.fixed;
  if (held.fixed.length) abstract.changes.unshift({ what: 'A result that does not hold after correction', note: `The abstract called it significant. ${held.fixed.map((c) => `${c.sentence}${c.swap ? ` The p value to report is that of ${c.swap.test} (${c.swap.to}).` : ''}`).join(' ')} The abstract below says so in the same place, so it does not grow. Change the same sentence in your paper too.` });
  const required = (profile.statements || []).filter((s) => s.required);
  const statements = required.map((s) => {
    const present = Boolean(facts.statements[s.key]);
    const needed = !facts.notNeeded.includes(s.key);
    const drafts = present || !needed ? [] : statementDrafts(s.key === 'conflicts' ? 'conflicts' : s.key, { thesis });
    return {
      key: s.key,
      label: (STATEMENT_KEYS.find(([k]) => k === s.key) || [, s.key])[1],
      required: needed,
      needed,
      present,
      note: s.note || '',
      draft: !drafts.length ? '' : ASKED_OF_AUTHOR[s.key] || ifTrue(drafts[0][1]),
      src: s.src,
    };
  });

  const keywords = valueOf(type?.keywords) || null;
  const keywordLine = facts.keywords.length
    ? `Keywords: ${facts.keywords.join('; ')}`
    : `Keywords: ${suggestKeywords({ title: facts.title, abstract: facts.abstract, text: t }).join('; ')}`;

  const limits = [
    { what: 'Main text without the abstract', value: facts.mainWords, limit: Number(valueOf(type?.words)) || null },
    { what: 'Abstract', value: facts.abstractWords, limit: abstract.limit },
    { what: 'References', value: facts.references, limit: Number(valueOf(type?.references)) || null },
    { what: 'Keywords', value: facts.keywords.length, limit: valueOf(type?.keywords)?.max || null, min: valueOf(type?.keywords)?.min || null },
    { what: 'Figures and tables', value: facts.figures + facts.tables, limit: Number(valueOf(type?.figures)) || null },
  ].map((row) => ({ ...row, over: row.limit ? Math.max(0, row.value - row.limit) : 0, under: row.min ? Math.max(0, row.min - row.value) : 0 }));

  const shown = facts.figures + facts.tables;
  const most = Number(valueOf(type?.figures)) || 0;
  const choice = most && shown > most ? tablesToKeep(t, facts.title, most) : null;
  const checklist = (profile.checklist || []).map((item) => ({ item, done: null }));
  const titlePage = [
    `Title: ${facts.title || '[title]'}`,
    'Authors: [full names, in the journal\'s order]',
    'Affiliations: [institution, city, country]',
    'Corresponding author: [name, address, email]',
    `Word count: ${facts.mainWords.toLocaleString()} main text, ${facts.abstractWords} abstract`,
    // The copy's abstract is only its own number when the journal's limit made it
    // a different length from the document's; then it is said so, here.
    ...(replaceAbstractNote(abstract, facts) ? [replaceAbstractNote(abstract, facts)] : []),
    `Number of keywords: ${facts.keywords.length || '[to add]'}`,
    `Figures: ${facts.figures}; Tables: ${facts.tables}; References: ${facts.references}`,
  ].join('\n');

  const changes = [
    ...abstract.changes,
    ...(most && shown > most ? [{ what: 'Tables and figures', note: `Your paper has ${shown} tables and figures and this journal takes ${most}. The copy still holds all of them, because which to keep is yours to choose.${choice.keep.length ? ` To keep, going by your title: ${choice.keep.join('; ')}. The others can go to a supplementary file, with their main numbers said in the text.` : ''}` }] : []),
    ...(keywords ? [{ what: 'Keywords', note: `The journal asks for ${keywords.min ? `at least ${keywords.min}` : 'up to'} ${keywords.max ? `and at most ${keywords.max}` : ''} keywords${keywords.note ? ` (${keywords.note})` : ''}; the paper lists ${facts.keywords.length}.`, after: keywordLine }] : []),
    ...statements.filter((s) => s.needed && !s.present).map((s) => ({ what: `${s.label} statement`, note: `Required by the journal and missing from the paper.`, after: s.draft })),
    ...(profile.referenceStyle ? [{ what: 'Reference style', note: profile.referenceStyle.name }] : []),
  ];

  return {
    profile,
    articleType: type,
    facts,
    titlePage,
    abstract,
    keywords: keywordLine,
    statements,
    limits,
    references: {
      style: profile.referenceStyle || null,
      count: facts.references,
      limit: Number(valueOf(type?.references)) || null,
    },
    checklist,
    changes,
    preparedOn: new Date().toISOString().slice(0, 10),
  };
}

// ---------------------------------------------------------------- adding a journal

/**
 * Read a journal's guidelines page into a profile draft. Every value found is
 * kept with the words it came from, and a field the page does not state stays
 * empty: the author sees what was read and can correct it before saving.
 * Works on the page's text, however the app got it (fetched or pasted).
 */
export function profileFromGuidelines(pageText, { url = '', name = '' } = {}) {
  const t = String(pageText || '').replace(/\r/g, '');
  const flat = t.replace(/\s+/g, ' ');
  const pick = (re) => {
    const m = flat.match(re);
    return m ? { v: m[1], quote: m[0].slice(0, 200) } : null;
  };
  const num = (re) => {
    const m = flat.match(re);
    return m ? { v: Number(m[1]), quote: m[0].slice(0, 200) } : null;
  };
  const fact = (found) => (found ? f(found.v, url, found.quote) : null);

  // The limits are read sentence by sentence: a sentence about the abstract
  // gives the abstract limit, any other sentence with a word count gives the
  // main-text limit, so the abstract's 250 words is never taken for the paper's.
  const SMALL = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, twelve: 12, fifteen: 15, twenty: 20 };
  const N = '(\\d{1,5}|one|two|three|four|five|six|seven|eight|nine|ten|twelve|fifteen|twenty)';
  const toNum = (x) => (/^\d+$/.test(String(x)) ? Number(x) : SMALL[String(x).toLowerCase()] ?? null);
  const found = (v, quote) => (v == null ? null : { v, quote: quote.slice(0, 200) });
  const sentences = flat.split(/(?<=[.!?])\s+/);
  let abstractMax = null;
  let mainMax = null;
  let refMax = null;
  let kwMax = null;
  let kwMin = null;
  const LIMIT = new RegExp(`(?:not exceed|no more than|maximum of|up to|limit of|limit is)\\s*${N}\\s*words`, 'i');
  const BARE = new RegExp(`\\b${N}\\s*[- ]words?\\b`, 'i');
  for (const sentence of sentences) {
    if (/abstract/i.test(sentence)) {
      const m = sentence.match(LIMIT) || sentence.match(new RegExp(`${N}[- ]word abstract`, 'i')) || sentence.match(BARE);
      if (m && !abstractMax) abstractMax = found(toNum(m[1]), m[0]);
    } else if (/article|manuscript|main text|main body|paper|text|length/i.test(sentence)) {
      const m = sentence.match(LIMIT) || sentence.match(new RegExp(`${N}\\s*words?\\s*(?:maximum|max)`, 'i')) || sentence.match(BARE);
      if (m && !mainMax) mainMax = found(toNum(m[1]), m[0]);
    }
    const r = sentence.match(new RegExp(`(?:up to|maximum of|no more than|limit of)\\s*${N}\\s*references`, 'i'));
    if (r && !refMax) refMax = found(toNum(r[1]), r[0]);
    const kmax = sentence.match(new RegExp(`(?:up to|maximum of|no more than|at most)\\s*${N}\\s*keywords`, 'i'));
    if (kmax && !kwMax) kwMax = found(toNum(kmax[1]), kmax[0]);
    const kmin = sentence.match(new RegExp(`(?:at least|minimum of)\\s*${N}\\s*keywords`, 'i'));
    if (kmin && !kwMin) kwMin = found(toNum(kmin[1]), kmin[0]);
  }
  const structured = /structured abstract|background[^.]{0,40}methods[^.]{0,40}results/i.test(flat);
  const style = /vancouver/i.test(flat) ? 'vancouver'
    : /harvard/i.test(flat) ? 'harvard'
      : /(author[- ]date|name[- ]year)/i.test(flat) ? 'harvard'
        : /apa\b/i.test(flat) ? 'apa'
          : /numbered (?:references|in (?:square )?brackets)/i.test(flat) ? 'vancouver' : '';
  const apcUsd = num(/(?:\$|USD\s?)(\d[\d,]{2,6})(?:\.00)?/);
  const free = /no (?:article (?:publication|processing) )?charge|free (?:for|to) authors|no APC|does not charge/i.test(flat);
  const review = pick(/(double[- ]blind|single[- ]blind|single[- ]anonymi[sz]ed|double[- ]anonymi[sz]ed|open peer review|transparent peer review)/i);
  const statements = STATEMENT_KEYS
    .filter(([key]) => new RegExp(`(${key === 'conflicts' ? 'conflict|competing interest' : key === 'data' ? 'data availability|availability of data' : key === 'contributions' ? 'author[s]? contributions?|CRediT' : key})`, 'i').test(flat))
    .map(([key]) => ({ key, required: true, src: url }));

  const profile = {
    ...emptyProfile(),
    id: `own-${Date.now().toString(36)}`,
    name: name || (t.match(/^#?\s*(.{3,120})/)?.[1] || '').trim() || 'Journal added by the author',
    short: name || '',
    guidelinesUrl: url,
    checkedOn: new Date().toISOString().slice(0, 10),
    scope: f((flat.match(/(?:aims? and scope|scope)[:\s]+([^.]{40,400}\.)/i)?.[1] || '').trim() || null, url),
    articleTypes: [{
      id: 'research',
      name: 'Research article',
      words: fact(mainMax),
      abstractWords: fact(abstractMax),
      abstractStyle: f(structured ? 'structured' : 'unstructured', url),
      abstractSections: structured ? ['Background', 'Methods', 'Results', 'Conclusions'] : [],
      keywords: (kwMin || kwMax) ? f({ min: kwMin?.v ?? null, max: kwMax?.v ?? null }, url, (kwMin || kwMax)?.quote) : null,
      references: fact(refMax),
      figures: null,
    }],
    statements,
    referenceStyle: style ? {
      id: style,
      name: { vancouver: 'Vancouver: numbered in citation order', harvard: 'Author-date (Harvard)', apa: 'APA' }[style],
      example: '',
      src: url,
    } : null,
    apc: free ? { usd: 0, band: 'Free', text: f('The page states no charge for authors.', url), waiver: null }
      : apcUsd ? { usd: apcUsd.v, band: `$${apcUsd.v.toLocaleString()}`, text: f(apcUsd.quote, url), waiver: /waiver/i.test(flat) ? f('The page mentions waivers.', url) : null }
        : null,
    indexing: ['PubMed', 'MEDLINE', 'Scopus', 'Web of Science', 'DOAJ', 'PMC']
      .filter((n) => new RegExp(`\\b${n}\\b`, 'i').test(flat))
      .map((n) => ({ name: n, verified: true, src: url })),
    review: review ? f(review.v, url, review.quote) : null,
    checklist: [],
    notes: [`Profile built by the app from the guidelines page on ${new Date().toISOString().slice(0, 10)}. Check each field against the page before relying on it.`],
    own: true,
  };
  profile.read = {
    abstractWords: Boolean(abstractMax), words: Boolean(mainMax), references: Boolean(refMax),
    keywords: Boolean(kwMin || kwMax), style: Boolean(style), apc: Boolean(free || apcUsd),
    review: Boolean(review), statements: statements.length, indexing: profile.indexing.length,
  };
  return profile;
}

/**
 * The text of a journal's guidelines page. Journal sites mostly do not allow
 * another site's page to read them, so the app tries the page directly and
 * then a public reader; when neither answers, the caller asks the author to
 * paste the page, which profileFromGuidelines reads the same way.
 */
export async function fetchGuidelines(url, { timeout = 15000 } = {}) {
  const clean = String(url || '').trim();
  if (!/^https:\/\/[^\s]+\.[^\s]+/i.test(clean)) throw new Error('That is not a full https address.');
  const tries = [
    clean,
    `https://r.jina.ai/${clean}`,
    `https://api.allorigins.win/raw?url=${encodeURIComponent(clean)}`,
  ];
  const errors = [];
  for (const target of tries) {
    try {
      const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
      const timer = ctrl ? setTimeout(() => ctrl.abort(), timeout) : null;
      const res = await fetch(target, ctrl ? { signal: ctrl.signal } : {});
      if (timer) clearTimeout(timer);
      if (!res.ok) { errors.push(`${target}: HTTP ${res.status}`); continue; }
      const text = await res.text();
      if (text && text.length > 400) return { text, via: target === clean ? 'the page' : 'a reader copy of the page' };
      errors.push(`${target}: too little text`);
    } catch (e) {
      errors.push(`${target}: ${e.message || e}`);
    }
  }
  throw new Error(`The page could not be read from here (${errors.slice(0, 2).join('; ')}). Paste the text of the guidelines page instead and the app will read it the same way.`);
}

// ---------------------------------------------------------------- the research and the copy

/**
 * The submission copy for one journal, built from the canonical research
 * document and never written back to it.
 *
 * The research document is the one the author works in: its text, its tracked
 * changes, its numbering. A journal asks for a shape: its abstract headings,
 * its statements, its title page, its reference style. Those are properties
 * of the submission, not of the research, so they are made here as a separate
 * document, with the list of what the copy changed.
 *
 * The copy is the paper, not a manuscript rebuilt out of the sections the app
 * happened to recognise. Every part of the document is carried over word for
 * word, in the author's own order, and only the parts a journal's shape
 * replaces are replaced: the title page, and the abstract and keywords line
 * when the app can tell which part of the document those are. A section it
 * does not recognise as one of its own (a thesis's literature review, its
 * objectives, its methodology) is still in the copy, because the copy is cut
 * from the document rather than assembled from headings.
 *
 * `sections` gives the word count of every part on both sides and `dropped`
 * names anything of the author's that did not make it, so what the copy says
 * about itself can be checked rather than believed.
 */
export function submissionCopy(canonicalText, profile, { articleType = 'research', thesis = false, generatedOn = null, project = {}, corrections = [], ownLimit = 0 } = {}) {
  const canonical = stripPageMarks(String(canonicalText || '').replace(/\r/g, ''));
  const spans = sectionSpans(canonical);
  const norm = (s) => String(s || '').replace(/\s+/g, ' ').trim();
  const words = (s) => (String(s || '').match(/\S+/g) || []).length;
  const totalWords = words(canonical);
  // The paper's title, wherever its first page puts it, becomes the title page's
  // title. Every other line of its first page (authors, affiliations, a
  // contents page) is kept word for word under the title page.
  const titleLine = String(project?.title || '').trim() || paperTitle(canonical);
  const front = spans.find((s) => s.id === 'front');
  // The title may be broken over two lines on a cover page.
  const titleRe = new RegExp(titleLine.split(/\s+/).filter(Boolean).map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('\\s+'));
  const frontRest = front ? (titleLine ? front.body.replace(titleRe, '') : front.body).trim() : '';
  const abstractSpan = spans.find((s) => s.id === 'abstract');
  const keywordsSpan = spans.find((s) => s.id === 'keywords');
  // A section is only replaced when it is plainly the abstract, or plainly a
  // keywords line. When the headings do not hold (a thesis whose chapters the
  // app cannot read), the keywords line can swallow the whole paper: that text
  // is the author's, so it is kept, and the app says which part it could not
  // tell apart instead of writing a copy without it.
  const plainAbstract = (t) => words(t) > 0 && words(t) <= 700 && !/(^|\n)\s*(chapter\b|\d+\.\s|table\s|figure\s)/i.test(t);
  const plainKeywords = (t) => words(t) > 0 && words(t) <= 60 && t.split('\n').filter((l) => l.trim()).length <= 4;
  const replaceAbstract = Boolean(abstractSpan && plainAbstract(abstractSpan.body));
  const replaceKeywords = Boolean(keywordsSpan && plainKeywords(keywordsSpan.body));
  const replacedIds = new Set([...(replaceAbstract ? ['abstract'] : []), ...(replaceKeywords ? ['keywords'] : [])]);
  const kept = spans.filter((s) => !replacedIds.has(s.id));
  const keptText = (span) => (span.id === 'front' ? frontRest : span.full);
  // The copy's own numbers, and the paper's, all from the one counter: the
  // copy counted as a document of its own, and what it kept from the paper
  // counted the same way the header counts the paper.
  const keptBodyWords = paperCounts(kept.filter((s) => s.id !== 'references').map(keptText).join('\n\n')).withoutReferences;
  const keptWords = paperCounts(kept.map(keptText).join('\n\n')).whole;
  const paperWithoutReferences = paperCounts(canonical).withoutReferences;
  const prepared = prepareForJournal(canonical, profile, { articleType, thesis, project, corrections, ownLimit });
  const sourceAbstract = (abstractSpan || {}).body || '';
  const sourceKeywords = ((keywordsSpan || {}).body || '').split('\n').map((l) => l.trim()).find(Boolean) || '';

  const blocks = ['TITLE PAGE', prepared.titlePage];
  if (replaceAbstract) blocks.push('ABSTRACT', prepared.abstract.shaped || '[no abstract was found in your paper]');
  // The author's own keywords line, kept in the text below, is the only one: a journal gets the list once.
  const ownLineStays = !replaceKeywords && kept.some((x) => /(?:^|\n)\s*key\s?-?words?\s*(?:[:：.\-–]|\n)\s*\S/i.test(keptText(x)));
  if (!ownLineStays) blocks.push(prepared.keywords);
  if (frontRest) blocks.push(frontRest);
  const declarations = prepared.statements
    .filter((s) => s.needed)
    .map((s) => `${s.label}\n${s.present ? '[already in your paper: keep your own wording]' : s.draft}`)
    .join('\n\n');
  let placed = false;
  for (const span of spans) {
    if (replacedIds.has(span.id)) continue;
    // The journal's statements go in before the reference list, where a
    // submission carries them; the paper's own sections are not moved.
    if (!placed && span.id === 'references') { blocks.push('DECLARATIONS', declarations); placed = true; }
    // The first page is already above, under the title page.
    if (span.id === 'front') continue;
    blocks.push(span.full.trim());
  }
  if (!placed) blocks.push('DECLARATIONS', declarations);
  let copy = `${blocks.map((b) => String(b).trim()).filter(Boolean).join('\n\n')}\n`;
  // The title page was written from the author's document and is left exactly as
  // it was written. It used to be overwritten here with the count of this copy,
  // which made the same paper carry 9,206 in the header and 9,629 on its own
  // title page, because the copy adds a title page and a keywords line of its own.
  // A count that includes the app's added matter is not a count of the research.
  const copyCounts = paperCounts(copy);

  // What the copy holds, part by part, and what it does not. This is what the
  // change list is built from, so a copy that lost a section cannot claim it
  // changed two things.
  const copyFlat = norm(copy);
  const sections = spans.map((span) => {
    const replaced = replacedIds.has(span.id);
    const sourceText = span.id === 'front' ? frontRest : span.full;
    const copyText = span.id === 'abstract' && replaced ? prepared.abstract.shaped
      : span.id === 'keywords' && replaced ? prepared.keywords : sourceText;
    return {
      id: span.id,
      heading: (span.heading || 'the first page').slice(0, 90),
      sourceWords: words(sourceText),
      copyWords: words(copyText),
      replaced,
      kept: !replaced,
    };
  });
  const dropped = [];
  for (const span of spans) {
    if (replacedIds.has(span.id)) continue; // replaced, and named in the change list
    const text = norm(span.id === 'front' ? frontRest : span.full);
    if (!text) continue;
    // A kept part is in the copy as it was written. A long part is probed at
    // its start, its middle and its end, not only at the top.
    const mid = Math.floor(text.length / 2);
    const probes = text.length <= 400 ? [text] : [text.slice(0, 200), text.slice(mid - 100, mid + 100), text.slice(-200)];
    if (probes.some((p) => !copyFlat.includes(p))) dropped.push(span.heading || span.id);
  }

  const changes = [
    ...prepared.changes,
    { what: 'Title page', note: `Built from your paper's own title, with the author, affiliation and count lines the journal asks for. It says ${prepared.facts.mainWords.toLocaleString()} words of main text: your ${prepared.facts.words.toLocaleString()} words before the references, less the ${(prepared.facts.words - prepared.facts.mainWords).toLocaleString()} of the abstract.` },
  ];
  if (replaceAbstract && norm(prepared.abstract.shaped) !== norm(abstractOnly(sourceAbstract)) && !prepared.changes.some((c) => /^abstract/i.test(c.what))) {
    changes.push({ what: 'Abstract', note: 'The abstract was put in the shape this journal asks for, using your own sentences.' });
  }
  if (!replaceAbstract) {
    changes.push({
      what: 'Abstract left as it is',
      note: 'The app could not tell which part of your document is the abstract (the headings it reads did not hold), so it did not touch that part: it is in the copy as you wrote it. Put the abstract in the journal\'s shape yourself before you send it.',
    });
  }
  if (replaceKeywords && norm(prepared.keywords) !== norm(sourceKeywords)) {
    changes.push({
      what: 'Keywords line',
      note: sourceKeywords
        ? 'Replaced with the keywords line this journal asks for, using your own keywords where your paper has them.'
        : 'The journal asks for keywords and your paper has none, so the app suggested them from the title and abstract.',
    });
  }
  if (!replaceKeywords) {
    changes.push({
      what: 'Keywords',
      note: ownLineStays
        ? 'Your own keywords line is kept as you wrote it. Check it against what this journal asks for.'
        : 'The app could not tell which line of your document holds the keywords, so your own text is in the copy untouched and a keywords line for this journal is at the front. Check it against the journal\'s list.',
    });
  }
  changes.push(dropped.length
    ? { what: 'Not in this copy', note: `This copy does not contain ${dropped.length} part${dropped.length === 1 ? '' : 's'} of your paper: ${dropped.slice(0, 6).join('; ')}. Do not send it before you find out why.` }
    : { what: 'Everything else kept', note: `Every other part of your paper is in this copy word for word, in your own order, across ${kept.filter((s) => keptText(s).trim()).length} parts. Nothing was left out.` });

  return {
    journal: { id: profile.id, name: profile.name, checkedOn: profile.checkedOn, guidelinesUrl: profile.guidelinesUrl },
    articleType: prepared.articleType,
    copy,
    changes,
    limits: prepared.limits,
    prepared,
    canonical,
    sections,
    dropped,
    wordCheck: {
      source: totalWords,
      copy: copyCounts.whole,
      copyWithoutReferences: copyCounts.withoutReferences,
      keptFromPaper: paperWithoutReferences,
      keptBody: keptBodyWords,
      // What the title page actually says: the author's own main text. copyCounts
      // is the copy's own size, which is a different fact and is not declared.
      titlePageSays: paperCounts(canonical).mainText,
      copyMainText: copyCounts.mainText,
    },
    generatedOn: generatedOn || new Date().toISOString(),
    note: 'This is a copy made for one journal. Your research document is unchanged: open it and you will find it as you left it.',
  };
}

/** One line for the screen: what the copy changed, and that nothing was left out. */
export function copySummaryLine(result) {
  const n = result?.changes?.length || 0;
  const kept = result?.wordCheck?.keptFromPaper;
  // The same number the project header shows, with its definition, so 9,206 and
  // 11,560 can never be read as two answers to one question.
  const keptLine = Number.isFinite(kept) ? ` It keeps the rest of your text word for word. Your paper is ${kept.toLocaleString()} words before its references, the abstract included.` : '';
  if (result?.dropped?.length) {
    return `This copy leaves out ${result.dropped.length} part${result.dropped.length === 1 ? '' : 's'} of your paper (${result.dropped.slice(0, 4).join('; ')}). Read the change list before you use it.`;
  }
  return n
    ? `This copy changes ${n} thing${n === 1 ? '' : 's'} to fit ${result.journal?.name || 'the journal'}; your research document is untouched.${keptLine}`
    : `Nothing needed changing to fit ${result?.journal?.name || 'the journal'}; the copy follows your paper as it is.`;
}

// ---------------------------------------------------------------- collecting journals

/**
 * Build profiles for a list of journals by reading each one's guidelines page.
 * Each item is { name, url }; each result is { name, url, profile } or
 * { name, url, error }, so one page that will not open never stops the rest.
 * Nothing is saved here: the caller shows what was read and the author keeps
 * the profiles that look right.
 */
export async function collectProfiles(items = [], { onProgress = () => {}, fetchPage = fetchGuidelines } = {}) {
  const out = [];
  for (let i = 0; i < items.length; i += 1) {
    const item = items[i];
    onProgress(i + 1, items.length, item);
    try {
      const { text, via } = await fetchPage(item.url);
      const profile = profileFromGuidelines(text, { url: item.url, name: item.name });
      out.push({ name: item.name, url: item.url, profile, readVia: via });
    } catch (e) {
      out.push({ name: item.name, url: item.url, error: e?.message || String(e) });
    }
  }
  return out;
}

/** The list of journals the collector starts from: the ones people ask for most. */
export const COLLECT_STARTERS = [
  { name: 'BMJ Paediatrics Open', url: 'https://bmjpaedsopen.bmj.com/pages/authors/' },
  { name: 'South African Journal of Child Health', url: 'https://www.sajch.org.za/index.php/sajch/about/submissions' },
  { name: 'Journal of Global Health', url: 'https://jogh.org/instructions-for-authors/' },
  { name: 'International Health', url: 'https://academic.oup.com/inthealth/pages/General_Instructions' },
  { name: 'Global Health Action', url: 'https://www.tandfonline.com/action/authorSubmission?journalCode=zgha20&page=instructions' },
];
