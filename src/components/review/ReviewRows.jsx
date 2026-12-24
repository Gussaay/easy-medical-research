// The rows and small panels of the review workspace (pages/Studies.jsx).
import { useState } from 'react';
import { Check, Copy, ExternalLink, FileUp, Globe2, X } from 'lucide-react';
import { ARABIC_SITES, sourceName } from '../../lib/pipeline.js';
import { attachPdf, fullTextDecision, fullTextRead } from '../../lib/pipelinerunner.js';

export const cite = (r) => [r.authors[0]?.family ? `${r.authors[0].family}${r.authors.length > 1 ? ' et al.' : ''}` : '', r.year, r.journal].filter(Boolean).join(' · ');


export function RecordRow({ r, s, abstract, L, arabic, onDecide }) {
  const ai = s.ai;
  const tone = { include: 'text-emerald-700', exclude: 'text-red-700', unsure: 'text-amber-800' };
  return (
    <li className="space-y-1.5 rounded-[14px] border border-line p-3">
      <p className="text-[14px] font-semibold leading-5 [overflow-wrap:anywhere]" dir="auto">{r.title}</p>
      <p className="muted text-[12px] leading-4 [overflow-wrap:anywhere]">
        {cite(r)} · {r.sources.map((x) => sourceName(x, arabic)).join(', ')}{r.lang === 'ar' ? ` · ${L('Arabic', 'عربية')}` : ''}
      </p>
      {ai && <p className={`text-[13px] leading-5 ${tone[ai]}`}>{L('Suggested', 'المقترح')}: <span className="font-semibold">{{ include: L('include', 'شمول'), exclude: L('exclude', 'استبعاد'), unsure: L('unsure', 'غير متأكد') }[ai]}</span>{s.aiReason ? `: ${s.aiReason}` : ''}</p>}
      {s.decision && <p className="text-[13px] font-semibold">{L('Your decision', 'قرارك')}: {s.decision === 'include' ? L('included', 'مشمولة') : L('excluded', 'مستبعدة')}</p>}
      {abstract && <details><summary className="cursor-pointer text-[12px] font-semibold text-brand-800">{L('Abstract', 'الملخص')}</summary><p className="mt-1 text-[13px] leading-5" dir="auto">{abstract}</p></details>}
      <div className="flex flex-wrap gap-2">
        <button type="button" aria-pressed={s.decision === 'include'} className={`chip ${s.decision === 'include' ? 'chip-on' : ''}`} onClick={() => onDecide(s.decision === 'include' ? null : 'include')}><Check size={13} aria-hidden="true" /> {L('Include', 'اشمل')}</button>
        <button type="button" aria-pressed={s.decision === 'exclude'} className={`chip ${s.decision === 'exclude' ? 'chip-on' : ''}`} onClick={() => onDecide(s.decision === 'exclude' ? null : 'exclude')}><X size={13} aria-hidden="true" /> {L('Exclude', 'استبعد')}</button>
      </div>
    </li>
  );
}

