import { useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, BookOpen, Download, GraduationCap } from 'lucide-react';
import Logo from '../components/Logo.jsx';
import { BOOK_TITLE, BOOK_QUESTION, MODULES, teachingCsv, teachingR, teachingDictionary } from '../lib/bookCourse.js';
import { saveToDevice } from '../lib/saveFile.js';

// Public, deliberately contains no project/account data or private tools.
// Each practice link still passes through the normal account gate.
export function ResourceDownloads() {
  const [note, setNote] = useState('');
  const download = async (content, filename, type) => {
    try { setNote(await saveToDevice(new Blob([content], {type}), filename, {offer:false})); }
    catch (error) { setNote(error.message || 'Unable to download this file.'); }
  };
  return <div className="space-y-2">
    <div className="flex flex-wrap gap-2">
      <button className="btn-soft" onClick={() => download(teachingCsv(), 'neonatal_teaching.csv', 'text/csv;charset=utf-8')}><Download size={16}/> Synthetic CSV</button>
      <button className="btn-soft" onClick={() => download(teachingR, 'neonatal_analysis.R', 'text/plain;charset=utf-8')}><Download size={16}/> R script</button>
      <button className="btn-soft" onClick={() => download(teachingDictionary, 'neonatal_dictionary.txt', 'text/plain;charset=utf-8')}><Download size={16}/> Data dictionary</button>
    </div>
    {note && <p role="status" className="muted text-sm">{note}</p>}
  </div>;
}

export default function Companion() {
  return <main className="min-h-screen pb-10">
    <header className="hero pt-safe"><div className="mx-auto max-w-5xl space-y-4 p-5 md:p-8">
      <div className="flex items-center gap-3"><Logo size={40} variant="light"/><span className="font-semibold">Easy Medical Research</span></div>
      <p className="eyebrow text-white/80"><BookOpen className="inline me-2" size={16}/> Official book companion</p>
      <h1 className="font-display text-3xl font-bold">{BOOK_TITLE}</h1>
      <p className="max-w-2xl leading-6 text-white/90">Learn the method, practise it, check your result. Eleven chapters, one simulated neonatal register project.</p>
      <Link to="/learn?tab=path" className="inline-flex items-center gap-2 rounded-xl bg-white px-4 py-3 font-semibold text-brand-900"><GraduationCap size={20}/> Open course and practical tools <ArrowRight size={18}/></Link>
      <Link to="/book" className="inline-flex items-center gap-2 ms-2 rounded-xl bg-white px-4 py-3 font-semibold text-brand-900"><BookOpen size={20}/> Interactive book (sign in)</Link>
    </div></header><span className="er-band" aria-hidden="true"/>
    <div className="mx-auto max-w-5xl space-y-4 px-4 pt-5">
      <section className="card space-y-3"><p className="eyebrow">The teaching case</p><h2 className="font-display text-xl font-semibold">420 newborns · 20 unknown outcomes</h2>
        <p className="text-sm leading-relaxed">{BOOK_QUESTION}</p>
        <p className="muted text-sm">All records are independently invented. No patient information. Download the resources without signing in. Sign in to practise with the app and save progress.</p>
        <ResourceDownloads/>
      </section>
      <h2 className="font-display text-xl font-semibold">Chapter resources</h2>
      <div className="grid gap-3 md:grid-cols-2">{MODULES.map(m => <details key={m.id} className="card space-y-3">
        <summary className="flex cursor-pointer items-start gap-3">
        <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-brand-50 font-bold text-brand-800">{m.id}</span>
        <span className="flex-1"><span className="block font-semibold">{m.title}</span><span className="muted text-sm leading-relaxed">{m.hook}</span><span className="mt-1 block text-sm font-semibold text-brand-700">Practice: {m.tool}</span></span><ArrowRight size={18} className="mt-2 shrink-0 text-brand-700"/>
        </summary>
        <p className="text-sm leading-relaxed">{m.learn}</p>
        <p className="text-sm"><strong>Practical task:</strong> {m.task}</p>
        <Link className="btn-soft" to={'/learn?tab=path&chapter='+m.id}>Open exercise and feedback <ArrowRight size={16}/></Link>
      </details>)}</div>
      <p className="muted text-sm">These public resources are summaries and synthetic downloads. Sign in for the full course when its author has activated it. Videos appear only when published.</p>
    </div>
  </main>;
}
