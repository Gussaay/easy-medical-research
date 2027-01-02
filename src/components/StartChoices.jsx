import { Link } from 'react-router-dom';
import { Check, ChevronRight, ClipboardList, FilePenLine, FileText, Lightbulb, Send, Workflow } from 'lucide-react';
import { beginningsShown, pathwayById } from '../lib/pathways.js';

const ICON = { idea: Lightbulb, 'existing-proposal': FilePenLine, data: ClipboardList, draft: FilePenLine, finished: Send, review: Workflow, case: FileText };

/**
 * "What do you have?": the one question new work starts from. On Home and with no project
 * yet each answer opens the new-project page; with onPick it is a choice on the page itself.
 */
export default function StartChoices({ L, value, onPick }) {
  return (
    <ul className="overflow-hidden rounded-[16px] border border-line bg-card" role={onPick ? 'radiogroup' : undefined} aria-label={L('What do you have?', 'ماذا لديك؟')}>
      {beginningsShown(value).map((b, i) => {
        const Icon = ICON[b.id];
        const look = `mod-${pathwayById(b.pathway).tone} flex min-h-[60px] w-full items-center gap-3 px-3.5 py-2 text-start hover:bg-surface-wash ${value === b.id ? 'bg-surface-wash' : ''}`;
        const inside = (
          <>
            <span className="mod-soft grid h-9 w-9 shrink-0 place-items-center rounded-[11px]"><Icon size={18} aria-hidden="true" /></span>
            <span className="min-w-0 flex-1">
              <span className="block text-[15px] font-semibold leading-6">{L(b.en, b.ar)}</span>
              <span className="muted block text-[12px] leading-4">{L(b.say, b.sayAr)}</span>
            </span>
            {value === b.id ? <Check size={20} className="mod-ink shrink-0" aria-hidden="true" />
              : !onPick && <ChevronRight size={18} className="flip-rtl shrink-0 text-slate-400" aria-hidden="true" />}
          </>
        );
        return (
          <li key={b.id} className={i ? 'border-t border-line' : ''} role={onPick ? 'presentation' : undefined}>
            {onPick
              ? <button type="button" role="radio" aria-checked={value === b.id} onClick={() => onPick(b.id)} className={look}>{inside}</button>
              : <Link to={`/project/new?have=${b.id}`} className={look}>{inside}</Link>}
          </li>
        );
      })}
    </ul>
  );
}
