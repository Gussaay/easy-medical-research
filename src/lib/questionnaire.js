// A questionnaire from what a study measures (Dr Qusay, 26 Dec 2026: "add tool that help data collection and
// questionnaire generation to the first module"). It is an ordinary data form (datacollection.js) whose fields also
// carry the question as it is asked and the part of the paper form it stands in, so the same form is printed, filled
// on a phone and analysed. Everything here is worked out on the device. Pure.
import { slugify } from './datacollection.js';
import { choicesOf } from './projectdata.js';
import { aboutChildren, isWorker } from './proposalpeople.js';

export const WAYS = [
  { id: 'interview', en: 'I ask the questions', ar: 'أنا أطرح الأسئلة', say: 'An interviewer reads each question out', sayAr: 'يقرأ الباحث كل سؤال' },
  { id: 'self', en: 'People fill it in', ar: 'يملؤه المشاركون', say: 'Each person reads and answers alone', sayAr: 'يقرأ كل شخص ويجيب وحده' },
  { id: 'records', en: 'From hospital records', ar: 'من سجلات المستشفى', say: 'Copied from files, nobody is asked', sayAr: 'تُنقل من الملفات ولا يُسأل أحد' },
];
WAYS.push({ id: 'observe', en: 'I watch and tick', ar: 'أراقب وأسجل', say: 'A checklist filled by an observer', sayAr: 'قائمة يملؤها مراقب' });
export const PARTS = [
  { id: 'start', en: 'Before you start', ar: 'قبل البدء' },
  { id: 'background', en: 'Background', ar: 'معلومات أساسية' },
  { id: 'exposure', en: 'What may be linked to it', ar: 'ما قد يرتبط به' },
  { id: 'outcome', en: 'The main outcome', ar: 'النتيجة الرئيسية' },
  { id: 'more', en: 'Other questions', ar: 'أسئلة أخرى' },
];

