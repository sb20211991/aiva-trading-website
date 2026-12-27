/* Temporary: compares speech recognition settings on a preview deployment. Removed before release. */
import { allowed, json, toBase64, tooMany } from '../_lib/live-voice.js';
const T = '@cf/openai/whisper-large-v3-turbo';
const SETS = {
  now: (a) => [T, { audio: toBase64(a), vad_filter: true, language: 'en' }],
  novad: (a) => [T, { audio: toBase64(a), language: 'en' }],
  beam1: (a) => [T, { audio: toBase64(a), vad_filter: true, beam_size: 1, language: 'en' }],
  lean: (a) => [T, { audio: toBase64(a), beam_size: 1, condition_on_previous_text: false, language: 'en' }],
  base: (a) => ['@cf/openai/whisper', { audio: [...a] }],
  nova: (a) => ['@cf/deepgram/nova-3', { audio: { body: new Response(a).body, contentType: 'audio/wav' }, detect_language: true, punctuate: true }]
};
export async function onRequestPost({ request, env }) {
  if (!allowed(request) || !/\.pages\.dev$/.test(new URL(request.url).hostname)) return json({ error: 'Not available' }, 403);
  if (tooMany(request, 'bench:', 80)) return json({ error: 'Too many requests' }, 429);
  const set = new URL(request.url).searchParams.get('set'), audio = new Uint8Array(await request.arrayBuffer());
  if (!Object.hasOwn(SETS, set) || audio.byteLength > 400000) return json({ error: 'Bad request' }, 400);
  const t = Date.now();
  try {
    const out = await env.AI.run(...SETS[set](audio));
    return json({ ms: Date.now() - t, text: out?.text ?? out?.results?.channels?.[0]?.alternatives?.[0]?.transcript ?? JSON.stringify(out).slice(0, 300), lang: out?.transcription_info?.language ?? out?.results?.channels?.[0]?.detected_language });
  } catch (e) { return json({ ms: Date.now() - t, error: String(e?.message || e).slice(0, 200) }, 502); }
}
