/* Live Voice: website speech endpoints, and the text logic of both independent browser engines. No network. */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import * as stt from '../functions/api/live-stt.js';
import * as tts from '../functions/api/live-tts.js';
import { systemPrompt } from '../functions/_lib/aiva-ai.js';

const site = 'https://aivatrading.uk';
const clip = new Uint8Array(4000);
const post = (query, { env, headers = {}, body = clip } = {}) => stt.onRequestPost({ env,
  request: new Request(`${site}/api/live-stt?${query}`, { method: 'POST', body, headers: { Origin: site, ...headers } }) });
const calls = [];
const ai = (replies) => ({ AI: { run: async (model, input) => { calls.push({ model, input }); return replies.shift(); } } });
const said = (text, language, language_probability) => ({ text, transcription_info: { language, language_probability } });

let res = await post('lang=auto', { env: ai([said(' Hello ', 'en', 0.99)]) });
assert.deepEqual(await res.json(), { text: 'Hello', language: 'en', probability: 0.99, provider: 'workers-ai' });
res = await post('lang=auto&prefer=tr', { env: ai([said('?', 'az', 0.3), said('Merhaba', 'tr', 1)]) });
assert.equal((await res.json()).text, 'Merhaba');
assert.equal(calls.at(-1).input.language, 'tr');
res = await post('lang=zh-CN', { env: ai([said('你好', 'zh', 1)]) });
assert.equal((await res.json()).language, 'zh-CN');
assert.equal((await post('lang=ckb', { env: ai([]) })).status, 400, 'Kurdish is refused honestly, never guessed');
assert.equal((await post('lang=en', { env: {} })).status, 503);
{ // With the owner's keys, Kurdish is heard (chosen or detected) and Kurdish and Persian are spoken, on both products
  const hubStt = await import('../pocket-hub/functions/api/hub-stt.js'), hubTts = await import('../pocket-hub/functions/api/hub-tts.js');
  const real = globalThis.fetch, seen = [];
  let heardAs = { language: 'ckb', text: 'سڵاو، چۆنی؟' }, down = false;
  globalThis.fetch = async (u, init) => {
    u = String(u); seen.push({ u, body: init?.body ? JSON.parse(init.body) : null });
    if (down) return new Response('no', { status: 500 });
    if (/generateContent/.test(u)) return Response.json({ candidates: [{ content: { parts: [{ text: JSON.stringify(heardAs) }] } }] });
    if (/interactions/.test(u)) return Response.json({ steps: [{ type: 'model_output', content: [{ type: 'audio', data: btoa('RIFFxxxxWAVE') }] }] });
    if (/kurdishtts/.test(u)) return new Response(new Uint8Array(40));
    throw new Error('unexpected ' + u);
  };
  const whisper = (text, lang, p) => ({ GEMINI_API_KEY: 'g', AI: { run: async () => said(text, lang, p) } });
  const both = [(q, env) => post(q, { env }), (q, env) => hubStt.onRequestPost({ env, request: new Request(`https://app.aivatrading.uk/api/hub-stt?${q}`, { method: 'POST', body: clip }) })];
  for (const ask of both) {
    const get = async (q, env) => (await ask(q, env)).json(), auto = 'live=1&rush=1&lang=auto';
    let d = await get('live=1&lang=ckb', whisper('x', 'fa', 1)); assert.deepEqual([d.text, d.language, d.provider], ['سڵاو، چۆنی؟', 'ckb', 'gemini'], 'chosen');
    d = await get(auto, whisper('سلام چونی', 'fa', 0.8)); assert.equal(d.language, 'ckb', 'Sorani mistaken for Persian is recognised');
    d = await get(auto, whisper('Slav tu cawa yi', 'tr', 0.6)); assert.equal(d.provider, 'gemini');
    seen.length = 0;
    d = await get(auto, whisper('شلونك اليوم', 'ar', 0.98)); assert.deepEqual([d.language, seen.length], ['ar', 0], 'clear Arabic stays on the free engine');
    d = await get(auto, whisper('Hello there', 'en', 0.97)); assert.deepEqual([d.language, seen.length], ['en', 0]);
    await get('live=1&lang=auto', whisper('سلام', 'fa', 0.8)); assert.equal(seen.length, 0, 'room talk is never sent on');
    d = await get(auto + '&prefer=ckb', whisper('never used', 'en', 1)); assert.equal(d.language, 'ckb', 'a Kurdish conversation goes straight there');
    down = true; d = await get(auto, whisper('سلام', 'fa', 0.8)); assert.deepEqual([d.text, d.language], ['سلام', 'fa'], 'the free result is kept when Gemini is down'); down = false;
    d = await get(auto, { GEMINI_API_KEY: 'g', AI: { run: async () => { throw new Error('4006: daily free allocation'); } } }); assert.equal(d.provider, 'gemini', 'voice carries on when the allowance is used up');
  }
  const say = [(q, env) => tts.onRequestGet({ env, waitUntil() {}, request: new Request(`${site}/api/live-tts?${q}`) }), (q, env) => hubTts.onRequestGet({ env, waitUntil() {}, request: new Request(`https://app.aivatrading.uk/api/hub-tts?${q}`) })];
  for (const ask of say) {
    let r = await ask('lang=ckb&text=x', { GEMINI_API_KEY: 'g' }); assert.deepEqual([r.status, r.headers.get('X-Aiva-Voice'), r.headers.get('Content-Type')], [200, 'gemini', 'audio/wav']);
    r = await ask('lang=fa&text=x', { GEMINI_API_KEY: 'g' }); assert.equal(r.headers.get('X-Aiva-Voice'), 'gemini');
    r = await ask('lang=ku&text=x', { GEMINI_API_KEY: 'g' }); assert.ok(r.status === 404 || r.status === 400, 'Kurmanji is not read by a voice that does not list it');
    r = await ask('lang=ku&text=x', { KURDISH_TTS_KEY: 'k' }); assert.deepEqual([r.headers.get('X-Aiva-Voice'), r.headers.get('Content-Type')], ['kurdishtts', 'audio/mpeg']);
    const v = async (env) => (await (await ask('info=1', env)).json()).voices.filter((l) => /^(?:ckb|ku|fa)$/.test(l)).sort();
    assert.deepEqual([await v({}), await v({ GEMINI_API_KEY: 'g' }), await v({ GEMINI_API_KEY: 'g', KURDISH_TTS_KEY: 'k' })], [[], ['ckb', 'fa'], ['ckb', 'fa', 'ku']], 'only what works is offered');
  }
  globalThis.fetch = real;
}
{ // live conversation: the quickest of three wins, one failure does not matter
  let n = 0;
  const mixed = { AI: { run: async () => { const k = n++; if (k === 0) throw new Error('busy'); if (k === 1) return new Promise(() => {}); return said('Fast', 'en', 1); } } };
  assert.equal((await (await post('lang=en&live=1&rush=1', { env: mixed })).json()).text, 'Fast');
  assert.equal(n, 3);
  n = 0; assert.equal((await post('lang=en&live=1&rush=1', { env: { AI: { run: async () => { n++; throw new Error('busy'); } } } })).status, 502); assert.equal(n, 3);
  n = 0; assert.equal((await post('lang=en&live=1', { env: { AI: { run: async () => { n++; return said('Room talk', 'en', 1); } } } })).status, 200); assert.equal(n, 1, 'talk that is not for Aiva is asked once');
  const hub = await import('../pocket-hub/functions/api/hub-stt.js');
  for (const [q, times] of [['live=1&rush=1&lang=en', 3], ['live=1&lang=en', 1]]) {
    n = 0; await hub.onRequestPost({ env: { AI: { run: async () => { n++; return said('Hi there', 'en', 1); } } }, request: new Request(`https://app.aivatrading.uk/api/hub-stt?${q}`, { method: 'POST', body: clip }) }); assert.equal(n, times, q);
  }
}
{ // words invented from noise are marked, real ones are not
  const heardAs = async (text, avg_logprob, no_speech_prob) => (await (await post('lang=en&live=1', { env: ai([{ ...said(text, 'en', 1), segments: [{ avg_logprob, no_speech_prob }] }]) })).json()).doubt === true;
  assert.deepEqual([await heardAs('Hello. Bye-bye.', -0.9, 0.2), await heardAs('Hello?', -0.4, 0.7), await heardAs('Hello.', -0.4, 0.05), await heardAs('What is the weather?', -0.6, 0.1), await heardAs('What is it', -1.3, 0.1)], [true, true, false, false, true]);
}
{ // a stalled recogniser is overtaken by a second attempt; a glimpse for the screen never doubles the cost
  let n = 0;
  const stalling = { AI: { run: () => (n++ ? Promise.resolve(said('Quick', 'en', 1)) : new Promise(() => {})) } };
  const t = Date.now();
  assert.equal((await (await post('lang=en', { env: stalling })).json()).text, 'Quick');
  assert.ok(n === 2 && Date.now() - t < 1500);
  n = 0;
  const slow = { AI: { run: async () => { n++; await new Promise((r) => setTimeout(r, 1100)); return said('One', 'xx', 0.1); } } };
  assert.equal((await (await post('lang=auto&prefer=tr&peek=1', { env: slow })).json()).text, 'One');
  assert.equal(n, 1);
}
assert.equal((await post('lang=en', { env: ai([]), headers: { Origin: 'https://evil.example' } })).status, 403);
assert.equal((await post('lang=en', { env: ai([]), body: new Uint8Array(2 * 1024 * 1024 + 1) })).status, 413);
assert.equal((await post('lang=en', { env: { AI: { run: async () => { throw new Error('busy'); } } } })).status, 502);

