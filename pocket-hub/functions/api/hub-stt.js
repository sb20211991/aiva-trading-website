/* POST /api/hub-stt?lang=<code|auto>   body: one audio clip (16 kHz mono WAV, at most 45 seconds)
     -> {text, language, probability, segments:[{start,end,text}], provider}
   GET  /api/hub-stt?info=1 -> {available, providers, languages}

   Speech recognition for Aiva video translation and live camera captions. The app extracts the audio track on the
   phone and sends it here in short clips; the video itself never leaves the device.
   Providers, tried in order, each falling through to the next:
   1. OpenAI Whisper large-v3-turbo on Cloudflare Workers AI (AI binding in wrangler.toml).
   2. OpenAI's own transcription API (whisper-1) when the OPENAI_API_KEY Pages secret is set.
   Whisper does not know Kurdish. With the GEMINI_API_KEY Pages secret, Sorani and Kurmanji (chosen explicitly) are
   transcribed by Google Gemini instead; without it the endpoint answers 400 for them.
   ?live=1: a live conversation (&rush=1: speech meant for Aiva, answered as fast as possible). Parts the recogniser doubts are left out (unclear:true) instead of guessed.
   ?prefer=<code> (with lang=auto): when the detected language is uncertain, the clip is heard again in that language.
   With neither, the endpoint says so (available:false) and the app keeps video translation closed: nothing is invented.
   Audio is processed in memory only: it is never cached, stored or logged by Aiva. AIVA_STT_ENABLED="false" turns
   the endpoint off. */
import { LANGUAGES, WHISPER, engineCode, TARGETS } from '../_lib/languages.js';
import { GEMINI_DEFAULT_MODEL } from '../_lib/aiva-ai.js';

export const MAX_AUDIO_BYTES = 2 * 1024 * 1024; // 45 s of 16 kHz 16-bit mono WAV is ~1.4 MB
const MODEL = '@cf/openai/whisper-large-v3-turbo';
const NAME_TO_CODE = Object.fromEntries(LANGUAGES.map((l) => [l.name.toLowerCase(), l.engine]));
// Whisper language codes for the engine codes it recognises (engine -> whisper)
const TO_WHISPER = Object.fromEntries(Object.entries(WHISPER).filter(([k]) => k.length <= 3).map(([w, g]) => [g, w]));

const json = (body, status = 200) => new Response(JSON.stringify(body), {
  status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }
});

function allowed(request) {
  if (request.headers.get('Sec-Fetch-Site') === 'cross-site') return false;
  const origin = request.headers.get('Origin');
  if (!origin) return true;
  try {
    const { protocol, hostname } = new URL(origin);
    if (hostname === new URL(request.url).hostname) return true;
    if (protocol === 'https:' && /^app\.aivatrading\.uk$|(^|\.)aiva-pocket-hub\.pages\.dev$/.test(hostname)) return true;
    return protocol === 'http:' && (hostname === 'localhost' || hostname === '127.0.0.1');
  } catch { return false; }
}

export function providers(env = {}) {
  if (env.AIVA_STT_ENABLED === 'false') return [];
  return [env.AI && typeof env.AI.run === 'function' ? 'workers-ai' : '', env.OPENAI_API_KEY ? 'openai' : ''].filter(Boolean);
}
/* Engine code for whatever a provider reports (ISO code or English name). */
export function languageFromWhisper(value) {
  const v = String(value || '').trim().toLowerCase();
  if (!v) return '';
  return WHISPER[v] || NAME_TO_CODE[v] || '';
}
/* Engine codes the recogniser can listen to. */
export const RECOGNISED = [...new Set(Object.values(WHISPER))].filter((c) => TARGETS.has(c) || LANGUAGES.some((l) => l.engine === c));

function toBase64(bytes) {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return btoa(s);
}
const clean = (segments) => (Array.isArray(segments) ? segments : [])
  .map((s) => ({ start: Math.max(0, Number(s.start) || 0), end: Math.max(0, Number(s.end) || 0), text: String(s.text || '').trim() }))
  .filter((s) => s.text && s.end >= s.start);

/* Whisper writes stock phrases ("Thank you.") for silence and noise. In a live conversation, parts it doubts itself are
   left out, so nobody is answered for something they never said. Measures the service does not report are ignored. */
export function sure(out) {
  const parts = (Array.isArray(out?.segments) ? out.segments : []).filter((p) => String(p?.text || '').trim());
  const over = (v, n) => typeof v === 'number' && v > n, under = (v, n) => typeof v === 'number' && v < n;
  const kept = parts.filter((p) => !(over(p.no_speech_prob, 0.6) && under(p.avg_logprob, -0.5)) && !under(p.avg_logprob, -1.2) && !over(p.compression_ratio, 2.4));
  if (kept.length === parts.length) return { text: String(out?.text || '').trim() };
  return { text: kept.map((p) => String(p.text).trim()).join(' '), unclear: true };
}

