import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { BookOpen, ExternalLink, Loader2, Mic, Search, Stethoscope, FlaskConical, Users } from 'lucide-react';
import { Page, AiText, CopyButton, ErrorNote, Info, NeedKeyNote, PaperCard, Sheet } from '../components/ui.jsx';
import { plainTerms, searchEuropePmc, searchOpenAlex, searchPubMed, searchSemanticScholar, tryTwice } from '../lib/sources.js';
import { clinicalEvidenceAnswer, clinicalQuickAnswer, consensusAnswer, hasKey, questionToQuery } from '../lib/ai.js';
import { keywordTerms } from '../../agent-functions/core/query.js';
import { paperFits, questionFacts } from '../../agent-functions/core/fit.js';
import { weightedMeter } from '../lib/evidenceMap.js';
import { ASK_SOURCES, readSources, saveSources, toggleSource } from '../lib/sourceToggles.js';
import { designGrade, isYesNo, kindInfo, mergePapers, parseConsensus, pyramid, rankPapers } from '../lib/answers.js';
import { citedFrom, citedText } from '../lib/metricSource.js';
import { useStore } from '../lib/store.js';
import { useArabic } from '../lib/lang.js';
import LibraryAsk from '../components/LibraryAsk.jsx';
import { NoSuitableResults, SearchOnlyBanner, SearchOnlyCard, SearchOnlyFooter } from '../components/SearchOnly.jsx';
import { SEARCH_ONLY } from '../lib/librarysearch.js';
import { quotedSentence } from '../../agent-functions/core/ontopic.js';
import { countPapers } from '../lib/plural.js';
import { hasHealthSubject } from '../../agent-functions/core/scope.js';
import { plainText } from '../lib/plainText.js';
import EvidenceMap from '../components/EvidenceMap.jsx';

// Ask the evidence. Two ways in:
//  - Research question: a consensus meter across the papers (yes, possibly,
//    mixed, no) and an answer that leads with the strongest studies.
//  - Clinical question: a point-of-care answer that puts guidelines and
//    reviews first, says what to do, and never states a dose a paper does not.
// Papers come live from PubMed, Semantic Scholar and OpenAlex; the AI reads
// only those. Without a key you still get the ranked papers and the pyramid.

// Longest wait for the written summary before the page gives up on it (the papers stay).
const ANSWER_MS = 150000;

const VERDICT_UI = {
  yes: { en: 'Yes', ar: 'نعم', cls: 'bg-green-100 text-green-800', bar: 'bg-green-500' },
  possibly: { en: 'Possibly', ar: 'ربما', cls: 'bg-lime-100 text-lime-800', bar: 'bg-lime-400' },
  mixed: { en: 'Mixed', ar: 'متباين', cls: 'bg-amber-100 text-amber-800', bar: 'bg-amber-400' },
  no: { en: 'No', ar: 'لا', cls: 'bg-red-50 text-red-700', bar: 'bg-red-500' },
  unclear: { en: 'Not about this', ar: 'لا يتناول السؤال', cls: 'bg-slate-100 text-slate-600', bar: 'bg-slate-300' },
};

const EXAMPLES = {
  research: ['Does oral zinc shorten acute diarrhoea in children?', 'Is kangaroo mother care linked to lower neonatal mortality?', 'Does vitamin D supplementation prevent pneumonia in children?'],
  clinical: ['First-line antibiotic for severe pneumonia in children under five', 'Does ORS with low osmolarity reduce the need for IV fluids?', 'When to start phototherapy in a term newborn with jaundice'],
  researchAr: ['هل يقصّر الزنك الفموي مدة الإسهال الحاد عند الأطفال؟', 'هل ترتبط رعاية الأم الكنغرية بانخفاض وفيات حديثي الولادة؟', 'هل يقي فيتامين د من الالتهاب الرئوي عند الأطفال؟'],
  clinicalAr: ['المضاد الحيوي الأول للالتهاب الرئوي الشديد تحت الخامسة', 'هل يقلل محلول الإرواء منخفض الأسمولية الحاجة إلى السوائل الوريدية؟', 'متى يبدأ العلاج الضوئي لحديث الولادة المصاب باليرقان؟'],
};

