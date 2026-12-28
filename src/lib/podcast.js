// Podcast audio on the researcher's own Gemini key: multi-speaker
// TTS (gemini-2.5-flash-preview-tts), two hosts in one conversation.
// Long scripts are voiced in segments and the PCM joined, then
// wrapped as a WAV the phone can play and share.
import { getStore } from './store.js';
import { permissionsFor } from './permissions.js';
import { requireAiConsent, requestScope, assertNoPatientIdentifiers } from './aiconsent.js';

export const VOICES = [
  ['Kore', 'firm, clear'], ['Aoede', 'breezy, warm'], ['Leda', 'youthful'],
  ['Zephyr', 'bright'], ['Puck', 'upbeat'], ['Charon', 'informative, deep'],
  ['Fenrir', 'excitable'], ['Orus', 'firm, steady'], ['Alnilam', 'firm'],
  ['Schedar', 'even'], ['Callirrhoe', 'easy-going'], ['Autonoe', 'bright'],
  ['Enceladus', 'breathy'], ['Iapetus', 'clear'], ['Umbriel', 'easy-going'],
  ['Algieba', 'smooth'], ['Despina', 'smooth'], ['Erinome', 'clear'],
  ['Algenib', 'gravelly'], ['Rasalgethi', 'informative'], ['Laomedeia', 'upbeat'],
  ['Achernar', 'soft'], ['Gacrux', 'mature'], ['Pulcherrima', 'forward'],
  ['Achird', 'friendly'], ['Zubenelgenubi', 'casual'], ['Vindemiatrix', 'gentle'],
  ['Sadachbia', 'lively'], ['Sadaltager', 'knowledgeable'], ['Sulafat', 'warm'],
].map(([name, style]) => ({ name, label: `${name} — ${style}` }));

const SAMPLE_RATE = 24000;

function base64ToBytes(b64) {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) bytes[i] = bin.charCodeAt(i);
  return bytes;
}

/** Split a script into TTS-sized segments on speaker-turn boundaries. */
export function segmentScript(script, maxChars = 1400) {
  const turns = script.split('\n').map((l) => l.trim()).filter(Boolean);
  const segments = [];
  let current = '';
  for (const turn of turns) {
    if (current && current.length + turn.length + 1 > maxChars) {
      segments.push(current);
      current = turn;
    } else {
      current = current ? `${current}\n${turn}` : turn;
    }
  }
  if (current) segments.push(current);
  return segments;
}

async function voiceSegment(text, hosts, key, { model = 'gemini-2.5-flash-preview-tts', style = '' } = {}) {
  const res = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(key)}`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [{ parts: [{ text: `${style ? `Voice direction: ${style}. ` : ''}TTS the following conversation between ${hosts[0].name} and ${hosts[1].name}, natural podcast delivery with real pauses and reactions:\n${text}` }] }],
        generationConfig: {
          responseModalities: ['AUDIO'],
          speechConfig: {
            multiSpeakerVoiceConfig: {
              speakerVoiceConfigs: hosts.map((h) => ({
                speaker: h.name,
                voiceConfig: { prebuiltVoiceConfig: { voiceName: h.voice } },
              })),
            },
          },
        },
      }),
    },
  );
  if (!res.ok) {
    const detail = res.status === 400
      ? 'The script may have a formatting problem — each line must start with a host name and colon.'
      : res.status === 429
        ? 'Gemini rate limit hit — wait a minute and generate again; finished segments are kept.'
        : `Voice generation failed (${res.status}).`;
    throw new Error(detail);
  }
  const data = await res.json();
  const b64 = data.candidates?.[0]?.content?.parts?.find((p) => p.inlineData)?.inlineData?.data;
  if (!b64) throw new Error('The voice model returned no audio for a segment.');
  return base64ToBytes(b64);
}

function wavBlob(pcmChunks) {
  const total = pcmChunks.reduce((acc, c) => acc + c.length, 0);
  const buffer = new ArrayBuffer(44 + total);
  const view = new DataView(buffer);
  const writeText = (offset, text) => { for (let i = 0; i < text.length; i += 1) view.setUint8(offset + i, text.charCodeAt(i)); };
  writeText(0, 'RIFF');
  view.setUint32(4, 36 + total, true);
  writeText(8, 'WAVE');
  writeText(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, 1, true); // mono
  view.setUint32(24, SAMPLE_RATE, true);
  view.setUint32(28, SAMPLE_RATE * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeText(36, 'data');
  view.setUint32(40, total, true);
  const out = new Uint8Array(buffer);
  let offset = 44;
  for (const chunk of pcmChunks) { out.set(chunk, offset); offset += chunk.length; }
  return new Blob([buffer], { type: 'audio/wav' });
}

/**
 * Voice a whole script. onProgress(done, total) fires per segment.
 * Returns { blob, url, seconds }.
 */
export async function generatePodcastAudio(script, hosts, onProgress, options = {}) {
  assertNoPatientIdentifiers(script);
  const key = getStore('settings', {}).geminiKey;
  if (!key) throw new Error('Podcast audio needs your Gemini key (Settings).');
  if (!permissionsFor(getStore('account', null), getStore('permTable', null)).useAi) throw new Error('Your account cannot use AI tools.');
  const consentScope = requestScope();
  await requireAiConsent(consentScope, { channel: 'own' });
  const segments = segmentScript(script);
  const chunks = [];
  for (let i = 0; i < segments.length; i += 1) {
    if (!permissionsFor(getStore('account', null), getStore('permTable', null)).useAi) throw new Error('Your account cannot use AI tools.');
    await requireAiConsent(consentScope, { channel: 'own' });
    chunks.push(await voiceSegment(segments[i], hosts, key, options));
    onProgress?.(i + 1, segments.length);
  }
  const blob = wavBlob(chunks);
  const pcmBytes = chunks.reduce((acc, c) => acc + c.length, 0);
  return { blob, url: URL.createObjectURL(blob), seconds: Math.round(pcmBytes / (SAMPLE_RATE * 2)), ext: 'wav' };
}
