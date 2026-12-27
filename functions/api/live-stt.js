/* POST /api/live-stt?lang=<code|auto>&prefer=<code>   body: 16 kHz mono WAV, at most 45 seconds
     -> {text, language, probability, provider}
   &live=1: someone is waiting for a spoken reply, so several attempts race.
   &peek=1: the words so far, for the screen only while someone is still speaking. One quick attempt, no second hearing.
   GET  /api/live-stt?info=1 -> {available, languages}
   With the GEMINI_API_KEY secret, Kurdish is recognised too, chosen or detected (see world-speech.js).
   OpenAI Whisper large-v3-turbo on Cloudflare Workers AI. AIVA_STT_ENABLED = "false" turns it off. */
import { HEARD, KURDISH, allowed, hear, json, kurdishCode, mayBeKurdish, worldHear, siteCode, tooMany, whisperCode } from '../_lib/live-voice.js';

export const MAX_AUDIO_BYTES = 2 * 1024 * 1024;
const on = (env) => env.AIVA_STT_ENABLED !== 'false' && typeof env.AI?.run === 'function';

export async function onRequestGet({ request, env = {} }) {
  if (!allowed(request)) return json({ error: 'Origin not allowed' }, 403);
  return json({ available: on(env), languages: [...new Set(HEARD.map(siteCode)), ...(on(env) && env.GEMINI_API_KEY ? Object.keys(KURDISH) : [])], maxSeconds: 45 });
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
  const kurdish = env.GEMINI_API_KEY ? kurdishCode(asked) : '';
  if (asked !== 'auto' && !hint && !kurdish) return json({ error: 'This language cannot be recognised from speech yet.' }, 400);
  if (Number(request.headers.get('Content-Length')) > MAX_AUDIO_BYTES) return json({ error: 'Audio clip is too long' }, 413);
  const audio = new Uint8Array(await request.arrayBuffer());
  if (audio.byteLength > MAX_AUDIO_BYTES) return json({ error: 'Audio clip is too long' }, 413);
  if (audio.byteLength < 1000) return json({ error: 'No audio was received' }, 400);
  const peek = url.searchParams.has('peek'), live = url.searchParams.get('live') === '1';
  const world = async (code) => json({ ...await worldHear(audio, code, env), probability: null, provider: 'gemini' });
  if (kurdish) { try { return await world(kurdish); } catch { return json({ error: 'The speech recognition service is busy. Please try again shortly.' }, 502); } }
  const everyone = asked === 'auto' && live && url.searchParams.get('rush') === '1' && Boolean(env.GEMINI_API_KEY); // any language, Kurdish included
  if (everyone && kurdishCode(url.searchParams.get('prefer'))) { try { return await world(''); } catch {} }
  try {
    // Speech meant for Aiva is rushed. Room talk that is only checked for Aiva's name is asked once, to save the allowance.
    const effort = peek ? 'once' : live ? (url.searchParams.get('rush') === '1' ? 'rush' : 'once') : '';
    let out = await hear(audio, hint, env, { live, effort });
    if (everyone && mayBeKurdish(out)) { try { return await world(''); } catch {} }
    const prefer = hint || peek ? '' : whisperCode(url.searchParams.get('prefer'));
    if (prefer && out.text && out.probability && out.probability < 0.55 && out.language !== siteCode(prefer)) out = await hear(audio, prefer, env, { live, effort });
    return json({ ...out, provider: 'workers-ai' });
  } catch (e) {
    console.log('live-stt', String(e?.message || e).slice(0, 200));
    if (live && env.GEMINI_API_KEY) { try { return await world(hint ? siteCode(hint) : ''); } catch {} }
    return usedUp(e) ? json(LIMIT, 429) : json({ error: 'The speech recognition service is busy. Please try again shortly.' }, 502);
  }
}

export function onRequest() { return json({ error: 'Method not allowed' }, 405); }
