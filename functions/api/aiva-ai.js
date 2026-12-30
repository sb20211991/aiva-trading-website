/* POST /api/aiva-ai — Aiva AI website assistant (streamed reply, text/event-stream).
   GET  /api/aiva-ai — availability check for the chat widget.
   Website chat plus the shared Aiva action planner.
   Switch off at any time with the Pages variable AIVA_AI_ENABLED = "false". */
import { readLimitedText, BodyTooLarge } from '../_lib/body.js';
import { LIMITS, WORKERS_AI_DEFAULT_MODEL, cleanMessages, loadKnowledge, providerFor, startStream, systemPrompt, voiceKnowledge } from '../_lib/aiva-ai.js';
import { chunks, fallbackReply } from '../_lib/aiva-ai-fallback.js';
import { CUT_SHORT, kurdishNeed, kurdishNote } from '../_lib/kurdish.js';
import { SEE, cannotSee, readSeen, seeNote, stoppedNote } from '../_lib/see.js';
import { freshNeed, lookUp, loops } from '../_lib/fresh.js';
import { assistantAction } from '../_lib/assistant-actions.js';

const json = (body, status = 200, extra = {}) => new Response(JSON.stringify(body), {
  status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...extra }
});

export function allowedOrigin(request) {
  const origin = request.headers.get('Origin');
  if (!origin) return false;
  try {
    const { protocol, hostname } = new URL(origin);
    if (hostname === new URL(request.url).hostname) return true;
    if (protocol === 'https:' && /^(?:www\.)?aivatrading\.uk$|\.aiva-trading\.pages\.dev$|^aiva-trading\.pages\.dev$/.test(hostname)) return true;
    return protocol === 'http:' && (hostname === 'localhost' || hostname === '127.0.0.1');
  } catch { return false; }
}

// Unlimited by default; set Pages variable AIVA_AI_RATE_LIMIT to a positive number to cap messages per 10 minutes.
const WINDOW_MS = 10 * 60 * 1000;
const hits = new Map();
export function rateLimited(ip, max = 0, now = Date.now()) {
  if (!Number.isFinite(max) || max <= 0) return false;
  const list = (hits.get(ip) || []).filter((t) => now - t < WINDOW_MS);
  if (list.length >= max) { hits.set(ip, list); return true; }
  list.push(now);
  hits.set(ip, list);
  if (hits.size > 5000) hits.clear();
  return false;
}
export function resetRateLimit() { hits.clear(); }

const enabled = (env) => String(env.AIVA_AI_ENABLED ?? 'true').toLowerCase() !== 'false';

// Availability no longer spends AI allowance: the assistant always answers (from the AI, or from built-in website
// answers when the AI service is out of allowance or down), so it is available whenever it is switched on.
// `ai` reports how the most recent reply in this isolate was produced, for monitoring only.
let lastAi = { at: 0, ok: true };
export function resetAiState() { lastAi = { at: 0, ok: true }; }

export async function onRequestGet({ env }) {
  return json(enabled(env) ? { enabled: true, ai: lastAi.ok, ...(lastAi.reason ? { reason: lastAi.reason } : {}) } : { enabled: false });
}

