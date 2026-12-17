import { useState } from 'react';

// A delete that asks inside the app, the way Delete project already does (question, a red
// Delete, Keep it), in place of the browser's own confirm box (testers on 1.0.68).
export default function SureButton({ question, yes, no = 'Keep it', onYes, className = '', children, label }) {
  const [sure, setSure] = useState(false);
  if (!sure) {
    return <button type="button" className={className} aria-label={label} onClick={() => setSure(true)}>{children}</button>;
  }
  return (
    <span role="alertdialog" aria-label={question} className="inline-flex flex-wrap items-center gap-2 rounded-xl bg-red-50 px-2.5 py-1.5 text-[13px] text-red-900">
      <span className="min-w-0">{question}</span>
      <button type="button" className="btn-soft min-h-[40px] px-3 text-red-600" onClick={() => { setSure(false); onYes(); }}>{yes}</button>
      <button type="button" className="btn-ghost min-h-[40px] px-3" onClick={() => setSure(false)}>{no}</button>
    </span>
  );
}
