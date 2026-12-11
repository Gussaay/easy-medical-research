// Microsoft Edge neural voices: 322 voices in 142 locales, free and
// keyless through the same endpoint Edge's read-aloud uses —
// including Egyptian Arabic (Salma, Shakir). Honest caveat: this is
// an unofficial endpoint; it can change or block without notice, so
// it is the personal-use engine while Gemini stays the dependable
// one for a paid product. Each host turn is voiced separately and
// the MP3 parts joined.
export const EDGE_VOICES = [
  { name: 'ar-EG-SalmaNeural', label: 'Salma — Egyptian Arabic ♀' },
  { name: 'ar-EG-ShakirNeural', label: 'Shakir — Egyptian Arabic ♂' },
  { name: 'ar-SA-ZariyahNeural', label: 'Zariyah — Saudi Arabic ♀' },
  { name: 'ar-SA-HamedNeural', label: 'Hamed — Saudi Arabic ♂' },
  { name: 'ar-AE-FatimaNeural', label: 'Fatima — Emirati Arabic ♀' },
  { name: 'ar-AE-HamdanNeural', label: 'Hamdan — Emirati Arabic ♂' },
  { name: 'ar-LB-LaylaNeural', label: 'Layla — Lebanese Arabic ♀' },
  { name: 'ar-JO-SanaNeural', label: 'Sana — Jordanian Arabic ♀' },
  { name: 'ar-KW-NouraNeural', label: 'Noura — Kuwaiti Arabic ♀' },
  { name: 'ar-QA-AmalNeural', label: 'Amal — Qatari Arabic ♀' },
  { name: 'en-US-AriaNeural', label: 'Aria — American English ♀' },
  { name: 'en-US-GuyNeural', label: 'Guy — American English ♂' },
  { name: 'en-US-JennyNeural', label: 'Jenny — American English ♀' },
  { name: 'en-US-ChristopherNeural', label: 'Christopher — American English ♂' },
  { name: 'en-GB-SoniaNeural', label: 'Sonia — British English ♀' },
  { name: 'en-GB-RyanNeural', label: 'Ryan — British English ♂' },
  { name: 'en-AU-NatashaNeural', label: 'Natasha — Australian English ♀' },
  { name: 'en-IN-NeerjaNeural', label: 'Neerja — Indian English ♀' },
];

export async function generateEdgePodcast(script, hosts, onProgress) {
  const { EdgeTTSBrowser } = await import('edge-tts-universal/browser');
  const turns = script.split('\n').map((l) => l.trim()).filter(Boolean);
  const parts = [];
  for (let i = 0; i < turns.length; i += 1) {
    const match = turns[i].match(/^([^:]{1,30}):\s*(.+)$/);
    const host = match && hosts.find((h) => h.name.toLowerCase() === match[1].trim().toLowerCase());
    const text = match ? match[2] : turns[i];
    const voice = (host || hosts[0]).edgeVoice;
    const tts = new EdgeTTSBrowser(text, voice, { rate: '-4%' });
    const { audio } = await tts.synthesize();
    parts.push(audio);
    onProgress?.(i + 1, turns.length);
  }
  const blob = new Blob(parts, { type: 'audio/mpeg' });
  return { blob, url: URL.createObjectURL(blob), seconds: 0, ext: 'mp3' };
}
