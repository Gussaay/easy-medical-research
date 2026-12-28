// The research agent in the app: ask the child health library (v1:
// pneumonia and respiratory infection, malnutrition and growth, IMNCI).
//   Tier 0  own key: the server finds the passages, this device writes the answer
//           with the person's own key, and the same checks run here.
//   Tier 1  app free AI, after the consent screen (library questions only).
//   Tier 2  app paid AI, when the owner switches it on.
// The server decides what each person may use; the app only asks.
import { requireAiConsent, requestScope, CONSENT_ERROR } from './aiconsent.js';
import { firebaseApp } from './firebase.js';
import { ask as askAi, hasOwnKey, ownKeyOrder } from './ai.js';
import { answerPrompt, readJson } from '../../agent-functions/core/prompts.js';
import { anchorAnswer, checkAnswer } from '../../agent-functions/core/checks.js';
import { isArabic } from '../../agent-functions/core/query.js';
import { questionFacts } from '../../agent-functions/core/fit.js';
import { hasHealthSubject } from '../../agent-functions/core/scope.js';
import { patientData, CONSENT_VERSION } from '../../agent-functions/core/tiers.js';
import { LIBRARY_ANSWERS_ON, groupBySource, libraryFirst } from './librarysearch.js';
import { lookupIdentifier } from './sources.js';

export { CONSENT_VERSION, patientData };
export const LIBRARY_LABEL = { en: 'Child health library (v1)', ar: 'مكتبة صحة الطفل (الإصدار 1)' };

let fns = null;
async function call(name, data) {
  if (!fns) {
    const F = await import('firebase/functions');
    fns = { F, f: F.getFunctions(firebaseApp(), 'us-central1') };
  }
  try {
    const r = await fns.F.httpsCallable(fns.f, name, { timeout: 120000 })(data);
    return r.data;
  } catch (e) {
    const reason = e?.details?.reason || e?.message || 'error';
    const err = new Error(reason);
    err.reason = reason;
    err.code = e?.code || '';
    throw err;
  }
}

export const giveConsent = (language) => call('agentConsent', { version: CONSENT_VERSION, adult: true, language });
export const withdrawConsent = () => call('agentConsent', { withdraw: true });
// The app's MCP server for outside AI programs (agent-functions/core/mcp.js).
export const MCP_ADDRESS = 'https://easy-medical-research.web.app/mcp';
export const mcpRequest = (req) => call('agentMcpRequest', { req });
export const mcpApprove = (req, approve) => call('agentMcpApprove', { req, approve });
export const mcpGrants = (revoke = '') => call('agentMcpGrants', revoke ? { revoke } : {});
export const flagCitation = ({ kind = 'wrong-citation', passageId = '', paperId = '' }) => call('agentFlag', { kind, passageId, paperId });

// The consent check is before the callable is invoked, not merely before a provider
// responds. Injectable transport permits refusal tests without loading Firebase.
export async function callAuthorizedAgentText(name, data, { consentScope = requestScope(), signal, transport = call } = {}) {
  const pd = patientData(data.question);
  if (pd) { const e = new Error('patient-data'); e.reason = 'patient-data'; e.detail = pd; throw e; }
  try { await requireAiConsent(consentScope, { channel: 'library', signal }); }
  catch { const e = new Error(CONSENT_ERROR); e.reason = 'data-consent-required'; throw e; }
  if (signal?.aborted) { const e = new Error(CONSENT_ERROR); e.reason = 'data-consent-required'; throw e; }
  return transport(name, { ...data, dataConsent: true });
}

/** Search the library: papers and passages only, no answer is written. */
export async function searchLibrary(question, opts = {}) {
  const pd = patientData(question);
  if (pd) { const e = new Error('patient-data'); e.reason = 'patient-data'; e.detail = pd; throw e; }
  if (!hasHealthSubject(question)) return { library: '', missing: '', sources: [], noEvidence: true, noSuitable: 'outOfScope' };
  const grouped = groupBySource(await callAuthorizedAgentText('agentSearch', { question }, opts));
  return { ...grouped, noSuitable: grouped.noEvidence ? 'noSuitable' : null };
}

