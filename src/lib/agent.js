// The research agent in the app: ask the child health library (v1:
// pneumonia and respiratory infection, malnutrition and growth, IMNCI).
//   Tier 0  own key: the server finds the passages, this device writes the answer
//           with the person's own key, and the same checks run here.
//   Tier 1  app free AI, after the consent screen (library questions only).
//   Tier 2  app paid AI, when the owner switches it on.
// The server decides what each person may use; the app only asks.
import { firebaseApp } from './firebase.js';
import { ask as askOwnKey, hasKey } from './ai.js';
import { answerPrompt, readJson } from '../../agent-functions/core/prompts.js';
import { checkAnswer } from '../../agent-functions/core/checks.js';
import { isArabic } from '../../agent-functions/core/query.js';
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
export const flagCitation = ({ kind = 'wrong-citation', passageId = '', paperId = '', sentence = '' }) => call('agentFlag', { kind, passageId, paperId, sentence });

/** Search the library: papers and passages only, no answer is written. */
export async function searchLibrary(question) {
  const pd = patientData(question);
  if (pd) { const e = new Error('patient-data'); e.reason = 'patient-data'; e.detail = pd; throw e; }
  return groupBySource(await call('agentSearch', { question }));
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

/** Ask the library. tier 0 needs the person's own key on this device. */
export async function askLibrary(question, { tier }) {
  if (!LIBRARY_ANSWERS_ON) { const e = new Error('answers-off'); e.reason = 'answers-off'; throw e; }
  const pd = patientData(question);
  if (pd) { const e = new Error('patient-data'); e.reason = 'patient-data'; e.detail = pd; throw e; }
  if (tier === 0) {
    if (!hasKey()) { const e = new Error('no-key'); e.reason = 'no-key'; throw e; }
    const found = await call('agentSearch', { question });
    if (!found.passages.length) return { library: found.library, noEvidence: true, sentences: [], references: [], gaps: '' };
    const language = isArabic(question) ? 'Arabic' : 'English';
    const reply = await askOwnKey(answerPrompt(question, found.passages, language, found.missing));
    const checked = checkAnswer(readJson(reply) || { no_evidence: true }, found.passages, found.papers);
    return { library: found.library, language, ...checked, noEvidence: checked.noEvidence || !checked.sentences.length, dropped: checked.dropped.length };
  }
  return call('agentAsk', { question, tier, task: 'library-question' });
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
    'consent-needed': ['Please read and accept the consent screen first.', 'يرجى قراءة شاشة الموافقة وقبولها أولاً.'],
    'drafts-need-paid': ['Drafts and theses need the app\'s paid AI or your own key.', 'المسودات والرسائل تحتاج الذكاء الاصطناعي المدفوع أو مفتاحك الخاص.'],
    'too-long': ['The question is too long for the library. Keep it to a few lines.', 'السؤال طويل جداً. اجعله في بضعة أسطر.'],
    mine: ['You have used today\'s questions. More tomorrow.', 'استخدمت أسئلة اليوم. المزيد غداً.'],
    pool: ['The app has reached today\'s limit for everyone. Your own key still works.', 'وصل التطبيق إلى حد اليوم للجميع. مفتاحك الخاص ما زال يعمل.'],
    'spend-stop': ['The paid AI has reached today\'s spending limit.', 'وصل الذكاء الاصطناعي المدفوع إلى حد الإنفاق اليومي.'],
    'answers-off': ['Written answers are not switched on yet. The library shows its papers and passages.', 'الإجابات المكتوبة غير مفعّلة بعد. تعرض المكتبة أوراقها ومقاطعها.'],
    'no-key': ['Add your own Gemini or Groq key in Settings, or use the app\'s AI.', 'أضف مفتاح Gemini أو Groq في الإعدادات، أو استخدم ذكاء التطبيق.'],
  }[reason];
  return t ? t[ar ? 1 : 0] : (ar ? 'تعذّر الوصول إلى المكتبة الآن. حاول لاحقاً.' : 'The library could not be reached just now. Try again later.');
}
