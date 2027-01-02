import { useMemo, useState } from 'react';
import { BookOpenCheck, Check, ChevronDown, Loader2, Sparkles, Trash2, Upload } from 'lucide-react';
import { BusyButton, ErrorNote } from './ui.jsx';
import DoneLine from './DoneLine.jsx';
import { useAiReady } from './AiLocked.jsx';
import { PAPER_ACCEPT } from '../lib/filetypes.js';
import { uploadError, withLimit } from '../lib/uploaderror.js';
import { readManuscriptFile } from '../lib/manuscript.js';
import { keepFile } from '../lib/projectfiles.js';
import { getStore } from '../lib/store.js';
import { addPart, guideOf, guideSays, GUIDE_KINDS, headingsOf, keepGuide, partFrame, partsAgainst, readGuide } from '../lib/guide.js';
import { cleanLook } from '../lib/doclook.js';
import { frontIds, hasCover } from '../lib/front.js';
import { listInDoc } from '../lib/abbrlist.js';
import { abstracts } from '../lib/arabicabstract.js';
import { writeItems } from '../lib/itemwrite.js';

const RULE_IN_FILE = new Set(['font', 'size', 'heading', 'line', 'margins', 'numbers', 'align']);

/**
 * The institution's guideline for a proposal or a thesis: uploaded, read into its rules, shown with the
 * words each rule came from, and followed. A missing part has the same three buttons as every finding.
 * onPut(fn, label): the thesis only, fn(doc) returns { doc, id } and gives back { undo }.
 * onParts(parts): the proposal only, the parts its guideline adds; covered: the names of the parts its steps write.
 */