// Whisper's own doubts: a phrase invented from noise is dropped, but only in a live conversation.
const noise = () => ({ ...said(' Thank you.', 'en', 0.6), segments: [{ text: ' Thank you.', no_speech_prob: 0.85, avg_logprob: -0.8 }] });
assert.equal((await (await post('lang=auto', { env: ai([noise()]) })).json()).text, 'Thank you.');
{ const d = await (await post('live=1&lang=auto', { env: ai([noise()]) })).json(); assert.equal(d.text, ''); assert.equal(d.unclear, true); }
{ const hub = await import('../pocket-hub/functions/api/hub-stt.js');
  const r = await hub.onRequestPost({ env: ai([noise()]), request: new Request('https://app.aivatrading.uk/api/hub-stt?live=1&lang=auto', { method: 'POST', body: clip }) });
  const d = await r.json(); assert.equal(d.text, ''); assert.equal(d.unclear, true); }

const get = (query, env = {}, fetcher = async () => { throw new Error('offline'); }, headers = {}) => tts.onRequestGet({ env, waitUntil() {}, request: new Request(`${site}/api/live-tts?${query}`, { headers }) }, fetcher);
const urls = [];
const google = async (u) => { urls.push(String(u)); return new Response(new Uint8Array(50)); };
res = await get('lang=en&voice=draco&text=Hello', {}, google);
assert.equal(res.headers.get('X-Aiva-Voice'), 'google', 'premium stays off until the owner approves it');
assert.match(urls.at(-1), /tl=en-GB/, 'English is British');
const premium = { AIVA_PREMIUM_VOICE: 'true', AI: { run: async (model, input) => { calls.push({ model, input }); return new Response(new Uint8Array(60)).body; } } };
res = await get('lang=en&voice=draco&text=Hello', premium, google);
assert.equal(res.headers.get('X-Aiva-Voice'), 'aura');
assert.deepEqual([calls.at(-1).model, calls.at(-1).input.speaker], ['@cf/deepgram/aura-2-en', 'draco']);
res = await get('lang=en&voice=draco&text=Hello', { AIVA_PREMIUM_VOICE: 'true', AI: { run: async () => { throw new Error('quota'); } } }, google);
assert.equal(res.headers.get('X-Aiva-Voice'), 'google', 'falls back when the premium voice fails');
assert.equal((await get('lang=fa&text=x', {}, google)).status, 404);
assert.equal((await get('lang=en&text=x')).status, 502);
assert.equal((await get('lang=en&text=x', {}, google, { 'Sec-Fetch-Site': 'cross-site' })).status, 403);
assert.match(systemPrompt('K', 'en', true), /LIVE VOICE/);
assert.doesNotMatch(systemPrompt('K', 'en'), /LIVE VOICE/);