export default function Ask({ start } = {}) {
  const arabic = useArabic();
  const L = (en, ar) => (arabic ? ar : en);
  const [params] = useSearchParams();
  const modeFrom = (m) => (['clinical', 'library'].includes(m) ? m : 'research');
  const [mode, setMode] = useState(modeFrom(params.get('mode') || start));
  // /ask fills the box; the question is asked only when the user presses Ask
  const [question, setQuestion] = useState(() => params.get('q') || '');
  // The top Ask button and Enter, in library mode, start the library question.
  const [libAsk, setLibAsk] = useState(null);
  const [papers, setPapers] = useState([]);
  // PubMed, Semantic Scholar, OpenAlex and Europe PMC, plus a guideline search in clinical mode
  const [sources, setSources] = useState(() => readSources());
  const searchCount = sources.length;
  const [result, setResult] = useState(null);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [note, setNote] = useState('');
  const [searchedFor, setSearchedFor] = useState('');
  const [none, setNone] = useState('');
  const [listening, setListening] = useState(false);
  const [open, setOpen] = useState(null);
  const [showOff, setShowOff] = useState(false);
  // Clinical answers: quick reads the five strongest papers for a short bedside reply; deep reads ten.
  const [depth, setDepth] = useStore('askDepth', 'deep');
  const quick = mode === 'clinical' && depth === 'quick';
  const [history, setHistory] = useStore('askHistory', []);
  const [library] = useStore('library', []);
  const savedIds = useMemo(() => new Set(library.map((p) => p.id)), [library]);

  useEffect(() => { setMode(modeFrom(params.get('mode') || start)); }, [params, start]);
  useEffect(() => {
    const pending = sessionStorage.getItem('era:clinical-question');
    if (pending) { sessionStorage.removeItem('era:clinical-question'); setQuestion(pending); setMode('clinical'); run(pending, 'clinical'); }
    // The voice card on Home could not hear the question: say so and offer typing.
    if (sessionStorage.getItem('era:voice-failed')) {
      sessionStorage.removeItem('era:voice-failed');
      setNote(L('I couldn’t hear you. Type your question instead.', 'لم أسمعك. اكتب سؤالك بدلًا من ذلك.'));
      setTimeout(() => document.getElementById('ask-question')?.focus(), 50);
    }
  }, []);

  const listen = () => {
    const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!Recognition) { setError(L('Voice input is not available in this browser. Type your question.', 'الإدخال الصوتي غير متاح في هذا المتصفح. اكتب سؤالك.')); return; }
    const r = new Recognition();
    r.lang = arabic ? 'ar-EG' : 'en-GB';
    r.interimResults = false;
    setListening(true);
    r.onresult = (e) => { setQuestion(e.results[0][0].transcript); setListening(false); };
    r.onerror = () => { setListening(false); setNote(L('I couldn’t hear you. Type your question instead.', 'لم أسمعك. اكتب سؤالك بدلًا من ذلك.')); };
    r.onend = () => setListening(false);
    try { r.start(); } catch { setListening(false); setNote(L('I couldn’t hear you. Type your question instead.', 'لم أسمعك. اكتب سؤالك بدلًا من ذلك.')); }
  };

  const run = async (q = question, m = mode) => {
    const text = q.trim();
    if (!text) return;
    if (m === 'library') { setQuestion(text); setLibAsk({ q: text, n: Date.now() }); return; }
    setQuestion(text);
    setBusy('search'); setError(''); setNote(''); setNone(''); setResult(null); setPapers([]); setShowOff(false);
    setHistory([{ q: text, mode: m }, ...history.filter((h) => h.q !== text)].slice(0, 8));
    // A question with no health subject is not searched (QA 2026-12-15).
    if (!hasHealthSubject(text)) { setNone('outOfScope'); setBusy(''); return; }
    try {
      let query = text;
      if (/[^\u0000-ɏ]/.test(text)) {
        // The databases are in English: the app AI turns the question into an English query;
        // when no AI answers, the app's own Arabic-English medical word list does (owner's review, 2026-12-15).
        let translated = '';
        if (!SEARCH_ONLY && hasKey()) { try { translated = (await questionToQuery(text)).split('\n')[0].replace(/["']/g, '').trim(); } catch { /* use the word list */ } }
        if (!translated) {
          // the word list leaves out words found in nearly every paper (such as "children"), so the age group is added back here
          const AGE_WORDS = { newborn: 'newborn', infant: 'infant', child: 'children', adolescent: 'adolescent', adult: 'adult' };
          const ages = questionFacts(text).ages.map((a) => AGE_WORDS[a]).filter(Boolean);
          translated = [...keywordTerms(text), ...ages].join(' ');
        }
        if (translated) query = translated;
        setSearchedFor(query === text ? '' : query);
      } else setSearchedFor('');
      const clinical = m === 'clinical';
      // Sources the researcher left on for this session (Connectors hub, 17 Dec).
      const use = (id) => sources.includes(id);
      const searches = [
        ...(use('pubmed') ? [tryTwice(() => searchPubMed(query, 15))] : []),
        ...(use('scholar') ? [tryTwice(() => searchSemanticScholar(query, 15))] : []),
        ...(use('openalex') ? [tryTwice(() => searchOpenAlex(query, 15))] : []),
        // Europe PMC answers without a key from any website, so the list stays full when
        // Semantic Scholar or OpenAlex turn a busy network away (owner's retest, 2026-12-16).
        ...(use('europepmc') ? [tryTwice(() => searchEuropePmc(query, 15))] : []),
        ...(clinical && use('pubmed') ? [tryTwice(() => searchPubMed(`(${plainTerms(query) || query}) AND (guideline[pt] OR practice guideline[pt] OR systematic[sb] OR meta-analysis[pt])`, 10))] : []),
      ];
      const settled = await Promise.allSettled(searches);
      const lists = settled.filter((s) => s.status === 'fulfilled').map((s) => s.value);
      const failed = settled.filter((s) => s.status === 'rejected').length;
      if (failed) setNote(L(`${failed} of ${settled.length} sources did not answer this time, so the list may be shorter.`, `لم يستجب ${failed} من ${settled.length} مصادر هذه المرة، فقد تكون القائمة أقصر.`));
      // Translation is not a relevance check (owner, 2026-12-15): papers about another
      // condition or age group than the question go to the end, marked, and the AI does not read them.
      const facts = questionFacts(text);
      const ranked = rankPapers(mergePapers(lists), { clinical }).map((p) => ({ ...p, offTopic: paperFits(facts, p).ok ? '' : paperFits(facts, p).why }));
      ranked.sort((a, b) => Number(Boolean(a.offTopic)) - Number(Boolean(b.offTopic)));
      if (!ranked.length && failed) { setNote(''); setError(L(`${failed} of ${settled.length} sources did not answer, so this is not a real "nothing found". Try again in a minute.`, `لم يستجب ${failed} من ${settled.length} مصادر، فهذه ليست نتيجة "لا شيء". جرّب مرة أخرى بعد دقيقة.`)); setBusy(''); return; }
      if (!ranked.length) { setNone('noSuitable'); setBusy(''); return; }
      setPapers(ranked);
      const readable = ranked.filter((p) => p.abstract && !p.offTopic).slice(0, clinical && depth === 'quick' ? 5 : 10).map((p) => ({ ...p, kindLabel: kindInfo(p.kind).en }));
      // Search-only release: no answer is written, by the app or with a personal key.
      if (SEARCH_ONLY || !hasKey() || !readable.length) { setBusy(''); return; }
      setBusy('answer');
      const language = arabic || /[؀-ۿ]/.test(text) ? 'Arabic' : 'English';
      // The papers are already on screen; the written summary gets at most ANSWER_MS, so the page never spins for minutes.
      const reply = await Promise.race([
        clinical ? (depth === 'quick' ? clinicalQuickAnswer : clinicalEvidenceAnswer)(text, readable, language) : consensusAnswer(text, readable, language),
        new Promise((_, no) => { setTimeout(() => no(new Error(L('The written summary took too long, so it was stopped. The papers below are complete; ask again in a minute for the summary.', 'الملخص المكتوب أخذ وقتًا طويلًا فتوقف. قائمة الأوراق تحت كاملة؛ اسأل مرة أخرى بعد دقيقة للملخص.'))), ANSWER_MS); }),
      ]);
      const parsed = parseConsensus(reply, readable.length);
      setResult({ ...parsed, read: readable, yesNo: isYesNo(text) || Boolean(parsed.meter) });
    } catch (e) { setError(e.message); }
    setBusy('');
  };

  const findingFor = (paper) => {
    if (!result) return null;
    const i = result.read.findIndex((p) => p.id === paper.id);
    return i >= 0 ? result.findings[i] : null;
  };
  // Papers about another illness or age group are kept out of the list, behind one button
  // (Dr Qusay's retest, 2026-12-16).
  const onTopic = papers.filter((p) => !p.offTopic);
  const offTopic = papers.filter((p) => p.offTopic);
  const levels = pyramid(onTopic);
  const shown = [...onTopic.slice(0, 20), ...(showOff ? offTopic : [])];

  const weighted = result?.meter ? weightedMeter({ findings: result.findings, read: result.read || [] }) : null;
  return (
    <Page title={L('Ask the evidence', 'اسأل الأدلة')}>
      {!SEARCH_ONLY && !hasKey() && <NeedKeyNote />}
      <div className="flex gap-2" role="radiogroup" aria-label={L('Kind of question', 'نوع السؤال')}>
        {[['research', FlaskConical, L('Research question', 'سؤال بحثي')], ['clinical', Stethoscope, L('Clinical question', 'سؤال سريري')], ['library', BookOpen, L('Child health library', 'مكتبة صحة الطفل')]].map(([id, Icon, label]) => (
          <button key={id} type="button" role="radio" aria-checked={mode === id} onClick={() => setMode(id)} className={`chip min-w-0 flex-1 justify-center !whitespace-normal px-2 text-center text-[13px] leading-tight ${mode === id ? 'chip-on' : ''}`}>
            <Icon size={16} className="shrink-0" aria-hidden="true" /> {label}
          </button>
        ))}
        <Info title={L('Ask the evidence', 'اسأل الأدلة')}>
          {mode === 'library'
            ? L('Answers only from the app’s library of open-access papers on child pneumonia and respiratory infection, malnutrition and growth, and IMNCI, with a checked quote and reference for every sentence.', 'إجابات من مكتبة التطبيق فقط: الالتهاب الرئوي والتهابات الجهاز التنفسي، وسوء التغذية والنمو، والمعالجة المتكاملة لأمراض الطفولة، مع اقتباس ومرجع متحقَّق منهما لكل جملة.')
            : SEARCH_ONLY
            ? L('Searches PubMed, Semantic Scholar and OpenAlex at once and shows only the papers that are about your question, with systematic reviews and trials first. Each card quotes the paper’s own words. No answer is written.', 'يبحث في PubMed وSemantic Scholar وOpenAlex معًا ويعرض فقط الأوراق التي تتناول سؤالك، والمراجعات المنهجية والتجارب أولًا. كل بطاقة تقتبس كلمات الورقة نفسها. لا تُكتب إجابة.')
            : mode === 'research'
            ? L('Searches PubMed, Semantic Scholar and OpenAlex at once, puts systematic reviews and trials first, and shows how many papers say yes, possibly, mixed or no. Every finding links to its paper. Nothing is invented.',
              'يبحث في PubMed وSemantic Scholar وOpenAlex معًا، ويقدّم المراجعات المنهجية والتجارب أولًا، ويبيّن كم ورقة تقول نعم أو ربما أو متباين أو لا. كل نتيجة مربوطة بورقتها. لا شيء مختلق.')
            : L('For questions at the bedside. Guidelines and reviews come first, the answer says what to do and how strong the evidence is, and no dose is given unless a paper states it. For research and learning, not a substitute for clinical judgement.',
              'لأسئلة السرير. الأدلة الإرشادية والمراجعات أولًا، والإجابة تقول ماذا تفعل وما قوة الدليل، ولا تذكر جرعة لم ترد في ورقة. للبحث والتعلم، ولا تغني عن الحكم السريري.')}
        </Info>
      </div>

      {mode !== 'library' && (
        <details className="text-[13px]">
          <summary className="cursor-pointer font-bold text-brand-800">{L(`Sources for this session: ${sources.length} of ${ASK_SOURCES.length}`, `المصادر لهذه الجلسة: ${sources.length} من ${ASK_SOURCES.length}`)}</summary>
          <div className="mt-1.5 flex flex-wrap gap-1.5">
            {ASK_SOURCES.map((s) => (
              <button key={s.id} type="button" aria-pressed={sources.includes(s.id)} className={`chip !min-h-[32px] ${sources.includes(s.id) ? 'chip-on' : ''}`}
                onClick={() => { const next = toggleSource(sources, s.id); setSources(next); saveSources(next); }}>{s.name}</button>
            ))}
          </div>
          <p className="muted mt-1">{L('Turned off for this session only. At least one stays on. Trial registrations are in the trials search on the Literature page.', 'تُطفأ لهذه الجلسة فقط. يبقى مصدر واحد على الأقل. تسجيلات التجارب في بحث التجارب بصفحة الأدبيات.')}</p>
        </details>
      )}

      {mode === 'clinical' && !SEARCH_ONLY && (
        <div className="flex items-center gap-2" role="radiogroup" aria-label={L('How long an answer', 'طول الإجابة')}>
          {[['quick', L('Quick: 5 papers, short', 'سريعة: 5 أوراق، مختصرة')], ['deep', L('Deep: 10 papers, full', 'مفصلة: 10 أوراق، كاملة')]].map(([id, label]) => (
            <button key={id} type="button" role="radio" aria-checked={depth === id} onClick={() => setDepth(id)} className={`chip min-w-0 flex-1 justify-center !min-h-[34px] text-[13px] ${depth === id ? 'chip-on' : ''}`}>{label}</button>
          ))}
        </div>
      )}

      <section className="card space-y-3">
        <div className="flex gap-2">
          <button type="button" className={`btn-soft shrink-0 px-3.5 ${listening ? 'bg-red-100 text-red-600' : ''}`} onClick={listen} aria-label={L('Ask by voice', 'اسأل بالصوت')}><Mic size={20} /></button>
          <input id="ask-question" className="input flex-1" value={question} dir="auto" onChange={(e) => setQuestion(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && run()}
            placeholder={mode === 'clinical' ? L('e.g. First-line antibiotic for severe pneumonia under five', 'مثال: المضاد الحيوي الأول للالتهاب الرئوي الشديد تحت الخامسة') : L('e.g. Does zinc shorten diarrhoea in children?', 'مثال: هل يقصّر الزنك مدة الإسهال عند الأطفال؟')} />
          <button type="button" className="btn-primary shrink-0 px-4" disabled={Boolean(busy) || !question.trim()} onClick={() => run()}>
            {busy ? <Loader2 size={18} className="animate-spin" /> : <Search size={18} />} <span className="sr-only sm:not-sr-only">{L('Ask', 'اسأل')}</span>
          </button>
        </div>
        {listening && <p className="muted text-[13px]">{L('Listening… speak now.', 'أستمع… تحدّث الآن.')}</p>}
        {!papers.length && !busy && mode !== 'library' && (
          <div className="flex flex-wrap gap-2">
            {(history.length ? history.filter((h) => h.mode === mode).map((h) => h.q) : EXAMPLES[arabic ? `${mode}Ar` : mode]).slice(0, 4).map((q) => (
              <button key={q} type="button" className="chip !min-h-[34px] h-auto max-w-full whitespace-normal rounded-[14px] text-start text-[13px] leading-snug [overflow-wrap:anywhere]" onClick={() => run(q)}>{q}</button>
            ))}
          </div>
        )}
      </section>

      {mode === 'library' && <LibraryAsk question={question} asked={libAsk} arabic={arabic} onLiveSearch={() => { setMode('research'); run(question, 'research'); }} />}

      <ErrorNote error={error} />
      {note && <p className="muted px-1 text-[13px]">{note}</p>}
      {busy && (
        <p className="card flex items-center gap-2 text-sm font-semibold">
          <Loader2 size={17} className="animate-spin" aria-hidden="true" />
          {busy === 'search' ? L(`Searching ${searchCount} databases…`, `أبحث في ${searchCount} قواعد بيانات…`) : L(`Reading the first ${Math.min(quick ? 5 : 10, papers.filter((p) => p.abstract && !p.offTopic).length)} papers that match the question…`, `أقرأ أول ${Math.min(quick ? 5 : 10, papers.filter((p) => p.abstract && !p.offTopic).length)} أوراق مطابقة للسؤال…`)}
        </p>
      )}

      {result?.meter && result.yesNo && (
        <section className="card space-y-2.5">
          <p className="eyebrow flex items-center gap-1.5"><Users size={14} aria-hidden="true" /> {L(`What ${result.counted} papers say`, `ماذا تقول ${result.counted} أوراق`)}</p>
          <div className="flex h-3 overflow-hidden rounded-full bg-surface-wash" aria-hidden="true">
            {['yes', 'possibly', 'mixed', 'no'].map((v) => result.meter[v] > 0 && <span key={v} className={VERDICT_UI[v].bar} style={{ width: `${result.meter[v]}%` }} />)}
          </div>
          <ul className="grid grid-cols-2 gap-x-4 gap-y-1 text-[14px]">
            {['yes', 'possibly', 'mixed', 'no'].map((v) => (
              <li key={v} className="flex items-center gap-2"><span className={`h-2.5 w-2.5 rounded-full ${VERDICT_UI[v].bar}`} aria-hidden="true" /> <span className="flex-1">{L(VERDICT_UI[v].en, VERDICT_UI[v].ar)}</span> <span className="tabular font-semibold">{weighted.rows.find((r) => r.verdict === v)?.count || 0} · {result.meter[v]}%</span></li>
            ))}
          </ul>
          {weighted.weighted && (
            <p className="text-[13px]">{L('Weighted by study design (reviews and guidelines 4, trials 3, cohort and case-control 2, others 1): ', 'مرجّح بتصميم الدراسة (المراجعات والإرشادات 4، التجارب 3، الأترابية والحالات والشواهد 2، الباقي 1): ')}
              {weighted.rows.filter((r) => r.count).map((r) => `${L(VERDICT_UI[r.verdict].en, VERDICT_UI[r.verdict].ar)} ${r.weighted}%`).join('، ')}.</p>
          )}
          <details className="text-[13px]">
            <summary className="cursor-pointer font-bold text-brand-800">{L(`The ${weighted.n} studies behind the meter`, `الدراسات الـ${weighted.n} خلف المؤشر`)}</summary>
            <ul className="mt-1 space-y-1">
              {weighted.studies.map((s) => (
                <li key={s.paper.id}><button type="button" className="text-start" onClick={() => setOpen(s.paper)}>
                  <b>{L(VERDICT_UI[s.verdict].en, VERDICT_UI[s.verdict].ar)}</b> · {s.grade ? L(`Grade ${s.grade}`, `الدرجة ${s.grade}`) : L('No grade', 'بلا درجة')} · <span dir="auto">{plainText(s.paper.title)}</span>{s.paper.year ? ` (${s.paper.year})` : ''}
                </button></li>
              ))}
            </ul>
          </details>
          <p className="muted text-[12px]">{L('The design grade says nothing about how well a study was done. Open the papers before you rely on the meter.', 'درجة التصميم لا تقول شيئًا عن جودة تنفيذ الدراسة. افتح الأوراق قبل أن تعتمد على المؤشر.')}</p>
        </section>
      )}

      {result?.meter && result.yesNo && <EvidenceMap question={question} result={result} ar={arabic} onOpen={setOpen} />}

      {result?.summary && (
        <section className="card">
          <p className="eyebrow mb-1.5 flex items-center gap-1.5">{mode === 'clinical' ? <Stethoscope size={14} /> : <FlaskConical size={14} />} {L('Answer', 'الإجابة')}</p>
          <AiText text={result.summary} save label="Answer" />
          <div className="mt-2"><CopyButton text={result.summary} label={L('Copy answer', 'انسخ الإجابة')} /></div>
          {mode === 'clinical' && (
            <p className="mt-2 rounded-2xl bg-amber-50 p-3 text-[13px] font-semibold text-amber-900">
              {L('For research and learning. It summarises the papers below and does not replace clinical judgement or your national guidelines.', 'للبحث والتعلم. يلخّص الأوراق أدناه ولا يغني عن الحكم السريري أو الأدلة الوطنية.')}
            </p>
          )}
        </section>
      )}

      {mode !== 'library' && none && !busy && (
        <>
          {SEARCH_ONLY && <SearchOnlyBanner arabic={arabic} />}
          <NoSuitableResults arabic={arabic} reason={none} />
          {SEARCH_ONLY && <SearchOnlyFooter arabic={arabic} />}
        </>
      )}

      {SEARCH_ONLY && mode !== 'library' && papers.length > 0 && (
        <section className="space-y-2.5">
          <SearchOnlyBanner arabic={arabic} />
          {searchedFor && <p className="muted px-1 text-[13px]" dir="auto">{L('Searched in English for: ', 'بحثنا بالإنجليزية عن: ')}<span dir="ltr">{searchedFor}</span></p>}
          <div className="flex flex-wrap items-center gap-1.5 px-1">
            <p className="eyebrow me-1">{L(`${countPapers(papers.length)}, ordered by study type. Grades A to D come from the design only; quality not yet checked`, `${countPapers(papers.length, true)}، مرتبة حسب نوع الدراسة. الدرجات من A إلى D من التصميم فقط؛ لم تُفحص الجودة بعد`)}</p>
            {levels.map((k) => <span key={k.id} className="chip !min-h-[26px] !px-2 text-[12px]">{L(k.en, k.ar)} {k.count}</span>)}
            {offTopic.length > 0 && <span className="chip !min-h-[26px] !px-2 text-[12px]">{L('Another condition or age group', 'حالة أو فئة عمرية أخرى')} {offTopic.length}</span>}
          </div>
          <ul className="space-y-2.5">
            {shown.map((p) => {
              const info = kindInfo(p.kind);
              const quote = quotedSentence(question, p.abstract);
              return (
                <SearchOnlyCard key={p.id} arabic={arabic} title={plainText(p.title)} year={p.year} journal={p.journal || p.source} kind={designGrade(p) ? L(`Grade ${designGrade(p)} · ${info.en}`, `الدرجة ${designGrade(p)} · ${info.ar}`) : L(info.en, info.ar)}
                  mark={p.offTopic ? (p.offTopic === 'age' ? L('Another age group', 'فئة عمرية أخرى') : L('Another condition', 'حالة أخرى')) : ''}
                  passages={quote ? [{ id: 'abstract', section: L('From the abstract', 'من الملخص'), text: quote }] : []} doi={p.doi} url={p.url}
                  footer={<button type="button" className="text-[13px] font-semibold text-brand-700" onClick={() => setOpen(p)}>{L('Paper details', 'تفاصيل الورقة')}</button>} />
              );
            })}
          </ul>
          {mode === 'clinical' && (
            <div className="flex flex-wrap gap-2 pt-1">
              <a className="btn-soft min-h-[38px] px-3 text-sm" target="_blank" rel="noreferrer" href={`https://www.nice.org.uk/search?q=${encodeURIComponent(question)}`}>NICE <ExternalLink size={14} /></a>
              <a className="btn-soft min-h-[38px] px-3 text-sm" target="_blank" rel="noreferrer" href={`https://www.who.int/publications/i?searchQuery=${encodeURIComponent(question)}`}>WHO <ExternalLink size={14} /></a>
            </div>
          )}
          <SearchOnlyFooter arabic={arabic} />
        </section>
      )}

      {!SEARCH_ONLY && papers.length > 0 && (
        <section className="space-y-1.5">
          <div className="flex flex-wrap items-center gap-1.5 px-1">
            <p className="eyebrow me-1">{L(`${countPapers(onTopic.length)}${offTopic.length ? ` on your topic (${offTopic.length} more about another condition or age group)` : ''}, ordered by study type. Grades A to D come from the design only; quality not yet checked`, `${countPapers(onTopic.length, true)}${offTopic.length ? ` في موضوعك (و${offTopic.length} عن حالة أو فئة عمرية أخرى)` : ''}، مرتبة حسب نوع الدراسة. الدرجات من A إلى D من التصميم فقط؛ لم تُفحص الجودة بعد`)}</p>
            {levels.map((k) => <span key={k.id} className="chip !min-h-[26px] !px-2 text-[12px]">{L(k.en, k.ar)} {k.count}</span>)}
          </div>
          {searchedFor && <p className="muted px-1 text-[13px]" dir="auto">{L('Searched in English for: ', 'بحثنا بالإنجليزية عن: ')}<span dir="ltr">{searchedFor}</span></p>}
          <ul className="overflow-hidden rounded-[18px] border border-line bg-card">
            {shown.map((p, i) => {
              const f = findingFor(p);
              const v = f ? VERDICT_UI[f.verdict] || VERDICT_UI.unclear : null;
              const info = kindInfo(p.kind);
              return (
                <li key={p.id} className={i ? 'border-t border-line' : ''}>
                  <button type="button" onClick={() => setOpen(p)} className="w-full space-y-1 px-3.5 py-2.5 text-start hover:bg-surface-wash">
                    <span className="flex flex-wrap items-center gap-1.5 text-[12px]">
                      <span className={`rounded-full px-2 py-0.5 font-semibold ${info.level <= 1 ? 'bg-brand-100 text-brand-800' : info.level === 2 ? 'bg-amber-100 text-amber-800' : 'bg-slate-100 text-slate-600'}`}>{designGrade(p) ? L(`Grade ${designGrade(p)} · ${info.en}`, `الدرجة ${designGrade(p)} · ${info.ar}`) : L(info.en, info.ar)}</span>
                      {v && <span className={`rounded-full px-2 py-0.5 font-semibold ${v.cls}`}>{L(v.en, v.ar)}</span>}
                      {p.offTopic && <span className="rounded-full bg-amber-100 px-2 py-0.5 font-semibold text-amber-900">{p.offTopic === 'age' ? L('Another age group', 'فئة عمرية أخرى') : L('Another condition', 'حالة أخرى')}</span>}
                      <span className="muted">{[p.year, p.n?.studies ? L(`${p.n.studies} studies`, `${p.n.studies} دراسة`) : null, p.n?.people ? `n = ${p.n.people.toLocaleString()}` : null, p.citations != null ? L(citedText(p), `استُشهد ${p.citations}${citedFrom(p) ? ` (${citedFrom(p)})` : ''}`) : null].filter(Boolean).join(' · ')}</span>
                    </span>
                    <span className="block text-[15px] font-semibold leading-snug" dir="auto">{plainText(p.title)}</span>
                    {f?.finding && <span className="block text-[14px] leading-snug text-slate-700" dir="auto">{f.finding}</span>}
                    <span className="muted block truncate text-[12px]">{p.journal || p.source}</span>
                  </button>
                </li>
              );
            })}
          </ul>
          {offTopic.length > 0 && (
            <button type="button" className="btn-ghost min-h-[38px] px-3 text-sm" onClick={() => setShowOff(!showOff)}>
              {showOff ? L('Hide the papers about another condition or age group', 'إخفاء الأوراق عن حالة أو فئة عمرية أخرى') : L(`Show ${offTopic.length} papers about another condition or age group`, `عرض ${offTopic.length} ورقة عن حالة أو فئة عمرية أخرى`)}
            </button>
          )}
          {mode === 'clinical' && (
            <div className="flex flex-wrap gap-2 pt-1">
              <a className="btn-soft min-h-[38px] px-3 text-sm" target="_blank" rel="noreferrer" href={`https://www.nice.org.uk/search?q=${encodeURIComponent(question)}`}>NICE <ExternalLink size={14} /></a>
              <a className="btn-soft min-h-[38px] px-3 text-sm" target="_blank" rel="noreferrer" href={`https://www.who.int/publications/i?searchQuery=${encodeURIComponent(question)}`}>WHO <ExternalLink size={14} /></a>
            </div>
          )}
        </section>
      )}

      <Sheet open={Boolean(open)} onClose={() => setOpen(null)} title={open ? L(kindInfo(open.kind).en, kindInfo(open.kind).ar) : ''}>
        {open && <PaperCard paper={open} saved={savedIds.has(open.id)} />}
      </Sheet>
    </Page>
  );
}
