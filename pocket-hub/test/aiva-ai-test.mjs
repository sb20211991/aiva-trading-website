/* Aiva AI in-app assistant: endpoint, origin and rate limits, streaming, prompt rules and the app shell wiring. Offline. */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { onRequestGet, onRequestPost, allowedOrigin, rateLimited, resetRateLimit, resetAiState } from '../functions/api/aiva-ai.js';
import { fallbackReply } from '../functions/_lib/aiva-ai-fallback.js';
import { cleanMessages, systemPrompt, providerFor, SECTIONS } from '../functions/_lib/aiva-ai.js';
import './assistant-actions.mjs';

const sseBody = (events) => new ReadableStream({ start(c) { for (const e of events) c.enqueue(new TextEncoder().encode(`data: ${JSON.stringify(e)}\n\n`)); c.close(); } });
let seenRun;
const env = { AI: { run: async (model, input) => { seenRun = { model, input }; return sseBody([{ response: 'Open ' }, { response: '[Aiva Maps](#maps).' }]); } } };
const post = (body, origin = 'https://app.aivatrading.uk', ip = '1.1.1.1') => new Request('https://app.aivatrading.uk/api/aiva-ai', {
  method: 'POST', body: typeof body === 'string' ? body : JSON.stringify(body),
  headers: { 'Content-Type': 'application/json', Origin: origin, 'CF-Connecting-IP': ip }
});

// Availability
resetAiState();
assert.deepEqual(await (await onRequestGet({ env })).json(), { enabled: true, ai: true });
assert.deepEqual(await (await onRequestGet({ env: { ...env, AIVA_AI_ENABLED: 'false' } })).json(), { enabled: false });
let probeRuns = 0;
await onRequestGet({ env: { AI: { run: async () => { probeRuns++; return sseBody([{ response: 'OK' }]); } } } });
assert.equal(probeRuns, 0, 'Availability checks must not spend AI allowance');
assert.equal(providerFor({ OPENAI_API_KEY: 'k', AIVA_AI_MODEL: 'm' }), 'openai');

// Origins
const o = (origin) => allowedOrigin(new Request('https://app.aivatrading.uk/api/aiva-ai', { headers: origin ? { Origin: origin } : {} }));
assert.ok(o('https://app.aivatrading.uk'));
assert.ok(o('https://abc123.aiva-pocket-hub.pages.dev'));
assert.ok(o('http://localhost'));
assert.ok(!o('https://evil.example'));
assert.ok(!o('https://app.aivatrading.uk.evil.example'));
assert.ok(!o(null));
assert.equal((await onRequestPost({ request: post({ messages: [{ role: 'user', content: 'hi' }] }, 'https://evil.example'), env })).status, 403);

// Streamed reply, section and language passed through
resetRateLimit();
const res = await onRequestPost({ request: post({ messages: [{ role: 'user', content: 'How do offline maps work?' }], lang: 'ku', section: 'maps' }), env });
assert.equal(res.status, 200);
assert.match(res.headers.get('content-type'), /text\/event-stream/);
const text = await res.text();
assert.match(text, /"delta":"Open "/);
assert.match(text, /"done":true/);
assert.equal(seenRun.input.messages[0].role, 'system');
assert.match(seenRun.input.messages[0].content, /currently in the Aiva Maps section/);
assert.match(seenRun.input.messages[0].content, /"ku"/);
assert.equal(seenRun.input.messages.at(-1).content, 'How do offline maps work?');

