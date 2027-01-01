# Proposal evidence discovery and lawful in-app reading
Fix for the Proposal → What is known search, not the private research library.
The previous ranker discarded all partial matches whenever three all-concept hits
were returned, even if 15 records from each provider had been retrieved. The
proposal UI offered only the source link and had no access or abstract view.

- One page requests up to 20 results each from existing public PubMed and Europe
  PMC adapters. First 20 distinct records are visible; users can show the remainder
  and request the next database page (PubMed retstart, Europe PMC cursor). Four
  bounded rounds per query; provider counts may overlap and are not unique totals.
  Failures are separate from a true zero, and failed cursors remain retryable.
- Exact DOI/PMID identity is used to deduplicate, with cautious title+year fallback
  where identifiers do not conflict. Every returned record is retained for
  ranking, not silently removed because its text is unavailable. Closest term
  overlap and partial/related candidates are marked; neither guarantees relevance.
- The researcher can edit focused country and service-quality alternatives
  before running a search. Only the explicit search words leave the device,
  not the proposal/private corpus. Broader search is a separate, explicit option;
  generic results do not establish a geographical or research gap. No auto-keep.
- Accessible abstract is shown in the proposal card. Full article body is read
  only when Europe PMC confirms exact identity and open-access eligibility.
  Relative to the source, the text view omits figures/tables/references and
  labels truncation. Restriction/no indexed open copy/unchecked states are
  separate; metadata-only citations are candidates, not evidence of findings.
  Publisher/DOI link and optional lawful OpenAlex copy link are provided, never
  a paywall bypass. Proposal automated writing remains grounded in selected
  indexed abstracts (max 20); known retracted and metadata-only records are
  excluded from that evidence set. User-selected existing records are retained.
- No new paid service, subscription gate, private paper collection, or agent
  backend changes. Public API traffic is user-triggered and bounded.

## Verification
Seven focused tests for discovery, dedup, paging, access, exact identity and
focused-query suggestions. `scripts/proposal-search-browser.mjs` uses a
synthetic signed-in account and actual Proposal route, with isolated index
fixtures, open and restricted reading, mobile/desktop and project selection.
Generic live public query `perinatal care AND neonates` initially retrieved 39
distinct records, then 79 after one more page, with 21 not-open-indexed and 18
open-indexed among those 79. This is a test of public API connectivity and
pagination; the Node smoke does not parse PubMed XML abstracts. No patient data
or paid keys were used.
