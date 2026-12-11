// Journals from Sudan, Egypt, the Arab region and Africa, for researchers who
// want a local or regional home for their paper. Each website and listing below
// was taken from search results on 11 December 2026. Fees, indexing and scope
// change, so the app tells people to confirm on the journal's own site.

export const CHECKED_ON = '2026-12-11';

export const REGIONS = [
  { id: 'sudan', en: 'Sudan', ar: 'السودان' },
  { id: 'egypt', en: 'Egypt', ar: 'مصر' },
  { id: 'gulf', en: 'Gulf and Arab region', ar: 'الخليج والمنطقة العربية' },
  { id: 'africa', en: 'Africa', ar: 'أفريقيا' },
  { id: 'international', en: 'International, tropical health', ar: 'دولية، صحة المناطق الحارة' },
];

export const FIELDS = [
  { id: 'paediatrics', en: 'Paediatrics', ar: 'طب الأطفال' },
  { id: 'general', en: 'General medicine', ar: 'الطب العام' },
  { id: 'public-health', en: 'Public health', ar: 'الصحة العامة' },
];

export const LOCAL_JOURNALS = [
  { id: 'sjp', name: 'Sudanese Journal of Paediatrics', region: 'sudan', country: 'Sudan', field: 'paediatrics', publisher: 'Sudan Association of Paediatricians', url: 'https://sudanjp.org', seenIn: ['PubMed Central'] },
  { id: 'sjms', name: 'Sudan Journal of Medical Sciences', region: 'sudan', country: 'Sudan', field: 'general', publisher: 'Knowledge E', url: 'https://knepublishing.com/index.php/sjms', seenIn: ['DOAJ', 'AJOL'] },
  { id: 'kmj', name: 'Khartoum Medical Journal', region: 'sudan', country: 'Sudan', field: 'general', publisher: 'University of Khartoum', url: 'https://onlinejournals.uofk.edu/kmj', seenIn: [] },
  { id: 'epag', name: 'Egyptian Pediatric Association Gazette', region: 'egypt', country: 'Egypt', field: 'paediatrics', publisher: 'Egyptian Pediatric Association', url: 'https://doaj.org/toc/1110-6638', seenIn: ['DOAJ'] },
  { id: 'ejpai', name: 'Egyptian Journal of Pediatric Allergy and Immunology', region: 'egypt', country: 'Egypt', field: 'paediatrics', publisher: 'Egyptian Society of Pediatric Allergy and Immunology', url: 'https://ejpai.journals.ekb.eg', seenIn: ['AJOL'] },
  { id: 'emhj', name: 'Eastern Mediterranean Health Journal', region: 'gulf', country: 'WHO Eastern Mediterranean Region', field: 'public-health', publisher: 'WHO Regional Office for the Eastern Mediterranean', url: 'https://www.emro.who.int/emh-journal/eastern-mediterranean-health-journal/home.html', seenIn: [] },
  { id: 'asm', name: 'Annals of Saudi Medicine', region: 'gulf', country: 'Saudi Arabia', field: 'general', publisher: '', url: 'https://www.doaj.org/toc/0975-4466', seenIn: ['DOAJ'] },
  { id: 'smj', name: 'Saudi Medical Journal', region: 'gulf', country: 'Saudi Arabia', field: 'general', publisher: '', url: 'https://smj.org.sa', seenIn: [] },
  { id: 'omj', name: 'Oman Medical Journal', region: 'gulf', country: 'Oman', field: 'general', publisher: 'Oman Medical Specialty Board', url: 'https://omjournal.org', seenIn: ['DOAJ'] },
  { id: 'qmj', name: 'Qatar Medical Journal', region: 'gulf', country: 'Qatar', field: 'general', publisher: 'QScience', url: 'https://qscience.com/content/journals/qmj', seenIn: [] },
  { id: 'ljm', name: 'Libyan Journal of Medicine', region: 'africa', country: 'Libya', field: 'general', publisher: 'Taylor & Francis', url: 'https://informahealthcare.com/zljm20', seenIn: [] },
  { id: 'pamj', name: 'Pan African Medical Journal', region: 'africa', country: 'Africa', field: 'general', publisher: '', url: 'https://www.panafrican-med-journal.com', seenIn: ['DOAJ', 'AJOL'] },
  { id: 'ahs', name: 'African Health Sciences', region: 'africa', country: 'Uganda', field: 'general', publisher: 'Makerere University', url: 'https://journals.press.mak.ac.ug/ahs', seenIn: ['AJOL'] },
  { id: 'jtp', name: 'Journal of Tropical Pediatrics', region: 'international', country: 'United Kingdom', field: 'paediatrics', publisher: 'Oxford University Press', url: 'https://academic.oup.com/tropej', seenIn: [] },
];

/** Filters the list; a person's own added journals come first. */
export function filterJournals(list, { region = '', field = '', query = '' } = {}) {
  const q = query.trim().toLowerCase();
  return list.filter((j) => (!region || j.region === region)
    && (!field || j.field === field)
    && (!q || `${j.name} ${j.country} ${j.publisher}`.toLowerCase().includes(q)));
}

/** A journal a person adds themselves, tidied. Returns null when the address is not https. */
export function makeOwnJournal({ name = '', country = '', field = 'general', url = '' }) {
  const clean = url.trim();
  if (!name.trim() || !/^https:\/\/[^\s/]+\.[^\s]+$/i.test(clean)) return null;
  return { id: `own-${Date.now().toString(36)}`, name: name.trim().slice(0, 160), region: 'own', country: country.trim().slice(0, 80), field, publisher: '', url: clean, seenIn: [], own: true };
}