export function OaRow({ r, o, s, L, pid, setError }) {
  const [asking, setAsking] = useState(false);
  const [why, setWhy] = useState('');
  const st = o?.status;
  const label = {
    pdf: L('PDF downloaded', 'نُزّل الملف'),
    text: L('Open full text read (Europe PMC)', 'قُرئ النص الكامل المفتوح (Europe PMC)'),
    link: L('Open copy, could not download here', 'نسخة مفتوحة تعذّر تنزيلها هنا'),
    none: L('No open copy found', 'لا توجد نسخة مفتوحة'),
    error: L('Could not check', 'تعذّر الفحص'),
  }[st] || L('Not checked yet', 'لم يُفحص بعد');
  const tone = { pdf: 'text-emerald-700', text: 'text-emerald-700', link: 'text-amber-800', none: 'muted', error: 'text-red-700' }[st] || 'muted';
  return (
    <li className="space-y-1 rounded-[14px] border border-line p-3">
      <p className="text-[13px] font-semibold leading-5 [overflow-wrap:anywhere]" dir="auto">{r.title}</p>
      <p className="muted text-[12px]">{cite(r)}</p>
      <p className={`text-[12px] font-semibold ${tone}`}>{label}{s.fullText === 'exclude' ? ` · ${L('excluded after reading', 'استُبعدت بعد القراءة')}: ${s.fullReason}` : s.fullText === 'read' ? ` · ${L('you read the full text', 'قرأت النص الكامل')}` : ''}</p>
      <div className="flex flex-wrap gap-2">
        {o?.url && /^https:\/\//.test(o.url) && <a href={o.url} target="_blank" rel="noreferrer" className="btn-soft inline-flex min-h-[34px] items-center gap-1 px-3 text-[12px]"><ExternalLink size={13} aria-hidden="true" /> {L('Open', 'افتح')}</a>}
        {st !== 'pdf' && st !== 'text' && (
          <label className="btn-soft inline-flex min-h-[34px] cursor-pointer items-center gap-1 px-3 text-[12px]"><FileUp size={13} aria-hidden="true" /> {L('Add my PDF', 'أضف ملفي')}
            <input type="file" accept="application/pdf" className="sr-only" onChange={async (e) => { const f = e.target.files?.[0]; e.target.value = ''; if (!f) return; try { await attachPdf(pid, r.id, f); } catch (err) { setError(err?.message === 'scanned' ? L('This PDF has almost no text; it may be a scan.', 'هذا الملف يكاد يخلو من النص؛ قد يكون صورًا ممسوحة.') : (err?.message || String(err))); } }} />
          </label>
        )}
        {!s.fullText && st !== 'pdf' && st !== 'text' && <button type="button" className="btn-ghost min-h-[34px] px-3 text-[12px]" onClick={() => fullTextRead(pid, r.id, true)}>{L('I have it and read it', 'لديّ وقرأته')}</button>}
        {s.fullText === 'exclude'
          ? <button type="button" className="btn-ghost min-h-[34px] px-3 text-[12px]" onClick={() => fullTextDecision(pid, r.id, false)}>{L('Keep it after all', 'أبقِها')}</button>
          : <button type="button" aria-expanded={asking} className="btn-ghost min-h-[34px] px-3 text-[12px]" onClick={() => setAsking(!asking)}>{L('Exclude after reading', 'استبعدها بعد القراءة')}</button>}
      </div>
      {asking && s.fullText !== 'exclude' && (
        <div className="flex gap-2 pt-1">
          <input className="input min-h-[40px] min-w-0 flex-1 text-[13px]" dir="auto" value={why} onChange={(e) => setWhy(e.target.value)} placeholder={L('Why? For example: no outcome of interest', 'لماذا؟ مثلًا: لا تقيس النتيجة المطلوبة')} aria-label={L('Reason for exclusion', 'سبب الاستبعاد')} />
          <button type="button" className="btn-soft min-h-[40px] shrink-0 px-3 text-[13px]" onClick={() => { fullTextDecision(pid, r.id, true, why.trim() || L('Not eligible on full text', 'غير مؤهلة بعد قراءة النص الكامل')); setAsking(false); }}>{L('Exclude', 'استبعد')}</button>
        </div>
      )}
    </li>
  );
}

export function ArabicSites({ L, arabic, words }) {
  const [copied, setCopied] = useState(false);
  const access = (a) => ({ open: L('free to search', 'بحث مجاني'), subscription: L('needs a subscription, usually through your university', 'يحتاج اشتراكًا، عادة عبر جامعتك'), egypt: L('free for Egyptian citizens, with a national ID', 'مجاني للمصريين بالرقم القومي') }[a]);
  return (
    <details className="rounded-[12px] border border-line p-3">
      <summary className="flex cursor-pointer items-center gap-1.5 text-[13px] font-semibold"><Globe2 size={14} aria-hidden="true" /> {L('Arabic databases to search yourself', 'قواعد عربية تبحث فيها بنفسك')}</summary>
      <div className="mt-2 space-y-2 text-[13px] leading-5">
        <p>{L('These have no open connection the app can use, and some are paid. Search them in your browser, export the results as RIS or BibTeX where the site offers it, and add them below; they are merged without duplicates.', 'هذه القواعد بلا اتصال مفتوح يستطيع التطبيق استخدامه، وبعضها مدفوع. ابحث فيها من متصفحك، وصدّر النتائج بصيغة RIS أو BibTeX إن أتاحها الموقع، ثم أضفها بالأسفل؛ تُدمج دون تكرار.')}</p>
        {words && (
          <div className="flex flex-wrap items-center gap-2 rounded-[10px] bg-surface-wash p-2">
            <span className="min-w-0 flex-1 [overflow-wrap:anywhere]" dir="rtl">{words}</span>
            <button type="button" className="btn-soft inline-flex min-h-[34px] items-center gap-1 px-3 text-[12px]" onClick={() => { navigator.clipboard?.writeText(words); setCopied(true); }}><Copy size={13} aria-hidden="true" /> {copied ? L('Copied', 'نُسخت') : L('Copy the Arabic words', 'انسخ الكلمات العربية')}</button>
          </div>
        )}
        <ul className="space-y-1.5">
          {ARABIC_SITES.map((s) => (
            <li key={s.id}>
              <a href={s.url} target="_blank" rel="noreferrer" className="font-semibold text-brand-800 hover:underline">{arabic ? s.ar : s.name}</a>
              <span className="muted"> · {access(s.access)}</span>
            </li>
          ))}
        </ul>
      </div>
    </details>
  );
}

export function ReviewText({ text }) {
  return (
    <div className="space-y-2 text-[14px] leading-6" dir="auto">
      {text.split(/\n{2,}/).map((block, i) => (block.startsWith('### ')
        ? <p key={i} className="pt-1 text-[15px] font-semibold">{block.slice(4)}</p>
        : <p key={i}>{block}</p>))}
    </div>
  );
}