export default function GuideCard({ kind, project, doc = null, proposal = null, covered = [], text = null, words = 0, onPut, onParts, onLine, onShow, L }) {
  const kept = guideOf(project, kind);
  const [read, setRead] = useState(null);
  const [original,setOriginal]=useState(null); // just read, not yet used
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [open, setOpen] = useState(kind === 'thesis');
  const [done, setDone] = useState(null);
  const [name, nameAr] = GUIDE_KINDS[kind];
  const upload = async (file) => {
    if (!file) return;
    const scopeOwner=getStore('account',null)?.uid||'';
    setBusy(true); setError(''); setDone(null);
    try {
      const sourceText=await withLimit(readManuscriptFile(file));
      if ((getStore('account',null)?.uid||'')!==scopeOwner || !(getStore('projects',[])||[]).some(x=>x.id===project.id)) throw Error('Project or account changed; nothing was imported.');
      const got = readGuide(sourceText);
      if (!guideSays(got)) throw new Error(L('I found no rules in this file. If it is a scanned picture, ask for the Word file or a PDF whose text can be selected.', 'لم أجد قواعد في هذا الملف. إن كان صورة ممسوحة فاطلب ملف Word أو PDF يمكن تحديد نصه.'));
      setRead({ ...got, name: file.name, at: Date.now(), ...(kind==='proposal'?{sourceText}:{}), previous: kept ? [...(kept.previous||[]),{name:kept.name,at:kept.at}] : [], scopeOwner }); setOriginal(file);setOpen(true);
    } catch (e) { setError(uploadError(e, L)); }
    setBusy(false);
  };
  const use = async () => {
    const owner=getStore('account',null)?.uid||'';
    if(owner!==read.scopeOwner||!(getStore('projects',[])||[]).some(x=>x.id===project.id))throw Error('Project or account changed; nothing was saved.');
    const {scopeOwner,...keptRead}=read;
    keepGuide(project.id, kind, keptRead);
    let undo = null;
    if (kind === 'thesis' && doc && Object.keys(read.look).length) undo = onPut((d) => ({ doc: { ...d, look: cleanLook({ ...(d.look || {}), ...read.look }), at: Date.now() }, id: '' }), L('Formatting from the guideline', 'التنسيق من الدليل'))?.undo;
    setDone({ text: kind === 'thesis' ? `${L('In use: your document now has this formatting.', 'مُستخدم: أصبح مستندك بهذا التنسيق.')}${read.look.numbers ? ` ${L('An uploaded Word file keeps its own page numbers.', 'يحتفظ ملف Word المرفوع بأرقام صفحاته.')}` : ''}` : L('In use: the steps, the AI and the Word file now follow it.', 'مُستخدم: تتبعه الآن الخطوات والذكاء الاصطناعي وملف Word.'), undo });
    setRead(null);
    if(kind==='proposal'&&original){try { await keepFile(project.id,original,`Guideline-${read.at}-${original.name}`,{artifact:'proposal guideline',version:String(read.at),preserveVersion:true,expectedOwner:owner}); }catch{setError(L('Guideline rules and extracted text saved; keep your original file because the device copy could not be retained.','حُفظت القواعد والنص المستخرج؛ احتفظ بالملف الأصلي إذ تعذّر حفظ نسخة على الجهاز.'));} setOriginal(null);}
  };
  const pick = (label, strong) => (
    <label className={`${strong ? 'btn-primary' : 'btn-soft'} inline-flex min-h-[44px] cursor-pointer items-center justify-center gap-2 px-4 text-[14px]`}>
      {busy ? <Loader2 size={16} className="animate-spin" aria-hidden="true" /> : <Upload size={16} aria-hidden="true" />} {busy ? L('Reading it', 'أقرأه') : label}
      <input type="file" accept={PAPER_ACCEPT} className="hidden" disabled={busy} data-testid={`guide-${kind}`} onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; upload(f); }} />
    </label>
  );
  const guide = read || kept;
  if (!guide) {
    return (
      <section className="space-y-2 rounded-[16px] border border-line bg-surface-wash p-3" data-guide="none">
        <p className="flex items-center gap-2 text-[14px] font-semibold"><BookOpenCheck size={17} aria-hidden="true" /> {L(name, nameAr)}</p>
        <p className="text-[13px] leading-5">{L('Optional: upload your institution’s rules (PDF or Word), or continue using the standard structure. Detected requirements are shown for your review before use.', 'اختياري: ارفع دليل مؤسستك (PDF أو Word) أو تابع بالهيكل القياسي. تُعرض المتطلبات المكتشفة للمراجعة قبل الاستخدام.')}</p>
        {pick(L('Upload the guideline', 'ارفع الدليل'), false)}
        <ErrorNote error={error} />
      </section>
    );
  }
  const rules = guide.rules.length > 0 ? (
            <ul className="divide-y divide-line">
              {guide.rules.map((r) => (
                <li key={r.key} className="py-1.5 text-[14px] leading-5" data-rule={r.key}>
                  <span className="flex flex-wrap gap-x-3"><span className="flex-1 whitespace-nowrap">{L(r.en, r.ar)}</span><b dir="ltr">{r.value}</b></span>
                  <span className="muted block text-[12px] leading-4" dir="auto">“{r.quote}”</span>
                </li>
              ))}
            </ul>
          ) : <p className="text-[13px]">{L('It names no font, size or spacing.', 'لا يذكر خطًا أو حجمًا أو تباعدًا.')}</p>;
  return (
    <section className="space-y-3 rounded-[16px] border border-line bg-card p-3" data-guide={read ? 'read' : 'used'}>
      <button type="button" onClick={() => setOpen(!open)} aria-expanded={open} className="flex min-h-[44px] w-full items-center gap-2 text-start">
        <BookOpenCheck size={18} className="shrink-0" aria-hidden="true" />
        <span className="min-w-0 flex-1"><b className="block text-[14px] leading-5">{L(name, nameAr)}</b><span className="muted block text-[12px] leading-4 [overflow-wrap:anywhere]" dir="auto">{guide.name}</span></span>
        <ChevronDown size={16} className={`shrink-0 transition-transform ${open ? 'rotate-180' : ''}`} aria-hidden="true" />
      </button>
      {done && <DoneLine key={done.text} text={done.text} undo={done.undo} L={L} />}
      {open && (
        <>
          {read && <p className="text-[14px] font-semibold">{L('This is what I read. Please check it, then use it.', 'هذا ما قرأته. راجعه ثم استخدمه.')}</p>}
          {guide.sourceText && <details className="text-[12px]"><summary className="min-h-[44px] cursor-pointer py-2">{L('Original extracted guideline text','نص الدليل الأصلي المستخرج')}</summary><p className="whitespace-pre-wrap break-words">{guide.sourceText}</p></details>}
          {read ? rules : <details><summary className="min-h-[44px] cursor-pointer py-2.5 text-[14px] font-semibold">{L(`The ${guide.rules.length} rules I read`, `القواعد التي قرأتها: ${guide.rules.length}`)}</summary>{rules}</details>}
          {read ? (
            <>
              {guide.parts.length > 0 && <p className="text-[13px] leading-5"><b>{L('Parts it asks for: ', 'الأجزاء المطلوبة: ')}</b>{guide.parts.map((p) => p.name).join(', ')}</p>}
              <div className="flex flex-wrap gap-2">
                <BusyButton onClick={use} className="btn-primary min-h-[44px] px-5 text-[14px]">{L('Use it', 'استخدمه')}</BusyButton>
                <button type="button" onClick={() => setRead(null)} className="btn-ghost min-h-[44px] px-4 text-[14px]">{L('Do not use it', 'لا تستخدمه')}</button>
              </div>
            </>
          ) : (
            <>
              <After guide={guide} {...{ kind, project, doc, proposal, covered, text, words, onPut, onParts, onLine, onShow, L }} />
              <div className="flex flex-wrap gap-2 border-t border-line pt-3">
                {pick(L('Another file', 'ملف آخر'), false)}
                <button type="button" onClick={() => { keepGuide(project.id, kind, null); setDone(null); }} className="btn-ghost inline-flex min-h-[44px] items-center gap-2 px-3 text-[14px]"><Trash2 size={15} aria-hidden="true" /> {L('Stop using it', 'أوقف استخدامه')}</button>
              </div>
            </>
          )}
          <ErrorNote error={error} />
        </>
      )}
    </section>
  );
}

