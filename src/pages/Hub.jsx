import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { CircleCheck, CircleDashed, CornerDownLeft, Plus, Trash2, PlugZap } from 'lucide-react';
import { Page } from '../components/ui.jsx';
import { useStore } from '../lib/store.js';
import { COMMANDS, RECIPES, cleanRecipe, parseCommand, suggestCommands } from '../lib/commands.js';

// Where the app connects to outside services, and whether anything is needed from the user.
const CONNECTORS = [
  { name: 'PubMed', what: 'Search and abstracts', key: null },
  { name: 'Europe PMC', what: 'Search, open full texts', key: null },
  { name: 'OpenAlex', what: 'Search, citation counts', key: null },
  { name: 'Semantic Scholar', what: 'Search, related papers', key: null },
  { name: 'Crossref', what: 'Reference details, retractions', key: null },
  { name: 'ClinicalTrials.gov', what: 'Trials, used by Alerts', key: null },
  { name: 'Zotero', what: 'Import your Zotero library', key: 'zoteroKey', where: '/library', whereSay: 'Library' },
  { name: 'Gemini (your key)', what: 'AI with your own key', key: 'geminiKey', where: '/settings', whereSay: 'Settings' },
  { name: 'Groq (your key)', what: 'AI with your own key', key: 'groqKey', where: '/settings', whereSay: 'Settings' },
];

// Commands, recipes and connections on one page.
export default function Hub() {
  const navigate = useNavigate();
  const [settings] = useStore('settings', {});
  const [mine, setMine] = useStore('recipes', []);
  const [text, setText] = useState('');
  const [rTitle, setRTitle] = useState('');
  const [rLines, setRLines] = useState('');
  const [bad, setBad] = useState([]);
  const parsed = parseCommand(text);
  const hints = parsed ? [] : suggestCommands(text);
  const go = (t) => { const c = parseCommand(t); if (c) navigate(c.to); };
  const save = () => {
    const r = cleanRecipe(rTitle, rLines);
    setBad(r.bad);
    if (!r.steps.length) return;
    setMine([{ id: `r${Date.now()}`, title: r.title, steps: r.steps }, ...mine]);
    setRTitle(''); setRLines('');
  };

  return (
    <Page title="Commands and connections">
      <section className="card space-y-2">
        <p className="text-[15px] font-bold">One command</p>
        <p className="muted text-[13px]">Type a slash and a command, with your topic after it. The command opens the tool with your words filled in; nothing runs until you press the tool's own button.</p>
        <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); go(text); }}>
          <input className="input min-w-0 flex-1" dir="ltr" value={text} onChange={(e) => setText(e.target.value)} placeholder="/lit-search zinc diarrhoea children" aria-label="Command" />
          <button type="submit" className="btn-primary shrink-0" disabled={!parsed}><CornerDownLeft size={15} /> Go</button>
        </form>
        {parsed && <p className="text-[13px]">Opens: <b>{parsed.command.say}</b>{parsed.words ? <> with "{parsed.words}"</> : null}</p>}
        {text.trim() && !parsed && !hints.length && <p className="text-[13px] text-amber-800">No command by that name. The list is below.</p>}
        {hints.length > 0 && text.trim() && (
          <ul className="space-y-1 text-[13px]">{hints.map((c) => <li key={c.id}><button type="button" className="font-semibold text-brand-700 underline" onClick={() => setText(`/${c.id} `)}>/{c.id}</button> {c.say}</li>)}</ul>
        )}
        <details className="text-[13px]">
          <summary className="cursor-pointer font-semibold">All commands ({COMMANDS.length})</summary>
          <ul className="mt-1.5 space-y-1">{COMMANDS.map((c) => <li key={c.id}><code>/{c.id}</code>{c.needs ? <span className="muted"> {`<${c.needs}>`}</span> : null}: {c.say}</li>)}</ul>
        </details>
      </section>

      <section className="card space-y-2.5">
        <p className="text-[15px] font-bold">Recipes</p>
        <p className="muted text-[13px]">A recipe is a job you repeat, as a list of commands in order. Tap a step to open it.</p>
        {[...RECIPES, ...mine].map((r) => (
          <div key={r.id} className="rounded-2xl bg-surface-wash p-3">
            <div className="flex items-start justify-between gap-2">
              <p className="text-[14px] font-bold">{r.title}</p>
              {mine.includes(r) && <button type="button" className="text-slate-500" aria-label={`Delete the recipe ${r.title}`} onClick={() => setMine(mine.filter((x) => x.id !== r.id))}><Trash2 size={15} /></button>}
            </div>
            {r.say && <p className="muted text-[12px]">{r.say}</p>}
            <ol className="mt-1.5 flex flex-wrap gap-1.5">
              {r.steps.map((s, i) => <li key={i}><button type="button" className="chip !min-h-[32px] !px-2.5 text-[12px]" onClick={() => go(s)}>{i + 1}. {s}</button></li>)}
            </ol>
          </div>
        ))}
        <details className="text-[13px]">
          <summary className="cursor-pointer font-semibold">Make your own recipe</summary>
          <div className="mt-2 space-y-2">
            <input className="input w-full" value={rTitle} onChange={(e) => setRTitle(e.target.value)} placeholder="Recipe name" />
            <textarea className="input w-full" rows={3} dir="ltr" value={rLines} onChange={(e) => setRLines(e.target.value)} placeholder={'/alerts\n/lit-search zinc\n/screen'} />
            {bad.length > 0 && <p className="text-amber-800">Left out, not a known command: {bad.join(', ')}</p>}
            <button type="button" className="btn-soft inline-flex min-h-[38px] items-center gap-1 px-3" onClick={save}><Plus size={14} /> Save the recipe</button>
          </div>
        </details>
      </section>

      <section className="card space-y-2">
        <p className="text-[15px] font-bold">Connections</p>
        <ul className="divide-y divide-line">
          {CONNECTORS.map((c) => {
            const on = !c.key || Boolean(settings[c.key]);
            return (
              <li key={c.name} className="flex items-center gap-2 py-2 text-[13px]">
                {on ? <CircleCheck size={16} className="shrink-0 text-green-700" aria-hidden="true" /> : <CircleDashed size={16} className="shrink-0 text-slate-400" aria-hidden="true" />}
                <span className="min-w-0 flex-1"><b>{c.name}</b> <span className="muted">{c.what}</span></span>
                <span className="shrink-0 text-[12px]">{!c.key ? 'No key needed' : on ? 'Connected' : <Link className="font-semibold text-brand-700 underline" to={c.where}>Add in {c.whereSay}</Link>}</span>
              </li>
            );
          })}
          <li className="flex items-center gap-2 py-2 text-[13px]">
            <PlugZap size={16} className="shrink-0 text-green-700" aria-hidden="true" />
            <span className="min-w-0 flex-1"><b>The app's own server for other AI tools (MCP)</b> <span className="muted">Library search and paper details only, read-only, with your own sign-in. Managers and supervisors first.</span></span>
            <span className="shrink-0 text-[12px]"><Link className="font-semibold text-brand-700 underline" to="/settings">Set up in Settings</Link></span>
          </li>
        </ul>
      </section>
    </Page>
  );
}
