/* Speech for languages the free engines do not know, used by Live Voice in the app and on the website.
   GEMINI_API_KEY  Google Gemini hears every language, Kurdish Sorani and Kurmanji included, and tells which one it is.
                   Its voices read Sorani and Persian. Users in the UK and EEA may only be served by a Gemini project with
                   billing switched on (Gemini API terms).
   KURDISH_TTS_KEY kurdishtts.com reads Sorani and Kurmanji (commercial use needs a paid plan).
   Nothing here runs, or is offered, until the owner has added a key. Audio is never stored or logged. */
const API = 'https://generativelanguage.googleapis.com/v1beta';
export const KURDISH = { ckb: 'Central Kurdish (Sorani), written in the Kurdish Arabic script', ku: 'Northern Kurdish (Kurmanji), written in the Kurdish Latin script' };
const HEAR_MODELS = ['gemini-3.5-flash-lite', 'gemini-3.8-flash']; // the quickest first
const VOICE_MODEL = 'gemini-3.8-flash-lite-tts';
// Languages Google lists for these voices that have no free voice in Aiva. Kurmanji is not on that list.
const GEMINI_VOICES = ['ckb', 'fa'];
const KURDISH_VOICES = { ckb: ['sorani', 'sorani_85'], ku: ['kurmanji', 'kurmanji_0'] };

/* What Whisper calls Kurdish when it hears it: a neighbouring language, or anything at all with little confidence. */
const NEIGHBOURS = new Set(['fa', 'ur', 'ps', 'sd', 'az', 'tk', 'uz', 'tg', 'ug']);
export function mayBeKurdish({ text, language, probability, unclear }) {
  if (!text) return unclear === true;
  if (NEIGHBOURS.has(language)) return true;
  const p = typeof probability === 'number' && probability > 0 ? probability : 1;
  return p < (language === 'ar' || language === 'tr' ? 0.9 : 0.55);
}

function base64(bytes) {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return btoa(s);
}
const bytes = (data) => Uint8Array.from(atob(data), (c) => c.charCodeAt(0));

/* `code`: the language chosen by the user, or '' to detect it. -> {text, language} */
export async function worldHear(audio, code, env, fetcher = fetch) {
  const ask = code
    ? `Transcribe this recording exactly. The speech is ${KURDISH[code] || `in the language with code ${code}`}.`
    : `Transcribe this recording exactly, in the language and dialect that is spoken. It may be any language, including ${KURDISH.ckb}; ${KURDISH.ku}; Persian; or any Arabic dialect. Tell Sorani, Persian and Arabic apart carefully.`;
  const body = JSON.stringify({ contents: [{ role: 'user', parts: [
    { inlineData: { mimeType: 'audio/wav', data: base64(audio) } },
    { text: `${ask} Never translate and never answer. Reply with one JSON object: {"language":"<ISO 639 code; ckb for Sorani, ku for Kurmanji>","text":"<transcript, or an empty string if nobody speaks>"}` }
  ] }], generationConfig: { temperature: 0, responseMimeType: 'application/json' } });
  let last;
  for (const model of env.AIVA_STT_GEMINI_MODEL ? [env.AIVA_STT_GEMINI_MODEL] : HEAR_MODELS) {
    try {
      const res = await fetcher(`${API}/models/${encodeURIComponent(model)}:generateContent`, { method: 'POST', signal: AbortSignal.timeout(12000),
        headers: { 'x-goog-api-key': env.GEMINI_API_KEY, 'Content-Type': 'application/json' }, body });
      if (!res.ok) throw new Error(`gemini ${res.status}`);
      const d = await res.json();
      const raw = (d?.candidates?.[0]?.content?.parts || []).filter((p) => !p?.thought).map((p) => (typeof p?.text === 'string' ? p.text : '')).join('');
      const out = JSON.parse(raw), said = String(out.language || '').toLowerCase();
      const language = code || { kmr: 'ku', kur: 'ku', prs: 'fa', zh: 'zh-CN', he: 'iw' }[said] || said.split('-')[0];
      return { text: String(out.text || '').trim(), language };
    } catch (e) { last = e; }
  }
  throw last;
}

/* Voices available for a language with the keys that are set, the preferred one first. */
export function worldVoices(lang, env = {}) {
  return [env.KURDISH_TTS_KEY && KURDISH_VOICES[lang] ? 'kurdishtts' : '', env.GEMINI_API_KEY && GEMINI_VOICES.includes(lang) ? 'gemini' : ''].filter(Boolean);
}
export async function worldSpeak(provider, text, lang, env, fetcher = fetch) {
  if (provider === 'kurdishtts') {
    const [dialect, voice] = KURDISH_VOICES[lang];
    const res = await fetcher('https://www.kurdishtts.com/api/tts-proxy', { method: 'POST', signal: AbortSignal.timeout(12000),
      headers: { 'x-api-key': env.KURDISH_TTS_KEY, 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: text.slice(0, 500), dialect, speaker_id: env[`KURDISH_VOICE_${dialect.toUpperCase()}`] || voice, format: 'mp3' }) });
    if (!res.ok) throw new Error(`kurdishtts ${res.status}`);
    return new Uint8Array(await res.arrayBuffer());
  }
  const res = await fetcher(`${API}/interactions`, { method: 'POST', signal: AbortSignal.timeout(15000),
    headers: { 'x-goog-api-key': env.GEMINI_API_KEY, 'Content-Type': 'application/json' },
    body: JSON.stringify({ model: env.AIVA_TTS_GEMINI_MODEL || VOICE_MODEL, input: [{ type: 'user_input', content: [{ type: 'text', text }] }],
      response_format: { type: 'audio' }, generation_config: { speech_config: [{ voice: env.AIVA_TTS_GEMINI_VOICE || 'Kore' }] } }) });
  if (!res.ok) throw new Error(`gemini voice ${res.status}`);
  const d = await res.json();
  const audio = (d?.steps || []).filter((s) => s?.type === 'model_output').flatMap((s) => s.content || []).filter((c) => c?.type === 'audio' && c.data).pop();
  if (!audio) throw new Error('gemini voice: no audio');
  return bytes(audio.data);
}
export const audioType = (b) => (b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 ? 'audio/wav' : 'audio/mpeg');
