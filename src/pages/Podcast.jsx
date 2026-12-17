import { useDraft } from '../lib/toolwork.js';
import { usePaper, searchTerms } from '../lib/paper.js';
import { FromPaper } from '../components/FromPaper.jsx';
import { useMemo, useState } from 'react';
import { Download, FileDown, Loader2, Mic, PenLine, Podcast as PodcastIcon, Save, Share2, Sparkles } from 'lucide-react';
import { Page, CopyButton, ErrorNote, NeedKeyNote, authorLine } from '../components/ui.jsx';
import { hasKey, podcastScript, podcastScriptFromText } from '../lib/ai.js';
import { VOICES, generatePodcastAudio } from '../lib/podcast.js';
import { EDGE_VOICES, generateEdgePodcast } from '../lib/edgeTts.js';
import { KOKORO_VOICES, generateKokoroPodcast } from '../lib/kokoroTts.js';
import { generateVoxcpmPodcast } from '../lib/voxcpmTts.js';
import { saveToDevice, shareFile } from '../lib/saveFile.js';
import { ENGLISH_ONLY, useStore, uid } from '../lib/store.js';

// Open Notebook's podcast, grounded in your own library: pick papers
// (or paste text), two hosts discuss only what the sources say,
// review the script, then voice it with Gemini multi-speaker TTS.
export default function Podcast() {
  const [library] = useStore('library', []);
  const [episodes, setEpisodes] = useStore('podcasts', []);
  const [picked, setPicked] = useState(() => new Set());
  const [source, setSource] = useState('papers'); // papers | text
  const [text, setText] = useDraft('podcast:text');
  const [topic, setTopic] = useState('');
  const paper = usePaper();
  const [language, setLanguage] = useState('English');
  const [minutes, setMinutes] = useState(5);
  const [hostA, setHostA] = useState({ name: 'Sara', voice: 'Kore', edgeVoice: 'ar-EG-SalmaNeural', kokoroVoice: 'af_heart' });
  const [hostB, setHostB] = useState({ name: 'Omar', voice: 'Charon', edgeVoice: 'ar-EG-ShakirNeural', kokoroVoice: 'am_michael' });
  const [engine, setEngine] = useState('gemini'); // gemini | edge
  const [quality, setQuality] = useState('gemini-2.5-flash-preview-tts');
  const [style, setStyle] = useState('warm and curious, calm pace, clear pronunciation');
  const [saveNote, setSaveNote] = useState('');
  const [script, setScript] = useState('');
  const [audio, setAudio] = useState(null);
  const [busy, setBusy] = useState('');
  const [progress, setProgress] = useState('');
  const [error, setError] = useState('');
  const [refFile, setRefFile] = useState(null);
  const [refText, setRefText] = useState('');
  const [cloneConsent, setCloneConsent] = useState(false);

  const chosen = useMemo(() => library.filter((p) => picked.has(p.id)), [library, picked]);
  const episodeName = `${(topic.trim() || 'easy-research-podcast').replace(/[^\w-]+/g, '-').slice(0, 60)}.${audio?.ext || 'wav'}`;
  const canScript = source === 'papers' ? chosen.length > 0 : text.trim().length > 200;

  const toggle = (id) => {
    const next = new Set(picked);
    if (next.has(id)) next.delete(id); else next.add(id);
    setPicked(next);
  };

  const writeScript = async () => {
    setBusy('script'); setError(''); setAudio(null);
    try {
      const options = { language, minutes, hostA: hostA.name, hostB: hostB.name, topic: topic.trim() };
      setScript(source === 'papers'
        ? await podcastScript(chosen, options)
        : await podcastScriptFromText(text, options));
    } catch (e) { setError(e.message); }
    setBusy('');
  };

  const voiceIt = async () => {
    setBusy('audio'); setError(''); setProgress('');
    try {
      const onProgress = (done, total) => setProgress(
        typeof done === 'string' ? done : `Voicing part ${done} of ${total}…`,
      );
      if (engine === 'voxcpm' && !cloneConsent) throw new Error('Confirm the consent box first: your clip and text go to the Hugging Face demo.');
      const result = engine === 'voxcpm'
        ? await generateVoxcpmPodcast(script, { refFile, promptText: refText.trim() }, onProgress)
        : engine === 'edge'
        ? await generateEdgePodcast(script, [hostA, hostB], onProgress)
        : engine === 'kokoro'
          ? await generateKokoroPodcast(script, [hostA, hostB], onProgress)
          : await generatePodcastAudio(script, [hostA, hostB], onProgress, { model: quality, style });
      setAudio(result);
      setProgress('');
      setEpisodes([{
        id: uid(),
        title: topic.trim() || chosen[0]?.title || 'Podcast episode',
        language,
        minutes: result.seconds ? Math.max(1, Math.round(result.seconds / 60)) : minutes,
        script,
        createdAt: Date.now(),
      }, ...episodes].slice(0, 20));
    } catch (e) { setError(e.message); setProgress(''); }
    setBusy('');
  };

  const hostEditor = (host, setHost, label) => (
    <div className="flex-1 space-y-1.5">
      <p className="eyebrow">{label}</p>
      <input
        className="input"
        value={host.name}
        onChange={(e) => setHost({ ...host, name: e.target.value.replace(/[^A-Za-z ]/g, '') || host.name })}
        aria-label={`${label} name`}
      />
      {engine === 'edge' ? (
        <select className="input" value={host.edgeVoice} onChange={(e) => setHost({ ...host, edgeVoice: e.target.value })}>
          {EDGE_VOICES.map((v) => <option key={v.name} value={v.name}>{v.label}</option>)}
        </select>
      ) : engine === 'kokoro' ? (
        <select className="input" value={host.kokoroVoice} onChange={(e) => setHost({ ...host, kokoroVoice: e.target.value })}>
          {KOKORO_VOICES.map((v) => <option key={v.name} value={v.name}>{v.label}</option>)}
        </select>
      ) : (
        <select className="input" value={host.voice} onChange={(e) => setHost({ ...host, voice: e.target.value })}>
          {VOICES.map((v) => <option key={v.name} value={v.name}>{v.label}</option>)}
        </select>
      )}
    </div>
  );

  return (
    <Page pick="paper" title="Podcast" subtitle="Two hosts discuss your papers, to listen while you walk. For personal listening: use open-access papers or your own files. Turning a paywalled article into shared audio can break copyright, so do not share episodes made from paywalled text.">
      {!hasKey() && <NeedKeyNote />}

      <section className="card space-y-3">
        <div className="flex gap-2">
          {[['papers', 'From my library'], ['text', 'From pasted text']].map(([id, label]) => (
            <button
              key={id}
              className={`chip ${source === id ? 'bg-brand-700 text-white' : 'bg-slate-100 text-slate-600'}`}
              onClick={() => setSource(id)}
            >
              {label}
            </button>
          ))}
        </div>

        {source === 'papers' ? (
          library.length ? (
            <div className="max-h-64 space-y-2 overflow-y-auto">
              {library.map((paper) => (
                <label key={paper.id} className="flex cursor-pointer items-start gap-2.5 rounded-2xl bg-slate-50 p-3">
                  <input
                    type="checkbox"
                    className="mt-1 h-5 w-5 accent-brand-700"
                    checked={picked.has(paper.id)}
                    onChange={() => toggle(paper.id)}
                  />
                  <span className="min-w-0">
                    <span className="block text-sm font-bold leading-snug">{paper.title}</span>
                    <span className="muted block text-[13px]">{authorLine(paper)}{paper.year ? ` · ${paper.year}` : ''}</span>
                  </span>
                </label>
              ))}
            </div>
          ) : (
            <p className="muted text-sm font-semibold">Your library is empty — save papers from Literature first, or paste text.</p>
          )
        ) : (
          <>
            <FromPaper paper={paper} value={text} set={setText} pick="abstract" what="abstract" whatAr="الملخص" />
            <textarea
              className="input min-h-[130px]"
              value={text}
              onChange={(e) => setText(e.target.value)}
              placeholder="Paste a review draft, guideline summary, or lecture notes…"
            />
          </>
        )}

        <FromPaper paper={paper} value={topic} set={setTopic} pick="title" what="title" whatAr="العنوان" />
        <input
          className="input"
          value={topic}
          onChange={(e) => setTopic(e.target.value)}
          placeholder="Episode topic (optional) — e.g. Zinc for childhood diarrhoea"
        />

        <div className="flex flex-wrap items-center gap-2">
          <span className="eyebrow">Language</span>
          {(ENGLISH_ONLY ? ['English'] : ['English', 'Arabic']).map((l) => (
            <button
              key={l}
              className={`chip ${language === l ? 'bg-brand-700 text-white' : 'bg-slate-100 text-slate-600'}`}
              onClick={() => setLanguage(l)}
            >
              {l}
            </button>
          ))}
          <span className="eyebrow ms-2">Length</span>
          {[3, 5, 8].map((m) => (
            <button
              key={m}
              className={`chip ${minutes === m ? 'bg-brand-700 text-white' : 'bg-slate-100 text-slate-600'}`}
              onClick={() => setMinutes(m)}
            >
              ~{m} min
            </button>
          ))}
        </div>

        <div className="space-y-2">
          <p className="eyebrow">Voice engine</p>
          <div className="flex flex-wrap gap-2">
            <button
              className={`chip ${engine === 'gemini' ? 'bg-brand-700 text-white' : 'bg-slate-100 text-slate-600'}`}
              onClick={() => setEngine('gemini')}
            >
              Gemini — 30 voices, acted dialogue
            </button>
            <button
              className={`chip ${engine === 'edge' ? 'bg-brand-700 text-white' : 'bg-slate-100 text-slate-600'}`}
              onClick={() => setEngine('edge')}
            >
              Edge — 322 free voices, Egyptian Arabic
            </button>
            <button
              className={`chip ${engine === 'kokoro' ? 'bg-brand-700 text-white' : 'bg-slate-100 text-slate-600'}`}
              onClick={() => setEngine('kokoro')}
            >
              Kokoro — on-device English, unlimited
            </button>
            <button
              className={`chip ${engine === 'voxcpm' ? 'bg-brand-700 text-white' : 'bg-slate-100 text-slate-600'}`}
              onClick={() => setEngine('voxcpm')}
            >
              VoxCPM — clone my voice (BETA)
            </button>
          </div>
          <p className="muted text-[13px] font-semibold leading-relaxed">
            {engine === 'gemini'
              ? 'Both hosts voiced together as a real conversation on your key. Steer them with the direction below.'
              : engine === 'edge'
                ? 'Microsoft neural voices, free and keyless — Salma and Shakir speak Egyptian Arabic. Unofficial endpoint: wonderful for personal use, can change without notice.'
                : engine === 'voxcpm'
                  ? 'Your own voice from a 3–10 second clip, via the free OpenBMB VoxCPM2 demo on Hugging Face. Arabic supported. It is a public demo: it can be slow or queued, and your clip + text are sent to Hugging Face. Clone only your own voice or one you have clear permission for.'
                  : 'Open-weights model running on your phone: 54 English voices, no key, no limits, works offline after a one-time ~90 MB model download. English only — Arabic episodes belong to Edge or Gemini.'}
            {engine === 'kokoro' && language === 'Arabic' && (
              <span className="mt-1 block font-bold text-amber-700">
                ⚠ This episode is set to Arabic — Kokoro cannot speak it. Switch language to English or pick Edge/Gemini.
              </span>
            )}
          </p>
          {engine === 'voxcpm' && (
            <div className="space-y-2 rounded-2xl bg-amber-50 p-3">
              <label className="block text-sm font-semibold">
                Reference clip (3–10s, clean speech, no music)
                <input type="file" accept="audio/*" className="input mt-1" onChange={(e) => setRefFile(e.target.files?.[0] || null)} />
              </label>
              <input className="input" value={refText} onChange={(e) => setRefText(e.target.value)} placeholder="Exact words spoken in the clip" />
              <label className="flex items-start gap-2 text-[13px] font-semibold leading-relaxed">
                <input type="checkbox" checked={cloneConsent} onChange={(e) => setCloneConsent(e.target.checked)} className="mt-1" />
                <span>This is my own voice (or I have clear permission), and I agree the clip and episode text are sent to the Hugging Face demo to generate the audio.</span>
              </label>
            </div>
          )}
          {engine === 'gemini' && (
            <>
              <input
                className="input"
                value={style}
                onChange={(e) => setStyle(e.target.value)}
                placeholder="Voice direction — e.g. warm Egyptian accent, slow and clear, like teaching a colleague"
              />
              <div className="flex gap-2">
                {[['gemini-2.5-flash-preview-tts', 'Flash — fast'], ['gemini-2.5-pro-preview-tts', 'Pro — best quality']].map(([id, label]) => (
                  <button
                    key={id}
                    className={`chip ${quality === id ? 'bg-brand-700 text-white' : 'bg-slate-100 text-slate-600'}`}
                    onClick={() => setQuality(id)}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </>
          )}
        </div>

        <div className="flex gap-3">
          {hostEditor(hostA, setHostA, 'Host 1')}
          {hostEditor(hostB, setHostB, 'Host 2')}
        </div>

        <button className="btn-primary w-full" disabled={!canScript || Boolean(busy)} onClick={writeScript}>
          {busy === 'script' ? <Loader2 size={18} className="animate-spin" /> : <PenLine size={18} />}
          Write the script{source === 'papers' && chosen.length ? ` (${chosen.length} paper${chosen.length === 1 ? '' : 's'})` : ''}
        </button>
        <ErrorNote error={error} />
      </section>

      {script && (
        <section className="card space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-lg font-extrabold">Script — review before voicing</h2>
            <CopyButton text={script} label="Copy" />
          </div>
          <p className="muted text-sm leading-relaxed">
            Edit freely. Keep each line starting with a host name and colon — that is how the
            voices know who speaks. Check the numbers against your papers: the hosts only know
            what the sources say.
          </p>
          <textarea
            className="input min-h-[260px] text-[15px] leading-relaxed"
            value={script}
            onChange={(e) => { setScript(e.target.value); setAudio(null); }}
            dir={language === 'Arabic' ? 'rtl' : 'ltr'}
          />
          <button className="btn-primary w-full" disabled={Boolean(busy)} onClick={voiceIt}>
            {busy === 'audio' ? <Loader2 size={18} className="animate-spin" /> : <Mic size={18} />}
            {progress || 'Generate podcast audio'}
          </button>
          {audio && (
            <div className="space-y-2 rounded-2xl bg-brand-50 p-3.5">
              <p className="eyebrow">Your episode · about {Math.max(1, Math.round(audio.seconds / 60))} min</p>
              <audio controls src={audio.url} className="w-full" />
              <div className="grid grid-cols-2 gap-2">
                <button
                  className="btn-primary"
                  onClick={async () => {
                    try { setSaveNote(await saveToDevice(audio.blob, episodeName)); }
                    catch (e) { setError(e.message); }
                  }}
                >
                  <Save size={17} /> Save to device
                </button>
                <button
                  className="btn-soft"
                  onClick={async () => {
                    try { setSaveNote(await shareFile(audio.blob, episodeName, topic.trim() || 'Easy Research podcast')); }
                    catch (e) { if (e?.name !== 'AbortError') setError(e.message); }
                  }}
                >
                  <Share2 size={17} /> Share
                </button>
                <button
                  className="btn-soft"
                  onClick={async () => {
                    try { setSaveNote(await saveToDevice(new Blob([script], { type: 'text/plain' }), episodeName.replace(/\.(wav|mp3)$/, '-script.txt'))); }
                    catch (e) { setError(e.message); }
                  }}
                >
                  <FileDown size={17} /> Save script
                </button>
                <a className="btn-soft" href={audio.url} download={episodeName}>
                  <Download size={17} /> Download
                </a>
              </div>
              {saveNote && <p className="text-sm font-semibold text-green-700">{saveNote}</p>}
              <p className="muted text-[13px] font-semibold">
                On the phone, Save to device puts the episode in Documents/EasyResearch.
                The script also stays below for re-voicing.
              </p>
            </div>
          )}
        </section>
      )}

      {episodes.length > 0 && (
        <section className="card space-y-3">
          <h2 className="flex items-center gap-2 text-lg font-extrabold">
            <PodcastIcon size={20} className="text-brand-700" /> Past episodes
          </h2>
          {episodes.map((ep) => (
            <div key={ep.id} className="flex items-center gap-2 rounded-2xl bg-slate-50 p-3">
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-bold">{ep.title}</p>
                <p className="muted text-[13px] font-semibold">
                  {ep.language} · ~{ep.minutes} min · {new Date(ep.createdAt).toLocaleDateString()}
                </p>
              </div>
              <button
                className="btn-soft min-h-[38px] shrink-0 px-3 text-sm"
                onClick={() => { setScript(ep.script); setAudio(null); window.scrollTo({ top: 0, behavior: 'smooth' }); }}
              >
                <Sparkles size={15} /> Re-voice
              </button>
            </div>
          ))}
        </section>
      )}
    </Page>
  );
}
