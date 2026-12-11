import { useEffect, useMemo, useRef, useState } from 'react';
import { Check, Download, FileText, ListFilter, Pencil, Search, X } from 'lucide-react';
import { Sheet } from './ui.jsx';
import { useStore } from '../lib/store.js';
import { accept, changeCount, changed, docText, editPara, isHeading, paraDiff, reject } from '../lib/tracked.js';
import { getDoc, saveDoc, useDoc } from '../lib/manudoc.js';
import { trackedDocx } from '../lib/docx.js';
import { saveToDevice } from '../lib/saveFile.js';

/**
 * The paper, editable, with tracked changes. Every fix the app puts in, and
 * every edit typed here, shows as an insertion (green, underlined) or a
 * deletion (red, struck through) until it is accepted or rejected. Saved on
 * the device and, when signed in, in the account.
 */
export default function ManuscriptEditor({ open, onClose, project, focusId, L }) {
  const stored = useDoc(project.id);
  const [account] = useStore('account', null);
  const doc = useMemo(() => stored || (open ? getDoc(project.id, project.manuscript?.name) : null), [stored, open, project.id, project.manuscript?.name]);
  const [onlyChanges, setOnlyChanges] = useState(false);
  const [find, setFind] = useState('');
  const [editing, setEditing] = useState(null);
  const [draft, setDraft] = useState('');
  const list = useRef(null);
  const n = doc ? changeCount(doc) : 0;

  const save = (next) => saveDoc(project.id, next);

  useEffect(() => {
    if (!open || !focusId) return;
    const t = setTimeout(() => list.current?.querySelector(`[data-id="${focusId}"]`)?.scrollIntoView({ block: 'center', behavior: 'smooth' }), 150);
    return () => clearTimeout(t);
  }, [open, focusId]);

  const shown = useMemo(() => {
    if (!doc) return [];
    const q = find.trim().toLowerCase();
    return doc.paras.filter((p) => (!onlyChanges || changed(p))
      && (!q || (p.t ?? p.o).toLowerCase().includes(q) || p.o.toLowerCase().includes(q)));
  }, [doc, onlyChanges, find]);

  const download = (clean) => {
    const name = (project.manuscript?.name || project.name || 'paper').replace(/\.(pdf|docx|txt|md)$/i, '');
    const paras = doc.paras
      .filter((p) => (clean ? (p.t ?? p.o) !== '' : true))
      .map((p) => {
        const now = p.t ?? p.o;
        if (clean) return { ops: [['=', now]], heading: isHeading(now) };
        return { ops: paraDiff(p), heading: isHeading(now || p.o), by: changed(p) ? p.by : '', inserted: p.o === '' && changed(p), deleted: p.t === '' && changed(p) };
      });
    saveToDevice(trackedDocx(paras, { title: name, author: 'Easy Research Assistant' }), `${name} ${clean ? 'clean' : 'tracked changes'}.docx`);
  };

  const [at, setAt] = useState(-1);
  const nextChange = () => {
    const ids = doc.paras.filter(changed).map((p) => p.id);
    if (!ids.length) return;
    const k = (at + 1) % ids.length;
    setAt(k);
    const el = list.current?.querySelector(`[data-id="${ids[k]}"]`);
    el?.scrollIntoView({ block: 'center', behavior: 'smooth' });
    el?.animate?.([{ outline: '3px solid rgb(251 191 36)' }, { outline: '3px solid transparent' }], { duration: 1200 });
  };

  const startEdit = (p) => { setEditing(p.id); setDraft(p.t ?? p.o); };
  const finishEdit = (p) => {
    if (draft !== (p.t ?? p.o)) save(editPara(doc, p.id, draft, { by: account?.name || 'You', why: L('Your edit', 'تعديلك') }));
    setEditing(null);
  };

  const footer = doc && (
    <div className="flex flex-wrap items-center gap-2">
      <p className="muted min-w-0 flex-1 text-[12px] leading-4">
        {account ? L('Saved on this device and in your account.', 'محفوظ على هذا الجهاز وفي حسابك.') : L('Saved on this device. Sign in to keep it in your account too.', 'محفوظ على هذا الجهاز. سجّل الدخول لحفظه في حسابك أيضًا.')}
      </p>
      <button type="button" onClick={() => download(false)} className="mod-solid inline-flex min-h-[44px] items-center gap-2 rounded-full px-4 text-[14px] font-semibold">
        <Download size={16} aria-hidden="true" /> {L('Word with tracked changes', 'Word مع التعديلات المتتبَّعة')}
      </button>
      <button type="button" onClick={() => download(true)} className="btn-soft min-h-[44px] px-3 text-[14px]">
        <FileText size={16} aria-hidden="true" /> {L('Clean copy', 'نسخة نظيفة')}
      </button>
    </div>
  );

  return (
    <Sheet open={open} onClose={onClose} size="full" title={L('Your document', 'مستندك')} footer={footer}>
      {!doc ? (
        <p className="text-[14px]">{L('Upload the paper again to edit it here. The text was not kept on this device.', 'ارفع الورقة مرة أخرى لتعدّلها هنا. لم يُحفظ النص على هذا الجهاز.')}</p>
      ) : (
        <div className="mx-auto max-w-3xl space-y-3">
          <div className="sticky -top-4 z-10 -mx-4 space-y-2 border-b border-line bg-paper/95 px-4 pb-3 pt-1 backdrop-blur">
            <div className="flex flex-wrap items-center gap-2">
              <p className="text-[14px] font-semibold">
                {n ? L(`${n} tracked ${n === 1 ? 'change' : 'changes'}`, `${n} تعديلات متتبَّعة`) : L('No changes waiting', 'لا تعديلات منتظرة')}
              </p>
              <span className="flex-1" />
              {n > 0 && (
                <>
                  <button type="button" onClick={nextChange} className="btn-soft min-h-[38px] px-3 text-[13px]">{L('Next change', 'التعديل التالي')}</button>
                  <button type="button" onClick={() => save(accept(doc))} className="btn-soft min-h-[38px] px-3 text-[13px]"><Check size={15} aria-hidden="true" /> {L('Accept all', 'اقبل الكل')}</button>
                  <button type="button" onClick={() => save(reject(doc))} className="btn-ghost min-h-[38px] px-3 text-[13px]"><X size={15} aria-hidden="true" /> {L('Reject all', 'ارفض الكل')}</button>
                </>
              )}
            </div>
            <div className="flex gap-2">
              <label className="relative min-w-0 flex-1">
                <Search size={15} className="pointer-events-none absolute start-3 top-1/2 -translate-y-1/2 text-slate-400" aria-hidden="true" />
                <input value={find} onChange={(e) => setFind(e.target.value)} placeholder={L('Find in the document', 'ابحث في المستند')} className="input min-h-[40px] w-full ps-9 text-[14px]" dir="auto" />
              </label>
              <button type="button" aria-pressed={onlyChanges} onClick={() => setOnlyChanges((v) => !v)}
                className={`chip shrink-0 !min-h-[40px] ${onlyChanges ? 'chip-on' : ''}`}>
                <ListFilter size={15} aria-hidden="true" /> {L('Changes only', 'التعديلات فقط')}
              </button>
            </div>
            <p className="muted text-[12px] leading-4">{L('Tap a paragraph to edit it. Your edits are tracked too.', 'اضغط على فقرة لتعديلها. تعديلاتك تُتتبَّع أيضًا.')}</p>
          </div>

          <div ref={list} className="space-y-1">
            {shown.map((p) => {
              const now = p.t ?? p.o;
              const heading = isHeading(now || p.o);
              const isChanged = changed(p);
              if (editing === p.id) {
                return (
                  <div key={p.id} data-id={p.id} className="space-y-2 rounded-[14px] border border-brand-300 p-2">
                    <textarea autoFocus value={draft} onChange={(e) => setDraft(e.target.value)} dir="auto"
                      rows={Math.min(14, Math.max(3, Math.ceil(draft.length / 80)))} className="input w-full text-[15px] leading-6" />
                    <div className="flex gap-2">
                      <button type="button" onClick={() => finishEdit(p)} className="btn-primary min-h-[40px] px-4 text-[14px]"><Check size={15} aria-hidden="true" /> {L('Done', 'تم')}</button>
                      <button type="button" onClick={() => setEditing(null)} className="btn-ghost min-h-[40px] px-3 text-[14px]">{L('Cancel', 'إلغاء')}</button>
                    </div>
                  </div>
                );
              }
              return (
                <div key={p.id} data-id={p.id}
                  className={`group relative rounded-[12px] px-2 py-1.5 ${isChanged ? 'border-s-4 border-amber-400 bg-amber-50/50 dark:bg-amber-900/10' : 'hover:bg-surface-wash'} ${p.id === focusId ? 'ring-2 ring-brand-300' : ''}`}>
                  <button type="button" onClick={() => startEdit(p)} className={`block w-full text-start ${heading ? 'pt-2 text-[16px] font-semibold' : 'text-[15px] leading-7'}`} dir="auto">
                    {paraDiff(p).map(([op, text], i) => (
                      op === '+' ? <ins key={i} className="bg-emerald-100 text-emerald-900 underline decoration-emerald-600 dark:bg-emerald-900/40 dark:text-emerald-100">{text}</ins>
                        : op === '-' ? <del key={i} className="text-red-600 decoration-red-600">{text}</del>
                          : <span key={i}>{text}</span>
                    ))}
                    {!now && !p.o && <span className="muted">…</span>}
                  </button>
                  {isChanged && (
                    <div className="mt-1 flex flex-wrap items-center gap-2 text-[12px]">
                      <span className="muted min-w-0 flex-1 truncate">{[p.by, p.why].filter(Boolean).join(' · ')}</span>
                      <button type="button" onClick={() => save(accept(doc, p.id))} className="inline-flex min-h-[32px] items-center gap-1 rounded-full bg-emerald-600 px-3 font-semibold text-white"><Check size={14} aria-hidden="true" /> {L('Accept', 'اقبل')}</button>
                      <button type="button" onClick={() => save(reject(doc, p.id))} className="inline-flex min-h-[32px] items-center gap-1 rounded-full border border-line px-3 font-semibold"><X size={14} aria-hidden="true" /> {L('Reject', 'ارفض')}</button>
                    </div>
                  )}
                  {!isChanged && <Pencil size={14} className="absolute end-2 top-2 hidden text-slate-400 group-hover:block" aria-hidden="true" />}
                </div>
              );
            })}
            {!shown.length && <p className="muted p-4 text-center text-[14px]">{onlyChanges ? L('No changes yet. Use Fix on any item to put it in.', 'لا تعديلات بعد. استخدم «أصلح» على أي بند لإضافته.') : L('Nothing matches.', 'لا شيء يطابق.')}</p>}
          </div>
          <p className="muted pt-2 text-center text-[12px]">{L(`${docText(doc).split(/\s+/).filter(Boolean).length.toLocaleString()} words`, `${docText(doc).split(/\s+/).filter(Boolean).length.toLocaleString()} كلمة`)}</p>
        </div>
      )}
    </Sheet>
  );
}
