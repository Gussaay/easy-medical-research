import { useState } from 'react';
import { ListOrdered, Plus, Sparkles } from 'lucide-react';
import { BusyButton, CalmNote } from './ui.jsx';
import { ChangePreview } from './FixKit.jsx';
import { shareChanged, whatChanges } from '../lib/passagefit.js';
import { hasKey } from '../lib/ai.js';
import { suggestSentence } from '../lib/suggestsentence.js';
import { LAYERS } from '../lib/onecheck.js';
import { newBlanks, wordsOf, writeOut } from '../lib/addfinding.js';
import { fillBlanks } from '../lib/quickfix.js';
import { isTableRow, rowCells } from '../lib/tables.js';
import { keepTyping, typedWords } from '../lib/typing.js';

// One suggestion, wherever the app makes one: what is wrong, the words ready to go in, and the same three
// buttons, "Add", "Edit, then add" and "Leave it" (phone test, 26 Dec 2026: "make the three button standard in all").

/** The boxes for what only the author knows: one for each [blank] of the words. */
function Blanks({ names, answers, onAnswer, L }) {
  if (!names.length) return null;
  return (
    <div className="space-y-2" data-blanks={names.length}>
      <p className="text-[13px] font-semibold leading-5">{L(names.length === 1 ? 'Only you know this:' : 'Only you know these:', 'أنت وحدك تعرف هذا:')}</p>
      {names.map((n) => (
        <label key={n} className="block text-[13px] leading-5">{n[0].toUpperCase() + n.slice(1)}
          <input className="input mt-1 min-h-[44px] text-[15px]" dir="auto" value={answers[n] || ''} onChange={(e) => onAnswer(n, e.target.value)} />
        </label>
      ))}
    </div>
  );
}

/** The name of a finding with the section it stands in: "Language \u00b7 Introduction". */
export const titled = (f, L) => `${L(f.en, f.ar)}${f.placeEn ? ` \u00b7 ${L(f.placeEn, f.placeAr)}` : ''}`;

/** What a suggestion does beside its wording, in numbers and sentences, so nothing in it comes as a surprise. */
function WhatChanges({ before, after, L }) {
  const rows = whatChanges(before, after);
  if (!rows.length) return null;
  return (
    <div className="rounded-[12px] bg-amber-50 px-3 py-2 text-[13px] leading-5 text-amber-900" data-what-changes={rows.length}>
      <p className="font-semibold">{L('What it changes:', 'ما الذي يغيّره:')}</p>
      <ul className="list-disc ps-5">{rows.map((r) => <li key={r[0]} dir="auto">{L(r[0], r[1])}</li>)}</ul>
    </div>
  );
}

/** A small change is shown inside the sentence; one that rewrites most of it as two texts, one under the other. */
export function Change({ before, after, L }) {
  if (!before || !after || shareChanged(before, after) <= 0.4) return <ChangePreview changes={[{ before, after }]} L={L} legend />;
  const box = (title, words, look, tone) => <div className={`rounded-[12px] border p-2.5 ${look}`}><p className={`text-[12px] font-semibold leading-5 ${tone}`}>{title}</p><p className="break-words text-[14px] leading-6" dir="auto">{words}</p></div>;
  const now = box(L('Your text now', 'نصك الآن'), before, 'border-line bg-surface-wash', 'text-slate-700');
  const next = box(L('Suggested text', 'النص المقترح'), after, 'border-emerald-300 bg-emerald-50/60', 'text-emerald-800');
  // A whole page of old text would push the new one off the screen: the new one comes first then.
  return before.length > 900
    ? <div className="space-y-2" data-two-texts>{next}<details><summary className="min-h-[36px] cursor-pointer text-[13px] font-semibold leading-9">{L('See your text now', 'اعرض نصك الآن')}</summary>{now}</details></div>
    : <div className="space-y-2" data-two-texts>{now}{next}</div>;
}

/** The table that goes in, as it will stand in the document. */
function TableView({ rows }) {
  const [head, ...body] = rows.filter(isTableRow).map(rowCells);
  if (!head) return null;
  return (
    <div className="overflow-x-auto rounded-[10px] border border-line bg-card" tabIndex={0} role="region" aria-label="Table">
      <table className="w-full border-collapse text-[13px] leading-5" dir="ltr">
        <thead><tr>{head.map((c, i) => <th key={i} style={{ overflowWrap: 'normal', wordBreak: 'normal' }} className="border-b border-line bg-surface-wash p-2 text-start font-semibold">{c}</th>)}</tr></thead>
        <tbody>{body.map((r, i) => <tr key={i}>{r.map((c, k) => <td key={k} style={{ overflowWrap: 'normal', wordBreak: 'normal' }} className={`border-b border-line p-2 align-top ${c.length < 8 ? 'whitespace-nowrap' : ''}`}>{c}</td>)}</tr>)}</tbody>
      </table>
    </div>
  );
}

