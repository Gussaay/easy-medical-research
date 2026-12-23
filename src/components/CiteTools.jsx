import { useMemo, useRef, useState } from 'react';
import { BookMarked, Loader2, Quote, Search, ShieldCheck, Stethoscope } from 'lucide-react';
import { Fold } from './ReadingParts.jsx';
import { ErrorNote } from './ui.jsx';
import { AiLockedNote, AiUseNote, useAiReady } from './AiLocked.jsx';
import { useArabic } from '../lib/lang.js';
import { useThesisPart } from '../lib/thesisStore.js';
import { ask } from '../lib/ai.js';
import { parseJsonReply } from '../lib/fixes.js';
import { atQuery, insertCitation, matchPapers } from '../lib/citeInsert.js';
import { applyHealthFix, citationHealth } from '../lib/citationHealth.js';
import { collectionCheckFromReply, collectionCheckPrompt, libraryTags, papersFor } from '../lib/chapterCollections.js';

const short = (p) => {
  const a = (p.authors || [])[0];
  const name = !a ? '' : typeof a === 'string' ? a.split(/[\s,]+/)[0] : a.family || a.last || a.name || '';
  return `${name}${name ? ', ' : ''}${p.year || 'n.d.'}`;
};

// The chapter's text box, with @cite and "Cite the selected text". Only papers
// already in the Library can be cited; the chapter's collection comes first.
// The citation follows the chapter's own style, the reference list gains the
// entry, and the abstract's words behind the sentence are kept with it.
export function CiteTextarea({ chapter, onBody, references, setReferences, library = [], collection = '' }) {
  const arabic = useArabic();
  const L = (en, ar) => (arabic ? ar : en);
  const box = useRef(null);
  const [caret, setCaret] = useState({ start: 0, end: 0 });
  const [picker, setPicker] = useState(false);
  const [find, setFind] = useState('');
  const [last, setLast] = useState(null);
  const [support, setSupport] = useThesisPart('thesisCiteSupport', {});
  const body = String(chapter.body || '');
  const at = caret.start === caret.end ? atQuery(body, caret.start) : null;
  const selected = caret.end > caret.start ? body.slice(caret.start, caret.end) : '';
  const own = papersFor(library, collection);
  const pool = own.length ? [...own, ...library.filter((p) => !own.includes(p))] : library;
  const query = at ? at.query : find;
  const options = (at || picker) ? matchPapers(pool, query, 6) : [];

  const track = (e) => setCaret({ start: e.target.selectionStart, end: e.target.selectionEnd });
  const cite = (paper) => {
    const r = insertCitation({ body, start: caret.start, end: caret.end, at, paper, references, styleFrom: references });
    onBody(r.body);
    if (r.added) setReferences(r.references);
    const list = Array.isArray(support?.[chapter.id]) ? support[chapter.id] : [];
    const entry = { at: Date.now(), marker: r.marker, claim: r.support.claim, paperId: paper.id || '', title: paper.title, passages: r.support.passages, note: r.support.note, page: '' };
    setSupport({ ...(support || {}), [chapter.id]: [...list, entry].slice(-60) });
    setLast({ marker: r.marker, title: paper.title, added: r.added, passages: r.support.passages, note: r.support.note });
    setPicker(false); setFind('');
    setCaret({ start: 0, end: 0 });
  };
  const kept = Array.isArray(support?.[chapter.id]) ? support[chapter.id] : [];
  const setPage = (i, page) => setSupport({ ...(support || {}), [chapter.id]: kept.map((k, j) => (j === i ? { ...k, page } : k)) });

  return (
    <div className="mt-2 space-y-1.5">
      <textarea
        ref={box} className="input min-h-[120px]" value={body} dir="auto"
        placeholder={L('Paste the chapter text. Use ## for subheadings, - for bullets, **bold**. Type @ and an author or title word to cite a paper from your Library.', 'الصق نص الفصل. استخدم ## للعناوين الفرعية، و- للنقاط، و**للخط العريض**. اكتب @ وكلمة من اسم المؤلف أو العنوان لتستشهد بورقة من مكتبتك.')}
        onChange={(e) => { onBody(e.target.value); track(e); }}
        onSelect={track} onKeyUp={track} onClick={track}
      />
      {selected.trim().length >= 8 && !picker && (
        <button type="button" className="btn-soft inline-flex min-h-[36px] items-center gap-1.5 px-3 text-[13px]" onMouseDown={(e) => e.preventDefault()} onClick={() => setPicker(true)}>
          <Quote size={14} /> {L('Cite the selected text', 'استشهد للنص المحدد')}
        </button>
      )}
      {picker && (
        <div className="flex items-center gap-2">
          <Search size={15} className="text-slate-500" />
          <input className="input flex-1" value={find} autoFocus onChange={(e) => setFind(e.target.value)} placeholder={L('Author, year or title word', 'المؤلف أو السنة أو كلمة من العنوان')} />
          <button type="button" className="btn-ghost px-2 text-[13px]" onClick={() => setPicker(false)}>{L('Cancel', 'إلغاء')}</button>
        </div>
      )}
      {(at || picker) && (
        <div className="rounded-2xl border border-line bg-card p-1.5">
          {!library.length ? <p className="muted p-1.5 text-[13px]">{L('Your Library is empty. Save papers there first; only saved papers can be cited.', 'مكتبتك فارغة. احفظ الأوراق فيها أولًا؛ لا يمكن الاستشهاد إلا بالأوراق المحفوظة.')}</p>
            : !options.length ? <p className="muted p-1.5 text-[13px]">{L('No paper in your Library fits. Try another word.', 'لا توجد ورقة في مكتبتك تطابق. جرّب كلمة أخرى.')}</p>
              : options.map((p) => (
                <button key={p.id || p.title} type="button" className="block w-full rounded-xl px-2 py-1.5 text-start text-[13px] hover:bg-slate-50" onMouseDown={(e) => e.preventDefault()} onClick={() => cite(p)}>
                  <span className="font-semibold" dir="auto">{p.title}</span> <span className="muted">({short(p)}){own.includes(p) ? L(' · this chapter\'s sources', ' · مصادر هذا الفصل') : ''}</span>
                </button>
              ))}
        </div>
      )}
      {last && (
        <div className="rounded-2xl bg-surface-wash p-2.5 text-[13px]">
          <p className="font-semibold" dir="auto">{L(`Cited ${last.marker}: ${last.title}.`, `تم الاستشهاد ${last.marker}: ${last.title}.`)} {last.added ? L('Added to the reference list.', 'أُضيف إلى قائمة المراجع.') : L('It was already in the list, so its number is reused.', 'كان في القائمة من قبل، فاستُخدم رقمه نفسه.')}</p>
          {last.passages.length ? <p className="mt-1" dir="auto">{L('Its abstract says: ', 'يقول ملخصه: ')}<i>“{last.passages[0]}”</i></p>
            : <p className="muted mt-1">{L(last.note, 'لا توجد جملة في الملخص تطابق هذا الادعاء بوضوح. راجع النص الكامل.')}</p>}
        </div>
      )}
      {kept.length > 0 && (
        <details className="text-[13px]">
          <summary className="cursor-pointer font-bold text-brand-800">{L(`Where each citation comes from (${kept.length})`, `من أين جاء كل استشهاد (${kept.length})`)}</summary>
          <ul className="mt-1.5 space-y-1.5">
            {kept.map((k, i) => (
              <li key={`${k.at}-${i}`} className="rounded-xl bg-slate-50 p-2">
                <p dir="auto"><b>{k.marker}</b> {k.title}</p>
                {k.passages?.length ? <p className="mt-0.5" dir="auto"><i>“{k.passages[0]}”</i></p> : <p className="muted mt-0.5">{L('No matching abstract sentence; check the full text.', 'لا توجد جملة مطابقة في الملخص؛ راجع النص الكامل.')}</p>}
                <label className="mt-1 flex items-center gap-2 text-[12px]">{L('Page in the full text', 'الصفحة في النص الكامل')}
                  <input className="input w-24 py-1" value={k.page || ''} onChange={(e) => setPage(i, e.target.value.slice(0, 12))} />
                </label>
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}

// One Library tag per chapter: the papers the AI may read for this chapter.
export function ChapterSources({ chapter, library = [] }) {
  const arabic = useArabic();
  const L = (en, ar) => (arabic ? ar : en);
  const ready = useAiReady();
  const [picks, setPicks] = useThesisPart('thesisChapterSources', {});
  const tag = (picks && picks[chapter.id]) || '';
  const tags = useMemo(() => libraryTags(library), [library]);
  const papers = papersFor(library, tag);
  const [busy, setBusy] = useState(false);
  const [out, setOut] = useState(null);
  const [error, setError] = useState('');
  if (!tags.length) return null;
  const run = async () => {
    setBusy(true); setError(''); setOut(null);
    try {
      const json = parseJsonReply(await ask(collectionCheckPrompt(chapter, papers)));
      if (!json) throw new Error(L('The AI reply could not be read. Try again.', 'تعذرت قراءة رد الذكاء الاصطناعي. حاول مرة أخرى.'));
      setOut(collectionCheckFromReply(json, chapter, papers));
    } catch (e) { setError(e.message); }
    setBusy(false);
  };
  return (
    <div className="mt-2 space-y-1.5 rounded-2xl border border-line p-2.5">
      <label className="flex flex-wrap items-center gap-2 text-[13px] font-bold">
        <BookMarked size={14} className="text-brand-700" /> {L('Sources for this chapter', 'مصادر هذا الفصل')}
        <select className="input w-auto py-1 text-[13px]" value={tag} onChange={(e) => { setPicks({ ...(picks || {}), [chapter.id]: e.target.value }); setOut(null); }}>
          <option value="">{L('No collection', 'بلا مجموعة')}</option>
          {tags.map((t) => <option key={t.tag} value={t.tag}>{`${t.tag} (${t.count})`}</option>)}
        </select>
      </label>
      {tag && <p className="muted text-[12px]">{L(`The AI reads only these ${papers.length} papers for this chapter, and @cite offers them first. Tag papers in the Library to change the collection.`, `يقرأ الذكاء الاصطناعي هذه الأوراق الـ${papers.length} فقط لهذا الفصل، ويعرضها @cite أولًا. أضف وسومًا للأوراق في المكتبة لتغيير المجموعة.`)}</p>}
      {tag && String(chapter.body || '').trim() && papers.length > 0 && (ready ? (
        <>
          <button type="button" className="btn-soft inline-flex min-h-[36px] items-center gap-1.5 px-3 text-[13px]" disabled={busy} onClick={run}>
            {busy ? <Loader2 size={14} className="animate-spin" /> : <ShieldCheck size={14} />} {L('Check the chapter against these sources', 'افحص الفصل مقابل هذه المصادر')}
          </button>
          <AiUseNote />
        </>
      ) : <AiLockedNote />)}
      <ErrorNote error={error} />
      {out && (
        <div className="space-y-1.5 text-[13px]">
          <p className="font-semibold">{L(`${out.supported.length} sentence${out.supported.length === 1 ? '' : 's'} backed in the papers' own words, ${out.unsupported.length} that none of them backs.`, `${out.supported.length} جملة يسندها نص الأوراق نفسه، و${out.unsupported.length} لا تسندها أي منها.`)}{out.dropped ? L(` ${out.dropped} more were dropped because the quote was not in the abstract or the sentence was not in the chapter.`, ` وحُذفت ${out.dropped} أخرى لأن الاقتباس ليس في الملخص أو الجملة ليست في الفصل.`) : ''}</p>
          {out.supported.map((s, i) => (
            <div key={i} className="rounded-xl bg-green-50 p-2" dir="auto"><p>{s.sentence}</p><p className="muted mt-0.5">{short(s.paper)}: <i>“{s.quote}”</i></p></div>
          ))}
          {out.unsupported.map((s, i) => <p key={`u${i}`} className="rounded-xl bg-amber-50 p-2" dir="auto">{s}</p>)}
          <p className="muted text-[12px]">{L('This checks only the abstracts saved in your Library. It writes nothing and adds no source.', 'يفحص هذا الملخصات المحفوظة في مكتبتك فقط. لا يكتب شيئًا ولا يضيف مصدرًا.')}</p>
        </div>
      )}
    </div>
  );
}

// One panel over the thesis references, each line with its fix.
export function CitationHealthPanel({ chapters, references, setReferences, library = [] }) {
  const arabic = useArabic();
  const L = (en, ar) => (arabic ? ar : en);
  const [open, setOpen] = useState(false);
  const h = useMemo(() => citationHealth(chapters, references, library), [chapters, references, library]);
  const note = !h.refs ? L('Paste the reference list first', 'الصق قائمة المراجع أولًا')
    : L(`${h.refs} references, ${h.fix} to fix, ${h.look} to look at`, `${h.refs} مرجعًا، ${h.fix} للإصلاح، و${h.look} للمراجعة`);
  return (
    <div id="health">
      <Fold icon={Stethoscope} open={open} onToggle={() => setOpen(!open)} title={L('Citation health', 'صحة الاستشهادات')} note={note}>
        {!h.items.length ? <p className="muted text-sm">{h.refs ? L('Nothing to fix or look at in the references and citations.', 'لا شيء للإصلاح أو المراجعة في المراجع والاستشهادات.') : L('Paste the chapters and the reference list, and the panel reads them here.', 'الصق الفصول وقائمة المراجع، وتقرأها اللوحة هنا.')}</p> : (
          <ul className="space-y-1.5">
            {h.items.map((i) => (
              <li key={i.id} className={`rounded-2xl p-2.5 text-[13px] ${i.tone === 'fix' ? 'bg-red-50' : 'bg-amber-50'}`}>
                <p className="font-semibold" dir="auto">{L(i.en, i.ar)}</p>
                {i.text && <p className="mt-0.5" dir="auto"><i>{i.text}</i></p>}
                {i.ref && i.kind !== 'missing' && <p className="muted mt-0.5" dir="auto">{i.ref.raw.slice(0, 110)}</p>}
                <p className="muted mt-0.5">{L(i.fix, i.fixAr)}</p>
                {i.action && (
                  <button type="button" className="btn-soft mt-1 min-h-[32px] px-3 text-[12px]" onClick={() => setReferences(applyHealthFix(references, i))}>
                    {i.action === 'add-doi' ? L('Add the DOI', 'أضف DOI') : L('Remove the second copy', 'احذف النسخة الثانية')}
                  </button>
                )}
              </li>
            ))}
          </ul>
        )}
        <p className="muted text-[12px]">{L(`${h.linked} of ${h.refs} references are linked to a paper in your Library; retraction and preprint marks come from the Library's own check. A mark is something to look at, never a verdict on a paper.`, `${h.linked} من ${h.refs} مرجعًا مرتبطة بورقة في مكتبتك؛ علامات السحب والنسخ الأولية من فحص المكتبة نفسه. العلامة أمر للمراجعة، لا حكم على الورقة.`)}</p>
      </Fold>
    </div>
  );
}
