import { useState } from 'react';
import { Check, KeyRound } from 'lucide-react';
import { Link } from 'react-router-dom';
import { Page } from '../components/ui.jsx';
import { useStore } from '../lib/store.js';
import { STYLES } from '../lib/citations.js';
import { ask } from '../lib/ai.js';

export default function Settings() {
  const [settings, setSettings] = useStore('settings', {});
  const [key, setKey] = useState(settings.geminiKey || '');
  const [test, setTest] = useState('');
  const [busy, setBusy] = useState(false);

  const saveAndTest = async () => {
    setSettings({ ...settings, geminiKey: key.trim() });
    setBusy(true); setTest('');
    try {
      const reply = await ask('Reply with exactly: Ready.');
      setTest(reply.includes('Ready') ? 'Key works — AI features are on.' : `Key works (replied: ${reply.slice(0, 40)}).`);
    } catch (e) {
      setTest(e.message);
    }
    setBusy(false);
  };

  return (
    <Page title="Settings" subtitle="Your key, your style, your data">
      <section className="card space-y-3">
        <h2 className="flex items-center gap-2 text-lg font-extrabold">
          <KeyRound size={20} className="text-brand-700" /> Gemini API key
        </h2>
        <p className="muted text-sm leading-relaxed">
          In this personal version, AI features run on your own key, stored only on this device.
          Get one free at <b>aistudio.google.com</b> → Get API key. Search and citations need no key.
        </p>
        <input
          className="input"
          type="password"
          autoComplete="off"
          value={key}
          onChange={(e) => setKey(e.target.value)}
          placeholder="AIza…"
        />
        <button className="btn-primary w-full" disabled={!key.trim() || busy} onClick={saveAndTest}>
          <Check size={18} /> {busy ? 'Testing…' : 'Save and test key'}
        </button>
        {test && <p className="rounded-2xl bg-brand-50 p-3.5 text-sm font-semibold text-brand-900">{test}</p>}
      </section>

      <section className="card space-y-3">
        <h2 className="text-lg font-extrabold">Default citation style</h2>
        <div className="flex flex-wrap gap-2">
          {STYLES.map((s) => (
            <button
              key={s.id}
              className={`chip ${(settings.style || 'apa') === s.id ? 'chip-on' : ''}`}
              onClick={() => setSettings({ ...settings, style: s.id })}
            >
              {s.name}
            </button>
          ))}
        </div>
        <p className="muted text-sm">{STYLES.find((s) => s.id === (settings.style || 'apa'))?.note}.</p>
      </section>

      <section className="card space-y-2">
        <h2 className="text-lg font-extrabold">Plans & licences</h2>
        <p className="muted text-sm">See the plans, join with a seat code from your institution, or set up seats for your faculty.</p>
        <Link to="/plans" className="btn-soft w-full justify-center">Open plans & licences</Link>
      </section>

      <section className="card space-y-2">
        <h2 className="text-lg font-extrabold">About this version</h2>
        <p className="muted text-sm leading-relaxed">
          Phase 0 — your personal research assistant. Library, projects and references live on this
          device; cloud sync arrives in Phase 1. Literature comes from PubMed, Semantic Scholar and
          Crossref; the assistant cites only what it fetched.
        </p>
      </section>
    </Page>
  );
}