/**
 * Library sources for one sentence, each with its full record from Crossref
 * (authors, journal, volume) so it can be cited, and the passage that matched.
 * Gives [] when the library has nothing close enough or cannot be reached.
 */
export async function librarySourcesForClaim(sentence, web = []) {
  let result = null;
  try { result = await searchLibrary(sentence); } catch { return libraryFirst(null, web); }
  const { library, web: rest } = libraryFirst(result, web);
  const papers = [];
  for (const s of library) {
    try {
      const rec = await lookupIdentifier(s.doi);
      papers.push({ ...rec, fromLibrary: true, sourceClass: s.sourceClass, libraryQuote: s.passages[0]?.text || '' });
    } catch { /* a paper Crossref cannot give is left out */ }
  }
  return { library: papers, web: rest };
}

/** The longest a library question may take before the person is told, in ms. */
export const LIBRARY_ASK_MS = 150000;

/** Rejects with reason 'too-slow' when the promise has not settled in ms. */
export function withinTime(promise, ms = LIBRARY_ASK_MS) {
  let t;
  const late = new Promise((_, no) => { t = setTimeout(() => { const e = new Error('too-slow'); e.reason = 'too-slow'; no(e); }, ms); });
  return Promise.race([promise, late]).finally(() => clearTimeout(t));
}

/** The person's own key only: never the app's AI, which needs the consent screen. */
async function askOwnKey(prompt, only = null, consentScope = requestScope(), signal) {
  const order = only ? ownKeyOrder().filter((p) => p === only) : ownKeyOrder();
  if (!order.length) { const e = new Error('no-key'); e.reason = 'no-key'; throw e; }
  let last = null;
  for (const provider of order) {
    try { return await askAi(prompt, { provider, consentScope, signal }); } catch (e) { if (e?.message === CONSENT_ERROR || signal?.aborted) { e.reason = 'data-consent-required'; throw e; } last = e; }
  }
  const e = new Error(last?.message || 'own-key-failed');
  e.reason = 'own-key-failed';
  e.detail = last?.message || '';
  throw e;
}

/**
 * Ask the library. tier 0 needs the person's own key on this device.
 * onStage('search' | 'write') says what is happening, for the screen.
 */
export async function askLibrary(question, { tier, provider = null, onStage = () => {}, consentScope = requestScope(), signal, transport }) {
  if (!LIBRARY_ANSWERS_ON) { const e = new Error('answers-off'); e.reason = 'answers-off'; throw e; }
  const pd = patientData(question);
  if (pd) { const e = new Error('patient-data'); e.reason = 'patient-data'; e.detail = pd; throw e; }
  if (tier === 0) {
    if (!hasOwnKey()) { const e = new Error('no-key'); e.reason = 'no-key'; throw e; }
    onStage('search');
    const found = await callAuthorizedAgentText('agentSearch', { question }, { consentScope, signal, transport });
    if (!found.passages.length) return { library: found.library, noEvidence: true, hidden: found.hidden || null, sentences: [], references: [], gaps: '' };
    const language = isArabic(question) ? 'Arabic' : 'English';
    onStage('write');
    const reply = await askOwnKey(answerPrompt(question, found.passages, language, found.missing), provider, consentScope, signal);
    const checked = checkAnswer(readJson(reply) || { no_evidence: true }, found.passages, found.papers);
    const anchored = anchorAnswer(checked, found.passages, found.papers);
    return { library: found.library, language, ...checked, ...anchored, noEvidence: checked.noEvidence || !anchored.sentences.length, dropped: checked.dropped.length };
  }
  onStage('write');
  return callAuthorizedAgentText('agentAsk', { question, tier, task: 'library-question' }, { consentScope, signal, transport });
}

// Reasons that are a step for the person, not a failed AI: the next AI would
// meet the same one, so the app stops and says it.
const STOPS = new Set(['consent-needed', 'data-consent-required', 'patient-data', 'too-long', 'answers-off', 'sign-in', 'ai-off']);

const NAMES = { shared: ["the app's free AI", 'ذكاء التطبيق المجاني'], gemini: ['Gemini (your key)', 'Gemini (مفتاحك)'], groq: ['Groq (your key)', 'Groq (مفتاحك)'], paid: ["the app's paid AI", 'ذكاء التطبيق المدفوع'], claude: ['Claude', 'Claude'] };
export const aiLabel = (id, ar) => (NAMES[id] || [id, id])[ar ? 1 : 0];

