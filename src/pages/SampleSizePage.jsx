import { useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { Page } from '../components/ui.jsx';
import SampleSize from '../components/SampleSize.jsx';
import { calcFor, clusterWords, measureFor, papersOf, settle } from '../lib/proposalchain.js';
import { projectToolUrl } from '../lib/projectscope.js';
import { projectForPath } from '../lib/projects.js';
import { getStore, setStore, useStore } from '../lib/store.js';

// The calculator on its own, for a quick answer with no proposal open.
export default function SampleSizePage() {
  const { pathname, search } = useLocation();
  const [note, setNote] = useState('');
  // Opened from a project whose proposal is being written, the result goes straight into it.
  const project = projectForPath(pathname, search)?.project || null;
  const [proposals] = useStore('proposals', []);
  const mine = project ? (Array.isArray(proposals) ? proposals : []).find((x) => x?.projectId === project.id) : null;
  const use = (sampleSizeText) => {
    if (!project || !getStore('projects', []).some(p => p?.id === project.id)) { setNote('This project is no longer available.'); return; }
    const papers = papersOf(mine, getStore('library', []) || []);
    setStore('proposals', (getStore('proposals', []) || []).map((x) => (x?.id === mine.id ? settle({ ...x, sampleSizeText }, papers) : x)));
    setNote('Saved in your proposal.');
  };
  return (
    <Page title="Sample size" subtitle="Ten common designs. The sentence under the result is ready for your methods section.">
      <SampleSize saved={mine?.sampleSizeText || ''} onUse={mine ? use : null} start={calcFor(mine?.chain?.f) || 'prevalence'} measure={measureFor(mine?.chain?.f)} units={clusterWords(mine?.chain?.f)} />
      {note && <p className="text-sm font-semibold text-emerald-800">{note} <Link className="underline" to={projectToolUrl("/proposal?step=sample",project?.id)}>Go back to the step</Link></p>}
    </Page>
  );
}
