import { useState } from 'react';
import { Link } from 'react-router-dom';
import { PlayCircle, Video } from 'lucide-react';
import { useArabic } from '../lib/lang.js';
import { SR_SERIES } from '../lib/videoLessons.js';

// Player on top, short-lesson playlist below. A lesson without its video yet
// shows its written steps and the page where the step is done.
export default function VideoLessons() {
  const arabic = useArabic();
  const L = (en, ar) => (arabic ? ar : en);
  const s = SR_SERIES;
  const [at, setAt] = useState(0);
  const lesson = s.lessons[at];
  return (
    <section className="space-y-3">
      <div className="card space-y-2">
        <p className="eyebrow">{L(s.en, s.ar)} · {L(`Lesson ${at + 1} of ${s.lessons.length}`, `الدرس ${at + 1} من ${s.lessons.length}`)}</p>
        {lesson.src ? (
          <video key={lesson.id} className="w-full rounded-2xl bg-black" src={lesson.src} controls playsInline preload="metadata" />
        ) : (
          <div className="flex aspect-video w-full flex-col items-center justify-center gap-2 rounded-2xl bg-slate-100 p-4 text-center">
            <Video size={32} className="text-slate-400" />
            <p className="text-sm font-semibold text-slate-600">{L('The video for this lesson is being made.', 'فيديو هذا الدرس قيد الإعداد.')}</p>
          </div>
        )}
        <h3 className="text-lg font-extrabold">{L(lesson.en, lesson.ar)}</h3>
        <ol className="list-decimal space-y-1 ps-5 text-sm">
          {lesson.steps.map(([en, ar]) => <li key={en}>{L(en, ar)}</li>)}
        </ol>
        <Link className="btn-soft inline-flex" to={lesson.to}>{L('Do this step in the app', 'نفّذ هذه الخطوة في التطبيق')}</Link>
      </div>
      <ol className="card space-y-1.5">
        {s.lessons.map((x, i) => (
          <li key={x.id}>
            <button type="button" onClick={() => setAt(i)} className={`flex w-full items-center gap-2 rounded-2xl p-2.5 text-start ${i === at ? 'bg-brand-50 font-bold' : 'bg-slate-50'}`}>
              <span className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-brand-700 text-[13px] font-bold text-white">{i + 1}</span>
              <span className="min-w-0 flex-1 text-sm">{L(x.en, x.ar)}</span>
              <span className="muted shrink-0 text-[12px]">{x.src && x.minutes ? L(`${x.minutes} min`, `${x.minutes} د`) : L('Soon', 'قريبًا')}</span>
              {x.src && <PlayCircle size={18} className="text-brand-700" />}
            </button>
          </li>
        ))}
      </ol>
      <p className="muted px-1 text-[12px]">{L('Sources: ', 'المصادر: ')}{s.sources.join(' · ')}</p>
    </section>
  );
}
