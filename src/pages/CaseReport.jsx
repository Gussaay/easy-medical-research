import { useState } from 'react';
import { Download, Loader2, Sparkles } from 'lucide-react';
import { Link } from 'react-router-dom';
import { Page, AiText, CopyButton, ErrorNote, NeedKeyNote } from '../components/ui.jsx';
import { caseReportDraft, hasKey } from '../lib/ai.js';
import { downloadDocx } from '../lib/docx.js';
import { useStore } from '../lib/store.js';

// Guided CARE case-report builder: most doctors' first publication.
const FIELDS = [
  ['patient', 'Patient (age, sex, relevant background — no identifiers)', 'e.g. 4-year-old boy, previously healthy, from rural Sudan'],
  ['presentation', 'Presentation & history', 'Symptoms, duration, what brought them in'],
  ['findings', 'Examination & investigations', 'Key signs, labs, imaging — with values'],
  ['diagnosis', 'Diagnosis & how it was reached', 'Differential considered, confirmatory test'],
  ['treatment', 'Treatment given', 'Drugs/doses, procedures, response'],
  ['outcome', 'Outcome & follow-up', 'Recovery, complications, duration of follow-up'],
  ['lesson', 'Why this case matters (the lesson)', 'Rare, unusual presentation, new insight, pitfall'],
];

export default function CaseReport() {
  const [fields, setFields] = useStore('caseReportFields', {});
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const generate = async () => {
    setBusy(true); setError(''); setDraft('');
    try { setDraft(await caseReportDraft(fields)); } catch (e) { setError(e.message); }
    setBusy(false);
  };

  return (
    <Page title="Case report" subtitle="Guided CARE form → publishable draft">
      {!hasKey() && <NeedKeyNote />}
      <ErrorNote error={error} />
      <section className="card space-y-3">
        <p className="muted text-sm leading-relaxed">
          Fill what you know — leave the rest. The draft keeps your facts exactly and marks
          gaps as [ADD: …]. Remember: written patient consent is required by nearly every journal.
        </p>
        {FIELDS.map(([key, label, hint]) => (
          <label key={key} className="block">
            <span className="text-sm font-bold">{label}</span>
            <textarea
              className="input mt-1 min-h-[64px]"
              value={fields[key] || ''}
              placeholder={hint}
              onChange={(e) => setFields({ ...fields, [key]: e.target.value })}
            />
          </label>
        ))}
        <button
          className="btn-primary w-full"
          disabled={busy || !fields.presentation?.trim()}
          onClick={generate}
        >
          {busy ? <Loader2 size={18} className="animate-spin" /> : <Sparkles size={18} />}
          Draft my case report
        </button>
      </section>
      {draft && (
        <section className="card">
          <p className="eyebrow mb-1.5">Case report draft (CARE)</p>
          <AiText text={draft} save label="Case report draft" />
          <div className="mt-3 flex flex-wrap gap-2">
            <CopyButton text={draft} label="Copy" />
            <button className="btn-soft min-h-[38px] px-3 text-sm"
              onClick={() => downloadDocx(draft, 'case-report', 'Case Report')}>
              <Download size={15} /> Word (.docx)
            </button>
            <Link to="/publishing" className="btn-soft min-h-[38px] px-3 text-sm">
              Find a journal for it
            </Link>
          </div>
        </section>
      )}
    </Page>
  );
}