for (const [stt, path] of [[await import('../functions/api/live-stt.js'), 'live-stt'], [await import('../pocket-hub/functions/api/hub-stt.js'), 'hub-stt']]) {
  const res = await stt.onRequestPost({ env: { AI: { run: async () => { throw new Error('4006: you have used up your daily free allocation of 10,000 neurons'); } } },
    request: new Request(`${site}/api/${path}?lang=auto`, { method: 'POST', headers: { Origin: site, 'Content-Type': 'audio/wav' }, body: new Uint8Array(4000) }) });
  assert.equal(res.status, 429, path); assert.equal((await res.json()).code, 'daily-limit', path);
}

const { voiceKnowledge } = await import('../functions/_lib/aiva-ai.js');
const all = ['Website pages', 'Shop catalogue (live)', 'Home (/)', 'Privacy information'].map((t) => `### ${t}\ntext`).join('\n\n');
const say = (content) => voiceKnowledge(all, [{ role: 'user', content }]);
assert.doesNotMatch(say('What is a black hole?'), /Home|Privacy/); assert.match(say('What is a black hole?'), /Shop catalogue/);
for (const q of ['What does Aiva sell?', 'Can I return an order?', 'Welche Firma ist das?', 'سياسة الخصوصية وشركتكم؟', '你们公司在哪里？']) assert.equal(say(q), all, q);

