import { CircleAlert, CircleCheck, CircleDashed, Lock, ShieldCheck } from 'lucide-react';
import { useArabic } from '../lib/lang.js';
import { useStore } from '../lib/store.js';
import { CALIBRATION_ENABLED, STAGES, gateState, modesFor } from '../lib/integrityGates.js';

// A short fingerprint of the text, so a confirmation is asked again after the text changes.
export function textPrint(text) {
  const t = String(text || '');
  let h = 0;
  for (let i = 0; i < t.length; i += 1) h = (h * 31 + t.charCodeAt(i)) | 0;
  return `${t.length}:${h}`;
}

const TONE = {
  good: [CircleCheck, 'text-green-700'],
  look: [CircleAlert, 'text-amber-700'],
  none: [CircleDashed, 'text-slate-500'],
};

/** The gate's answers for this stage and text, and whether it is still open. */
export function useGate(stage, scope, print) {
  const [saved, setSaved] = useStore(`integrityGate:${stage}:${scope}`, null);
  const fresh = saved && saved.print === print;
  const answers = fresh ? saved.answers || {} : {};
  const set = (id, value) => setSaved({ print, answers: { ...answers, [id]: value } });
  return { answers, set, changed: Boolean(saved && !fresh && Object.keys(saved.answers || {}).length), ...gateState(stage, answers) };
}

// The seven ways an AI-assisted thesis or paper most often goes wrong, each
// confirmed by the user. A hint from the app's own checks sits beside each;
// the hint is never the decision.
export default function IntegrityGate({ stage, gate, hints = {} }) {
  const arabic = useArabic();
  const L = (en, ar) => (arabic ? ar : en);
  const modes = modesFor(stage);
  return (
    <section className="card space-y-2.5">
      <p className="flex items-center gap-2 font-extrabold"><ShieldCheck size={20} className="text-brand-700" /> {L(`Integrity checklist: ${STAGES[stage].en.toLowerCase()}`, `قائمة النزاهة: ${STAGES[stage].ar}`)}</p>
      <p className="text-sm font-semibold">{L(`${gate.done} of ${gate.total} confirmed`, `${gate.done} من ${gate.total} مؤكدة`)}</p>
      {gate.changed && <p className="text-[13px] font-semibold text-amber-700">{L('The text changed since you last confirmed, so the checklist starts again.', 'تغيّر النص منذ آخر تأكيد، لذلك تبدأ القائمة من جديد.')}</p>}
      <ul className="space-y-2">
        {modes.map((m) => {
          const hint = hints[m.id];
          const [Icon, colour] = TONE[hint?.tone || 'none'];
          const a = gate.answers[m.id];
          return (
            <li key={m.id} className={`rounded-2xl p-2.5 text-[13px] ${a ? 'bg-slate-50' : 'bg-surface-wash'}`}>
              <p className="font-bold">{L(m.en, m.ar)}</p>
              <p className="mt-0.5">{L(m.ask, m.askAr)}</p>
              {hint && <p className={`mt-1 flex items-start gap-1.5 ${colour}`}><Icon size={14} className="mt-0.5 shrink-0" /> <span dir="auto">{L(hint.en, hint.ar)}</span></p>}
              <div className="mt-1.5 flex flex-wrap gap-2">
                <button type="button" className={`min-h-[34px] px-3 text-[12px] ${a === 'ok' ? 'btn-primary' : 'btn-soft'}`} onClick={() => gate.set(m.id, a === 'ok' ? '' : 'ok')}>{L('I checked this', 'تحققت من هذا')}</button>
                <button type="button" className={`min-h-[34px] px-3 text-[12px] ${a === 'na' ? 'btn-primary' : 'btn-soft'}`} onClick={() => gate.set(m.id, a === 'na' ? '' : 'na')}>{L('Does not apply', 'لا ينطبق')}</button>
              </div>
            </li>
          );
        })}
      </ul>
      <p className="muted text-[12px]">{L('You confirm each line yourself. The hints come from the checks the app already runs and never decide for you.', 'أنت من يؤكد كل سطر. الإشارات من الفحوص التي يجريها التطبيق ولا تقرر عنك أبدًا.')}</p>
      <div className="rounded-2xl border border-dashed border-line p-2.5 text-[12px]" aria-disabled="true">
        <p className="flex items-center gap-1.5 font-bold text-slate-600"><Lock size={13} /> {L('Gold-set calibration (switched off)', 'المعايرة بمجموعة مرجعية (متوقفة)')}</p>
        <p className="muted mt-0.5">{CALIBRATION_ENABLED ? '' : L('This will measure how often the checks miss a real problem (FNR) and raise a false one (FPR) on a set you label. It is switched off while testing is closed.', 'ستقيس هذه كم مرة تفوّت الفحوص مشكلة حقيقية (FNR) وكم مرة تُنبّه خطأً (FPR) على مجموعة تصنّفها أنت. هي متوقفة ما دام الاختبار مغلقًا.')}</p>
      </div>
    </section>
  );
}
