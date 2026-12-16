// One-command shortcuts: "/lit-search zinc diarrhoea" opens the tool that does the job,
// with the words already filled in. A command only opens a page; it never runs a search,
// spends AI or changes anything by itself. Recipes are saved lists of commands.

export const COMMANDS = [
  { id: 'lit-search', say: 'Search the literature', to: (q) => `/literature${q ? `?q=${encodeURIComponent(q)}` : ''}`, needs: 'topic' },
  { id: 'review', say: 'Start a systematic review pipeline', to: (q) => `/pipeline${q ? `?topic=${encodeURIComponent(q)}` : ''}`, needs: 'topic' },
  { id: 'ask', say: 'Ask the evidence a clinical question', to: (q) => `/ask?mode=clinical${q ? `&q=${encodeURIComponent(q)}` : ''}`, needs: 'question' },
  { id: 'extract-data', say: 'Extract data from your included studies', to: () => '/meta?tab=extract' },
  { id: 'screen', say: 'Screen titles and abstracts', to: () => '/screening' },
  { id: 'cite', say: 'Build citations and cite inside your text', to: () => '/citation' },
  { id: 'check', say: 'Run the checks before you submit', to: () => '/submit-check' },
  { id: 'thesis', say: 'Open the thesis formatter', to: () => '/thesis' },
  { id: 'aims', say: 'Build a specific aims page', to: () => '/specific-aims' },
  { id: 'respond', say: 'Answer reviewer or examiner comments point by point', to: () => '/response-builder' },
  { id: 'alerts', say: 'Check your saved alerts for new papers and trials', to: () => '/alerts' },
  { id: 'team', say: 'Ask the research team (Scout, Synthesis, Critic)', to: (q) => `/council?team=1${q ? `&q=${encodeURIComponent(q)}` : ''}`, needs: 'topic' },
];

const NAMES = Object.fromEntries(COMMANDS.map((c) => [c.id, c]));
// Short forms people type
const ALIASES = { search: 'lit-search', lit: 'lit-search', literature: 'lit-search', extract: 'extract-data', submit: 'check', 'specific-aims': 'aims', response: 'respond', reviewers: 'respond', alert: 'alerts', agents: 'team' };

/** "/lit-search zinc" → { command, words, to }. Anything else → null. */
export function parseCommand(text = '') {
  const m = String(text).trim().match(/^\/([a-z-]+)\s*(.*)$/i);
  if (!m) return null;
  const name = m[1].toLowerCase();
  const command = NAMES[name] || NAMES[ALIASES[name]];
  if (!command) return null;
  const words = m[2].trim();
  return { command, words, to: command.to(words) };
}

/** Commands whose name starts with what is typed so far, for the list under the box. */
export function suggestCommands(text = '') {
  const m = String(text).trim().match(/^\/([a-z-]*)/i);
  if (!m) return [];
  const start = m[1].toLowerCase();
  return COMMANDS.filter((c) => c.id.startsWith(start) || Object.entries(ALIASES).some(([a, id]) => id === c.id && a.startsWith(start) && start));
}

// Ready-made recipes: a fixed order of commands for a job that repeats.
export const RECIPES = [
  { id: 'weekly', title: 'Weekly evidence check', steps: ['/alerts', '/lit-search', '/screen'], say: 'New papers and trials on your saved topics, then screen what is new.' },
  { id: 'review', title: 'Systematic review, from search to extraction', steps: ['/review', '/screen', '/extract-data', '/check'], say: 'The same order as the review journey.' },
  { id: 'thesis', title: 'Thesis chapter round', steps: ['/thesis', '/cite', '/respond', '/check'], say: 'Write, cite, answer the comments, then run the checks.' },
];

/** A recipe the user saves: a title and lines that each start with a known command. */
export function cleanRecipe(title, lines) {
  const steps = String(lines || '').split('\n').map((l) => l.trim()).filter(Boolean);
  const good = steps.filter((s) => parseCommand(s));
  const bad = steps.filter((s) => !parseCommand(s));
  return { title: String(title || '').trim() || 'My recipe', steps: good, bad };
}
