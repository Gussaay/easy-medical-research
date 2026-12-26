// The words of a sentence that say what it is about. "care", "increase" and "common" stand in every
// paper, so two texts that share only those are not on the same point (phone test, 26 Dec 2026: a
// chest X-ray paper offered for a sentence on nannies). Pure.
const LITTLE = 'the and for with from that this were was are has have had been their than which among into also more most less such these those using used other there where when while within without however between after before during about both each very many much some only over under first second third they them then thus hence therefore because would could should will shall being does done made make makes well even still just like upon onto whose whom what your ours need needs';
const COMMON = `study studies research paper papers result results finding findings found shown show shows reported report reports evidence literature review analysis data method methods approach
children child infant infants baby babies patient patients people population group groups case cases number numbers rate rates level levels percent year years month months week weeks age aged
increase increased increases increasing decrease decreased reduce reduced reduces reducing reduction improve improved improves improving improvement cause causes caused causing effect effects affect affects affected impact impacts influence lead leads leading risk risks factor factors associated association related relation linked link
health healthy care provide provided provides providing provision quality important importance significant significantly significance major main common commonly high higher highest low lower lowest poor good better best different various several general generally global worldwide world country countries region regions area areas local national international
condition conditions problem problems issue issues challenge challenges outcome outcomes long short term early late time times large small overall particular particularly specific especially include includes including included develop developed developing development support supported need needed necessary ensure essential critical crucial role play process system systems service services based basis primary secondary setting settings strategy strategies intervention interventions management assessment available potential possible likely known identified identify understanding contribute contributes contributing prevalence incidence burden often usually additional future current recent previous presence present raise raises raised concern concerns around value values limited resource resources heightened receive receives received allow allows allowed ranged range ranging context targeted target further status confidence interval ratio odds criteria positive negative done certain despite indicates indicate indicated aspect certain together place five four seven eight nine requirement required requires estimated estimate total proportion half quarter means approximately almost nearly every daily million billion thousand`;
// "deaths" and "death" are one word.
const cut = (w) => (w.length > 4 ? w.replace(/([^s])s$/, '$1') : w).slice(0, 6);
const GENERIC = new Set(COMMON.split(/\s+/).map(cut));
const SKIP = new Set(LITTLE.split(' '));
const wordsIn = (t) => String(t || '').toLowerCase().replace(/[^a-z0-9\s-]/g, ' ').split(/[\s-]+/).filter((w) => w.length > 3 && !/^\d+$/.test(w) && !SKIP.has(w));

/** The stems of the telling words, each once. */
export const tellingStems = (t) => new Set(wordsIn(t).map(cut).filter((s) => !GENERIC.has(s)));
/** The telling words themselves, in the order they stand, each stem once. */
export function tellingWords(t) {
  const met = new Set();
  return wordsIn(t).filter((w) => { const s = cut(w); if (GENERIC.has(s) || met.has(s)) return false; met.add(s); return true; });
}
/** How many telling words two texts share. */
export function sharedTelling(a, b) {
  const have = tellingStems(b);
  return [...tellingStems(a)].filter((s) => have.has(s)).length;
}
