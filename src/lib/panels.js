// The paper's tools sit in panels on the project page (References, Results
// and analysis, and so on). Anything on the page, the step card or the
// assistant, can open one by its id: the panel opens and comes into view.
import { useEffect, useRef } from 'react';

const EVENT = 'era:panel';

/** Opens the panel with this id and scrolls to it. */
export function openPanel(id) {
  if (!id || typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent(EVENT, { detail: { id } }));
}

/** Calls fn when the panel with this id is asked to open. */
export function usePanelOpen(id, fn) {
  useEffect(() => {
    const on = (e) => { if (e.detail?.id === id) fn(); };
    window.addEventListener(EVENT, on);
    return () => window.removeEventListener(EVENT, on);
  }, [id]); // eslint-disable-line react-hooks/exhaustive-deps
}

/** Calls fn(id) whenever any panel is asked to open; fn may change between renders. */
export function useAnyPanel(fn) {
  const latest = useRef(fn);
  latest.current = fn;
  useEffect(() => {
    const on = (e) => latest.current?.(e.detail?.id);
    window.addEventListener(EVENT, on);
    return () => window.removeEventListener(EVENT, on);
  }, []);
}

/** The panel that holds the tools for each guide step, where there is one. */
export const STEP_PANEL = {
  references: 'references',
  claims: 'references',
  evidence: 'references',
  language: 'review',
  appraise: 'methods',
  originality: 'originality',
  clean: 'results',
  reanalyse: 'results',
  datacheck: 'results',
  checks: 'readiness',
  critique: 'readiness',
};

/**
 * The tools each panel already links to or holds. A step's other tools stay
 * on its card next to the button that opens its panel, so none goes missing.
 */
export const PANEL_TOOLS = {
  references: ['/verify', '/citation', '/evidence', '/literature'],
  results: ['/analysis', '/data', '/figures', '/studies?at=combine&show=meta'],
  methods: ['/read?open=appraise', '/learn?tab=checklists'],
  review: ['/studio?tab=voice'],
  originality: ['/studio?tab=originality'],
  readiness: [],
};

/** The step's tools that its panel does not hold. */
export const toolsOutside = (step, panel) => (step?.tools || []).filter((t) => !(PANEL_TOOLS[panel] || []).includes(t.to));
