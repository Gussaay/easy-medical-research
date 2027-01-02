import { useLocation } from 'react-router-dom';
import { resolveScope } from '../lib/projectscope.js';
import { originProjectId } from '../lib/projects.js';
import { usePick } from '../lib/pick.js';
import { useState } from 'react';
import { Download, Plus, Shapes, Trash2 } from 'lucide-react';
import { Page } from '../components/ui.jsx';
import { FigureCanvas, IconPicker } from '../components/FigureCanvas.jsx';
import { tabFromUrl } from '../lib/modules.js';
import { useArabic } from '../lib/lang.js';
import { getStore, uid, useStore } from '../lib/store.js';
import { saveToDevice } from '../lib/saveFile.js';
import { normalizeDataset } from '../lib/datacollection.js';
import { analysisArtifactFresh } from '../lib/analysisArtifacts.js';
import { iconSvgFile } from '../lib/iconLibrary.js';
import {
  ABSTRACT_TEMPLATES, DIAGRAM_DEFAULTS, DIAGRAM_FIELDS, DIAGRAM_TEMPLATES, abstractTemplate, diagramTemplate,
} from '../lib/diagrams.js';

// Figures studio: the medical icon library, the graphical abstract builder and
// study diagrams (CONSORT, STROBE, framework, DAG, timeline). Everything is drawn
// here as SVG and exported for a journal from the same canvas.
export default function Figures() {
  const arabic = useArabic();
  const L = (en, ar) => (arabic ? ar : en);
  const [tab, setTab] = useState(() => tabFromUrl(['icons', 'abstract', 'diagrams'], 'abstract'));
  const tabs = [
    ['abstract', L('Graphical abstract', 'الملخص المصور')],
    ['diagrams', L('Study diagrams', 'مخططات الدراسة')],
    ['icons', L('Medical icons', 'الأيقونات الطبية')],
  ];
  return (
    <Page title={L('Figures & icons', 'الأشكال والأيقونات')} subtitle={L('Graphical abstracts, study diagrams, icons', 'ملخصات مصورة ومخططات وأيقونات')}>
      <div className="flex flex-wrap gap-2" role="tablist">
        {tabs.map(([id, label]) => (
          <button key={id} role="tab" aria-selected={tab === id}
            className={`chip ${tab === id ? 'bg-brand-700 text-white' : 'bg-slate-100 text-slate-600'}`}
            onClick={() => setTab(id)}>{label}</button>
        ))}
      </div>
      {tab === 'icons' && <IconLibrary L={L} />}
      {tab === 'abstract' && <FigureList kind="abstract" L={L} />}
      {tab === 'diagrams' && <FigureList kind="diagram" L={L} />}
    </Page>
  );
}

function IconLibrary({ L }) {
  const [picked, setPicked] = useState(null);
  const [colour, setColour] = useState('#0f6e6a');
  const [note, setNote] = useState('');
  const save = async () => {
    try {
      setNote(await saveToDevice(new Blob([iconSvgFile(picked, colour)], { type: 'image/svg+xml' }), `${picked.name}.svg`));
    } catch (e) { setNote(e.message); }
  };
  return (
    <section className="card space-y-3">
      <p className="muted text-sm leading-relaxed">
        {L(
          'Over 700 medical icons: people, conditions, medicines, devices, places. Free for any use, including journals and posters. Tap one to save it, or add icons straight into a graphical abstract.',
          'أكثر من 700 أيقونة طبية: أشخاص وحالات وأدوية وأجهزة وأماكن. مجانية لأي استخدام، بما فيه المجلات والملصقات. المس أيقونة لحفظها، أو أضفها مباشرة إلى ملخص مصور.',
        )}
      </p>
      {picked && (
        <div className="flex items-center gap-3 rounded-2xl border border-line bg-paper p-3">
          <svg viewBox="0 0 48 48" className="h-20 w-20 shrink-0" color={colour} fill={colour} dangerouslySetInnerHTML={{ __html: picked.svg }} />
          <div className="min-w-0 flex-1 space-y-2">
            <p className="truncate font-bold">{picked.label}</p>
            <div className="flex flex-wrap items-center gap-2">
              <input type="color" value={colour} onChange={(e) => setColour(e.target.value)} aria-label={L('Icon colour', 'لون الأيقونة')} className="h-9 w-11 rounded border border-line" />
              <button className="btn-primary px-3 text-sm" onClick={save}><Download size={15} /> {L('Save SVG', 'احفظ SVG')}</button>
            </div>
            {note && <p className="text-[13px] font-semibold text-brand-800">{note}</p>}
          </div>
        </div>
      )}
      <IconPicker L={L} onPick={(icon) => { setPicked(icon); setNote(''); }} />
    </section>
  );
}

