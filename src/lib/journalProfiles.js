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

import { splitSections } from './manuscript.js';
import { parseReferenceList } from './verifier.js';
import { statementDrafts, suggestKeywords } from './fixes.js';

export const CHECKED_ON = '2026-12-17';

/** One fact, its source page, and whether the page actually states it. */
const f = (v, src, note = '') => ({ v, src, ...(note ? { note } : {}) });
const unconfirmed = (v, src, note) => ({ v, src, note, unconfirmed: true });

/** The statements a journal may require, in the order the app shows them. */
export const STATEMENT_KEYS = [
  ['ethics', 'Ethics approval'],
  ['consent', 'Consent'],
  ['funding', 'Funding'],
  ['conflicts', 'Competing interests'],
  ['data', 'Data availability'],
  ['contributions', 'Author contributions'],
  ['acknowledgements', 'Acknowledgements'],
  ['registration', 'Trial registration'],
];

/** How each required statement is recognised in a manuscript. */
export const STATEMENT_TESTS = {
  ethics: /ethic(s|al) (approval|committee|review board|clearance)|\birb\b|institutional review board|لجنة الأخلاقيات/i,
  consent: /informed consent|written consent|consent was obtained|consent for publication/i,
  funding: /\bfund(ing|ed)\b|\bgrant\b|financial support|no specific grant/i,
  conflicts: /competing interests?|conflicts? of interest|declare no|no conflicts?/i,
  data: /data (availability|sharing|are available|is available)|availability of data|available (from|on) (the|reasonable)/i,
  contributions: /author(s'?)? contributions?|contributed to|CRediT/i,
  acknowledgements: /acknowledg/i,
  registration: /clinicaltrials\.gov|NCT\d{8}|ISRCTN|PACTR\d+|PROSPERO|CRD\d{6,}|registration (number|no)|registered (at|with|on)|not registered/i,
};

// ---------------------------------------------------------------- the profiles

/**
 * A profile's shape. `articleTypes` holds the limits that apply to the type
 * the author is writing; `statements` says which declarations the journal
 * requires; `checklist` is the journal's own list of what to send.
 */
export function emptyProfile() {
  return {
    id: '', name: '', short: '', publisher: '', issns: [], guidelinesUrl: '', checkedOn: '',
    scope: null, articleTypes: [], statements: [], referenceStyle: null, figures: null, tables: null,
    apc: null, indexing: [], review: null, checklist: [], language: null, notes: [], own: false,
  };
}

const VANCOUVER = (src, example) => ({
  id: 'vancouver',
  name: 'Vancouver: numbered in square brackets in the order first cited',
  example,
  src,
});

export const SEEDED_PROFILES = [
  {
    id: 'pamj',
    name: 'Pan African Medical Journal',
    short: 'PAMJ',
    publisher: 'PAMJ / CEPHRI (Kenya)',
    issns: ['1937-8688'],
    guidelinesUrl: 'https://www.panafrican-med-journal.com/view/content.php?item=ifa',
    checkedOn: CHECKED_ON,
    scope: f('General health across Africa: public health, epidemiology, clinical medicine, and the social, political and economic sciences around them.', 'https://www.panafrican-med-journal.com/view/content.php?item=ifa'),
    language: f('English or French (a French paper needs an English title, abstract and keywords).', 'https://www.panafrican-med-journal.com/view/content.php?item=ifa'),
    articleTypes: [
      {
        id: 'research',
        name: 'Research article (full-length)',
        words: f(4000, 'https://www.panafrican-med-journal.com/view/content.php?item=ifa', 'Main text, excluding abstract, references, legends, tables and figures.'),
        abstractWords: f(250, 'https://www.panafrican-med-journal.com/view/content.php?item=ifa'),
        abstractStyle: f('structured', 'https://www.panafrican-med-journal.com/view/content.php?item=ifa'),
        abstractSections: ['Background', 'Methods', 'Results', 'Conclusion'],
        keywords: f({ min: 1, max: 10, note: 'MeSH terms' }, 'https://www.panafrican-med-journal.com/view/content.php?item=ifa'),
        references: f(50, 'https://www.panafrican-med-journal.com/view/content.php?item=ifa', 'Preferably limited to 50.'),
        figures: f(4, 'https://www.panafrican-med-journal.com/view/content.php?item=ifa', 'Four tables and figures together.'),
      },
      { id: 'short', name: 'Short communication', words: null, abstractWords: null },
      { id: 'review', name: 'Systematic review and meta-analysis', words: null, abstractWords: null },
      { id: 'case', name: 'Case report / case series', words: null, abstractWords: null },
    ],
    statements: [
      { key: 'funding', required: true, src: 'https://www.panafrican-med-journal.com/view/content.php?item=ifa', note: 'Every article must include a funding statement.' },
      { key: 'conflicts', required: true, src: 'https://www.panafrican-med-journal.com/view/content.php?item=ifa', note: 'A declaration of competing interests is required.' },
      { key: 'contributions', required: true, src: 'https://www.panafrican-med-journal.com/view/content.php?item=ifa', note: 'CRediT is strongly recommended.' },
      { key: 'ethics', required: true, src: 'https://www.panafrican-med-journal.com/view/content.php?item=ifa', note: 'The PAMJ research ethics policy applies to research on people.' },
      { key: 'acknowledgements', required: false, src: 'https://www.panafrican-med-journal.com/view/content.php?item=ifa' },
    ],
    referenceStyle: VANCOUVER('https://www.panafrican-med-journal.com/view/content.php?item=ifa', 'References are numbered consecutively in square brackets in the order cited: [1], [2,3], [4-7]. A PAMJ Zotero/EndNote style file is published.'),
    figures: f('Legends given in the text; the same data are not shown in both a figure and a table.', 'https://www.panafrican-med-journal.com/view/content.php?item=ifa'),
    tables: f('Four tables and figures together at most.', 'https://www.panafrican-med-journal.com/view/content.php?item=ifa'),
    apc: {
      usd: 300,
      band: '$200–700',
      text: f('$300 for authors in African countries, $500 for other low- and middle-income countries, $700 for high-income countries (research articles, from 1 January 2023). No submission fee; the fee is due within 30 days of acceptance.', 'https://www.panafrican-med-journal.com/view/content.php?item=ifa'),
      waiver: f('A partial or full waiver can be requested at submission; the journal says waivers are rarely granted.', 'https://www.panafrican-med-journal.com/view/content.php?item=ifa'),
    },
    indexing: [
      { name: 'PubMed / MEDLINE', verified: true, src: 'https://www.ebi.ac.uk/europepmc/webservices/rest/search?query=ISSN:%221937-8688%22&format=json' },
      { name: 'DOAJ', verified: true, src: 'https://doaj.org/api/search/journals/issn:1937-8688' },
    ],
    review: f('Editorial screening first, then two to three referees (a statistical reviewer where needed). First decision about 6 weeks; submission to publication about 3 months.', 'https://www.panafrican-med-journal.com/view/content.php?item=ifa'),
    checklist: [
      'Cover letter explaining why the paper belongs in the PAMJ',
      'Title page with the study design in the title, authors in first-middle-last order, institutions, corresponding author details, and the word count of the abstract and the main text',
      'Structured abstract of 250 words or fewer',
      'Up to ten MeSH keywords at the end of the abstract',
      'Abbreviations defined at first use (no separate list)',
      'A Limitations section',
      '"What is already known on this topic" and "What this study adds", three bullets each',
      'Funding, competing-interest and author-contribution statements',
      'References numbered in square brackets, in citation order, 50 or fewer',
      'Four tables and figures together at most',
    ],
    notes: [
      'The PAMJ does not accept a separate list of abbreviations: each one is defined at first use.',
      'All listed co-authors must approve the submission in the journal system.',
    ],
    own: false,
  },
  {
    id: 'ahs',
    name: 'African Health Sciences',
    short: 'AHS',
    publisher: 'Makerere University, Uganda',
    issns: ['1680-6905', '1729-0503'],
    guidelinesUrl: 'https://www.ajol.info/index.php/ahs/about/submissions',
    checkedOn: CHECKED_ON,
    scope: f('Original research, clinical practice, public health, policy, planning, implementation and evaluation in the health sciences relevant to Africa and the tropics.', 'https://www.ajol.info/index.php/ahs/about/submissions'),
    language: f('English.', 'https://www.ajol.info/index.php/ahs/about/submissions'),
    articleTypes: [
      {
        id: 'research',
        name: 'Full-length article',
        words: f(3000, 'https://www.ajol.info/index.php/ahs/about/submissions', 'Full-length articles should not exceed 3000 words.'),
        abstractWords: f(250, 'https://www.ajol.info/index.php/ahs/about/submissions'),
        abstractStyle: f('structured', 'https://www.ajol.info/index.php/ahs/about/submissions'),
        abstractSections: ['Background', 'Objectives', 'Methods', 'Results', 'Conclusions'],
        keywords: null,
        references: null,
        figures: f(6, 'https://www.ajol.info/index.php/ahs/about/submissions', 'Six tables or figures at most.'),
      },
      { id: 'short', name: 'Short report', words: f(1500, 'https://www.ajol.info/index.php/ahs/about/submissions'), figures: f(2, 'https://www.ajol.info/index.php/ahs/about/submissions') },
      { id: 'letter', name: 'Letter to the Editor', words: f(1500, 'https://www.ajol.info/index.php/ahs/about/submissions'), note: 'No abstract needed.' },
    ],
    statements: [
      { key: 'conflicts', required: true, src: 'https://www.ajol.info/index.php/ahs/about/submissions', note: 'A conflict-of-interest disclosure on a separate page.' },
      { key: 'acknowledgements', required: true, src: 'https://www.ajol.info/index.php/ahs/about/submissions', note: 'On a separate page, no more than about ten printed lines.' },
      { key: 'ethics', required: true, src: 'https://www.ajol.info/index.php/ahs/about/submissions', note: 'The journal follows the ICMJE Uniform Requirements.' },
    ],
    referenceStyle: VANCOUVER('https://www.ajol.info/index.php/ahs/about/submissions', 'Vancouver: authors, title, journal abbreviation, year, volume, pages. Six authors or fewer are all listed; seven or more give the first six then et al.'),
    figures: f('Reproducible quality, full captions, cited in order in the text, and placed where they belong in the text rather than at the end.', 'https://www.ajol.info/index.php/ahs/about/submissions'),
    tables: f('No internal vertical or horizontal lines; six tables or figures at most.', 'https://www.ajol.info/index.php/ahs/about/submissions'),
    apc: {
      usd: 0,
      band: 'Free',
      text: f('No article publication charge, no submission fee and no page charge: the journal covers the cost.', 'https://www.ajol.info/index.php/ahs/about/submissions'),
      waiver: f('Not applicable: there is nothing to waive.', 'https://www.ajol.info/index.php/ahs/about/submissions'),
    },
    indexing: [
      { name: 'PubMed / MEDLINE', verified: true, src: 'https://www.ebi.ac.uk/europepmc/webservices/rest/search?query=ISSN:%221680-6905%22&format=json' },
      { name: 'PubMed Central', verified: true, src: 'https://www.ajol.info/index.php/ahs' },
      { name: 'Web of Science (Science Citation Index)', verified: true, src: 'https://www.ajol.info/index.php/ahs' },
      { name: 'AJOL, African Index Medicus, Bioline', verified: true, src: 'https://www.ajol.info/index.php/ahs' },
    ],
    review: f('Internationally refereed (the journal does not publish a review model on its guidelines page).', 'https://www.ajol.info/index.php/ahs/about/submissions'),
    checklist: [
      'Covering letter',
      'Corresponding author and every author with full details, degrees and email',
      'Manuscript in Microsoft Word or RTF, 12-point, single-spaced',
      'Title page, abstract, introduction, methods, results, discussion, references and acknowledgements each starting on a fresh page',
      'Conflict of interest on a separate page',
      'A proposed list of potential reviewers',
      'Figures and tables placed in the text at the right points, cited in order',
    ],
    notes: [
      'The abstract must be structured as Background, Objectives, Methods, Results and Conclusions.',
      'The journal encourages the EQUATOR reporting guidelines (STROBE, CONSORT, PRISMA, STARD, SQUIRE, SRQR).',
    ],
    own: false,
  },
  {
    id: 'jhpn',
    name: 'Journal of Health, Population and Nutrition',
    short: 'JHPM',
    publisher: 'BMC (Springer Nature)',
    issns: ['2072-1315', '1606-0997'],
    guidelinesUrl: 'https://jhpn.biomedcentral.com/submission-guidelines',
    checkedOn: CHECKED_ON,
    scope: f('Global health, with a focus on low- and middle-income countries: non-communicable and infectious disease, health systems and economics, nutrition, reproductive health and family planning, maternal, newborn and child health, environmental health.', 'https://jhpn.biomedcentral.com/'),
    language: f('English.', 'https://jhpn.biomedcentral.com/submission-guidelines'),
    articleTypes: [
      {
        id: 'research',
        name: 'Research article',
        words: null,
        abstractWords: unconfirmed(350, 'https://jhpn.biomedcentral.com/submission-guidelines', 'The BMC series research-article format gives a 350-word structured abstract; the journal\'s own article-type page did not load when checked on 17 Dec 2026, so confirm the limit before submitting.'),
        abstractStyle: f('structured', 'https://jhpn.biomedcentral.com/submission-guidelines'),
        abstractSections: ['Background', 'Methods', 'Results', 'Conclusions'],
        keywords: f({ min: 3, max: 10 }, 'https://jhpn.biomedcentral.com/submission-guidelines'),
        references: null,
        figures: null,
      },
    ],
    statements: [
      { key: 'ethics', required: true, src: 'https://jhpn.biomedcentral.com/submission-guidelines', note: 'Ethics approval and consent to participate, under Declarations.' },
      { key: 'consent', required: true, src: 'https://jhpn.biomedcentral.com/submission-guidelines', note: 'Consent for publication, or "Not applicable".' },
      { key: 'data', required: true, src: 'https://jhpn.biomedcentral.com/submission-guidelines', note: 'An "Availability of data and materials" section.' },
      { key: 'conflicts', required: true, src: 'https://jhpn.biomedcentral.com/submission-guidelines' },
      { key: 'funding', required: true, src: 'https://jhpn.biomedcentral.com/submission-guidelines' },
      { key: 'contributions', required: true, src: 'https://jhpn.biomedcentral.com/submission-guidelines' },
      { key: 'acknowledgements', required: true, src: 'https://jhpn.biomedcentral.com/submission-guidelines' },
    ],
    referenceStyle: VANCOUVER('https://jhpn.biomedcentral.com/submission-guidelines', 'Vancouver, as in the BMC series: numbered in order of citation, journal abbreviations per Index Medicus/MEDLINE.'),
    figures: f('Figure titles up to 15 words and legends up to 300 words, given in the manuscript rather than in the image file.', 'https://jhpn.biomedcentral.com/submission-guidelines'),
    tables: f('Table titles above the table (up to 15 words), legends below it (up to 300 words), built with the word processor\'s table function.', 'https://jhpn.biomedcentral.com/submission-guidelines'),
    apc: {
      usd: 2990,
      band: '£2290 / $2990 / €2590',
      text: f('An article processing charge applies to every accepted article; the price is fixed on the acceptance date.', 'https://jhpn.biomedcentral.com/submission-guidelines'),
      waiver: f('Country-tiered pricing pilot, with waivers and discounts for authors in the lowest-income countries; other requests are considered case by case, at submission.', 'https://jhpn.biomedcentral.com/submission-guidelines'),
    },
    indexing: [
      { name: 'PubMed / MEDLINE', verified: true, src: 'https://www.ebi.ac.uk/europepmc/webservices/rest/search?query=ISSN:%222072-1315%22&format=json' },
      { name: 'DOAJ', verified: true, src: 'https://doaj.org/api/search/journals/issn:2072-1315' },
    ],
    review: f('Single anonymous peer review.', 'https://doaj.org/api/search/journals/issn:2072-1315'),
    checklist: [
      'A Declarations section with every subheading (Ethics approval and consent to participate, Consent for publication, Availability of data and materials, Competing interests, Funding, Authors\' contributions, Acknowledgements)',
      'Structured abstract',
      'Three to ten keywords',
      'Vancouver references',
      'Figure and table titles and legends inside the manuscript',
      'A cover letter, with suggested reviewers if you wish',
    ],
    notes: [
      'A section that does not apply is kept with the words "Not applicable", not left out.',
      'Impact factor 3.7 (2025); median time to first decision 6 days, as published on the journal page.',
    ],
    own: false,
  },
  {
    id: 'gph',
    name: 'Global Pediatric Health (now Sage Open Pediatrics)',
    short: 'GPH',
    publisher: 'Sage',
    issns: ['2333-794X'],
    guidelinesUrl: 'https://journals.sagepub.com/author-instructions/GPH',
    checkedOn: CHECKED_ON,
    scope: f('Health issues of children that are common to all regions of the world.', 'https://journals.sagepub.com/home/gph'),
    language: f('English.', 'https://journals.sagepub.com/author-instructions/GPH'),
    articleTypes: [
      {
        id: 'research',
        name: 'Original research article',
        words: f(3000, 'https://journals.sagepub.com/author-instructions/GPH', 'Recommended word limit.'),
        abstractWords: f(150, 'https://journals.sagepub.com/author-instructions/GPH'),
        abstractStyle: f('unstructured', 'https://journals.sagepub.com/author-instructions/GPH'),
        abstractSections: [],
        keywords: f({ min: 5, max: null }, 'https://journals.sagepub.com/author-instructions/GPH', 'A minimum of five keywords.'),
        references: null,
        figures: null,
      },
      { id: 'case', name: 'Case report', words: f(1500, 'https://journals.sagepub.com/author-instructions/GPH'), abstractWords: f(150, 'https://journals.sagepub.com/author-instructions/GPH'), abstractStyle: f('unstructured', 'https://journals.sagepub.com/author-instructions/GPH') },
      { id: 'brief', name: 'Brief report', words: f(2000, 'https://journals.sagepub.com/author-instructions/GPH'), references: f(20, 'https://journals.sagepub.com/author-instructions/GPH'), figures: f(2, 'https://journals.sagepub.com/author-instructions/GPH') },
      { id: 'review', name: 'Review article', words: f(5000, 'https://journals.sagepub.com/author-instructions/GPH'), abstractWords: f(150, 'https://journals.sagepub.com/author-instructions/GPH'), abstractStyle: f('unstructured', 'https://journals.sagepub.com/author-instructions/GPH') },
    ],
    statements: [
      { key: 'ethics', required: true, src: 'https://journals.sagepub.com/author-instructions/GPH', note: 'Research on humans or animals must have applicable ethical approvals.' },
      { key: 'contributions', required: false, src: 'https://journals.sagepub.com/author-instructions/GPH', note: 'CRediT is used by the journal.' },
    ],
    referenceStyle: {
      id: 'harvard',
      name: 'Sage Harvard: author-date in the text, alphabetical reference list',
      example: 'Every in-text citation needs a matching entry in the list, with identical spelling and year.',
      src: 'https://journals.sagepub.com/author-instructions/GPH',
    },
    figures: f('No figure limit is stated for original research; letters carry no figures.', 'https://journals.sagepub.com/author-instructions/GPH'),
    tables: null,
    apc: {
      usd: 2500,
      band: '$2500',
      text: f('A one-time article processing charge of $2500 on acceptance; nothing to pay at submission.', 'https://journals.sagepub.com/author-instructions/GPH'),
      waiver: f('Discounts through Sage\'s open-access agreements with institutions, and full or partial waivers through Sage\'s waiver initiatives.', 'https://journals.sagepub.com/author-instructions/GPH'),
    },
    indexing: [
      { name: 'PubMed / MEDLINE', verified: true, src: 'https://www.ebi.ac.uk/europepmc/webservices/rest/search?query=ISSN:%222333-794X%22&format=json' },
      { name: 'DOAJ', verified: true, src: 'https://doaj.org/api/search/journals/issn:2333-794X' },
    ],
    review: f('Single anonymized: the reviewer knows the author, the author does not know the reviewer. Reviewer reports are not published.', 'https://journals.sagepub.com/author-instructions/GPH'),
    checklist: [
      'Title, keywords and an unstructured abstract of 150 words or fewer',
      'At least five keywords after the abstract',
      'Sage Harvard citations, with every in-text citation matched in the list',
      'Clinical trials: registry name, URL and number at the end of the abstract',
      'Ethical approval where humans or animals are involved',
      'Manuscript in Word with clear heading levels',
    ],
    notes: [
      'The journal now titles itself "Sage Open Pediatrics" on its own home page while keeping the GPH code.',
      'Published under CC BY-NC; the publishing agreement is signed after acceptance.',
    ],
    own: false,
  },
  {
    id: 'bmcped',
    name: 'BMC Pediatrics',
    short: 'BMC Pediatrics',
    publisher: 'BMC (Springer Nature)',
    issns: ['1471-2431'],
    guidelinesUrl: 'https://link.springer.com/journal/12887/submission-guidelines',
    checkedOn: CHECKED_ON,
    scope: f('All aspects of health care in neonates, children and adolescents, with related molecular genetics, pathophysiology and epidemiology. Studies are judged on scientific validity, not on interest or likely impact.', 'https://link.springer.com/journal/12887'),
    language: f('English.', 'https://link.springer.com/journal/12887/submission-guidelines'),
    articleTypes: [
      {
        id: 'research',
        name: 'Research article',
        words: null,
        abstractWords: f(350, 'https://link.springer.com/journal/12887/submission-guidelines/research-article', 'The abstract must not exceed 350 words.'),
        abstractStyle: f('structured', 'https://link.springer.com/journal/12887/submission-guidelines/research-article'),
        abstractSections: ['Background', 'Methods', 'Results', 'Conclusions'],
        keywords: f({ min: 3, max: 10 }, 'https://link.springer.com/journal/12887/submission-guidelines/research-article'),
        references: null,
        figures: null,
      },
    ],
    statements: [
      { key: 'ethics', required: true, src: 'https://link.springer.com/journal/12887/submission-guidelines/research-article', note: 'Name the approving ethics committee and its reference number.' },
      { key: 'consent', required: true, src: 'https://link.springer.com/journal/12887/submission-guidelines/research-article', note: 'Consent for publication, or "Not applicable".' },
      { key: 'data', required: true, src: 'https://link.springer.com/journal/12887/submission-guidelines/research-article', note: '"Availability of data and materials" under Declarations.' },
      { key: 'conflicts', required: true, src: 'https://link.springer.com/journal/12887/submission-guidelines/research-article' },
      { key: 'funding', required: true, src: 'https://link.springer.com/journal/12887/submission-guidelines/research-article' },
      { key: 'contributions', required: true, src: 'https://link.springer.com/journal/12887/submission-guidelines/research-article' },
      { key: 'acknowledgements', required: true, src: 'https://link.springer.com/journal/12887/submission-guidelines/research-article' },
    ],
    referenceStyle: VANCOUVER('https://link.springer.com/journal/12887/submission-guidelines/research-article', 'Vancouver: numbered in order of citation, Index Medicus/MEDLINE journal abbreviations, dataset DOIs given as full URLs.'),
    figures: f('Figure titles up to 15 words and legends up to 300 words, in the manuscript rather than in the image file.', 'https://link.springer.com/journal/12887/submission-guidelines'),
    tables: f('Table titles above the table (up to 15 words), legends below (up to 300 words), as a word-processor table rather than an image.', 'https://link.springer.com/journal/12887/submission-guidelines'),
    apc: {
      usd: 3190,
      band: '£2390 / $3190 / €2690',
      text: f('An article processing charge applies to every accepted article, set on the acceptance date.', 'https://link.springer.com/journal/12887/submission-guidelines'),
      waiver: f('Country-tiered pricing pilot, plus waivers and discounts for authors in the lowest-income countries; other requests at submission.', 'https://link.springer.com/journal/12887/submission-guidelines'),
    },
    indexing: [
      { name: 'PubMed / MEDLINE', verified: true, src: 'https://www.ebi.ac.uk/europepmc/webservices/rest/search?query=ISSN:%221471-2431%22&format=json' },
      { name: 'DOAJ', verified: true, src: 'https://doaj.org/api/search/journals/issn:1471-2431' },
    ],
    review: f('Transparent peer review: if the paper is published, the reviewer reports are published with it, and the reviewers are not named.', 'https://link.springer.com/journal/12887/submission-guidelines'),
    checklist: [
      'A Declarations section with every subheading (Ethics approval and consent to participate, Consent for publication, Availability of data and materials, Competing interests, Funding, Authors\' contributions, Acknowledgements)',
      'Structured abstract of 350 words or fewer, with trial registration where it applies',
      'Three to ten keywords',
      'Vancouver references',
      'Figure and table titles and legends inside the manuscript',
      'CONSORT checklist and flow diagram for a randomised trial',
    ],
    notes: [
      'A section that does not apply keeps its heading with the words "Not applicable".',
      'Studies reporting descriptive results from a single institution are considered only when analogous data have not already been published.',
      'Impact factor 2.3 (2025); median time to first decision 24 days, as published on the journal page.',
    ],
    own: false,
  },
];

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

/** A profile field's value, whether it is a plain fact record or a bare value. */
export const valueOf = (field) => (field && typeof field === 'object' && 'v' in field ? field.v : field);

// ---------------------------------------------------------------- ranking

const countWords = (s) => (String(s || '').match(/\S+/g) || []).length;

/** What the manuscript is, for fitting it against a journal. */
export function paperFacts(text) {
  const t = String(text || '');
  const sections = splitSections(t);
  const abstract = (sections.abstract || '').trim();
  const main = ['introduction', 'methods', 'results', 'discussion', 'conclusion'].map((k) => sections[k] || '').join('\n');
  const refs = parseReferenceList(sections.references || '');
  const keywords = (sections.keywords || '').split(/[;,،\n]/).map((s) => s.trim()).filter(Boolean);
  const figures = (t.match(/\b(?:figure|fig\.)\s*\d+/gi) || []).length;
  const tables = (t.match(/\btable\s*\d+/gi) || []).length;
  const title = (t.trim().split('\n')[0] || '').trim();
  return {
    title,
    abstract,
    abstractWords: countWords(abstract),
    words: countWords(main.trim() ? main : t),
    references: refs.length,
    keywords,
    figures,
    tables,
    statements: Object.fromEntries(STATEMENT_KEYS.map(([key]) => [key, STATEMENT_TESTS[key].test(t)])),
    design: /randomi[sz]ed|trial/i.test(t) ? 'trial'
      : /systematic review|meta-?analysis/i.test(t) ? 'review'
        : /case report/i.test(t) ? 'case'
          : /cohort/i.test(t) ? 'cohort'
            : /cross-?sectional|survey/i.test(t) ? 'cross-sectional' : 'study',
    terms: suggestKeywords({ title, abstract, text: t.slice(0, 20000) }),
  };
}

/** How well a journal's scope covers this manuscript's words, 0–100. */
export function scopeFit(profile, facts) {
  const scope = String(valueOf(profile?.scope) || '').toLowerCase();
  if (!scope) return { score: 50, reason: 'The journal states no scope on the page checked.' };
  const terms = [...new Set([...(facts.terms || []), ...String(facts.title || '').toLowerCase().split(/[^a-z]+/)])]
    .filter((w) => w && w.length > 3);
  if (!terms.length) return { score: 50, reason: 'Not enough of the paper was read to compare it with the scope.' };
  const hit = terms.filter((w) => scope.includes(w.slice(0, 6)));
  const score = Math.round(Math.min(100, 40 + (hit.length / terms.length) * 120));
  return {
    score,
    reason: hit.length
      ? `The scope names ${hit.slice(0, 5).join(', ')}.`
      : 'None of the paper\'s main terms appear in the journal\'s scope as written.',
  };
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
  if (maxWords && facts.words) {
    if (facts.words <= maxWords) {
      score += 15;
      reasons.push({ kind: 'fit', text: `Length: ${facts.words.toLocaleString()} words fits the ${maxWords.toLocaleString()}-word limit.`, weight: 15 });
    } else {
      const over = facts.words - maxWords;
      score -= Math.min(20, Math.round((over / maxWords) * 40));
      reasons.push({ kind: 'fit', text: `Length: ${over.toLocaleString()} words over the ${maxWords.toLocaleString()}-word limit, so it would need cutting.`, weight: -10 });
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

  const required = (profile.statements || []).filter((s) => s.required).map((s) => s.key);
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
    reasons.push({ kind: 'price', text: 'Price: the journal does not state a charge on the page checked.' });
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
export function shapeAbstract(abstract, profile, articleType = 'research') {
  const type = articleTypeOf(profile, articleType);
  const style = valueOf(type?.abstractStyle) || 'unstructured';
  const limit = Number(valueOf(type?.abstractWords)) || null;
  const text = String(abstract || '').trim();
  const words = countWords(text);
  const out = { style, limit, words, over: limit ? Math.max(0, words - limit) : 0, text, shaped: text, changes: [] };
  if (!text) return out;

  // The paper's labels, whether each starts a line or sits inside a paragraph.
  const labels = text.match(/(?:^|[\n.])\s*(background|introduction|objectives?|aims?|methods?|materials and methods|results?|findings|conclusions?)\s*[:：]/gi) || [];
  const alreadyStructured = labels.length >= 3;

  if (style === 'structured') {
    const sections = ['Background', 'Methods', 'Results', 'Conclusions'];
    if (alreadyStructured) {
      // The paper's own labels are read wherever they sit, in one line or
      // several, and each part keeps the paper's words without the label.
      const map = { background: 'Background', introduction: 'Background', objective: 'Background', objectives: 'Background', aim: 'Background', aims: 'Background', method: 'Methods', methods: 'Methods', 'materials and methods': 'Methods', result: 'Results', results: 'Results', findings: 'Results', conclusion: 'Conclusions', conclusions: 'Conclusions' };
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
      // A label the paper already had is not repeated under the new one.
      const bare = (v) => String(v || '').replace(/^\s*(background|methods|results|conclusions)\s*[:：]\s*/i, '').trim();
      out.shaped = sections.map((s) => `${s}: ${bare(parts[s])}`).filter((line) => !/: $/.test(line)).join('\n');
      out.changes.push({ what: 'Abstract headings', note: `Kept the paper's own sentences under ${sections.join(', ')}.` });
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
      out.shaped = sections.map((s) => `${s}: ${bare(groups[s])}`.trim()).filter((line) => !/: $/.test(line)).join('\n');
      out.changes.push({
        what: 'Abstract structure',
        note: `The abstract was one paragraph. The app placed its own sentences under the headings the journal asks for: check that each sentence sits under the right one${n < 4 ? ', and write a Results sentence if the paper has one' : ''}.`,
      });
    }
  } else if (alreadyStructured) {
    out.shaped = text.replace(/(?:^|\n)\s*(background|introduction|objectives?|aims?|methods?|results?|conclusions?)\s*[:：]\s*/gi, ' ').replace(/\s+/g, ' ').trim();
    out.changes.push({ what: 'Abstract structure', note: 'The journal asks for an unstructured abstract: the headings were taken out and the sentences kept.' });
  }

  if (limit && out.over > 0) {
    out.trimmed = trimTo(out.shaped.replace(/^(Background|Methods|Results|Conclusions): /gm, ''), limit);
    out.changes.push({
      what: 'Abstract length',
      note: `${words} words against a ${limit}-word limit. The shorter version below keeps the paper's own opening sentences and stops at the limit: read it before using it, because something will be missing.`,
    });
  }
  return out;
}

/** The journal-specific version of the manuscript: what to send, and what changes. */
export function prepareForJournal(text, profile, { articleType = 'research', thesis = false } = {}) {
  const t = String(text || '');
  const facts = paperFacts(t);
  const type = articleTypeOf(profile, articleType);
  const sections = splitSections(t);
  const abstract = shapeAbstract(sections.abstract || '', profile, articleType);
  const required = (profile.statements || []).filter((s) => s.required);
  const statements = required.map((s) => {
    const present = STATEMENT_TESTS[s.key].test(t);
    const drafts = present ? [] : statementDrafts(s.key === 'conflicts' ? 'conflicts' : s.key, { thesis });
    return {
      key: s.key,
      label: (STATEMENT_KEYS.find(([k]) => k === s.key) || [, s.key])[1],
      required: true,
      present,
      note: s.note || '',
      draft: drafts.length ? drafts[0][1] : '',
      src: s.src,
    };
  });

  const keywords = valueOf(type?.keywords) || null;
  const keywordLine = facts.keywords.length
    ? `Keywords: ${facts.keywords.join('; ')}`
    : `Keywords: ${suggestKeywords({ title: facts.title, abstract: facts.abstract, text: t }).join('; ')}`;

  const limits = [
    { what: 'Main text', value: facts.words, limit: Number(valueOf(type?.words)) || null },
    { what: 'Abstract', value: facts.abstractWords, limit: Number(valueOf(type?.abstractWords)) || null },
    { what: 'References', value: facts.references, limit: Number(valueOf(type?.references)) || null },
    { what: 'Keywords', value: facts.keywords.length, limit: valueOf(type?.keywords)?.max || null, min: valueOf(type?.keywords)?.min || null },
    { what: 'Figures and tables', value: facts.figures + facts.tables, limit: Number(valueOf(type?.figures)) || null },
  ].map((row) => ({ ...row, over: row.limit ? Math.max(0, row.value - row.limit) : 0, under: row.min ? Math.max(0, row.min - row.value) : 0 }));

  const checklist = (profile.checklist || []).map((item) => ({ item, done: null }));
  const titlePage = [
    `Title: ${facts.title || '[title]'}`,
    'Authors: [full names, in the journal\'s order]',
    'Affiliations: [institution, city, country]',
    'Corresponding author: [name, address, email]',
    `Word count: ${facts.words.toLocaleString()} main text, ${abstract.words} abstract`,
    `Keywords: ${facts.keywords.length || '[to add]'}`,
    `Figures: ${facts.figures}; Tables: ${facts.tables}; References: ${facts.references}`,
  ].join('\n');

  const changes = [
    ...abstract.changes,
    ...(keywords ? [{ what: 'Keywords', note: `The journal asks for ${keywords.min ? `at least ${keywords.min}` : 'up to'} ${keywords.max ? `and at most ${keywords.max}` : ''} keywords${keywords.note ? ` (${keywords.note})` : ''}; the paper lists ${facts.keywords.length}.`, after: keywordLine }] : []),
    ...statements.filter((s) => !s.present).map((s) => ({ what: `${s.label} statement`, note: `Required by the journal and missing from the paper.`, after: s.draft })),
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
