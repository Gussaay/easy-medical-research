// Kokoro-82M on-device English TTS (Apache-2.0): 54 voices, truly
// unlimited and offline after the one-time model download (~90 MB,
// cached by the browser). English only — Arabic episodes use Gemini
// multi-speaker TTS or VoxCPM. Each host turn is voiced separately
// and the PCM joined into one WAV.
export const KOKORO_VOICES = [
  { name: 'af_heart', label: 'Heart — American ♀ (best rated)' },
  { name: 'af_bella', label: 'Bella — American ♀' },
  { name: 'af_nicole', label: 'Nicole — American ♀' },
  { name: 'af_sarah', label: 'Sarah — American ♀' },
  { name: 'af_sky', label: 'Sky — American ♀' },
  { name: 'af_aoede', label: 'Aoede — American ♀' },
  { name: 'af_kore', label: 'Kore — American ♀' },
  { name: 'af_alloy', label: 'Alloy — American ♀' },
  { name: 'af_jessica', label: 'Jessica — American ♀' },
  { name: 'af_nova', label: 'Nova — American ♀' },
  { name: 'af_river', label: 'River — American ♀' },
  { name: 'am_michael', label: 'Michael — American ♂' },
  { name: 'am_fenrir', label: 'Fenrir — American ♂' },
  { name: 'am_puck', label: 'Puck — American ♂' },
  { name: 'am_eric', label: 'Eric — American ♂' },
  { name: 'am_liam', label: 'Liam — American ♂' },
  { name: 'am_onyx', label: 'Onyx — American ♂' },
  { name: 'am_echo', label: 'Echo — American ♂' },
  { name: 'am_adam', label: 'Adam — American ♂' },
  { name: 'bf_emma', label: 'Emma — British ♀' },
  { name: 'bf_isabella', label: 'Isabella — British ♀' },
  { name: 'bf_alice', label: 'Alice — British ♀' },
  { name: 'bf_lily', label: 'Lily — British ♀' },
  { name: 'bm_george', label: 'George — British ♂' },
  { name: 'bm_lewis', label: 'Lewis — British ♂' },
  { name: 'bm_daniel', label: 'Daniel — British ♂' },
  { name: 'bm_fable', label: 'Fable — British ♂' },
];

let enginePromise = null;

async function loadEngine(onProgress) {
  if (!enginePromise) {
    enginePromise = (async () => {
      const { KokoroTTS } = await import('kokoro-js');
      return KokoroTTS.from_pretrained('onnx-community/Kokoro-82M-v1.0-ONNX', {
        dtype: 'q8',
        device: 'wasm',
        progress_callback: (info) => {
          if (info?.status === 'progress' && info.total) {
            onProgress?.(`Downloading voice model… ${Math.round((info.loaded / info.total) * 100)}% (one time, ~90 MB)`);
          }
        },
      });
    })();
    enginePromise.catch(() => { enginePromise = null; });
  }
  return enginePromise;
}

function floatToPcm16(floats) {
  const out = new Uint8Array(floats.length * 2);
  const view = new DataView(out.buffer);
  for (let i = 0; i < floats.length; i += 1) {
    const clamped = Math.max(-1, Math.min(1, floats[i]));
    view.setInt16(i * 2, clamped * 0x7fff, true);
  }
  return out;
}

function wavBlob(pcmChunks, sampleRate = 24000) {
  const total = pcmChunks.reduce((acc, c) => acc + c.length, 0);
  const buffer = new ArrayBuffer(44 + total);
  const view = new DataView(buffer);
  const writeText = (offset, text) => { for (let i = 0; i < text.length; i += 1) view.setUint8(offset + i, text.charCodeAt(i)); };
  writeText(0, 'RIFF');
  view.setUint32(4, 36 + total, true);
  writeText(8, 'WAVE');
  writeText(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeText(36, 'data');
  view.setUint32(40, total, true);
  const out = new Uint8Array(buffer);
  let offset = 44;
  for (const chunk of pcmChunks) { out.set(chunk, offset); offset += chunk.length; }
  return new Blob([buffer], { type: 'audio/wav' });
}

/** Split a long turn into sentences Kokoro handles comfortably. */
function sentenceChunks(text, maxChars = 420) {
  const sentences = text.split(/(?<=[.!?])\s+/).filter(Boolean);
  const chunks = [];
  let current = '';
  for (const sentence of sentences) {
    if (current && current.length + sentence.length + 1 > maxChars) {
      chunks.push(current);
      current = sentence;
    } else {
      current = current ? `${current} ${sentence}` : sentence;
    }
  }
  if (current) chunks.push(current);
  return chunks.length ? chunks : [text];
}

export async function generateKokoroPodcast(script, hosts, onProgress) {
  const tts = await loadEngine((msg) => onProgress?.(msg));
  const turns = script.split('\n').map((l) => l.trim()).filter(Boolean);
  const pcm = [];
  let seconds = 0;
  for (let i = 0; i < turns.length; i += 1) {
    const match = turns[i].match(/^([^:]{1,30}):\s*(.+)$/);
    const host = match && hosts.find((h) => h.name.toLowerCase() === match[1].trim().toLowerCase());
    const text = match ? match[2] : turns[i];
    const voice = (host || hosts[0]).kokoroVoice;
    for (const chunk of sentenceChunks(text)) {
      const audio = await tts.generate(chunk, { voice });
      const floats = audio.audio || audio.data;
      pcm.push(floatToPcm16(floats));
      seconds += floats.length / (audio.sampling_rate || 24000);
    }
    // A breath between hosts.
    pcm.push(new Uint8Array(24000 * 2 * 0.35));
    onProgress?.(i + 1, turns.length);
  }
  const blob = wavBlob(pcm);
  return { blob, url: URL.createObjectURL(blob), seconds: Math.round(seconds), ext: 'wav' };
}