/**
 * Ask the library with each AI chosen in Settings, in its order: when one
 * fails, say so with onSwitch and go to the next; when all fail, throw one
 * error that names each and why (owner, 2026-12-16).
 * order: provider ids from Settings, already switched on and usable.
 */
export async function askLibraryInOrder(question, { order, onStage = () => {}, onSwitch = () => {}, each = (x) => x, signal, consentScope = requestScope() }) {
  const tried = [];
  const list = order.length ? order : ['shared'];
  for (let i = 0; i < list.length; i += 1) {
    const id = list[i];
    const tier = id === 'gemini' || id === 'groq' ? 0 : id === 'paid' || id === 'claude' ? 2 : 1;
    try {
      const out = await each(askLibrary(question, { tier, provider: tier === 0 ? id : null, onStage, signal, consentScope }));
      return { ...out, writtenBy: id, tried };
    } catch (e) {
      if (STOPS.has(e?.reason)) throw e;
      tried.push({ id, reason: e?.reason || '', detail: e?.detail || e?.message || String(e) });
      if (i + 1 < list.length) onSwitch({ from: id, to: list[i + 1], reason: e?.reason || '', detail: e?.message || '' });
    }
  }
  const e = new Error('all-failed');
  e.reason = 'all-failed';
  e.tried = tried;
  throw e;
}

/** One line for each AI that failed, for the message after all of them did. */
export function allFailedText(tried, ar) {
  const why = (t) => (t.reason && t.reason !== 'own-key-failed' ? reasonText(t.reason, ar) : String(t.detail || '').slice(0, 160));
  return [
    ar ? 'لم يُجب أي ذكاء من المختارة في الإعدادات:' : 'None of the AIs chosen in Settings could answer:',
    ...tried.map((t) => `- ${aiLabel(t.id, ar)}: ${why(t) || (ar ? 'لم يُجب.' : 'no answer.')}`),
    ar ? 'تحقق من مفاتيحك في الإعدادات، أو اسأل لاحقًا.' : 'Check your keys in Settings, or ask again later.',
  ].join('\n');
}

// Topics the library is built on (v1), in words for the screen.
const COVERED = {
  pneumonia: ['pneumonia', 'الالتهاب الرئوي'], bronchiolitis: ['bronchiolitis', 'التهاب القصيبات'], cold: ['respiratory infection', 'التهابات الجهاز التنفسي'],
  oxygen: ['oxygen', 'الأكسجين'], malnutrition: ['malnutrition', 'سوء التغذية'], growth: ['growth', 'النمو'], imci: ['IMNCI', 'المعالجة المتكاملة'],
  zinc: ['zinc', 'الزنك'], breastfeeding: ['breastfeeding', 'الرضاعة'], vitaminA: ['vitamin A', 'فيتامين أ'], diarrhoea: ['diarrhoea', 'الإسهال'],
};

/**
 * When the library had nothing to show on a topic it is built on, say why in
 * plain words, so it does not read as "the library knows nothing about
 * malnutrition" (owner's test, 2026-12-16). Gives null for other topics.
 */
export function libraryMissNote(question, hidden, ar) {
  const named = questionFacts(question).conditions.filter((c) => COVERED[c]);
  // "nutrition" alone is not a condition to the search, but it is a library topic.
  if (!named.length && /nutrition|تغذي/i.test(String(question || ''))) named.push('malnutrition');
  const topics = named.map((c) => COVERED[c][ar ? 1 : 0]);
  if (!topics.length) return null;
  const close = hidden ? hidden.floor : 0;
  const t = topics.join(ar ? ' و' : ' and ');
  return ar
    ? `المكتبة فيها أوراق عن ${t}، لكن ${close ? `${close} مقطعًا وجدها البحث لم تكن قريبة كفاية من هذا السؤال بعينه` : 'لم يقترب أي مقطع منها من هذا السؤال بعينه'}، فلم تكتب إجابة بدل أن تخمّن. الأسئلة عن مكان واحد (مثل مدينة) أو عن ورقتك أنت غالبًا خارج ما تقوله أوراق المكتبة. لتسأل عن ورقتك، افتحها داخل مشروعها.`
    : `The library has papers on ${t}, but ${close ? `the ${close} passages the search found were not close enough to this exact question` : 'none of their passages came close to this exact question'}, so it did not write an answer rather than guess. Questions about one place (such as a city) or about your own paper are often outside what the library's papers say. To ask about your own paper, open it in its project.`;
}

