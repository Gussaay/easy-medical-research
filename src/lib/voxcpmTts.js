// VoxCPM2 voice cloning via the free public OpenBMB demo on
// Hugging Face Spaces (same route as x-half/voice-clone-tts).
// Honest caveats, shown in the UI: it is a public demo — it can be
// slow, queued or briefly down; the reference clip and the text are
// sent to Hugging Face. Personal/BETA engine; a paid product should
// self-host the Apache-2.0 model instead.
import { getStore } from './store.js';
import { permissionsFor } from './permissions.js';
import { assertNoPatientIdentifiers, requireAiConsent, requestScope } from './aiconsent.js';
const BASE = 'https://openbmb-voxcpm-demo.hf.space';

async function uploadRef(file) {
  const form = new FormData();
  form.append('files', file, 'voice-reference.wav');
  const res = await fetch(`${BASE}/gradio_api/upload`, { method: 'POST', body: form });
  if (!res.ok) throw new Error('Could not upload the reference clip to the demo.');
  const paths = await res.json();
  return paths[0];
}

async function generateOnce(text, refPath, promptText) {
  const payload = {
    data: [text, '', { path: refPath, meta: { _type: 'gradio.FileData' } },
      !!promptText, promptText || '', 2.0, false, true],
  };
  const call = await fetch(`${BASE}/gradio_api/call/generate`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  if (!call.ok) throw new Error('The VoxCPM demo refused the request — it may be busy.');
  const { event_id: eventId } = await call.json();
  const stream = await fetch(`${BASE}/gradio_api/call/generate/${eventId}`);
  const body = await stream.text();
  let result = null;
  let event = '';
  for (const line of body.split('\n')) {
    if (line.startsWith('event:')) event = line.slice(6).trim();
    else if (line.startsWith('data:')) {
      try {
        const d = JSON.parse(line.slice(5));
        if (event === 'error') throw new Error('VoxCPM demo error: generation refused');
        if (Array.isArray(d) && d.length) result = d;
      } catch (e) {
        if (e.message.startsWith('VoxCPM')) throw e;
      }
    }
  }
  if (!result) throw new Error('The demo finished without audio (queue dropped). Try again in a minute.');
  const url = result[0].url || `${BASE}/gradio_api/file=${result[0].path}`;
  const target = new URL(url, BASE);
  if (target.origin !== BASE) throw new Error('The demo returned an unexpected audio location.');
  const audio = await fetch(target.href);
  if (!audio.ok) throw new Error('Could not download the generated audio.');
  return audio.blob();
}

// Decode every part and re-encode as one WAV, whatever format the
// demo returned for each chunk.
async function joinToWav(blobs) {
  const ctx = new (window.AudioContext || window.webkitAudioContext)();
  const buffers = [];
  for (const blob of blobs) {
    buffers.push(await ctx.decodeAudioData(await blob.arrayBuffer()));
  }
  const rate = buffers[0].sampleRate;
  const gap = Math.floor(rate * 0.25);
  const total = buffers.reduce((n, b) => n + b.length, 0) + gap * (buffers.length - 1);
  const mix = ctx.createBuffer(1, total, rate);
  const out = mix.getChannelData(0);
  let offset = 0;
  for (const b of buffers) {
    out.set(b.getChannelData(0), offset);
    offset += b.length + gap;
  }
  const wav = encodeWav(out, rate);
  const blob = new Blob([wav], { type: 'audio/wav' });
  return { blob, url: URL.createObjectURL(blob), seconds: total / rate, ext: 'wav' };
}

function encodeWav(samples, rate) {
  const buffer = new ArrayBuffer(44 + samples.length * 2);
  const view = new DataView(buffer);
  const write = (o, s) => { for (let i = 0; i < s.length; i += 1) view.setUint8(o + i, s.charCodeAt(i)); };
  write(0, 'RIFF'); view.setUint32(4, 36 + samples.length * 2, true); write(8, 'WAVEfmt ');
  view.setUint32(16, 16, true); view.setUint16(20, 1, true); view.setUint16(22, 1, true);
  view.setUint32(24, rate, true); view.setUint32(28, rate * 2, true);
  view.setUint16(32, 2, true); view.setUint16(34, 16, true);
  write(36, 'data'); view.setUint32(40, samples.length * 2, true);
  samples.forEach((s, i) => view.setInt16(44 + i * 2, Math.max(-1, Math.min(1, s)) * 0x7fff, true));
  return buffer;
}

/**
 * Voice the whole script in the cloned voice (single narrator:
 * host labels are stripped). `refFile` is the user's 3–10s clip,
 * `promptText` its exact transcript.
 */
export async function generateVoxcpmPodcast(script, { refFile, promptText }, onProgress) {
  if (!refFile) throw new Error('Add your reference clip first (3–10 seconds, clean speech).');
  if (!permissionsFor(getStore('account', null), getStore('permTable', null)).useAi) throw new Error('Your account cannot use AI tools.');
  assertNoPatientIdentifiers(String(script || '') + '\n' + String(promptText || ''));
  const consentScope = requestScope();
  await requireAiConsent(consentScope, { channel: 'voice-demo' });
  const turns = script.split('\n').map((l) => l.trim()).filter(Boolean)
    .map((l) => l.replace(/^[^:]{1,30}:\s*/, ''));
  onProgress?.('Uploading your reference clip…');
  const refPath = await uploadRef(refFile);
  const parts = [];
  for (let i = 0; i < turns.length; i += 1) {
    if (!permissionsFor(getStore('account', null), getStore('permTable', null)).useAi) throw new Error('Your account cannot use AI tools.');
    await requireAiConsent(consentScope, { channel: 'voice-demo' });
    // One retry per chunk: the free demo drops jobs under load.
    try {
      parts.push(await generateOnce(turns[i], refPath, promptText));
    } catch {
      await new Promise((r) => setTimeout(r, 15000));
      await requireAiConsent(consentScope, { channel: 'voice-demo' });
      parts.push(await generateOnce(turns[i], refPath, promptText));
    }
    onProgress?.(i + 1, turns.length);
  }
  return joinToWav(parts);
}
