import { useMemo, useState } from 'react';
import { Download } from 'lucide-react';
import { useArabic } from '../lib/lang.js';
import { useStore } from '../lib/store.js';
import { saveToDevice } from '../lib/saveFile.js';
import { markdownToDocx } from '../lib/docx.js';
import { KINDS, outlierReport, outliersOf, sensitivity } from '../lib/outliers.js';

const f = (x) => (x === null || x === undefined || Number.isNaN(x) ? '—' : Number(x).toFixed(2));

// One flagged value at a time: what is it, and why. The log and the two
// analyses go into a Word file for the methods and the appendix.
export default function GuidedOutliers({ dataset, fields = [] }) {
  const arabic = useArabic();
  const L = (en, ar) => (arabic ? ar : en);
  const [name, setName] = useState(fields[0]?.name || '');
  const field = fields.find((x) => x.name === name) || fields[0];
  const [saved, setSaved] = useStore(`outlierDecisions:${dataset?.id || ''}`, {});
  const all = saved && typeof saved === 'object' ? saved : {};
  const decisions = all[field?.name] || {};
  const o = useMemo(() => (field ? outliersOf(dataset, field.name) : null), [dataset, field]);
  const s = useMemo(() => (field ? sensitivity(dataset, field.name, decisions) : null), [dataset, field, saved]); // eslint-disable-line react-hooks/exhaustive-deps
  const [note, setNote] = useState('');
  if (!dataset || !fields.length) return null;
  const decide = (row, patch) => setSaved({ ...all, [field.name]: { ...decisions, [row]: { ...(decisions[row] || {}), ...patch } } });
  return (
    <section className="card space-y-2">
      <h3 className="font-extrabold">{L('Guided outlier decisions', 'قرارات القيم المتطرفة الموجّهة')}</h3>
      <p className="muted text-[13px]">{L('First ask whether a value could be real. Impossible values (a weight of 300 kg in a child, a score recorded after death) are queried or left out with a reason. Real extreme values stay. Nothing is deleted from your file.', 'اسأل أولًا هل القيمة ممكنة. القيم المستحيلة (وزن 300 كجم لطفل، أو درجة سُجلت بعد الوفاة) تُراجع أو تُستبعد مع ذكر السبب. القيم المتطرفة الحقيقية تبقى. لا يُحذف شيء من ملفك.')}</p>
      <select className="input" value={field.name} onChange={(e) => setName(e.target.value)} aria-label={L('Variable', 'المتغير')}>
        {fields.map((x) => <option key={x.name} value={x.name}>{x.label || x.name}</option>)}
      </select>
      {!o.enough ? <p className="text-sm">{L(`Only ${o.n} values: too few to judge outliers.`, `${o.n} قيم فقط: أقل من أن يُحكم على القيم المتطرفة.`)}</p> : (
        <>
          <p className="text-sm">{L(`${o.items.length} of ${o.n} values fall below ${f(o.lo)} or above ${f(o.hi)} (1.5×IQR).`, `${o.items.length} من ${o.n} قيمة تقع تحت ${f(o.lo)} أو فوق ${f(o.hi)} (1.5×IQR).`)}</p>
          {o.items.slice(0, 30).map((x) => (
            <div key={x.row} className="rounded-xl border border-slate-200 p-2 text-[13px]">
              <p className="font-bold">{L(`Row ${x.row}: ${x.value}`, `الصف ${x.row}: ${x.value}`)} <span className="muted font-normal">({x.side === 'high' ? L('high', 'مرتفعة') : L('low', 'منخفضة')})</span></p>
              <div className="mt-1 flex flex-wrap gap-1.5">
                {Object.entries(KINDS).map(([k, [en, ar]]) => (
                  <button key={k} type="button" className={`chip !min-h-[32px] !whitespace-normal text-start ${decisions[x.row]?.kind === k ? 'chip-on' : ''}`} onClick={() => decide(x.row, { kind: k })}>{L(en, ar)}</button>
                ))}
              </div>
              <input className="input mt-1" dir="auto" value={decisions[x.row]?.reason || ''} onChange={(e) => decide(x.row, { reason: e.target.value })} placeholder={L('Reason (recorded in the log)', 'السبب (يُسجل في السجل)')} />
            </div>
          ))}
          <table className="w-full text-[13px]">
            <thead><tr className="text-start"><th className="text-start">{L('Analysis', 'التحليل')}</th><th>n</th><th>{L('Mean', 'المتوسط')}</th><th>SD</th><th>{L('Median', 'الوسيط')}</th></tr></thead>
            <tbody>
              {[['all', L('All values', 'كل القيم')], ['primary', L('Primary (errors left out)', 'الأساسي (دون الأخطاء)')], ['withoutFlagged', L('Sensitivity (all flagged left out)', 'الحساسية (دون كل المتطرفة)')]].map(([k, label]) => (
                <tr key={k}><td>{label}</td><td className="text-center">{s[k].n}</td><td className="text-center">{f(s[k].mean)}</td><td className="text-center">{f(s[k].sd)}</td><td className="text-center">{f(s[k].median)}</td></tr>
              ))}
            </tbody>
          </table>
          <button className="btn-soft" onClick={async () => {
            try { setNote(await saveToDevice(markdownToDocx(outlierReport(dataset, field.name, field.label || field.name, decisions), 'Outlier decisions'), 'outlier-decisions.docx')); } catch (e) { setNote(e.message); }
          }}><Download size={16} /> {L('Save the decision log and both analyses (Word)', 'احفظ سجل القرارات والتحليلين (Word)')}</button>
          {note && <p className="text-sm font-semibold text-brand-900">{note}</p>}
          <p className="muted text-[12px]">{L('Report the primary analysis and the sensitivity analysis together, and say in the methods how outliers were handled.', 'اعرض التحليل الأساسي وتحليل الحساسية معًا، واذكر في المنهجية كيف عولجت القيم المتطرفة.')}</p>
        </>
      )}
    </section>
  );
}
