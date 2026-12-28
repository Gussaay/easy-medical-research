import { useMemo, useState } from 'react';
import { FileDown, FileUp, GitCompareArrows, Loader2 } from 'lucide-react';
import { compareVersions, readVersionText, sectionWordDiff, versionKey } from '../lib/versionComparison.js';
import { saveToDevice } from '../lib/saveFile.js';

const MAX_COMPARE_BYTES = 20 * 1024 * 1024;
const MAX_EXTERNAL_CHARS = 1_000_000;
const currentId = 'current';
const externalId = 'external';
const when = (d) => new Date(d.at).toLocaleString(undefined, { dateStyle: 'short', timeStyle: 'short' });

/** Two read-only text versions. The active project and its Word source are never changed. */
export default function VersionComparison({ drafts = [], current = '', initial, title, L }) {
  const [external, setExternal] = useState(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const versions = useMemo(() => [
    { id: currentId, label: L('Current manuscript', 'المخطوطة الحالية'), text: current },
    ...drafts.map((d, i) => ({ id: versionKey(d, i), label: `${d.stage} · ${when(d)}`, text: d.text || '' })),
    ...(external ? [{ id: externalId, ...external }] : []),
  ], [current, drafts, external]); // language fixed in this app
  const [old, setOld] = useState(initial || (drafts.length ? versionKey(drafts.at(-1), drafts.length - 1) : currentId));
  const [next, setNext] = useState(currentId);
  const [selected, setSelected] = useState('');
  const [showAll, setShowAll] = useState(false);
  const [view, setView] = useState('marked');
  const older = versions.find(v => v.id === old) || versions[0];
  const newer = versions.find(v => v.id === next) || versions[0];
  const result = useMemo(() => compareVersions(older.text, newer.text), [older.text, newer.text]);
  const shown = showAll ? result.sections : result.sections.filter(s => s.status !== 'same');
  const section = shown.find(s => s.key === selected) || shown[0];
  const diff = useMemo(() => section ? sectionWordDiff(section.before, section.after) : null, [section]);
  const label = (s) => s.title || L('Front matter / unrecognised headings', 'المقدمة والعناوين غير المعروفة');
  const status = (s) => ({ same: L('Unchanged','دون تغيير'), changed: L('Edited','معدّل'), added: L('Added','مضاف'), removed: L('Removed','محذوف') })[s.status];
  const statusStyle = (s) => ({ same:'text-slate-600 bg-slate-100', changed:'text-brand-800 bg-brand-100', added:'text-emerald-800 bg-emerald-100', removed:'text-red-800 bg-red-100' })[s.status];
  const importFile = async (file) => {
    if (!file) return;
    setBusy(true); setMessage('');
    try {
      if (!/\.(docx|txt|md)$/i.test(file.name)) throw new Error(L('Choose a DOCX, TXT or MD file.','اختر ملف DOCX أو TXT أو MD.'));
      if (file.size > MAX_COMPARE_BYTES) throw new Error(L('This comparison accepts files up to 20 MB.','هذه المقارنة تقبل ملفات حتى 20 ميغابايت.'));
      const text = await readVersionText(file);
      if (!text.trim()) throw new Error(L('No readable text was found.','لم يتم العثور على نص قابل للقراءة.'));
      if (text.length > MAX_EXTERNAL_CHARS) throw new Error(L('This text is too long for one comparison. Compare individual sections instead.','النص طويل جداً للمقارنة دفعة واحدة. قارن الأقسام كل على حدة.'));
      setExternal({ label: `${L('Local file','ملف محلي')}: ${file.name}`, text });
      setOld(currentId); setNext(externalId); setSelected('');
      setMessage(L('File loaded for comparison only. Your project and saved Word file are unchanged.','تم تحميل الملف للمقارنة فقط. بقي مشروعك وملف Word المحفوظ كما هما.'));
    } catch (e) { setMessage(e.message || String(e)); } finally { setBusy(false); }
  };
  const exportText = async (version) => {
    try { setMessage(await saveToDevice(new Blob([version.text], { type:'text/plain;charset=utf-8' }), `${(title || 'paper').slice(0,50)} ${version.id === older.id ? 'before' : 'after'}.txt`, { offer:false })); }
    catch (e) { setMessage(e.message || String(e)); }
  };
  return <section className="space-y-3" data-testid="version-comparison">
    <div className="rounded-[14px] border border-line p-3 space-y-2">
      <h3 className="font-semibold flex items-center gap-2"><GitCompareArrows size={18} aria-hidden="true"/>{L('Compare two versions','قارن نسختين')}</h3>
      <p className="muted text-[13px] leading-5">{L('Compare the text as it reads now, including pending edits, with a saved draft or an external Word revision. This is a read-only text comparison, not a comparison of formatting, charts, comments or embedded images. No file is uploaded.','قارن النص الحالي بما فيه التعديلات المعلّقة مع مسودة محفوظة أو نسخة Word خارجية. المقارنة للنص فقط وليست للتنسيق أو الرسوم أو التعليقات أو الصور المضمنة. لا يتم رفع ملف.')}</p>
      <div className="grid gap-2 sm:grid-cols-2">
        {[['Before', 'قبل', older.id, setOld], ['After','بعد',newer.id,setNext]].map(([en, ar, value, set]) => <label key={en} className="min-w-0 space-y-1">
          <span className="block text-[13px] font-semibold">{L(en, ar)}</span>
          <select className="input w-full text-[13px]" value={value} aria-label={L(en,ar)} onChange={e=>{set(e.target.value);setSelected('');}}>
            {versions.map(v=><option key={v.id} value={v.id}>{v.label}</option>)}
          </select>
        </label>)}
      </div>
      <div className="flex flex-wrap gap-2">
        <label className={`btn-soft cursor-pointer inline-flex items-center gap-2 px-3 min-h-[42px] text-[13px] ${busy?'opacity-60':''}`}>
          {busy?<Loader2 size={15} className="animate-spin"/>:<FileUp size={15}/>} {L('Compare a Word or text file','قارن ملف Word أو نص')}
          <input type="file" className="sr-only" accept=".docx,.txt,.md" disabled={busy} aria-label={L('Choose comparison file','اختر ملف المقارنة')} onChange={e=>{importFile(e.target.files?.[0]);e.target.value='';}}/>
        </label>
        <button className="btn-soft min-h-[42px] px-3 text-[13px]" onClick={()=>{setOld(newer.id);setNext(older.id);setSelected('');}}>{L('Swap versions','بدّل النسختين')}</button>
        <button className="btn-soft min-h-[42px] px-3 text-[13px]" onClick={()=>exportText(older)}><FileDown size={14}/>{L('Before (.txt)','قبل (.txt)')}</button>
        <button className="btn-soft min-h-[42px] px-3 text-[13px]" onClick={()=>exportText(newer)}><FileDown size={14}/>{L('After (.txt)','بعد (.txt)')}</button>
      </div>
      {message && <p role="status" className="text-[13px]">{message}</p>}
    </div>
    {older.id===newer.id ? <p className="rounded-[12px] bg-surface-wash p-3 text-[14px]">{L('Choose different versions to see their changes. Save a draft now to compare with future edits, or choose a local file.','اختر نسختين مختلفتين لمعرفة التغييرات. احفظ مسودة الآن لمقارنتها بالتعديلات المستقبلية أو اختر ملفاً محلياً.')}</p> : <>
      <div className="grid grid-cols-3 gap-2 text-center">
        {[[result.beforeWords,L('Before: words','قبل: كلمات')],[result.afterWords,L('After: words','بعد: كلمات')],[result.changed,L('Changed sections','أقسام تغيرت')]].map(([n,caption])=><div className="rounded-[12px] bg-surface-wash p-2" key={caption}><p className="text-xl font-bold tabular-nums">{n.toLocaleString()}</p><p className="muted text-xs">{caption}</p></div>)}
      </div>
      {result.orderChanged && <p role="status" className="rounded-[12px] bg-amber-100 text-amber-900 p-2.5 text-[13px]">{L('The order of the matched sections changed.','تغير ترتيب الأقسام المطابقة.')}</p>}
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-[15px] font-semibold">{L('Section overview','نظرة عامة على الأقسام')}</h3>
        <label className="text-[13px] flex items-center gap-1.5"><input type="checkbox" checked={showAll} onChange={e=>{setShowAll(e.target.checked);setSelected('');}}/>{L('Show unchanged','أظهر غير المعدّل')}</label>
      </div>
      {!shown.length ? <p className="rounded-[12px] bg-emerald-50 text-emerald-800 p-3 text-[14px]">{L('No section text differences found. Formatting is not compared.','لم تُكتشف فروق نصية. لا تتم مقارنة التنسيق.')}</p> : <div className="grid gap-3 lg:grid-cols-[minmax(220px,1fr)_minmax(0,2fr)]">
        <nav aria-label={L('Sections to compare','الأقسام للمقارنة')} className="max-h-60 lg:max-h-[50vh] overflow-auto rounded-[12px] border border-line divide-y divide-line">
          {shown.map(s=><button key={s.key} type="button" aria-pressed={s.key===section?.key} onClick={()=>setSelected(s.key)} className={`text-start w-full min-w-0 p-2.5 text-[13px] ${s.key===section?.key?'bg-brand-100 text-brand-900':''}`}>
            <span dir="auto" className="block font-semibold break-words">{label(s)}</span>
            <span className="flex gap-2 items-center mt-1 flex-wrap"><span className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${statusStyle(s)}`}>{status(s)}</span><span className="muted">{s.beforeWords} → {s.afterWords} {L('words','كلمة')}</span></span>
          </button>)}
        </nav>
        {section && diff && <div className="min-w-0 rounded-[12px] border border-line p-3 space-y-2">
          <p className="font-semibold text-[15px]" dir="auto">{label(section)}</p>
          <p className="text-[13px]" aria-live="polite"><span className="font-semibold text-emerald-700 dark:text-emerald-300">+{diff.added}</span> / <span className="font-semibold text-red-700 dark:text-red-300">−{diff.removed}</span> {L('words','كلمة')}{diff.coarse && <span className="muted"> · {L('Large-block comparison','مقارنة مقاطع طويلة')}</span>}</p>
          {diff.coarse && <p className="muted text-[12px]">{L('This section has a large changed region. The highlighted region is shown as a replacement block, not an exact word-by-word count.','يحتوي هذا القسم على مقطع تغيير كبير. يظهر المقطع كاستبدال كامل وليس عدّاً دقيقاً كلمة بكلمة.')}</p>}
          <div className="flex flex-wrap gap-1.5" aria-label={L('Comparison display','عرض المقارنة')}>
            {[['marked',L('Show changes','أظهر التغييرات')],['side',L('Before / after','قبل / بعد')]].map(([key,name])=><button className={`btn-soft min-h-[36px] px-2 text-[12px] ${view===key?'ring-2 ring-brand-500':''}`} aria-pressed={view===key} onClick={()=>setView(key)} key={key}>{name}</button>)}
          </div>
          {view==='marked' ? <>
            <p className="flex flex-wrap items-center gap-3 text-[12px]"><ins className="bg-emerald-100 text-emerald-900 px-1">{L('Added','مضاف')}</ins><del className="bg-red-100 text-red-900 px-1">{L('Removed','محذوف')}</del></p>
            <div dir="auto" data-testid="version-word-diff" className="max-h-[46vh] overflow-auto whitespace-pre-wrap break-words rounded-lg bg-surface-wash p-3 text-[14px] leading-6">
              {diff.ops.map(([op,t],i)=>op==='+'?<ins key={i} className="bg-emerald-100 text-emerald-900 decoration-emerald-700">{t}</ins>:op==='-'?<del key={i} className="bg-red-100 text-red-900 decoration-red-700">{t}</del>:<span key={i}>{t}</span>)}
            </div>
          </> : <div className="grid gap-2 sm:grid-cols-2">{[[L('Before','قبل'),section.before],[L('After','بعد'),section.after]].map(([caption,text])=><div className="min-w-0 rounded-lg bg-surface-wash p-2" key={caption}><p className="font-semibold text-[13px] mb-2">{caption}</p><p dir="auto" className="max-h-[46vh] overflow-auto whitespace-pre-wrap break-words text-[13px] leading-5">{text || L('(Section absent)','(القسم غير موجود)')}</p></div>)}</div>}
          <p className="muted text-[12px]">{L('Known headings are recognised automatically; custom headings remain within their surrounding section. Repeated headings are matched in order.','يتم التعرف على العناوين المعروفة تلقائياً، وتبقى العناوين الخاصة ضمن أقسامها. تتم مطابقة العناوين المتكررة حسب الترتيب.')}</p>
        </div>}
      </div>}
    </>}
  </section>;
}
