import { createContext, useCallback, useContext, useLayoutEffect, useMemo, useRef, useState, useTransition } from 'react';
import { Router, UNSAFE_createHashHistory as createHashHistory } from 'react-router-dom';

const Next = createContext('');
/** The address a tap has asked for while its page is still being made, else ''. */
export const useNextPage = () => useContext(Next);

/**
 * The app's router. The next page is made while this one stays usable, and a thin line at the top runs
 * from the moment of the tap, so a page that takes a moment never looks like a tap that did nothing
 * (Dr Qusay, 26 Dec 2026: "smooth navigation without freeze or hanging").
 */
export default function AppRouter({ children }) {
  const held = useRef(null);
  if (!held.current) {
    // Also accept /companion as a printed link; use the app's canonical hash route.
    if (/^\/companion\/?$/.test(window.location.pathname) && !window.location.hash) {
      window.history.replaceState(window.history.state, '', '/#/companion'+window.location.search);
    }
    held.current = createHashHistory({ window, v5Compat: true });
  }
  const history = held.current;
  const [at, setAt] = useState({ action: history.action, location: history.location });
  const [next, setNext] = useState('');
  const [busy, start] = useTransition();
  const go = useCallback((to) => {
    setNext(to.location.pathname);
    start(() => setAt({ action: to.action, location: to.location }));
  }, []);
  useLayoutEffect(() => history.listen(go), [history, go]);
  const routes = useMemo(() => <Router navigator={history} location={at.location} navigationType={at.action}>{children}</Router>, [at, children, history]);
  return (
    <Next.Provider value={busy ? next : ''}>
      {busy && <div className="nav-line" role="progressbar" aria-label="Opening" data-opening />}
      {routes}
    </Next.Provider>
  );
}
