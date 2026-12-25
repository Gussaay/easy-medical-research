// The writing quality check: things in a draft that an examiner reads as
// careless or as pasted from a chatbot, in English and Arabic. Six groups:
//   refs      references that could not be found, malformed DOIs or ISBNs,
//             references listed but never cited and citations with no entry
//   leftover  chatbot replies, cut-off disclaimers, placeholders and the
//             marks chat tools leave in copied text
//   empty     wording that says little: inflated importance, vague
//             attributions with no citation, formula conclusions
//   style     heavy dashes, lists of three, "not only … but", and chapters
//             whose style differs sharply from the rest
//   claims    cited sentences worded more strongly than a study can carry
//             ("proves", "causes"), from claimStrength.js
//   across    the parts against each other: abbreviations, one spelling, the
//             abstract's numbers in the body, citations past the list (paperBrief.js)
// Each flag says why, quotes the sentence, and, only where the fix is
// mechanical, offers one. The lists are our own wording. Pure — tested.
import { crossPartChecks } from './paperBrief.js';
import { sectionKind } from './outline.js';
import { citationAudit } from './verifier.js';
import { claimStrength } from './claimStrength.js';

const ARABIC = /[؀-ۿ]/;
const sentencesOf = (text) => String(text || '').split(/\n+/)
  .flatMap((para) => para.split(/(?<=[.!?؟。])\s+/))
  .map((s) => s.replace(/\s+/g, ' ').trim())
  .filter((s) => s.length > 3);
const wordCount = (text) => (String(text || '').match(/\S+/g) || []).length;
const HAS_CITE = /\[\s*\d{1,3}(?:\s*[-–,]\s*\d{1,3})*\s*\]|\([^()]{0,120}?(?:19|20)\d{2}[a-z]?\)|[¹²³⁴⁵⁶⁷⁸⁹⁰]|\(\s*\d{1,3}(?:\s*[-–,]\s*\d{1,3})*\s*\)/;

// ---------- leftovers from chat tools ----------

const LEFTOVER = [
  // a reply to the person who asked, not text of a paper
  { re: /\b(?:certainly|sure|of course|absolutely)[!,.]?\s+(?:here(?:'s| is| are)|below is|I(?:'ve| have))/i, kind: 'reply' },
  { re: /\bhere(?:'s| is) (?:a|an|the) (?:revised|rewritten|improved|updated|polished|draft|summary|version)\b/i, kind: 'reply' },
  { re: /\b(?:I hope (?:this|that) helps|let me know if you(?:'d| would)? (?:like|want|need)|feel free to (?:ask|let me know)|would you like me to)\b/i, kind: 'reply' },
  { re: /\bas an AI(?: language model)?\b|\bas a large language model\b/i, kind: 'disclaimer' },
  { re: /\b(?:as of|up to) my (?:last|latest) (?:knowledge )?(?:update|training)\b|\bmy (?:knowledge|training) (?:cut-?off|data)\b|\bI (?:cannot|can't|don't have the ability to) (?:browse|access real-time)\b/i, kind: 'disclaimer' },
  { re: /(?:بالتأكيد|بكل سرور|طبعًا|طبعا)[!،.]?\s*(?:إليك|هذه|هذا)/, kind: 'reply' },
  { re: /إليك (?:نسخة|النسخة|صياغة|الصياغة|ملخص|نص)/, kind: 'reply' },
  { re: /(?:آمل|أتمنى) أن (?:يكون|تكون) (?:هذا|هذه) (?:مفيد|مفيدة|مفيدًا|مفيداً)|هل (?:تريد|تودّ|تود) (?:مني )?أن|لا تتردد في/, kind: 'reply' },
  { re: /(?:بصفتي|كوني|بوصفي) (?:نموذج|نموذجًا|نموذجا) (?:لغويًا|لغويا|ذكاء|للذكاء)|كنموذج (?:لغوي|ذكاء)/, kind: 'disclaimer' },
  { re: /(?:حسب|حتى|وفق) آخر تحديث (?:لمعلوماتي|لبياناتي|لمعرفتي)|لا (?:أستطيع|يمكنني) (?:تصفح|الوصول إلى) (?:الإنترنت|المعلومات الحديثة)/, kind: 'disclaimer' },
];

const PLACEHOLDER = /\[(?:insert|add|your|author|name|date|citation|reference|source|year|number|x+|n|journal|title|institution|أدخل|أضف|اسم|ضع|المرجع|التاريخ|السنة|العنوان|الرقم)[^\]]{0,40}\]|\bXX(?:\.X)?%|\b(?:lorem ipsum|TBD|TODO)\b|\(citation needed\)|\(المرجع\)/i;
const MARKS = /:?contentReference\[[^\]]*\](?:\{[^}]*\})?|\[?oaicite:\d+\]?(?:\{[^}]*\})?|\bcite(?:turn\d+\w*)+|\bturn\d+(?:search|news|view|fetch)\d+\b|【\d+[†:][^】]*】|\{index=\d+\}/g;
const UTM = /([?&])utm_source=(?:chatgpt\.com|openai|chat\.openai\.com|copilot|perplexity|gemini)[^\s&)\]]*/gi;
const MD_LEFT = /\*\*[^*\n]{2,80}\*\*|^#{1,4}\s+\S/m;

