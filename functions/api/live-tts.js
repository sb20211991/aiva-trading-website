/* GET /api/live-tts?lang=en&voice=british&text=...  -> audio/mpeg
   GET /api/live-tts?info=1 -> {voices: [languages voiced here], live: [{id, name}] premium English voices}
   Premium: Deepgram Aura-2 British voices on Workers AI (commercially licensed, $0.03 per 1,000 characters), used only
   while the owner has set AIVA_PREMIUM_VOICE = "true": on the free Workers plan they would use up the daily allowance
   the chat needs. Otherwise the keyless neural voice; 404 {fallback:'device'} when a language has none. */
import { AURA_VOICES, SPOKEN, allowed, audioType, auraOn, worldSpeak, worldVoices, auraSpeech, json, keylessSpeech, tooMany } from '../_lib/live-voice.js';

export async function onRequestGet(context, fetcher = fetch) {
  const { request, env = {} } = context;
  if (!allowed(request)) return json({ error: 'Origin not allowed' }, 403);
  const q = new URL(request.url).searchParams, lang = q.get('lang') || '';
  if (q.has('info')) return json({ voices: [...SPOKEN, ...['ckb', 'ku', 'fa'].filter((l) => worldVoices(l, env).length)], live: auraOn(env) ? Object.entries(AURA_VOICES).map(([id, name]) => ({ id, name })) : [] });
  const text = (q.get('text') || '').replace(/\s+/g, ' ').trim();
  if (!text) return json({ error: 'Nothing to read' }, 400);
  if (text.length > 220) return json({ error: 'Text is too long' }, 413);
  const world = SPOKEN.includes(lang) ? [] : worldVoices(lang, env);
  if (!SPOKEN.includes(lang) && !world.length) return json({ error: 'No natural voice for this language yet', fallback: 'device' }, 404);
  if (tooMany(request, 'tts:', 180)) return json({ error: 'Too many requests', fallback: 'device' }, 429, { 'Retry-After': '30' });
  const speaker = lang === 'en' && auraOn(env) && Object.hasOwn(AURA_VOICES, q.get('voice') || '') ? q.get('voice') : '';
  const cache = typeof caches !== 'undefined' ? caches.default : null;
  const key = new Request(`https://aiva-live-tts.cache/v1/${speaker || world[0] || 'neural'}/${lang}?t=${encodeURIComponent(text)}`);
  try { const hit = cache && await cache.match(key); if (hit) return hit; } catch {}
  let audio = null, provider = '';
  if (speaker) try { audio = await auraSpeech(text, speaker, env); provider = 'aura'; } catch {}
  for (const name of world) if (!audio?.byteLength) try { audio = await worldSpeak(name, text, lang, env, fetcher); provider = name; } catch {}
  if (!audio?.byteLength && !world.length) try { audio = await keylessSpeech(text, lang === 'en' ? 'en-GB' : lang, fetcher); provider = 'google'; } catch {}
  if (!audio?.byteLength) return json({ error: 'The voice service is busy.', fallback: 'device' }, 502);
  const response = new Response(audio, { headers: { 'Content-Type': audioType(audio), 'Cache-Control': 'public, max-age=86400',
    'X-Aiva-Voice': provider, 'Content-Length': String(audio.byteLength) } });
  // A fallback clip is not stored under the premium voice's name.
  if (cache && !(speaker && provider !== 'aura')) context.waitUntil?.(cache.put(key, response.clone()).catch(() => {}));
  return response;
}

export function onRequest() { return json({ error: 'Method not allowed' }, 405); }
