import { ErrorReport } from '../components/ui.jsx';
import { useState } from 'react';
import { CheckCircle2, ChevronLeft, Download, FileUp, MessageSquareText, Send, UserCheck } from 'lucide-react';
import { Link } from 'react-router-dom';
import { Page, CopyButton } from '../components/ui.jsx';
import { tabFromUrl } from '../lib/modules.js';
import { useArabic } from '../lib/lang.js';
import { getStore, useStore } from '../lib/store.js';
import { saveToDevice } from '../lib/saveFile.js';
import { formatReference } from '../lib/citations.js';
import { assembleDocument } from '../lib/proposal.js';
import { pathwayById } from '../lib/pathways.js';
import { commentItems, responseListText, roundNumber, roundSummary } from '../lib/commentRound.js';
import { SIGN_OFF, buildFeedback, buildReviewPack, parseFeedback, parseReviewPack, signOffSummary } from '../lib/review.js';

const saveJson = (data, name) => saveToDevice(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }), name);
const fileName = (text) => (text || 'project').toLowerCase().replace(/[^a-z0-9؀-ۿ]+/gi, '-').replace(/^-|-$/g, '').slice(0, 40) || 'project';

// Supervisor mode. Files travel by WhatsApp or email, so it works without
// accounts: the student sends a review pack, the supervisor sends feedback.
export default function Supervisor() {
  const arabic = useArabic();
  const L = (en, ar) => (arabic ? ar : en);
  const [tab, setTab] = useState(() => tabFromUrl(['send', 'review', 'feedback'], 'send'));
  const tabs = [
    ['send', L('Send for review', 'إرسال للمراجعة')],
    ['review', L('I am the supervisor', 'أنا المشرف')],
    ['feedback', L('Read feedback', 'قراءة الملاحظات')],
  ];
  return (
    <Page title={L('Supervisor review', 'مراجعة المشرف')} subtitle={L('Send your work, get comments and a sign-off', 'أرسل عملك واستلم الملاحظات والاعتماد')}>
      <Link to="/comment-round" className="card flex items-center gap-3">
        <MessageSquareText size={20} className="shrink-0 text-brand-800" aria-hidden="true" />
        <span className="min-w-0 flex-1">
          <span className="block text-[15px] font-semibold">{L('Comments inside the Word file', 'الملاحظات داخل ملف Word')}</span>
          <span className="muted block text-[13px] leading-snug">{L('Upload the chapter with the supervisor’s comments, and take back the file with tracked changes plus the response letter.', 'ارفع الفصل وفيه ملاحظات المشرف، واستلم الملف بالتعديلات المتتبعة وخطاب الرد.')}</span>
        </span>
        <ChevronLeft size={18} className="flip-rtl shrink-0 text-slate-400" aria-hidden="true" />
      </Link>
      <div className="flex flex-wrap gap-2" role="tablist">
        {tabs.map(([id, label]) => (
          <button key={id} role="tab" aria-selected={tab === id}
            className={`chip ${tab === id ? 'bg-brand-700 text-white' : 'bg-slate-100 text-slate-600'}`}
            onClick={() => setTab(id)}>{label}</button>
        ))}
      </div>
      {tab === 'send' && <SendPack L={L} />}
      {tab === 'review' && <ReviewPack L={L} />}
      {tab === 'feedback' && <ReadFeedback L={L} />}
    </Page>
  );
}

