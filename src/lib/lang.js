import { useStore } from './store.js';

// English is the main language. Each screen shows one language at a time:
// Arabic only when the person switches the interface to Arabic in Settings or Home.
export function useArabic() {
  const [settings] = useStore('settings', {});
  return settings.lang === 'ar';
}
