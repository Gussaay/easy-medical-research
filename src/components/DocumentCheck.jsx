import { useEffect, useRef, useState } from 'react';
import { CheckCircle2, ChevronDown, CircleDashed, FlaskConical, ListChecks, Loader2, PenLine, Quote, ScanSearch, TriangleAlert, Wand2, BarChart3 } from 'lucide-react';
import { CopyButton, ErrorNote } from './ui.jsx';
import { ChangePreview } from './FixKit.jsx';
import { LAYERS, checkText, countWords, layerParagraphs } from '../lib/onecheck.js';
import { needsOwnCheck } from '../lib/fullreview.js';
import { offered as offerOf } from '../lib/suggestguard.js';
import { readLayers } from '../lib/layerrun.js';
import { waitingWords } from '../lib/writingCall.js';
import { usePanelOpen } from '../lib/panels.js';

// "Check my document": one list and one count, on five lines (lib/onecheck.js). The same
// screen serves a project's document and a pasted text; where a change goes is the page's.

const ICON = { references: Quote, writing: PenLine, results: BarChart3, methods: FlaskConical, originality: ScanSearch };
const FIRST = 6;
const inBrackets = (s) => /\[[^\]\d][^\]]*\]/.test(String(s || ''));

/** What a finding would put in, as words the author can change first; null when it has none. */
const wordsOf = (f) => (f.kind === 'review' ? (f.add || f.after || null) : f.fix?.text ?? null);

