/* POST /api/live-stt?lang=<code|auto>&prefer=<code>   body: 16 kHz mono WAV, at most 45 seconds
     -> {text, language, probability, provider}
   &live=1: someone is waiting for a spoken reply, so several attempts race.
   &peek=1: the words so far, for the screen only while someone is still speaking. One quick attempt, no second hearing.
   GET  /api/live-stt?info=1 -> {available, languages}
   OpenAI Whisper large-v3-turbo on Cloudflare Workers AI. AIVA_STT_ENABLED = "false" turns it off. */
import { HEARD, allowed, hear, json, siteCode, tooMany, whisperCode } from '../_lib/live-voice.js';

export const MAX_AUDIO_BYTES = 2 * 1024 * 1024;
const on = (env) => env.AIVA_STT_ENABLED !== 'false' && typeof env.AI?.run === 'function';

export async function onRequestGet({ request, env = {} }) {
  if (!allowed(request)) return json({ error: 'Origin not allowed' }, 403);
  return json({ available: on(env), languages: [...new Set(HEARD.map(siteCode))], maxSeconds: 45 });
}

/** Cloudflare's daily free allowance is shared by every AI feature and returns at 00:00 UTC. Retrying cannot help. */
export const usedUp = (e) => /\b4006\b|neurons|daily free/i.test(String(e?.message || e));
const LIMIT = { error: 'Aiva has used its AI allowance for today. Voice returns after midnight UTC.', code: 'daily-limit' };

export async function onRequestPost({ request, env = {} }) {
  if (!allowed(request)) return json({ error: 'Origin not allowed' }, 403);
  if (!on(env)) return json({ error: 'Speech recognition is not switched on.', available: false }, 503);
  if (tooMany(request, 'stt:', 150)) return json({ error: 'Too many requests' }, 429, { 'Retry-After': '30' });
  const url = new URL(request.url), asked = url.searchParams.get('lang') || 'auto';
  const hint = asked === 'auto' ? '' : whisperCode(asked);
  if (asked !== 'auto' && !hint) return json({ error: 'This language cannot be recognised from speech yet.' }, 400);
  if (Number(request.headers.get('Content-Length')) > MAX_AUDIO_BYTES) return json({ error: 'Audio clip is too long' }, 413);
  const audio = new Uint8Array(await request.arrayBuffer());
  if (audio.byteLength > MAX_AUDIO_BYTES) return json({ error: 'Audio clip is too long' }, 413);
  if (audio.byteLength < 1000) return json({ error: 'No audio was received' }, 400);
  const peek = url.searchParams.has('peek'), live = url.searchParams.get('live') === '1';
  try {
    // Speech meant for Aiva is rushed. Room talk that is only checked for Aiva's name is asked once, to save the allowance.
    const effort = peek ? 'once' : live ? (url.searchParams.get('rush') === '1' ? 'rush' : 'once') : '';
    let out = await hear(audio, hint, env, { live, effort });
    const prefer = hint || peek ? '' : whisperCode(url.searchParams.get('prefer'));
    if (prefer && out.text && out.probability && out.probability < 0.55 && out.language !== siteCode(prefer)) out = await hear(audio, prefer, env, { live, effort });
    return json({ ...out, provider: 'workers-ai' });
  } catch (e) {
    console.log('live-stt', String(e?.message || e).slice(0, 200));
    return usedUp(e) ? json(LIMIT, 429) : json({ error: 'The speech recognition service is busy. Please try again shortly.' }, 502);
  }
}

export function onRequest() { return json({ error: 'Method not allowed' }, 405); }