for (const media of [await import('../functions/api/live-media.js'), await import('../pocket-hub/functions/api/live-media.js')]) {
  const page = (index, mime, url, Artist = '<a href="x">Jo &amp; Co</a>') => ({ index, title: 'File:Big_Ben.jpg', imageinfo: [{ mime, url, thumburl: url, descriptionurl: 'https://commons.wikimedia.org/wiki/File:Big_Ben.jpg', extmetadata: { Artist: { value: Artist }, LicenseShortName: { value: 'CC0' } } }] });
  const data = { query: { pages: { 1: page(2, 'image/jpeg', 'https://upload.wikimedia.org/b.jpg'), 2: page(1, 'image/svg+xml', 'https://upload.wikimedia.org/a.svg'), 3: page(3, 'image/png', 'https://evil.example/c.png') } } };
  const ask = (q, env = {}, f = async () => Response.json(data)) => media.onRequestGet({ env, waitUntil() {}, request: new Request(`${site}/api/live-media?${q}`) }, f);
  assert.deepEqual((await (await ask('kind=photo&q=big+ben')).json()).items, [{ url: 'https://upload.wikimedia.org/b.jpg', page: 'https://commons.wikimedia.org/wiki/File:Big_Ben.jpg', title: 'Big Ben', credit: 'Jo & Co', licence: 'CC0' }]);
  assert.deepEqual((await (await ask('kind=video&q=x')).json()).items, [], 'nothing found is reported, not invented');
  assert.equal((await ask('kind=photo&q=x', {}, async () => { throw new Error('down'); })).status, 502);
  let tries = 0;
  const flaky = async () => Response.json(tries++ ? data : { error: { code: 'cirrussearch-too-busy-error' } });
  assert.equal((await (await ask('kind=photo&q=y', {}, flaky)).json()).items.length, 1, 'a busy search is tried again');
  assert.equal((await ask('kind=photo&q=z', {}, async () => Response.json({ error: { code: 'busy' } }))).status, 502, 'busy is not reported as "nothing found"');
  assert.equal((await ask('kind=page&q=x')).status, 400);
  assert.equal((await ask('kind=draw&q=robot', { AI: { run: async () => ({ image: btoa('jpeg') }) } })).headers.get('Content-Type'), 'image/jpeg');
}

