#!/usr/bin/env node
/* Written Kurdish in both assistants: when it is recognised, what the model is told, and the built-in answers. No network. */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { kurdishIn, kurdishNeed, kurdishNote } from '../pocket-hub/functions/_lib/kurdish.js';

const copy = (dir) => readFileSync(new URL(`../${dir}functions/_lib/kurdish.js`, import.meta.url), 'utf8');
assert.equal(copy(''), copy('pocket-hub/'), 'the app and the website copies must be identical');
for (const [want, ...texts] of [
  ['ckb', 'سڵاو، چۆنی؟', 'سلاو چونی', 'ئه‌مڕۆ باشیت؟', 'سوپاس', 'slaw kaka, chony?', 'Slaw', 'atwani yarmatim bday?', 'datwani ba kurdi qsam lagal bkay', 'min nazanm chi bkam', 'supas bo to'],
  ['ku', 'Silav, tu çawa yî?', 'Ez dixwazim bi kurdî biaxivim', 'Paytexta Fransayê kîjan e? Ez dixwazim'],
  ['', 'Hello, how are you?', 'Tu te lèves tôt ? Ji li bo', 'zor bir gün, ama haya var', 'Hoe gaat het? Zo zor', 'سلام، حالت چطوره؟ پایتخت فرانسه کجاست؟', 'شلونك؟ شنو أحسن وقت أسافر لأربيل؟',
    'مرحبا، كيف حالك؟', 'آپ کیسے ہیں؟ میں ٹھیک ہوں', 'ياخشىمۇسىز؟ مەن ياخشى', 'ستاسو نوم څه دی؟', 'What is the weather in Hawler and Slemani this week please?', '你好', '', 'Merhaba, nasılsın? Bugün hava çok güzel',
    'Mein Kollege heißt Kaka und wohnt in Hawler, er kommt aus Kurdistan und spricht sehr gut Deutsch.']
]) for (const t of texts) assert.equal(kurdishIn(t), want, `"${t}"`);

const u = (content) => ({ role: 'user', content });
assert.deepEqual(kurdishNeed([u('Translate "good morning" to Sorani')]), { writes: '', wanted: true }, 'asked for from English');
assert.deepEqual(kurdishNeed([u('سڵاو، چۆنی؟'), { role: 'assistant', content: 'باشم' }, u('ok')]), { writes: '', wanted: true }, 'a short reply inside a Kurdish chat');
assert.deepEqual(kurdishNeed([u('hi')], 'ckb'), { writes: '', wanted: true });
assert.equal(kurdishNote(kurdishNeed([u('hi')], 'en')), '', 'other languages keep the same instructions');

const ORIGIN = 'https://aivatrading.uk', APP = 'https://app.aivatrading.uk';
const realFetch = globalThis.fetch;
for (const [name, origin, path] of [['website', ORIGIN, '../functions'], ['app', APP, '../pocket-hub/functions']]) {
  const { onRequestPost } = await import(`${path}/api/aiva-ai.js`);
  const ask = async (content, env, extra = {}) => {
    const res = await onRequestPost({ env, waitUntil() {}, request: new Request(origin + '/api/aiva-ai', { method: 'POST',
      headers: { Origin: origin, 'Content-Type': 'application/json' }, body: JSON.stringify({ messages: [u(content)], lang: 'en', ...extra }) }) });
    return (await res.text()).split('\n\n').filter(Boolean).map((l) => JSON.parse(l.replace(/^data: /, '')).delta || '').join('');
  };
  const sse = (o) => new Response(`data: ${JSON.stringify(o)}\n\n`).body;
  let system = '', order = [];
  const AI = { run: async (_m, input) => { if (input.stream) { system = input.messages[0].content; order.push('workers'); return sse({ response: 'باشم' }); } return { response: '{"kind":"chat"}' }; } };
  assert.equal(await ask('slaw kaka, chony?', { AI }), 'باشم');
  assert.match(system, /KURDISH: /, name); assert.match(system, /latest message is in Sorani: write the whole reply in Sorani/, name);
  await ask('Why is the sky blue?', { AI });
  assert.doesNotMatch(system, /KURDISH: /, name);

  // With the owner's Gemini key, Kurdish goes there first even when spoken; other spoken languages keep the quickest model.
  globalThis.fetch = async (url) => { assert.match(String(url), /googleapis/); order.push('gemini'); return new Response(sse({ candidates: [{ content: { parts: [{ text: 'باشم' }] } }] })); };
  order = []; await ask('سڵاو، چۆنی؟', { AI, GEMINI_API_KEY: 'g' }, { voice: true }); assert.deepEqual(order, ['gemini'], name);
  order = []; await ask('Why is the sky blue?', { AI, GEMINI_API_KEY: 'g' }, { voice: true }); assert.deepEqual(order, ['workers'], name);
  globalThis.fetch = realFetch;

  const built = await ask('سڵاو، چۆنی؟', {});
  assert.match(built, /وەڵامی خێرا/, name); assert.match(built, /chia@aivatrading\.uk/); assert.doesNotMatch(built, /Quick-answer/);
  assert.match(await ask('سڵاو، کارتەکەم 4111 1111 1111 1111', {}), /ژمارەی کارت، PIN/, name);
  assert.match(await ask('Hello', {}), /Quick-answer mode/, name);
}
console.log('Kurdish: ok');
