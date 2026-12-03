/* POST /api/aiva-ai — Aiva AI in-app assistant for the Aiva Super App (streamed reply, text/event-stream).
   GET  /api/aiva-ai — availability check for the chat button.
   Handled here (not forwarded to the website). Switch off at any time with the Pages variable AIVA_AI_ENABLED = "false". */
import { LIMITS, cleanMessages, providerFor, startStream, systemPrompt, SECTIONS } from '../_lib/aiva-ai.js';

const json = (body, status = 200, extra = {}) => new Response(JSON.stringify(body), {
  status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...extra }
});

export function allowedOrigin(request) {
  const origin = request.headers.get('Origin');
  if (!origin) return false;
  try {
    const { protocol, hostname } = new URL(origin);
    if (hostname === new URL(request.url).hostname) return true;
    if (protocol === 'https:' && /^app\.aivatrading\.uk$|^(?:[\w-]+\.)?aiva-pocket-hub\.pages\.dev$/.test(hostname)) return true;
    return protocol === 'http:' && (hostname === 'localhost' || hostname === '127.0.0.1');
  } catch { return false; }
}

const WINDOW_MS = 10 * 60 * 1000;
const hits = new Map();
export function rateLimited(ip, max = 20, now = Date.now()) {
  const list = (hits.get(ip) || []).filter((t) => now - t < WINDOW_MS);
  if (list.length >= max) { hits.set(ip, list); return true; }
  list.push(now);
  hits.set(ip, list);
  if (hits.size > 5000) hits.clear();
  return false;
}
export function resetRateLimit() { hits.clear(); }

const enabled = (env) => String(env.AIVA_AI_ENABLED ?? 'true').toLowerCase() !== 'false';

async function readBody(request) {
  const declared = Number(request.headers.get('Content-Length') || 0);
  if (declared > LIMITS.body) return { tooLarge: true };
  // Read in chunks and stop as soon as the limit is passed, so oversized bodies are never fully buffered.
  if (!request.body) return { text: '' };
  const reader = request.body.getReader();
  const chunks = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > LIMITS.body) { try { await reader.cancel(); } catch {} return { tooLarge: true }; }
    chunks.push(value);
  }
  const buf = new Uint8Array(size);
  let at = 0;
  for (const c of chunks) { buf.set(c, at); at += c.byteLength; }
  return { text: new TextDecoder().decode(buf) };
}

// Availability is confirmed by a real, tiny provider request, cached for a minute per isolate, so the green
// indicator only shows while the AI service actually answers.
let probe = { at: 0, ok: false };
async function providerAnswers(env) {
  if (Date.now() - probe.at < 60000) return probe.ok;
  let ok = false;
  try {
    const s = await startStream(env, 'Reply with the single word OK.', [{ role: 'user', content: 'ping' }]);
    ok = true;
    try { await s.deltas.return?.(); } catch (e) {}
  } catch (e) { ok = false; }
  probe = { at: Date.now(), ok };
  return ok;
}

export async function onRequestGet({ env }) {
  const configured = enabled(env) && !!providerFor(env);
  return json({ enabled: configured && await providerAnswers(env) });
}

export async function onRequestPost({ request, env }) {
  if (!allowedOrigin(request)) return json({ error: 'Origin not allowed' }, 403);
  if (!enabled(env)) return json({ error: 'Aiva AI is switched off', unavailable: true }, 503);
  if (!providerFor(env)) return json({ error: 'Aiva AI is not configured', unavailable: true }, 503);
  const ip = request.headers.get('CF-Connecting-IP') || 'local';
  if (rateLimited(ip, Number(env.AIVA_AI_RATE_LIMIT) || 20)) return json({ error: 'Too many messages. Please wait a few minutes.' }, 429, { 'Retry-After': '300' });

  const raw = await readBody(request);
  if (raw.tooLarge) return json({ error: 'Request too large' }, 413);
  let body;
  try { body = JSON.parse(raw.text); } catch { return json({ error: 'Invalid JSON' }, 400); }
  const messages = cleanMessages(body?.messages);
  if (!messages) return json({ error: 'Invalid messages' }, 400);
  const lang = typeof body?.lang === 'string' && /^[a-z]{2,3}(-[A-Za-z]{2,4})?$/.test(body.lang) ? body.lang : 'en';
  const section = SECTIONS.some(([id]) => id === body?.section) ? body.section : '';

  let stream;
  try { stream = await startStream(env, systemPrompt(lang, section), messages); } catch (e) {
    console.log('aiva-ai provider failure', (e.details || []).join(' | ').slice(0, 300));
    return json({ error: 'Aiva AI is temporarily unavailable', unavailable: true }, 503);
  }

  const encoder = new TextEncoder();
  const out = new ReadableStream({
    async start(controller) {
      const send = (obj) => controller.enqueue(encoder.encode(`data: ${JSON.stringify(obj)}\n\n`));
      let any = false;
      try {
        for await (const delta of stream.deltas) { any = true; send({ delta }); }
        send(any ? { done: true } : { error: 'No reply was produced. Please try again.' });
      } catch {
        send({ error: 'The reply was interrupted. Please try again.' });
      }
      controller.close();
    }
  });
  return new Response(out, { headers: {
    'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff'
  } });
}
