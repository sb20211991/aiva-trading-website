/* Aiva AI "Stop ads" on phones: asked by text, tapped, right steps for the device, three languages, and an honest check.
   With REAL_DNS=on|off it uses the real network instead: Chrome's DNS is then AdGuard DNS (on) or the normal DNS (off).
   PW_DIR: node_modules with Playwright. CHROME: Chrome binary. SHOTS: optional folder. */
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { assistantAction } from '../../functions/_lib/assistant-actions.js';
const { chromium } = createRequire(`${process.env.PW_DIR}/`)('playwright');
const root = fileURLToPath(new URL('../../public/', import.meta.url)), real = process.env.REAL_DNS;
const mime = { '.html': 'text/html', '.js': 'application/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.webmanifest': 'application/json' };
const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  if (url.pathname === '/api/aiva-ai') {
    if (req.method === 'GET') { res.setHeader('Content-Type', 'application/json'); return res.end('{"enabled":true}'); }
    let raw = ''; for await (const c of req) raw += c;
    const out = await assistantAction(JSON.parse(raw).messages, { env: {}, lang: 'en', surface: 'app' }); // the real command router
    res.setHeader('Content-Type', 'text/event-stream');
    return res.end(out ? await out.text() : 'data: {"delta":"Here is how: [Stop ads](#stopads)"}\n\ndata: {"done":true}\n\n');
  }
  try { const f = path.join(root, url.pathname === '/' ? 'index.html' : decodeURIComponent(url.pathname)); res.setHeader('Content-Type', mime[path.extname(f)] || 'application/octet-stream'); res.end(await fs.readFile(f)); } catch { res.statusCode = 404; res.end('{}'); }
}).listen(0);
await new Promise((r) => server.once('listening', r));
const base = `http://localhost:${server.address().port}/`;
const UA = { ios: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Mobile/15E148 Safari/604.1', android: 'Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Mobile Safari/537.36' };
const browser = await chromium.launch({ executablePath: process.env.CHROME || undefined, headless: true });
const ok = (name) => console.log('STOP-ADS PASS', name);
try {
  for (const dev of ['ios', 'android']) {
    let ads = 'reachable';
    const errors = [], context = await browser.newContext({ viewport: { width: 390, height: 800 }, hasTouch: true, isMobile: true, userAgent: UA[dev], serviceWorkers: 'block' });
    await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: base });
    if (!real) await context.route((u) => u.hostname !== 'localhost', (r) => (ads === 'blocked' ? r.abort('namenotresolved') : r.fulfill({ body: '' })));
    const page = await context.newPage(); page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(base); await page.evaluate(() => window.AivaAI.open());
    const chat = page.locator('.aai-panel'), last = chat.locator('.aai-bot').last(), result = last.locator('.aai-ads-result');
    const say = async (t) => { await chat.locator('textarea').fill(t); await chat.locator('textarea').press('Enter'); };
    const check = async () => { await last.locator('.aai-ads-check').click(); await page.waitForFunction(() => { const r = [...document.querySelectorAll('.aai-ads-result')].at(-1); return r.dataset.state && !r.previousElementSibling.disabled; }, null, { timeout: 30000 }); return result.getAttribute('data-state'); };
    const shot = async (n) => { if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${dev}-${n}.png` }); };
    await say('Aiva can you remove the ads and advertise from my phone'); await last.locator('.aai-ads').waitFor();
    if (real) {
      const state = await check(); console.log(`STOP-ADS real network, AdGuard DNS ${real}: ${state} — ${await result.textContent()}`);
      assert.equal(state, real === 'on' ? 'yes' : 'no'); await context.close(); break;
    }
    await page.waitForTimeout(300); await shot('asked');
    assert.equal(await last.locator('.aai-ads-tabs [aria-pressed=true]').getAttribute('data-dev'), dev);
    assert.equal(await last.locator('.aai-ads-steps > li').count(), 4);
    if (dev === 'android') { await last.getByRole('button', { name: 'Copy the address' }).click(); await last.getByText('Copied').waitFor(); assert.equal(await page.evaluate(() => navigator.clipboard.readText()), 'dns.adguard-dns.com'); }
    else assert.equal(await last.locator('.aai-ads-open').getAttribute('href'), 'https://adguard-dns.io/en/public-dns.html');
    ok(`${dev}: asked in words, right steps`);
    assert.equal(await check(), 'no'); ads = 'blocked'; assert.equal(await check(), 'yes'); await result.scrollIntoViewIfNeeded(); await shot('blocked');
    ok(`${dev}: check says "not yet" before and "blocked" after`);
    const api = (u) => u.pathname === '/api/aiva-ai'; await context.route(api, (r) => r.abort()); assert.equal(await check(), 'off'); await context.unroute(api); ok(`${dev}: offline is never reported as blocked`);
    for (const [text, code] of [['أوقف الإعلانات على هاتفي', 'ar'], ['ڕیکلامەکان لابە لە مۆبایلەکەم', 'ckb']]) {
      await say(text); await page.waitForFunction((c) => [...document.querySelectorAll('.aai-ads')].at(-1)?.lang === c, code);
      await page.waitForTimeout(200); assert.equal(await last.locator('.aai-ads').getAttribute('dir'), 'rtl'); await shot(code);
      assert.ok(await page.evaluate(() => { const l = document.querySelector('.aai-log'); return l.scrollWidth <= l.clientWidth + 1; }), 'fits the phone in ' + code);
    }
    ok(`${dev}: Arabic and Kurdish`);
    await say('hello'); await last.locator('a.aai-stopads').click(); await last.locator('.aai-ads').waitFor(); ok(`${dev}: link in an AI answer opens it`);
    await chat.getByText('Device help', { exact: true }).click(); const n = await chat.locator('.aai-ads').count(); await chat.locator('.aai-ads-start').click(); await page.waitForFunction((k) => document.querySelectorAll('.aai-ads').length === k + 1, n); ok(`${dev}: Device help button`);
    assert.ok(await page.evaluate(() => document.querySelector('.aai-log').clientHeight > 350), 'room to read the steps'); await chat.locator('.aai-close').click(); assert.ok(await page.evaluate(() => !document.querySelector('.aai-root').classList.contains('aai-size-full')), 'window size restored'); ok(`${dev}: full screen while reading, then back`);
    assert.deepEqual(errors, []); await context.close();
  }
} finally { await browser.close(); server.close(); }
