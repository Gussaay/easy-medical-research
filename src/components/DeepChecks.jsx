import { useState } from 'react';
import { BadgeCheck, Loader2, PenLine } from 'lucide-react';
import { AiText, CopyButton, ErrorNote, NeedKeyNote } from './ui.jsx';
import { askPinnedTool, editManuscript, editorReview, hasKey, journalStyle, pinnedPlan } from '../lib/ai.js';
import { readLine } from '../lib/editorreview.js';
import { checklistLine, checklistMerge, checklistPrompt, checklistSplit } from '../lib/checklistpass.js';
import { route } from '../lib/routing.js';
import { record } from '../lib/decisionlog.js';
import { downloadDocx } from '../lib/docx.js';
import { stillToWrite } from '../lib/writingModel.js';

const CHECKLISTS = ['STROBE (observational)', 'CONSORT (randomised trial)', 'PRISMA 2020 (systematic review)', 'CARE (case report)', 'SPIRIT (trial protocol)'];
const nameFor = (guideline) => CHECKLISTS.find((d) => guideline && d.toUpperCase().startsWith(String(guideline).toUpperCase().split(' ')[0])) || CHECKLISTS[0];

/** The longer readings of a whole text by AI: an editor's report, the reporting checklist judged, and polished English. */
export default function DeepChecks({ text, guideline = '', L }) {
  const [design, setDesign] = useState('');
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [note, setNote] = useState('');
  const [out, setOut] = useState({ title: '', text: '' });
  // After Journal style: what the rewrite could not write for the author (a reason, a comparison, a meaning).
  const [left, setLeft] = useState([]);
  const picked = design || nameFor(guideline);
  const short = String(text || '').trim().length < 200;

  const run = async (kind, title, fn) => {
    setBusy(kind); setError(''); setNote(''); setLeft([]); setOut({ title, text: '' });
    try { setOut({ title, text: await fn() }); } catch (e) { setError(e?.message || String(e)); }
    setBusy('');
  };
  // It reads the whole text, in parts when it is long, and says what it read, so its verdict
  // is never taken as covering text the editor never saw (round 21, build 1.0.90).
  const editor = () => run('structure', 'Editor review', async () => {
    const { text: report, coverage } = await editorReview(text, {
      onProgress: (i, n, last) => setNote(last ? 'Writing the report from every part…' : `Reading part ${i} of ${n}…`),
    });
    setNote(readLine(text, { parts: coverage.parts }));
    return report;
  });
  // Rules find the items; a model judges the sentences. Every line says which of the two
  // decided it, and a found item is not a pass (18 Dec 2026).
  const checklist = () => run('checklist', `${picked} check`, async () => {
    const started = Date.now();
    const split = checklistSplit(picked, text, null);
    const want = route('checklistReview', { chars: text.length });
    record({ task: 'checklistReview', answeredBy: 'rules', why: `${split.found.length} of ${split.items.length} items found in the text by rule`, chars: text.length });
    const plan = pinnedPlan();
    const res = await askPinnedTool(checklistPrompt(picked, split), plan);
    const model = plan.model || plan.provider || 'the model';
    record({ task: 'checklistReview', answeredBy: 'model', provider: plan.provider, model, why: want.why || '', ms: Date.now() - started, chars: text.length });
    const merged = checklistMerge(split, res.text, model);
    const counts = merged.reduce((a, it) => ({ ...a, [it.verdict]: (a[it.verdict] || 0) + 1 }), {});
    setNote(`${split.found.length} of ${split.items.length} items were found in the text by rule (${split.share}%). Adequate ${counts.adequate || 0}, found but not adequate ${counts.partial || 0}, missing ${counts.missing || 0}.`);
    return `${merged.map((it) => checklistLine(it)).join('\n')}\n\n---\n${res.text}`;
  });
  const spin = (kind, Icon) => (busy === kind ? <Loader2 size={17} className="animate-spin" aria-hidden="true" /> : <Icon size={17} aria-hidden="true" />);
  return (
    <section className="card space-y-3">
      <h2 className="text-[16px] font-bold">{L('A longer reading with AI', 'قراءة أطول بالذكاء الاصطناعي')}</h2>
      {!hasKey() && <NeedKeyNote />}
      <div className="flex flex-wrap gap-2">
        <button type="button" className="btn-soft px-4" disabled={short || Boolean(busy)} onClick={editor}>{spin('structure', PenLine)} {L('Editor review', 'مراجعة محرر')}</button>
        <button type="button" className="btn-soft px-4" disabled={short || Boolean(busy)} onClick={() => run('polish', 'Polished text', () => editManuscript(text))}>{spin('polish', PenLine)} {L('Polish English', 'حسّن الإنجليزية')}</button>
        <button type="button" className="btn-soft px-4" disabled={short || Boolean(busy)} onClick={() => run('journal', 'Journal style', async () => {
          // The writing model's lens: each paragraph rebuilt as point, evidence, meaning, link, and trimmed. A piece whose numbers or citations changed is kept as written.
          const r = await journalStyle(text);
          setNote(r.kept ? L(`${r.kept} of ${r.pieces} parts were kept as you wrote them, because a rewrite changed a number or a citation.`, `بقي ${r.kept} من ${r.pieces} أجزاء كما كتبتها، لأن إعادة الصياغة غيّرت رقمًا أو استشهادًا.`)
            : r.pieces === 1 ? L('Your text was rebuilt in the shape of journal papers. Nothing was added; read it before you use it.', 'أُعيد بناء نصك على شكل أوراق المجلات. لم يُضف شيء؛ اقرأه قبل استخدامه.')
              : L(`All ${r.pieces} parts were rebuilt in the shape of journal papers. Nothing was added; read it before you use it.`, `أُعيد بناء الأجزاء كلها (${r.pieces}) على شكل أوراق المجلات. لم يُضف شيء؛ اقرأها قبل استخدامها.`));
          setLeft(stillToWrite(r.text));
          return r.text;
        })}>{spin('journal', PenLine)} {L('Journal style', 'أسلوب المجلات')}</button>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <select className="input w-56" aria-label={L('Reporting checklist', 'قائمة الإبلاغ')} value={picked} onChange={(e) => setDesign(e.target.value)}>
          {CHECKLISTS.map((d) => <option key={d} value={d}>{d}</option>)}
        </select>
        <button type="button" className="btn-soft px-4" disabled={short || Boolean(busy)} onClick={checklist}>{spin('checklist', BadgeCheck)} {L('Judge each item', 'قيّم كل بند')}</button>
      </div>
      {note && <p className="rounded-2xl bg-brand-50 px-3 py-2 text-[13px] font-semibold text-brand-900" aria-live="polite">{note}</p>}
      <ErrorNote error={error} />
      {out.text && (
        <div className="space-y-2">
          <h3 className="font-bold">{out.title}</h3>
          <AiText text={out.text} save />
          {left.length > 0 && (
            <div className="rounded-2xl bg-amber-50 px-3 py-2 text-[13px] text-amber-950">
              <p className="font-bold">{L('Still yours to write', 'ما زال عليك كتابته')}</p>
              <p>{L('The rewrite adds no reason, comparison or meaning of its own. These paragraphs still need yours:', 'إعادة الصياغة لا تضيف سببًا أو مقارنة أو معنى من عندها. هذه الفقرات ما زالت تحتاج كلماتك:')}</p>
              <ul className="mt-1 list-disc space-y-1 ps-5">
                {left.map((f) => <li key={f.id}><span className="font-semibold">{L(f.en, f.ar)}</span>{f.quote ? <> · <span className="italic">{f.quote.length > 140 ? `${f.quote.slice(0, 140)}…` : f.quote}</span></> : null}</li>)}
              </ul>
            </div>
          )}
          <div className="flex flex-wrap gap-2">
            <CopyButton text={out.text} label={L('Copy', 'نسخ')} />
            <button type="button" className="btn-soft min-h-[38px] px-3 text-sm" onClick={() => downloadDocx(out.text, out.title.toLowerCase().replace(/[^a-z0-9]+/g, '-'), out.title)}>Word</button>
          </div>
        </div>
      )}
    </section>
  );
}
