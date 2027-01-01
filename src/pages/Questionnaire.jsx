import { useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { workflowToolUrl } from '../lib/workflowNavigation.js';
import { ArrowDown, ArrowUp, ArrowRight, ClipboardList, FileDown, Pencil, Plus, Smartphone, Sparkles, Trash2 } from 'lucide-react';
import { BusyButton, ErrorNote, Page } from '../components/ui.jsx';
import DoneLine from '../components/DoneLine.jsx';
import { useDataProject } from '../components/ProjectPick.jsx';
import { FIELD_TYPES } from '../lib/datacollection.js';
import { PARTS, WAYS, aboutChild, columnName, makeQuestions, readSuggestions, suggestPrompt, toPaper, toXlsform, varsFromText } from '../lib/questionnaire.js';
import { attachData } from '../lib/projectdata.js';
import { markdownToDocx } from '../lib/docx.js';
import { parseJsonReply } from '../lib/fixes.js';
import { ask, hasKey } from '../lib/ai.js';
import { useArabic } from '../lib/lang.js';
import { saveToDevice } from '../lib/saveFile.js';
import { studyOf } from '../lib/studies.js';
import { getStore, setStore, uid, useStore } from '../lib/store.js';

const TYPE_AR = { text: 'نص', number: 'رقم', date: 'تاريخ', choice: 'اختيار واحد', multi: 'عدة اختيارات', yesno: 'نعم / لا', scale: 'مقياس 1 إلى 5' };

/** One question, opened to change its words, the kind of answer and the choices. */
function Question({ f, n, L, onSave, onRemove, onMove, first, last }) {
  const [draft, setDraft] = useState(null);
  const typeName = (id) => L(FIELD_TYPES.find((t) => t.id === id)?.name || 'Text', TYPE_AR[id] || 'نص');
  if (!draft) {
    return (
      <li className="flex items-start gap-2.5 px-3.5 py-3" data-question={f.name}>
        <span className="muted w-6 shrink-0 text-end text-[14px] font-semibold leading-6">{n}.</span>
        <div className="min-w-0 flex-1">
          <p className="text-[15px] font-semibold leading-6 [overflow-wrap:anywhere]" dir="auto">{f.ask || f.label}</p>
          <p className="muted text-[13px] leading-5 [overflow-wrap:anywhere]" dir="auto">{typeName(f.type)}{f.options?.length ? `: ${f.options.join(', ')}` : ''}</p>
          {f.check && <p className="text-[13px] leading-5 text-amber-800">{L('Read these words: they are only a first try.', 'اقرأ هذه الصياغة: هي محاولة أولى فقط.')}</p>}
        </div>
        <button type="button" onClick={() => setDraft({ ask: f.ask || f.label, type: f.type, options: (f.options || []).join('\n') })} className="grid h-11 w-11 shrink-0 place-items-center rounded-full text-brand-800 hover:bg-brand-100" aria-label={L(`Change question ${n}`, `غيّر السؤال ${n}`)}>
          <Pencil size={18} aria-hidden="true" />
        </button>
      </li>
    );
  }
  const lists = ['choice', 'multi'].includes(draft.type);
  const options = draft.options.split('\n').map((o) => o.trim()).filter(Boolean);
  return (
    <li className="space-y-3 bg-surface-wash px-3.5 py-3" data-question-open={f.name}>
      <label className="block text-[13px] font-semibold">{L('The question', 'السؤال')}
        <textarea className="input mt-1 min-h-[84px]" dir="auto" value={draft.ask} onChange={(e) => setDraft({ ...draft, ask: e.target.value })} />
      </label>
      <label className="block text-[13px] font-semibold">{L('How it is answered', 'كيف يُجاب')}
        <select className="input mt-1" value={draft.type} onChange={(e) => setDraft({ ...draft, type: e.target.value })}>
          {FIELD_TYPES.map((t) => <option key={t.id} value={t.id}>{typeName(t.id)}</option>)}
        </select>
      </label>
      {lists && (
        <label className="block text-[13px] font-semibold">{L('The choices, one on each line', 'الاختيارات، واحد في كل سطر')}
          <textarea className="input mt-1 min-h-[96px]" dir="auto" value={draft.options} onChange={(e) => setDraft({ ...draft, options: e.target.value })} />
        </label>
      )}
      {lists && options.length < 2 && <p className="text-[13px] leading-5 text-amber-800">{L('Write at least two choices.', 'اكتب اختيارين على الأقل.')}</p>}
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" disabled={!draft.ask.trim() || (lists && options.length < 2)} onClick={() => { const { check, ...rest } = f; onSave({ ...rest, ask: draft.ask.trim(), type: draft.type, options: lists ? options : [] }); setDraft(null); }}
          className="btn-primary min-h-[46px] px-5 text-[14px]">{L('Save', 'حفظ')}</button>
        <button type="button" onClick={() => setDraft(null)} className="btn-ghost min-h-[46px] px-3 text-[14px]">{L('Cancel', 'إلغاء')}</button>
        <span className="flex-1" />
        <button type="button" disabled={first} onClick={() => onMove(-1)} className="btn-ghost min-h-[44px] px-2.5" aria-label={L('Move up', 'انقل لأعلى')}><ArrowUp size={18} aria-hidden="true" /></button>
        <button type="button" disabled={last} onClick={() => onMove(1)} className="btn-ghost min-h-[44px] px-2.5" aria-label={L('Move down', 'انقل لأسفل')}><ArrowDown size={18} aria-hidden="true" /></button>
        <button type="button" onClick={onRemove} className="btn-ghost min-h-[44px] px-2.5 text-red-700" aria-label={L('Remove this question', 'احذف هذا السؤال')}><Trash2 size={18} aria-hidden="true" /></button>
      </div>
    </li>
  );
}

/**
 * A questionnaire made from what the study measures, then changed question by question, printed, sent to
 * KoboToolbox or filled here. It is the project's own data form, so the answers go straight to the analysis.
 */
export default function Questionnaire() {
  const arabic = useArabic();
  const L = (en, ar) => (arabic ? ar : en);
  const navigate = useNavigate();
  const project = useDataProject();
  const [params] = useSearchParams();
  const [datasets] = useStore('datasets', []);
  const [proposals] = useStore('proposals', []);
  const list = (Array.isArray(datasets) ? datasets : []).filter(Boolean);
  const proposal = (Array.isArray(proposals) ? proposals : []).filter((p) => p && project && p.projectId === project.id).sort((a, b) => (b.updated || b.at || 0) - (a.updated || a.at || 0))[0] || null;
  const mine = (d) => (project ? d.projectId === project.id || d.id === project.dataId : !d.projectId);
  const made = list.filter((d) => d.way && mine(d)).sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0))[0] || null;
  // The empty form a project already has takes the questions, so there is never a second one beside it.
  const empty = !made && project ? list.find((d) => mine(d) && !(d.records || []).length && d.projectId === project.id) || null : null;
  const f = proposal?.chain?.f || {};
  const planned = useMemo(() => {
    const vars = (f.vars || []).filter((x) => String(x?.name || '').trim());
    return vars.length ? vars : varsFromText(proposal?.variables || '');
  }, [proposal]); // eslint-disable-line react-hooks/exhaustive-deps
  const about = [project?.name, project?.title, proposal?.title, f.question, f.P].filter(Boolean).join(' ');
  const [way, setWay] = useState(() => (/\bobserv|\bwatch|\bchecklist/i.test(`${f.collect || ''}`) ? 'observe' : 'interview'));
  const [typed, setTyped] = useState('');
  const [topic, setTopic] = useState('');
  const [said, setSaid] = useState(null);
  const [error, setError] = useState('');
  const [more, setMore] = useState(null);
  const child = made ? Boolean(made.child) : aboutChild(`${about} ${topic} ${typed}`, f.P);

  const save = (next) => setStore('datasets', [next, ...(getStore('datasets', []) || []).filter((d) => d && d.id !== next.id)]);
  const make = () => {
    const vars = [...planned, ...varsFromText(typed)];
    const name = proposal?.title || topic.trim() || project?.name || L('My questionnaire', 'استبياني');
    const form = { ...(empty || { id: uid(), createdAt: Date.now(), records: [] }), name, way, child, fields: makeQuestions({ vars, way, child }), ...(project ? { projectId: project.id } : {}), ...(proposal ? { proposalId: proposal.id } : {}) };
    save(form);
    if (project && !project.dataId && !project.dataDeclined && studyOf(project) === 'data') attachData(project, form);
  };
  const change = (fields, text = '') => { const was = made; save({ ...made, fields }); setSaid(text ? { n: Date.now(), text, undo: () => save(was) } : null); };
  const answers = made?.records?.length || 0;
  const slug = String(made?.name || 'questionnaire').replace(/[^\p{L}\p{N}]+/gu, '-').slice(0, 50);
  const keep = async (work, ok) => {
    setError('');
    try { await work(); setSaid({ n: Date.now(), text: ok, undo: null }); } catch (e) { setError(e.message || String(e)); }
  };
  const paper = () => keep(() => saveToDevice(markdownToDocx(toPaper(made.name, made.fields, made.way), made.name), `${slug}.docx`), L('The Word file is saved. Print it, or change it in Word.', 'حُفظ ملف Word. اطبعه أو عدّله في Word.'));
  const kobo = () => keep(async () => {
    const XLSX = await import('xlsx');
    const sheets = toXlsform(made.name, made.fields);
    const book = XLSX.utils.book_new();
    for (const id of ['survey', 'choices', 'settings']) XLSX.utils.book_append_sheet(book, XLSX.utils.json_to_sheet(sheets[id]), id);
    await saveToDevice(new Blob([XLSX.write(book, { type: 'array', bookType: 'xlsx' })], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), `${slug}-kobo.xlsx`);
  }, L('The Kobo file is saved. In KoboToolbox choose New, then Upload an XLSForm.', 'حُفظ ملف Kobo. في KoboToolbox اختر «جديد» ثم «ارفع XLSForm».'));
  const suggest = async () => {
    setError('');
    try {
      const reply = await ask(suggestPrompt({ title: made.name, aims: [f.question, f.general, ...[].concat(f.aims || [])].filter(Boolean).join('\n'), fields: made.fields, way: made.way, child }), { json: true });
      setMore(readSuggestions(parseJsonReply(reply), made.fields));
    } catch (e) { setError(e.message || String(e)); }
  };
  const add = (q) => { const { why, ...x } = q; change([...made.fields, { ...x, name: columnName(x.label, new Set(made.fields.map((y) => y.name))) }], L('Added at the end.', 'أُضيف في الآخر.')); setMore((m) => (m || []).filter((y) => y !== q)); };

  if (!made) {
    const ready = planned.length + varsFromText(typed).length;
    return (
      <Page title={L('Questionnaire', 'الاستبيان')}>
        <p className="text-[15px] leading-6">{L('Tell me what your study measures and I write one question for each, ready to print, to fill on a phone, or to change.', 'أخبرني بما تقيسه دراستك فأكتب سؤالًا لكل منها، جاهزًا للطباعة أو الملء على الهاتف أو التعديل.')}</p>
        <fieldset>
          <legend className="mb-2 text-[15px] font-semibold">{L('How will you collect the answers?', 'كيف ستجمع الإجابات؟')}</legend>
          <div className="overflow-hidden rounded-[16px] border border-line bg-card" role="radiogroup">
            {WAYS.map((w, i) => (
              <button key={w.id} type="button" role="radio" aria-checked={way === w.id} data-way={w.id} onClick={() => setWay(w.id)} className={`flex min-h-[58px] w-full items-center gap-3 px-3.5 py-2 text-start ${i ? 'border-t border-line' : ''} ${way === w.id ? 'bg-brand-50' : ''}`}>
                <span className={`grid h-5 w-5 shrink-0 place-items-center rounded-full border-2 ${way === w.id ? 'border-brand-700' : 'border-line-strong'}`}>{way === w.id && <span className="h-2.5 w-2.5 rounded-full bg-brand-700" />}</span>
                <span className="min-w-0"><span className="block text-[15px] font-semibold leading-6">{L(w.en, w.ar)}</span><span className="muted block text-[13px] leading-5">{L(w.say, w.sayAr)}</span></span>
              </button>
            ))}
          </div>
        </fieldset>
        {planned.length > 0 ? (
          <section className="card space-y-1.5" data-planned={planned.length}>
            <h2 className="text-[15px] font-semibold">{L(`${planned.length} things to measure, from your proposal`, `${planned.length} أشياء للقياس، من مقترحك`)}</h2>
            <p className="text-[14px] leading-6 [overflow-wrap:anywhere]" dir="auto">{planned.map((v) => v.name).join(', ')}</p>
          </section>
        ) : (
          <label className="block text-[15px] font-semibold">{L('What is your study about?', 'ما موضوع دراستك؟')}
            <input className="input mt-1.5 font-normal" dir="auto" value={topic} onChange={(e) => setTopic(e.target.value)} placeholder={L('For example: anaemia in school children', 'مثال: فقر الدم لدى أطفال المدارس')} />
          </label>
        )}
        <label className="block text-[15px] font-semibold">{planned.length ? L('Anything else to ask? (optional)', 'أي شيء آخر تسأل عنه؟ (اختياري)') : L('What will you measure? One on each line', 'ماذا ستقيس؟ واحد في كل سطر')}
          <textarea className="input mt-1.5 min-h-[130px] font-normal" dir="auto" value={typed} onChange={(e) => setTyped(e.target.value)} placeholder={L('Age in months\nSex\nMother\u2019s education\nWater source', 'العمر بالأشهر\nالجنس\nتعليم الأم\nمصدر الماء')} />
        </label>
        <button type="button" disabled={!ready} onClick={make} className="btn-primary min-h-[52px] w-full text-[16px]">{L('Make my questionnaire', 'أنشئ استبياني')} <ArrowRight size={18} className="flip-rtl" aria-hidden="true" /></button>
      </Page>
    );
  }
  let n = 0;
  return (
    <Page title={L('Questionnaire', 'الاستبيان')}>
      <div>
        <h2 className="text-[17px] font-bold leading-6 [overflow-wrap:anywhere]" dir="auto">{made.name}</h2>
        <p className="muted text-[14px] leading-5">{L(`${made.fields.length} questions`, `${made.fields.length} أسئلة`)}{answers ? L(` \u00b7 ${answers} answered forms`, ` \u00b7 ${answers} استمارات مملوءة`) : ''}</p>
      </div>
      <button type="button" onClick={() => navigate(workflowToolUrl(`/data?form=${encodeURIComponent(made.id)}`, project?.id, params.get('fromStage') || 'data'))} data-collect className="btn-primary min-h-[52px] w-full text-[15px]"><ClipboardList size={18} aria-hidden="true" /> {answers ? L('Carry on collecting here', 'تابع الجمع هنا') : L('Collect the answers here', 'اجمع الإجابات هنا')}</button>
      <div className="grid grid-cols-2 gap-2">
        <BusyButton icon={FileDown} size={17} onClick={paper} busyLabel={L('Making it…', 'أُعدّه…')} className="btn-soft min-h-[50px] px-3 text-[14px]">{L('Word, to print', 'Word للطباعة')}</BusyButton>
        <BusyButton icon={Smartphone} size={17} onClick={kobo} busyLabel={L('Making it…', 'أُعدّه…')} className="btn-soft min-h-[50px] px-3 text-[14px]">{L('Kobo, on phones', 'Kobo على الهواتف')}</BusyButton>
      </div>
      {said && <DoneLine key={said.n} text={said.text} undo={said.undo} L={L} />}
      <ErrorNote error={error} />
      {answers > 0 && <p className="rounded-[14px] bg-amber-50 px-3.5 py-2.5 text-[14px] leading-5 text-amber-900">{L('Answers are in already. Change the words if you must, but a removed question loses its answers.', 'توجد إجابات بالفعل. غيّر الصياغة عند الحاجة، لكن حذف سؤال يفقد إجاباته.')}</p>}
      {PARTS.map((p) => {
        const here = made.fields.filter((x) => (x.part || 'more') === p.id);
        if (!here.length) return null;
        return (
          <section key={p.id}>
            <h3 className="mb-1.5 px-1 text-[15px] font-semibold">{L(p.en, p.ar)}</h3>
            <ol className="divide-y divide-line overflow-hidden rounded-[16px] border border-line bg-card">
              {here.map((x, i) => {
                n += 1;
                const swap = (by) => { const a = made.fields.indexOf(x); const b = made.fields.indexOf(here[i + by]); const next = [...made.fields]; [next[a], next[b]] = [next[b], next[a]]; change(next); };
                return <Question key={x.name} f={x} n={n} L={L} first={!i} last={i === here.length - 1} onMove={swap}
                  onSave={(y) => change(made.fields.map((z) => (z === x ? y : z)), L('Changed.', 'تم التغيير.'))}
                  onRemove={() => change(made.fields.filter((z) => z !== x), L('Question removed.', 'حُذف السؤال.'))} />;
              })}
            </ol>
          </section>
        );
      })}
      <AddQuestion L={L} onAdd={add} />
      {hasKey() && (
        <section className="card space-y-3">
          <p className="text-[14px] leading-6">{L('The AI can suggest questions your objectives need and that are not asked yet. Only the title, the objectives and the names of your questions are sent.', 'يمكن للذكاء الاصطناعي اقتراح أسئلة تحتاجها أهدافك ولم تُسأل بعد. لا يُرسل إلا العنوان والأهداف وأسماء أسئلتك.')}</p>
          <BusyButton icon={Sparkles} size={17} onClick={suggest} busyLabel={L('Thinking…', 'أفكر…')} className="btn-soft min-h-[48px] w-full px-4 text-[14px]">{L('Suggest more questions', 'اقترح أسئلة أخرى')}</BusyButton>
          {more && !more.length && <p className="text-[14px] leading-6">{L('Nothing more to suggest.', 'لا اقتراحات أخرى.')}</p>}
          {more?.map((q) => (
            <div key={q.name} className="space-y-2 rounded-[14px] border border-line p-3">
              <p className="text-[15px] font-semibold leading-6" dir="auto">{q.ask}</p>
              <p className="muted text-[13px] leading-5" dir="auto">{[q.options.join(', '), q.why].filter(Boolean).join(' \u00b7 ')}</p>
              <div className="flex gap-2">
                <button type="button" onClick={() => add(q)} className="btn-primary min-h-[44px] px-5 text-[14px]">{L('Add', 'أضف')}</button>
                <button type="button" onClick={() => setMore(more.filter((y) => y !== q))} className="btn-ghost min-h-[44px] px-3 text-[14px]">{L('Leave it', 'اتركه')}</button>
              </div>
            </div>
          ))}
        </section>
      )}
    </Page>
  );
}

function AddQuestion({ L, onAdd }) {
  const [text, setText] = useState('');
  const go = (e) => {
    e.preventDefault();
    const words = text.trim();
    if (!words) return;
    onAdd({ label: words.replace(/[?؟]\s*$/, '').slice(0, 60), ask: words, type: 'text', part: 'more', required: false, options: [], min: '', max: '' });
    setText('');
  };
  return (
    <form onSubmit={go} className="flex gap-2">
      <input className="input min-w-0 flex-1" dir="auto" value={text} onChange={(e) => setText(e.target.value)} aria-label={L('A new question', 'سؤال جديد')} placeholder={L('Write your own question', 'اكتب سؤالك')} />
      <button type="submit" disabled={!text.trim()} className="btn-soft min-h-[48px] shrink-0 px-4 text-[14px]"><Plus size={17} aria-hidden="true" /> {L('Add', 'أضف')}</button>
    </form>
  );
}
