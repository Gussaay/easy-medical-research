import { useMemo, useState } from 'react';
import { Check, ChevronRight, FilePenLine, PenLine, ScanSearch } from 'lucide-react';
import { ErrorNote } from './ui.jsx';
import { applyFix, docText, wordDiff } from '../lib/tracked.js';
import { getEntry, saveDoc } from '../lib/manudoc.js';
import { outline, allIds } from '../lib/outline.js';
import { splitSections } from '../lib/manuscript.js';
import { GROUPS, writingQuality } from '../lib/writingQuality.js';

const cur = (p) => (p.t === undefined ? p.o : p.t);
const squash = (s) => String(s || '').replace(/\s+/g, ' ').trim();

/**
 * The writing quality check, part of the full review: references that could
 * not be found, chat-tool leftovers, wording that says little and style that
 * reads as generated. Each flag gives its reason; the researcher rewords it,
 * or takes the suggested fix as a tracked change where the fix is mechanical.
 */
export default function WritingCheck({ project, doc, L, onShow }) {
  const ms = project.manuscript || {};
  const [open, setOpen] = useState(() => new Set());
  const [done, setDone] = useState(() => new Set());
  const [error, setError] = useState('');
  const text = useMemo(() => (doc ? docText(doc) : ''), [doc]);
  const result = useMemo(() => {
    if (!doc) return null;
    const tree = outline(doc);
    const byId = new Map(doc.paras.map((p) => [p.id, p]));
    // The Arabic part of an English paper is not read by English checks (owner's test, 2026-12-16).
    const sections = tree.filter((n) => !n.arabic).map((n) => ({ title: n.title || '', text: allIds(n).map((id) => cur(byId.get(id) || { o: '' })).join('\n') }))
      .filter((s) => !/reference|bibliograph|appendi|acknowledg|content|المراجع|الملاحق|شكر|المحتويات/i.test(s.title));
    const refText = splitSections(text).references || '';
    return writingQuality({ text, sections, references: ms.analysis?.references || [], checks: ms.checks || [], refText });
  }, [doc, text, ms.analysis, ms.checks]);
  if (!result) return null;
  // References have their own panel, with every check and fix for them, so they are not counted here too.
  const flags = result.flags.filter((f) => f.group !== 'refs');
  const toggle = (k) => setOpen((s) => { const n = new Set(s); if (n.has(k)) n.delete(k); else n.add(k); return n; });

  const paraOf = (quote) => {
    const q = squash(quote).slice(0, 80).toLowerCase();
    return q ? doc.paras.find((p) => squash(cur(p)).toLowerCase().includes(q))?.id || '' : '';
  };
  const putFix = (f, key) => {
    setError('');
    try {
      const base = getEntry(project.id)?.doc || doc;
      const out = applyFix(base, { kind: 'replace', find: f.fix.find, text: f.fix.text, why: L(`Writing check: ${f.why[0]}`, `فحص الكتابة: ${f.why[1]}`).slice(0, 140) });
      saveDoc(project.id, out.doc, { label: L('Writing check fix', 'إصلاح من فحص الكتابة') });
      setDone((s) => new Set(s).add(key));
    } catch (e) { setError(e.message || String(e)); }
  };

  return (
    <section className="space-y-3 rounded-[20px] border border-brand-200 bg-card p-4 shadow-card">
      <div className="flex items-start gap-3">
        <span className="mod-soft grid h-11 w-11 shrink-0 place-items-center rounded-[14px]"><ScanSearch size={22} aria-hidden="true" /></span>
        <div className="min-w-0 flex-1">
          <p className="text-[16px] font-bold">{L('Writing quality check', 'فحص جودة الكتابة')}</p>
          <p className="text-[13px] leading-5">
            {flags.length
              ? L(`${flags.length} ${flags.length === 1 ? 'place' : 'places'} an examiner may read as careless, overstated or pasted from a chatbot. Each says why; the rewording is yours.`, `${flags.length} موضعًا قد يقرؤه الممتحن إهمالًا أو مبالغة أو نسخًا من روبوت محادثة. كل موضع يبيّن السبب، وإعادة الصياغة لك.`)
              : L('Nothing found: no chat leftovers, empty wording or style breaks.', 'لم أجد شيئًا: لا بقايا محادثة، ولا صياغة فارغة، ولا تغيّر في الأسلوب.')}
          </p>
        </div>
      </div>
      <div className="space-y-2">
        {GROUPS.filter(([g]) => g !== 'refs').map(([g, en, ar]) => {
          const rows = flags.map((f, i) => ({ f, key: `${g}:${i}` })).filter((x) => x.f.group === g);
          const isOpen = open.has(g);
          return (
            <div key={g} className="rounded-[14px] border border-line">
              <button type="button" onClick={() => toggle(g)} aria-expanded={isOpen} disabled={!rows.length} className="flex min-h-[48px] w-full items-center gap-2 px-3 text-start disabled:cursor-default">
                <ChevronRight size={16} className={`shrink-0 text-slate-400 transition-transform ${isOpen ? 'rotate-90' : 'rtl:rotate-180'} ${rows.length ? '' : 'opacity-0'}`} aria-hidden="true" />
                <span className="min-w-0 flex-1 text-[14px] font-semibold">{L(en, ar)}</span>
                {rows.length
                  ? <span className="shrink-0 rounded-full bg-amber-100 px-2 py-0.5 text-[12px] font-semibold text-amber-800 dark:bg-amber-900/40 dark:text-amber-200">{rows.length}</span>
                  : <Check size={16} className="shrink-0 text-emerald-700" aria-label={L('Nothing found', 'لا شيء')} />}
              </button>
              {isOpen && (
                <ul className="space-y-2 border-t border-line p-3">
                  {rows.map(({ f, key }) => (
                    <li key={key} className="space-y-1.5 rounded-[12px] bg-surface-wash p-2.5 text-[13px] leading-5">
                      <p className="font-semibold">{f.label ? `${f.label} ` : ''}{L(f.why[0], f.why[1])}</p>
                      {f.quote && <p dir="auto" className="muted line-clamp-4 [overflow-wrap:anywhere]">"{f.quote}"</p>}
                      {f.fix && !done.has(key) && (
                        <p dir="auto" className="rounded-[8px] border border-line bg-white p-2 text-[#1b1b1b] dark:bg-slate-900 dark:text-slate-100">
                          {f.fix.text === ''
                            ? <del className="text-red-700 line-through">{f.fix.find}</del>
                            : wordDiff(f.fix.find, f.fix.text).map(([op, t], i) => (op === '+' ? <ins key={i} className="text-brand-700 underline">{t}</ins> : op === '-' ? <del key={i} className="text-red-700 line-through">{t}</del> : <span key={i}>{t}</span>))}
                        </p>
                      )}
                      {done.has(key) ? (
                        <p className="flex items-center gap-1.5 font-semibold text-emerald-700"><Check size={14} aria-hidden="true" /> {L('Put in as a tracked change.', 'أُضيف كتعديل متتبَّع.')}</p>
                      ) : (
                        <div className="flex flex-wrap gap-2">
                          {(f.quote || f.section) && (
                            <button type="button" onClick={() => onShow(f.quote ? paraOf(f.quote) : '')} className="btn-soft inline-flex min-h-[36px] items-center gap-1.5 px-3 text-[13px]">
                              <PenLine size={14} aria-hidden="true" /> {L('Reword it myself', 'سأعيد صياغته بنفسي')}
                            </button>
                          )}
                          {f.fix && (
                            <button type="button" onClick={() => putFix(f, key)} className="mod-solid inline-flex min-h-[36px] items-center gap-1.5 rounded-full px-3 text-[13px] font-semibold">
                              <FilePenLine size={14} aria-hidden="true" /> {f.fix.text === '' ? L('Remove it (tracked)', 'احذفه (متتبَّع)') : L('Put this fix in (tracked)', 'أضف هذا الإصلاح (متتبَّع)')}
                            </button>
                          )}
                        </div>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          );
        })}
      </div>
      <ErrorNote error={error} />
      <p className="muted text-[12px] leading-4">{L('These are signs, not proof: good writers use some of these words too. Nothing here tries to hide AI use; it points at what to rewrite in your own words.', 'هذه علامات وليست دليلًا: الكتّاب الجيدون يستخدمون بعض هذه الكلمات أيضًا. لا شيء هنا يحاول إخفاء استخدام الذكاء الاصطناعي؛ بل يشير إلى ما يجب أن تعيد كتابته بكلماتك.')}</p>
    </section>
  );
}