for (const file of ['../assets/aiva-live.js', '../pocket-hub/public/aiva-live.js']) {
  const src = fs.readFileSync(new URL(file, import.meta.url), 'utf8');
  const window = {};
  vm.runInNewContext(src, { window, navigator: { userAgent: 'test' }, localStorage: { getItem: () => null }, Intl, setTimeout, Promise });
  { // Aiva never answers its own voice, and never loses the user's words
    const { withoutEcho } = window.AivaLive._test, own = "I'm doing very well, thank you for asking. How can I help you today?";
    assert.equal(withoutEcho("I'm doing very well. Thank you for asking.", own), '');
    assert.equal(withoutEcho('How can I help you today?', own), '');
    assert.equal(withoutEcho('today', own), '');
    assert.equal(withoutEcho('How can I help you today? What is the weather in London?', own), 'What is the weather in London?');
    assert.equal(withoutEcho('What is the weather in London?', own), 'What is the weather in London?');
    assert.equal(withoutEcho('Stop.', own), 'Stop.');
  }
  { // silence around a spoken clip is trimmed, the words are not; a silent clip is left alone
    const d = new Float32Array(24000), { edges } = window.AivaLive._test;
    d.fill(0.2, 6000, 18000);
    const [a, b] = edges(d, 24000);
    assert.ok(a <= 6000 && a > 5000 && b >= 18000 && b < 21000);
    assert.equal(edges(new Float32Array(100), 24000), null);
    const { louder } = window.AivaLive._test, rms = (x) => Math.sqrt(x.reduce((n, v) => n + v * v, 0) / x.length);
    const quiet = Float32Array.from({ length: 24000 }, (_, i) => 0.12 * Math.sin(i / 9)), up = louder(quiet);
    assert.ok(rms(up) > rms(quiet) * 2.5, 'a quiet voice is made louder');
    assert.ok(Math.max(...louder(Float32Array.from(quiet, (v) => v * 8))) < 1, 'and never clips');
    const reply = 'Certainly. The best way to travel is the train, and it is quick.';
    assert.equal(window.AivaLive._test.detect('Certainly.', window.AivaLive._test.detect(reply, 'tr')), 'en', 'English is never read by a Turkish voice');
  }
  const { Chunker, detect, patience, spoken, NOD, tidy, called, THANKS, STOP, STOP_THEN, BYE } = window.AivaLive._test;
  const stream = (text) => { // delivered in small pieces, like a model writing
    const out = [], c = Chunker((s) => out.push(s));
    for (let i = 3; i < text.length; i += 3) c.feed(text.slice(0, i), false);
    c.feed(text, true);
    return out;
  };
  const eq = (a, b) => assert.equal(JSON.stringify(a), JSON.stringify(b));
  eq(stream('Hello there. Dr. Smith paid 3.5 pounds for it yesterday. Lovely!'), ['Hello there.', 'Dr. Smith paid 3.5 pounds for it yesterday.', 'Lovely!']);
  eq(stream('Here you go.\n```js\nlet a = 1. ;\n```\nThat sets the value.'), ['Here you go.', 'That sets the value.']);
  eq(stream('你好。今天天气很好。'), ['你好。', '今天天气很好。']);
  eq(stream('Open [Aiva Maps](#maps) and **search** there.'), ['Open Aiva Maps and search there.']);
  const long = stream('word '.repeat(300));
  assert.ok(long.every((s) => s.length <= 210) && long.join(' ').split(' ').length === 300, 'long text is split without losing words');
  for (const [text, now, lang] of [['The weather is lovely today.', 'en', 'en'], ['Das ist nicht weit von hier.', 'en', 'de'], ['Le train est dans une heure.', 'en', 'fr'],
    ['El tren sale en una hora por la tarde.', 'en', 'es'], ['Bu akşam hava çok güzel olacak.', 'en', 'tr'], ['Ez baş im, tu çawa yî? Ez ji te re dibêjim.', 'en', 'ku'],
    ['سڵاو، چۆنیت؟', 'en', 'ckb'], ['حال شما چطور است؟ پایتخت', 'en', 'fa'], ['ما هي عاصمة العراق؟', 'en', 'ar'], ['明天天气怎么样', 'en', 'zh-CN'], ['Sure.', 'en', 'en'], ['Bonjour !', 'fr', 'fr']]) {
    assert.equal(detect(text, now), lang, text);
  }
  assert.ok(patience('I would like to book a flight and') > patience('I would like to book a flight.'), 'an unfinished thought is given more time');
  eq(stream('Here it is.\n[[photo: Big Ben, London. At night]]\nLovely.'), ['Here it is.', 'Lovely.']);
  eq(stream('Done.\n```file:a.doc\nDear Sir. Hello.\n```\nBye.'), ['Done.', 'Bye.']);
  assert.equal(tidy('Look [[photo: Big').trim(), 'Look');
  for (const t of ['Yeah, okay.', 'Mm-hmm.', 'نعم', 'Evet.']) assert.ok(NOD.test(t), t);
  for (const t of ['Stop.', 'Yes, but what about Rome?', 'No.', 'Wait']) assert.ok(!NOD.test(t), t);
  for (const [t, q] of [['Aiva, what is the time?', 'what is the time?'], ['Hey Eva. Book a taxi', 'Book a taxi'], ['Aiva.', ''], ['What is the time, Aiva?', 'What is the time'], ['Not much.', null], ['She said Aiva is an app.', null], ['Available now.', null], ['ئایڤا، کاتژمێر چەندە؟', 'کاتژمێر چەندە؟']]) assert.equal(called(t), q, t);
  for (const t of ['Thank you for that. Thank you.', 'Thanks.', 'Thank you very much.']) assert.ok(THANKS.test(t), t);
  assert.ok(!THANKS.test('Thank you, now tell me the time.')); assert.ok(STOP.test('Stop talking, please.')); assert.ok(!STOP.test('Stop at Rome'));
  for (const t of ['Stop.', 'Wait, wait.', 'Hold on a second.', 'Okay, stop.', 'Let me finish my sentence.', 'بوەستە', 'ڕاوەستە تکایە', 'توقف', 'صبر کن', 'Dur.', 'Attends !'.replace(' !', '!')]) assert.ok(STOP.test(t), 'stops: ' + t);
  for (const t of ['Wait times at Heathrow?', 'What is a stop sign?', 'Enough money for a week', 'Cancel my flight']) assert.ok(!STOP.test(t), 'a question: ' + t);
  assert.equal('Stop, what about trains?'.replace(STOP_THEN, ''), 'what about trains?'); assert.ok(!STOP_THEN.test('Stop signs are red.'));
  for (const t of ['Bye.', 'Bye-bye!', 'Okay, thank you, goodbye Aiva.', 'Goodbye.', 'See you later.', 'Good night.', 'خوات لەگەڵ', 'سوپاس، خواحافیز', 'مع السلامة', 'خداحافظ', 'Görüşürüz.', 'Tschüss!', 'Au revoir.']) { assert.ok(BYE.test(t), 'goodbye: ' + t); assert.ok(window.AivaLive.farewell(t, 'en')); }
  for (const t of ['How do I say goodbye in French?', 'Buy.', 'Bye the way, what time is it?', 'What does bye mean?', 'Say goodbye to my friend for me', 'Hello.']) assert.ok(!BYE.test(t), 'not a goodbye: ' + t);
  assert.match(window.AivaLive.farewell('خوات لەگەڵ', 'en'), /خوات لەگەڵ/);
  assert.equal(spoken('- **Hi** 😀 https://x.y/z'), 'Hi');
  assert.match(src, /echoCancellation: true, noiseSuppression: true, autoGainControl: true/);
}
console.log('Live Voice checks passed: website speech endpoints, premium gate and fallback, sentence streaming, voice language choice.');