function prefillAbstract(projectId) {
  const proposals = getStore('proposals') || [];
  const projects = getStore('projects') || [];
  const active = projects.find((x) => x.id === projectId);
  const p = active ? proposals.find((x) => x?.projectId === active.id) : null;
  const last = getStore('lastResult');
  const resultDataset=normalizeDataset((getStore('datasets',[])||[]).find(d=>d?.id===last?.datasetId));
  const fresh=analysisArtifactFresh(last,resultDataset);
  const pico = p?.pico || {};
  const question = p?.chain?.f?.question ? p.chain.f.question : pico.population && pico.outcome
    ? `Among ${pico.population}${pico.intervention ? `, does ${pico.intervention}` : ''} change ${pico.outcome}?`
    : '';
  return {
    title: active?.name || p?.title || '',
    question,
    method: p?.sampleSizeText ? `Sample: ${p.sampleSizeText}` : '',
    result: active && last?.projectId === active.id && fresh ? last.line || '' : '',
  };
}

function FigureList({ kind, L }) {
  const [figures, setFigures] = useStore('figures', []);
  const [openId, setOpenId] = useState(null);
  const [making, setMaking] = useState(false);
  const { pathname, search } = useLocation();
  const [projects] = useStore('projects', []);
  const picked = usePick();
  const [active] = useStore('activeProject', null);
  const projectId = resolveScope({ pathname, search, projects, picked, origin: originProjectId(pathname, search), active }).project?.id || null;
  const mine = figures.filter((f) => f.kind === kind && (f.projectId || null) === projectId).sort((a, b) => (b.updated || 0) - (a.updated || 0));
  const open = mine.find((f) => f.id === openId) || null;


  const save = (doc) => setFigures((getStore('figures') || []).map((f) => (f.id === doc.id ? doc : f)));
  const create = (name, template, templateId) => {
    if (projectId && !getStore('projects', []).some(p => p?.id === projectId)) return;
    const doc = { id: uid(), kind, template: templateId, name, projectId, credit: true, updated: Date.now(), ...template };
    setFigures([doc, ...(getStore('figures') || [])]);
    setOpenId(doc.id);
    setMaking(false);
  };
  const remove = (id) => {
    if (!window.confirm(L('Delete this figure?', 'حذف هذا الشكل؟'))) return;
    setFigures((getStore('figures') || []).filter((f) => f.id !== id));
    if (openId === id) setOpenId(null);
  };

  if (open) {
    return (
      <section className="card space-y-3">
        <div className="flex items-center gap-2">
          <button className="text-[13px] font-bold text-brand-800" onClick={() => setOpenId(null)}>{L('All figures', 'كل الأشكال')}</button>
          <input className="input min-w-0 flex-1" value={open.name} onChange={(e) => save({ ...open, name: e.target.value })} aria-label={L('Figure name', 'اسم الشكل')} />
        </div>
        <FigureCanvas doc={open} onChange={save} L={L} />
      </section>
    );
  }

  return (
    <>
      <section className="card space-y-3">
        <p className="muted text-sm leading-relaxed">
          {kind === 'abstract'
            ? L('A graphical abstract is the one picture a journal shows with your paper. Start from a template, then move, edit and add icons. Save it at the size the journal asks for.',
              'الملخص المصور هو الصورة التي تعرضها المجلة مع ورقتك. ابدأ من قالب، ثم حرّك وعدّل وأضف أيقونات. احفظه بالمقاس الذي تطلبه المجلة.')
            : L('Flow diagrams and frameworks that reviewers expect. Type your numbers, draw it, then fix any box by tapping it.',
              'مخططات التدفق والأطر التي يتوقعها المراجعون. اكتب أرقامك وارسم المخطط، ثم عدّل أي مربع بلمسه.')}
        </p>
        {!making && (
          <button className="btn-primary w-full" onClick={() => setMaking(true)}>
            <Plus size={17} /> {kind === 'abstract' ? L('New graphical abstract', 'ملخص مصور جديد') : L('New study diagram', 'مخطط دراسة جديد')}
          </button>
        )}
        {making && (kind === 'abstract'
          ? <NewAbstract projectId={projectId} L={L} onCreate={create} onCancel={() => setMaking(false)} />
          : <NewDiagram L={L} onCreate={create} onCancel={() => setMaking(false)} />)}
      </section>
      {mine.length > 0 && (
        <section className="card space-y-2">
          <h2 className="font-extrabold">{L('Your figures', 'أشكالك')}</h2>
          {mine.map((f) => (
            <div key={f.id} className="flex items-center gap-2 rounded-2xl border border-line bg-white p-2.5">
              <Shapes size={18} className="shrink-0 text-brand-700" />
              <button className="min-w-0 flex-1 truncate text-start font-bold" onClick={() => setOpenId(f.id)}>{f.name}</button>
              <button className="rounded-full p-2 text-slate-500 hover:bg-slate-100" aria-label={L('Delete', 'حذف')} onClick={() => remove(f.id)}><Trash2 size={16} /></button>
            </div>
          ))}
        </section>
      )}
    </>
  );
}

