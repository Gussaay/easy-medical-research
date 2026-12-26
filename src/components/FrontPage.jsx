import { useEffect, useMemo, useRef, useState } from 'react';
import { Check, ImageUp, Trash2 } from 'lucide-react';
import { FRONT_FIELDS, frontIds, frontOf, writeAck, writeLines } from '../lib/front.js';
import { getDoc, saveDoc } from '../lib/manudoc.js';

/** A logo small enough to keep with the document and follow the account. */
async function smallLogo(file) {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => no(new Error('unreadable')); i.src = url; });
    const draw = (max) => {
      const k = Math.min(1, max / Math.max(img.naturalWidth || max, img.naturalHeight || max));
      const c = document.createElement('canvas');
      c.width = Math.max(1, Math.round((img.naturalWidth || max) * k)); c.height = Math.max(1, Math.round((img.naturalHeight || max) * k));
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      return c.toDataURL('image/png');
    };
    let out = '';
    for (const max of [420, 300, 200, 140]) { out = draw(max); if (out.length < 90000) break; }
    return out;
  } finally { URL.revokeObjectURL(url); }
}

const box = 'w-full rounded-[10px] border border-slate-300 bg-white px-2.5 py-2 text-[14px] leading-5 text-slate-800';

/**
 * The first page and the acknowledgement, asked for in the download pop-up and kept with the
 * document. What the document already says is filled in and shown for checking; a first page is
 * only written after "These are right". A paper with its own Word file keeps that file's first
 * page, and its lines are changed here.
 */
