// The abstract read aloud sentence by sentence (waiting list, Dec 2026:
// "audio abstract"). Uses the device's own voice, as the Listen buttons do,
// so nothing is sent anywhere.

import { splitSentences } from './sentenceSplit.js';

/** Title first, then the abstract's sentences; section labels like "METHODS:" kept as their own short line. */
export function speechSentences(title = '', abstract = '') {
  const body = String(abstract || '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\b([A-Z][A-Z ]{3,}):\s*/g, '$1. ');
  return [String(title || '').trim(), ...splitSentences(body)].filter(Boolean);
}

export const SPEEDS = [0.8, 1, 1.25, 1.5];

/** The voice language for a sentence. */
export const speechLang = (text = '') => (/[؀-ۿ]/.test(text) ? 'ar-SA' : 'en-US');