function SendPack({ L }) {
  const [projects] = useStore('projects', []);
  const [settings, setSettings] = useStore('settings', {});
  const [projectId, setProjectId] = useState(() => getStore('activeProject', null) || projects[0]?.id || '');
  const [proposalId, setProposalId] = useState(() => getStore('proposals', [])[0]?.id || '');
  const [note, setNote] = useState('');
  const [done, setDone] = useState('');
  const proposals = getStore('proposals', []);
  const project = projects.find((p) => p.id === projectId) || null;
  const library = getStore('library', []);
  const papers = project ? library.filter((p) => p.projectId === project.id) : library;
  const figures = getStore('figures', []).filter((f) => !project || !f.projectId || f.projectId === project.id);
  const datasets = getStore('datasets', []);
  const proposal = proposals.find((p) => p.id === proposalId) || null;

  const progress = () => {
    const path = project && pathwayById(project.pathway);
    if (!path) return [];
    const doneSteps = new Set((project.guide?.log || []).map((l) => l.step));
    return path.steps.map((s) => `${doneSteps.has(s.id) ? 'Done' : 'To do'}: ${s.en}`);
  };

  const send = async () => {
    const pack = buildReviewPack({
      student: settings.myName || '', note, project, progress: progress(),
      proposalText: proposal ? assembleDocument(proposal, []) : null,
      papers, datasets, figures, formatRef: (p) => formatReference(p, 'vancouver'),
    });
    try {
      setDone(await saveJson(pack, `review-pack-${fileName(project?.name || proposal?.title)}.json`));
    } catch (e) { setDone(e.message); }
  };

  return (
    <section className="card space-y-3">
      <p className="muted text-sm leading-relaxed">
        {L(
          'Make a review pack from your project and send the file to your supervisor by WhatsApp or email. They open it in this app, comment and send a feedback file back.',
          'أنشئ حزمة مراجعة من مشروعك وأرسل الملف إلى مشرفك عبر واتساب أو البريد. يفتحه المشرف في هذا التطبيق ويعلّق ويعيد إليك ملف الملاحظات.',
        )}
      </p>
      <label className="block text-sm font-semibold">{L('Your name', 'اسمك')}
        <input className="input mt-1" value={settings.myName || ''} onChange={(e) => setSettings({ ...settings, myName: e.target.value })} />
      </label>
      <label className="block text-sm font-semibold">{L('Project', 'المشروع')}
        <select className="input mt-1" value={projectId} onChange={(e) => setProjectId(e.target.value)}>
          <option value="">{L('All my work', 'كل عملي')}</option>
          {projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select>
      </label>
      <label className="block text-sm font-semibold">{L('Proposal', 'المقترح')}
        <select className="input mt-1" value={proposalId} onChange={(e) => setProposalId(e.target.value)}>
          <option value="">{L('Do not include a proposal', 'بدون مقترح')}</option>
          {proposals.map((p) => <option key={p.id} value={p.id}>{p.title || L('Untitled proposal', 'مقترح بلا عنوان')}</option>)}
        </select>
      </label>
      <label className="block text-sm font-semibold">{L('A note to your supervisor', 'رسالة إلى مشرفك')}
        <textarea className="input mt-1 min-h-[80px]" value={note} onChange={(e) => setNote(e.target.value)}
          placeholder={L('What would you like them to look at first?', 'ما الذي تود أن يراجعه أولًا؟')} />
      </label>
      <p className="text-sm text-slate-600">
        {L(
          `The pack holds: ${proposal ? 'the proposal, ' : ''}${papers.length} references, ${datasets.length} datasets (counts only, no records), ${figures.length} figures${project ? ', and your progress' : ''}.`,
          `تحتوي الحزمة على: ${proposal ? 'المقترح، ' : ''}${papers.length} مرجعًا، و${datasets.length} من مجموعات البيانات (الأعداد فقط دون السجلات)، و${figures.length} من الأشكال${project ? '، وتقدمك' : ''}.`,
        )}
      </p>
      <button className="btn-primary w-full" onClick={send}><Send size={18} /> {L('Save the review pack', 'احفظ حزمة المراجعة')}</button>
      {done && <p className="rounded-2xl bg-brand-50 p-3 text-sm font-semibold text-brand-900">{done}</p>}
    </section>
  );
}

function ReviewPack({ L }) {
  const [pack, setPack] = useState(null);
  const [error, setError] = useState('');
  const [settings, setSettings] = useStore('settings', {});
  const [comments, setComments] = useState({});
  const [checks, setChecks] = useState({});
  const [overall, setOverall] = useState('');
  const [decision, setDecision] = useState('revise');
  const [done, setDone] = useState('');

  const open = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      setPack(parseReviewPack(await file.text()));
      setComments({}); setChecks({}); setOverall(''); setError(''); setDone('');
    } catch (err) { setError(err.message); }
  };

  const send = async () => {
    const fb = buildFeedback(pack, { supervisor: settings.myName || '', comments, checks, overall, decision });
    try { setDone(await saveJson(fb, `feedback-${fileName(pack.project?.name || pack.student)}.json`)); } catch (err) { setDone(err.message); }
  };

  return (
    <>
      <section className="card space-y-3">
        <p className="muted text-sm leading-relaxed">
          {L('Open the review pack your student sent you. You will see their work read-only and can comment on each part.',
            'افتح حزمة المراجعة التي أرسلها طالبك. سترى عمله للقراءة فقط ويمكنك التعليق على كل جزء.')}
        </p>
        <label className="btn-soft w-full cursor-pointer justify-center">
          <FileUp size={18} /> {L('Open a review pack', 'افتح حزمة مراجعة')}
          <input type="file" accept=".json,application/json" className="hidden" onChange={open} />
        </label>
        <ErrorReport error={error} />
        {error && <p className="rounded-2xl bg-red-50 p-3 text-sm font-semibold text-red-700">{error === 'That file is not a review pack.' ? L(error, 'هذا الملف ليس حزمة مراجعة.') : error}</p>}
      </section>
      {pack && (
        <>
          <section className="card space-y-1">
            <h2 className="text-lg font-extrabold">{pack.project?.name || L('Review pack', 'حزمة مراجعة')}</h2>
            <p className="muted text-sm">{L('From', 'من')} {pack.student || L('a student', 'طالب')} · {pack.createdAt.slice(0, 10)}</p>
            {pack.note && <p className="rounded-2xl bg-amber-50 p-3 text-sm text-amber-900" dir="auto">{pack.note}</p>}
          </section>
          {pack.sections.map((s) => (
            <section key={s.id} className="card space-y-2">
              <h3 className="font-extrabold">{s.title}</h3>
              <pre className="max-h-72 overflow-auto whitespace-pre-wrap rounded-2xl bg-slate-50 p-3 text-[13px] leading-relaxed" dir="auto">{s.text}</pre>
              <textarea className="input min-h-[70px]" dir="auto" value={comments[s.id] || ''}
                onChange={(e) => setComments({ ...comments, [s.id]: e.target.value })}
                placeholder={L('Your comment on this part', 'تعليقك على هذا الجزء')} />
            </section>
          ))}
          <section className="card space-y-3">
            <h3 className="flex items-center gap-2 font-extrabold"><UserCheck size={18} className="text-brand-700" /> {L('Sign-off list', 'قائمة الاعتماد')}</h3>
            {SIGN_OFF.map((item) => (
              <div key={item.id} className="flex flex-wrap items-center justify-between gap-2 border-b border-line pb-2">
                <span className="text-sm">{L(item.en, item.ar)}</span>
                <span className="flex gap-1.5">
                  {[['ok', L('Fine', 'جيد'), 'bg-green-600 text-white'], ['fix', L('Needs work', 'يحتاج عملًا'), 'bg-amber-500 text-white']].map(([state, label, on]) => (
                    <button key={state} className={`chip ${checks[item.id] === state ? on : 'bg-slate-100 text-slate-600'}`}
                      onClick={() => setChecks({ ...checks, [item.id]: checks[item.id] === state ? '' : state })}>{label}</button>
                  ))}
                </span>
              </div>
            ))}
            <label className="block text-sm font-semibold">{L('Your name', 'اسمك')}
              <input className="input mt-1" value={settings.myName || ''} onChange={(e) => setSettings({ ...settings, myName: e.target.value })} />
            </label>
            <textarea className="input min-h-[90px]" dir="auto" value={overall} onChange={(e) => setOverall(e.target.value)}
              placeholder={L('Overall comments', 'ملاحظات عامة')} />
            <div className="flex gap-2">
              {[['revise', L('Revise and resend', 'عدّل وأعد الإرسال')], ['approve', L('Approved', 'معتمد')]].map(([id, label]) => (
                <button key={id} className={`chip ${decision === id ? 'bg-brand-700 text-white' : 'bg-slate-100 text-slate-600'}`} onClick={() => setDecision(id)}>{label}</button>
              ))}
            </div>
            <button className="btn-primary w-full" onClick={send}><Download size={18} /> {L('Save the feedback file', 'احفظ ملف الملاحظات')}</button>
            {done && <p className="rounded-2xl bg-brand-50 p-3 text-sm font-semibold text-brand-900">{done}</p>}
          </section>
        </>
      )}
    </>
  );
}

