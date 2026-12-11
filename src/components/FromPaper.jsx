import { FileText } from 'lucide-react';
import { useArabic } from '../lib/lang.js';
import { partOf } from '../lib/paper.js';

/**
 * A line above a field that the project's paper can fill: says the field holds
 * the paper's part, with Clear, or offers to put it in when the field holds
 * something else. Nothing shows when the page was not opened for a paper.
 */
export function FromPaper({ paper, value, set, pick, what, whatAr }) {
  const arabic = useArabic();
  const part = partOf(paper, pick);
  if (!paper || !part) return null;
  const same = String(value || '').trim() === part.trim();
  const name = (paper.title || paper.name || '').slice(0, 60);
  return (
    <div className="flex items-center gap-2 rounded-xl bg-brand-50 px-3 py-2 text-[13px]">
      <FileText size={15} className="shrink-0 text-brand-700" />
      <span className="min-w-0 flex-1 font-semibold text-slate-700">
        {same
          ? (arabic ? `هذا ${whatAr || what} من بحثك «${name}»` : `This is the ${what} from your paper "${name}"`)
          : (arabic ? `يمكن استخدام ${whatAr || what} من بحثك «${name}»` : `You can use the ${what} from your paper "${name}"`)}
      </span>
      {same ? (
        <button type="button" className="shrink-0 font-bold text-brand-700" onClick={() => set('')}>
          {arabic ? 'مسح' : 'Clear'}
        </button>
      ) : (
        <button type="button" className="shrink-0 font-bold text-brand-700" onClick={() => set(part)}>
          {arabic ? 'استخدمه' : 'Use it'}
        </button>
      )}
    </div>
  );
}