/* The recogniser answers in anything from half a second to six, at random. Live conversation asks several times at once and
   takes the first answer (measured: 2.2 s typical and 6.2 s worst for one, 0.9 s and 1.4 s for three). Anything else gets a
   second attempt after `ms`; 0 means none. */
export function steady(run, ms, copies = 1) {
  return new Promise((resolve, reject) => {
    let running = 0, timer;
    const go = () => {
      running++;
      run().then((v) => { clearTimeout(timer); resolve(v); }, (e) => { if (!--running) { clearTimeout(timer); reject(e); } });
    };
    if (ms) timer = setTimeout(go, ms);
    for (let i = 0; i < copies; i++) go();
  });
}
/* 16 kHz 16-bit mono is 32,000 bytes a second: longer clips are given a little longer. */
export const copiesFor = (bytes) => (bytes <= 12 * 32000 ? 3 : 2); // each attempt is paid for: fewer for long clips
export const backupAfter = (bytes) => 700 + Math.round(bytes / 32000) * 40;

/* Whisper's own confidence: true when the words were probably made up from noise or a distorted echo. Greetings and
   thanks are what it invents most, so they need better evidence. */
export function doubtful(text, segments) {
  const list = (Array.isArray(segments) ? segments : []).filter((s) => Number.isFinite(s?.avg_logprob) && Number.isFinite(s?.no_speech_prob));
  if (!text || !list.length) return false;
  const sure = Math.max(...list.map((s) => s.avg_logprob)), silent = Math.min(...list.map((s) => s.no_speech_prob));
  const invented = /^(?:(?:hello|hi|hey|bye|bye-bye|goodbye|thank you|thanks|you|okay|ok|so|oh)[\s.,!?]*)+$/i.test(text);
  return invented ? sure < -0.8 || silent > 0.5 : sure < -1.1 || (silent > 0.6 && sure < -0.7);
}

/* `effort`: 'rush' asks several times at once, 'once' asks a single time, otherwise a stalled request gets a backup. */
async function workersAI(audio, hint, env, live, effort) {
  const input = { audio: toBase64(audio), vad_filter: true };
  if (live) input.condition_on_previous_text = false;
  if (hint) input.language = hint;
  const out = await steady(async () => env.AI.run(MODEL, input), effort ? 0 : backupAfter(audio.byteLength), effort === 'rush' ? copiesFor(audio.byteLength) : 1);
  const { text, unclear } = live ? sure(out) : { text: String(out?.text || '').trim() };
  const info = out?.transcription_info || {};
  return { text, ...(unclear ? { unclear } : {}), ...(live && doubtful(text, out?.segments) ? { doubt: true } : {}), language: languageFromWhisper(info.language) || (hint ? WHISPER[hint] : ''), probability: Number(info.language_probability) || null,
    segments: clean(out?.segments).length ? clean(out.segments) : (text ? [{ start: 0, end: Number(info.duration) || 0, text }] : []) };
}

async function openai(audio, hint, env, fetcher, live) {
  const form = new FormData();
  form.append('file', new Blob([audio], { type: 'audio/wav' }), 'clip.wav');
  form.append('model', env.OPENAI_STT_MODEL || 'whisper-1');
  form.append('response_format', 'verbose_json');
  if (hint) form.append('language', hint);
  const res = await fetcher('https://api.openai.com/v1/audio/transcriptions', {
    method: 'POST', body: form, signal: AbortSignal.timeout(40000), headers: { Authorization: `Bearer ${env.OPENAI_API_KEY}` }
  });
  if (!res.ok) throw new Error(`openai ${res.status}`);
  const d = await res.json();
  const { text, unclear } = live ? sure(d) : { text: String(d?.text || '').trim() };
  return { text, ...(unclear ? { unclear } : {}), language: languageFromWhisper(d?.language) || (hint ? WHISPER[hint] : ''), probability: null,
    segments: clean(d?.segments).length ? clean(d.segments) : (text ? [{ start: 0, end: Number(d?.duration) || 0, text }] : []) };
}

