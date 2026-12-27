// A plan told as done, for the first draft of a paper whose data are in: "will be compared" becomes "was
// compared" (report on 1.0.224, B2). Only the tense changes; what was really done is for the author to
// confirm, so the draft says so beside it. Ethics approval and consent are never told as done here. Pure.
const PLURAL = new Set('people children women men data staff criteria participants patients they we those these both others groups nurses mothers fathers teachers doctors analyses phenomena and all many several who'.split(' '));
const PAST = { be: 'was', have: 'had', begin: 'began', give: 'gave', take: 'took', come: 'came', go: 'went', get: 'got', make: 'made', do: 'did', see: 'saw', read: 'read', write: 'wrote', choose: 'chose', keep: 'kept', find: 'found', meet: 'met', tell: 'told', say: 'said', know: 'knew', hold: 'held', lead: 'led', leave: 'left', put: 'put', set: 'set', run: 'ran', show: 'showed', cover: 'covered', stop: 'stopped', enrol: 'enrolled', enroll: 'enrolled', code: 'coded', fill: 'filled', ask: 'asked', draw: 'drew', send: 'sent', speak: 'spoke', bring: 'brought', teach: 'taught', weigh: 'weighed', spend: 'spent' };
const DOING = new Set('fill record write measure weigh ask interview collect group agree code review take note check compare enter follow visit examine test explain count give read complete observe'.split(' '));
const past = (v) => PAST[v] || (/e$/.test(v) ? `${v}d` : /[^aeiou]y$/.test(v) ? `${v.slice(0, -1)}ied` : /^[^aeiou]*[aeiou][^aeiouwxy]$/.test(v) ? `${v}${v.at(-1)}ed` : `${v}ed`);
const ONE = /^(?:everyone|each|every|one|nobody|somebody|it|this|that|a|an|the main|the result|the model)\b/i;

/** Is the subject before "will" more than one? */
function many(before) {
  const subject = before.split(/[.;:!?]\s|\n/).pop().replace(/,[^,]*,\s*$/, ' ').trim();
  // "Refusals were counted, and age will …": what stands before the last "and" already has its verb.
  const own = subject.match(/^(.*\b(?:was|were|did|had)\b.*?),?\s+(?:and|but)\s+(.+)$/i);
  const clause = (own ? own[2] : subject).split(/,\s+|\b(?:and|but|so|because|while|when|where|that|which|if)\s+(?=(?:the|a|an|each|every|this|it|they|people|numbers|all)\b)/i).pop().trim() || subject;
  if (ONE.test(clause) && !/\band\b/.test(clause)) return false;
  if (/\band\s+(?:the\s+)?[\w-]+$/.test(clause)) return true;
  // The head stands before "of", "in", "from", "with", "who": "the records of one worker", "people in the study".
  const head = clause.replace(/^(.*?\S)\s+(?:of|in|from|with|who|at|among|between|for|on|by|given|taken|made)\b.*$/i, '$1').split(/\s+/).pop()?.toLowerCase().replace(/[^a-z]/g, '') || '';
  return PLURAL.has(head) || (/s$/.test(head) && !/(?:ss|us|is|sis)$/.test(head));
}