export async function onRequestPost({ request, env }) {
  if (!allowedOrigin(request)) return json({ error: 'Origin not allowed' }, 403);
  if (!enabled(env)) return json({ error: 'Aiva AI is switched off', unavailable: true }, 503);
  const ip = request.headers.get('CF-Connecting-IP') || 'local';
  const maxRequests = Number(env.AIVA_AI_RATE_LIMIT);
  if (maxRequests > 0 && rateLimited(ip, maxRequests)) return json({ error: 'Too many messages. Please wait a few minutes.' }, 429, { 'Retry-After': '300' });

  let body;
  try {
    const raw = await readLimitedText(request, SEE.body);
    if (raw.length > LIMITS.body && !/"seen":\{/.test(raw)) throw new BodyTooLarge();
    body = JSON.parse(raw);
  } catch (e) {
    return json({ error: e instanceof BodyTooLarge ? 'Request too large' : 'Invalid JSON' }, e instanceof BodyTooLarge ? 413 : 400);
  }
  const messages = cleanMessages(body?.messages);
  if (!messages) return json({ error: 'Invalid messages' }, 400);
  const seen = readSeen(body?.seen, messages);
  if (seen === false) return json({ error: 'These pictures cannot be used' }, 400);
  const lang = typeof body?.lang === 'string' && /^[a-z]{2,3}(-[A-Za-z]{2,4})?$/.test(body.lang) ? body.lang : 'en';
  const mode = body?.mode === 'fast' || body?.mode === 'pro' ? body.mode : 'auto';
  // While a model checks whether this is a command, the reply is already being prepared, so nobody waits for both in turn.
  const t0 = Date.now(), timing = [], kurdish = kurdishNeed(messages, lang);
  let facts = { note: '', sources: [], links: [], found: '' };
  let knowledge = '', reason = '';
  const prepare = async () => {
    const need = seen && seen.at === messages.length - 1 ? '' : freshNeed(messages);
    [knowledge, facts] = await Promise.all([loadKnowledge(env, new URL(request.url).origin), lookUp(messages, need, env, env.AIVA_AI_WORKERS_MODEL || WORKERS_AI_DEFAULT_MODEL, fetch, Date.now(), body?.voice === true)]);
    if (facts.found) timing.push(`lookup;desc="${facts.found}";dur=${Date.now() - t0}`);
    const briefing = body?.voice === true ? voiceKnowledge(knowledge, messages) : knowledge;
    // A very long message needs the model's room more than the page texts at the end of the knowledge do.
    const room = messages.reduce((n, m) => n + m.content.length, 0) > 12000 ? briefing.slice(0, 6000) : briefing;
    const t = Date.now();
    timing.push(`knowledge;dur=${t - t0}`);
    if (!providerFor(env)) return null;
    try { return await startStream(env, systemPrompt(room, lang, body?.voice === true, mode) + facts.note + seeNote(seen) + stoppedNote(body?.stopped) + kurdishNote(kurdish), messages, { mode, voice: body?.voice === true, kurdish: kurdish.wanted, seen }); } catch (e) {
      console.log('aiva-ai provider failure; using built-in answers', (e.details || []).join(' | ').slice(0, 300));
      reason = e.reason || 'service';
      return null;
    } finally { timing.push(`model;dur=${Date.now() - t}`); }
  };
  let preparing = null;
  const action = seen && seen.at === messages.length - 1 ? null : await assistantAction(messages, {
    env, lang, voice: body?.voice === true, surface: 'website', onClassify: () => { preparing = prepare(); },
    fetcher: (url, init) => url.hostname === 'aivatrading.uk' && env.ASSETS?.fetch
      ? env.ASSETS.fetch(new Request(new URL(url.pathname, request.url), init)) : fetch(url, init)
  });
  timing.push(`actions;dur=${Date.now() - t0}`);
  if (action) { preparing?.then((s) => s?.deltas.return()).catch(() => {}); return action; }

  // If no AI provider can start a reply, answer from the website instead of failing.
  const stream = await (preparing || prepare());
  if (stream?.model) timing.push(`ai;desc="${stream.model.split('/').pop()}"`);
  lastAi = { at: Date.now(), ok: !!stream, reason };

  const encoder = new TextEncoder();
  const out = new ReadableStream({
    async start(controller) {
      const send = (obj) => controller.enqueue(encoder.encode(`data: ${JSON.stringify(obj)}\n\n`));
      // The AI is used up or down: what was looked up is still shown, in English.
      const plain = !seen && kurdish.writes !== 'ckb' && facts.plain || '';
      const builtIn = () => { for (const c of chunks(seen ? cannotSee(kurdish.writes) : plain ? (/^_[^\n]+_/.exec(fallbackReply(messages, knowledge, reason)) || [''])[0] + '\n\n' + plain : fallbackReply(messages, knowledge, reason))) send({ delta: c }); };
      let any = false;
      if (stream) {
        try {
          let said = '';
          for await (const delta of stream.deltas) { any = true; send({ delta }); said = (said + delta).slice(-600); if (loops(said)) break; }
        } catch (e) {
          console.log('aiva-ai stream interrupted', String(e?.message || e).slice(0, 200));
          if (any) send({ delta: kurdish.writes === 'ckb' ? CUT_SHORT : '\n\n_(The reply was cut short. Please ask again if you need more.)_' });
        }
      }
      if (!any) { lastAi = { at: Date.now(), ok: false, reason }; builtIn(); }
      if ((stream || plain) && (facts.sources.length || facts.links.length)) send({ sources: [...facts.sources, ...facts.links] });
      send({ done: true, ...(any || !reason ? {} : { reason }) });
      controller.close();
    }
  });
  return new Response(out, { headers: {
    'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Server-Timing': timing.join(', ')
  } });
}
