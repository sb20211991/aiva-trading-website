/* Offline Chromium test with assistant and OAuth API fixtures on both production origins.
   Run with PW_DIR pointing to node_modules containing Playwright. CHROMIUM_PATH is optional. */
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(`${process.env.PW_DIR}/`);
const { chromium } = require('playwright');
const root = fileURLToPath(new URL('../../../', import.meta.url));
const mimes = { '.html': 'text/html', '.js': 'application/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.webp': 'image/webp' };
(async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined });
  try {
    for (const [app, phone] of [[false, false], [false, true], [true, true]]) {
      const origin = app ? 'https://app.aivatrading.uk' : 'https://aivatrading.uk';
      const challenge = { request: [], mark: 0 };
      const faults = [];
      const context = await browser.newContext({ viewport: phone ? { width: 390, height: 800 } : { width: 1120, height: 800 }, hasTouch: phone, isMobile: phone, serviceWorkers: 'block' });
      await context.addInitScript(() => {
        window.controls = { recognition: null, spoken: [] };
        window.SpeechRecognition = class {
          constructor() { window.controls.recognition = this; }
          start() {}
          abort() {}
          stop() { this.onend?.(); }
          utter(text) { this.onresult({ results: [Object.assign([{ transcript: text }], { isFinal: true })] }); this.onend(); }
        };
        Object.defineProperty(window, 'speechSynthesis', { value: { speak(utterance) { window.controls.spoken.push(utterance.text); }, cancel() {} } });
        Object.defineProperty(window.AbortSignal, 'timeout', { value: undefined });
      });
      await context.route('**/*', async (route) => {
        const req = route.request(), url = new URL(req.url());
        if (url.pathname === '/api/aiva-ai') {
          if (req.method() === 'GET') return route.fulfill({ json: { enabled: true } });
          const body = req.postDataJSON();
          challenge.request.push(body);
          const message = body.messages.at(-1).content;
          const action = message.includes('Navigation') ? { type: 'navigate', target: app ? 'travel' : '/company.html' } : message.includes('Browser') ? { type: 'diagnose' } : message.includes('Gmail') ? { type: 'external', action: 'gmail.trash', args: { query: 'from:fixture.example' } } : null;
          const result = action ? { action } : { delta: 'Bonjour !' };
          return route.fulfill({ contentType: 'text/event-stream', body: `data: ${JSON.stringify(result)}\n\ndata: {"done":true}\n\n` });
        }
        if (url.pathname === '/api/aiva-accounts') {
          const cors = { 'Access-Control-Allow-Origin': origin, 'Access-Control-Allow-Credentials': 'true', 'Access-Control-Allow-Headers': 'content-type', 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS' };
          if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
          if (req.method() === 'GET') return route.fulfill({ headers: cors, json: { providers: { gmail: { available: true, connected: true }, youtube: { available: true, connected: false } } } });
          const b = req.postDataJSON();
          if (b.operation === 'action') return route.fulfill({ headers: cors, json: { confirmation: { id: 'fixture', summary: 'Move one message to Trash?' }, items: [{ subject: 'TEST <img onerror="globalThis.pwned=1">', from: 'sender@example.com' }] } });
          if (b.operation === 'confirm') {
            assert.equal(b.confirmationId, 'fixture');
            challenge.mark++;
            return route.fulfill({ headers: cors, json: { summary: 'Moved one message to Trash.' } });
          }
        }
        if (url.origin !== origin || url.pathname.startsWith('/api/')) return route.fulfill({ status: 404, body: '' });
        const base = app ? path.join(root, 'pocket-hub/public') : root;
        const file = url.pathname === '/' ? path.join(base, 'index.html') : path.join(base, url.pathname);
        try { return await route.fulfill({ contentType: mimes[path.extname(file)] ?? 'application/octet-stream', body: await fs.readFile(file) }); }
        catch { return route.fulfill({ status: 404, body: '' }); }
      });
      const page = await context.newPage();
      page.on('pageerror', (e) => faults.push(e.message));
      page.setDefaultTimeout(7000);
      await page.goto(origin, { waitUntil: 'domcontentloaded' });
      const launcher = page.locator('.aai-top');
      if (phone) await launcher.tap(); else await launcher.click();
      await page.locator('.aai-panel').waitFor({ state: 'visible' });
      const chat = page.locator('.aai-panel');
      await chat.getByText('Online now').waitFor();
      await chat.getByText('Connected accounts').click();
      await chat.getByRole('button', { name: 'Disconnect Gmail' }).waitFor();
      await chat.getByRole('button', { name: 'Connect YouTube' }).waitFor();
      await chat.getByText('Language and voice').click();
      await chat.locator('.aai-lang').selectOption('fr');
      await chat.getByLabel('Voice conversation').check();
      await page.evaluate(() => window.controls.recognition.utter('Bonjour'));
      await chat.locator('.aai-bot').getByText('Bonjour !').waitFor();
      assert.equal(challenge.request[0].lang, 'fr');
      assert.deepEqual(await page.evaluate(() => window.controls.spoken), ['Bonjour !']);
      await chat.locator('.aai-close').click();
      await launcher.click();
      await chat.locator('textarea').fill('Browser diagnostics');
      await chat.locator('textarea').press('Enter');
      await chat.getByText('The assistant endpoint responded.').waitFor();
      await chat.locator('textarea').fill('Gmail Trash TEST');
      await chat.locator('textarea').press('Enter');
      await chat.getByRole('button', { name: 'Confirm action' }).waitFor();
      assert.equal(challenge.mark, 0);
      assert.equal(await chat.locator('.aai-results img').count(), 0);
      await chat.getByRole('button', { name: 'Confirm action' }).click();
      await chat.locator('.aai-bot').getByText('Moved one message to Trash.').waitFor();
      assert.equal(challenge.mark, 1);
      assert.equal(await page.evaluate(() => JSON.stringify(sessionStorage).includes('Gmail Trash TEST')), false);
      await chat.locator('textarea').fill('Navigation');
      await chat.locator('textarea').press('Enter');
      if (app) await page.locator('#travel.active').waitFor();
      else await page.waitForURL('**/company.html');
      assert.equal(challenge.request.at(-1).messages.some((m) => m.content.includes('Gmail Trash TEST')), false);
      assert.deepEqual(faults, []);
      console.log(`${app ? 'Pocket Hub mobile' : phone ? 'Website mobile' : 'Website laptop'} passed browser launch, French voice I/O, account status, diagnostics, guarded draft and navigation`);
      await context.close();
    }
  } finally { await browser.close(); }
})().catch((error) => { console.error(error); process.exitCode = 1; });
