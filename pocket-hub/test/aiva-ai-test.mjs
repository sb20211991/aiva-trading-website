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
assert.match(said, /Quick-answer mode/); assert.match(said, /\(#travel\)/); assert.ok(evs.at(-1).done);
assert.doesNotMatch(said, /down/);
assert.deepEqual(await (await onRequestGet({ env })).json(), { enabled: true, ai: false, reason: 'service' });
evs = await reply(await onRequestPost({ request: post({ messages: [{ role: 'user', content: 'hello' }] }), env: {} }));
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
      assert.equal(body.max_tokens, 4096);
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

    // OpenAI works out of the box with OPENAI_API_KEY alone (no AIVA_AI_MODEL required) and uses 4096 tokens in pro mode.
    let seenOpenAiModel = null, seenOpenAiTokens = null;
    globalThis.fetch = async (url, init) => {
      assert.equal(url, 'https://api.openai.com/v1/responses');
      const body = JSON.parse(init.body);
      seenOpenAiModel = body.model;
      seenOpenAiTokens = body.max_output_tokens;
      return new Response(new ReadableStream({ start(c) {
        c.enqueue(new TextEncoder().encode('data: {"type":"response.output_text.delta","delta":"GPT Pro"}\n\n')); c.close();
      } }), { status: 200 });
    };
    resetRateLimit();
    const openAiRes = await onRequestPost({
      request: post({ messages: [{ role: 'user', content: 'Refactor this API' }], mode: 'pro' }),
      env: { OPENAI_API_KEY: 'sk-test' }
    });
    assert.match(await openAiRes.text(), /GPT Pro/);
    assert.equal(seenOpenAiModel, 'gpt-5.2', 'OpenAI uses default model when AIVA_AI_MODEL is not set');
    assert.equal(seenOpenAiTokens, 4096, 'Pro mode uses 4096 output tokens on frontier providers');

    // Workers AI tries Gemma 4 first, falls back to Llama 3.3 70B on non-quota error, and stops on 4006 daily limit.
    const tried = [];
    resetRateLimit();
    const backupRes = await onRequestPost({
      request: post({ messages: [{ role: 'user', content: 'hello' }] }),
      env: { AI: { run: async (m) => { tried.push(m); if (tried.length === 1) throw new Error('503 busy'); return sseBody([{ response: 'From backup' }]); } } }
    });
    assert.match(await backupRes.text(), /From backup/);
    assert.deepEqual(tried, ['@cf/google/gemma-4-26b-a4b-it', '@cf/meta/llama-3.3-70b-instruct-fp8-fast']);

    let quotaCalls = 0;
    resetRateLimit();
    const quotaRes = await onRequestPost({
      request: post({ messages: [{ role: 'user', content: 'hello' }] }),
      env: { AI: { run: async () => { quotaCalls++; throw new Error('4006: daily free allocation of 10,000 neurons'); } } }
    });
    const quotaText = await quotaRes.text();
    assert.equal(quotaCalls, 1, 'Stops immediately on daily neuron limit instead of retrying backup model');
    assert.match(quotaText, /"reason":"daily-limit"/);
    assert.deepEqual(await (await onRequestGet({ env: {} })).json(), { enabled: true, ai: false, reason: 'daily-limit' });
  } finally {
    globalThis.fetch = origFetch2;
  }
}

// A stalled first model must not hold a spoken reply back: the backup starts after a moment and the first words win.
{
  const { startStream, resetModelOrder } = await import('../functions/_lib/aiva-ai.js');
  resetModelOrder();
  const calls = [], words = (t) => new ReadableStream({ start(c) { c.enqueue(new TextEncoder().encode(`data: ${JSON.stringify({ response: t })}\n\n`)); c.close(); } });
  const AI = { run: async (model, input) => { calls.push([model, input.chat_template_kwargs]); if (/gemma/.test(model)) return new ReadableStream({}); return words('Hello'); } };
  const t = Date.now(), out = await startStream({ AI }, 'system', [{ role: 'user', content: 'Hi' }], { voice: true });
  assert.ok(Date.now() - t < 3000, 'a stalled model costs about a second'); assert.match(out.model, /llama/); assert.equal((await out.deltas.next()).value, 'Hello');
  assert.deepEqual(calls[0][1], { enable_thinking: false }); assert.equal(calls[1][1], undefined);
  calls.length = 0; await startStream({ AI }, 'system', [{ role: 'user', content: 'Again' }], { voice: true });
  assert.equal(calls.length, 1, 'the model that stalled is not tried first again'); assert.match(calls[0][0], /llama/);
  resetModelOrder(); console.log('STALLED MODEL OK');
}

console.log('aiva-ai tests passed');