// Bad input, switch-off, provider failure
assert.equal((await onRequestPost({ request: post('{bad'), env })).status, 400);
assert.equal((await onRequestPost({ request: post({ messages: [{ role: 'assistant', content: 'x' }] }), env })).status, 400);
assert.equal((await onRequestPost({ request: post({ messages: [{ role: 'user', content: 'x'.repeat(200000) }] }), env })).status, 413);
assert.equal((await onRequestPost({ request: post({ messages: [{ role: 'user', content: 'hi' }] }), env: { ...env, AIVA_AI_ENABLED: 'false' } })).status, 503);
const broken = { AI: { run: async () => { throw new Error('down'); } } };
// AI allowance used up / outage / no provider → still answers from the app guide, never "unavailable".
const reply = async (res) => (await res.text()).split('\n\n').filter(Boolean).map((l) => JSON.parse(l.slice(6)));
resetRateLimit();
let evs = await reply(await onRequestPost({ request: post({ messages: [{ role: 'user', content: 'How do I book a hotel?' }] }), env: broken }));
let said = evs.map((e) => e.delta || '').join('');
assert.match(said, /^I can’t answer this right now, because Aiva’s AI service isn’t responding/); assert.match(said, /\(#travel\)/); assert.ok(evs.at(-1).done);
assert.doesNotMatch(said, /down/);
assert.deepEqual(await (await onRequestGet({ env })).json(), { enabled: true, ai: false, reason: 'service' });
// The daily allowance is named as the reason, only one model is tried, and no guide is passed off as an answer.
let tried = 0;
const spent = { AI: { run: async () => { tried++; throw new Error('4006: you have used up your daily free allocation of 10,000 neurons'); } } };
evs = await reply(await onRequestPost({ request: post({ messages: [{ role: 'user', content: 'Suggest a name for my coffee shop' }] }), env: spent }));
said = evs.map((e) => e.delta || '').join('');
assert.match(said, /reached its limit for today and comes back at 00:00 UTC/); assert.doesNotMatch(said, /\(#/); assert.equal(tried, 1);
assert.equal(evs.at(-1).reason, 'daily-limit');
// A model that stops working is replaced by the backup.
const used = [];
evs = await reply(await onRequestPost({ request: post({ messages: [{ role: 'user', content: 'Suggest a name for my coffee shop' }] }), env: { AI: { run: async (model) => { used.push(model); if (/gemma/.test(model)) throw new Error('5028: deprecated'); return sseBody([{ response: 'Bean' }]); } } } }));
assert.equal(evs[0].delta, 'Bean'); assert.equal(used.length, 2);
evs = await reply(await onRequestPost({ request: post({ messages: [{ role: 'user', content: 'What can this app do?' }] }), env: {} }));
assert.match(evs.map((e) => e.delta || '').join(''), /\(#maps\)[\s\S]*\(#esim\)/, 'No provider → overview of the app');
evs = await reply(await onRequestPost({ request: post({ messages: [{ role: 'user', content: 'maps?' }] }), env: { AI: { run: async () => sseBody([]) } } }));
assert.match(evs.map((e) => e.delta || '').join(''), /Offline maps/, 'Empty AI stream → built-in answer');
assert.match(fallbackReply([{ role: 'user', content: 'There has been an accident' }]), /call the local emergency number now/);
assert.match(fallbackReply([{ role: 'user', content: 'Which eSIM for Turkey?' }]), /\(#esim\)/);
assert.match(fallbackReply([{ role: 'user', content: 'card 4111 1111 1111 1111' }]), /don't share card/);
resetRateLimit();

// Rate limit: unlimited by default, optional when AIVA_AI_RATE_LIMIT is set to a positive number.
resetRateLimit();
for (let i = 0; i < 30; i++) assert.equal(rateLimited('8.8.8.8'), false);
for (let i = 0; i < 25; i++) {
  const r = await onRequestPost({ request: post({ messages: [{ role: 'user', content: 'hi' }] }, 'https://app.aivatrading.uk', '8.8.8.8'), env });
  assert.equal(r.status, 200);
}
for (let i = 0; i < 20; i++) assert.equal(rateLimited('9.9.9.9', 20), false);
assert.equal(rateLimited('9.9.9.9', 20), true);
resetRateLimit();
assert.equal((await onRequestPost({ request: post({ messages: [{ role: 'user', content: 'hi' }] }, 'https://app.aivatrading.uk', '7.7.7.7'), env: { ...env, AIVA_AI_RATE_LIMIT: '1' } })).status, 200);
assert.equal((await onRequestPost({ request: post({ messages: [{ role: 'user', content: 'hi' }] }, 'https://app.aivatrading.uk', '7.7.7.7'), env: { ...env, AIVA_AI_RATE_LIMIT: '1' } })).status, 429);
resetRateLimit();

// Messages and prompt rules
assert.equal(cleanMessages([]), null);
assert.deepEqual(cleanMessages([{ role: 'assistant', content: 'a' }, { role: 'user', content: ' b ' }]), [{ role: 'user', content: 'b' }]);
const sys = systemPrompt('en', '');
for (const [id] of SECTIONS) assert.ok(sys.includes(`(#${id})`), id);
assert.match(sys, /Do not claim to have executed an action/);
assert.match(sys, /emergency number/);
assert.match(sys, /Never ask for or accept card numbers/);

// Every app section the assistant can link to exists in the app navigation
const appJs = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
for (const [id] of SECTIONS) assert.ok(appJs.includes(`['${id}',`), `NAV has ${id}`);
const widget = readFileSync(new URL('../public/aiva-ai.js', import.meta.url), 'utf8');
for (const [id] of SECTIONS) assert.ok(widget.includes(`'${id}'`), `widget links ${id}`);

// App shell wiring
const html = readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');
assert.match(widget, /href = 'aiva-ai\.css(\?v=\d+)?'/);
assert.match(html, /<script src="aiva-ai.js(\?v=\d+)?" defer><\/script>/);
const sw = readFileSync(new URL('../public/service-worker.js', import.meta.url), 'utf8');
assert.match(sw, /'\.\/aiva-ai\.js'/);
assert.match(sw, /'\.\/aiva-ai\.css'/);

// Workers AI sends number-only tokens as JSON numbers; every digit must reach the user.
{
  resetRateLimit();
  const raw = ['data: {"response":"Call "}', 'data: {"response":999}', 'data: {"response":" or "}', 'data: {"response":112,"p":"x"}', 'data: [DONE]'];
  const numeric = { AI: { run: async () => new ReadableStream({ start(c) { for (const l of raw) c.enqueue(new TextEncoder().encode(l + '\n\n')); c.close(); } }) } };
  const t = await (await onRequestPost({ request: post({ messages: [{ role: 'user', content: 'emergency number?' }] }), env: numeric })).text();
  assert.equal(t.split('\n\n').filter(Boolean).map((l) => JSON.parse(l.slice(6)).delta || '').join(''), 'Call 999 or 112');
}

// App assistant must stay independent of the website root and preserve the circular green-and-gold icon.
for (const file of ['../functions/api/aiva-ai.js', '../functions/_lib/aiva-ai.js', '../functions/_lib/aiva-ai-fallback.js', '../functions/_lib/assistant-actions.js', '../public/aiva-ai.js']) {
  const src = readFileSync(new URL(file, import.meta.url), 'utf8');
  assert.doesNotMatch(src, /from\s+['"]\.\.\/\.\.\/\.\.\//, `${file} must stay self-contained inside pocket-hub/`);
}
const appCss = readFileSync(new URL('../public/aiva-ai.css', import.meta.url), 'utf8');
assert.match(appCss, /\.aai-top,\.aai-launch\{border-radius:50%!important;border:2px solid #c09649!important;.*#102e29/);

// Multi-provider frontier routing (Anthropic Claude, Google Gemini, Fast/Pro modes) and standalone page.
{
  const { providerFor } = await import('../functions/_lib/aiva-ai.js');
  assert.equal(providerFor({ ANTHROPIC_API_KEY: 'sk-ant-test' }), 'anthropic');
  assert.equal(providerFor({ GEMINI_API_KEY: 'gm-test' }), 'gemini');
  assert.equal(providerFor({ OPENAI_API_KEY: 'sk-test', AIVA_AI_MODEL: 'gpt-4.1', ANTHROPIC_API_KEY: 'sk-ant-test' }), 'openai');

  const origFetch = globalThis.fetch;
  try {
    // Anthropic Claude SSE streaming
    resetRateLimit();
    globalThis.fetch = async (url, init) => {
      assert.equal(url, 'https://api.anthropic.com/v1/messages');
      assert.equal(init.headers['x-api-key'], 'sk-ant-test');
      const body = JSON.parse(init.body);
      assert.equal(body.max_tokens, 2400);
      assert.equal(body.model, 'claude-sonnet-5-5', 'Default Claude model must be a current (not retired) model ID');
      return new Response(new ReadableStream({
        start(c) {
          c.enqueue(new TextEncoder().encode('data: {"type":"content_block_delta","delta":{"type":"text_delta","text":"Claude "}}\n\ndata: {"type":"content_block_delta","delta":{"type":"text_delta","text":"code"}}\n\n'));
          c.close();
        }
      }), { status: 200 });
    };
    const aRes = await onRequestPost({ request: post({ messages: [{ role: 'user', content: 'write code' }], mode: 'pro' }), env: { ANTHROPIC_API_KEY: 'sk-ant-test' } });
    const aTxt = (await aRes.text()).split('\n\n').filter(Boolean).map((l) => JSON.parse(l.slice(6)).delta || '').join('');
    assert.equal(aTxt, 'Claude code');

    // Google Gemini SSE streaming (and fast mode prefers Gemini first when configured)
    resetRateLimit();
    globalThis.fetch = async (url, init) => {
      assert.match(String(url), /generativelanguage\.googleapis\.com\/v1beta\/models\/gemini-3\.8-flash:streamGenerateContent\?alt=sse$/);
      assert.equal(init.headers['x-goog-api-key'], 'gm-test');
      const body = JSON.parse(init.body);
      assert.equal(body.generationConfig.maxOutputTokens, 700);
      return new Response(new ReadableStream({
        start(c) {
          c.enqueue(new TextEncoder().encode('data: {"candidates":[{"content":{"parts":[{"text":"Fast "}]}}]}\n\ndata: {"candidates":[{"content":{"parts":[{"text":"Gemini"}]}}]}\n\n'));
          c.close();
        }
      }), { status: 200 });
    };
    const gRes = await onRequestPost({
      request: post({ messages: [{ role: 'user', content: 'quick answer' }], mode: 'fast' }),
      env: { OPENAI_API_KEY: 'sk-test', AIVA_AI_MODEL: 'gpt-4.1', GEMINI_API_KEY: 'gm-test' }
    });
    const gTxt = (await gRes.text()).split('\n\n').filter(Boolean).map((l) => JSON.parse(l.slice(6)).delta || '').join('');
    assert.equal(gTxt, 'Fast Gemini');
  } finally {
    globalThis.fetch = origFetch;
  }

  // Standalone entry page and code block copy UI
  const standalone = readFileSync(new URL('../public/assistant.html', import.meta.url), 'utf8');
  assert.match(standalone, /data-aiva-standalone/);
  assert.match(standalone, /aiva-ai\.js/);
  assert.match(widget, /aai-code-copy/);
  assert.match(widget, /aai-mode/);

  // Retired provider model IDs fail on every request, so they must never come back as defaults.
  const lib = readFileSync(new URL('../functions/_lib/aiva-ai.js', import.meta.url), 'utf8');
  assert.doesNotMatch(lib, /=\s*'claude-(?:sonnet|opus)-4-20250514'|=\s*'gemini-2\.5-flash'/, 'No retired model IDs as defaults');
  // A model override still wins over the defaults.
  const origFetch2 = globalThis.fetch;
  try {
    let seen = null;
    globalThis.fetch = async (url, init) => {
      seen = JSON.parse(init.body).model;
      return new Response(new ReadableStream({ start(c) {
        c.enqueue(new TextEncoder().encode('data: {"type":"content_block_delta","delta":{"type":"text_delta","text":"ok"}}\n\n')); c.close();
      } }), { status: 200 });
    };
    resetRateLimit();
    await (await onRequestPost({ request: post({ messages: [{ role: 'user', content: 'hi' }] }),
      env: { ANTHROPIC_API_KEY: 'sk-ant-test', AIVA_AI_ANTHROPIC_MODEL: 'claude-opus-5-5' } })).text();
    assert.equal(seen, 'claude-opus-5-5');
  } finally {
    globalThis.fetch = origFetch2;
  }
}

console.log('aiva-ai tests passed');