/** Words for each refusal reason the server can give. */
export function reasonText(reason, ar) {
  const t = {
    'sign-in': ['Sign in to ask the library.', 'سجّل الدخول لتسأل المكتبة.'],
    'ai-off': ['The AI tools are off for this account.', 'أدوات الذكاء الاصطناعي متوقفة لهذا الحساب.'],
    'patient-data': ['This looks like it holds patient details. Remove names, file numbers, phone numbers and dates of birth, then ask again.', 'يبدو أن السؤال يحتوي بيانات مريض. احذف الأسماء وأرقام الملفات والهواتف وتواريخ الميلاد ثم اسأل مرة أخرى.'],
    'free-off': ['The app\'s free AI is not switched on yet. You can use your own key.', 'الذكاء الاصطناعي المجاني في التطبيق غير مفعّل بعد. يمكنك استخدام مفتاحك الخاص.'],
    'paid-off': ['The app\'s paid AI is not switched on yet.', 'الذكاء الاصطناعي المدفوع في التطبيق غير مفعّل بعد.'],
    'paid-managers': ['The app\'s paid AI is for managers only. Use the app\'s free AI.', 'الذكاء المدفوع في التطبيق للمديرين فقط. استخدم ذكاء التطبيق المجاني.'],
    'data-consent-required': ['Nothing was sent. Approve only an authorised, de-identified question before using the external library service.', 'لم يُرسل شيء. وافق فقط على سؤال مصرح به ومنزوع الهوية قبل البحث الخارجي.'],
    'consent-needed': ['Please read and accept the consent screen first.', 'يرجى قراءة شاشة الموافقة وقبولها أولاً.'],
    'drafts-need-paid': ['Drafts and theses need the app\'s paid AI or your own key.', 'المسودات والرسائل تحتاج الذكاء الاصطناعي المدفوع أو مفتاحك الخاص.'],
    'too-long': ['The question is too long for the library. Keep it to a few lines.', 'السؤال طويل جداً. اجعله في بضعة أسطر.'],
    mine: ['You have used today\'s questions. More tomorrow.', 'استخدمت أسئلة اليوم. المزيد غداً.'],
    pool: ['The app has reached today\'s limit for everyone. Your own key still works.', 'وصل التطبيق إلى حد اليوم للجميع. مفتاحك الخاص ما زال يعمل.'],
    'spend-stop': ['The paid AI has reached today\'s spending limit.', 'وصل الذكاء الاصطناعي المدفوع إلى حد الإنفاق اليومي.'],
    'answers-off': ['Written answers are not switched on yet. The library shows its papers and passages.', 'الإجابات المكتوبة غير مفعّلة بعد. تعرض المكتبة أوراقها ومقاطعها.'],
    'too-slow': ['No answer came back in 2.5 minutes, so the app stopped waiting. Nothing was lost. Ask again, or try the app\'s free AI.', 'لم تصل إجابة خلال دقيقتين ونصف، فتوقف التطبيق عن الانتظار. لم يضع شيء. اسأل مرة أخرى، أو جرّب ذكاء التطبيق المجاني.'],
    'own-key-failed': ['Your own key did not give an answer.', 'لم يعطِ مفتاحك الخاص إجابة.'],
    'no-key': ['Add your own Gemini or Groq key in Settings, or use the app\'s AI.', 'أضف مفتاح Gemini أو Groq في الإعدادات، أو استخدم ذكاء التطبيق.'],
  }[reason];
  return t ? t[ar ? 1 : 0] : (ar ? 'تعذّر الوصول إلى المكتبة الآن. حاول لاحقاً.' : 'The library could not be reached just now. Try again later.');
}
