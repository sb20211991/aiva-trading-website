/* Live Voice in Chromium on the app and the website, with a synthetic voice in the microphone and fixture services:
   hands-free turns, interruption, noise, pauses, controls, recovery, approvals and languages.
   Run with PW_DIR pointing to node_modules containing Playwright. CHROMIUM_PATH is optional. */
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const { chromium } = createRequire(`${process.env.PW_DIR}/`)('playwright');
const root = fileURLToPath(new URL('../../../', import.meta.url));
const mimes = { '.html': 'text/html', '.js': 'application/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml' };
function tone(seconds) { // the spoken reply
  const n = Math.round(8000 * seconds), b = Buffer.alloc(44 + n, 128);
  b.write('RIFF', 0); b.writeUInt32LE(36 + n, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22);
  b.writeUInt32LE(8000, 24); b.writeUInt32LE(8000, 28); b.writeUInt16LE(1, 32); b.writeUInt16LE(8, 34); b.write('data', 36); b.writeUInt32LE(n, 40);
  return b;
}

function padded() { // half a second of sound with a quarter of a second of silence on both sides
  const b = tone(1);
  for (let i = 2000; i < 6000; i++) b[44 + i] = 128 + Math.round(60 * Math.sin(i / 3));
  return b;
}

async function session(browser, app, ask = 'open', phone = false) {
  const origin = app ? 'https://app.aivatrading.uk' : 'https://aivatrading.uk';
  const sttPath = app ? '/api/hub-stt' : '/api/live-stt', ttsPath = app ? '/api/hub-tts' : '/api/live-tts';
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, ...(phone ? { userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/143.0 Mobile/15E148 Safari/604.1' } : {}), serviceWorkers: 'block' });
  const s = { heard: [], stt: [], asks: [], voiced: [], media: [], faults: [], sttFail: 0, askFail: 0, confirmed: 0, clip: 1.2, reply: () => ({ delta: 'Certainly. Here is the answer.' }) };
  if (ask !== 'open') await context.addInitScript(([k, v]) => { if (!localStorage.getItem(k)) localStorage.setItem(k, JSON.stringify({ ask: v, v: 3 })); }, [app ? 'aiva-app-live-v1' : 'aiva-web-live-v1', ask]);
  await context.addInitScript(() => {
    // A microphone the test can speak into: voice-like syllables, or a short knock.
    const lab = window.lab = { opened: 0, live: null };
    navigator.mediaDevices.getUserMedia = async (want) => {
      if (lab.deny) throw new DOMException('denied', 'NotAllowedError');
      lab.opened++; lab.want = want.audio;
      const ctx = lab.ctx = new AudioContext(), out = ctx.createMediaStreamDestination();
      const n = ctx.createBufferSource(), nb = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate), d = nb.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = (Math.random() - 0.5) * 0.004; // room noise
      n.buffer = nb; n.loop = true; n.connect(out); n.start();
      lab.live = { ctx, out }; lab.track = out.stream.getAudioTracks()[0];
      return out.stream;
    };
    lab.speak = (seconds, volume = 0.2) => {
      const { ctx, out } = lab.live, g = ctx.createGain(), t = ctx.currentTime + 0.02;
      for (const [f, a] of [[140, 0.6], [280, 0.5], [560, 0.35], [1100, 0.2], [2300, 0.1]]) { const o = ctx.createOscillator(), h = ctx.createGain(); o.frequency.value = f; h.gain.value = a; o.connect(h).connect(g); o.start(t); o.stop(t + seconds); }
      g.gain.setValueAtTime(0, t);
      for (let x = 0; x < seconds; x += 0.22) { g.gain.linearRampToValueAtTime(volume, t + x + 0.05); g.gain.linearRampToValueAtTime(volume * 0.25, t + Math.min(seconds, x + 0.2)); }
      g.gain.linearRampToValueAtTime(0, t + seconds);
      g.connect(out);
    };
  });
  await context.route('**/*', async (route) => {
    const req = route.request(), url = new URL(req.url());
    if (url.hostname === 'upload.wikimedia.org') return route.fulfill({ contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="4" height="4"/>' });
    if (url.hostname === 'commons.wikimedia.org') {
      if (!app) return route.fulfill({ status: 429, body: 'Too many requests' }); // the website falls back to Aiva's server
      s.media.push('direct:' + url.searchParams.get('gsrsearch'));
      return route.fulfill({ headers: { 'Access-Control-Allow-Origin': '*' }, json: { query: { pages: { 7: { index: 1, title: 'File:Big Ben.jpg', imageinfo: [{ mime: 'image/jpeg', url: 'https://upload.wikimedia.org/y.jpg', thumburl: 'https://upload.wikimedia.org/x.png', descriptionurl: 'https://commons.wikimedia.org/wiki/File:X.png', extmetadata: { Artist: { value: '&lt;b&gt;A. Person&lt;/b&gt;' }, LicenseShortName: { value: 'CC0' } } }] } } } } });
    }
    if (url.origin !== origin && url.pathname !== '/api/aiva-accounts') return route.fulfill({ status: 204 });
    if (url.pathname === sttPath) {
      if (url.searchParams.has('warm')) { s.warmed = true; return route.fulfill({ json: { text: '' } }); }
      if (req.method() === 'GET') return route.fulfill({ json: { available: true, languages: ['en', 'ar', 'tr', 'fa', 'de', 'fr', 'es', 'zh-CN'] } });
      if (url.searchParams.has('peek')) { s.peeks = (s.peeks || 0) + 1; return route.fulfill({ json: { text: s.peekText || '', language: 'en' } }); }
      s.stt.push({ query: url.search, bytes: req.postDataBuffer().length });
      if (s.sttFail > 0) { s.sttFail--; return route.fulfill({ status: 502, json: { error: 'busy' } }); }
      const text = typeof s.heard[0] === 'function' ? s.heard[0]() : s.heard.shift() ?? '';
      return route.fulfill({ json: { text, language: /[\u0600-\u06ff]/.test(text) ? 'ar' : 'en', probability: 0.99 } });
    }
    if (url.pathname === ttsPath) {
      if (url.searchParams.has('info')) return route.fulfill({ json: { voices: ['en', 'ar', 'de', 'fr'], live: [] } });
      if (url.searchParams.get('text') === 'Hello.') return route.fulfill({ contentType: 'audio/wav', body: tone(0.5) }); // waking up
      s.voiced.push([url.searchParams.get('lang'), url.searchParams.get('text')]);
      return route.fulfill({ contentType: s.speech ? 'audio/mpeg' : 'audio/wav', headers: { 'X-Aiva-Voice': 'google' }, body: s.speech || tone(s.clip) });
    }
    if (url.pathname === '/api/live-media') {
      s.media.push(url.searchParams.get('kind') + ':' + url.searchParams.get('q'));
      if (url.searchParams.get('kind') === 'draw') return route.fulfill({ contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="4" height="4"/>' });
      return route.fulfill({ json: { items: /nothing/.test(url.search) ? [] : [{ url: 'https://upload.wikimedia.org/x.png', page: 'https://commons.wikimedia.org/wiki/File:X.png', title: 'Big Ben', credit: '<b>A. Person</b>', licence: 'CC BY-SA 4.0' }] } });
    }
    if (url.pathname === '/api/aiva-accounts') {
      const headers = { 'Access-Control-Allow-Origin': origin, 'Access-Control-Allow-Credentials': 'true', 'Access-Control-Allow-Headers': 'content-type', 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS' };
      if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers });
      if (req.method() === 'GET') return route.fulfill({ headers, json: { providers: {} } });
      const b = req.postDataJSON();
      if (b.operation === 'action') return route.fulfill({ headers, json: { confirmation: { id: 'c1', summary: 'Move one message to Trash?' } } });
      s.confirmed++;
      return route.fulfill({ headers, json: { summary: 'Moved one message to Trash.' } });
    }
    if (url.pathname === '/api/aiva-ai') {
      if (req.method() === 'GET') return route.fulfill({ json: { enabled: true } });
      if (s.askFail > 0) { s.askFail--; return route.abort(); }
      const body = req.postDataJSON(); s.asks.push(body);
      if (s.hold) await new Promise((r) => setTimeout(r, s.hold));
      const r = s.reply(body.messages.at(-1).content);
      return route.fulfill({ contentType: 'text/event-stream', body: `data: ${JSON.stringify(r)}\n\ndata: {"done":true}\n\n` });
    }
    const file = path.join(app ? path.join(root, 'pocket-hub/public') : root, url.pathname === '/' ? 'index.html' : url.pathname);
    try { return await route.fulfill({ contentType: mimes[path.extname(file)] ?? 'application/octet-stream', body: await fs.readFile(file) }); }
    catch { return route.fulfill({ status: 404, body: '' }); }
  });
  const page = await context.newPage();
  page.on('pageerror', (e) => s.faults.push(e.message));
  page.setDefaultTimeout(9000);
  await page.goto(origin + (app ? '/assistant.html' : '/'), { waitUntil: 'domcontentloaded' });
  if (!app) await page.locator('.aai-top, .aai-launch').first().click();
  await page.waitForFunction(() => window.AivaLive);
  const live = page.locator('.avl');
  Object.assign(s, { app, page, context, live,
    state: (x) => page.waitForFunction((v) => v.split('|').includes(window.AivaLive.state()), x),
    speak: (sec, vol) => page.evaluate(([a, b]) => window.lab.speak(a, b), [sec, vol]),
    start: async () => { await page.locator('.aai-live-btn').click(); await s.state('listening'); },
    done: async () => { assert.deepEqual(s.faults, []); await context.close(); } });
  return s;
}
const last = (s) => s.asks.at(-1).messages.at(-1).content;
const until = async (test, what) => { for (let i = 0; i < 160; i++) { if (await test()) return; await new Promise((r) => setTimeout(r, 50)); } assert.fail(`timed out: ${what}`); };

async function conversation(s) {
  const orb = s.live.locator('[data-a=tap]'), ask = async (text, n) => { s.heard = [text]; await s.speak(1); await until(() => s.asks.length === n, `question ${n}`); assert.equal(last(s), text); await s.state('speaking'); await s.state('listening'); };
  const ignored = async (text) => { const n = s.stt.length, asked = s.asks.length; s.heard = [text]; await s.speak(1); await until(() => s.stt.length > n, 'recognised: ' + text); await s.page.waitForTimeout(1500); assert.equal(s.asks.length, asked, 'ignored: ' + text); };
  await s.page.locator('.aai-live-btn').click(); await s.state('waiting');
  await ignored('Can you pass me the scissors?');
  assert.ok(!/rush/.test(s.stt.at(-1).query), 'room talk is checked once only');
  await orb.click(); await s.state('listening');
  await ask('What is the capital of France?', 1);
  assert.ok(s.stt.some((x) => /rush=1/.test(x.query)), 'a question is recognised at full speed');
  for (let n = 2; n <= 5; n++) await ask(`Follow-up question number ${n}?`, n); // no tap, no name
  assert.equal(s.asks[4].messages.length, 9, 'the conversation is remembered');
  await ignored('Okay.'); await s.state('listening');
  s.reply = () => ({ delta: 'I can. Shall I go on?' });
  await ask('Can you tell me more?', 6);
  await ask('Yes.', 7); // an answer to Aiva's own question
  await s.page.waitForTimeout(15500); await s.state('waiting');
  await ignored('Somebody else is talking here.');
  await orb.click(); await ask('Are you still there?', 8);
  s.clip = 8; s.heard = ['Tell me a story.']; await s.speak(1); await until(() => s.asks.length === 9, 'story'); await s.state('speaking'); await s.page.waitForTimeout(500);
  await orb.click(); await s.state('listening'); s.clip = 1.2; // one tap interrupts, and the next question can follow at once
  await ask('What is two plus two?', 10);
  await ignored('Stop.'); await s.state('waiting');
}

const scenarios = {
  // "One question at a time": Aiva stays silent and writes nothing until it is tapped or called by name.
  async 'answers only when asked'(s) {
    const orb = s.live.locator('[data-a=tap]'), rows = () => s.live.locator('.avl-row').count();
    const heard = async (text, sec = 1) => { const n = s.stt.length; s.heard = [text]; await s.speak(sec); await until(() => s.stt.length > n, 'recognised: ' + text); await s.page.waitForTimeout(1700); };
    await s.page.locator('.aai-live-btn').click(); await s.state('waiting');
    for (const t of ['Not much.', 'Thank you for that. Thank you.', 'Can you pass me the scissors?', 'She said Aiva is an app.']) await heard(t);
    assert.deepEqual([s.asks.length, await rows(), s.voiced.length], [0, 0, 0], 'talk that is not for Aiva is ignored');
    await orb.click(); await s.state('listening');
    await heard('Thank you.', 0.6);
    assert.deepEqual([s.asks.length, await rows()], [0, 0], 'invented words are ignored even after a tap');
    s.heard = ['What is the capital of France?']; await s.speak(1); await until(() => s.asks.length === 1, 'asked by tap');
    assert.equal(last(s), 'What is the capital of France?');
    await s.state('speaking'); await s.state('waiting');
    await heard('And then we went home.'); assert.equal(s.asks.length, 1, 'nothing is answered after a reply');
    s.heard = ['Hey Ava, what time is it in Rome?']; await s.speak(1); await until(() => s.asks.length === 2, 'asked by name');
    assert.equal(last(s), 'what time is it in Rome?');
    await s.state('speaking'); await s.state('waiting'); await s.page.waitForTimeout(800);
    s.clip = 8; await orb.click(); s.heard = ['Tell me a story.']; await s.speak(1); await until(() => s.asks.length === 3, 'third'); await s.state('speaking'); await s.page.waitForTimeout(400);
    await heard('Somebody else is talking here.', 1.2); assert.equal(await s.page.evaluate(() => window.AivaLive.state()), 'speaking', 'other voices do not interrupt'); assert.equal(s.asks.length, 3);
    await orb.click(); await s.state('waiting');
    await orb.click(); await s.state('listening'); await s.page.waitForTimeout(10500); await s.state('waiting'); // a tap without a question lapses
    if (process.env.SHOT) await s.page.screenshot({ path: `${process.env.SHOT}-ask-${s.app ? 'app' : 'web'}.png` });
    assert.equal(s.asks.length, 3);
  },
  // "When I tap or say Aiva": one tap starts a conversation that carries on by itself, and room talk is ignored once it has lapsed.
  async 'keeps the conversation going'(s) { await conversation(s); },
  async 'keeps the conversation going on a phone'(s) { await conversation(s); },
  // The default, also for people whose phone stored the earlier tap-to-ask setting: no taps between questions.
  async 'fully automatic conversation'(s) {
    await s.page.evaluate((k) => localStorage.setItem(k, '{"ask":"asked","barge":"on","rate":1}'), s.app ? 'aiva-app-live-v1' : 'aiva-web-live-v1');
    await s.page.reload({ waitUntil: 'domcontentloaded' });
    if (!s.app) await s.page.locator('.aai-top, .aai-launch').first().click();
    await s.page.waitForFunction(() => window.AivaLive);
    await s.start();
    for (let n = 1; n <= 6; n++) {
      s.heard = [`Question number ${n}?`]; await s.speak(1); await until(() => s.asks.length === n, `question ${n}`);
      await s.state('speaking'); await s.state('listening');
      if (n === 3) { await s.page.waitForTimeout(17000); assert.equal(await s.page.evaluate(() => window.AivaLive.state()), 'listening', 'still listening after a long silence'); }
    }
  },
  async 'hands-free turns, context and controls'(s) {
    s.heard = ['What is the capital of France?', 'And how many people live there?'];
    await s.start();
    assert.deepEqual(await s.page.evaluate(() => [window.lab.want.echoCancellation, window.lab.want.noiseSuppression, window.lab.want.autoGainControl]), [true, true, true]);
    await s.speak(1.2); await s.state('speaking'); await s.state('listening'); // resumes listening by itself
    await s.speak(1.2, 0.03); await s.state('speaking'); // quiet speech is heard too
    assert.equal(s.asks[1].messages.length, 3, 'the conversation is remembered');
    assert.equal(s.asks[1].voice, true);
    assert.deepEqual(s.voiced.slice(0, 2), [['en', 'Certainly.'], ['en', 'Here is the answer.']], 'spoken sentence by sentence');
    await s.state('listening');
    const button = (a) => s.live.locator(`[data-a=${a}]`);
    await button('mute').click(); await s.state('muted');
    await s.speak(0.8); await s.page.waitForTimeout(1200);
    assert.equal(s.asks.length, 2, 'nothing is heard while muted');
    await button('mute').click(); await s.state('listening');
    await button('pause').click(); await s.state('paused');
    assert.equal(await s.page.evaluate(() => window.lab.track.readyState), 'ended', 'the microphone is off while paused');
    await button('pause').click(); await s.state('listening');
    await button('set').click();
    await s.live.locator('[data-p=rate]').fill('1.2');
    const before = await s.page.evaluate(() => Object.keys(localStorage).filter((k) => /live-v1/.test(k)).map((k) => JSON.parse(localStorage[k]).rate));
    assert.deepEqual(before, [1.2], 'voice choices are remembered');
    await button('end').click();
    assert.equal(await s.live.count(), 0);
    assert.equal(await s.page.locator('.aai-user').count(), 2, 'the conversation is in the chat');
    assert.equal(await s.page.evaluate(() => window.lab.track.readyState), 'ended', 'the microphone is off after ending');
  },
  async 'interruption, noise and a pause mid-sentence'(s) {
    s.clip = 6;
    s.heard = ['Tell me a story.', 'Stop, please.', 'What is two plus two?'];
    await s.start(); await s.speak(1); await s.state('speaking');
    await s.page.waitForTimeout(500);
    await s.speak(0.6); await s.page.waitForTimeout(1060); await s.speak(1, 0.06); await until(() => s.asks.length === 2, 'interruption answered');
    assert.equal(last(s), 'What is two plus two?', 'the question after "stop" is answered, softer words included');
    assert.ok(s.asks[1].stopped, 'Aiva is told where it was stopped');
    await s.state('speaking'); await s.page.waitForTimeout(500);
    const changes = () => s.page.evaluate(() => { window.states = []; const box = document.querySelector('.avl'); new MutationObserver(() => window.states.push(box.dataset.state)).observe(box, { attributes: true, attributeFilter: ['data-state'] }); });
    await changes(); s.heard = ['', 'Yeah, okay.'];
    await s.speak(0.4); await until(() => s.stt.length >= 4, 'cough checked'); await s.page.waitForTimeout(700);
    await s.speak(0.5); await until(() => s.stt.length >= 5, 'nod checked'); await s.page.waitForTimeout(900);
    assert.deepEqual(await s.page.evaluate(() => window.states), [], 'a cough or "yeah, okay" never interrupts Aiva');
    assert.equal(s.asks.length, 2);
    await s.live.locator('[data-a=tap]').click(); await s.state('listening');
    s.heard = ['I am thinking of going to.', 'Rome in April.'];
    await s.speak(1); await s.page.waitForTimeout(1900); await s.speak(1);
    await until(() => s.asks.length === 3, 'joined turn');
    assert.equal(last(s), 'I am thinking of going to. Rome in April.', 'a natural pause does not end the turn');
  },
  async 'recovery from service, connection and microphone failures'(s) {
    s.heard = ['Hello there.', 'Second question.', 'Third question.', 'Fourth question.'];
    s.sttFail = 2;
    await s.start(); await s.speak(1); await s.state('reconnecting'); await until(() => s.asks.length === 1, 'speech recognised after retries');
    await s.state('speaking'); await s.state('listening');
    s.askFail = 1;
    await s.speak(1); await until(() => s.asks.length === 2, 'reply retried'); assert.equal(last(s), 'Second question.');
    await s.state('speaking'); await s.state('listening');
    await s.page.evaluate(() => { window.lab.track.stop(); window.lab.track.onended?.(); }); // headphones disconnected
    await s.state('reconnecting'); await s.state('listening');
    assert.equal(await s.page.evaluate(() => window.lab.opened), 2);
    await s.speak(1); await until(() => s.asks.length === 3, 'heard after the microphone came back');
    await s.state('speaking'); await s.state('listening');
    await s.context.setOffline(true); await s.state('reconnecting'); await s.context.setOffline(false); await s.state('listening');
  },
  async 'approvals and languages'(s) {
    s.reply = (t) => (/Gmail/.test(t) ? { action: { type: 'external', action: 'gmail.trash', args: { query: 'from:a@b.example' } } } : /[\u0600-\u06ff]/.test(t) ? { delta: 'مرحبا، كيف أساعدك؟' } : { delta: 'Das ist nicht weit von hier.' });
    s.heard = ['Delete the Gmail message.'];
    await s.start(); await s.speak(1); await s.state('confirm');
    s.heard = ['Yes, confirm it.'];
    await s.speak(1); await s.page.waitForTimeout(1800);
    assert.equal(s.confirmed, 0, 'only a tap approves an action');
    await s.live.locator('[data-a=yes]').click(); await s.live.getByText('Moved one message to Trash.').waitFor();
    assert.equal(s.confirmed, 1);
    await s.state('speaking'); await s.state('listening');
    s.voiced = []; s.heard = ['مرحبا'];
    await s.speak(1); await s.state('speaking'); assert.equal(s.voiced[0][0], 'ar', 'the reply is read by an Arabic voice'); await s.state('listening');
    s.voiced = []; s.heard = ['Say that in German.'];
    await s.speak(1); await s.state('speaking'); assert.equal(s.voiced[0][0], 'de', 'the voice follows the language of the reply'); await s.state('listening');
    await s.live.locator('[data-a=set]').click(); await s.live.locator('[data-p=lang]').selectOption('ckb');
    await s.live.getByText('Aiva cannot recognise spoken Kurdish Sorani yet.').waitFor();
    s.reply = () => ({ delta: 'سڵاو، چۆنیت؟' }); s.voiced = [];
    await s.live.locator('[data-a=set]').click();
    await s.live.locator('.avl-type input').fill('سڵاو'); await s.live.locator('.avl-type button').click();
    await s.live.getByText('No Kurdish Sorani voice is available here').waitFor();
    assert.equal(s.voiced.length, 0, 'Kurdish is never read by a wrong voice');
  },
  async 'chat, photos, drawings and documents without ending the call'(s) {
    s.reply = (t) => (/Big Ben/.test(t) ? { delta: 'Here it is on your screen.\n[[photo: Big Ben London]]\nLovely, isn’t it?' }
      : /draw/.test(t) ? { delta: 'Drawn for you.\n[[draw: a gold robot in a green garden]]' }
        : { delta: 'I’ve written it for you.\n```file:letter.doc\n<h1>Dear Sir</h1><p>Please <img src=x onerror="window.pwned=1"> reply.</p>\n```\nAnything else?' });
    s.heard = ['Show me Big Ben.', 'Please draw a robot.'];
    await s.start(); await s.speak(1);
    await s.live.locator('.avl-row.you').getByText('Show me Big Ben.').waitFor();
    await s.live.locator('.avc img').waitFor(); await s.live.getByText('Big Ben', { exact: true }).waitFor();
    await s.live.getByText('<b>A. Person</b>').waitFor(); // credits are text, never markup
    await s.state('listening');
    assert.deepEqual(s.voiced.map((v) => v[1]), ['Here it is on your screen.', 'Lovely, isn’t it?'], 'markers are not read aloud');
    await s.speak(1); await until(() => s.media.length === 2, 'drawing'); assert.equal(s.media[1], 'draw:a gold robot in a green garden');
    await s.state('speaking'); await s.state('listening');
    await s.live.locator('[data-a=type]').click(); await s.live.locator('.avl-type input').fill('Write a letter'); await s.live.locator('.avl-type button').click();
    await s.live.locator('.avc-file').waitFor(); s.live.locator('.avc-file');
    const [download] = await Promise.all([s.page.waitForEvent('download'), s.live.getByRole('button', { name: 'Download' }).click()]);
    assert.equal(download.suggestedFilename(), 'letter.doc');
    assert.match(await fs.readFile(await download.path(), 'utf8'), /<h1>Dear Sir<\/h1>/);
    assert.equal(await s.page.evaluate(() => window.pwned), undefined);
    assert.ok(!s.voiced.some((v) => /Dear Sir/.test(v[1])), 'documents are not read aloud');
    await s.state('listening'); assert.equal(await s.live.count(), 1, 'the call is still live');
    if (process.env.SHOT) await s.page.screenshot({ path: `${process.env.SHOT}-${s.app ? 'app' : 'web'}.png` });
    assert.equal(await s.live.locator('.avl-row').count(), 6);
    await s.live.locator('[data-a=end]').click();
    await s.page.locator('.aai-log .avc-file').waitFor(); await s.page.locator('.aai-log .avc img').first().waitFor(); // still in the chat
  },
  async 'a very long message'(s) {
    s.heard = Array.from({ length: 40 }, (_, i) => `Part ${i + 1} of my long story.`);
    await s.start(); await s.page.waitForTimeout(50);
    await s.speak(38); await s.page.waitForTimeout(36000);
    assert.equal(s.asks.length, 0, 'nothing is cut off while the user is speaking');
    await until(() => s.asks.length === 1, 'long message sent');
    assert.match(last(s), /^Part 1 of my long story\. Part 2/);
  },
  async 'a brisk voice without gaps between sentences'(s) {
    s.speech = padded(); s.heard = ['Hello there.'];
    await s.page.evaluate(() => { window.plays = []; const play = HTMLMediaElement.prototype.play; HTMLMediaElement.prototype.play = function () { if (/^blob:/.test(this.src)) this.addEventListener('playing', () => window.plays.push([this.duration, this.playbackRate]), { once: true }); return play.call(this); }; });
    await s.start(); await s.speak(1); await s.state('speaking'); await s.state('listening');
    const plays = await s.page.evaluate(() => window.plays);
    assert.equal(plays.length, 2);
    for (const [seconds, rate] of plays) { assert.ok(seconds > 0.55 && seconds < 0.7, `silence trimmed: ${seconds}`); assert.equal(rate, 1.1); }
  },
  async 'Aiva never answers itself and keeps one volume'(s) {
    s.clip = 3; s.reply = () => ({ delta: 'I am doing very well, thank you. How can I help you today?' });
    s.heard = ['Hello there.'];
    await s.page.evaluate(() => { window.volumes = []; const v = Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, 'volume'); Object.defineProperty(HTMLMediaElement.prototype, 'volume', { ...v, set(x) { window.volumes.push(x); v.set.call(this, x); } }); });
    await s.start(); await s.speak(1); await s.state('speaking'); await s.page.waitForTimeout(3300);
    s.heard = ['I am doing very well, thank you.']; // the sentence before the one now playing
    const n = s.stt.length; await s.speak(0.6); await until(() => s.stt.length > n, 'echo heard');
    await s.state('listening');
    s.heard = ['How can I help you today?']; await s.speak(0.8); await s.page.waitForTimeout(2200); // its last words, as it stops
    assert.equal(s.asks.length, 1, 'its own voice is not a question');
    s.heard = ['What is the weather?']; await s.speak(1); await until(() => s.asks.length === 2, 'the user is still heard');
    assert.equal(last(s), 'What is the weather?');
    assert.deepEqual(await s.page.evaluate(() => window.volumes.filter((x) => x !== 1)), []);
  },
  async 'phone speaker: Aiva never answers itself'(s) {
    s.clip = 2.5; s.heard = ['Hello there.'];
    await s.start(); await s.speak(1); await s.state('speaking'); await s.live.getByText('Tap the icon to interrupt me.').waitFor();
    const n = s.stt.length, p = s.peeks || 0; s.heard = ['Hello. Bye-bye.'];
    await s.speak(4.6, 0.3); await s.state('listening'); await s.page.waitForTimeout(1500);
    assert.deepEqual([s.stt.length, s.peeks || 0, s.asks.length], [n, p, 1], 'nothing was heard, sent or answered');
    s.heard = ['What is the weather?']; await s.speak(1); await until(() => s.asks.length === 2, 'the user is heard straight afterwards');
    await s.state('speaking'); await s.live.locator('[data-a=tap]').click(); await s.state('listening');
    s.heard = ['And tomorrow?']; await s.speak(1); await until(() => s.asks.length === 3, 'heard after a tap');
    assert.equal(last(s), 'And tomorrow?');
  },
  async 'words appear while the user is still speaking'(s) {
    s.peekText = 'Could you tell me'; s.heard = ['Could you tell me the time?'];
    await s.start(); await s.speak(4);
    await s.live.locator('.avl-row.you.now').getByText('Could you tell me', { exact: true }).waitFor({ timeout: 3500 });
    assert.equal(s.asks.length, 0, 'a guess is never sent');
    await until(() => s.asks.length === 1, 'sent'); assert.equal(last(s), 'Could you tell me the time?');
    assert.equal(await s.live.locator('.avl-row.you').count(), 1);
    assert.ok(s.peeks >= 1 && s.peeks <= 4, `about once a second: ${s.peeks}`);
  },
  async 'stop: silent at once, time to finish, and the topic is kept'(s) {
    s.clip = 7; s.heard = ['Tell me about Erbil.', 'Stop.'];
    await s.start(); await s.speak(1); await s.state('speaking'); await s.page.waitForTimeout(500);
    await s.speak(0.6); await s.state('listening'); await s.live.getByText('Take your time').waitFor();
    assert.equal(s.asks.length, 1, '"stop" is never sent as a question');
    s.heard = ['I wanted to ask.', 'How old is the citadel?'];
    await s.speak(1); await s.page.waitForTimeout(2300); await s.speak(1); await until(() => s.asks.length === 2, 'asked after a long pause');
    assert.equal(last(s), 'I wanted to ask. How old is the citadel?', 'the user can finish');
    assert.equal(s.asks[1].messages[0].content, 'Tell me about Erbil.'); assert.match(s.asks[1].stopped, /\w/);
    await s.state('speaking'); await s.live.locator('[data-a=tap]').click(); await s.state('listening'); s.clip = 1.2;
    s.hold = 6000; s.heard = ['I want to visit Rome.']; await s.speak(1); await s.state('thinking'); await s.page.waitForTimeout(3000);
    s.heard = ['Stop.', 'And Paris in May.']; await s.speak(0.6); await s.live.getByText('Take your time').waitFor(); s.hold = 0;
    await s.speak(1); await until(() => last(s) === 'I want to visit Rome. And Paris in May.', 'one whole statement'); await s.state('speaking'); await s.state('listening');
    const asked = s.asks.length;
    s.heard = ['How do I say goodbye in French?']; await s.speak(1); await until(() => s.asks.length === asked + 1, 'a question about goodbye is answered'); await s.state('speaking'); await s.state('listening');
    s.heard = ['Okay, bye.']; await s.speak(0.8); await until(async () => await s.live.count() === 0, 'closed by "bye"');
    assert.equal(s.asks.length, asked + 1); assert.ok(s.voiced.some(([, t]) => /Goodbye/.test(t)), 'says goodbye');
    assert.equal(await s.page.locator('.aai-root.aai-open').count(), 0, 'the assistant closed too');
    assert.equal(await s.page.evaluate(() => window.lab.track.readyState), 'ended');
  },
  async 'voice stop on a loudspeaker phone'(s) {
    s.clip = 8; s.heard = ['Tell me a story.'];
    await s.start(); await s.speak(1); await s.state('speaking'); await s.page.waitForTimeout(700);
    const say = async (t) => { const n = s.stt.length; s.heard = [t]; await s.speak(0.7, 0.3); await until(() => s.stt.length > n, 'checked ' + t); await s.page.waitForTimeout(400); };
    await say('What a day.'); assert.equal(await s.page.evaluate(() => window.AivaLive.state()), 'speaking', 'other words change nothing');
    await say('Stop.'); await s.state('listening'); assert.equal(s.asks.length, 1);
    s.heard = ['Make it shorter.']; await s.speak(1); await until(() => s.asks.length === 2, 'heard after stop'); assert.equal(last(s), 'Make it shorter.');
  },
  async 'blocked microphone and dictation'(s) {
    await s.page.evaluate(() => { window.lab.deny = true; });
    await s.page.locator('.aai-live-btn').click(); await s.state('failed');
    await s.live.getByText('Microphone access is blocked').waitFor();
    await s.page.evaluate(() => { window.lab.deny = false; });
    s.heard = ['Good morning.'];
    await s.live.locator('[data-a=tap]').click(); await s.state('listening'); await s.speak(1); await s.state('speaking');
    await s.page.keyboard.press('Escape'); await until(async () => await s.live.count() === 0, 'closed with Escape');
  }
};

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined, args: ['--autoplay-policy=no-user-gesture-required'] });
try {
  const results = [];
  // A few at a time: too many sessions at once starve the audio on a small machine.
  const names = Object.entries(scenarios), groups = [];
  for (let i = 0; i < names.length; i += 4) groups.push(names.slice(i, i + 4));
  for (const app of [true, false]) for (const group of groups) results.push(...await Promise.allSettled(group.map(async ([name, run]) => {
    const s = await session(browser, app, /^answers only/.test(name) ? 'once' : /^keeps/.test(name) ? 'asked' : 'open', /^phone|phone$/.test(name));
    try { await run(s); await s.done(); }
    catch (e) { const state = await s.page.evaluate(() => [window.AivaLive?.state(), document.querySelector('.avl-note')?.textContent]).catch(() => []); throw new Error(`${app ? 'App' : 'Website'}: ${name}: ${e.message} [${state}] asks ${JSON.stringify(s.asks.map((a) => a.messages.at(-1).content))} faults ${s.faults}`); }
    console.log(`${app ? 'App' : 'Website'}: ${name}: passed`);
  })));
  const failed = results.filter((r) => r.status === 'rejected');
  failed.forEach((r) => console.error('FAILED', r.reason.message));
  assert.equal(failed.length, 0);
} finally { await browser.close(); }
