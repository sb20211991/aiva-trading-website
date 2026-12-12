/* Cancel and refund in Aiva Ferry and Aiva Train. Runs against a locally served pocket-hub/public with every API
   reply mocked: no seller, distributor or payment service is called.
   PW_DIR=<node_modules> node test/e2e/ticket-refunds.mjs http://127.0.0.1:8766 [screenshot-dir] */
import { createRequire } from 'node:module';
import assert from 'node:assert/strict';
const require = createRequire(process.env.PW_DIR ? process.env.PW_DIR + '/' : import.meta.url);
const { chromium } = require('playwright');
const base = new URL(process.argv[2]).origin;
const shots = process.argv[3] || '';
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM || undefined, args: ['--disable-gpu'] });
try {
  const page = await browser.newPage({ serviceWorkers: 'block', viewport: { width: 375, height: 812 } });
  page.setDefaultTimeout(5000);
  const errors = [], orders = [];
  const $ = selector => page.locator(selector);
  const visible = selector => $(selector).first().waitFor({ state: 'visible' });
  const fits = async () => assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
  const snap = async name => { if (shots) await page.screenshot({ path: `${shots}/${name}.png`, fullPage: false }); };
  page.on('pageerror', error => errors.push(error.message));
  const quotes = {
    ord_1: { orderId: 'ord_1', refundable: true, amount: 76.5, fee: 10, currency: 'GBP', quoteId: 'rq_1', provider: 'Test rail distributor',
      conditions: 'Refundable until departure, less a £10 fee.', expires: '2030-01-10T08:00:00Z' },
    ord_2: { orderId: 'ord_2', refundable: false, conditions: 'Advance tickets are non-refundable.' }
  };
  await page.route('**/*', route => {
    const url = new URL(route.request().url()), path = url.pathname;
    if (url.origin !== base) return route.abort();
    if (!path.startsWith('/api/')) return route.continue();
    if (path === '/api/rail/order') {
      const body = route.request().postDataJSON();
      orders.push(body);
      if (body.action === 'refundQuote') return route.fulfill({ json: quotes[body.orderId] });
      if (body.action === 'refund') return route.fulfill({ json: { orderId: body.orderId, status: 'REFUNDED', amount: 76.5, currency: 'GBP', reference: 'RF-9' } });
    }
    if (path.endsWith('/ferry-options')) return route.fulfill({ json: {} });
    return route.fulfill({ status: 503, json: { error: 'offline' } });
  });

  // ---- Aiva Ferry: the refund option is visible straight away and opens Direct Ferries' Manage booking.
  await page.goto(base + '/?tickets=ferries#travel');
  await visible('#ferryRefund');
  assert.ok(await $('#ferryRefundOpen').isVisible());
  assert.ok(!await $('#ferryRefundBody').isVisible());
  await $('#ferryRefundOpen').click();
  await visible('#ferryRefundBody');
  assert.equal(await $('#ferryRefundOpen').getAttribute('aria-expanded'), 'true');
  const manage = $('#ferryRefundBody a[href="https://www.directferries.co.uk/myaccount.htm"]');
  assert.ok(await manage.isVisible());
  assert.equal(await manage.getAttribute('target'), '_blank');
  assert.match(await $('#ferryRefundBody').innerText(), /DFP/);
  await fits();
  await $('#ferryRefund').scrollIntoViewIfNeeded();
  await snap('ferry-refund-phone');
  await $('#ferryRefundOpen').click();
  assert.ok(!await $('#ferryRefundBody').isVisible());

  // ---- Aiva Train: tickets bought in Aiva are refunded on the ticket, quote first.
  const ticket = (orderId, over = {}) => ({ mode: 'train', orderId, pnr: 'PNR' + orderId.slice(-1), status: 'CONFIRMED', operator: 'Eurostar',
    from: 'London St Pancras', to: 'Paris Nord', depart: '2030-01-10T09:01:00Z', arrive: '2030-01-10T12:20:00Z',
    fare: { amount: 86.5, currency: 'GBP' }, ticket: { barcode: 'BC-' + orderId, qrPayload: 'BC-' + orderId },
    refundToken: 'token-' + orderId, email: 'ada@example.com', ...over });
  await page.evaluate(list => localStorage.setItem('aiva-rail-tickets-v1', JSON.stringify(list)),
    [ticket('ord_1'), ticket('ord_2'), ticket('ord_3', { refundToken: undefined })]);
  await page.goto(base + '/?tickets=trains#travel');
  await visible('#railTrainTickets [data-rail-refund="ord_1"]');
  assert.equal(await $('#railTrainTickets .rail-ticket').count(), 3);
  assert.equal(await $('#railTrainTickets .qr svg').count(), 3);
  // A ticket without this device's refund token goes to Aiva support, never to a refund button.
  assert.equal(await $('[data-rail-refund="ord_3"]').count(), 0);
  assert.match(await $('#railTrainTickets .rail-ticket').nth(2).innerText(), /contact Aiva/);

  // The card explains in-app and seller refunds.
  await $('#railTrainRefund .tk-refund-open').click();
  await visible('#railTrainRefundBody');
  const help = await $('#railTrainRefundBody').innerText();
  assert.match(help, /Bought in Aiva/); assert.match(help, /Trainline/); assert.match(help, /original retailer/);
  assert.ok(await $('#railTrainRefundBody a[href^="https://www.nationalrail.co.uk/"]').isVisible());
  await fits();
  await $('#railTrainRefund').scrollIntoViewIfNeeded();
  await snap('train-refund-help-phone');
  await $('[data-rail-show-tickets]').click();

  // Step 1: the quote. Nothing is cancelled until the traveller confirms.
  await $('[data-rail-refund="ord_1"]').click();
  await visible('[data-rail-refund-confirm="ord_1"]');
  const panel = $('.rail-ticket').first().locator('.rail-refund');
  assert.match(await panel.innerText(), /You get back £76\.50/);
  assert.match(await panel.innerText(), /fee £10\.00/);
  assert.match(await panel.innerText(), /cannot be used after that/);
  assert.deepEqual(orders.map(o => o.action), ['refundQuote']);
  assert.deepEqual(orders[0], { action: 'refundQuote', orderId: 'ord_1', email: 'ada@example.com', token: 'token-ord_1' });
  await fits();
  await $('.rail-ticket').first().scrollIntoViewIfNeeded();
  await snap('train-refund-quote-phone');
  // Keep my ticket: nothing changes.
  await $('[data-rail-refund-keep]').click();
  assert.ok(!await panel.isVisible());
  assert.deepEqual(orders.map(o => o.action), ['refundQuote']);

  // A non-refundable fare says so and changes nothing.
  await $('[data-rail-refund="ord_2"]').click();
  await page.getByText('This ticket cannot be refunded under its fare conditions.').waitFor();
  assert.equal(await $('[data-rail-refund-confirm="ord_2"]').count(), 0);

  // Step 2: confirm. The ticket is cancelled, its barcode removed, and the refund saved on the device.
  await $('[data-rail-refund="ord_1"]').click();
  await $('[data-rail-refund-confirm="ord_1"]').click();
  await page.getByText('Ticket cancelled · £76.50 refunded').waitFor();
  const last = orders.at(-1);
  assert.deepEqual(last, { action: 'refund', orderId: 'ord_1', email: 'ada@example.com', token: 'token-ord_1', quoteId: 'rq_1' });
  assert.equal(orders.filter(o => o.action === 'refund').length, 1);
  assert.equal(await $('[data-rail-refund="ord_1"]').count(), 0);
  assert.equal(await $('#railTrainTickets .qr svg').count(), 2);
  assert.match(await $('#railTrainMsg').innerText(), /Refund confirmed: £76\.50/);
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('aiva-rail-tickets-v1')));
  assert.equal(saved.find(t => t.orderId === 'ord_1').refund.status, 'REFUNDED');
  assert.equal(saved.find(t => t.orderId === 'ord_2').refund, undefined);
  await fits();
  await $('.rail-ticket').first().scrollIntoViewIfNeeded();
  await snap('train-refunded-phone');

  // Desktop layout.
  await page.setViewportSize({ width: 1280, height: 840 });
  await page.goto(base + '/?tickets=ferries#travel');
  await $('#ferryRefundOpen').click();
  await visible('#ferryRefundBody');
  await fits();
  await $('#ferryRefund').scrollIntoViewIfNeeded();
  await snap('ferry-refund-desktop');
  assert.deepEqual(errors, []);
  console.log('Ticket refund tests passed on phone and desktop layouts');
} finally { await browser.close(); }