/** The text with its plans told as done. Lines of a table, blanks and headings stay as they are. */
export function asDone(text) {
  return String(text || '').split('\n').map((line) => {
    if (/^\s*(?:\||#|\[)/.test(line)) return line;
    let out = ''; let rest = line.replace(/\b([Ii]t|[Tt]he results) will be reported with\b/g, (x, w) => `${w} ${/results/i.test(w) ? 'are' : 'is'} reported with`);
    for (;;) {
      const m = rest.match(/\bwill(\s+(?:not|also|only|then|first|still|never|always|each|all|both))?\s+([a-z]+)\b/);
      if (!m) break;
      const before = rest.slice(0, m.index);
      const adv = m[1] || '';
      const verb = m[2];
      const not = /\bnot\b/.test(adv);
      const said = verb === 'be' ? `${many(out + before) ? 'were' : 'was'}${adv}` : not ? `did not ${verb}` : `${adv.trim()}${adv ? ' ' : ''}${past(verb)}`;
      out += before + said;
      rest = rest.slice(m.index + m[0].length);
      // "will watch each visit and fill in a form": the verbs that hang on the same "will".
      if (verb !== 'be' && !not) rest = rest.replace(/^[^.;:]*/, (clause) => clause.replace(/(,\s+(?:and\s+)?|\band\s+)([a-z]+)\b/g, (x, join, v) => (DOING.has(v) ? `${join}${past(v)}` : x)));
    }
    return (out + rest)
      .replace(/\bcan be left out\b/g, 'could be left out')
      .replace(/\b(who|that) (come|meet)s? (to|the)\b/g, (x, w, v, t) => `${w} ${past(v)} ${t}`).replace(/\bmeets the criteria\b/g, 'met the criteria')
      .replace(/\bagree to take part may differ from those who do not\b/g, 'agreed to take part may differ from those who did not').replace(/\bhas a random effect\b/g, 'had a random effect').replace(/\bsize is reached\b/g, 'size was reached').replace(/\banalysis adjusts for\b/g, 'analysis adjusted for').replace(/\bwhere that is possible\b/g, 'where that was possible')
      .replace(/\b(is|are) (?=(?:allocated|enrolled|randomised|randomized|measured|calculated|compared)\b)/g, (x, b) => (b === 'is' ? 'was ' : 'were '))
      .replace(/\b(when|if|where) (they|there|the numbers) are\b/g, '$1 $2 were');
  }).join('\n');
}

const ACTS = 'watch|record|fill|ask|measure|weigh|interview|collect|note|check|observe|complete|follow|visit|examine|test|write|take|choose|select|invite|enter|review|work|come|meet|agree|give|care|attend|receive|live';
/** Who took part and how the data came, told in the present in the plan, as things that were done. */
export const presentAsDone = (text) => String(text || '').split('\n').map((line) => (/^\s*(?:\||#|\[)/.test(line) ? line : line
  .replace(/\b(is|are) (?=(?:\w+ly )?(?:\w+ed|done|taken|given|chosen|seen|kept|eligible|on duty|working|present)\b)/g, (x, b) => (b === 'is' ? 'was ' : 'were '))
  .replace(/\bcan (?=(?:take|be|join)\b)/g, 'could ')
  .replace(/\bwho have\b/g, 'who had').replace(/\bwho do not\b/g, 'who did not').replace(/\bwho refuse\b/g, 'who refused')
  .replace(new RegExp(`\\b(who|we|they|observers?|collectors?|researchers?|assistants?|nurses?|staff|workers?|participants?|person|people|and|then)( also| then)? (${ACTS})(?:es|s)?\\b(?! (?:hygiene|record|form|unit)s?\\b)`, 'gi'), (x, who, adv, v) => `${who}${adv || ''} ${past(v.toLowerCase())}`))).join('\n');

const NONE = /^(?:however,?\s+)?(?:none of (?:these|the|them)|among (?:these|the) (?:papers|studies)|no (?:paper|study) (?:among|of) (?:these|them))/i;
const words = (s) => new Set((String(s).toLowerCase().match(/[a-z]{4,}/g) || []).map((w) => w.slice(0, 6)));
const alike = (a, b) => { const x = words(a); const y = words(b); let n = 0; for (const w of x) if (y.has(w)) n += 1; return n / Math.max(1, Math.min(x.size, y.size)); };
const split = (p) => p.split(/(?<=[.!?])\s+(?=[A-Z(])/);
/**
 * What the papers do not answer, said once and in the last part that says it (the gap): the same sentence in
 * the parts before it is taken out. parts: texts in the order they are read.
 */
export function gapOnce(parts) {
  const kept = [];
  return [...parts].reverse().map((text) => String(text || '').split(/\n{2,}/).reverse().map((p) => split(p).filter((s) => {
    const plain = s.replace(/\([^()]*\d{4}[^()]*\)/g, '').trim();
    if (!NONE.test(plain)) return true;
    if (kept.length && kept.some((k) => alike(k, plain) >= 0.5 || NONE.test(k))) return false;
    kept.push(plain);
    return true;
  }).join(' ')).filter(Boolean).reverse().join('\n\n')).reverse();
}
/** "None of these papers" where no paper stands before it: said of the studies that were found. */
export const standAlone = (s, which = 'we found') => String(s || '').replace(/\b([Tt])he papers (?:we|I) (?:kept|found|read|have)\b/g, `$1he studies ${which}`).replace(/\b([Nn])one of (?:these|the) (?:papers|studies)\b/g, `$1one of the studies ${which}`).replace(/\b([Aa])mong these (?:papers|studies)\b/g, `$1mong the studies ${which}`);
