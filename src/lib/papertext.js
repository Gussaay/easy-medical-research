// Small readings of a paper's text that every screen must make the same way: what a
// printed page leaves behind, the paper's title, how many figures and tables it has,
// and which statements it really carries. One reading each, so two screens can never
// disagree (test on a real thesis, 24 Dec 2026: 302 abstract words on one page and 592
// on another; 12 figures counted as 24). Pure functions, tested.
import { guessDocTitle, sectionSpans } from './manuscript.js';

// "8 | P a g e", "8 | Page", "P a g e | 8", "Page 8 of 90".
const PAGE = 'P\\s?a\\s?g\\s?e';
const MARK = new RegExp(`\\b\\d{1,4}\\s*[|/]\\s*${PAGE}\\b|\\b${PAGE}\\s*[|/]\\s*\\d{1,4}\\b`, 'gi');
const MARK_LINE = new RegExp(`^\\s*(?:${PAGE}\\s+\\d{1,4}(?:\\s+of\\s+\\d{1,4})?)\\s*$`, 'i');

/** The text without the page footers a PDF leaves in it. Text without any comes back as it was. */
export function stripPageMarks(text) {
  const src = String(text || '');
  if (!/p\s?a\s?g\s?e/i.test(src)) return src;
  const out = [];
  for (const line of src.split('\n')) {
    if (MARK_LINE.test(line)) continue;
    const kept = line.replace(MARK, ' ');
    if (kept === line) { out.push(line); continue; }
    const tidy = kept.replace(/[ \t]{2,}/g, ' ').trim();
    if (tidy) out.push(tidy);
  }
  return out.join('\n');
}

/** A contents line with dotted leaders: "3.1 Objectives ........ 25". */
export const isDottedLine = (line) => /(?:\.{4,}|…{2,}|(?:\. ){4,})\s*\d{1,4}\s*$/.test(String(line || ''));

const ORG = /^(the\s+)?(republic|ministry|federal|university|faculty|college|school|department|institute|council|board|academy|hospital)\b|\b(council|board|ministry|university|faculty|college|department|institute|academy)\b(?!.*\b(among|prevalence|factors?|effect|knowledge|assessment)\b)/i;

/**
 * The paper's title. A cover page puts the institution first and the title further down,
 * so the first line is the title only when it reads like one.
 */
export function paperTitle(text, name = '') {
  const front = (sectionSpans(text).find((s) => s.id === 'front')?.body || '').trim();
  const lines = front.split('\n').map((l) => l.trim()).filter(Boolean);
  const first = lines[0] || String(text || '').split('\n').map((l) => l.trim()).find(Boolean) || '';
  // A paper that opens with its title: nothing above the abstract reads as a cover page.
  if (lines.length <= 1 || (!ORG.test(first) && !lines.slice(0, 12).some((l) => ORG.test(l) && l.split(/\s+/).length <= 8) && first.split(/\s+/).length >= 4)) return first;
  return guessDocTitle(front, name) || first;
}

const LABEL_NUM = '\\d{1,3}(?:\\.\\d{1,3})*';
const LABEL = '(' + LABEL_NUM + ')(?![\\d.]*\\d)';
const listRange = (left, right) => {
  const a = left.split('.').map(Number), b = right.split('.').map(Number);
  // Expand a true bounded range only within the same chapter/number family.
  if (a.length !== b.length || a.slice(0, -1).join('.') !== b.slice(0, -1).join('.') || b.at(-1) < a.at(-1) || b.at(-1) - a.at(-1) > 100) return [left, right];
  const stem = a.slice(0,-1).join('.');
  return Array.from({length:b.at(-1)-a.at(-1)+1}, (_,i) => [stem,a.at(-1)+i].filter(x=>x!=='').join('.'));
};
const countLabelSet = (text, singular, plural) => {
  const captions = new Set(), mentioned = new Set();
  const forms = '(?:' + singular + '|' + plural + ')';
  const cap = new RegExp('^\\s*' + forms + '\\s*' + LABEL + '(?:[.:)–—]|\\s*$)', 'gimu');
  for (const m of text.matchAll(cap)) captions.add(m[1]);
  // A singular label denotes one item, not the next number in the sentence:
  // “Table 2, 24 children…” must not create a nonexistent Table 24.
  const one = new RegExp('(?:^|[^\\p{L}])' + forms + '\\s*[(\\[]?\\s*' + LABEL + '(?:\\s*(?:–|—|-|to)\\s*' + LABEL + ')?', 'giu');
  for (const m of text.matchAll(one)) for (const n of m[2] ? listRange(m[1],m[2]) : [m[1]]) mentioned.add(n);
  // Lists require a plural label; commas are not interpreted as table numbers
  // in a singular reference.
  const many = new RegExp('(?:^|[^\\p{L}])(?:' + plural + ')\\s*' + LABEL +
    '((?:\\s*(?:,|and|&)\\s*(?:and\\s+)?' + LABEL_NUM + ')+)', 'giu');
  for (const m of text.matchAll(many)) {
    mentioned.add(m[1]);
    for (const n of m[2].matchAll(new RegExp(LABEL_NUM, 'g'))) mentioned.add(n[0]);
  }
  // A chapter number cited alone is ambiguous when only its subnumbers exist.
  // Keep a bare parent number if it has its own actual caption.
  for (const id of mentioned) {
    if (!captions.has(id) && [...captions].some(c => c.startsWith(id+'.'))) continue;
    captions.add(id);
  }
  return captions.size;
};