// ---------- wording that says little ----------

const EMPTY_EN = [
  ['plays? (?:a )?(?:crucial|pivotal|vital|key|significant|critical|central) role', 'importance'],
  ['(?:stands|serves) as a (?:testament|cornerstone|beacon|reminder)', 'importance'],
  ['(?:is|remains) a testament to', 'importance'],
  ['in today\'s (?:fast-paced|rapidly changing|modern|ever-changing) (?:world|era|society)', 'importance'],
  ['(?:ever-evolving|ever-changing|dynamic|complex) landscape', 'importance'],
  ['(?:a )?rich tapestry', 'importance'],
  ['(?:delves?|delving) (?:into|deeper)', 'vocab'],
  ['navigat(?:e|es|ing) the (?:complexities|challenges|intricacies)', 'vocab'],
  ['in the realm of', 'vocab'],
  ['(?:underscores|highlights|emphasizes|emphasises) the (?:importance|significance|need|critical)', 'importance'],
  ['paving the way for', 'importance'],
  ['it is (?:important|worth|crucial) (?:to note|noting|to mention|to highlight) that', 'filler'],
  ['it should be noted that', 'filler'],
  ['(?:studies|research|evidence|literature) (?:has|have) (?:shown|suggested|demonstrated|indicated)', 'vague'],
  ['(?:experts|scholars|researchers|many authors) (?:agree|argue|believe|suggest|have noted)', 'vague'],
  ['it is (?:widely|generally|commonly) (?:believed|accepted|known|recognized|recognised)', 'vague'],
  ['(?:challenges and (?:future )?(?:prospects|directions|opportunities))', 'formula'],
  ['despite (?:these|its|the) challenges', 'formula'],
  ['the future (?:looks|is) (?:bright|promising)', 'formula'],
  ['(?:not only|not just)\\b[^.;]{3,80}\\bbut (?:also)?', 'parallel'],
  ['it\'?s not (?:just|only|merely)? ?[^.;,]{2,40}[,;] it\'?s', 'parallel'],
].map(([re, kind]) => ({ re: new RegExp(`\\b${re}`, 'i'), kind }));

const EMPTY_AR = [
  ['(?:يلعب|تلعب|يؤدي|تؤدي)(?:\\s+\\S+){0,4}\\s+دور[\\u064B\\u0627]*\\s+(?:محوري|حيوي|هام|مهم|بارز|أساسي|جوهري)', 'importance'],
  ['(?:تجدر الإشارة|من الجدير بالذكر|ومن الجدير بالذكر|لا بد من الإشارة) (?:إلى )?أن', 'filler'],
  ['في (?:عالمنا|عصرنا) (?:المتسارع|الحديث|الراهن|المعاصر)', 'importance'],
  ['في ظل (?:التطورات|التغيرات|التحولات) (?:المتسارعة|الراهنة)', 'importance'],
  ['(?:يسلط|تسلط|يلقي|تلقي) الضوء على', 'vocab'],
  ['حجر (?:الزاوية|الأساس)', 'importance'],
  ['(?:يمهد|تمهد) الطريق (?:أمام|نحو|ل)', 'importance'],
  ['(?:أشارت|أظهرت|بينت|أثبتت) (?:العديد من |الكثير من )?(?:الدراسات|الأبحاث|البحوث)', 'vague'],
  ['(?:يرى|يتفق|يؤكد) (?:الخبراء|الباحثون|العلماء|المختصون)', 'vague'],
  ['(?:من المعروف|من المسلم به|من المتعارف عليه) أن', 'vague'],
  ['التحديات والآفاق(?: المستقبلية)?', 'formula'],
  ['(?:رغم|على الرغم من) (?:هذه|تلك) التحديات', 'formula'],
  ['لا يمكن (?:إنكار|تجاهل) (?:أهمية|دور)', 'importance'],
  ['(?:ليس|لا يقتصر) (?:فقط|الأمر)[^.؟]{3,80}(?:بل|وإنما)', 'parallel'],
].map(([re, kind]) => ({ re: new RegExp(re), kind }));

