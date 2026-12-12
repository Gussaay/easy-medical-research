import { useEffect, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { useStore } from '../lib/store.js';
import { watchForUpdates } from '../lib/webUpdate.js';

// "New version" bar for the web app. Shown only when a newer release is live
// and the page could not switch by itself (for example, while something is being typed).
export default function NewVersionBar() {
  const [settings] = useStore('settings', {});
  const [build, setBuild] = useState(null);
  useEffect(() => watchForUpdates(setBuild), []);
  if (!build) return null;
  const ar = settings.lang === 'ar';
  return (
    <div
      role="status"
      dir={ar ? 'rtl' : 'ltr'}
      className="fixed inset-x-3 z-[60] mx-auto flex max-w-md items-center gap-3 rounded-2xl px-4 py-3 shadow-lg"
      style={{ bottom: 'calc(88px + env(safe-area-inset-bottom, 0px))', background: 'var(--brand, #233A8C)', color: 'var(--on-brand, #fff)' }}
    >
      <RefreshCw size={18} aria-hidden="true" />
      <span className="flex-1 text-sm">
        {ar ? 'نسخة جديدة من التطبيق متاحة.' : 'A new version of the app is ready.'}
      </span>
      <button
        type="button"
        onClick={() => window.location.reload()}
        className="rounded-xl px-3 py-1.5 text-sm font-semibold"
        style={{ background: '#F0C27B', color: '#1A1F3D' }}
      >
        {ar ? 'تحديث' : 'Update'}
      </button>
    </div>
  );
}
