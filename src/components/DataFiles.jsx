// The data files a page can work on: this project's only, unless the person asks for the others.
import { useState } from 'react';

export default function DataFiles({ files, value, onChange, label = 'Data file' }) {
  const [all, setAll] = useState(false);
  const open = all || files.others.some((d) => d.id === value);
  const list = open ? [...files.mine, ...files.others] : files.mine;
  if (list.length < 2 && !files.others.length) return null;
  const option = (d) => <option key={d.id} value={d.id}>{`${d.name || 'Data'} (${d.records?.length || 0} records)`}</option>;
  return (
    <div className="min-w-0 flex-1 space-y-1">
      <select className="input w-full" aria-label={label} value={value || ''} onChange={(e) => onChange(e.target.value)}>
        {!list.some((d) => d.id === value) && <option value="">Choose a data file</option>}
        {files.mine.map(option)}
        {open && files.others.length > 0 && <optgroup label="Other projects">{files.others.map(option)}</optgroup>}
      </select>
      {!open && files.others.length > 0 && (
        <button type="button" className="min-h-[36px] text-[13px] font-semibold text-brand-800 underline" onClick={() => setAll(true)}>
          Show files of other projects ({files.others.length})
        </button>
      )}
    </div>
  );
}
