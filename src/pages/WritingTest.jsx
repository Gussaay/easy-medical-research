import { useState } from 'react';
import { Loader2 } from 'lucide-react';
import { Page, CopyButton } from '../components/ui.jsx';
import { readManuscriptFile, splitSections } from '../lib/manuscript.js';
import { readDataFile } from '../lib/projectdata.js';
import { callFunction } from '../lib/cloud.js';
import { referenceAbstracts, runWritingPipeline } from '../lib/writingRun.js';

// The before-and-after test of the tiered writing pipeline (Dr Qusay, 22 Dec 2026).
// Not linked from any menu: it runs the pipeline on one paper and its data file,
// through the server's aiWrite, and shows each task with its checks. "Free AI"
// asks aiWrite for the free test route (writingRoutes.js freeTestRoute).

const pct = (a, b) => (b ? `${Math.round((a / b) * 100)}%` : '–');

function Checks({ e }) {
  const s = e.score;
  const bits = [];
  if (s?.numbers) bits.push(`numbers not in the results: ${s.numbers.stray.length}`);
  if (s?.direction) bits.push(`direction wrong: ${s.direction.wrong.length} of ${s.direction.checked}`);
  if (s?.citations && s.citations.cites) bits.push(`citations ${s.citations.cites}, known ${s.citations.known}, supported ${s.citations.supported}, no abstract ${s.citations.noAbstract}, unknown ${s.citations.unknown.length}`);
  if (s?.overclaim) bits.push(`over-claims: ${s.overclaim.sentences.length}`);
  if (s?.words) bits.push(`words ${s.words}${s.overLimit ? ` (${s.overLimit} over the limit)` : ''}`);
  if (e.recommendations != null) bits.push(`recommendations: ${e.recommendations}`);
  if (e.ruleFound) bits.push(`STROBE ${e.ruleFound.found} of ${e.ruleFound.of} (${pct(e.ruleFound.found, e.ruleFound.of)})`);
  if (e.strobe) bits.push(`STROBE after repair ${e.strobe.found} of ${e.strobe.of}`);
  if (e.placeholders != null) bits.push(`placeholders: ${e.placeholders}`);
  if (e.numbers) bits.push(`numbers lost ${e.numbers.lost.length}, added ${e.numbers.added.length}`);
  if (e.withAbstract != null) bits.push(`sources with an abstract ${e.withAbstract} of ${e.of}`);
  return <p className="muted text-xs">{bits.join(' · ') || '–'}</p>;
}

export default function WritingTest() {
  const [paper, setPaper] = useState(null);
  const [data, setData] = useState(null);
  const [outcome, setOutcome] = useState('');
  const [free, setFree] = useState(true);
  const [busy, setBusy] = useState('');
  const [steps, setSteps] = useState({});
  const [result, setResult] = useState(null);
  const [error, setError] = useState('');

  const pickPaper = async (f) => { setError(''); try { setPaper({ name: f.name, text: await readManuscriptFile(f) }); } catch (e) { setError(String(e.message || e)); } };
  const pickData = async (f) => {
    setError('');
    try {
      const d = await readDataFile(f);
      setData(d);
      setOutcome((d.fields.find((x) => /diagnos|outcome/i.test(x.label)) || d.fields[0])?.name || '');
    } catch (e) { setError(String(e.message || e)); }
  };

  const run = async () => {
    setError(''); setSteps({}); setResult(null);
    try {
      setBusy('Finding the abstracts of the paper\'s references');
      const abstracts = await referenceAbstracts(splitSections(paper.text).references || '', { onProgress: (m) => setBusy(`Reading the references: ${m}`) });
      setBusy('Writing and checking each part');
      const meta = [];
      const T = await runWritingPipeline({
        paperText: paper.text,
        dataset: data,
        outcome,
        title: paper.text.split('\n').map((l) => l.trim()).filter(Boolean).slice(1, 3).join(' ').replace(/\s+/g, ' '),
        setting: '',
        abstracts,
        call: async (task, prompt) => {
          const t0 = Date.now();
          const out = await callFunction('aiWrite', { task, prompt, freeTest: free }, 540000);
          meta.push({ task, model: out.model, key: out.key, ms: Date.now() - t0 });
          return out.text;
        },
        onStep: (id, e) => setSteps((s) => ({ ...s, [id]: e })),
      });
      T.calls = meta;
      T.freeTest = free;
      setResult(T);
    } catch (e) {
      setError(String(e.message || e));
    } finally {
      setBusy('');
    }
  };

  return (
    <Page title="Writing pipeline test" subtitle="One paper and its data, written and checked task by task">
      <section className="card space-y-3">
        <label className="block text-sm font-semibold">Paper (PDF or Word)
          <input type="file" accept=".pdf,.docx" className="mt-1 block" onChange={(e) => e.target.files[0] && pickPaper(e.target.files[0])} />
        </label>
        {paper && <p className="muted text-xs">{paper.name}: {paper.text.length.toLocaleString('en')} characters</p>}
        <label className="block text-sm font-semibold">Data file (SPSS, Excel or CSV)
          <input type="file" accept=".sav,.xlsx,.xls,.csv" className="mt-1 block" onChange={(e) => e.target.files[0] && pickData(e.target.files[0])} />
        </label>
        {data && (
          <label className="block text-sm font-semibold">Main outcome
            <select className="input mt-1" value={outcome} onChange={(e) => setOutcome(e.target.value)}>
              {data.fields.map((f) => <option key={f.name} value={f.name}>{f.label}</option>)}
            </select>
          </label>
        )}
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={free} onChange={(e) => setFree(e.target.checked)} />
          Free AI for every task (test only)
        </label>
        <button type="button" className="btn-primary" disabled={!paper || !data || !outcome || Boolean(busy)} onClick={run}>
          {busy ? <><Loader2 className="inline animate-spin" size={16} /> {busy}…</> : 'Run the pipeline'}
        </button>
        {error && <p className="text-sm text-red-600">{error}</p>}
      </section>
      {Object.entries(steps).map(([id, e]) => (
        <section key={id} className="card space-y-1">
          <h3 className="font-extrabold">{id}</h3>
          <p className="text-sm">{e.how}{e.calls ? ` · ${e.calls} call${e.calls > 1 ? 's' : ''}` : ''}{e.error ? ` · ${e.error}` : ''}</p>
          <Checks e={e} />
          {e.text && <details><summary className="cursor-pointer text-sm font-semibold">Text</summary><p className="whitespace-pre-wrap text-sm">{e.text}</p></details>}
        </section>
      ))}
      {result && (
        <section className="card">
          <p className="text-sm font-semibold">Done: {result.calls.length} model calls.</p>
          <CopyButton text={JSON.stringify(result, null, 1)} label="Copy all results" />
        </section>
      )}
    </Page>
  );
}
