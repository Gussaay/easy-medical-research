import { useState } from 'react';
import { Download, Loader2, Search } from 'lucide-react';
import { useArabic } from '../lib/lang.js';
import { PaperCard } from './ui.jsx';
import { searchOpenAlex, tryTwice } from '../lib/sources.js';
import { STYLES, formatReference } from '../lib/citations.js';
import { markdownToDocx } from '../lib/docx.js';
import { saveToDevice } from '../lib/saveFile.js';
import { axisOf, mergeTagged, previousStudiesMarkdown, variableQueries } from '../lib/previousStudies.js';

// Its own track for the previous-studies chapter: from the study's variables
// to papers tagged by axis, then a reference list in Word.
export default function PreviousStudies() {
  const arabic = useArabic();
  const L = (en, ar) => (arabic ? ar : en);
  const [form, setForm] = useState({ v1: '', v2: '', population: '' });
  const [busy, setBusy] = useState(false);
  const [papers, setPapers] = useState(null);
  const [failed, setFailed] = useState([]);
  const [style, setStyle] = useState('apa');
  const [note, setNote] = useState('');
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });
  const run = async () => {
    const qs = variableQueries(form);
    if (!qs.length) return;
    setBusy(true); setNote(''); setFailed([]);
    const lists = []; const bad = [];
    for (const x of qs) {
      try { lists.push({ id: x.id, papers: await tryTwice(() => searchOpenAlex(x.query, 15)) }); } catch { bad.push(x.query); }
    }
    setPapers(mergeTagged(lists)); setFailed(bad); setBusy(false);
  };
  const tag = (p) => ({ both: L('Both variables', 'المتغيران معًا'), v1: form.v1, v2: form.v2 }[axisOf(p)]);
  return (
    <details className="card space-y-2">
      <summary className="cursor-pointer font-extrabold">{L('Previous studies by your variables', 'الدراسات السابقة حسب متغيرات دراستك')}</summary>
      <p className="muted text-[13px]">{L('Write your study\u2019s variables. The app searches OpenAlex for the two together and for each alone, tags each paper by axis, and saves the reference list in Word.', 'اكتب متغيرات دراستك. يبحث التطبيق في OpenAlex عن المتغيرين معًا وعن كل منهما وحده، ويصنف كل ورقة حسب المحور، ويحفظ قائمة المراجع في Word.')}</p>
      <input className="input" dir="auto" value={form.v1} onChange={set('v1')} placeholder={L('First variable, e.g. zinc supplementation', 'المتغير الأول، مثل zinc supplementation')} />
      <input className="input" dir="auto" value={form.v2} onChange={set('v2')} placeholder={L('Second variable, e.g. diarrhoea duration', 'المتغير الثاني، مثل diarrhoea duration')} />
      <input className="input" dir="auto" value={form.population} onChange={set('population')} placeholder={L('Population or setting (optional), e.g. children Sudan', 'المجتمع أو المكان (اختياري)، مثل children Sudan')} />
      <p className="muted text-[12px]">{L('OpenAlex searches in English, so write the variables in English.', 'يبحث OpenAlex بالإنجليزية، فاكتب المتغيرات بالإنجليزية.')}</p>
      <button className="btn-primary" disabled={busy || !(form.v1.trim() || form.v2.trim())} onClick={run}>{busy ? <Loader2 size={16} className="animate-spin" /> : <Search size={16} />} {L('Find previous studies', 'ابحث عن الدراسات السابقة')}</button>
      {failed.length > 0 && <p className="text-[13px] text-amber-800">{L(`OpenAlex did not answer for: ${failed.join('; ')}. Try again in a minute.`, `لم يستجب OpenAlex لـ: ${failed.join('؛ ')}. أعد المحاولة بعد دقيقة.`)}</p>}
      {papers && (
        <>
          <p className="text-sm font-semibold">{L(`${papers.length} papers, ${papers.filter((p) => axisOf(p) === 'both').length} on both variables.`, `${papers.length} ورقة، منها ${papers.filter((p) => axisOf(p) === 'both').length} عن المتغيرين معًا.`)}</p>
          {papers.length > 0 && (
            <div className="flex flex-wrap items-center gap-2">
              <select className="input !w-auto" value={style} onChange={(e) => setStyle(e.target.value)} aria-label={L('Reference style', 'نمط المراجع')}>
                {STYLES.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
              </select>
              <button className="btn-soft" onClick={async () => {
                try { setNote(await saveToDevice(markdownToDocx(previousStudiesMarkdown(papers, { ...form, format: (p) => formatReference(p, style) }), 'Previous studies'), 'previous-studies.docx')); } catch (e) { setNote(e.message); }
              }}><Download size={16} /> {L('Save the references (Word)', 'احفظ المراجع (Word)')}</button>
            </div>
          )}
          {note && <p className="text-sm font-semibold text-brand-900">{note}</p>}
          {papers.slice(0, 40).map((p) => (
            <div key={p.id} className="space-y-1">
              <p className="eyebrow" dir="auto">{tag(p)}</p>
              <PaperCard paper={p} hideRelated />
            </div>
          ))}
        </>
      )}
    </details>
  );
}
