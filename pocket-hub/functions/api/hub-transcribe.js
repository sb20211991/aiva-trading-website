/* POST /api/hub-transcribe?lang=<code>  body: recorded audio (audio/webm, audio/mp4, audio/ogg, audio/wav)
   -> {text, language}
   Aiva voice input for browsers without a working speech engine (Firefox, iPhone home-screen app, Siri turned off).
   Audio is recognised by Cloudflare Workers AI (Whisper) through the AI binding of this Pages project; it is not
   stored. Without the binding the endpoint answers 503 and the app asks the user to type. */
import { SPEECH } from '../_lib/languages.js';
import { allowedOrigin } from './hub-translate.js';

export const MODEL = '@cf/openai/whisper-large-v3-turbo';
export const MAX_AUDIO_BYTES = 5 * 1024 * 1024;
const TYPES = /^audio\/(webm|mp4|x-m4a|aac|mpeg|ogg|wav|x-wav)(;|$)/i;

const json = (body, status = 200) => new Response(JSON.stringify(body), {
  status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }
});

function toBase64(bytes) {
  let out = '';
  for (let i = 0; i < bytes.length; i += 0x8000) out += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return btoa(out);
}

async function readAudio(request) {
  if (Number(request.headers.get('Content-Length')) > MAX_AUDIO_BYTES) return null;
  if (!request.body) return new Uint8Array();
  const reader = request.body.getReader(), parts = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > MAX_AUDIO_BYTES) { reader.cancel().catch(() => {}); return null; }
    parts.push(value);
  }
  const all = new Uint8Array(size);
  let off = 0;
  for (const p of parts) { all.set(p, off); off += p.byteLength; }
  return all;
}

export async function onRequestPost({ request, env }) {
  if (!allowedOrigin(request)) return json({ error: 'Origin not allowed' }, 403);
  const lang = new URL(request.url).searchParams.get('lang') || 'auto';
  if (lang !== 'auto' && !SPEECH[lang]) return json({ error: 'Voice input is not available for this language yet. Please type your text.', unsupported: true }, 400);
  if (!TYPES.test(request.headers.get('Content-Type') || '')) return json({ error: 'Unsupported audio format' }, 415);
  if (!env?.AI?.run) return json({ error: 'Aiva voice recognition is not available right now. Please type your text.', unavailable: true }, 503);
  let audio;
  try { audio = await readAudio(request); } catch { return json({ error: 'The recording could not be received. Please try again.' }, 400); }
  if (audio === null) return json({ error: 'The recording is too long. Please record up to one minute.' }, 413);
  if (audio.byteLength < 1000) return json({ error: 'No speech was detected. Tap Speak and talk clearly.' }, 400);
  let out;
  try {
    out = await env.AI.run(MODEL, { audio: toBase64(audio), task: 'transcribe', ...(lang !== 'auto' ? { language: SPEECH[lang] } : {}), vad_filter: true });
  } catch { return json({ error: 'Aiva voice recognition is busy. Please try again shortly, or type your text.' }, 502); }
  const text = String(out?.text || '').trim();
  return json({ text, language: out?.transcription_info?.language || (lang !== 'auto' ? SPEECH[lang] : '') });
}

export function onRequest() {
  return json({ error: 'Method not allowed' }, 405);
}
