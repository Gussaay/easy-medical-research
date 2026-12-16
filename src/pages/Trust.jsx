import { useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { CircleAlert, CircleCheck, CircleDashed, CircleX, Download, ShieldCheck } from 'lucide-react';
import { Page, CopyButton } from '../components/ui.jsx';
import { useArabic } from '../lib/lang.js';
import { getStore, useStore } from '../lib/store.js';
import { saveToDevice } from '../lib/saveFile.js';
import { AI_USES, transparencyPack, trustReport, trustReportText } from '../lib/trustReport.js';
import { getEntry } from '../lib/manudoc.js';
import { logTotals } from '../lib/writingHistory.js';
import { markdownToDocx } from '../lib/docx.js';

const STATE = {
  good: [CircleCheck, 'text-green-700', 'bg-green-50'],
  warn: [CircleAlert, 'text-amber-700', 'bg-amber-50'],
  bad: [CircleX, 'text-red-700', 'bg-red-50'],
  unchecked: [CircleDashed, 'text-slate-500', 'bg-slate-50'],
};

// One page that says how far the work can be trusted, from checks run on this device.
export default function Trust() {
  const arabic = useArabic();
  const L = (en, ar) => (arabic ? ar : en);
  const [projects] = useStore('projects', []);
  const [library] = useStore('library', []);
  const [trust, setTrust] = useStore('trust', {});
  const [params] = useSearchParams();
  // Before you submit opens this page on the project it reports on.
  const [projectId, setProjectId] = useState(() => params.get('project') || getStore('activeProject', null) || '');
  const [note, setNote] = useState('');
  const project = projects.find((p) => p.id === projectId);
  const papers = project ? library.filter((p) => p.projectId === project.id) : library;
  const key = projectId || 'all';
  const mine = trust[key] || {};
  const setMine = (change) => setTrust({ ...trust, [key]: { ...mine, ...change } });

  const report = useMemo(() => trustReport({
    papers,
    verifyRun: getStore('checkRuns', []).at(-1) || null,
    decisions: getStore('evidenceDecisions', {}),
    datasets: getStore('datasets', []),
    aiUses: mine.aiUses ?? null,
    originality: mine.originality || null,
  }), [papers, mine]);
  const text = trustReportText(report, project?.name || '');

  const toggleUse = (id) => {
    const now = mine.aiUses || [];
    setMine({ aiUses: now.includes(id) ? now.filter((x) => x !== id) : [...now, id] });
  };

  return (
    <Page title={L('Trust report', 'تقرير الموثوقية')} subtitle={L('What has been checked, and what has not', 'ما الذي فُحص وما الذي لم يُفحص')}>
      <section className="card space-y-3">
        <label className="block text-sm font-semibold">{L('Project', 'المشروع')}
          <select className="input mt-1" value={projectId} onChange={(e) => setProjectId(e.target.value)}>
            <option value="">{L('All my work', 'كل عملي')}</option>
            {projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
        </label>
        <div className="flex items-center gap-3">
          <ShieldCheck size={36} className="text-brand-700" />
          <div>
            <p className="text-2xl font-extrabold">{L(`${report.checked} of ${report.total} checks run`, `${report.checked} من ${report.total} فحوص أُجريت`)}</p>
            {report.overall != null && <p className="muted text-sm">{L(`Average of the checks run: ${Math.round(report.overall * 100)}%`, `متوسط الفحوص المنجزة: ${Math.round(report.overall * 100)}%`)}</p>}
          </div>
        </div>
        {report.retracted > 0 && (
          <p className="rounded-2xl bg-red-50 p-3 text-sm font-bold text-red-700">
            {L(`${report.retracted} retracted paper${report.retracted === 1 ? ' is' : 's are'} among your references. Do not cite ${report.retracted === 1 ? 'it' : 'them'}.`,
              `يوجد ${report.retracted} من الأوراق المسحوبة بين مراجعك. لا تستشهد بها.`)}
          </p>
        )}
        <p className="muted text-[13px]">{L('A check that has not been run shows as not checked. It never counts as a pass.', 'الفحص الذي لم يُجرَ يظهر كغير مفحوص، ولا يُحسب ناجحًا أبدًا.')}</p>
      </section>

      {report.items.map((item) => {
        const [Icon, colour, bg] = STATE[item.state];
        return (
          <section key={item.id} className={`card space-y-1.5 ${bg}`}>
            <p className="flex items-center gap-2 font-extrabold"><Icon size={20} className={colour} /> {L(item.en, item.ar)}</p>
            <p className="text-sm">{arabic ? arabicValue(item) : item.value}</p>
            {item.state !== 'good' && <p className="muted text-[13px]">{L(item.fix, item.fixAr)}</p>}
            {item.id === 'originality' && (
              <button className="chip bg-white text-slate-700" onClick={() => setMine({ originality: mine.originality ? null : new Date().toISOString() })}>
                {mine.originality ? L('Clear the mark', 'أزل العلامة') : L('I ran it today', 'أجريته اليوم')}
              </button>
            )}
            {item.to && item.state !== 'good' && <Link to={item.to} className="text-sm font-bold text-brand-800 underline">{L('Open the tool', 'افتح الأداة')}</Link>}
          </section>
        );
      })}

      <section className="card space-y-3">
        <h2 className="font-extrabold">{L('AI-use statement', 'بيان استخدام الذكاء الاصطناعي')}</h2>
        <p className="muted text-sm">{L('Most journals now ask how AI was used. Tick what applied, and the statement writes itself.', 'تطلب معظم المجلات الآن بيان كيفية استخدام الذكاء الاصطناعي. حدد ما ينطبق ويُكتب البيان تلقائيًا.')}</p>
        <div className="space-y-1.5">
          {AI_USES.map((u) => (
            <label key={u.id} className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={(mine.aiUses || []).includes(u.id)} onChange={() => toggleUse(u.id)} /> {L(u.en, u.ar)}
            </label>
          ))}
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={Array.isArray(mine.aiUses) && !mine.aiUses.length} onChange={() => setMine({ aiUses: Array.isArray(mine.aiUses) && !mine.aiUses.length ? null : [] })} />
            {L('No AI was used', 'لم يُستخدم الذكاء الاصطناعي')}
          </label>
        </div>
        {report.disclosure && (
          <>
            <p className="rounded-2xl bg-slate-50 p-3 text-sm" dir="ltr" lang="en">{report.disclosure}</p>
            <CopyButton text={report.disclosure} label={L('Copy the statement', 'انسخ البيان')} />
          </>
        )}
      </section>

      <section className="card flex flex-wrap gap-2">
        <CopyButton text={text} label={L('Copy the report', 'انسخ التقرير')} />
        <button className="btn-soft" onClick={async () => {
          try { setNote(await saveToDevice(new Blob([text], { type: 'text/plain' }), 'trust-report.txt')); } catch (e) { setNote(e.message); }
        }}><Download size={16} /> {L('Save as a file', 'احفظ كملف')}</button>
        {note && <p className="w-full text-sm font-semibold text-brand-900">{note}</p>}
        <p className="muted w-full text-[13px]">{L('The report itself is in English, ready to attach to a submission or send to your supervisor.', 'التقرير نفسه بالإنجليزية، جاهز لإرفاقه بالإرسال أو إرساله لمشرفك.')}</p>
      </section>

      <section className="card space-y-2">
        <h2 className="font-extrabold">{L('Transparency pack', 'ملف الشفافية')}</h2>
        <p className="muted text-sm">{L(
          'One Word file to attach to a submission: the checks above, the AI-use statement, how many words you wrote and how many came from changes the app suggested, and the claims you checked against their sources with the quoted passages.',
          'ملف Word واحد ترفقه بالإرسال: الفحوص أعلاه، وبيان استخدام الذكاء الاصطناعي، وعدد الكلمات التي كتبتها وعدد ما جاء من تعديلات اقترحها التطبيق، والادعاءات التي فحصتها مقابل مصادرها مع النصوص المقتبسة.',
        )}</p>
        <button className="btn-primary" onClick={async () => {
          try {
            const log = project ? getEntry(project.id)?.log || [] : [];
            const md = transparencyPack({ title: project?.name || '', report, totals: log.length ? logTotals(log) : null, decisions: getStore('evidenceDecisions', {}) });
            const name = `transparency-pack${project ? `-${project.name.replace(/[^\p{L}\p{N} _-]/gu, '').slice(0, 40)}` : ''}.docx`;
            setNote(await saveToDevice(markdownToDocx(md, 'Transparency pack'), name));
          } catch (e) { setNote(e.message || String(e)); }
        }}><Download size={16} /> {L('Save the transparency pack (Word)', 'احفظ ملف الشفافية (Word)')}</button>
        {!project && <p className="muted text-[13px]">{L('Pick a project above to include its writing history.', 'اختر مشروعًا أعلاه لإدراج سجل كتابته.')}</p>}
      </section>
    </Page>
  );
}

// Values are built in English by the report; this gives the Arabic screen a short Arabic line.
function arabicValue(item) {
  const map = {
    unchecked: 'لم يُفحص بعد',
    good: 'جيد',
    warn: 'يحتاج مراجعة',
    bad: 'يحتاج إصلاحًا',
  };
  const digits = item.value.match(/\d+/g);
  const figure = digits ? ` (${item.value.replace(/[^0-9%,. ]+/g, ' ').replace(/\s+/g, ' ').trim()})` : '';
  return `${map[item.state]}${item.state === 'unchecked' ? '' : figure}`;
}
