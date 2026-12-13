import { useMemo, useState } from 'react';
import { ArrowRight, BookOpen, Check, CheckCircle2, ClipboardCheck, Download, ExternalLink, FilePenLine, FileText, Image, Loader2, ListChecks, Mail, RefreshCw, Search, Send, Sparkles, Undo2 } from 'lucide-react';
import ManuscriptEditor from './ManuscriptEditor.jsx';
import { ErrorNote } from './ui.jsx';
import { getPaper, setPaper, useDoc, useEntry } from '../lib/manudoc.js';
import { DEFAULT_JOURNAL, checkCondensed, condensePrompt, paperChapters, paperPct, paperText } from '../lib/paperframe.js';
import { newDoc } from '../lib/tracked.js';
import { docFile } from '../lib/figurefiles.js';
import { saveToDevice } from '../lib/saveFile.js';
import { ask, hasKey } from '../lib/ai.js';
import { LOCAL_JOURNALS } from '../lib/localJournals.js';

// Writing the paper, on the same frame as the research. Each chapter is read
// from the research as it stands, so an edit made there is already here. Only
// a chapter longer than the journal allows gets its own shorter version.

const STYLES = ['Vancouver', 'APA', 'AMA', 'Harvard'];
const STATE = {
  same: ['Same as your research', 'كما في بحثك', 'bg-emerald-50 text-emerald-900 dark:bg-emerald-900/30 dark:text-emerald-100'],
  ready: ['Paper version ready', 'نسخة الورقة جاهزة', 'bg-emerald-50 text-emerald-900 dark:bg-emerald-900/30 dark:text-emerald-100'],
  long: ['Too long for the journal', 'أطول مما تسمح به المجلة', 'bg-amber-50 text-amber-950 dark:bg-amber-900/30 dark:text-amber-100'],
  changed: ['Research changed here', 'تغيّر البحث هنا', 'bg-amber-50 text-amber-950 dark:bg-amber-900/30 dark:text-amber-100'],
  merge: ['Folded into the introduction', 'يُدمج في المقدمة', 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-200'],
};

export function usePaperPct(projectId) {
  const doc = useDoc(projectId);
  const entry = useEntry(projectId);
  return useMemo(() => (doc ? paperPct(paperChapters(doc, entry?.paper, entry?.paper?.journal)) : null), [doc, entry?.paper]);
}

export default function PaperFrame({ project, L, onOpen, onDone }) {
  const doc = useDoc(project.id);
  const entry = useEntry(project.id);
  const paper = entry?.paper || {};
  const journal = { ...DEFAULT_JOURNAL, ...(paper.journal || {}) };
  const chapters = useMemo(() => paperChapters(doc, paper, journal), [doc, entry?.paper]); // eslint-disable-line react-hooks/exhaustive-deps
  const pct = paperPct(chapters);
  const [open, setOpen] = useState('');
  const [draft, setDraft] = useState({});
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [note, setNote] = useState({});
  const [editor, setEditor] = useState(false);
  const [focus, setFocus] = useState('');
  const [form, setForm] = useState(journal);
  const title = (project.manuscript?.analysis?.facts?.title || project.name || 'Paper').slice(0, 80);
  const total = chapters.filter((c) => c.kind !== 'literature' && c.kind !== 'abstract').reduce((n, c) => n + c.paperWords, 0);

  if (!doc) return null;

  const saveJournal = (j) => setPaper(project.id, (p) => ({ ...p, journal: { ...journal, ...j } }));
  const keep = (c, text) => setPaper(project.id, (p) => ({ ...p, chapters: { ...(p.chapters || {}), [c.key]: { text, from: c.from, at: Date.now() } } }));
  const drop = (c) => setPaper(project.id, (p) => { const rest = { ...(p.chapters || {}) }; delete rest[c.key]; return { ...p, chapters: rest }; });

  const condense = async (c) => {
    setBusy(c.key); setError(''); setNote((n) => ({ ...n, [c.key]: '' }));
    try {
      const reply = await ask(condensePrompt(c.text, c.kind, c.target, title));
      const { text, problems } = checkCondensed(c.text, reply, c.kind);
      if (problems.length) {
        setDraft((d) => ({ ...d, [c.key]: text }));
        setNote((n) => ({ ...n, [c.key]: problemNote(problems, L) }));
      } else {
        keep(c, text);
        setDraft((d) => ({ ...d, [c.key]: undefined }));
      }
    } catch (e) { setError(e.message || String(e)); }
    setBusy('');
  };

  const download = async () => {
    setBusy('download'); setError('');
    try {
      const pdoc = newDoc(paperText(doc, getPaper(project.id) || {}), { lines: true });
      await saveToDevice(await docFile(project.id, pdoc, { clean: true, title }), `${title} paper.docx`);
    } catch (e) { setError(e.message || String(e)); }
    setBusy('');
  };

  const guideSearch = `https://www.google.com/search?q=${encodeURIComponent(`${journal.name || 'journal'} instructions for authors`)}`;
  const local = LOCAL_JOURNALS.find((j) => j.name.toLowerCase() === String(journal.name).trim().toLowerCase());

  return (
    <div className="space-y-3">
      <section className="rounded-[20px] border border-line bg-card p-4 shadow-card">
        <div className="flex items-start gap-3">
          <span className="mod-soft grid h-11 w-11 shrink-0 place-items-center rounded-[14px]"><FileText size={22} aria-hidden="true" /></span>
          <div className="min-w-0 flex-1">
            <p className="muted text-[12px] font-semibold uppercase tracking-wide">{L('Your paper, from your research', 'ورقتك، من بحثك')}</p>
            <p className="text-[15px] font-semibold leading-6 [overflow-wrap:anywhere]" dir="auto">{title}</p>
            <p className="muted text-[13px] leading-5">
              {L(`${total.toLocaleString()} of ${Number(journal.words).toLocaleString()} words · ${pct}% ready`, `${total.toLocaleString()} من ${Number(journal.words).toLocaleString()} كلمة · جاهزة ${pct}%`)}
            </p>
          </div>
        </div>
        <p className="mt-3 text-[14px] leading-6">
          {L('The paper uses the same chapters as your research. A fix you make in the research is already in the paper. Only a chapter longer than the journal allows needs its own shorter version.',
            'تستخدم الورقة فصول بحثك نفسها. أي تصحيح في البحث موجود في الورقة تلقائيًا. فقط الفصل الأطول مما تسمح به المجلة يحتاج نسخة أقصر.')}
        </p>
        <div className="mt-3 h-2 overflow-hidden rounded-full bg-surface-wash"><div className="mod-solid h-full" style={{ width: `${pct}%` }} /></div>
        <div className="mt-3 grid grid-cols-2 gap-2">
          <button type="button" onClick={download} disabled={busy === 'download'} className="mod-solid inline-flex min-h-[48px] items-center justify-center gap-2 rounded-[14px] px-3 text-[14px] font-semibold disabled:opacity-50">
            {busy === 'download' ? <Loader2 size={18} className="animate-spin" aria-hidden="true" /> : <Download size={18} aria-hidden="true" />} {L('Download the paper', 'نزّل الورقة')}
          </button>
          <button type="button" onClick={() => { setFocus(''); setEditor(true); }} className="btn-soft inline-flex min-h-[48px] items-center justify-center gap-2 px-3 text-[14px]">
            <FilePenLine size={18} aria-hidden="true" /> {L('Edit the research', 'عدّل البحث')}
          </button>
        </div>
      </section>

      <ErrorNote error={error} />

      <section className="rounded-[20px] border border-line bg-card p-4 shadow-card">
        <h3 className="text-[16px] font-bold leading-6">{L('Your journal', 'مجلتك')}</h3>
        <p className="muted text-[13px] leading-5">{L('Its limits set how long each chapter of the paper may be.', 'حدودها تحدد طول كل فصل في الورقة.')}</p>
        <div className="mt-3 grid grid-cols-2 gap-2">
          <label className="col-span-2 text-[13px] font-semibold">{L('Journal name', 'اسم المجلة')}
            <input list="paper-journals" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder={L('Not chosen yet', 'لم تُختر بعد')}
              className="input mt-1 w-full" dir="auto" />
            <datalist id="paper-journals">{LOCAL_JOURNALS.map((j) => <option key={j.id} value={j.name} />)}</datalist>
          </label>
          <label className="text-[13px] font-semibold">{L('Word limit', 'حد الكلمات')}
            <input type="number" min="1000" step="100" value={form.words} onChange={(e) => setForm({ ...form, words: e.target.value })} className="input mt-1 w-full" />
          </label>
          <label className="text-[13px] font-semibold">{L('Abstract words', 'كلمات الملخص')}
            <input type="number" min="100" step="10" value={form.abstractWords} onChange={(e) => setForm({ ...form, abstractWords: e.target.value })} className="input mt-1 w-full" />
          </label>
          <label className="col-span-2 text-[13px] font-semibold">{L('Reference style', 'نمط المراجع')}
            <select value={form.refStyle} onChange={(e) => setForm({ ...form, refStyle: e.target.value })} className="input mt-1 w-full">
              {STYLES.map((s) => <option key={s}>{s}</option>)}
            </select>
          </label>
        </div>
        <div className="mt-3 flex flex-wrap gap-2">
          <button type="button" onClick={() => saveJournal({ ...form, words: Number(form.words) || DEFAULT_JOURNAL.words, abstractWords: Number(form.abstractWords) || DEFAULT_JOURNAL.abstractWords })}
            className="mod-soft inline-flex min-h-[44px] items-center gap-2 rounded-full px-4 text-[14px] font-semibold">
            <Check size={16} aria-hidden="true" /> {L('Save the journal', 'احفظ المجلة')}
          </button>
          <button type="button" onClick={() => onOpen('/publishing?tab=journals')} className="btn-soft inline-flex min-h-[44px] items-center gap-2 px-3 text-[14px]">
            <Search size={16} aria-hidden="true" /> {L('Find a journal', 'ابحث عن مجلة')}
          </button>
          {journal.name && (
            <a href={local?.url || guideSearch} target="_blank" rel="noreferrer" className="btn-soft inline-flex min-h-[44px] items-center gap-2 px-3 text-[14px]">
              <BookOpen size={16} aria-hidden="true" /> {L("The journal's author guide", 'دليل المؤلفين للمجلة')} <ExternalLink size={14} aria-hidden="true" />
            </a>
          )}
          <button type="button" onClick={() => onOpen('/publishing?tab=manuscript')} className="btn-soft inline-flex min-h-[44px] items-center gap-2 px-3 text-[14px]">
            <ClipboardCheck size={16} aria-hidden="true" /> {L('Check against the guide', 'افحص مقابل الدليل')}
          </button>
        </div>
      </section>

      <section className="space-y-2">
        <h3 className="px-1 text-[16px] font-bold leading-6">{L('The paper, chapter by chapter', 'الورقة، فصلًا فصلًا')}</h3>
        {chapters.map((c) => {
          const [en, ar, tone] = STATE[c.state];
          const isOpen = open === c.key;
          const text = draft[c.key] ?? c.saved?.text ?? '';
          return (
            <article key={c.key} className="rounded-[18px] border border-line bg-card shadow-card">
              <button type="button" onClick={() => setOpen(isOpen ? '' : c.key)} aria-expanded={isOpen} className="flex min-h-[56px] w-full items-center gap-3 px-4 py-2.5 text-start">
                {['same', 'ready', 'merge'].includes(c.state)
                  ? <CheckCircle2 size={20} className="shrink-0 text-emerald-600" aria-hidden="true" />
                  : <RefreshCw size={20} className="shrink-0 text-amber-600" aria-hidden="true" />}
                <span className="min-w-0 flex-1">
                  <span className="block text-[15px] font-semibold leading-6" dir="auto">{c.title}</span>
                  <span className="muted block text-[12px] leading-5">
                    {c.kind === 'literature' ? L(`${c.words} words in the research`, `${c.words} كلمة في البحث`)
                      : L(`${c.paperWords} words · about ${c.target} for the journal`, `${c.paperWords} كلمة · نحو ${c.target} للمجلة`)}
                  </span>
                </span>
                <span className={`shrink-0 rounded-full px-2.5 py-1 text-[12px] font-semibold ${tone}`}>{L(en, ar)}</span>
              </button>
              {isOpen && (
                <div className="space-y-3 border-t border-line px-4 py-3">
                  {c.state === 'same' && (
                    <p className="text-[14px] leading-6">{L('This chapter fits the journal as it is. Edit it in the research, and the paper follows.', 'هذا الفصل مناسب للمجلة كما هو. عدّله في البحث وتتبعه الورقة.')}</p>
                  )}
                  {c.state === 'merge' && (
                    <p className="text-[14px] leading-6">{L('A journal paper has no separate literature review. Keep the few studies that matter in your introduction.', 'لا تحتوي ورقة المجلة على مراجعة أدبيات منفصلة. أبقِ الدراسات المهمة القليلة في مقدمتك.')}</p>
                  )}
                  {c.state === 'long' && c.saved?.text && (
                    <p className="rounded-[12px] bg-amber-50 px-3 py-2 text-[13px] leading-5 text-amber-950 dark:bg-amber-900/30 dark:text-amber-100">
                      {L(`The paper version is still ${c.paperWords} words; the journal leaves room for about ${c.target}. Shorten it a little more.`, `نسخة الورقة ما زالت ${c.paperWords} كلمة، والمجلة تتسع لنحو ${c.target}. اختصرها أكثر قليلًا.`)}
                    </p>
                  )}
                  {c.state === 'long' && !text && (
                    <p className="text-[14px] leading-6">{L(`The research has ${c.words} words here; the journal leaves room for about ${c.target}. Make a shorter version for the paper. The research stays as it is.`, `في البحث ${c.words} كلمة هنا، والمجلة تتسع لنحو ${c.target}. اصنع نسخة أقصر للورقة، ويبقى البحث كما هو.`)}</p>
                  )}
                  {c.state === 'changed' && (
                    <p className="rounded-[12px] bg-amber-50 px-3 py-2 text-[13px] leading-5 text-amber-950 dark:bg-amber-900/30 dark:text-amber-100">
                      {L('You changed this chapter in the research after the paper version was made. Update the paper version, or keep it as it is.', 'غيّرت هذا الفصل في البحث بعد صنع نسخة الورقة. حدّث نسخة الورقة أو أبقها كما هي.')}
                    </p>
                  )}
                  {note[c.key] && <p className="rounded-[12px] bg-amber-50 px-3 py-2 text-[13px] leading-5 text-amber-950 dark:bg-amber-900/30 dark:text-amber-100">{note[c.key]}</p>}
                  {(text || c.state === 'ready' || c.state === 'changed' || draft[c.key] !== undefined) && (
                    <textarea value={text} onChange={(e) => setDraft((d) => ({ ...d, [c.key]: e.target.value }))} rows={10} dir="auto"
                      aria-label={L('Paper version', 'نسخة الورقة')} className="input w-full text-[14px] leading-6" />
                  )}
                  <div className="flex flex-wrap gap-2">
                    {['long', 'changed'].includes(c.state) && (
                      <button type="button" disabled={busy === c.key || !hasKey()} onClick={() => condense(c)} className="mod-solid inline-flex min-h-[44px] items-center gap-2 rounded-full px-4 text-[14px] font-semibold disabled:opacity-50">
                        {busy === c.key ? <Loader2 size={16} className="animate-spin" aria-hidden="true" /> : <Sparkles size={16} aria-hidden="true" />}
                        {c.state === 'changed' ? L('Update it from the research with AI', 'حدّثها من البحث بالذكاء الاصطناعي') : L('Make the paper version with AI', 'اصنع نسخة الورقة بالذكاء الاصطناعي')}
                      </button>
                    )}
                    {c.state === 'long' && !c.saved?.text && draft[c.key] === undefined && (
                      <button type="button" onClick={() => setDraft((d) => ({ ...d, [c.key]: c.text.split('\n').slice(1).join('\n') }))} className="btn-soft inline-flex min-h-[44px] items-center gap-2 px-3 text-[14px]">
                        <FilePenLine size={16} aria-hidden="true" /> {L('Shorten it myself', 'اختصره بنفسي')}
                      </button>
                    )}
                    {draft[c.key] !== undefined && (
                      <button type="button" onClick={() => { keep(c, draft[c.key]); setDraft((d) => ({ ...d, [c.key]: undefined })); setNote((n) => ({ ...n, [c.key]: '' })); }}
                        className="mod-soft inline-flex min-h-[44px] items-center gap-2 rounded-full px-4 text-[14px] font-semibold">
                        <Check size={16} aria-hidden="true" /> {L('Keep this paper version', 'احفظ نسخة الورقة هذه')}
                      </button>
                    )}
                    {c.state === 'changed' && draft[c.key] === undefined && (
                      <button type="button" onClick={() => keep(c, c.saved.text)} className="btn-soft inline-flex min-h-[44px] items-center gap-2 px-3 text-[14px]">
                        <Check size={16} aria-hidden="true" /> {L('Keep it as it is', 'أبقها كما هي')}
                      </button>
                    )}
                    {c.saved?.text && (
                      <button type="button" onClick={() => { drop(c); setDraft((d) => ({ ...d, [c.key]: undefined })); }} className="btn-ghost inline-flex min-h-[44px] items-center gap-2 px-3 text-[14px]">
                        <Undo2 size={16} aria-hidden="true" /> {L('Use the research text', 'استخدم نص البحث')}
                      </button>
                    )}
                    {['same', 'merge'].includes(c.state) && (
                      <button type="button" onClick={() => { setFocus(c.first); setEditor(true); }} className="btn-soft inline-flex min-h-[44px] items-center gap-2 px-3 text-[14px]">
                        <FilePenLine size={16} aria-hidden="true" /> {L('Edit it in the research', 'عدّله في البحث')}
                      </button>
                    )}
                  </div>
                  {!hasKey() && ['long', 'changed'].includes(c.state) && (
                    <p className="muted text-[12px] leading-5">{L('Add an AI key in Settings to make the shorter version with AI.', 'أضف مفتاح ذكاء اصطناعي في الإعدادات لصنع النسخة الأقصر.')}</p>
                  )}
                </div>
              )}
            </article>
          );
        })}
      </section>

      <section className="rounded-[20px] border border-line bg-card p-4 shadow-card">
        <h3 className="text-[16px] font-bold leading-6">{L('More for the paper', 'المزيد للورقة')}</h3>
        <div className="mt-2 grid gap-2 sm:grid-cols-2">
          {[
            ['/publishing?tab=manuscript', Mail, 'Cover letter and title options', 'خطاب التقديم وخيارات العنوان'],
            ['/figures?tab=abstract', Image, 'Graphical abstract', 'الملخص المصوّر'],
            ['/learn?tab=checklists', ListChecks, 'Reporting checklist (CONSORT, STROBE…)', 'قائمة الإبلاغ (CONSORT وSTROBE…)'],
            ['/publishing?tab=tracker', Send, 'Track your submission', 'تابع تقديمك'],
          ].map(([to, Icon, en, ar]) => (
            <button key={to} type="button" onClick={() => onOpen(to)} className="btn-soft inline-flex min-h-[48px] items-center gap-2 px-3 text-start text-[14px]">
              <Icon size={18} className="shrink-0" aria-hidden="true" /> <span className="min-w-0 flex-1">{L(en, ar)}</span> <ArrowRight size={14} className="flip-rtl shrink-0" aria-hidden="true" />
            </button>
          ))}
        </div>
      </section>

      {onDone && (
        <button type="button" onClick={onDone} className="mod-solid inline-flex min-h-[52px] w-full items-center justify-center gap-2 rounded-[16px] px-4 text-[15px] font-semibold">
          {L('My paper is ready: go to publishing', 'ورقتي جاهزة: انتقل إلى النشر')} <ArrowRight size={18} className="flip-rtl" aria-hidden="true" />
        </button>
      )}

      <ManuscriptEditor open={editor} onClose={() => setEditor(false)} project={project} focusId={focus} L={L} />
    </div>
  );
}

function problemNote(problems, L) {
  const parts = problems.map((p) => {
    if (p === 'too-short') return L('it came back too short', 'جاءت قصيرة جدًا');
    if (p.startsWith('numbers:')) return L(`it has numbers your research does not (${p.slice(8)})`, `فيها أرقام ليست في بحثك (${p.slice(8)})`);
    if (p.startsWith('lost-numbers:')) return L(`it left out results from your research (${p.slice(13)})`, `حذفت نتائج من بحثك (${p.slice(13)})`);
    if (p.startsWith('lost-citations:')) return L(`it left out citations (${p.slice(15)})`, `حذفت استشهادات (${p.slice(15)})`);
    if (p.startsWith('lost-figures:')) return L(`it left out figure ${p.slice(13)}`, `حذفت الشكل ${p.slice(13)}`);
    if (p.startsWith('citations:')) return L(`it has citations your research does not (${p.slice(10)})`, `فيها استشهادات ليست في بحثك (${p.slice(10)})`);
    return p;
  });
  return L(`Not kept yet: ${parts.join('; ')}. Read it, fix it, then keep it.`, `لم تُحفظ بعد: ${parts.join('؛ ')}. اقرأها وصحّحها ثم احفظها.`);
}
