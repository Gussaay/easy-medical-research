// When a page fails while drawing, the app showed a blank white page with no
// message (owner's test, 2026-12-16: three times). This catches the failure,
// says what happened, and offers a way on: try the page again, go home, or
// reload the app (a page left over from an older version needs a reload).
import { Component } from 'react';
import { useLocation } from 'react-router-dom';
import { RefreshCw, TriangleAlert } from 'lucide-react';
import { showError } from '../lib/bugs.js';

const OLD_BUILD = /dynamically imported module|Importing a module script failed|Loading chunk|Failed to fetch/i;

class Catch extends Component {
  constructor(props) { super(props); this.state = { error: null, tries: 0 }; }

  static getDerivedStateFromError(error) { return { error }; }

  componentDidCatch(error, info) {
    try { console.error('Page failed', error, info?.componentStack); } catch { /* nothing more to do */ }
    // Reported to Admin > Errors; this page already says what happened, so no pop-up on top.
    showError(error, { kind: 'crash', popup: false });
  }

  componentDidUpdate(prev) {
    // Moving to another page starts it fresh.
    if (prev.where !== this.props.where && this.state.error) this.setState({ error: null }); // eslint-disable-line react/no-did-update-set-state
  }

  render() {
    const { error, tries } = this.state;
    if (!error) return this.props.children;
    const stale = OLD_BUILD.test(String(error?.message || error));
    return (
      <main className="mx-auto max-w-lg px-4 py-12">
        <div role="alert" className="space-y-3 rounded-[20px] border border-amber-200 bg-amber-50 p-5 text-amber-950">
          <p className="flex items-center gap-2 text-[17px] font-bold"><TriangleAlert size={20} aria-hidden="true" /> This page stopped with an error</p>
          <p className="text-[14px] leading-6">
            {stale
              ? 'The app was updated while it was open, so this page could not load. Reload the app to get the new version. Your work is saved on this device.'
              : 'Your work is saved on this device. Try the page again, or go back to the start.'}
          </p>
          {!stale && <p className="break-words text-[12px] leading-5 text-amber-900/80">{String(error?.message || error).slice(0, 200)}</p>}
          <div className="flex flex-wrap gap-2 pt-1">
            {!stale && tries < 2 && (
              <button type="button" className="btn-primary min-h-[44px] px-4 text-[14px]" onClick={() => this.setState({ error: null, tries: tries + 1 })}>
                <RefreshCw size={15} aria-hidden="true" /> Try again
              </button>
            )}
            <button type="button" className={`${stale || tries >= 2 ? 'btn-primary' : 'rounded-full border border-amber-300 bg-white'} min-h-[44px] px-4 text-[14px]`} onClick={() => window.location.reload()}>Reload the app</button>
            <a href="#/" onClick={() => this.setState({ error: null })} className="inline-flex min-h-[44px] items-center rounded-full px-4 text-[14px] text-amber-950 underline">Go to the start</a>
          </div>
        </div>
      </main>
    );
  }
}

export default function PageError({ children }) {
  const { pathname } = useLocation();
  return <Catch where={pathname}>{children}</Catch>;
}