const YN = ['Yes', 'No'];
const SCHOOL = ['No schooling', 'Primary', 'Secondary', 'University or higher'];
// [name of the variable, the question, how it is answered]. {x} is the child or the person.
const KNOWN = [
  [/^age in months$|^age \(months?\)$/i, 'How old is {x}, in completed months?', { type: 'number', min: 0 }],
  [/^age in years$|^age \(years?\)$/i, 'How old is {x}, in completed years?', { type: 'number', min: 0, max: 120 }],
  [/^age$/i, 'How old is {x}?', { type: 'number', min: 0, max: 120 }],
  [/^(sex|gender)$/i, 'Is {x} male or female?', { type: 'choice', options: ['Male', 'Female'] }],
  [/^(residence|place of residence|setting of residence)$/i, 'Where does {x} live?', { type: 'choice', options: ['Urban', 'Rural', 'Camp or displaced'] }],
  [/^(mother|maternal|mother'?s) (education|level of education)|^maternal education/i, 'What is the highest school level the mother finished?', { type: 'choice', options: SCHOOL }],
  [/^(father|paternal|father'?s) (education|level of education)/i, 'What is the highest school level the father finished?', { type: 'choice', options: SCHOOL }],
  [/^(education|level of education|education level)$/i, 'What is the highest school level you finished?', { type: 'choice', options: SCHOOL }],
  [/^(marital status)$/i, 'What is your marital status?', { type: 'choice', options: ['Single', 'Married', 'Divorced', 'Widowed'] }],
  [/^(occupation|job|work)$/i, 'What is your main work?', { type: 'text' }],
  [/^(birth ?weight)( in (kg|g|grams))?$/i, 'What was the birth weight?', { type: 'number', min: 0 }],
  [/^weight( in kg| \(kg\))?$/i, 'Weight today, in kilograms', { type: 'number', min: 0, max: 300, measure: true }],
  [/^(height|length)( in cm| \(cm\))?$/i, 'Height or length today, in centimetres', { type: 'number', min: 20, max: 250, measure: true }],
  [/^(muac|mid.?upper arm circumference)/i, 'Mid-upper arm circumference, in centimetres', { type: 'number', min: 5, max: 60, measure: true }],
  [/^(family|household) size$/i, 'How many people live in the household?', { type: 'number', min: 1, max: 60 }],
  [/^exclusive breast ?feeding$/i, 'Was the child given only breast milk for the first six months?', { type: 'yesno' }],
  [/^(vaccination|immuni[sz]ation)( status)?$/i, 'Is the child fully vaccinated for age? Look at the card.', { type: 'choice', options: ['Fully', 'Partly', 'Not vaccinated', 'No card seen'] }],
];

const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
/** "Household water source" in a sentence: its first letter small, unless it is a short form such as HIV. */
const inside = (s) => (/^[A-Z]{2}/.test(s) ? s : s.charAt(0).toLowerCase() + s.slice(1));

/** The question that asks for one variable: { ask, type, options, min, max, check }. check: the words are only a first try. */
export function questionFor(v, { child = false, way = 'interview' } = {}) {
  const name = String(v?.name || '').replace(/_/g, ' ').replace(/\s+/g, ' ').trim();
  const own = choicesOf(v);
  const hit = KNOWN.find(([re]) => re.test(name));
  const x = child ? 'the child' : way === 'self' ? 'you' : 'the participant';
  const base = { options: own, min: '', max: '' };
  if (hit) {
    const [, ask, how] = hit;
    const { measure, ...rest } = how;
    const said = way === 'records' ? cap(name) : way === 'self' && !child ? ask.replace('is {x}', 'are you').replace('does {x}', 'do you') : ask.replace('{x}', x);
    return { ...base, ...rest, options: own.length ? own : rest.options || [], type: own.length ? 'choice' : rest.type, ask: said };
  }
  const type = v?.type && v.type !== 'text' ? v.type : own.length ? 'choice' : v?.type || 'text';
  if (way === 'records') return { ...base, type, ask: cap(name) };
  if (way === 'observe') return { ...base, type, ask: type === 'yesno' ? `Was this seen: ${inside(name)}?` : cap(name), check: true };
  const n = inside(name);
  const ask = type === 'yesno' ? (child ? `Has the child had ${n}?` : `Have you had ${n}?`) : type === 'number' ? `What is the ${n}?` : type === 'date' ? `On what date: ${n}?`
    : type === 'choice' && own.length ? `Which of these describes the ${n}?` : `Tell me about the ${n}.`;
  return { ...base, type, ask: way === 'self' ? ask.replace(/^Tell me about the/, 'Write the') : ask, check: true };
}

/** A name for the column, not used yet. Words with no Latin letters give none of their own, so they take a number. */
export function columnName(label, used = new Set()) {
  const base = /[a-z0-9]/i.test(label) ? slugify(label) : 'question';
  let name = base;
  for (let i = 2; used.has(name) || (base === 'question' && name === base); i += 1) name = `${base.slice(0, 36)}_${i - (base === 'question' ? 1 : 0)}`;
  return name;
}

const partOf = (role) => (role === 'outcome' ? 'outcome' : role === 'exposure' ? 'exposure' : 'background');
const field = (label, ask, type, part, more = {}) => ({ name: slugify(label), label, ask, type, part, required: false, options: [], min: '', max: '', ...more });

/** The fields of the whole form. vars: [{ name, role, type, options, how }]; way: how it is collected. */
export function makeQuestions({ vars = [], way = 'interview', child = false } = {}) {
  const out = [
    field('Form number', 'Form number (never a name or a phone number)', 'text', 'start', { required: true }),
    field('Date', way === 'records' ? 'Date the file was read' : 'Date', 'date', 'start'),
  ];
  if (way !== 'records') out.push(field('Consent', child ? 'The study was explained and the parent agrees to take part.' : 'The study was explained and I agree to take part.', 'yesno', 'start', { required: true }));
  const used = new Set(out.map((f) => f.name));
  for (const v of vars) {
    const label = String(v?.name || '').trim();
    if (!label || out.some((f) => f.label.toLowerCase() === label.toLowerCase())) continue;
    const name = columnName(label, used);
    used.add(name);
    const { check, ...q } = questionFor(v, { child, way });
    out.push(field(label, q.ask, q.type, partOf(v.role), { ...q, name, role: v.role || '', ...(check ? { check: true } : {}) }));
  }
  const order = PARTS.map((p) => p.id);
  return out.map((f, i) => [f, i]).sort(([a, i], [b, j]) => order.indexOf(a.part) - order.indexOf(b.part) || i - j).map(([f]) => f);
}

/** "Age, sex; mother's education" or one on each line -> variables, the kind of answer guessed from the name. */
export function varsFromText(text) {
  return String(text || '').split(/[\n;]|,(?![^()]*\))/).map((x) => x.replace(/^[\s\-•*\d.)]+/, '').trim()).filter(Boolean)
    .map((name) => ({ name: cap(name), role: '', type: /\b(age|weight|height|length|number|size|count|score|months?|years?|level of (?!education)|dose|income)\b/i.test(name) ? 'number' : /^(has|had|history of|ever|use of|any)\b|\bstatus$/i.test(name) ? 'yesno' : 'text' }));
}

/** Whether a study is about children, from its own words. */
export function aboutChild(text, P = '') {
  const t = String(text || '');
  const staff = P || t;
  return isWorker(staff) ? aboutChildren({ P: staff, question: t }) : /\b(child|children|infants?|newborns?|neonat|toddlers?|under[- ]five|paediatric|pediatric|pupils?|adolescents?)\b/i.test(t);
}

// ------------------------------------------------------------- on paper

const box = (o) => `☐ ${o}`;
function answerLine(f) {
  if (f.type === 'yesno') return YN.map(box).join('     ');
  if (f.type === 'choice') return f.options.length ? [...f.options, ...(f.options.some((o) => /^other/i.test(o)) ? [] : ['Other: ____________'])].map(box).join('     ') : '______________________________';
  if (f.type === 'multi') return `${f.options.map(box).join('     ')}     (tick all that apply)`;
  if (f.type === 'scale') return ['1', '2', '3', '4', '5'].map(box).join('     ');
  if (f.type === 'date') return '____ / ____ / ________';
  if (f.type === 'number') return `__________${f.min !== '' && f.max !== '' && f.max ? `   (between ${f.min} and ${f.max})` : ''}`;
  return '____________________________________________________________';
}

/** The form as a document to print: numbered questions under their parts, with boxes and lines to write on. */
export function toPaper(name, fields, way = 'interview') {
  const out = [`# ${name}`, '', way === 'self' ? 'Please answer every question. Your name is not needed.' : way === 'records' ? 'Copy each answer from the file. Leave a dash where the file does not say.' : 'Read each question as it is written, and tick or write the answer.', ''];
  let n = 0;
  for (const p of PARTS) {
    const mine = fields.filter((f) => (f.part || 'more') === p.id);
    if (!mine.length) continue;
    out.push(`## ${p.en}`, '');
    for (const f of mine) { n += 1; out.push(`**${n}. ${f.ask || f.label}**${f.required ? ' *' : ''}`, answerLine(f), ''); }
  }
  return out.join('\n');
}

// ------------------------------------------------ KoboToolbox and ODK

const KOBO = { text: 'text', number: 'decimal', scale: 'select_one', date: 'date', choice: 'select_one', multi: 'select_multiple', yesno: 'select_one' };
/** The sheets of an XLSForm: { survey, choices, settings }. A question with choices names its list, so the choices show. */
export function toXlsform(name, fields) {
  const survey = [];
  const choices = [];
  let open = '';
  for (const f of fields) {
    const part = PARTS.find((p) => p.id === f.part);
    if ((part?.id || '') !== open) {
      if (open) survey.push({ type: 'end_group', name: '', label: '' });
      open = part?.id || '';
      if (open) survey.push({ type: 'begin_group', name: `part_${open}`, label: part.en });
    }
    const options = f.type === 'yesno' ? YN : f.type === 'scale' ? ['1', '2', '3', '4', '5'] : ['choice', 'multi'].includes(f.type) ? f.options || [] : [];
    const kind = options.length || !/^select/.test(KOBO[f.type] || '') ? KOBO[f.type] || 'text' : 'text';
    const list = f.type === 'yesno' ? 'yes_no' : `${f.name}_list`;
    const low = f.min !== '' && f.min != null; const high = f.max !== '' && f.max != null;
    survey.push({ type: options.length ? `${kind} ${list}` : kind, name: f.name, label: f.ask || f.label || f.name, required: f.required ? 'yes' : 'no',
      constraint: kind === 'decimal' && (low || high) ? [low ? `. >= ${f.min}` : '', high ? `. <= ${f.max}` : ''].filter(Boolean).join(' and ') : '' });
    if (!choices.some((c) => c.list_name === list)) options.forEach((o, i) => choices.push({ list_name: list, name: f.choiceCodes?.find(c=>c.code===o)?.code || (/[a-z0-9]/i.test(o) ? slugify(o) : `choice_${i + 1}`), label: f.choiceCodes?.find(c=>c.code===o)?.label || o }));
  }
  if (open) survey.push({ type: 'end_group', name: '', label: '' });
  return { survey, choices, settings: [{ form_title: name, form_id: slugify(name) }] };
}

// ------------------------------------------- questions an AI may suggest

const TYPES = new Set(['text', 'number', 'date', 'choice', 'multi', 'yesno', 'scale']);
export const suggestPrompt = ({ title = '', aims = '', fields = [], way = 'interview', child = false }) => `You help a medical researcher write a questionnaire (${way === 'records' ? 'a form filled from hospital records' : way === 'self' ? 'filled in by the participants' : 'read out by an interviewer'}${child ? ', about a child, answered by the parent' : ''}).
Study: ${String(title).slice(0, 300)}
Objectives: ${String(aims).slice(0, 1500) || 'not written yet'}
Already asked: ${fields.map((f) => f.label).join('; ').slice(0, 1500)}
Suggest at most 10 more questions that the objectives need and that are not asked yet. One thing in each question, plain words, no leading words, no names or phone numbers.
Reply with JSON only: {"questions":[{"variable":"short name","question":"the question","type":"text|number|date|choice|multi|yesno|scale","options":["..."],"why":"the objective it answers, in a few words"}]}`;

/** The suggestions of a reply that can be used, without what is asked already. */
export function readSuggestions(json, fields = []) {
  const have = new Set(fields.map((f) => f.name));
  const out = [];
  for (const q of Array.isArray(json?.questions) ? json.questions : []) {
    const label = String(q?.variable || '').trim().slice(0, 60);
    const ask = String(q?.question || '').trim().slice(0, 300);
    const type = TYPES.has(q?.type) ? q.type : 'text';
    const options = (Array.isArray(q?.options) ? q.options : []).map((o) => String(o).trim()).filter(Boolean).slice(0, 12);
    if (!label || !ask || have.has(slugify(label)) || /\b(name|phone|telephone|address|national id)\b/i.test(label)) continue;
    if (['choice', 'multi'].includes(type) && options.length < 2) continue;
    have.add(slugify(label));
    out.push({ ...field(label, ask, type, 'more', { options: ['choice', 'multi'].includes(type) ? options : [] }), why: String(q?.why || '').trim().slice(0, 160) });
  }
  return out.slice(0, 10);
}
