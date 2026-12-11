// PubMed query → other databases' syntax (Polyglot idea, own rules).
// Pure — tested.

export function translateSearch(pubmedQuery) {
  const query = pubmedQuery.trim();
  // Strip PubMed field tags, keep terms and Boolean structure
  const terms = query
    .replace(/\[([^\]]+)\]/g, (match, tag) => `@@${tag.replace(/\s+/g,'_')}@@`)
    .split(/\s+/)
    .filter(Boolean);

  const rebuild = (tagMap, quote = '"') => terms.map((token) => {
    const tagMatch = token.match(/^(.*)@@([^@]+)@@(.*)$/);
    if (tagMatch) {
      const [, before, tag, after] = tagMatch;
      const mapped = tagMap[tag.toLowerCase().replace(/_/g,' ')] || '';
      return `${before}${mapped}${after}`;
    }
    return token;
  }).join(' ').replace(/\s+/g, ' ').trim();

  return {
    embase: rebuild({
      'mesh terms': '/exp', mesh: '/exp', 'title/abstract': ':ti,ab',
      tiab: ':ti,ab', title: ':ti', abstract: ':ab', author: ':au',
    }),
    cochrane: rebuild({
      'mesh terms': ' (MeSH descriptor)', mesh: ' (MeSH descriptor)',
      'title/abstract': ':ti,ab,kw', tiab: ':ti,ab,kw',
    }),
    scopus: rebuild({
      'title/abstract': ' (TITLE-ABS-KEY)', tiab: ' (TITLE-ABS-KEY)',
      'mesh terms': ' (INDEXTERMS)', mesh: ' (INDEXTERMS)',
    }),
    wos: rebuild({
      'title/abstract': ' (Topic)', tiab: ' (Topic)',
      'mesh terms': ' (Topic)', mesh: ' (Topic)',
    }),
    note: 'MeSH terms need mapping to Emtree in Embase — check each exploded term. '
      + 'Free-text synonyms carry across; field tags above are approximations to verify in each database.',
  };
}
