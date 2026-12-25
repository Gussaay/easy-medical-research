// The roles of a dataset's columns (studyroles.js), kept up to date on the page: what the person picked,
// else what the proposal of its project says, else what the text and the names suggest.
import { useMemo } from 'react';
import { useStore } from './store.js';
import { rolesFor } from './projectdata.js';

export function useRoles(dataset, text = '') {
  const [outcomes, setOutcomes] = useStore('analysisOutcome', {});
  const [chosen, setChosen] = useStore('analysisRoles', {});
  const [proposals] = useStore('proposals', []);
  const [projects] = useStore('projects', []);
  const roles = useMemo(() => rolesFor(dataset, text), [dataset, text, outcomes, chosen, proposals, projects]);
  const set = (part, name) => {
    if (part === 'outcome') setOutcomes({ ...(outcomes || {}), [dataset.id]: name });
    else setChosen({ ...(chosen || {}), [dataset.id]: { ...((chosen || {})[dataset.id] || {}), [part]: name } });
  };
  return [roles, set, Boolean(dataset && (outcomes || {})[dataset.id])];
}
