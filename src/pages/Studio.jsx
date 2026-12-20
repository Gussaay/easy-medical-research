import { useDraft } from '../lib/toolwork.js';
import { useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { ExternalLink, FileSearch, Loader2, ShieldCheck, Wand2 } from 'lucide-react';
import { Page, CopyButton, AiText, ErrorNote, Info, Feature, FeatureList } from '../components/ui.jsx';
import { similarity, distinctivePhrases } from '../lib/originality.js';
import { similarityReport, reportToText } from '../lib/similarityReport.js';
import { downloadDocx } from '../lib/docx.js';
import { appraiseText, editToStyle, humanize, paraphraseHelp, styleProfile } from '../lib/ai.js';
import { humanizeCheck, sameText } from '../lib/stockphrases.js';
import ParaphraseCoach from '../components/ParaphraseCoach.jsx';
import { patchwriting, plainEnglish, styleMetrics } from '../lib/voice2.js';
import { useStore } from '../lib/store.js';
import { semanticOverlap } from '../lib/embeddings.js';
import { usePaper, useFill } from '../lib/paper.js';
import { FromPaper } from '../components/FromPaper.jsx';
import { AiLockedNote, useAiReady } from '../components/AiLocked.jsx';

const TABS = [
  { id: 'voice', name: 'Human voice', icon: Wand2 },
  { id: 'analysis', name: 'Analysis', icon: FileSearch },
  { id: 'originality', name: 'Originality', icon: ShieldCheck },
];

const TONES = [
  { id: 'natural academic English, as a clinician-researcher would write', name: 'Natural academic' },
  { id: 'simple, clear English that a non-specialist follows easily', name: 'Simple & clear' },
  { id: 'formal journal English, precise and restrained', name: 'Formal journal' },
];


// What the appraisal reads from the paper: title, abstract and methods.
const appraisable = (p) => [p.title, p.abstract, p.methods].filter(Boolean).join('\n\n');

function Voice() {
  const aiReady = useAiReady();
  const [samples, setSamples] = useState('');
  const [profile, setProfile] = useStore('styleProfile', '');
  const [profileBusy, setProfileBusy] = useState('');
  const [text, setText] = useDraft('studio:text1');
  const paper = usePaper();
  useFill(paper, text, setText, 'abstract');
  const [tone, setTone] = useState(TONES[0].id);
  const [out, setOut] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [note, setNote] = useState('');
  // What actually happened, said plainly: 'clean' (nothing to fix), 'same' (the AI
  // handed the text back as it was) or 'rewritten'. The check's reason is kept
  // separately, so a rewrite can never be labelled "left as it is" (tester round 62).
  const [outcome, setOutcome] = useState('');

  const run = async () => {
    setBusy(true); setError(''); setOut(''); setOutcome(''); setNote('');
    try {
      const check = humanizeCheck(text);
      setNote(check.why || '');
      if (check.clean) { setOut(text); setOutcome('clean'); setBusy(false); return; }
      const rewritten = await humanize(text, tone);
      setOut(rewritten);
      setOutcome(sameText(text, rewritten) ? 'same' : 'rewritten');
    }
    catch (e) { setError(e.message); }
    setBusy(false);
  };

  const plain = useMemo(() => (text.trim().length > 80 ? plainEnglish(text) : null), [text]);
  const sampleMetrics = useMemo(
    () => (samples.trim().length > 200 ? styleMetrics(samples) : null), [samples]);

  const buildProfile = async () => {
    setProfileBusy('profile'); setError('');
    try { setProfile(await styleProfile(samples)); }
    catch (e) { setError(e.message); }
    setProfileBusy('');
  };

  const runStyled = async () => {
    setProfileBusy('edit'); setError(''); setOut(''); setNote(''); setOutcome('');
    try {
      const edited = await editToStyle(text, profile);
      setOut(edited);
      setOutcome(sameText(text, edited) ? 'same' : 'rewritten');
    }
    catch (e) { setError(e.message); }
    setProfileBusy('');
  };

  return (
    <div className="space-y-4">
      <div className="card space-y-3">
        <h3 className="flex items-center gap-1 font-extrabold">My voice — style profile<Info title="My voice — style profile">Paste two or three things you wrote yourself. The app learns your rhythm and
          vocabulary, then edits new text to sound like you — with a change list you
          accept or reject.</Info></h3>
        <textarea
          className="input min-h-[110px]"
          value={samples}
          onChange={(e) => setSamples(e.target.value)}
          placeholder="Paste your own writing (a report section, a previous paper)…"
        />
        {sampleMetrics && (
          <p className="muted text-[13px] font-semibold">
            {sampleMetrics.words} words · average sentence {sampleMetrics.avgSentenceWords} words ·
            vocabulary richness {sampleMetrics.vocabularyRichness}% · long words {sampleMetrics.longWordPercent}%
          </p>
        )}
        <button className="btn-soft w-full" disabled={!aiReady || samples.trim().length < 400 || Boolean(profileBusy)} onClick={buildProfile}>
          {profileBusy === 'profile' ? <Loader2 size={17} className="animate-spin" /> : <Wand2 size={17} />}
          Build my style profile
        </button>
        {profile && (
          <>
            <AiText text={profile} />
            <button className="btn-ghost px-2 text-sm text-red-500" onClick={() => setProfile('')}>
              Delete profile
            </button>
          </>
        )}
      </div>
      <div className="card space-y-3">
        <FromPaper paper={paper} value={text} set={setText} pick="abstract" what="abstract" whatAr="الملخص" />
        <textarea
          className="input min-h-[180px] leading-relaxed"
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="Paste your paragraph or section here…"
        />
        <div className="flex flex-wrap gap-2">
          {TONES.map((t) => (
            <button key={t.id} className={`chip ${tone === t.id ? 'chip-on' : ''}`} onClick={() => setTone(t.id)}>
              {t.name}
            </button>
          ))}
        </div>
        {aiReady ? (
          <button className="btn-primary w-full" disabled={text.trim().length < 80 || busy} onClick={run}>
            {busy ? <Loader2 size={18} className="animate-spin" /> : <Wand2 size={18} />}
            Rewrite in a human voice
          </button>
        ) : <AiLockedNote keepsEn="The readability check below still works: paste your text to see it." keepsAr="فحص سهولة القراءة أدناه ما زال يعمل: الصق نصك لتراه." />}
        {aiReady && profile && (
          <button className="btn-soft w-full" disabled={text.trim().length < 80 || Boolean(profileBusy)} onClick={runStyled}>
            {profileBusy === 'edit' ? <Loader2 size={17} className="animate-spin" /> : <Wand2 size={17} />}
            Edit to match my style profile
          </button>
        )}
        {plain && (
          <div className="rounded-2xl bg-slate-50 p-3.5 text-sm">
            <p className="font-extrabold">
              Plain-English check{plain.flesch !== null ? ` · readability ${plain.flesch}/100` : ''}
            </p>
            {plain.arabic && (
              <p className="mt-1 text-slate-600">
                Your text is in Arabic. Sentences are split at Arabic punctuation and new lines. The readability score, filler list and passive check are for English, so they are left out.
              </p>
            )}
            {plain.filler.length > 0 && (
              <p className="mt-1 font-semibold text-amber-700">
                Filler phrases: {plain.filler.map((f) => `“${f}”`).join(', ')}
              </p>
            )}
            {plain.longSentences.map((sentence) => (
              <p key={sentence} className="mt-1 text-slate-600">
                Long sentence ({sentence.split(/\s+/).length} words): “{sentence.slice(0, 140)}…”
              </p>
            ))}
            {plain.passive.length > 0 && (
              <p className="mt-1 text-slate-600">
                Passive voice in {plain.passive.length} sentence(s) — fine in Methods, weaker elsewhere.
              </p>
            )}
            {/* "Clean" only when the score agrees: a low score with no filler means short words and sentences would still help (review 1.0.55). */}
            {!plain.filler.length && !plain.longSentences.length && (plain.flesch === null || plain.flesch >= 30) && (
              <p className="mt-1 font-semibold text-green-700">Clean: no filler and no over-long sentences.</p>
            )}
            {!plain.filler.length && !plain.longSentences.length && plain.flesch !== null && plain.flesch < 30 && (
              <p className="mt-1 text-slate-600">No filler and no over-long sentences, but the readability score is low. Long technical words lower it: medical writing usually scores 10 to 30, so use shorter words where a plain one says the same.</p>
            )}
          </div>
        )}
        <ErrorNote error={error} />
      </div>
      {out && (
        <section className="card animate-rise space-y-3">
          <p className="eyebrow">
            {outcome === 'clean' ? 'Left as it is — the check found nothing to rewrite'
              : outcome === 'same' ? 'Unchanged — the AI sent your text back as it was'
                : 'Rewritten — this is the new text, check every fact and citation before using'}
          </p>
          {outcome === 'same' && (
            <p className="muted text-[12px]">
              Nothing was rewritten. The text below is the text you gave, word for word, so copying it changes nothing.
              {note ? ` The check still flags: ${note}` : ''}
            </p>
          )}
          {note && outcome !== 'same' && <p className="muted text-[12px]">Why it needed this: {note}</p>}
          <AiText text={out} save />
          <CopyButton text={out} label="Copy rewritten text" className="btn-primary" />
        </section>
      )}
    </div>
  );
}

function Analysis() {
  const aiReady = useAiReady();
  const [text, setText] = useDraft('studio:text2');
  const [library] = useStore('library', []);
  const paper = usePaper();
  useFill(paper, text, setText, appraisable);
  const [out, setOut] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const run = async () => {
    setBusy(true); setError(''); setOut(''); setNote('');
    try { setOut(await appraiseText(text)); }
    catch (e) { setError(e.message); }
    setBusy(false);
  };

  return (
    <div className="space-y-4">
      <div className="card space-y-3">
        {library.some((p) => p.abstract) && (
          <select
            className="input"
            defaultValue=""
            onChange={(e) => {
              const p = library.find((x) => x.id === e.target.value);
              if (p) setText(`${p.title}\n\n${p.abstract}`);
            }}
          >
            <option value="">…or pick a saved paper</option>
            {library.filter((p) => p.abstract).map((p) => (
              <option key={p.id} value={p.id}>{p.title.slice(0, 70)}…</option>
            ))}
          </select>
        )}
        <FromPaper paper={paper} value={text} set={setText} pick={appraisable} what="abstract and methods" whatAr="الملخص والطريقة" />
        <textarea
          className="input min-h-[180px] leading-relaxed"
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="Paste the abstract or text to appraise…"
        />
        {aiReady ? (
          <button className="btn-primary w-full" disabled={text.trim().length < 120 || busy} onClick={run}>
            {busy ? <Loader2 size={18} className="animate-spin" /> : <FileSearch size={18} />}
            Appraise critically
          </button>
        ) : <AiLockedNote />}
        <ErrorNote error={error} />
      </div>
      {out && (
        <section className="card animate-rise space-y-3">
          <AiText text={out} save />
          <CopyButton text={out} label="Copy appraisal" />
        </section>
      )}
    </div>
  );
}

function Originality() {
  const [draft, setDraft] = useDraft('studio:draft');
  const paper = usePaper();
  useFill(paper, draft, setDraft, 'body');
  const [source, setSource] = useState('');
  const [library] = useStore('library', []);
  const [advice, setAdvice] = useState('');
  const [semantic, setSemantic] = useState(null);
  const [semanticBusy, setSemanticBusy] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [filters, setFilters] = useState({ excludeQuotes: false, excludeBibliography: true, minMatchWords: 8 });

  const report = useMemo(() => {
    if (!draft.trim()) return null;
    const sources = [
      ...(source.trim() ? [{ name: 'Pasted source', text: source }] : []),
      ...library.filter((p) => p.abstract).map((p) => ({ name: p.title, text: p.abstract })),
    ];
    return sources.length ? similarityReport(draft, sources, filters) : null;
  }, [draft, source, library, filters]);

  const vsSource = useMemo(
    () => (draft.trim() && source.trim() ? similarity(draft, source) : null),
    [draft, source],
  );
  const vsLibrary = useMemo(() => {
    if (!draft.trim()) return [];
    return library
      .filter((p) => p.abstract)
      .map((p) => ({ paper: p, result: similarity(draft, p.abstract) }))
      .filter((x) => x.result.percent > 0)
      .sort((a, b) => b.result.percent - a.result.percent)
      .slice(0, 5);
  }, [draft, library]);
  const phrases = useMemo(() => (draft.trim().length > 200 ? distinctivePhrases(draft) : []), [draft]);
  const patchFlags = useMemo(() => {
    if (draft.trim().length < 120) return [];
    const sources = [
      ...(source.trim() ? [source] : []),
      ...library.filter((p) => p.abstract).map((p) => p.abstract),
    ];
    return sources.length ? patchwriting(draft, sources) : [];
  }, [draft, source, library]);
  const allPassages = [
    ...(vsSource?.passages || []),
    ...vsLibrary.flatMap((x) => x.result.passages),
  ].slice(0, 8);

  const runAdvice = async () => {
    setBusy(true); setError('');
    try { setAdvice(await paraphraseHelp(allPassages)); }
    catch (e) { setError(e.message); }
    setBusy(false);
  };

  return (
    <div className="space-y-4">
      <div className="card space-y-3">
        <label className="label" htmlFor="draft">Your draft</label>
        <FromPaper paper={paper} value={draft} set={setDraft} pick="body" what="text" whatAr="النص" />
        <textarea
          id="draft"
          className="input min-h-[170px] leading-relaxed"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          placeholder="Paste the section you want to check…"
        />
        <label className="label" htmlFor="source">A source to compare against (optional)</label>
        <textarea
          id="source"
          className="input min-h-[110px] leading-relaxed"
          value={source}
          onChange={(e) => setSource(e.target.value)}
          placeholder="Paste the paper or chapter you drew from…"
        />
      </div>

      {report && (
        <section className="card space-y-3">
          <div className="flex items-center gap-4">
            {/* A band only against a source pasted here; saved abstracts alone are too few to judge (Dr Qusay, 16 Dec).
                The band is the headline and the figure is on demand (owner, 18 Dec 2026). */}
            <div className="grid h-24 w-24 shrink-0 place-items-center rounded-full px-2 text-center text-white"
              style={{ background: source.trim() ? report.bandColor : '#64748B' }}>
              <div>
                <p className="text-[18px] font-extrabold leading-tight">{source.trim() ? report.band : 'Not judged'}</p>
                <p className="mt-0.5 text-[10px] font-semibold uppercase tracking-wide opacity-90">Similarity</p>
              </div>
            </div>
            <div>
              <h3 className="text-lg font-extrabold">Similarity screen report</h3>
              <p className="muted text-sm">{report.matchedWords} of {report.totalWords} words match your sources.
                Every matching source is listed below, with the passages it matches.</p>
              <details className="mt-1">
                <summary className="cursor-pointer text-[13px] font-semibold text-brand-800">Show the exact figure</summary>
                <p className="mt-1 text-sm font-semibold text-ink">{report.index}% of the words in this draft match your sources.</p>
              </details>
              {!source.trim() && <p className="st-ans mt-2 text-sm">Compared only with the abstracts saved in your library, which is too little to judge originality. Paste the source you drew from, or run the check inside your project, where your references are read.</p>}
            </div>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {[['excludeQuotes', 'Exclude quotes'], ['excludeBibliography', 'Exclude bibliography']].map(([key, label]) => (
              <button key={key} onClick={() => setFilters({ ...filters, [key]: !filters[key] })}
                className={`chip ${filters[key] ? 'bg-brand-700 text-white' : 'bg-slate-100 text-slate-600'}`}>
                {label}
              </button>
            ))}
            {[5, 8, 12].map((n) => (
              <button key={n} onClick={() => setFilters({ ...filters, minMatchWords: n })}
                className={`chip ${filters.minMatchWords === n ? 'bg-brand-700 text-white' : 'bg-slate-100 text-slate-600'}`}>
                Min match {n} words
              </button>
            ))}
          </div>
          {report.perSource.length > 0 && (
            <div className="space-y-1.5">
              <p className="eyebrow">Match overview</p>
              {report.perSource.map((entry, i) => (
                <p key={entry.name} className="flex items-baseline gap-2 text-sm font-semibold">
                  <span className="chip shrink-0 text-white" style={{ background: ['#DC2626', '#EA580C', '#D97706', '#7A4A8C', '#0E7490'][i % 5] }}>
                    {entry.percent}%
                  </span>
                  <span className="min-w-0">{entry.name}</span>
                </p>
              ))}
            </div>
          )}
          <details>
            <summary className="cursor-pointer font-extrabold">Highlighted draft</summary>
            <p className="mt-2 max-h-72 overflow-y-auto rounded-2xl bg-slate-50 p-3.5 text-sm leading-relaxed">
              {report.segments.map((segment, i) => (
                segment.source >= 0
                  ? <mark key={i} className="rounded px-0.5 text-white"
                      style={{ background: ['#DC2626', '#EA580C', '#D97706', '#7A4A8C', '#0E7490'][segment.source % 5] }}>
                      {segment.text}{' '}
                    </mark>
                  : <span key={i}>{segment.text} </span>
              ))}
            </p>
          </details>
          <p className="muted text-[13px] leading-relaxed">{report.coverage}</p>
          <div className="flex flex-wrap gap-2">
            <button className="btn-primary" onClick={() => downloadDocx('similarity-report.docx', reportToText(report))}>
              Download report (Word)
            </button>
            <CopyButton text={reportToText(report)} label="Copy report" />
          </div>
        </section>
      )}

      {vsSource && (
        <section className="card space-y-2">
          <div className="flex items-baseline justify-between">
            <h3 className="font-extrabold">Overlap with pasted source</h3>
            <p className="tabular text-2xl font-extrabold" style={{ color: vsSource.percent < 10 ? 'var(--palm)' : vsSource.percent < 25 ? 'var(--ochre)' : 'var(--danger)' }}>
              {vsSource.percent}%
            </p>
          </div>
          <p className="muted text-sm">{vsSource.matchedWords} of {vsSource.totalWords} words sit in runs copied verbatim (8+ words).</p>
          {vsSource.passages.map((p) => (
            <p key={p} className="rounded-xl bg-red-50 p-3 text-sm leading-relaxed text-red-800">“{p}”</p>
          ))}
        </section>
      )}

      {draft.trim() && (
        <section className="card space-y-2">
          <h3 className="font-extrabold">Overlap with your library</h3>
          {!vsLibrary.length && <p className="muted text-sm font-semibold">No verbatim overlap with the abstracts you have saved. </p>}
          {vsLibrary.map(({ paper, result }) => (
            <div key={paper.id} className="rounded-2xl bg-slate-50 p-3.5">
              <p className="text-sm font-extrabold">{result.percent}% — {paper.title}</p>
              {result.passages.slice(0, 3).map((p) => (
                <p key={p} className="mt-1.5 rounded-xl bg-red-50 p-2.5 text-sm text-red-800">“{p}”</p>
              ))}
            </div>
          ))}
        </section>
      )}

      {phrases.length > 0 && (
        <section className="card space-y-2">
          <h3 className="flex items-center gap-1 font-extrabold">Check the open web<Info title="Check the open web">Your most distinctive phrases, as exact-match searches. If a phrase finds its source, paraphrase and cite it.</Info></h3>
          {phrases.map(({ phrase, scholar, web }) => (
            <div key={phrase} className="flex items-center gap-2 rounded-2xl bg-slate-50 p-3">
              <p className="flex-1 text-sm font-semibold">“{phrase}”</p>
              <a className="btn-soft min-h-[38px] px-3 text-sm" href={scholar} target="_blank" rel="noreferrer">
                Scholar <ExternalLink size={14} />
              </a>
              <a className="btn-soft min-h-[38px] px-3 text-sm" href={web} target="_blank" rel="noreferrer">
                Web <ExternalLink size={14} />
              </a>
            </div>
          ))}
        </section>
      )}

      {patchFlags.length > 0 && (
        <section className="card space-y-2">
          <h3 className="flex items-center gap-1 font-extrabold text-amber-700">Patchwriting alerts<Info title="Patchwriting alerts">Sentences sharing long word-runs with your sources — paraphrase properly
            in your own structure and cite, don't just swap words.</Info></h3>
          {patchFlags.map((flag) => (
            <p key={flag.sentence} className="rounded-2xl bg-amber-50 p-3 text-sm font-semibold text-amber-900">
              {flag.sharedWords} shared words: “{flag.sentence}”
            </p>
          ))}
        </section>
      )}

      <ParaphraseCoach />

      {draft.trim().length > 200 && library.some((p) => p.abstract) && (
        <section className="card space-y-3">
          <h3 className="flex items-center gap-1 font-extrabold">Meaning-level check<Info title="Meaning-level check">Word matching misses reworded copying. This compares the <b>meaning</b> of each draft
            sentence against your library's abstracts and flags near-identical meaning — the
            paraphrase that still needs a citation. Needs your Gemini key.</Info></h3>
          <button
            className="btn-soft w-full"
            disabled={semanticBusy}
            onClick={async () => {
              setSemanticBusy(true); setError('');
              try { setSemantic(await semanticOverlap(draft, library)); }
              catch (e) { setError(e.message); }
              setSemanticBusy(false);
            }}
          >
            {semanticBusy ? <Loader2 size={18} className="animate-spin" /> : <ShieldCheck size={18} />}
            Check meaning against my library
          </button>
          {semantic && !semantic.length && (
            <p className="text-sm font-semibold text-green-700">No sentence is near-identical in meaning to your sources. Good.</p>
          )}
          {semantic?.map((hit) => (
            <div key={hit.sentence} className="rounded-2xl bg-amber-50 p-3.5 text-sm leading-relaxed">
              <p><b>{Math.round(hit.score * 100)}% same meaning</b> as {hit.source.paper.authors?.[0]?.family || 'a source'} ({hit.source.paper.year || 'n.d.'})</p>
              <p className="mt-1">Yours: “{hit.sentence}”</p>
              <p className="muted mt-1">Theirs: “{hit.source.sentence}”</p>
              <p className="mt-1 font-semibold">Cite it, quote it, or genuinely rethink it in your own structure.</p>
            </div>
          ))}
        </section>
      )}

      {allPassages.length > 0 && (
        <section className="card space-y-3">
          <button className="btn-primary w-full" disabled={busy} onClick={runAdvice}>
            {busy ? <Loader2 size={18} className="animate-spin" /> : <Wand2 size={18} />}
            Help me paraphrase the matched passages
          </button>
          <ErrorNote error={error} />
          {advice && <AiText text={advice} save label="Originality advice" />}
        </section>
      )}
    </div>
  );
}

const TOOL_INFO = {
  voice: 'Your ideas, your citations, natural English. The editor keeps every fact and reference, varies the sentence rhythm, and removes the stock phrases that make writing read machine-made.',
  analysis: 'Paste an abstract or a section and get a structured critical appraisal: PICO, bias risks, a validity verdict, and how it applies to a paediatric clinic in Egypt or Sudan.',
  originality: 'A self-check before submission. It measures word-for-word overlap against your saved library and any source you paste, shows the exact passages, and gives you quoted searches for the open web. It is not Turnitin, but it catches what you can fix.',
};
const TOOL_TITLE = { voice: 'Human voice editor', analysis: 'Critical appraisal', originality: 'Originality check' };

export default function Studio() {
  const [params] = useSearchParams();
  const asked = TABS.some((t) => t.id === params.get('tab')) ? params.get('tab') : '';
  return (
    <Page pick="paper" title="Writing studio" subtitle="Tools that edit your writing in your own voice, appraise a paper, and check originality before you submit.">
      <FeatureList>
        {TABS.map(({ id, icon }) => (
          <Feature key={id} icon={icon} title={TOOL_TITLE[id]} info={TOOL_INFO[id]} defaultOpen={asked === id}>
            {id === 'voice' && <Voice />}
            {id === 'analysis' && <Analysis />}
            {id === 'originality' && <Originality />}
          </Feature>
        ))}
      </FeatureList>
    </Page>
  );
}
