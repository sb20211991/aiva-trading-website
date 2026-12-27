/* Aiva AI Live Voice for the website (aivatrading.uk): speech recognition and spoken replies.
   Independent of the app's /api/hub-stt and /api/hub-tts so neither product can break the other.
   Audio is handled in memory only: never stored, cached with a visitor's identity, or logged. */

/* Whisper language code -> the site's language code. Whisper does not know Kurdish (Sorani or Kurmanji). */
const ALIAS = { zh: 'zh-CN', he: 'iw', nn: 'no', fil: 'tl' };
export const HEARD = ('af am ar as az ba be bg bn bo br bs ca cs cy da de el en es et eu fa fi fo fr gl gu ha haw he hi hr ht hu hy id is it ja jw ka kk km kn ko la lb ln lo lt lv mg mi mk ml mn mr ms mt my ne nl nn no oc pa pl ps pt ro ru sa sd si sk sl sn so sq sr su sv sw ta te tg th tk tl tr tt uk ur uz vi yi yo yue zh').split(' ');
const NAMES = { english: 'en', arabic: 'ar', turkish: 'tr', persian: 'fa', german: 'de', french: 'fr', spanish: 'es', chinese: 'zh' };
export const siteCode = (code) => ALIAS[code] || code;
/* Any site or browser code -> Whisper code, or '' when it cannot be heard. */
export function whisperCode(code) {
  const c = String(code || '').toLowerCase().split('-')[0];
  const w = { iw: 'he', jv: 'jw', fil: 'tl', nb: 'no' }[c] || c;
  return HEARD.includes(w) ? w : '';
}

/* Languages with a keyless neural voice, from the app's live engine check. Persian and Kurdish have none. */
export const SPOKEN = ('en ar tr fr de es it zh-CN pt ru ja hi zh-TW yue ur bn ko sq eu bs bg ca hr cs da nl et fi gl el hu is lv lt no pl ro sr sk sv uk cy gu iw id jw kn km la ms ml mr my ne pa si su ta te th tl vi af am ha sw').split(' ');
export const AURA_VOICES = { pandora: 'Pandora · British, calm and refined', draco: 'Draco · British, warm and trustworthy' };
export const auraOn = (env) => String(env.AIVA_PREMIUM_VOICE || '').toLowerCase() === 'true' && typeof env.AI?.run === 'function';

export const json = (body, status = 200, extra = {}) => new Response(JSON.stringify(body), {
  status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...extra }
});

/* Same-site use only: other sites must not spend Aiva's speech allowance. */
export function allowed(request) {
  if (request.headers.get('Sec-Fetch-Site') === 'cross-site') return false;
  const origin = request.headers.get('Origin');
  if (!origin) return request.method === 'GET';
  try {
    const { protocol, hostname } = new URL(origin);
    if (hostname === new URL(request.url).hostname) return true;
    if (protocol === 'https:' && /^(?:www\.)?aivatrading\.uk$|(?:^|\.)aiva-trading\.pages\.dev$/.test(hostname)) return true;
    return protocol === 'http:' && (hostname === 'localhost' || hostname === '127.0.0.1');
  } catch { return false; }
}

/* Best effort, per isolate: stops one visitor's runaway page, not a determined attacker. */
const hits = new Map();
export function tooMany(request, bucket, max, now = Date.now()) {
  const key = bucket + (request.headers.get('CF-Connecting-IP') || 'local');
  const list = (hits.get(key) || []).filter((t) => now - t < 60000);
  if (list.length >= max) return true;
  list.push(now);
  hits.set(key, list);
  if (hits.size > 5000) hits.clear();
  return false;
}

export function toBase64(bytes) {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

/* Whisper writes stock phrases ("Thank you.") for silence and noise. In a live conversation, parts it doubts itself are
   left out, so nobody is answered for something they never said. Measures the service does not report are ignored. */
export function sure(out) {
  const parts = (Array.isArray(out?.segments) ? out.segments : []).filter((p) => String(p?.text || '').trim());
  const over = (v, n) => typeof v === 'number' && v > n, under = (v, n) => typeof v === 'number' && v < n;
  const kept = parts.filter((p) => !(over(p.no_speech_prob, 0.6) && under(p.avg_logprob, -0.5)) && !under(p.avg_logprob, -1.2) && !over(p.compression_ratio, 2.4));
  if (kept.length === parts.length) return { text: String(out?.text || '').trim() };
  return { text: kept.map((p) => String(p.text).trim()).join(' '), unclear: true };
}

export async function hear(audio, hint, env, live = false) {
  const input = { audio: toBase64(audio), vad_filter: true };
  if (live) input.condition_on_previous_text = false;
  if (hint) input.language = hint;
  const out = await env.AI.run('@cf/openai/whisper-large-v3-turbo', input);
  const info = out?.transcription_info || {};
  const said = String(info.language || '').toLowerCase();
  return { ...(live ? sure(out) : { text: String(out?.text || '').trim() }), language: siteCode(NAMES[said] || said || hint || ''),
    probability: Number(info.language_probability) || null };
}

export async function auraSpeech(text, speaker, env) {
  let timer;
  const late = new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('aura timed out')), 8000); });
  try {
    const out = await Promise.race([env.AI.run('@cf/deepgram/aura-2-en', { text, speaker, encoding: 'mp3' }), late]);
    if (typeof out?.audio === 'string') return Uint8Array.from(atob(out.audio), (c) => c.charCodeAt(0));
    return new Uint8Array(await Promise.race([new Response(out instanceof Response ? out.body : out).arrayBuffer(), late]));
  } finally { clearTimeout(timer); }
}

export async function keylessSpeech(text, lang, fetcher) {
  const res = await fetcher(`https://translate.googleapis.com/translate_tts?client=gtx&ie=UTF-8&tl=${encodeURIComponent(lang)}&q=${encodeURIComponent(text)}`,
    { signal: AbortSignal.timeout(10000), headers: { 'User-Agent': 'Mozilla/5.0 (Aiva Trading)' } });
  if (!res.ok) throw new Error(`voice ${res.status}`);
  return new Uint8Array(await res.arrayBuffer());
}
