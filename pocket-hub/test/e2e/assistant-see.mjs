/* Photos, video and the camera in Chromium, on the app and the website, with a synthetic camera and fixture services.
   Run with PW_DIR pointing to node_modules containing Playwright. SHOTS (a folder) also saves screenshots. */
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
const { chromium } = createRequire(`${process.env.PW_DIR}/`)('playwright');
const root = fileURLToPath(new URL('../../../', import.meta.url));
const mimes = { '.html': 'text/html', '.js': 'application/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml' };
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined, args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--autoplay-policy=no-user-gesture-required'] });
async function run(app) {
  const origin = app ? 'https://app.aivatrading.uk' : 'https://aivatrading.uk', asks = [], faults = [];
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, serviceWorkers: 'block', permissions: ['camera', 'microphone'] });
  await context.route('**/*', async (route) => {
    const req = route.request(), url = new URL(req.url());
    if (req.url().startsWith('blob:') || req.url().startsWith('data:')) return route.continue();
    if (url.origin !== origin) return route.fulfill({ status: 204 });
    if (/-stt$/.test(url.pathname)) return route.fulfill({ json: req.method() === 'GET' ? { available: true, languages: ['en'] } : { text: '', language: 'en' } });
    if (/-tts$/.test(url.pathname)) return route.fulfill({ status: 502, json: { voices: ['en'], live: [] } });
    if (url.pathname === '/api/aiva-ai') {
      if (req.method() === 'GET') return route.fulfill({ json: { enabled: true } });
      asks.push(req.postDataJSON());
      return route.fulfill({ contentType: 'text/event-stream', body: 'data: {"delta":"This is a test picture."}\n\ndata: {"sources":[{"title":"Kettle","url":"https://en.wikipedia.org/wiki/Kettle","from":"Wikipedia"},{"title":"bad","url":"javascript:alert(1)"}]}\n\ndata: {"done":true}\n\n' });
    }
    try { return await route.fulfill({ contentType: mimes[path.extname(url.pathname)] ?? 'text/html', body: await fs.readFile(path.join(app ? path.join(root, 'pocket-hub/public') : root, url.pathname === '/' ? 'index.html' : url.pathname)) }); }
    catch { return route.fulfill({ status: 404, body: '' }); }
  });
  const page = await context.newPage(); page.on('pageerror', (e) => faults.push(e.message)); page.setDefaultTimeout(12000);
  const shot = async (n) => { if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${app ? 'app' : 'web'}-${n}.png` }); };
  const until = async (f, what) => { for (let i = 0; i < 240; i++) { if (await f()) return; await new Promise((r) => setTimeout(r, 50)); } assert.fail('timed out: ' + what); };
  await page.goto(origin + (app ? '/assistant.html' : '/'), { waitUntil: 'domcontentloaded' });
  if (!app) await page.locator('.aai-top, .aai-launch').first().click();
  const add = page.locator('.avs-add'), send = page.locator('.aai-send'), menu = page.locator('.avs-menu'), idle = () => until(() => page.evaluate(() => !document.querySelector('.avs-add').disabled), 'reply finished');
  await add.waitFor(); await page.waitForFunction(() => window.AivaLive);
  // A real picture file, large, made in the page.
  const png = Buffer.from((await page.evaluate(() => { const c = document.createElement('canvas'); c.width = 3000; c.height = 2000; const g = c.getContext('2d'); g.fillStyle = '#2a7'; g.fillRect(0, 0, 3000, 2000); g.fillStyle = '#fff'; g.font = '300px serif'; g.fillText('KETTLE', 800, 1100); return c.toDataURL('image/png'); })).split(',')[1], 'base64');
  await add.click(); await menu.getByText('Upload photo or video').waitFor(); await menu.getByText('Show Aiva live').waitFor(); await shot('menu');
  await page.keyboard.press('Escape'); assert.ok(await menu.isHidden()); assert.ok(await send.isDisabled());
  await page.locator('.avs-file').setInputFiles([{ name: 'a.png', mimeType: 'image/png', buffer: png }, { name: 'b.png', mimeType: 'image/png', buffer: png }]);
  await until(async () => await page.locator('.avs-thumb').count() === 2, 'two pictures'); await until(() => send.isEnabled(), 'can send');
  await page.locator('.avs-thumb button').first().click(); assert.equal(await page.locator('.avs-thumb').count(), 1); await shot('ready');
  await send.click(); await until(() => asks.length === 1, 'asked');
  const seen = asks[0].seen; assert.equal(asks[0].messages.at(-1).content, 'What is this?'); assert.equal(seen.kind, 'photo'); assert.equal(seen.back, 0); assert.match(seen.images[0], /^data:image\/jpeg;base64,/);
  assert.ok(Buffer.byteLength(seen.images[0]) < 300000, 'made smaller'); await page.locator('.avs-sent img').waitFor(); await page.locator('.aai-sources a').waitFor();
  assert.equal(await page.locator('.aai-sources a').count(), 1, 'only web links'); await idle(); await shot('answer');
  assert.ok(!(await page.evaluate(() => JSON.stringify(sessionStorage) + JSON.stringify(localStorage))).includes('data:image'), 'pictures are never stored');
  await page.locator('.aai-form textarea').fill('What colour is it?'); await send.click(); await until(() => asks.length === 2, 'follow-up'); assert.equal(asks[1].seen.back, 2, 'the picture is remembered'); await idle();
  // Camera photo.
  await add.click(); await menu.getByText('Take a photo').click(); await page.waitForFunction(() => document.querySelector('.avs-cam video')?.videoWidth > 0); await page.getByText('Press the white button').waitFor(); await shot('camera');
  await page.locator('.avs-cam .snap').click(); assert.equal(await page.locator('.avs-cam').count(), 0); assert.equal(await page.locator('.avs-thumb').count(), 1);
  await page.locator('.aai-form textarea').fill('Read this'); await send.click(); await until(() => asks.length === 3, 'camera photo'); assert.equal(asks[2].messages.at(-1).content, 'Read this'); assert.equal(asks[2].seen.back, 0); await idle();
  // Camera recording, then a video file.
  await add.click(); await menu.getByText('Record a video').click(); await page.waitForFunction(() => document.querySelector('.avs-cam video')?.videoWidth > 0); await page.getByText('Press the red button').waitFor(); await shot('film');
  await page.locator('.avs-cam .rec').click(); await page.waitForTimeout(3300); await page.locator('.avs-cam .rec').click(); await send.click(); await until(() => asks.length === 4, 'recording'); assert.equal(asks[3].seen.kind, 'video'); assert.ok(asks[3].seen.images.length >= 3); await idle();
  const webm = Buffer.from(await page.evaluate(async () => { const s = await navigator.mediaDevices.getUserMedia({ video: true }), r = new MediaRecorder(s), parts = []; r.ondataavailable = (e) => parts.push(e.data); r.start(); await new Promise((k) => setTimeout(k, 3200)); await new Promise((k) => { r.onstop = k; r.stop(); }); s.getTracks().forEach((t) => t.stop()); return Array.from(new Uint8Array(await new Blob(parts).arrayBuffer())); }));
  await page.locator('.avs-file').setInputFiles({ name: 'v.webm', mimeType: 'video/webm', buffer: webm }); await page.locator('.avs-thumb i').waitFor(); await until(() => send.isEnabled(), 'video ready'); await send.click();
  await until(() => asks.length === 5, 'video'); assert.equal(asks[4].seen.kind, 'video'); assert.ok(asks[4].seen.images.length >= 4); assert.ok(new Set(asks[4].seen.images).size >= 3, 'different moments'); await idle();
  // Something that is not a picture.
  await page.locator('.avs-file').setInputFiles({ name: 'x.pdf', mimeType: 'application/pdf', buffer: Buffer.from('x') }); await page.getByText('photos and videos only').first().waitFor(); assert.equal(await page.locator('.avs-thumb').count(), 0);
  // Live Voice camera, by typed question.
  await page.locator('.aai-live-btn').click(); await page.locator('.avl [data-a=see]').click(); await page.waitForFunction(() => document.querySelector('.avs-view video')?.videoWidth > 0); await page.waitForTimeout(3300); await shot('live');
  await page.locator('.avl [data-a=type]').click(); await page.locator('.avl-type input').fill('What am I holding?'); await page.keyboard.press('Enter'); await until(() => asks.length === 6, 'live camera'); assert.equal(asks[5].seen.kind, 'camera'); assert.ok(asks[5].seen.images.length >= 2 && asks[5].voice);
  await page.locator('.avl .aai-sources a').waitFor(); assert.equal(await page.locator('.avl .aai-sources a').count(), 1, 'links are shown during a voice conversation');
  await page.locator('.avl [data-a=see]').click(); assert.equal(await page.locator('.avs-view').count(), 0); await page.locator('.avl [data-a=end]').click(); await idle();
  // One press: a conversation with the camera already on, on a browser that never answers play().
  await page.evaluate(() => { HTMLVideoElement.prototype.play = function () { return new Promise(() => {}); }; });
  await add.click(); await menu.getByText('Show Aiva live').click(); await page.locator('.avl.seeing').waitFor(); await page.getByText('Aiva can see your camera').waitFor(); assert.ok(await page.evaluate(() => document.querySelector('.avs-view video').videoWidth > 0));
  await page.locator('.avl [data-a=end]').click(); await idle();
  // Typed goodbye.
  await page.locator('.aai-form textarea').fill('Bye Aiva'); await send.click(); await until(() => page.evaluate(() => !document.querySelector('.aai-root.aai-open')), 'closed by a typed goodbye'); assert.equal(asks.length, 6);
  assert.deepEqual(faults, []); await context.close(); console.log((app ? 'App' : 'Website') + ': photos, video and camera: passed');
}
try { const r = await Promise.allSettled([run(true), run(false)]); r.filter((x) => x.reason).forEach((x) => console.error('FAILED', x.reason.stack)); process.exitCode = r.some((x) => x.reason) ? 1 : 0; } finally { await browser.close(); }
