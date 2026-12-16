import { useState } from 'react';
import { LayoutGrid } from 'lucide-react';
import { COLUMNS, STATE_TEXT, evidenceMap } from '../lib/evidenceMap.js';
import { plainText } from '../lib/plainText.js';

const TONE = {
  supported: 'border-emerald-200 bg-emerald-50/50',
  contested: 'border-red-200 bg-red-50/50',
  open: 'border-slate-200 bg-slate-50',
};

const firstAuthor = (p) => {
  const a = (p.authors || [])[0];
  const name = typeof a === 'string' ? a : a?.family || '';
  return name ? `${name}${(p.authors || []).length > 1 ? ' et al.' : ''}` : '';
};

/** Supported, contested and open: the papers read, by what each found, each with its own sentence. */
export default function EvidenceMap({ question, result, ar, onOpen }) {
  const [show, setShow] = useState(false);
  const L = (en, a) => (ar ? a : en);
  const map = evidenceMap({ question, findings: result.findings, read: result.read });
  if (map.total < 2) return null;
  return (
    <section className="card space-y-2.5">
      <div className="flex items-center justify-between gap-2">
        <p className="eyebrow flex items-center gap-1.5"><LayoutGrid size={14} aria-hidden="true" /> {L('Evidence map', 'خريطة الأدلة')}</p>
        <button className="text-sm font-bold text-brand-700" onClick={() => setShow(!show)}>{show ? L('Hide', 'إخفاء') : L('Show the map', 'اعرض الخريطة')}</button>
      </div>
      <p className="text-[14px] font-semibold">{L(...STATE_TEXT[map.state])}</p>
      <div className="grid grid-cols-3 gap-2 text-center text-[13px]">
        {COLUMNS.map((c) => (
          <div key={c.id} className={`rounded-xl border px-2 py-1.5 ${TONE[c.id]}`}>
            <p className="font-extrabold">{L(c.en, c.ar)}</p>
            <p className="tabular text-[18px] font-extrabold">{map.columns[c.id].length}</p>
          </div>
        ))}
      </div>
      {show && (
        <div className="space-y-3">
          {COLUMNS.map((c) => map.columns[c.id].length > 0 && (
            <div key={c.id} className={`space-y-2 rounded-2xl border p-2.5 ${TONE[c.id]}`}>
              <p className="text-[13px] font-extrabold">{L(c.en, c.ar)} · <span className="font-semibold">{L(...c.hint)}</span></p>
              {map.columns[c.id].map((item) => (
                <button key={item.paper.id} type="button" onClick={() => onOpen?.(item.paper)} className="block w-full rounded-xl bg-white/80 p-2.5 text-start">
                  <span className="block text-[12px] font-bold text-brand-800">{[firstAuthor(item.paper), item.paper.year, item.grade ? L(`Grade ${item.grade} (design)`, `الدرجة ${item.grade} (التصميم)`) : ''].filter(Boolean).join(' · ')}</span>
                  <span className="block text-[14px] font-semibold leading-snug" dir="auto">{plainText(item.paper.title)}</span>
                  {item.finding && <span className="block text-[13px] text-slate-700" dir="auto">{L('AI reading: ', 'قراءة الذكاء الاصطناعي: ')}{item.finding}</span>}
                  {item.quote && <span className="mt-1 block border-s-2 border-brand-300 ps-2 text-[13px] italic text-slate-600" dir="auto">“{item.quote}”</span>}
                </button>
              ))}
            </div>
          ))}
          <p className="muted text-[12px]">{L('Columns come from the AI\'s reading of each abstract; the quoted sentence is the paper\'s own words. Open a paper to check.', 'الأعمدة من قراءة الذكاء الاصطناعي لكل ملخص؛ والجملة المقتبسة هي كلمات الورقة نفسها. افتح الورقة للتحقق.')}</p>
        </div>
      )}
    </section>
  );
}