function Finding({ f, L, on, onDone }) {
  const [editing, setEditing] = useState(false);
  const [words, setWords] = useState('');
  const [error, setError] = useState('');
  const offered = wordsOf(f);
  const mine = editing ? words : offered;
  const fill = inBrackets(mine) && !inBrackets(f.quote); // brackets already in the text are its own finding
  const care = f.kind === 'review' && (f.item?.flag === 'numbers' || f.item?.flag === 'name' || f.item?.ifTrue || f.care || (f.quote && editing && needsOwnCheck(f.quote, words)));
  // An offer in brackets waits for its author's yes.
  const ask = Boolean(f.item?.ifTrue) && !f.item.edited && !editing;
  const go = () => {
    setError('');
    try { on.put(f, mine); onDone(L('Put in as a tracked change.', 'أُضيف كتعديل متتبَّع.')); } catch (e) { setError(e.message || String(e)); }
  };
  return (
    <li className="space-y-2 rounded-[14px] border border-line p-3" data-finding={f.id} data-level={f.level}>
      <p className="flex items-start gap-2 text-[14px] font-semibold leading-5">
        <span className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${f.level === 'fix' ? 'bg-red-600' : 'bg-amber-500'}`} aria-hidden="true" />
        <span className="min-w-0 flex-1 break-words" dir="auto">
          {L(f.en, f.ar)}
          {f.level === 'fix' && <span className="ms-1.5 text-[12px] text-red-700">{L('important', 'مهم')}</span>}
        </span>
        {f.layer && <span className="shrink-0 rounded-full bg-slate-100 px-2 text-[11px] font-semibold leading-5 text-slate-700">{L(LAYERS[f.layer].en, LAYERS[f.layer].ar)}</span>}
      </p>
      {f.whyEn && <p className="text-[13px] leading-5" dir="auto">{L(f.whyEn, f.whyAr)}</p>}
      {editing ? (
        <textarea dir="auto" className="input min-h-[96px] text-[14px] leading-6" value={words} onChange={(e) => setWords(e.target.value)} aria-label={L('The words to put in', 'الكلمات التي ستُضاف')} />
      ) : offered !== null
        ? <ChangePreview changes={[{ before: f.quote || '', after: offered }]} L={L} />
        : f.quote && <p className="break-words rounded-[10px] bg-surface-wash p-2 text-[13px] leading-5" dir="auto">{f.quote}</p>}
      {f.rows?.length > 0 && (
        <details className="text-[13px] leading-5">
          <summary className="min-h-[32px] cursor-pointer font-semibold">{L(`Show all ${f.rows.length}`, `اعرض الكل (${f.rows.length})`)}</summary>
          <ul className="mt-1 list-disc space-y-1 ps-5">{f.rows.map((r, i) => <li key={i} dir="auto">{r}</li>)}</ul>
        </details>
      )}
      {ask && <p className="text-[13px] leading-5 text-amber-800">{L('Your paper does not say this. If it is true, say so and it goes in without the brackets. If not, leave it.', 'ورقتك لا تقول هذا. إن كان صحيحًا فأكّده ليُضاف من دون الأقواس، وإلا فاتركه.')}</p>}
      {fill && !ask && <p className="text-[13px] leading-5 text-amber-800">{L('Fill in the words in brackets before you put it in.', 'املأ ما بين القوسين قبل إضافته.')}</p>}
      {f.item?.renumbers && !fill && <p className="text-[13px] leading-5 text-amber-800">{L(`This gives a table or figure another number (${f.item.renumbers}). Look at its caption, the list of tables and every place that names it first.`, `هذا يغيّر رقم جدول أو شكل (${f.item.renumbers}). راجع عنوانه وقائمة الجداول وكل موضع يذكره أولًا.`)}</p>}
      {care && !ask && !fill && !f.item?.renumbers && <p className="text-[13px] leading-5 text-amber-800">{L('It changes a number, a date or a name. Check it against your own records first.', 'يغيّر رقمًا أو تاريخًا أو اسمًا. راجعه مع سجلاتك أولًا.')}</p>}
      <div className="flex flex-wrap items-center gap-2">
        {ask && on.put && (
          <button type="button" data-testid="yes-true" onClick={() => {
            if (!f.item.plainText || inBrackets(f.item.plainText)) { setWords(offerOf(f.item)?.words || offered); setEditing(true); return; }
            setError('');
            try { on.put(f, f.item.plainText); onDone(L('Put in as a tracked change.', 'أُضيف كتعديل متتبَّع.')); } catch (e) { setError(e.message || String(e)); }
          }} className="mod-solid inline-flex min-h-[40px] items-center gap-1.5 rounded-full px-4 text-[13px] font-semibold">
            {f.item.plainText && !inBrackets(f.item.plainText) ? L('Yes, this is true. Put it in', 'نعم، هذا صحيح. أضفه') : L('Yes, this is true. Finish it', 'نعم، هذا صحيح. أكمله')}
          </button>
        )}
        {offered !== null && on.put && !ask && (
          <button type="button" disabled={fill || (!String(mine).trim() && Boolean(offered))} onClick={go} className="mod-solid inline-flex min-h-[40px] items-center gap-1.5 rounded-full px-4 text-[13px] font-semibold disabled:opacity-50">
            <Wand2 size={14} aria-hidden="true" /> {offered ? L('Put it in', 'أضفه') : L('Take it out', 'احذفه')}
          </button>
        )}
        {offered === null && on.action(f) && (
          <button type="button" onClick={on.action(f).run} className="mod-solid inline-flex min-h-[40px] items-center gap-1.5 rounded-full px-4 text-[13px] font-semibold">
            {L(on.action(f).en, on.action(f).ar)}
          </button>
        )}
        {offered && on.put && <button type="button" onClick={() => { setWords(mine); setEditing((v) => !v); }} className="btn-soft min-h-[40px] px-3 text-[13px]">{editing ? L('Cancel', 'إلغاء') : L('Change the words', 'عدّل الكلمات')}</button>}
        {f.paraId && on.show && <button type="button" onClick={() => on.show(f.paraId)} className="btn-soft min-h-[40px] px-3 text-[13px]">{L('Show it in the text', 'اعرضه في النص')}</button>}
        <button type="button" onClick={() => on.leave(f, true)} className="btn-ghost min-h-[40px] px-3 text-[13px]">{L('Leave it', 'اتركه')}</button>
      </div>
      <ErrorNote error={error} />
    </li>
  );
}

/** One line of the check: its name, what was read, what is left, and its findings when opened. */
function Line({ l, L, on, open, onToggle, extra, children }) {
  const [all, setAll] = useState(false);
  const [layer, setLayer] = useState('');
  const Icon = ICON[l.id];
  const wait = l.findings.filter((f) => !f.left);
  const kept = l.findings.length - wait.length;
  const shown = layer ? wait.filter((f) => f.layer === layer) : wait;
  const ran = l.state === 'done';
  const layers = Object.keys(LAYERS).map((id) => [id, wait.filter((f) => f.layer === id).length]).filter(([, n]) => n);
  return (
    <div className="border-t border-line first:border-t-0" data-line={l.id} data-open={l.open}>
      <button type="button" onClick={onToggle} aria-expanded={open} className="flex min-h-[60px] w-full items-center gap-3 py-2 text-start">
        <Icon size={18} className="shrink-0 text-brand-800" aria-hidden="true" />
        <span className="min-w-0 flex-1">
          <span className="block text-[15px] font-semibold leading-6">{L(l.en, l.ar)}</span>
          <span className="muted block text-[13px] leading-5">{L(l.noteEn, l.noteAr)}</span>
        </span>
        <span className="flex shrink-0 items-center gap-1.5 text-[13px] font-semibold">
          {l.state === 'running' && <Loader2 size={15} className="animate-spin text-brand-700" aria-hidden="true" />}
          {l.open > 0 ? <span className={l.fix ? 'text-red-700' : 'text-amber-800'}>{L(`${l.open} left`, `بقي ${l.open}`)}</span>
            : ran ? <CheckCircle2 size={18} className="text-emerald-700" aria-label={L('Nothing left', 'لا شيء متبقٍّ')} />
              : l.state !== 'running' && <CircleDashed size={18} className="text-slate-400" aria-label={L('Not finished', 'لم يكتمل')} />}
          <ChevronDown size={18} className={`text-slate-400 transition-transform ${open ? 'rotate-180' : ''}`} aria-hidden="true" />
        </span>
      </button>
      {open && (
        <div className="space-y-3 pb-4">
          {layers.length > 1 && (
            <div className="flex flex-wrap gap-1.5">
              {[['', wait.length], ...layers].map(([id, n]) => (
                <button key={id || 'all'} type="button" aria-pressed={layer === id} onClick={() => setLayer(id)}
                  className={`min-h-[36px] rounded-full border px-3 text-[13px] ${layer === id ? 'border-brand-700 bg-brand-100 font-semibold text-brand-800' : 'border-line'}`}>
                  {id ? L(LAYERS[id].en, LAYERS[id].ar) : L('All', 'الكل')} {n}
                </button>
              ))}
            </div>
          )}
          {extra}
          {children}
          {shown.length > 0 && <ul className="space-y-2">{(all ? shown : shown.slice(0, FIRST)).map((f) => <Finding key={f.id} f={f} L={L} on={on} onDone={on.said} />)}</ul>}
          {shown.length > FIRST && <button type="button" onClick={() => setAll((v) => !v)} className="btn-soft min-h-[44px] w-full text-[14px]">{all ? L('Show fewer', 'اعرض أقل') : L(`Show all ${shown.length}`, `اعرض الكل (${shown.length})`)}</button>}
          {!wait.length && <p className="text-[14px] leading-6">{ran ? L('Nothing left here.', 'لا شيء متبقٍّ هنا.') : L('Nothing found so far. This check is not finished.', 'لم يُعثر على شيء حتى الآن. هذا الفحص لم يكتمل.')}</p>}
          {kept > 0 && (
            <details className="text-[13px] leading-5">
              <summary className="min-h-[32px] cursor-pointer font-semibold">{L(`${kept} you left as they are`, `${kept} تركتها كما هي`)}</summary>
              <ul className="mt-1 space-y-1.5">
                {l.findings.filter((f) => f.left).map((f) => (
                  <li key={f.id} className="flex items-start gap-2">
                    <span className="min-w-0 flex-1 break-words" dir="auto">{L(f.en, f.ar)}{f.quote ? `: ${f.quote.slice(0, 90)}` : ''}</span>
                    <button type="button" onClick={() => on.leave(f, false)} className="btn-ghost min-h-[32px] shrink-0 px-2 text-[12px]">{L('Bring it back', 'أعده')}</button>
                  </li>
                ))}
              </ul>
            </details>
          )}
        </div>
      )}
    </div>
  );
}

/**
 * check: what oneCheck() made, or null while it is worked out.
 * put(finding, words): puts one change in, or throws. putAll(findings) -> { ok, failed }.
 * leave(finding, on), show(paraId), undo(), action(finding) -> { en, ar, run }.
 * layers, saveLayers, doc, paper: for the sentence-by-sentence reading.
 * lineExtra: { lineId: node } shown at the head of a line.
 */
export default function DocumentCheck({ check, L, name = '', put, putAll, leave, show, undo, action = () => null, doc = null, paper = {}, layers = null, saveLayers = null, lineExtra = {}, onOpen = () => {} }) {
  const [open, setOpen] = useState('');
  const [msg, setMsg] = useState('');
  const [sure, setSure] = useState(false);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const stopped = useRef(false);
  const top = useRef(null);
  useEffect(() => () => { stopped.current = true; }, []);
  const show5 = (id) => { setOpen(id); setTimeout(() => (top.current?.querySelector(`[data-line="${id}"]`) || top.current)?.scrollIntoView?.({ block: 'start', behavior: 'smooth' }), 60); };
  usePanelOpen('readiness', () => show5(check?.lines.find((l) => l.open)?.id || 'methods'));
  usePanelOpen('writing', () => show5('writing'));
  if (!check) {
    return (
      <section className="flex items-center gap-2 rounded-[20px] border border-line bg-card p-4 text-[14px] shadow-card" role="status" data-one-check="reading">
        <Loader2 size={18} className="animate-spin text-brand-700" aria-hidden="true" /> {L('Checking your document…', 'أفحص مستندك…')}
      </section>
    );
  }
  const count = countWords(check);
  const next = check.lines.find((l) => l.fix) || check.lines.find((l) => l.open);
  const rules = check.findings.filter((f) => !f.left && f.kind === 'rule');
  const pending = check.lines.filter((l) => check.notRun.includes(l.id));
  const on = { put, leave, show, action, said: (m) => { setMsg(m); setError(''); } };
  const rulesIn = () => {
    setSure(false);
    try {
      const r = putAll(rules);
      on.said(L(`${r.ok} put in as tracked changes${r.failed ? `. ${r.failed} no longer fit your text` : ''}.`, `أُضيف ${r.ok} كتعديلات متتبَّعة${r.failed ? `. ${r.failed} لم تعد تناسب نصك` : ''}.`));
    } catch (e) { setError(e.message || String(e)); }
  };
  const readCloser = async () => {
    setError(''); setMsg(''); stopped.current = false;
    const paras = layerParagraphs(doc);
    setBusy(L('Starting…', 'أبدأ…'));
    try {
      const r = await readLayers(paras, { paper, stop: () => stopped.current, onPart: (p) => { saveLayers({ ...p, at: Date.now() }); setBusy(L(`${p.done} of ${p.total} paragraphs read`, `قُرئت ${p.done} من ${p.total} فقرة`)); } });
      const n = r.sentences.length;
      on.said(n ? L(`${n} ${n === 1 ? 'sentence' : 'sentences'} with a suggestion.`, `${n} جمل لها اقتراح.`) : r.waiting.b || r.waiting.c ? '' : L('No sentence needed a change.', 'لم تحتج أي جملة إلى تغيير.'));
    } catch (e) { setError(e.message || String(e)); }
    setBusy('');
  };
  const why = layers?.why ? waitingWords[layers.why] || [`${layers.waiting?.c || 0} sentences were not judged because the AI did not answer.`, `لم تُقيَّم ${layers.waiting?.c || 0} جمل لأن الذكاء الاصطناعي لم يُجب.`] : null;
  const writingTools = (
    <div className="space-y-2">
      {rules.length > 1 && putAll && (sure ? (
        <div className="space-y-2 rounded-[14px] bg-surface-wash p-3 text-[14px] leading-6">
          <p>{L(`Put in ${rules.length} spelling and usage changes? Each is a tracked change you can undo.`, `أضيف ${rules.length} تعديلات إملاء واستخدام؟ كل منها تعديل متتبَّع يمكنك التراجع عنه.`)}</p>
          <div className="flex gap-2">
            <button type="button" onClick={rulesIn} className="mod-solid min-h-[40px] rounded-full px-4 text-[13px] font-semibold">{L('Yes, put them in', 'نعم، أضفها')}</button>
            <button type="button" onClick={() => setSure(false)} className="btn-ghost min-h-[40px] px-3 text-[13px]">{L('Cancel', 'إلغاء')}</button>
          </div>
        </div>
      ) : (
        <button type="button" onClick={() => setSure(true)} className="btn-soft inline-flex min-h-[44px] items-center gap-1.5 px-4 text-[14px]"><Wand2 size={15} aria-hidden="true" /> {L(`Put in all ${rules.length} spelling and usage changes`, `أضف كل تعديلات الإملاء والاستخدام (${rules.length})`)}</button>
      ))}
      {saveLayers && doc && (busy ? (
        <p className="flex flex-wrap items-center gap-2 text-[14px]" role="status"><Loader2 size={16} className="animate-spin text-brand-700" aria-hidden="true" /> {busy}
          <button type="button" onClick={() => { stopped.current = true; }} className="btn-ghost min-h-[36px] px-2 text-[13px]">{L('Stop', 'أوقف')}</button></p>
      ) : (
        <button type="button" onClick={readCloser} className="btn-soft inline-flex min-h-[44px] items-center gap-1.5 px-4 text-[14px]">
          <PenLine size={15} aria-hidden="true" /> {layers ? L('Read every sentence again', 'اقرأ كل جملة مجددًا') : L('Read every sentence for language and study design', 'اقرأ كل جملة للغة وتصميم الدراسة')}
        </button>
      ))}
      {why && !busy && (
        <p className="rounded-[12px] bg-amber-50 p-2.5 text-[13px] leading-5 text-amber-900">
          {L(why[0], why[1])} {layers.why === 'own-key-needed' && <button type="button" onClick={() => onOpen('/settings')} className="font-semibold underline">{L('Open Settings', 'افتح الإعدادات')}</button>}
        </p>
      )}
    </div>
  );
  return (
    <section ref={top} id="panel-readiness" className="scroll-mt-24 rounded-[20px] border border-line bg-card p-4 shadow-card" data-one-check={check.open}>
      <div className="flex items-start gap-3">
        <span className="mod-soft grid h-11 w-11 shrink-0 place-items-center rounded-[14px]"><ListChecks size={22} aria-hidden="true" /></span>
        <div className="min-w-0 flex-1">
          <h2 className="text-[17px] font-bold leading-6">{L('Check my document', 'افحص مستندي')}</h2>
          <p className="text-[15px] font-semibold leading-6" data-check-count={check.open} aria-live="polite">{L(count.en, count.ar)}</p>
          {(check.running || pending.length > 0) && (
            <p className="muted flex items-start gap-1.5 text-[13px] leading-5">
              {!check.running && <TriangleAlert size={14} className="mt-0.5 shrink-0 text-amber-700" aria-hidden="true" />}
              {check.running ? L('Still checking. The count can grow.', 'ما زال الفحص جاريًا. قد يزيد العدد.')
                : L(`Not finished: ${pending.map((l) => l.en.toLowerCase()).join(', ')}.`, `لم يكتمل: ${pending.map((l) => l.ar).join('، ')}.`)}
            </p>
          )}
        </div>
      </div>
      {next && <button type="button" onClick={() => show5(next.id)} className="mod-solid mt-3 inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-[14px] px-4 text-[15px] font-semibold">{L('Fix the next one', 'أصلح التالي')}</button>}
      {msg && (
        <p className="mt-2 flex flex-wrap items-center gap-2 text-[13px] font-semibold text-emerald-700" role="status">{msg}
          {undo && <button type="button" onClick={() => { try { undo(); setMsg(L('Undone.', 'تم التراجع.')); } catch (e) { setMsg(''); setError(e.message || String(e)); } }} className="btn-ghost min-h-[36px] px-2 text-[13px]">{L('Undo', 'تراجع')}</button>}</p>
      )}
      <ErrorNote error={error} />
      <div className="mt-3">
        {check.lines.map((l) => (
          <Line key={l.id} l={l} L={L} on={on} open={open === l.id} onToggle={() => setOpen(open === l.id ? '' : l.id)} extra={lineExtra[l.id]}>
            {l.id === 'writing' && writingTools}
          </Line>
        ))}
      </div>
      <div className="mt-2 flex flex-wrap items-center justify-between gap-2 border-t border-line pt-2">
        <p className="muted text-[12px] leading-5">{L('A check that has not run is never shown as passed.', 'الفحص الذي لم يُجرَ لا يظهر أبدًا كناجح.')}</p>
        <CopyButton text={checkText(check, name)} label={L('Copy the list', 'انسخ القائمة')} className="btn-ghost" />
      </div>
    </section>
  );
}
