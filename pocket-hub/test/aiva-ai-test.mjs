/* Aiva AI in-app assistant: endpoint, origin and rate limits, streaming, prompt rules and the app shell wiring. Offline. */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { onRequestGet, onRequestPost, allowedOrigin, rateLimited, resetRateLimit } from '../functions/api/aiva-ai.js';
import { cleanMessages, systemPrompt, providerFor, SECTIONS } from '../functions/_lib/aiva-ai.js';

const sseBody = (events) => new ReadableStream({ start(c) { for (const e of events) c.enqueue(new TextEncoder().encode(`data: ${JSON.stringify(e)}\n\n`)); c.close(); } });
let seenRun;
const env = { AI: { run: async (model, input) => { seenRun = { model, input }; return sseBody([{ response: 'Open ' }, { response: '[Aiva Maps](#maps).' }]); } } };
const post = (body, origin = 'https://app.aivatrading.uk', ip = '1.1.1.1') => new Request('https://app.aivatrading.uk/api/aiva-ai', {
  method: 'POST', body: typeof body === 'string' ? body : JSON.stringify(body),
  headers: { 'Content-Type': 'application/json', Origin: origin, 'CF-Connecting-IP': ip }
});

// Availability
assert.deepEqual(await (await onRequestGet({ env })).json(), { enabled: true });
assert.deepEqual(await (await onRequestGet({ env: { ...env, AIVA_AI_ENABLED: 'false' } })).json(), { enabled: false });
assert.deepEqual(await (await onRequestGet({ env: {} })).json(), { enabled: false });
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
assert.equal((await onRequestPost({ request: post({ messages: [{ role: 'user', content: 'x'.repeat(40000) }] }), env })).status, 413);
assert.equal((await onRequestPost({ request: post({ messages: [{ role: 'user', content: 'hi' }] }), env: { ...env, AIVA_AI_ENABLED: 'false' } })).status, 503);
const broken = { AI: { run: async () => { throw new Error('down'); } } };
const down = await onRequestPost({ request: post({ messages: [{ role: 'user', content: 'hi' }] }), env: broken });
assert.equal(down.status, 503);
assert.equal((await down.json()).unavailable, true);

// Rate limit
resetRateLimit();
for (let i = 0; i < 20; i++) assert.equal(rateLimited('9.9.9.9'), false);
assert.equal(rateLimited('9.9.9.9'), true);
resetRateLimit();

// Messages and prompt rules
assert.equal(cleanMessages([]), null);
assert.deepEqual(cleanMessages([{ role: 'assistant', content: 'a' }, { role: 'user', content: ' b ' }]), [{ role: 'user', content: 'b' }]);
const sys = systemPrompt('en', '');
for (const [id] of SECTIONS) assert.ok(sys.includes(`(#${id})`), id);
assert.match(sys, /cannot search, book, pay/);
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

console.log('aiva-ai tests passed');