/** A result from the data file: its sentence and table for the results, and what it means after that. */
function ResultParts({ f, fix, words, editing, onWords, talk, onTalk, L }) {
  const box = 'space-y-1.5 rounded-[12px] border border-emerald-300 bg-emerald-50/60 p-2.5';
  const area = (value, onChange, label) => <textarea dir="auto" rows={Math.min(12, Math.max(4, Math.ceil(String(value).length / 38)))} className="input min-h-[110px] text-[15px] leading-6" value={value} onChange={(e) => onChange(e.target.value)} aria-label={label} />;
  return (
    <div className="space-y-2" data-result-parts>
      <div className={box}>
        <p className="text-[12px] font-semibold leading-5 text-emerald-800">{L('Goes into your results', 'يدخل في نتائجك')}</p>
        {editing ? area(words, onWords, L('The words for the results', 'كلمات النتائج')) : <p className="break-words text-[14px] leading-6" dir="auto">{words}</p>}
        <p className="pt-1 text-[13px] font-semibold leading-5" dir="auto">{fix.caption}</p>
        <TableView rows={fix.rows || []} />
        {fix.note && <p className="text-[12px] leading-5" dir="auto">{fix.note}</p>}
      </div>
      {fix.discuss && (
        <div className={box}>
          <label className="flex min-h-[36px] items-center gap-2 text-[13px] font-semibold leading-5 text-emerald-800">
            <input type="checkbox" className="h-4 w-4 shrink-0" checked={talk !== null} onChange={(e) => onTalk(e.target.checked ? fix.discuss : null)} /> {L('Also add this to your discussion', 'أضف هذا أيضًا إلى مناقشتك')}
          </label>
          {talk !== null && (editing ? area(talk, onTalk, L('The words for the discussion', 'كلمات المناقشة')) : <p className="break-words text-[14px] leading-6" dir="auto">{talk}</p>)}
        </div>
      )}
      {f.advise && <p className="text-[13px] leading-5"><b>{L('For your recommendations:', 'لتوصياتك:')}</b> {L(...f.advise)}</p>}
      {f.already?.length > 0 && (
        <details className="text-[13px] leading-5">
          <summary className="min-h-[36px] cursor-pointer font-semibold leading-9">{L('Your discussion already speaks of it. Check that it agrees.', 'مناقشتك تتحدث عنه بالفعل. تأكد من الاتفاق.')}</summary>
          {f.already.map((x) => <p key={x} className="mt-1 break-words rounded-[10px] bg-surface-wash p-2" dir="auto">{x}</p>)}
        </details>
      )}
    </div>
  );
}

