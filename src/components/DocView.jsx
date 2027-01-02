import { withTables } from '../lib/docx.js';

const rich = (t) => String(t).split(/(\*\*[^*]+\*\*)/g).map((x, i) => (x.startsWith('**') && x.endsWith('**') && x.length > 4 ? <strong key={i}>{x.slice(2, -2)}</strong> : x));

// The first column holds the labels: wide enough that a word such as "Question" is never broken.
const LABEL = 'min-w-[7.5rem] [overflow-wrap:normal]';

/** A document written in the app's simple markdown, shown as it will print: headings, lists and tables. */
export default function DocView({ text, label, page = false }) {
  return (
    <div role="document" aria-label={label} tabIndex={0} data-numerals="latin" className={page ? "space-y-3 font-serif text-[16px] leading-[1.7] text-slate-900" : "max-h-[560px] space-y-2 overflow-y-auto rounded-[14px] border border-line bg-white p-4 text-[14px] leading-6 text-slate-900 dark:bg-slate-900 dark:text-slate-100"}>
      {withTables(text).map((x, i) => {
        if (x.rows) return (
          <div key={i} className="overflow-x-auto"><table className="w-full border-collapse [overflow-wrap:break-word] text-[13px] leading-5">
            <thead><tr>{x.rows[0].map((c, k) => <th key={k} dir="auto" className={`${k ? '' : LABEL} border border-slate-300 bg-brand-100 px-2 py-1 text-start font-semibold text-brand-900`}>{rich(c)}</th>)}</tr></thead>
            <tbody>{x.rows.slice(1).map((r, j) => <tr key={j}>{r.map((c, k) => <td key={k} dir="auto" className={`${k ? '' : LABEL} border border-slate-300 px-2 py-1 align-top`}>{rich(c)}</td>)}</tr>)}</tbody>
          </table></div>
        );
        const line = x.line.trim();
        if (!line) return null;
        if (line === '[pagebreak]') return <hr key={i} className="my-4 border-dashed border-slate-300" />;
        const h = line.match(/^(#{1,3})\s+(.*)$/);
        if (h) { const H = `h${h[1].length + 2}`; return <H key={i} dir="auto" className={['text-[20px] leading-7', 'pt-2 text-[17px]', 'pt-1 text-[15px]'][h[1].length - 1] + ' font-semibold'}>{h[2]}</H>; }
        const li = line.match(/^[-•]\s+(.*)$/);
        return li ? <p key={i} dir="auto" className="ps-4">• {rich(li[1])}</p> : <p key={i} dir="auto">{rich(line)}</p>;
      })}
    </div>
  );
}