/* Languages Whisper cannot hear, transcribed by Gemini when its key is set. */
const GEMINI_ONLY = { ckb: 'Central Kurdish (Sorani), written in the Kurdish Arabic script', ku: 'Northern Kurdish (Kurmanji), written in the Kurdish Latin script' };
async function gemini(audio, code, env, fetcher) {
  const model = env.AIVA_STT_GEMINI_MODEL || env.AIVA_AI_GEMINI_MODEL || GEMINI_DEFAULT_MODEL;
  const res = await fetcher(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
    method: 'POST', signal: AbortSignal.timeout(30000),
    headers: { 'x-goog-api-key': env.GEMINI_API_KEY, 'Content-Type': 'application/json' },
    body: JSON.stringify({ contents: [{ role: 'user', parts: [
      { inlineData: { mimeType: 'audio/wav', data: toBase64(audio) } },
      { text: `Transcribe this recording exactly. The speech is ${GEMINI_ONLY[code]}. Reply with the transcript only, or with nothing if there is no speech.` }
    ] }], generationConfig: { temperature: 0 } })
  });
  if (!res.ok) throw new Error(`gemini ${res.status}`);
  const d = await res.json();
  const text = (d?.candidates?.[0]?.content?.parts || []).map((p) => (typeof p?.text === 'string' ? p.text : '')).join('').trim();
  return { text, language: code, probability: null, segments: text ? [{ start: 0, end: 0, text }] : [] };
}

export async function onRequestGet({ request, env = {} }) {
  if (!allowed(request)) return json({ error: 'Origin not allowed' }, 403);
  const list = providers(env);
  return json({ available: list.length > 0, providers: list, languages: env.GEMINI_API_KEY && list.length ? [...RECOGNISED, ...Object.keys(GEMINI_ONLY)] : RECOGNISED, maxSeconds: 45 });
}

/** Cloudflare's daily free allowance is shared by every AI feature and returns at 00:00 UTC. Retrying cannot help. */
export const usedUp = (e) => /\b4006\b|neurons|daily free/i.test(String(e?.message || e));
const LIMIT = { error: 'Aiva has used its AI allowance for today. Voice returns after midnight UTC.', code: 'daily-limit' };

export async function onRequestPost({ request, env = {} }, fetcher = fetch) {
  if (!allowed(request)) return json({ error: 'Origin not allowed' }, 403);
  const list = providers(env);
  if (!list.length) return json({ error: 'Speech recognition for video is not switched on yet.', available: false }, 503);
  const url = new URL(request.url);
  const asked = url.searchParams.get('lang') || 'auto';
  let hint = '';
  const kurdish = Object.hasOwn(GEMINI_ONLY, engineCode(asked) || '') && env.GEMINI_API_KEY ? engineCode(asked) : '';
  if (!kurdish && asked !== 'auto') {
    hint = TO_WHISPER[engineCode(asked)] || '';
    if (!hint) return json({ error: 'This language cannot be recognised from speech yet. Choose "Detect automatically" or another language.' }, 400);
  }
  if (Number(request.headers.get('Content-Length')) > MAX_AUDIO_BYTES) return json({ error: 'Audio clip is too long' }, 413);
  const audio = new Uint8Array(await request.arrayBuffer());
  if (audio.byteLength > MAX_AUDIO_BYTES) return json({ error: 'Audio clip is too long' }, 413);
  if (audio.byteLength < 1000) return json({ error: 'No audio was received' }, 400);

  if (kurdish) {
    try { return json({ ...await gemini(audio, kurdish, env, fetcher), provider: 'gemini' }); }
    catch { return json({ error: 'The speech recognition service is busy. Please try again shortly.' }, 502); }
  }
  const peek = url.searchParams.has('peek'); // the words so far, for the screen only: one quick attempt, no second hearing
  const prefer = asked === 'auto' && !peek ? TO_WHISPER[engineCode(url.searchParams.get('prefer') || '')] || '' : '';
  const live = url.searchParams.get('live') === '1';
  // Speech meant for Aiva is rushed. Room talk that is only checked for Aiva's name is asked once, to save the allowance.
  const effort = peek ? 'once' : live ? (url.searchParams.get('rush') === '1' ? 'rush' : 'once') : '';
  let limited = false;
  for (const name of list) {
    try {
      const hear = (h, e = effort) => (name === 'workers-ai' ? workersAI(audio, h, env, live, e) : openai(audio, h, env, fetcher, live));
      let out = await hear(hint);
      if (prefer && out.text && out.probability && out.probability < 0.55 && out.language !== WHISPER[prefer]) out = await hear(prefer);
      return json({ ...out, provider: name });
    } catch (e) {
      console.log('hub-stt', name, String(e?.message || e).slice(0, 200));
      limited ||= usedUp(e);
    }
  }
  return limited ? json(LIMIT, 429) : json({ error: 'The speech recognition service is busy. Please try again shortly.' }, 502);
}

export function onRequest() {
  return json({ error: 'Method not allowed' }, 405);
}
