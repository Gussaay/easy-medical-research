// Titles and abstracts from the databases sometimes carry markup, either as tags
// (<i>Mycoplasma</i>) or already escaped (&lt;sup&gt;®&lt;/sup&gt;). Seen on the live
// app, 16 Dec 2026. This turns them into the plain words a reader expects.

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', '#39': "'" };

function decode(text) {
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+\d*);/gi, (whole, name) => {
    const key = name.toLowerCase();
    if (key in ENTITIES) return ENTITIES[key];
    if (key.startsWith('#x')) { const n = parseInt(key.slice(2), 16); return Number.isFinite(n) ? String.fromCodePoint(n) : whole; }
    if (key.startsWith('#')) { const n = parseInt(key.slice(1), 10); return Number.isFinite(n) ? String.fromCodePoint(n) : whole; }
    return whole;
  });
}

/** Plain text with no tags, entities decoded, spaces tidied. */
export function plainText(value) {
  let text = String(value ?? '');
  // decode twice: some records are escaped twice (&amp;lt;i&amp;gt;)
  for (let i = 0; i < 2 && /&[#a-z0-9]+;/i.test(text); i += 1) text = decode(text);
  return text
    .replace(/<\/?(i|b|em|strong|sup|sub|u|span|scp|sc|mml:[a-z]+|math|jats:[a-z]+)\b[^>]*>/gi, '')
    .replace(/<br\s*\/?>/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}