function NewAbstract({ projectId, L, onCreate, onCancel }) {
  const [template, setTemplate] = useState('three');
  const [fields, setFields] = useState(() => prefillAbstract(projectId));
  const field = (key, label, hint) => (
    <label className="block">
      <span className="muted text-[12px] font-bold">{label}</span>
      <textarea className="input mt-0.5 min-h-[56px]" value={fields[key]} placeholder={hint} onChange={(e) => setFields({ ...fields, [key]: e.target.value })} />
    </label>
  );
  return (
    <div className="space-y-2.5">
      <div className="flex flex-wrap gap-2">
        {ABSTRACT_TEMPLATES.map((t) => (
          <button key={t.id} className={`chip ${template === t.id ? 'bg-brand-700 text-white' : 'bg-slate-100 text-slate-600'}`} onClick={() => setTemplate(t.id)}>{L(t.en, t.ar)}</button>
        ))}
      </div>
      {field('title', L('Title', 'العنوان'), L('Short study title', 'عنوان قصير للدراسة'))}
      {field('question', L('Question', 'السؤال'), L('What did you want to know?', 'ماذا أردت أن تعرف؟'))}
      {field('method', L('What you did', 'ما الذي فعلته'), L('Design, setting, number of participants', 'التصميم والمكان وعدد المشاركين'))}
      {field('result', L('Key result', 'النتيجة الأساسية'), L('For example: zinc cut diarrhoea by 1 day (95% CI 0.5 to 1.4)', 'مثال: قلل الزنك مدة الإسهال يومًا (95% CI 0.5 إلى 1.4)'))}
      <p className="muted text-[12px] font-semibold">
        {L('The key result fills in from your last analysis when there is one. You can change every word later.', 'تُملأ النتيجة من آخر تحليل أجريته إن وجد. يمكنك تغيير كل كلمة لاحقًا.')}
      </p>
      <div className="flex gap-2">
        <button className="btn-primary flex-1" onClick={() => onCreate(fields.title || L('Graphical abstract', 'ملخص مصور'), abstractTemplate(template, fields), template)}>{L('Draw it', 'ارسمه')}</button>
        <button className="btn-soft" onClick={onCancel}>{L('Cancel', 'إلغاء')}</button>
      </div>
    </div>
  );
}

function NewDiagram({ L, onCreate, onCancel }) {
  const [template, setTemplate] = useState('consort');
  const [values, setValues] = useState(() => ({ ...DIAGRAM_DEFAULTS.consort }));
  const datasets = getStore('datasets') || [];
  const records = datasets[0]?.records?.length || 0;
  const pick = (id) => { setTemplate(id); setValues({ ...DIAGRAM_DEFAULTS[id] }); };
  const useDataset = () => {
    if (template === 'consort') setValues({ ...values, randomised: records });
    else setValues({ ...values, analysed: records, included: values.included || records });
  };
  const name = L(DIAGRAM_TEMPLATES.find((t) => t.id === template).en, DIAGRAM_TEMPLATES.find((t) => t.id === template).ar);
  return (
    <div className="space-y-2.5">
      <div className="flex flex-wrap gap-2">
        {DIAGRAM_TEMPLATES.map((t) => (
          <button key={t.id} className={`chip ${template === t.id ? 'bg-brand-700 text-white' : 'bg-slate-100 text-slate-600'}`} onClick={() => pick(t.id)}>{L(t.en, t.ar)}</button>
        ))}
      </div>
      {records > 0 && (template === 'consort' || template === 'strobe') && (
        <button className="btn-soft w-full text-sm" onClick={useDataset}>
          {template === 'consort'
            ? L(`Use my dataset: ${records} records as randomised`, `استخدم بياناتي: ${records} سجلًا كعدد العشوائيين`)
            : L(`Use my dataset: ${records} records as analysed`, `استخدم بياناتي: ${records} سجلًا كعدد المحللين`)}
        </button>
      )}
      <div className="grid grid-cols-2 gap-2">
        {DIAGRAM_FIELDS[template].map(([key, en, type, ar]) => (
          <label key={key} className="block">
            <span className="muted text-[12px] font-bold">{L(en, ar)}</span>
            <input type={type === 'text' ? 'text' : 'number'} className="input mt-0.5" value={values[key] ?? ''} onChange={(e) => setValues({ ...values, [key]: type === 'text' ? e.target.value : (e.target.value === '' ? '' : Number(e.target.value)) })} />
          </label>
        ))}
      </div>
      <p className="muted text-[12px] font-semibold">{L('Leave a number empty and its box shows "…" for you to fill later.', 'اترك الرقم فارغًا ليظهر "…" في مربعه لتملأه لاحقًا.')}</p>
      <div className="flex gap-2">
        <button className="btn-primary flex-1" onClick={() => onCreate(name, diagramTemplate(template, values), template)}>{L('Draw it', 'ارسمه')}</button>
        <button className="btn-soft" onClick={onCancel}>{L('Cancel', 'إلغاء')}</button>
      </div>
    </div>
  );
}