/** What the document has of what the guideline asks, and a ready text for each part it lacks. */
function After({ guide, kind, project, doc, proposal, covered, text, words, onPut, onParts, onLine, onShow, L }) {
  const ai = useAiReady();
  const [texts, setTexts] = useState({}); // drafts, by part
  const [editing, setEditing] = useState('');
  const [said, setSaid] = useState({});
  const [error, setError] = useState('');
  const left = guide.left || [];
  const body = useMemo(() => (text ? text() : ''), [text ? doc : null, proposal]); // eslint-disable-line react-hooks/exhaustive-deps
  const parts = useMemo(() => {
    if (kind === 'thesis') {
      if (!doc) return [];
      const abs = abstracts(doc);
      return partsAgainst(guide, headingsOf(doc), {
        title: hasCover(doc.front) || frontIds(doc).cover.length > 0 || undefined, ...(doc.front?.ack ? { ack: true } : {}), ...(listInDoc(doc) ? { abbreviations: true } : {}), ...(abs?.ar ? { arabic: true } : {}),
      }).map((p) => (p.id === 'title' && !p.found ? { ...p, page: true } : p));
    }
    if (!body) return null;
    // A part one of the steps writes is said by that step while it is empty, not here as well.
    return partsAgainst(guide, [...covered, ...body.split('\n').filter((l) => /^#{1,3}\s/.test(l)).map((l) => l.replace(/^#+\s*(?:\d+\.\s*)?/, ''))], { title: true });
  }, [guide, doc, body, kind]);
  if (!parts) return <p className="text-[13px] leading-5">{L('At the last step I check your proposal against the parts it asks for.', 'في الخطوة الأخيرة أقارن مقترحك بالأجزاء المطلوبة.')}</p>;
  const missing = parts.filter((p) => (!p.found || said[p.id]) && !left.includes(p.id));
  const byWord = parts.filter((p) => p.word);
  const count = kind === 'thesis' ? words : (body.match(/\S+/g) || []).length;
  const leave = (id, on) => keepGuide(project.id, kind, { ...guide, left: on ? [...left, id] : left.filter((x) => x !== id) });
  const add = (p) => {
    const t = (texts[p.id] ?? partFrame(p)).trim();
    if (kind === 'thesis') {
      const r = onPut((d) => addPart(d, p, t, { why: L(`${p.name}: asked for by the guideline`, `${p.name}: يطلبه الدليل`) }), p.name);
      setSaid((x) => ({ ...x, [p.id]: { text: L(`${p.name} is in your document now.`, `أصبح ${p.name} في مستندك.`), undo: r?.undo } }));
    } else {
      const before = proposal.guideParts || [];
      onParts([...before.filter((x) => x.id !== p.id), { id: p.id, name: p.name, text: t }]);
      setSaid((x) => ({ ...x, [p.id]: { text: L(`${p.name} is in your proposal now.`, `أصبح ${p.name} في مقترحك.`), undo: () => onParts(before) } }));
    }
    setEditing('');
  };
  const elsewhere = { arabic: ['front', L('Make it from your abstract', 'أنشئه من ملخصك')], abbreviations: ['abbreviations', L('Make it from your text', 'أنشئها من نصك')] };
  const write = async () => {
    setError('');
    try {
      const items = missing.filter((p) => !said[p.id] && !(kind === 'thesis' && (elsewhere[p.id] || p.page || p.id === 'ack')) && !['declaration', 'references', 'appendices'].includes(p.id)).map((p) => ({ key: p.id, en: `${p.name} (the guideline says: ${p.quote})`, section: p.name }));
      if (items.length) { const out = await writeItems(items, body, L('the guideline of the author\'s institution', 'دليل مؤسسة الباحث'), L); setTexts((x) => ({ ...x, ...out })); }
    } catch (e) { setError(e.message || String(e)); }
  };
  const fmt = guide.rules.filter((r) => RULE_IN_FILE.has(r.key)).length;
  return (
    <div className="space-y-3 border-t border-line pt-3">
      {fmt > 0 && kind === 'proposal' && <p className="text-[13px] leading-5">{L('The Word file of your proposal is made with this formatting.', 'يُنشأ ملف Word لمقترحك بهذا التنسيق.')}</p>}
      {guide.words > 0 && count > 0 && <p className={`text-[13px] leading-5 ${count > guide.words ? 'font-semibold text-amber-800' : ''}`} data-guide-words>{L(`About ${count.toLocaleString('en')} words now, and the guideline allows ${guide.words.toLocaleString('en')}.`, `نحو ${count.toLocaleString('en')} كلمة الآن، والدليل يسمح بـ ${guide.words.toLocaleString('en')}.`)}</p>}
      {parts.length > 0 && missing.filter((p) => !said[p.id]).length === 0 && <p className="flex items-center gap-2 text-[14px] font-semibold text-emerald-700"><Check size={16} aria-hidden="true" /> {L('Every part it asks for is there or left by you.', 'كل جزء مطلوب موجود أو تركته أنت.')}</p>}
      {missing.length > 0 && (
        <div className="space-y-2">
          <p className="text-[14px] font-semibold">{L(`Asked for and not found: ${missing.filter((p) => !said[p.id]).length}`, `مطلوب وغير موجود: ${missing.filter((p) => !said[p.id]).length}`)}</p>
          {ai && <BusyButton onClick={write} icon={Sparkles} busyLabel={L('Writing', 'أكتب')} className="btn-soft inline-flex min-h-[44px] items-center gap-2 px-4 text-[14px]">{kind === 'thesis' ? L('Write them from my paper', 'اكتبها من ورقتي') : L('Write them from my proposal', 'اكتبها من مقترحي')}</BusyButton>}
          <ErrorNote error={error} />
          {missing.map((p) => (
            <div key={p.id} className="space-y-2 rounded-[14px] border border-line p-3" data-guide-part={p.id}>
              <p className="text-[14px] font-semibold">{p.name}</p>
              {said[p.id] ? <DoneLine text={said[p.id].text} undo={said[p.id].undo} onBack={() => setSaid((x) => { const y = { ...x }; delete y[p.id]; return y; })} L={L} /> : kind === 'thesis' && (elsewhere[p.id] || p.page || p.id === 'ack') ? (
                <div className="flex flex-wrap gap-2">
                  <button type="button" className="btn-primary min-h-[44px] px-4 text-[14px]" onClick={() => (elsewhere[p.id] ? onLine(elsewhere[p.id][0]) : onShow(''))}>{elsewhere[p.id]?.[1] || L('Fill it in under Download', 'املأه من زر التنزيل')}</button>
                  <button type="button" className="btn-ghost min-h-[44px] px-4 text-[14px]" onClick={() => leave(p.id, true)}>{L('Leave it', 'اتركه')}</button>
                </div>
              ) : (
                <>
                  {editing === p.id
                    ? <textarea autoFocus rows={5} dir="auto" className="input w-full text-[14px] leading-6" value={texts[p.id] ?? partFrame(p)} onChange={(e) => setTexts({ ...texts, [p.id]: e.target.value })} />
                    : <p className="whitespace-pre-line rounded-[12px] bg-surface-wash p-2.5 text-[14px] leading-6" dir="auto">{texts[p.id] ?? partFrame(p)}</p>}
                  <div className="flex flex-wrap gap-2">
                    <BusyButton onClick={() => add(p)} className="btn-primary min-h-[44px] px-5 text-[14px]">{L('Add', 'أضف')}</BusyButton>
                    {editing !== p.id && <button type="button" className="btn-soft min-h-[44px] px-4 text-[14px]" onClick={() => setEditing(p.id)}>{L('Edit, then add', 'عدّل ثم أضف')}</button>}
                    <button type="button" className="btn-ghost min-h-[44px] px-4 text-[14px]" onClick={() => { setEditing(''); leave(p.id, true); }}>{L('Leave it', 'اتركه')}</button>
                  </div>
                </>
              )}
            </div>
          ))}
        </div>
      )}
      {left.length > 0 && <p className="text-[13px] leading-5">{L('Left by you: ', 'تركته أنت: ')}{parts.filter((p) => left.includes(p.id)).map((p) => <button key={p.id} type="button" onClick={() => leave(p.id, false)} className="me-2 min-h-[40px] font-semibold text-brand-800 underline">{p.name} ({L('bring back', 'أعده')})</button>)}</p>}
      {byWord.length > 0 && <p className="muted text-[12px] leading-4">{L(`${byWord.map((p) => p.name).join(', ')}: Word makes ${byWord.length > 1 ? 'these' : 'this'} itself from its References tab, once the text is final.`, `${byWord.map((p) => p.name).join('، ')}: ينشئها Word من تبويب المراجع بعد اكتمال النص.`)}</p>}
    </div>
  );
}