function ReadFeedback({ L }) {
  const [list, setList] = useStore('supervisorFeedback', []);
  const [error, setError] = useState('');
  const open = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const fb = parseFeedback(await file.text());
      setList([{ ...fb, receivedAt: new Date().toISOString() }, ...list.filter((x) => !(x.packId === fb.packId && x.at === fb.at))].slice(0, 30));
      setError('');
    } catch (err) { setError(err.message); }
  };
  return (
    <>
      <section className="card space-y-3">
        <p className="muted text-sm leading-relaxed">
          {L('Open the feedback file your supervisor sent back. It stays on this device so you can work through it.',
            'افتح ملف الملاحظات الذي أعاده مشرفك. يبقى على هذا الجهاز لتعمل عليه.')}
        </p>
        <label className="btn-soft w-full cursor-pointer justify-center">
          <FileUp size={18} /> {L('Open a feedback file', 'افتح ملف ملاحظات')}
          <input type="file" accept=".json,application/json" className="hidden" onChange={open} />
        </label>
        <ErrorReport error={error} />
        {error && <p className="rounded-2xl bg-red-50 p-3 text-sm font-semibold text-red-700">{error === 'That file is not a feedback file.' ? L(error, 'هذا الملف ليس ملف ملاحظات.') : error}</p>}
      </section>
      {list.map((fb) => {
        const sum = signOffSummary(fb.checks);
        return (
          <section key={`${fb.packId}${fb.at}`} className="card space-y-3">
            <div className="flex items-start justify-between gap-2">
              <div>
                <h2 className="font-extrabold">{fb.project || L('Feedback', 'ملاحظات')}</h2>
                <p className="muted text-sm">{fb.supervisor || L('Supervisor', 'المشرف')} · {fb.at.slice(0, 10)}</p>
              </div>
              <span className={`chip ${fb.decision === 'approve' ? 'bg-green-100 text-green-800' : 'bg-amber-100 text-amber-900'}`}>
                {fb.decision === 'approve' ? L('Approved', 'معتمد') : L('Revise and resend', 'عدّل وأعد الإرسال')}
              </span>
            </div>
            <p className="text-sm font-semibold">
              <CheckCircle2 size={16} className="me-1 inline text-green-700" />
              {L(`${sum.ok} of ${sum.total} signed off, ${sum.fix} ${sum.fix === 1 ? 'needs' : 'need'} work`, `${sum.ok} من ${sum.total} معتمدة، و${sum.fix} ${sum.fix === 1 ? 'تحتاج' : 'تحتاج'} عملًا`)}
            </p>
            <ul className="space-y-1 text-sm">
              {fb.checks.filter((c) => c.state === 'fix').map((c) => {
                const item = SIGN_OFF.find((s) => s.id === c.id);
                return <li key={c.id} className="rounded-xl bg-amber-50 px-3 py-2 text-amber-900">{L(item.en, item.ar)}</li>;
              })}
            </ul>
            {fb.overall && <p className="whitespace-pre-wrap rounded-2xl bg-slate-50 p-3 text-sm" dir="auto">{fb.overall}</p>}
            {fb.comments.map((c) => (
              <div key={c.section} className="space-y-1">
                <p className="flex items-center gap-1.5 text-sm font-bold"><MessageSquareText size={15} /> {c.title}</p>
                <p className="whitespace-pre-wrap text-sm" dir="auto">{c.text}</p>
              </div>
            ))}
            <CommentRound L={L} fb={fb} round={roundNumber(list, fb)}
              setResponses={(responses) => setList(list.map((x) => (x === fb ? { ...x, responses } : x)))} />
            <button className="btn-soft text-sm" onClick={() => setList(list.filter((x) => x !== fb))}>{L('Remove', 'إزالة')}</button>
          </section>
        );
      })}
    </>
  );
}

