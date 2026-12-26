/* Gmail clean-up on a phone-sized page: the real chat, planner and account endpoint, with Gmail and the store replaced by
   fixtures. Run with PW_DIR pointing to node_modules containing Playwright. CHROMIUM_PATH and SHOT_DIR are optional. */
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { assistantAction } from '../../functions/_lib/assistant-actions.js';
import { executeGmailAction, prepareGmailAction, validateGmailAction } from '../../functions/_lib/aiva-gmail.js';

const { chromium } = createRequire(`${process.env.PW_DIR}/`)('playwright');
const root = fileURLToPath(new URL('../../public/', import.meta.url));
const mimes = { '.html': 'text/html', '.js': 'application/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png' };
const from = (n) => (n < 130 ? 'SpareRoom <alerts@spareroom.co.uk>' : n < 170 ? 'Shop Offers <offers@shop.example.com>' : 'Friend <friend@example.com>');
const mail = Array.from({ length: 200 }, (_, n) => ({ id: 'm-' + n, from: from(n) }));
const moved = [], queries = [];
globalThis.fetch = async (input, options) => {
  const url = new URL(input);
  if (url.pathname.startsWith('/batch/')) {
    const ids = [...options.body.matchAll(/messages\/(m-\d+)\?/g)].map((m) => m[1]);
    return new Response(ids.map((id) => '--b\r\n\r\nHTTP/1.1 200 OK\r\n\r\n' + JSON.stringify({ payload: { headers: [{ name: 'From', value: from(+id.slice(2)) }] } }) + '\r\n').join('') + '--b--', { headers: { 'Content-Type': 'multipart/mixed; boundary=b' } });
  }
  if (url.pathname.endsWith('/batchModify')) { moved.push(JSON.parse(options.body)); return new Response(null, { status: 204 }); }
  if (url.pathname.endsWith('/messages')) {
    const q = url.searchParams.get('q'), max = +url.searchParams.get('maxResults');
    queries.push(q);
    const hits = mail.filter((m) => /in:inbox/.test(q) || /spareroom/.test(q) && /spareroom/.test(m.from) || /promotions/.test(q) && /offers/.test(m.from));
    return Response.json({ messages: hits.slice(0, max).map(({ id }) => ({ id })), ...(hits.length > max ? { nextPageToken: 'n' } : {}) });
  }
  if (url.pathname.endsWith('/labels/INBOX')) return Response.json({ messagesTotal: 200, messagesUnread: 41 });
  return Response.json({ labelIds: ['INBOX'], internalDate: '1796420000000', payload: { headers: [{ name: 'From', value: from(+url.pathname.split('m-')[1]) }, { name: 'Subject', value: 'New rooms near you' }] } });
};
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined });
try {
  const context = await browser.newContext({ viewport: { width: 390, height: 800 }, hasTouch: true, isMobile: true, serviceWorkers: 'block' });
  const page = await context.newPage(), plans = new Map(), tokens = { accessToken: 't', accountLabel: 'owner@example.com' };
  await context.route('**/*', async (route) => {
    const req = route.request(), url = new URL(req.url());
    if (url.pathname === '/api/aiva-ai') {
      if (req.method() === 'GET') return route.fulfill({ json: { enabled: true } });
      const reply = await assistantAction(req.postDataJSON().messages, { env: {}, lang: 'en', surface: 'app' });
      return route.fulfill({ contentType: 'text/event-stream', body: reply ? await reply.text() : 'data: {"delta":"NOT UNDERSTOOD"}\n\ndata: {"done":true}\n\n' });
    }
    if (url.pathname === '/api/aiva-accounts') {
      const b = req.postDataJSON();
      if (!b) return route.fulfill({ json: { providers: { gmail: { available: true, connected: true, accountLabel: 'owner@example.com' } } } });
      if (b.operation === 'confirm') return route.fulfill({ json: await executeGmailAction('t', plans.get(b.confirmationId)) });
      const { plan, summary, items } = await prepareGmailAction(tokens, b.action, validateGmailAction(b.action, b.args));
      if (!plan) return route.fulfill({ json: { summary, items } });
      const id = 'c' + plans.size;
      plans.set(id, plan);
      return route.fulfill({ json: { confirmation: { id, summary }, items } });
    }
    if (url.origin !== 'https://app.aivatrading.uk' || url.pathname.startsWith('/api/')) return route.abort();
    const file = path.join(root, url.pathname === '/' ? 'index.html' : url.pathname);
    try { return await route.fulfill({ contentType: mimes[path.extname(file)] || 'application/octet-stream', body: await fs.readFile(file) }); } catch { return route.fulfill({ status: 404 }); }
  });
  await page.goto('https://app.aivatrading.uk/', { waitUntil: 'domcontentloaded' });
  await page.locator('[class*=aai-launch],.aai-fab,button[aria-label*="Aiva AI"]').first().click();
  const chat = page.locator('.aai-panel'), last = chat.locator('.aai-bot').last();
  const say = async (text) => { await chat.locator('textarea').fill(text); await chat.locator('textarea').press('Enter'); };
  const shot = async (name) => { if (process.env.SHOT_DIR) await page.screenshot({ path: path.join(process.env.SHOT_DIR, name + '.png') }); };

  await say('Can you delete 100 emails from my final like spare room gmail');
  await last.getByText(/Move the newest 100 matching messages in owner@example\.com to Trash\?/).waitFor();
  assert.equal(moved.length, 0);
  await page.waitForTimeout(900);
  const seen = await last.getByRole('button', { name: 'Confirm action' }).evaluate((b) => { const r = b.getBoundingClientRect(), l = b.closest('.aai-log').getBoundingClientRect(); return r.top >= l.top && r.bottom <= l.bottom + 1; });
  assert.ok(seen, 'Confirm is on screen');
  await shot('1-delete-100');
  await last.getByRole('button', { name: 'Confirm action' }).click();
  await last.getByText('Gmail moved 100 messages to Trash.').waitFor();
  assert.equal(moved[0].ids.length, 100);
  assert.deepEqual(moved[0].addLabelIds, ['TRASH']);

  await say('Can you delete emails from my Gmail');
  await last.getByText(/Inbox: 200 emails/).waitFor();
  await say('You check the Gmail your self you have acces on my Gmail');
  await last.getByText(/Inbox: 200 emails/).waitFor();
  await last.getByText('130 emails · spareroom.co.uk').waitFor();
  await page.waitForTimeout(900);
  await shot('2-check-yourself');
  await last.getByRole('button', { name: 'Move emails from spareroom.co.uk to Trash' }).click();
  await last.getByText(/Move 130 matching messages/).waitFor();
  assert.equal(moved.length, 1);
  await last.getByRole('button', { name: 'Cancel' }).click();
  assert.equal(moved.length, 1);

  await say('How many Gmail and how many adverts are on my Gmail');
  await last.getByText(/Adverts: 40/).waitFor();
  await last.getByRole('button', { name: 'Move promotional emails to Trash' }).click();
  await last.getByText(/Move 40 matching messages/).waitFor();
  assert.equal(moved.length, 1);

  await say('Can you delete emails from my Gmail');
  await last.getByText(/Inbox: 200 emails/).waitFor();
  await say('spare room');
  await last.getByText(/Move 130 matching messages/).waitFor();
  const width = await page.evaluate(() => [document.documentElement.scrollWidth, innerWidth, document.querySelector('.aai-panel').getBoundingClientRect().right]);
  assert.ok(width[2] <= width[1] + 1, 'panel fits the phone: ' + width);
  console.log('Gmail clean-up in the app passed', width.join(' '));
} finally { await browser.close(); }