// Words that chat tools use far more than authors do. One is fine; many together are a signal.
const AI_WORDS_EN = /\b(?:delve|delves|delving|tapestry|intricate|intricacies|pivotal|underscore[sd]?|showcas(?:e|es|ed|ing)|foster(?:s|ed|ing)?|garner(?:s|ed)?|meticulous(?:ly)?|vibrant|testament|seamless(?:ly)?|leverag(?:e|es|ed|ing)|multifaceted|nuanced|commendable|realm|landscape|holistic|navigat(?:e|es|ing)|bolster(?:s|ed)?|enduring|interplay|noteworthy|paramount)\b/gi;
const AI_WORDS_AR = /(?:محوري|جوهري|حيوي|متسارع|يسلط الضوء|نسيج|بالغ الأهمية|لا يتجزأ|شامل(?:ة)? ومتكامل|آفاق|تعزيز|تمكين|استدامة|منظومة|ركيزة)/g;

// ---------- references ----------

const DOI_IN = /\b10\.\S+/;
export const validDoi = (doi) => /^10\.\d{4,9}\/[^\s"<>]+$/.test(String(doi || '').replace(/[.,;)\]]+$/, ''));

/** ISBN-10 or ISBN-13 with a correct check digit. */
export function validIsbn(isbn) {
  const s = String(isbn || '').replace(/[\s-]/g, '').toUpperCase();
  if (/^\d{9}[\dX]$/.test(s)) {
    const sum = [...s].reduce((t, c, i) => t + (c === 'X' ? 10 : Number(c)) * (10 - i), 0);
    return sum % 11 === 0;
  }
  if (/^\d{13}$/.test(s)) {
    const sum = [...s].reduce((t, c, i) => t + Number(c) * (i % 2 ? 3 : 1), 0);
    return sum % 10 === 0;
  }
  return false;
}

const REF_STATE = {
  'no-index-record': ['Not found in any index searched (Crossref, PubMed, OpenAlex and others). It may be misquoted or may not exist. Check it against the paper itself.', 'لم يُعثر عليه في أي فهرس بُحث فيه (Crossref وPubMed وOpenAlex وغيرها). قد يكون منقولًا خطأً أو غير موجود. طابقه مع الورقة نفسها.'],
  mismatch: ['Found, but its details differ from the record', 'وُجد، لكن بياناته تختلف عن السجل'],
};

function refFlags({ references = [], checks = [], text = '', refText = '' }) {
  const out = [];
  references.forEach((r, i) => {
    const raw = r.raw || '';
    const label = r.number ? `[${r.number}]` : `#${i + 1}`;
    const c = checks?.[i];
    if (c && REF_STATE[c.state]) {
      const [en, ar] = REF_STATE[c.state];
      const fields = (c.fields || []).map((f) => f.field || f).filter((f) => typeof f === 'string').join(', ');
      out.push({ group: 'refs', kind: c.state === 'mismatch' ? 'ref-mismatch' : 'ref-missing', quote: raw, label,
        why: [`${en}${fields && c.state === 'mismatch' ? `: ${fields}` : ''}.`.replace('..', '.'), `${ar}${fields && c.state === 'mismatch' ? `: ${fields}` : ''}.`.replace('..', '.')] });
    }
    const doi = r.doi || (raw.match(DOI_IN) || [])[0];
    if (doi && !validDoi(doi)) out.push({ group: 'refs', kind: 'bad-doi', quote: raw, label, why: [`The DOI "${doi}" is not in a valid form (10.xxxx/…).`, `معرّف DOI "${doi}" ليس بصيغة صحيحة (10.xxxx/…).`] });
    for (const m of raw.matchAll(/ISBN(?:-1[03])?:?\s*([\dX][\d\sX-]{8,16}[\dX])/gi)) {
      if (!validIsbn(m[1])) out.push({ group: 'refs', kind: 'bad-isbn', quote: raw, label, why: [`The ISBN ${m[1]} has a wrong check digit, so it does not match any book.`, `رقم ISBN ‏${m[1]} رقم التحقق فيه خاطئ، فلا يطابق أي كتاب.`] });
    }
  });
  if (text && refText) {
    for (const f of citationAudit(text, refText).findings) {
      if (f.kind === 'listed-not-cited') out.push({ group: 'refs', kind: 'listed-not-cited', label: `[${f.n}]`, quote: (references.find((r) => r.number === f.n) || {}).raw || '', why: [`Reference ${f.n} is in the list but never cited in the text.`, `المرجع ${f.n} في القائمة لكنه لم يُستشهد به في النص.`] });
      else if (f.kind === 'cited-not-listed') out.push({ group: 'refs', kind: 'cited-not-listed', label: f.n ? `[${f.n}]` : '', quote: '', why: [`${f.detail}.`, f.n ? `الاستشهاد [${f.n}] ليس له مدخل في قائمة المراجع.` : 'استشهاد في النص ليس له مدخل مطابق في قائمة المراجع.'] });
    }
  }
  return out;
}

// ---------- the check ----------

/**
 * Flags in the draft: [{ group, kind, quote, why:[en, ar], fix?:{ find, text } , count? }].
 * sections: [{ title, text }] for the style-shift check (optional).
 */
export function writingQuality({ text = '', sections = [], references = [], checks = [], refText = '' } = {}) {
  const flags = [];
  const sentences = sentencesOf(text);
  const add = (f) => flags.push(f);
  const capped = {};
  const room = (kind, max = 6) => { capped[kind] = (capped[kind] || 0) + 1; return capped[kind] <= max; };

  for (const s of sentences) {
    // Chatbot replies and disclaimers: the sentence does not belong in a paper.
    const left = LEFTOVER.find((x) => x.re.test(s));
    if (left && room(left.kind, 10)) {
      add({ group: 'leftover', kind: left.kind, quote: s, fix: { find: s, text: '' },
        why: left.kind === 'reply'
          ? ['This reads as a chatbot talking to the person who asked, not as part of a paper.', 'هذه الجملة تخاطب من سأل روبوت المحادثة، وليست جزءًا من بحث.']
          : ['This is an AI disclaimer about its own knowledge or abilities.', 'هذا تنويه من الذكاء الاصطناعي عن حدود معرفته أو قدراته.'] });
      continue;
    }
    if (PLACEHOLDER.test(s) && room('placeholder', 10)) {
      add({ group: 'leftover', kind: 'placeholder', quote: s, why: ['A placeholder was left to be filled in.', 'بقي نص مؤقت كان ينبغي ملؤه.'] });
    }
    const marks = s.match(MARKS);
    if (marks && room('marks', 10)) {
      const clean = s.replace(MARKS, '').replace(/\s{2,}/g, ' ').replace(/\s+([.,;:])/g, '$1').trim();
      add({ group: 'leftover', kind: 'marks', quote: s, fix: { find: s, text: clean }, why: [`Marks a chat tool leaves when text is copied out of it (${[...new Set(marks)].slice(0, 2).join(', ')}).`, `علامات يتركها أداة المحادثة عند نسخ النص منها (${[...new Set(marks)].slice(0, 2).join('، ')}).`] });
    }
    if (UTM.test(s) && room('utm', 10)) {
      UTM.lastIndex = 0;
      const clean = s.replace(UTM, (all, sep) => (sep === '?' ? '?' : '')).replace(/\?(?=[\s)\]]|$)/g, '').replace(/\?&/g, '?');
      add({ group: 'leftover', kind: 'utm', quote: s, fix: { find: s, text: clean }, why: ['This link carries a tag showing it was copied from a chatbot answer.', 'هذا الرابط يحمل وسمًا يدل على نسخه من إجابة روبوت محادثة.'] });
    }
    UTM.lastIndex = 0;
    if (MD_LEFT.test(s) && room('markdown', 6)) {
      add({ group: 'style', kind: 'markdown', quote: s, fix: { find: s, text: s.replace(/\*\*([^*]+)\*\*/g, '$1').replace(/^#{1,4}\s+/, '') }, why: ['Raw formatting marks (** or #) were pasted as text.', 'لُصقت علامات تنسيق خام (** أو #) كنص.'] });
    }

    // Wording that says little.
    const arabic = ARABIC.test(s);
    for (const e of arabic ? EMPTY_AR : EMPTY_EN) {
      const m = s.match(e.re);
      if (!m) continue;
      if (e.kind === 'vague' && HAS_CITE.test(s)) continue;
      if (!room(e.kind, e.kind === 'parallel' ? 4 : 6)) continue;
      const why = {
        importance: ['Inflated importance: it tells the reader something matters instead of showing why.', 'تضخيم للأهمية: يخبر القارئ بأن الأمر مهم بدل أن يبيّن السبب.'],
        vocab: ['Stock phrasing that adds no meaning here.', 'عبارة جاهزة لا تضيف معنى هنا.'],
        filler: ['A lead-in that can go: the sentence says the same without it.', 'مقدمة يمكن حذفها: الجملة تقول المعنى نفسه بدونها.'],
        vague: ['Says who thinks so without naming them. Cite the studies, or say what they found.', 'تنسب الرأي لجهة دون تسميتها. استشهد بالدراسات أو اذكر ما وجدته.'],
        formula: ['A formula ending that many generated texts share. Say what your findings mean for practice.', 'خاتمة نمطية تتكرر في النصوص المولّدة. قل ماذا تعني نتائجك للممارسة.'],
        parallel: ['"Not only … but also" framing: often the plain statement is stronger.', 'صيغة "ليس فقط … بل": غالبًا تكون العبارة المباشرة أقوى.'],
      }[e.kind];
      const flag = { group: 'empty', kind: e.kind, phrase: m[0], quote: s, why };
      // The lead-ins are the one case with a safe mechanical fix: drop them.
      if (e.kind === 'filler') {
        const rest = s.slice(0, m.index) + s.slice(m.index + m[0].length).replace(/^[\s,،]+/, '');
        const fixed = rest.charAt(0).toUpperCase() + rest.slice(1);
        if (fixed.trim().length > 10) flag.fix = { find: s, text: fixed.trim() };
      }
      add(flag);
      break;
    }
  }

  // Style across the whole text.
  const words = wordCount(text);
  const per1000 = (n) => (words ? (n / words) * 1000 : 0);
  const dashes = sentences.filter((s) => /—|\s–\s/.test(s));
  const dashCount = (text.match(/—|\s–\s/g) || []).length;
  if (dashCount >= 6 && per1000(dashCount) > 3) {
    add({ group: 'style', kind: 'dashes', count: dashCount, quote: dashes[0] || '', why: [`${dashCount} long dashes (—). Academic writing uses commas, brackets or a new sentence; a draft full of them reads as generated.`, `${dashCount} شرطة طويلة (—). الكتابة الأكاديمية تستخدم الفواصل أو الأقواس أو جملة جديدة، وكثرتها توحي بأن النص مولّد.`] });
    dashes.slice(0, 6).forEach((s) => add({ group: 'style', kind: 'dash', quote: s, fix: { find: s, text: s.replace(/\s*—\s*/g, ', ').replace(/\s–\s/g, ', ') }, why: ['A long dash that a comma can replace.', 'شرطة طويلة يمكن أن تحل محلها فاصلة.'] }));
  }
  const threes = sentences.filter((s) => /\b[\w-]+, [\w-]+,? and [\w-]+\b/.test(s) || /\S+،\s*\S+،?\s*و\S+/.test(s));
  if (threes.length >= 6 && per1000(threes.length) > 6) {
    add({ group: 'style', kind: 'threes', count: threes.length, quote: threes[0], why: [`${threes.length} sentences list things in threes. Used this often, the pattern reads as formula. Keep the items that carry meaning.`, `${threes.length} جملة تسرد الأشياء ثلاثًا ثلاثًا. تكرار هذا النمط يبدو قالبيًا. أبقِ العناصر التي تحمل معنى.`] });
  }

  // A chapter whose style differs sharply from the others.
  const profile = (t) => {
    const w = wordCount(t);
    const ss = sentencesOf(t);
    const ai = (String(t).match(AI_WORDS_EN) || []).length + (String(t).match(AI_WORDS_AR) || []).length;
    const dash = (String(t).match(/—/g) || []).length;
    return { w, len: ss.length ? w / ss.length : 0, ai: w ? (ai / w) * 1000 : 0, dash: w ? (dash / w) * 1000 : 0 };
  };
  const usable = sections.filter((s) => wordCount(s.text) >= 250).map((s) => ({ ...s, p: profile(s.text) }));
  if (usable.length >= 3) {
    const median = (xs) => { const a = [...xs].sort((x, y) => x - y); return a[Math.floor(a.length / 2)]; };
    const mAi = median(usable.map((s) => s.p.ai));
    const mLen = median(usable.map((s) => s.p.len));
    const mDash = median(usable.map((s) => s.p.dash));
    for (const s of usable) {
      const reasons = [];
      if (s.p.ai >= 6 && s.p.ai > Math.max(2, mAi * 2.5)) reasons.push([`far more stock words such as "pivotal" or "delve" (${Math.round(s.p.ai)} per 1,000 words against ${Math.round(mAi)} elsewhere)`, `كلمات جاهزة أكثر بكثير مثل "محوري" (${Math.round(s.p.ai)} لكل 1000 كلمة مقابل ${Math.round(mAi)} في غيره)`]);
      if (mLen && (s.p.len > mLen * 1.7 || s.p.len < mLen / 1.7)) reasons.push([`sentences of ${Math.round(s.p.len)} words on average against ${Math.round(mLen)} elsewhere`, `جمل بمتوسط ${Math.round(s.p.len)} كلمة مقابل ${Math.round(mLen)} في غيره`]);
      if (s.p.dash >= 3 && s.p.dash > Math.max(1, mDash * 3)) reasons.push(['many more long dashes than the other chapters', 'شرطات طويلة أكثر بكثير من بقية الفصول']);
      if (reasons.length >= 1 && (reasons.length >= 2 || s.p.ai >= 6)) {
        add({ group: 'style', kind: 'shift', section: s.title, quote: '', why: [`"${s.title}" reads differently from the rest: ${reasons.map((r) => r[0]).join('; ')}. An examiner may ask who wrote it.`, `"${s.title}" يختلف أسلوبه عن بقية النص: ${reasons.map((r) => r[1]).join('؛ ')}. قد يسأل الممتحن من كتبه.`] });
      }
    }
  }

  // Cited sentences worded more strongly than a study can carry.
  flags.push(...claimStrength(sentences));
  flags.push(...refFlags({ references, checks, text, refText }));
  // The same terms, spelling and numbers in every part (paperBrief.js, 23 Dec 2026).
  const parts = sections.map((s) => ({ name: s.title || '', kind: sectionKind(s.title || ''), text: s.text || '' }));
  for (const c of crossPartChecks(parts, { references: references.length || 0 }).slice(0, 20)) {
    flags.push({ group: 'across', kind: c.kind, section: c.where, quote: c.quote || '', detail: c.detail || '', why: [c.text, c.ar || c.text] });
  }
  const counts = flags.reduce((c, f) => ({ ...c, [f.group]: (c[f.group] || 0) + 1 }), {});
  return { flags, counts, words };
}

export const GROUPS = [
  ['refs', 'References', 'المراجع'],
  ['leftover', 'Left over from a chat tool', 'بقايا من أداة محادثة'],
  ['empty', 'Wording that says little', 'صياغة قليلة المعنى'],
  ['claims', 'Claims stronger than their source', 'ادعاءات أقوى من مصدرها'],
  ['style', 'Style', 'الأسلوب'],
  ['across', 'Consistency across the parts', 'الاتساق بين الأجزاء'],
];