const STATUS = [
  ['open', 'Still open', 'ما زالت مفتوحة'],
  ['done', 'Done', 'تم'],
  ['notChanged', 'Not changed', 'لم تُغيَّر'],
];

// Answer each comment in this round in your own words, then send the list back.
function CommentRound({ L, fb, round, setResponses }) {
  const [open, setOpen] = useState(false);
  const [note, setNote] = useState('');
  const items = commentItems(fb, SIGN_OFF);
  const responses = fb.responses || {};
  if (!items.length) return null;
  const sum = roundSummary(items, responses);
  const text = responseListText(fb, items, responses, round);
  const set = (key, change) => setResponses({ ...responses, [key]: { ...(responses[key] || {}), ...change } });
  return (
    <div className="space-y-2 rounded-2xl border border-line p-3">
      <button type="button" className="flex w-full items-center justify-between gap-2 text-start" onClick={() => setOpen(!open)} aria-expanded={open}>
        <span className="font-bold">{L(`Round ${round}: answer each comment`, `الجولة ${round}: أجب عن كل ملاحظة`)}</span>
        <span className="muted text-[12px] font-semibold">{L(`${sum.done} done, ${sum.notChanged} not changed, ${sum.open} open`, `${sum.done} تم، و${sum.notChanged} لم تُغيَّر، و${sum.open} مفتوحة`)}</span>
      </button>
      {open && (
        <>
          {items.map((it, k) => {
            const r = responses[it.key] || {};
            const status = r.status || 'open';
            return (
              <div key={it.key} className="space-y-1.5 rounded-xl bg-slate-50 p-2.5">
                <p className="text-sm font-bold">{k + 1}. {it.title}</p>
                {it.text && <p className="whitespace-pre-wrap text-[13px]" dir="auto">{it.text}</p>}
                <div className="flex flex-wrap gap-1.5" role="group">
                  {STATUS.map(([id, en, ar]) => (
                    <button key={id} type="button" aria-pressed={status === id}
                      className={`chip ${status === id ? 'bg-brand-700 text-white' : 'bg-white text-slate-600'}`}
                      onClick={() => set(it.key, { status: id })}>{L(en, ar)}</button>
                  ))}
                </div>
                <textarea className="input min-h-[60px] text-sm" dir="auto" value={r.reply || ''} onChange={(e) => set(it.key, { reply: e.target.value })}
                  placeholder={status === 'notChanged' ? L('Why you did not change it', 'سبب عدم التغيير') : L('What you changed, in your own words', 'ما الذي غيّرته، بكلماتك')} />
                {status === 'notChanged' && !String(r.reply || '').trim() && (
                  <p className="text-[12px] font-semibold text-amber-700">{L('Give the reason, so your supervisor sees why.', 'اذكر السبب ليعرفه مشرفك.')}</p>
                )}
              </div>
            );
          })}
          <div className="flex flex-wrap gap-2">
            <CopyButton text={text} label={L('Copy the response list', 'انسخ قائمة الردود')} />
            <button className="btn-soft" onClick={async () => {
              try { setNote(await saveToDevice(new Blob([text], { type: 'text/plain' }), `responses-round-${round}.txt`)); } catch (e) { setNote(e.message); }
            }}><Download size={16} /> {L('Save as a file', 'احفظ كملف')}</button>
          </div>
          {note && <p className="text-sm font-semibold text-brand-900">{note}</p>}
          <p className="muted text-[12px]">{L('The replies are yours. The app lists them; it does not write them.', 'الردود ردودك. التطبيق يرتبها ولا يكتبها.')}</p>
        </>
      )}
    </div>
  );
}
