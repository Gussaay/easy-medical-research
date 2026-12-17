import { useRef, useState } from 'react';
import { Quote, Shuffle } from 'lucide-react';
import { CopyButton, Info, authorLine } from './ui.jsx';
import { STYLES, inText } from '../lib/citations.js';
import { insertAt, isNumbered, restyleText } from '../lib/restyle.js';

/**
 * Citing inside your own text (Musa's package, C1): put a citation in at the
 * cursor, and move every citation and the reference list to another style in one go.
 */
export default function RestyleText({ refs, style, arabic }) {
  const L = (en, ar) => (arabic ? ar : en);
  const box = useRef(null);
  const [text, setText] = useState('');
  const [pick, setPick] = useState('');
  const [out, setOut] = useState(null);
  const styleName = STYLES.find((s) => s.id === style)?.name || style;

  const insert = () => {
    const i = refs.findIndex((r) => r.id === pick);
    if (i < 0) return;
    const marker = isNumbered(style) ? `(${i + 1})` : inText(refs[i], style);
    const el = box.current;
    const { text: next, cursor } = insertAt(text, el ? el.selectionStart : text.length, marker);
    setText(next); setOut(null);
    requestAnimationFrame(() => { if (el) { el.focus(); el.setSelectionRange(cursor, cursor); } });
  };

  const restyle = () => setOut(restyleText(text, refs, style));

  return (
    <section className="card space-y-3">
      <h2 className="flex items-center gap-1 text-lg font-extrabold">
        {L('Cite inside your text', 'الاستشهاد داخل نصك')}
        <Info title={L('Cite inside your text', 'الاستشهاد داخل نصك')}>
          {L('Paste a paragraph or a whole chapter. Put a citation in where your cursor is, or move every citation and the reference list to the style chosen above in one go. A citation that does not match a reference in your bibliography is left exactly as you wrote it and listed for you to check.',
            'الصق فقرة أو فصلًا كاملًا. أضف استشهادًا حيث يقف المؤشر، أو انقل كل الاستشهادات وقائمة المراجع إلى النمط المختار أعلاه بضغطة واحدة. الاستشهاد الذي لا يطابق مرجعًا في قائمتك يبقى كما كتبته ويُعرض لك لتراجعه.')}
        </Info>
      </h2>
      <textarea
        ref={box}
        className="input min-h-[160px] leading-relaxed"
        dir="auto"
        value={text}
        onChange={(e) => { setText(e.target.value); setOut(null); }}
        placeholder={L('Paste your text here, with its citations, e.g. "Zinc shortens diarrhoea (Ahmed et al., 2021)."', 'الصق نصك هنا مع استشهاداته، مثل: "يقصّر الزنك مدة الإسهال (Ahmed et al., 2021)."')}
      />
      {refs.length > 0 ? (
        <div className="flex gap-2">
          <select className="input flex-1" value={pick} onChange={(e) => setPick(e.target.value)} aria-label={L('Reference to cite', 'المرجع المراد الاستشهاد به')}>
            <option value="">{L('Pick a reference from your bibliography', 'اختر مرجعًا من قائمتك')}</option>
            {refs.map((r, i) => (
              <option key={r.id} value={r.id}>{`${i + 1}. ${authorLine(r)}${r.year ? ` (${r.year})` : ''} — ${String(r.title || '').slice(0, 70)}`}</option>
            ))}
          </select>
          <button className="btn-soft shrink-0 px-3" disabled={!pick} onClick={insert}>
            <Quote size={17} /> {L('Insert at cursor', 'أدرج عند المؤشر')}
          </button>
        </div>
      ) : (
        <p className="muted text-[13px] font-semibold">{L('Add references to the bibliography above to cite them here.', 'أضف مراجع إلى القائمة أعلاه لتستشهد بها هنا.')}</p>
      )}
      <button className="btn-primary w-full" disabled={!text.trim() || !refs.length} onClick={restyle}>
        <Shuffle size={18} /> {L(`Restyle all to ${styleName}`, `حوّل الكل إلى ${styleName}`)}
      </button>

      {out && (
        <div className="space-y-3 animate-rise">
          <p className="text-[13px] font-semibold text-emerald-800">
            {L(`${out.changed} citation${out.changed === 1 ? '' : 's'} changed, ${out.references.length} reference${out.references.length === 1 ? '' : 's'} in the list.`,
              `تغيّر ${out.changed} من الاستشهادات، وفي القائمة ${out.references.length} من المراجع.`)}
          </p>
          {out.unmatched.length > 0 && (
            <div className="rounded-2xl bg-amber-50 p-3 text-[13px] font-semibold text-amber-900">
              <p>{L('Left as you wrote them, because they do not match one reference in your bibliography. Check each one:', 'تُركت كما كتبتها لأنها لا تطابق مرجعًا واحدًا في قائمتك. راجع كل واحد منها:')}</p>
              <p className="mt-1" dir="ltr">{[...new Set(out.unmatched)].join('  ·  ')}</p>
            </div>
          )}
          <div className="rounded-2xl bg-brand-50 p-3.5">
            <p className="eyebrow">{L('Your text', 'نصك')}</p>
            <p className="mt-1 whitespace-pre-wrap text-[15px] leading-relaxed" dir="auto">{out.text}</p>
            <div className="mt-2"><CopyButton text={out.text} label={L('Copy text', 'انسخ النص')} /></div>
          </div>
          {out.references.length > 0 && (
            <div className="rounded-2xl bg-slate-50 p-3.5">
              <p className="eyebrow">{L(`References (${styleName})`, `المراجع (${styleName})`)}</p>
              <div className="mt-1 space-y-2 text-[14px] leading-relaxed" data-numerals="latin">
                {out.references.map((r) => <p key={r.paper.id}>{r.line}</p>)}
              </div>
              <div className="mt-2"><CopyButton text={out.references.map((r) => r.line).join('\n\n')} label={L('Copy references', 'انسخ المراجع')} /></div>
            </div>
          )}
          {out.uncited.length > 0 && (
            <p className="muted text-[13px]">
              {L(`${out.uncited.length} reference${out.uncited.length === 1 ? ' in your bibliography is' : 's in your bibliography are'} not cited in this text, so ${out.uncited.length === 1 ? 'it is' : 'they are'} left out of the list.`,
                `${out.uncited.length} من مراجع قائمتك غير مستشهد بها في هذا النص، فلم تُضف إلى القائمة.`)}
            </p>
          )}
        </div>
      )}
    </section>
  );
}
