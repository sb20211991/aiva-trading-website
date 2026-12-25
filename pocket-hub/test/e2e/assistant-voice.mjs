/* Aiva AI microphone in Chromium with a fake microphone: listening through pauses, and Aiva's own recogniser
   (/api/hub-stt) when the browser has no speech recognition or refuses its speech service.
   Run with PW_DIR pointing to node_modules containing Playwright. CHROMIUM_PATH is optional. */
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(`${process.env.PW_DIR}/`);
const { chromium } = require('playwright');
const pub = fileURLToPath(new URL('../../public/', import.meta.url));
const origin = 'https://app.aivatrading.uk';
const mimes = { '.html': 'text/html', '.js': 'application/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png' };

// mode: 'none' (no speech recognition), 'refused' (the speech service is not allowed) or 'device' (it works)
async function run(browser, mode) {
  const context = await browser.newContext({ viewport: { width: 390, height: 800 }, isMobile: true, hasTouch: true, serviceWorkers: 'block' });
  await context.grantPermissions(['microphone'], { origin });
  const clips = [];
  await context.addInitScript((mode) => {
    window.controls = { made: 0, recognition: null };
    if (mode === 'none') { delete window.SpeechRecognition; delete window.webkitSpeechRecognition; return; }
    const Fake = class {
      constructor() { window.controls.made++; window.controls.recognition = this; }
      start() {
        if (mode === 'refused') setTimeout(() => { this.onerror?.({ error: 'service-not-allowed' }); this.onend?.(); }, 20);
      }
      abort() {}
      stop() { this.onend?.(); }
      say(text) { this.onresult?.({ results: [Object.assign([{ transcript: text }], { isFinal: true })] }); }
      pause() { this.onend?.(); } // the browser ends a session on a pause
    };
    window.SpeechRecognition = Fake;
    window.webkitSpeechRecognition = Fake;
  }, mode);
  await context.route('**/*', async (route) => {
    const req = route.request(), url = new URL(req.url());
    if (url.origin !== origin) return route.fulfill({ status: 204 });
    if (url.pathname === '/api/aiva-ai') return route.fulfill({ json: { enabled: true } });
    if (url.pathname === '/api/aiva-accounts') return route.fulfill({ json: { providers: {} } });
    if (url.pathname === '/api/hub-stt') {
      const body = req.postDataBuffer();
      clips.push({ lang: url.searchParams.get('lang'), type: req.headers()['content-type'], body });
      return route.fulfill({ json: { text: 'Find me a train to Paris', language: 'en', provider: 'workers-ai' } });
    }
    const file = path.join(pub, decodeURIComponent(url.pathname === '/' ? '/assistant.html' : url.pathname));
    if (!file.startsWith(pub)) return route.fulfill({ status: 404 });
    try { return route.fulfill({ body: await fs.readFile(file), contentType: mimes[path.extname(file)] || 'application/octet-stream' }); }
    catch { return route.fulfill({ status: 404 }); }
  });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(`${origin}/assistant.html`);
  const chat = page.locator('.aai-panel');
  await chat.getByText('Online now').waitFor();
  const mic = chat.locator('.aai-mic');
  const box = chat.locator('textarea');
  await mic.waitFor({ state: 'visible' });

  if (mode === 'device') {
    await mic.click();
    assert.equal(await mic.getAttribute('aria-label'), 'Stop listening');
    await page.evaluate(() => window.controls.recognition.say('Book a hotel'));
    await page.evaluate(() => window.controls.recognition.pause());
    // A pause no longer stops the microphone: a new session starts and the earlier words are kept.
    await page.waitForFunction(() => window.controls.made === 2);
    assert.equal(await mic.getAttribute('aria-label'), 'Stop listening');
    await page.evaluate(() => window.controls.recognition.say('in Rome'));
    assert.equal(await box.inputValue(), 'Book a hotel in Rome');
    await mic.click(); // tap again to finish
    await page.waitForFunction(() => document.querySelector('.aai-mic').getAttribute('aria-label') === 'Speak your message');
    assert.equal(await box.inputValue(), 'Book a hotel in Rome');
    assert.equal(clips.length, 0, 'the browser recogniser was used, nothing was sent to Aiva');
    // Silence after speech ends listening by itself.
    await box.fill('');
    await mic.click();
    await page.evaluate(() => window.controls.recognition.say('Hello'));
    await page.waitForFunction(() => document.querySelector('.aai-mic').getAttribute('aria-label') === 'Speak your message', null, { timeout: 6000 });
    assert.equal(await box.inputValue(), 'Hello');
  } else {
    await mic.click();
    if (mode === 'refused') assert.ok(await page.evaluate(() => window.controls.made) >= 1);
    await page.waitForFunction(() => document.querySelector('.aai-mic').getAttribute('aria-label') === 'Stop listening');
    await page.waitForTimeout(1800); // the fake microphone beeps once a second: two separate sounds
    await mic.click();
    await box.evaluate((el) => new Promise((resolve) => {
      const check = () => (/Paris/.test(el.value) ? resolve() : setTimeout(check, 50));
      check();
    }));
    assert.match(await box.inputValue(), /^Find me a train to Paris/);
    assert.ok(clips.length >= 1, 'a clip per natural pause is sent while listening continues');
    const [clip] = clips;
    assert.equal(clip.type, 'audio/wav');
    assert.equal(clip.body.subarray(0, 4).toString(), 'RIFF');
    assert.equal(clip.body.readUInt32LE(24), 16000, '16 kHz');
    assert.equal(clip.body.readUInt16LE(22), 1, 'mono');
    const seconds = (clip.body.length - 44) / 32000;
    assert.ok(seconds > 0.1 && seconds < 2, `one short sound, got ${seconds}`);
    assert.equal(clip.lang, 'auto', 'the spoken language is detected unless one was chosen');
    assert.equal(await mic.getAttribute('aria-label'), 'Speak your message');
    if (mode === 'refused') {
      // The refusal is remembered in this tab: the next tap goes straight to Aiva's recogniser.
      const made = await page.evaluate(() => window.controls.made);
      const first = clips.length;
      await box.fill('');
      await mic.click();
      await page.waitForTimeout(1200);
      await mic.click();
      await box.evaluate((el) => new Promise((resolve) => { const check = () => (el.value ? resolve() : setTimeout(check, 50)); check(); }));
      assert.equal(await page.evaluate(() => window.controls.made), made);
      assert.ok(clips.length > first);
    }
  }
  assert.deepEqual(errors, []);
  await context.close();
  console.log(`Aiva AI microphone passed: ${mode === 'none' ? 'no browser speech recognition' : mode === 'refused' ? 'speech service refused' : 'listening through pauses'}`);
}

const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH || undefined,
  args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--autoplay-policy=no-user-gesture-required']
});
try {
  for (const mode of ['device', 'none', 'refused']) await run(browser, mode);
} finally {
  await browser.close();
}