export default function FrontPage({ project, doc, own, author, L }) {
  const ids = useMemo(() => frontIds(doc), [doc]);
  const start = useMemo(() => frontOf(doc, project), [project.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const [form, setForm] = useState(start);
  const [ack, setAck] = useState(start.ack || '');
  const [lines, setLines] = useState({});
  const [part, setPart] = useState('');
  const [said, setSaid] = useState('');
  const [error, setError] = useState('');
  const logo = useRef(null);
  useEffect(() => { setSaid(''); }, [part]);
  const fresh = () => getDoc(project.id, project.manuscript?.name) || doc;
  const meta = { by: author || 'You', why: L('First page', 'الصفحة الأولى') };
  const keep = (change, words) => { const d = fresh(); saveDoc(project.id, { ...d, front: { ...(d.front || {}), ...change }, at: Date.now() }); setSaid(words); };
  const byId = new Map(doc.paras.map((p) => [p.id, p.t ?? p.o]));
  const cover = ids.cover.filter((id) => byId.get(id));
  const set = (k, v) => { setForm((f) => ({ ...f, [k]: v })); setSaid(''); };
  const missing = FRONT_FIELDS.filter(([k]) => ['university', 'title', 'researcher', 'supervisor'].includes(k) && !String(form[k] || '').trim());
  const done = Boolean(doc.front?.ok);
  const head = (key, title, state, good) => (
    <button type="button" aria-expanded={part === key} onClick={() => setPart(part === key ? '' : key)} className="flex min-h-[44px] w-full items-center gap-2 text-start">
      <span className="flex-1 text-[15px] font-semibold">{title}</span>
      <span className={`text-[12px] font-semibold ${good ? 'text-emerald-700' : 'text-amber-800'}`}>{state}</span>
      <span className="text-[13px] font-bold text-brand-700">{part === key ? L('Close', 'أغلق') : L('Edit', 'عدّل')}</span>
    </button>
  );
  return (
    <div className="space-y-2" data-testid="front-page">
      <section className="rounded-[14px] border border-line px-3">
        {own ? head('cover', L('First page', 'الصفحة الأولى'), cover.length ? L("Your file's own", 'من ملفك') : L('None found', 'غير موجودة'), cover.length > 0)
          : head('cover', L('First page', 'الصفحة الأولى'), done ? L('Added on download', 'تُضاف عند التنزيل') : L('Please check it', 'راجعها من فضلك'), done)}
        {part === 'cover' && own && (
          <div className="space-y-2 pb-3">
            <p className="text-[13px] leading-5">{cover.length ? L('Your Word file keeps its own first page, with its logo and layout. Change its words here.', 'يحتفظ ملف Word بصفحته الأولى وشعارها وتنسيقها. غيّر كلماتها هنا.') : L('No first page was found in your Word file. Add it in Word itself, so its logo and layout stay yours.', 'لم توجد صفحة أولى في ملف Word. أضفها في Word نفسه ليبقى الشعار والتنسيق كما تريد.')}</p>
            {cover.map((id) => <input key={id} dir="auto" className={box} value={lines[id] ?? byId.get(id)} aria-label={byId.get(id)} onChange={(e) => { setSaid(''); setLines((x) => ({ ...x, [id]: e.target.value })); }} />)}
            {cover.length > 0 && <button type="button" className="btn-primary min-h-[42px] px-4 text-[14px]" onClick={() => { const d = writeLines(fresh(), lines, meta); saveDoc(project.id, d, { label: meta.why }); setLines({}); setSaid(L('Kept', 'حُفظ')); }}><Check size={16} aria-hidden="true" /> {L('Keep these words', 'احفظ هذه الكلمات')}</button>}
            {said && <p role="status" className="text-[13px] font-semibold text-emerald-700">{said}</p>}
          </div>
        )}
        {part === 'cover' && !own && (
          <div className="space-y-2 pb-3">
            <p className="text-[13px] leading-5">{L('This is what I found in your document. Please correct it and fill in what is empty. It becomes the first page of your Word file and is not shown in the editor.', 'هذا ما وجدته في مستندك. صحّحه وأكمل الناقص من فضلك. سيكون الصفحة الأولى في ملف Word ولا يظهر في المحرر.')}</p>
            <div className="flex items-center gap-3">
              {form.logo ? <img src={form.logo} alt={L('University logo', 'شعار الجامعة')} className="h-16 max-w-[120px] object-contain" /> : <span className="grid h-16 w-16 place-items-center rounded-[10px] border border-dashed border-slate-400 text-[11px] text-slate-500">{L('Logo', 'الشعار')}</span>}
              <input ref={logo} type="file" accept="image/*" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) smallLogo(f).then((x) => { set('logo', x); setError(''); }).catch(() => setError(L('That picture could not be read. Pick a PNG or JPG.', 'تعذّرت قراءة الصورة. اختر PNG أو JPG.'))); }} />
              <button type="button" className="btn-soft min-h-[40px] px-3 text-[13px]" onClick={() => logo.current?.click()}><ImageUp size={15} aria-hidden="true" /> {form.logo ? L('Change logo', 'غيّر الشعار') : L('Add logo', 'أضف الشعار')}</button>
              {form.logo && <button type="button" className="grid h-10 w-10 place-items-center rounded-full hover:bg-surface-wash" aria-label={L('Remove logo', 'احذف الشعار')} onClick={() => set('logo', '')}><Trash2 size={16} /></button>}
            </div>
            {error && <p role="alert" className="text-[13px] font-semibold text-red-700">{error}</p>}
            {FRONT_FIELDS.map(([k, en, ar]) => (
              <label key={k} className="block text-[12px] font-semibold text-slate-600">{L(en, ar)}
                <textarea rows={k === 'title' ? 2 : 1} dir="auto" className={`${box} mt-0.5 font-normal`} value={form[k] || ''} onChange={(e) => set(k, e.target.value.replace(/\n/g, ' '))} />
              </label>
            ))}
            {missing.length > 0 && <p className="text-[12px] text-amber-800">{L('Still empty: ', 'ما زال فارغًا: ')}{missing.map(([, en, ar]) => L(en, ar)).join(L(', ', '، '))}</p>}
            <button type="button" className="btn-primary min-h-[42px] px-4 text-[14px]" data-testid="front-ok"
              onClick={() => { const x = Object.fromEntries([...FRONT_FIELDS.map(([k]) => k), 'logo'].map((k) => [k, String(form[k] || '').trim()])); keep({ ...x, ok: true, ...(ack.trim() ? { ack: ack.trim() } : {}) }, L('Kept. It goes in when you download.', 'حُفظت، وتُضاف عند التنزيل.')); setPart(''); }}><Check size={16} aria-hidden="true" /> {L('These are right, use them', 'صحيحة، استخدمها')}</button>
            {done && <button type="button" className="btn-soft ms-2 min-h-[42px] px-3 text-[13px]" onClick={() => { keep({ ok: false }, ''); setPart(''); }}>{L('Leave the first page as it was', 'اترك الصفحة الأولى كما كانت')}</button>}
          </div>
        )}
      </section>
      <section className="rounded-[14px] border border-line px-3">
        {head('ack', L('Acknowledgement', 'الشكر والتقدير'), ack.trim() ? L('Written', 'مكتوب') : L('Empty', 'فارغ'), Boolean(ack.trim()))}
        {part === 'ack' && (
          <div className="space-y-2 pb-3">
            <textarea rows={7} dir="auto" className={box} value={ack} aria-label={L('Acknowledgement', 'الشكر والتقدير')} placeholder={L('Whom do you thank?', 'من تشكر؟')} onChange={(e) => { setAck(e.target.value); setSaid(''); }} />
            <button type="button" className="btn-primary min-h-[42px] px-4 text-[14px]" onClick={() => {
              if (own) { saveDoc(project.id, writeAck(fresh(), ack, { ...meta, why: L('Acknowledgement', 'الشكر والتقدير') }), { label: L('Acknowledgement', 'الشكر والتقدير') }); setSaid(L('Kept', 'حُفظ')); } else keep({ ack: ack.trim() }, L('Kept. It has its own page in the Word file.', 'حُفظ، وله صفحة خاصة في ملف Word.'));
            }}><Check size={16} aria-hidden="true" /> {L('Keep it', 'احفظه')}</button>
            {said && <p role="status" className="text-[13px] font-semibold text-emerald-700">{said}</p>}
          </div>
        )}
      </section>
    </div>
  );
}
