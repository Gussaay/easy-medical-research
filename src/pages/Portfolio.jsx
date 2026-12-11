import { useState } from 'react';
import { Loader2 } from 'lucide-react';
import { Page, CopyButton, ErrorNote, PaperCard } from '../components/ui.jsx';
import { useStore } from '../lib/store.js';

/** ORCID public record import + research portfolio. */
export default function Portfolio() {
  const [orcid, setOrcid] = useState('');
  const [works, setWorks] = useState([]);
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [library, setLibrary] = useStore('library', []);
  const [sessions] = useStore('councilSessions', []);

  const fetchOrcid = async () => {
    const id = orcid.trim().replace(/^https?:\/\/orcid\.org\//, '');
    if (!/^\d{4}-\d{4}-\d{4}-\d{3}[\dX]$/.test(id)) {
      setError('Enter a valid ORCID iD, e.g. 0000-0002-1825-0097.');
      return;
    }
    setBusy(true); setError('');
    try {
      const [recordRes, worksRes] = await Promise.all([
        fetch(`https://pub.orcid.org/v3.0/${id}/record`, { headers: { Accept: 'application/json' } }),
        fetch(`https://pub.orcid.org/v3.0/${id}/works`, { headers: { Accept: 'application/json' } }),
      ]);
      if (!worksRes.ok) throw new Error(`ORCID returned ${worksRes.status}.`);
      const record = recordRes.ok ? await recordRes.json() : null;
      const given = record?.person?.name?.['given-names']?.value || '';
      const family = record?.person?.name?.['family-name']?.value || '';
      setName(`${given} ${family}`.trim());
      const data = await worksRes.json();
      const parsed = (data.group || []).map((group) => {
        const summary = group['work-summary']?.[0] || {};
        const doi = (summary['external-ids']?.['external-id'] || [])
          .find((e) => e['external-id-type'] === 'doi')?.['external-id-value'];
        return {
          id: summary['put-code'] || Math.random(),
          title: summary.title?.title?.value || 'Untitled',
          year: Number(summary['publication-date']?.year?.value) || null,
          journal: summary['journal-title']?.value || '',
          doi: doi || '',
          authors: [],
          abstract: '',
          source: 'ORCID',
        };
      });
      setWorks(parsed);
      if (!parsed.length) setError('No public works on that ORCID record.');
    } catch (e) {
      setError(e.message);
    }
    setBusy(false);
  };

  const portfolioText = [
    name ? `Research portfolio — ${name}` : 'Research portfolio',
    `ORCID: ${orcid.trim()}`,
    '',
    `Publications (${works.length}):`,
    ...works.map((w, i) => `${i + 1}. ${w.title}${w.journal ? ` — ${w.journal}` : ''}${w.year ? ` (${w.year})` : ''}${w.doi ? ` doi:${w.doi}` : ''}`),
    '',
    `Library papers curated: ${library.length}`,
    `Research council sessions: ${sessions.length}`,
  ].join('\n');

  return (
    <Page title="ORCID & portfolio" subtitle="Your research CV, from your public record">
      <ErrorNote error={error} />
      <section className="card space-y-3">
        <p className="muted text-sm">
          Import your public ORCID works into the library and build a portfolio
          you can show supervisors and employers. Reading public records is free;
          ORCID sign-in terms must be checked before charging for it.
        </p>
        <input className="input" placeholder="ORCID iD, e.g. 0000-0002-1825-0097"
          value={orcid} onChange={(e) => setOrcid(e.target.value)} />
        <button className="btn-primary w-full" disabled={busy || !orcid.trim()} onClick={fetchOrcid}>
          {busy ? <Loader2 size={18} className="animate-spin" /> : null} Fetch my works
        </button>
        {name && <p className="font-extrabold">{name} · {works.length} works</p>}
        {works.length > 0 && (
          <>
            <button className="btn-soft w-full" onClick={() => {
              const fresh = works.filter((w) => !library.some((p) => p.doi && p.doi === w.doi));
              setLibrary([...fresh.map((w) => ({ ...w, savedAt: Date.now() })), ...library]);
            }}>Add all to library</button>
            <CopyButton text={portfolioText} label="Copy portfolio" />
          </>
        )}
      </section>
      {works.map((work) => <PaperCard key={work.id} paper={work} />)}
    </Page>
  );
}
