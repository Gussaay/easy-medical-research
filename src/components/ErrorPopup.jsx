// The pop-up for any error in the app: what went wrong and what to do, in plain
// words, with "Try again" where the page can be run again. Every error is also
// reported to the admin dashboard (Admin > Errors) without the person's text or keys.
import { useEffect, useRef, useState } from 'react';
import { RefreshCw, TriangleAlert, X } from 'lucide-react';
import { ERROR_EVENT, bugReport, isNoise, isNotice, plainError, showError } from '../lib/bugs.js';
import { getStore } from '../lib/store.js';

async function report(raw, tool, kind) {
  const r = bugReport(raw, { tool, kind, uid: getStore('account', null)?.uid || '' });
  if (!r) return;
  try { const { sendBugReport } = await import('../lib/cloud.js'); await sendBugReport(r); } catch { /* reported next time */ }
}

export default function ErrorPopup() {
  const [now, setNow] = useState(null);
  const shownAt = useRef(new Map());
  useEffect(() => {
    const onError = (e) => {
      const { raw, tool, kind, popup } = e.detail || {};
      report(raw, tool, kind);
      if (!popup) return;
      // The same message on the same page shows once a minute at most.
      const key = `${tool}|${raw}`;
      const last = shownAt.current.get(key) || 0;
      if (Date.now() - last < 60000) return;
      shownAt.current.set(key, Date.now());
      setNow({ raw, tool, notice: isNotice(raw), ...plainError(raw) });
    };
    const onWindowError = (e) => { if (!isNoise(e?.message)) showError(e?.error || e?.message, { kind: 'crash' }); };
    const onRejection = (e) => { const r = e?.reason; if (r && !isNoise(r)) showError(r, { kind: 'crash' }); };
    window.addEventListener(ERROR_EVENT, onError);
    window.addEventListener('error', onWindowError);
    window.addEventListener('unhandledrejection', onRejection);
    return () => {
      window.removeEventListener(ERROR_EVENT, onError);
      window.removeEventListener('error', onWindowError);
      window.removeEventListener('unhandledrejection', onRejection);
    };
  }, []);
  if (!now) return null;
  const close = () => setNow(null);
  const stale = /updated while it was open/.test(now.cause);
  return (
    <div className="fixed inset-0 z-[80] flex items-end justify-center bg-slate-900/40 p-3 sm:items-center" role="presentation" onClick={close}>
      <div role="alertdialog" aria-modal="true" aria-labelledby="err-title" aria-describedby="err-body"
        className="w-full max-w-md rounded-[20px] bg-card p-5 shadow-xl" onClick={(e) => e.stopPropagation()} data-error-popup>
        <div className="flex items-start gap-3">
          <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full ${now.notice ? 'bg-amber-100 text-amber-800' : 'bg-red-100 text-red-700'}`}>
            <TriangleAlert size={20} aria-hidden="true" />
          </span>
          <div className="min-w-0 flex-1">
            <h2 id="err-title" className="text-[17px] font-bold leading-6">{now.notice ? 'One thing first' : 'Something went wrong'}</h2>
            <div id="err-body" className="mt-1 space-y-2 text-[14px] leading-6">
              <p><span className="font-semibold">What happened: </span>{now.cause}</p>
              <p><span className="font-semibold">What to do: </span>{now.notice ? 'Do that, then run the tool again.' : now.todo}</p>
              {!now.notice && now.detail && now.detail !== now.cause && <p className="muted break-words text-[12px] leading-5">{now.detail.slice(0, 200)}</p>}
              {!now.notice && <p className="muted text-[12px] leading-5">This was reported to the app team automatically, without your text or keys.</p>}
            </div>
          </div>
          <button type="button" className="-me-2 -mt-2 flex h-10 w-10 shrink-0 items-center justify-center rounded-full hover:bg-slate-100" aria-label="Close" onClick={close}>
            <X size={18} aria-hidden="true" />
          </button>
        </div>
        <div className="mt-4 flex flex-wrap justify-end gap-2">
          {stale
            ? <button type="button" className="btn-primary min-h-[44px] px-4" onClick={() => window.location.reload()}><RefreshCw size={16} aria-hidden="true" /> Reload the app</button>
            : <button type="button" className="btn-primary min-h-[44px] px-5" onClick={close} autoFocus>OK</button>}
        </div>
      </div>
    </div>
  );
}