/**
 * How many figures and tables the paper has: each number once, however often the text
 * points to it, and never from the list of figures, the list of tables or the references.
 */
export function figureCounts(text) {
  const body = bodyLines(text);
  const drawn = (body.match(/^\[\[figure:\d+\]\]\s*$/gm) || []).length;
  return {
    figures: countLabelSet(body, 'figure|fig\\.?|شكل|الشكل', 'figures|figs\\.?|أشكال|الأشكال') || drawn,
    tables: countLabelSet(body, 'table|جدول|الجدول', 'tables|جداول|الجداول'),
  };
}

/** The paper's own words: no contents pages, no dotted contents lines, no reference list. */
export function bodyLines(text) {
  return sectionSpans(stripPageMarks(text))
    .filter((s) => s.id !== 'references' && s.id !== 'contents')
    .map((s) => s.full).join('\n')
    .split('\n').filter((l) => !isDottedLine(l)).join('\n');
}

// ---------------------------------------------------------------- statements

/** How each statement is recognised in a manuscript: the statement itself, not a word that also occurs elsewhere. */
export const STATEMENT_TESTS = {
  ethics: /ethic(s|al)\s+(approval|committee|review|clearance)|\birb\b|institutional review board|لجنة الأخلاقيات|موافقة أخلاقية/i,
  consent: /informed consent|written consent|verbal consent|consent was (obtained|taken)|consent for publication|الموافقة المستنيرة/i,
  funding: /\bfunding\s*(statement|source|:)|^\s*funding\s*$|\bfunded by\b|\bgrant\s*(no|number|from|#)|financial support|no (specific|external) (grant|fund)|(received|receive|without|no) (any )?(external |specific )?funding|التمويل|منحة/im,
  conflicts: /competing interests?|conflicts? of interests?|no conflicts?|تضارب المصالح/i,
  data: /data (availability|sharing|(are|is) (freely |publicly |openly )?available)|availability of data|data[^.\n]{0,60}available (from|on|upon)\b|available on (reasonable )?request|إتاحة البيانات/i,
  contributions: /authors?['’]?s?['’]? contributions?|\bCRediT (author|taxonomy|statement|roles)|contributed (equally|to (the )?(conception|concept|design|study design|data (collection|analysis)|analysis|interpretation|drafting|writing|manuscript))|all authors (read|approved|contributed)|إسهامات المؤلفين/i,
  acknowledgements: /acknowledg|شكر وتقدير/i,
  registration: /clinicaltrials\.gov|\bNCT\d{8}\b|\bISRCTN|\bPACTR\d+|\bPROSPERO\b(?!us)|\bCRD\d{6,}|(trial|study|protocol|review)[^.\n]{0,50}\b(was |were |is |been )?(prospectively |retrospectively |not )?registered\b|(trial|protocol|study|review) registration|registration (number|no\.?)\s*[:#]?\s*[A-Z0-9]{3,}/i,
};

/** Which statements the paper carries, read from its own text and not from its contents pages or references. */
// Evidence-bearing declarations; a heading, keyword or assertion about
// another study is not an author's own declaration. A positive match is
// still a textual cue and not a validation of ethical approval.
const ASSERTIONS = {
  ethics: /(?:ethic(?:s|al) (?:committee|approval|clearance|review)|institutional review board|\bIRB\b)[^.\n]{0,150}\b(?:approved|obtained|granted|received|waived|exempt|not required|not applicable|reference|number)\b|(?:approved|granted|obtained|waived|exempt)[^.\n]{0,150}(?:ethic(?:s|al) (?:committee|approval|clearance|review)|institutional review board|\bIRB\b)|ethical approval\s*[:—-]\s*\S+/i,
  consent: /(?:informed|written|verbal|parental) consent[^.\n]{0,100}\b(?:obtained|given|provided|waived|not required|not applicable|sought|will be obtained)\b|(?:obtained|waived|sought)[^.\n]{0,70}(?:informed|written|verbal|parental) consent|consent\s*(?:for publication)?\s*[:—-]\s*\S+/i,
  funding: /(?:received|receive|without|no)\s+(?:any )?(?:external |specific )?(?:grant|funding|financial support)|funded by|financial support (?:from|was provided)|grant (?:no|number|from|#)|funding\s*[:—-]\s*\S+/i,
  conflicts: /(?:declare|disclose|report)[^.\n]{0,100}(?:competing interests?|conflicts? of interests?)|(?:competing interests?|conflicts? of interests?)[^.\n]{0,60}(?:declared|none|no |disclosed)|no (?:competing interests?|conflicts? of interests?)|(?:competing interests?|conflicts? of interests?)\s*[:—-]\s*\S+/i,
  data: /data (?:are|is|will be) (?:freely |publicly |openly )?available|data[^.\n]{0,70}(?:not available|available (?:from|on|upon)|cannot be shared)|data availability\s*[:—-]\s*\S+/i,
  contributions: /all authors (?:read|approved|contributed)|contributed (?:equally|to)|author contributions\s*[:—-]\s*\S+/i,
  acknowledgements: /acknowledg(?:e|ed|es)\s+(?:the|our|with)|thank(?:s|ed)?\s+(?:the|our)|acknowledgements?\s*[:—-]\s*\S+/i,
  registration: /\b(?:NCT\d{8}|ISRCTN\d+|PACTR\d+|CRD\d{6,})\b|(?:trial|study|protocol|review)[^.\n]{0,60}(?:not |prospectively |retrospectively )?registered\b|registration (?:number|no\.?)\s*[:#]?\s*[A-Z0-9]{3,}/i,
};
const DECLARATION_HEADS = {
  ethics: /^(?:ethical? (?:considerations?|approval|clearance)|ethics(?: approval| statement)?)$/i,
  consent: /^(?:informed consent|consent(?: for publication)?)$/i,
  funding: /^(?:funding(?: statement)?|financial support)$/i,
  conflicts: /^(?:competing interests?|conflicts? of interests?)$/i,
  data: /^(?:data availability|data sharing|availability of data)$/i,
  contributions: /^(?:author contributions?|authors' contributions?)$/i,
  acknowledgements: /^acknowledge?ments?$/i,
  registration: /^(?:(?:trial|protocol|study|review) registration|registration)$/i,
};
const placeholder = s => /\[[^\]]*[A-Za-z][^\]]*\]|<[^>]+>|\b(?:to be added|insert here|enter details|to be confirmed|TBD)\b/i.test(s);
export function statementEvidence(text) {
  const spans = sectionSpans(stripPageMarks(text));
  // Do not search bibliography or blank consent forms in appendices. A
  // declaration written after references needs its own unnumbered heading.
  const own = spans.filter(s => !['references','contents','appendix','keywords'].includes(s.id)).map(s => s.full).join('\n');
  const rows = own.split('\n').filter(line => !isDottedLine(line));
  const found = {};
  function scan(lines, headingsOnly = false) {
    for (const [index, raw] of lines.entries()) {
      const line = raw.trim();
      if (/\b(?:must|should|need to|required to|please) (?:declare|report|provide|add|state|obtain|seek)\b/i.test(line)) continue;
      if (!line || placeholder(line) || /^\s*\d+\.\s/.test(line) || isDottedLine(line)) continue;
      for (const key of Object.keys(ASSERTIONS)) {
        if (found[key]) continue;
        const head = DECLARATION_HEADS[key];
        const [label, ...rest] = line.split(':');
        const value = rest.join(':').trim() || lines.slice(index + 1).find(s => s.trim())?.trim() || '';
        if (head.test(label.trim()) && value && !placeholder(value) && !Object.values(DECLARATION_HEADS).some(h => h.test(value.replace(/:$/, ''))) && !/^(?:abstract|methods?|results?|introduction|discussion|conclusions?|references?|appendix|keywords?)[:.]?$/i.test(value) && !/^\d+\.\s/.test(value)) {
          const passage = rest.length ? line : value;
          // Consent and ethics cannot substitute for each other. A heading
          // plus unrelated prose is not sufficient for these safeguards.
          if (!['ethics','consent','registration'].includes(key) || ASSERTIONS[key].test(passage) || /^(?:not (?:required|applicable)|waived|exempt(?:ed)?|approved)[.\s]/i.test(passage + ' ')) found[key] = passage;
        } else if (!headingsOnly && ASSERTIONS[key].test(line)) {
          const thirdParty = /\b(?:previous|earlier|other|published|prior) (?:studies?|research|trials?)\b|\bet al\.?|\bthe study by\b/i.test(line);
          const ownStudy = /\b(?:this|our|the present) (?:study|research|trial|work)\b|\b(?:we|the authors) (?:obtained|declare|received|were funded|sought)/i.test(line);
          if (!thirdParty || ownStudy) found[key] = line;
        }
      }
    }
  }
  scan(rows);
  // Some PDFs concatenate a declaration directly after a keyword line. Rescue
  // only an explicit own-study declaration, not a keyword such as "funding".
  for (const span of spans.filter(s => s.id === 'keywords')) {
    const funding = span.full.match(/(?:this (?:study|research|work)|the authors?)\s+[^.\n]{0,70}(?:funded by|received no (?:funding|grant)|received funding)[^.\n]*[.]?/i)?.[0];
    if (!found.funding && funding && ASSERTIONS.funding.test(funding) && !placeholder(funding)) found.funding = funding;
  }
  // Explicit declarations after a numbered bibliography may not be recognised
  // by the section splitter. Only their own heading and following value count.
  for (const span of spans.filter(s => s.id === 'references')) scan(span.body.split('\n'), true);
  return Object.fromEntries(Object.keys(ASSERTIONS).map(k => [k, found[k] || '']));
}
export function statementsIn(text) {
  return Object.fromEntries(Object.entries(statementEvidence(text)).map(([k, quote]) => [k, Boolean(quote)]));
}

/** Registration is asked of trials and systematic reviews; for any other design it does not apply. */
export const needsRegistration = (designId) => ['rct', 'sr'].includes(designId);

// ---------------------------------------------------------------- spacing

const JOINERS = 'than|of|and|or|to|at|was|were|is|are|in|by|from|with|about|only|between|over|under|least|most|nearly|almost';

/**
 * One spacing rule for the whole app: one space between words, none before a comma or a full
 * stop, one after it, and one between a word and the number it was typed against ("than10").
 * A decimal (.05), a web address and an initial (J.K.) are left as they are.
 */
export function tidySpacing(text) {
  return String(text || '')
    .replace(/[ \t]{2,}/g, ' ')
    // "stunting, .In the study" has one mark too many: the full stop ends the sentence.
    .replace(/,\s*\.(?=\s|$|\p{L})/gu, '.')
    .replace(/[ \t]+([,;:!?]+|\.(?!\d))(?=(\p{L})?)/gu, (m, mark, next) => `${mark}${next ? ' ' : ''}`)
    .replace(/(\p{L}{2,}|\d%|[)\]])([,;])(?=\p{L})/gu, '$1$2 ')
    .replace(/(?<![\w./@-])(\p{Ll}{2,})\.(?=\p{Lu}\p{Ll})/gu, '$1. ')
    // After a citation or a bracket too: "[2].The".
    .replace(/([)\]])\.(?=\p{Lu}\p{Ll})/gu, '$1. ')
    .replace(new RegExp(`\\b(${JOINERS})(?=\\d)`, 'gi'), '$1 ')
    .replace(/[ \t]+([)\]])/g, '$1')
    // One way to write a percentage in English: 10%.
    .replace(/(\d)[ \t]+%/g, '$1%');
}