/** One suggestion: "Add", or "Edit, then add" with a box right here (phone test, 25 Dec 2026). */
export default function Finding({ f, L, on, onDone, left: wasLeft = false }) {
  // Words typed here are kept on the phone with every key press, until they are added.
  const key = `add:${on.scope || ''}:${f.id}`;
  const kept = useState(() => typedWords(key))[0];
  const [text, setText] = useState(kept?.text ?? null); // null: the suggestion's own words
  const [answers, setAnswers] = useState(kept?.answers || {});
  // One answer needs no picking: its words are shown, and it goes in when the author adds it.
  const only = f.options?.length === 1;
  const [pick, setPick] = useState(kept?.pick ?? (only ? 0 : -1));
  const [note, setNote] = useState('');
  const [open, setOpen] = useState(false);
  const [made, setMade] = useState(''); // a sentence written for it when asked
  const keep = (change) => {
    const next = { text, answers, pick, ...change };
    if ('text' in change) setText(change.text);
    if ('answers' in change) setAnswers(change.answers);
    if ('pick' in change) setPick(change.pick);
    keepTyping(key, next.text === null && (next.pick < 0 || only) && !Object.values(next.answers).some((v) => v || v === null) ? undefined : next);
  };
  const asked = f.options ? f.options[pick]?.fix || null : f.fix || null;
  // The same change in one place only is a sentence like any other, and can be edited.
  const fix = asked?.kind === 'many' && asked.list.length === 1 ? { ...asked.list[0], why: asked.list[0].why || asked.why } : asked;
  const list = fix?.kind === 'many' ? fix.list : null;
  const result = fix?.kind === 'result' ? fix : null;
  // The sentence for the discussion: as suggested, as the author wrote it, or null when it stays out.
  const talk = !result?.discuss || answers.__talk === null ? null : answers.__talk ?? result.discuss;
  // Something the paper does not say, offered in brackets: its plain words go in when the author adds them.
  const plain = f.item?.ifTrue && !f.item.edited && f.item.plainText && !newBlanks(f.item.plainText).length ? f.item.plainText : null;
  const written = f.blank && String(answers[f.blank.abbr] || '').trim();
  const own = plain ?? (f.kind === 'review' ? wordsOf(f) : f.blank ? (written ? writeOut(f, written).text : null) : list ? null : (f.kind === 'item' && made) || (fix?.text ?? (made || null)));
  const names = list || result || f.blank || own === null ? [] : newBlanks(own, `${f.quote || ''} ${fix?.find || ''}`);
  const words = text ?? (own === null ? null : fillBlanks(own, answers));
  const editing = text !== null;
  const left = editing ? newBlanks(text, `${f.quote || ''} ${fix?.find || ''}`).length : names.filter((n) => !String(answers[n] || '').trim()).length;
  const can = on.put && (list || (words !== null && (words.trim() || own === '') && !left));
  const mine = Boolean(f.quote) && !f.blank && !f.options && !f.to && !f.tool && f.kind !== 'order';
  // Advice without words of its own: a sentence is written on request. Facts of the study are only the author's to put right.
  const canWrite = Boolean(on.write) && f.kind === 'item' && names.length > 0 && !editing && !made && hasKey();
  const canAsk = on.put && mine && own === null && !list && !editing && f.check === 'writing' && hasKey();
  const canEdit = on.put && !list && (own !== null || mine);
  const care = !editing && (f.item?.flag === 'numbers' || f.item?.flag === 'name' || f.care);
  const tool = f.tool || f.kind === 'ai-statement' ? on.tool?.(f) : null;
  const other = words === null && !canEdit && !list && !tool && !f.options && !f.blank && f.kind !== 'order' ? on.action(f) : null;
  const go = () => {
    setNote('');
    try {
      const { at, undo } = on.put(f, { ...(list ? {} : { words }), ...(f.blank ? { fix: { ...writeOut(f, written || f.blank.abbr) } } : result ? { fix: { ...result, discuss: talk || '' } } : fix ? { fix } : {}) });
      keepTyping(key, undefined);
      onDone(at && at !== 'replaced' && at !== 'your document' ? L(`Added ${/^(before|after|at|in|under)\b/.test(at) ? '' : 'to '}${at}, as a tracked change.`, `أُضيف إلى ${at} كتعديل متتبَّع.`) : L('Added to your document, as a tracked change.', 'أُضيف إلى مستندك كتعديل متتبَّع.'), undo);
    } catch (e) {
      if (e.kept) { setNote(e.message); return; }
      // The sentence it was about is not there any more: it leaves the list, and nothing is shown as a fault.
      keepTyping(key, undefined);
      on.leave(f, true);
      onDone(L('That sentence has been rewritten since, so this suggestion was taken off the list.', 'أُعيدت كتابة هذه الجملة، فحُذف هذا الاقتراح من القائمة.'), null, 'gone');
    }
  };
  const suggest = async () => {
    setNote('');
    try { setMade(canWrite ? await on.write(f) : await suggestSentence(f.quote, L(f.whyEn, f.whyAr) || L(f.en, f.ar), L)); } catch (e) { setNote(e.message || String(e)); }
  };
  return (
    <li className={wasLeft ? 'space-y-2' : 'space-y-2 rounded-[14px] border border-line p-3'} data-finding={f.id} data-level={f.level}>
      {!wasLeft && (
      <p className="flex items-start gap-2 text-[14px] font-semibold leading-5">
        <span className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${f.level === 'fix' ? 'bg-red-600' : 'bg-amber-500'}`} aria-hidden="true" />
        <span className="min-w-0 flex-1 break-words" dir="auto">
          {titled(f, L)}
          {f.level === 'fix' && <span className="ms-1.5 text-[12px] text-red-700">{L('important', 'مهم')}</span>}
        </span>
        {f.layer && <span className="shrink-0 rounded-full bg-slate-100 px-2 text-[11px] font-semibold leading-5 text-slate-700">{L(LAYERS[f.layer].en, LAYERS[f.layer].ar)}</span>}
      </p>
      )}
      {f.whyEn && <p className="text-[13px] leading-5" dir="auto">{L(f.whyEn, f.whyAr)}</p>}
      {f.options && !only && (
        <fieldset className="space-y-1.5">
          <legend className="text-[13px] font-semibold leading-5">{L(...(f.ask || ['Which one is true?', 'أيها الصحيح؟']))}</legend>
          {f.options.map((o, i) => (
            <label key={o.label} className={`flex min-h-[44px] cursor-pointer items-center gap-2.5 rounded-[12px] border px-3 py-1.5 text-[14px] leading-5 ${i === pick ? 'border-brand-700 bg-brand-100 font-semibold text-brand-800' : 'border-line'}`}>
              <input type="radio" name={f.id} checked={i === pick} onChange={() => keep({ pick: i, text: null, answers: {} })} className="h-4 w-4 shrink-0" /> <span dir="auto">{o.label}</span>
            </label>
          ))}
        </fieldset>
      )}
      {f.blank && !editing && (
        <label className="block text-[13px] font-semibold leading-5">{L(f.blank.en, f.blank.ar)}
          <input className="input mt-1 min-h-[44px] text-[15px] font-normal" dir="auto" value={answers[f.blank.abbr] || ''} onChange={(e) => keep({ answers: { ...answers, [f.blank.abbr]: e.target.value } })} />
        </label>
      )}
      {!editing && <Blanks names={names} answers={answers} onAnswer={(n, v) => keep({ answers: { ...answers, [n]: v } })} L={L} />}
      {result ? <ResultParts f={f} fix={result} words={words} editing={editing} onWords={(v) => keep({ text: v })} talk={talk} onTalk={(v) => keep({ answers: { ...answers, __talk: v } })} L={L} />
        : editing ? (
        <textarea dir="auto" autoFocus={!kept} onFocus={(e) => { if (e.target.selectionEnd === 0) e.target.setSelectionRange(e.target.value.length, e.target.value.length); }} rows={Math.min(12, Math.max(4, Math.ceil(text.length / 38)))} className="input min-h-[110px] text-[15px] leading-6" value={text} onChange={(e) => keep({ text: e.target.value })} aria-label={L('The words to add', 'الكلمات التي ستُضاف')} />
      ) : list ? <ChangePreview changes={list.slice(0, 3).map((x) => ({ before: x.find, after: x.text }))} L={L} legend />
        : words !== null ? <><Change before={f.quote || (fix?.kind === 'replace' ? fix.find : '')} after={words} L={L} />{f.quote && (f.kind === 'review' || f.kind === 'layer' || made) && <WhatChanges before={f.quote} after={words} L={L} />}</>
          : f.quote && <p className="break-words rounded-[10px] bg-surface-wash p-2 text-[13px] leading-5" dir="auto">{f.quote}</p>}
      {fix?.also?.length > 0 && !editing && <ChangePreview changes={fix.also.map((x) => ({ before: x.find, after: x.text }))} L={L} />}
      {list?.length > 3 && !editing && <p className="muted text-[13px] leading-5">{L(`And the same in ${list.length - 3} more places.`, `ومثل ذلك في ${list.length - 3} مواضع أخرى.`)}</p>}
      {f.rows?.length > 0 && (
        <details className="text-[13px] leading-5">
          <summary className="min-h-[32px] cursor-pointer font-semibold">{L(`Show all ${f.rows.length}`, `اعرض الكل (${f.rows.length})`)}</summary>
          <ul className="mt-1 list-disc space-y-1 ps-5">{f.rows.map((r, i) => <li key={i} dir="auto">{r}</li>)}</ul>
        </details>
      )}
      {((f.item?.ifTrue && !f.item.edited) || only) && !editing && <p className="text-[13px] leading-5 text-amber-800">{L('Your paper does not say this. Add it only if it is true.', 'ورقتك لا تقول هذا. أضفه فقط إن كان صحيحًا.')}</p>}
      {editing && left > 0 && <p className="text-[13px] leading-5 text-amber-800">{L('Put your own words in place of what stands in [brackets].', 'ضع كلماتك مكان ما بين [الأقواس].')}</p>}
      {f.item?.renumbers && !left && <p className="text-[13px] leading-5 text-amber-800">{L(`This gives a table or figure another number (${f.item.renumbers}). Look at its caption, the list of tables and every place that names it first.`, `هذا يغيّر رقم جدول أو شكل (${f.item.renumbers}). راجع عنوانه وقائمة الجداول وكل موضع يذكره أولًا.`)}</p>}
      {care && !left && !f.item?.renumbers && <p className="text-[13px] leading-5 text-amber-800">{f.careEn ? L(f.careEn, f.careAr) : L('It changes a number, a date or a name. Check it against your own records first.', 'يغيّر رقمًا أو تاريخًا أو اسمًا. راجعه مع سجلاتك أولًا.')}</p>}
      <div className="flex flex-wrap items-center gap-2">
        {f.kind === 'order' && f.byApp && on.order && (
          <BusyButton onClick={() => { try { const r = on.order(); onDone(r.said, r.undo); } catch (e) { setNote(e.message || String(e)); } }} icon={ListOrdered} busyLabel={L('Putting them in order…', 'أرتّبها…')} data-add className="mod-solid inline-flex min-h-[44px] items-center gap-1.5 rounded-full px-4 text-[14px] font-semibold">{L('Put all the numbers in order', 'رتّب كل الأرقام')}</BusyButton>
        )}
        {on.put && (list || own !== null || editing || f.options || f.blank) && (
          <BusyButton onClick={go} disabled={!can} icon={own === '' && !editing ? null : Plus} busyLabel={L('Adding…', 'أضيف…')} data-add className="mod-solid inline-flex min-h-[44px] items-center gap-1.5 rounded-full px-5 text-[14px] font-semibold disabled:opacity-50">
            {own === '' && !editing ? L('Take it out', 'احذفه') : L('Add', 'أضف')}
          </BusyButton>
        )}
        {canWrite && <BusyButton data-write onClick={suggest} icon={Sparkles} busyLabel={L('Writing…', 'أكتب…')} className="btn-soft inline-flex min-h-[44px] items-center gap-1.5 px-4 text-[14px]">{L('Write it from my paper', 'اكتبه من ورقتي')}</BusyButton>}
        {canAsk && <BusyButton data-suggest onClick={suggest} icon={Sparkles} busyLabel={L('Writing…', 'أكتب…')} className="mod-solid inline-flex min-h-[44px] items-center gap-1.5 rounded-full px-4 text-[14px] font-semibold">{L('Suggest a sentence', 'اقترح جملة')}</BusyButton>}
        {canEdit && !editing && <button type="button" data-edit onClick={() => keep({ text: words ?? f.quote })} className={`${own === null && !canAsk ? 'mod-solid rounded-full font-semibold' : 'btn-soft'} min-h-[44px] px-4 text-[14px]`}>{own === null ? L('Edit the sentence', 'عدّل الجملة') : L('Edit, then add', 'عدّل ثم أضف')}</button>}
        {!canEdit && on.put && f.options && pick < 0 && f.options.some((o) => o.fix && o.fix.kind !== 'many') && <button type="button" data-edit disabled className="btn-soft min-h-[44px] px-4 text-[14px] disabled:opacity-50">{L('Edit, then add', 'عدّل ثم أضف')}</button>}
        {editing && <button type="button" onClick={() => keep({ text: null })} className="btn-soft min-h-[44px] px-4 text-[14px]">{L('Cancel', 'إلغاء')}</button>}
        {tool && <button type="button" aria-expanded={open} onClick={() => setOpen((v) => !v)} className={`${open ? 'btn-soft' : 'mod-solid rounded-full font-semibold'} inline-flex min-h-[44px] items-center gap-1.5 px-4 text-[14px]`}>{open ? L('Close', 'أغلق') : L(tool.en, tool.ar)}</button>}
        {other && <button type="button" onClick={other.run} className="mod-solid inline-flex min-h-[44px] items-center gap-1.5 rounded-full px-4 text-[14px] font-semibold">{L(other.en, other.ar)}</button>}
        {wasLeft && <button type="button" data-bring-back onClick={() => on.leave(f, false)} className="btn-ghost ms-auto min-h-[44px] px-2 text-[13px] text-slate-600">{L('Put it back in the list', 'أعده إلى القائمة')}</button>}
        {!wasLeft && !(open && tool && /^Shorten/.test(tool.en)) && <button type="button" onClick={() => { keepTyping(key, undefined); on.leave(f, true); }} className="btn-ghost ms-auto min-h-[44px] px-2 text-[13px] text-slate-600">{L('Leave it', 'اتركه')}</button>}
      </div>
      {open && tool && <div className="border-t border-line pt-3" data-tool>{tool.body()}</div>}
      <CalmNote>{note}</CalmNote>
    </li>
  );
}
