/* Run against a locally served pocket-hub/public. No seller or payment API is called.
   PW_DIR=<node_modules> node test/e2e/transport-tickets.mjs http://127.0.0.1:8766 */
import { createRequire } from 'node:module';
import assert from 'node:assert/strict';
const require = createRequire(process.env.PW_DIR ? process.env.PW_DIR + '/' : import.meta.url);
const { chromium } = require('playwright');
const base = new URL(process.argv[2]).origin;
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM || undefined, args: ['--disable-gpu'] });
try {
  const page = await browser.newPage({ serviceWorkers: 'block', viewport: { width: 375, height: 812 } });
  page.setDefaultTimeout(5000);
  const errors = [], requests = [];
  const $ = selector => page.locator(selector);
  const select = mode => $('.asu-bar [data-asu="' + mode + '"]').click();
  const visible = selector => $(selector).first().waitFor({ state: 'visible' });
  const fits = async () => assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
  const trip = (id, depart, minutes, operator, transfers = 0) => ({
    id, minutes, transfers, departs: '2030-01-10T' + depart + ':00Z', legs: [
      { kind: 'train', from: 'London', to: 'Gravesend', departure: depart, arrival: '15:45', operator }
    ]
  });
  const journeys = [trip('first', '11:00', 91, 'A'), trip('next', '12:30', 42, 'B', 1), trip('last', '14:00', 60, 'A')];
  const prices = [
    { itineraryId: 'first', amount: 31.5, currency: 'GBP', refundable: true },
    { itineraryId: 'next', amount: 12.2, currency: 'GBP', payment: { sessionId: 'test', methods: ['card'] } }
  ];
  let seller = {}, sailings = [], failure = false, fares = [], rail = journeys;
  page.on('pageerror', error => errors.push(error.message));
  await page.route('**/*', route => {
    const url = new URL(route.request().url()), path = url.pathname;
    if (url.origin !== base) return route.abort();
    if (!path.startsWith('/api/')) return route.continue();
    requests.push(url);
    const send = json => route.fulfill({ json });
    if (path.endsWith('/ferry-options')) return send(seller);
    if (path.endsWith('/place')) return send({ lat: url.searchParams.get('q') === 'Dover' ? 51.1 : 50.9, lon: 1.4 });
    if (path.endsWith('/emergency/plan')) return send({ itineraries: [
      { ...journeys[0], modes: ['train'] },
      { minutes: 100, transfers: 0, modes: ['ferry'], legs: [
        { kind: 'ferry', from: 'Helsinki', to: 'Tallinn', departure: '01:00', arrival: '02:40',
          departs: '2030-01-10T23:00:00Z', tzFrom: 'Europe/Helsinki' }
      ] }
    ] });
    if (path.endsWith('/sailings')) return failure ? route.fulfill({ status: 503, json: {} }) : send({ routes: sailings });
    if (path.endsWith('/rail/stations')) {
      const query = url.searchParams.get('q');
      if (query === 'London') return send({ stations: [{ name: 'London Charing Cross', country: 'GB', kind: 'station', lat: 51.508, lon: -0.125 }] });
      return send({ stations: [{ name: query, lat: 51, lon: 0.1 }] });
    }
    if (path.endsWith('/rail/search')) return failure ? route.fulfill({ status: 503, json: {} }) :
      send({ itineraries: rail, sales: { available: fares.length > 0, fares } });
    return route.fulfill({ status: 503, json: { error: 'offline' } });
  });
  await page.goto(base + '/?tickets=ferries#travel');
  await visible('#ferryFrom');
  assert.ok(!await $('#asForm').isVisible());
  assert.equal(await $('#ferryFrom').inputValue(), '');
  assert.ok(await $('#ferrySeller a[href$="/routes.htm"]').isVisible());
  await $('#ferryOut').fill('2030-01-10');
  await $('#ferryTrip').selectOption('return');
  await $('#ferryBack').fill('2030-01-12');
  await $('[data-pair="0"]').click();
  await visible('#ferryResults .tk-leg:nth-child(2) a');
  assert.ok(await $('#ferrySeller a[href$="/dover_calais_ferry.htm"]').isVisible());
  const queries = requests.filter(u => u.pathname.endsWith('/sailings'));
  assert.equal(queries.length, 2);
  assert.equal(queries.find(u => u.searchParams.get('day') === '2030-01-12').searchParams.get('from'), '50.9,1.4');
  await $('#ferrySwap').click();
  assert.ok(await $('#ferrySeller a[href$="/calais_dover_ferry.htm"]').isVisible());
  assert.equal(await $('.tk-leg').count(), 0);
  await $('#ferryTrip').selectOption('single');
  sailings = journeys.map((it, i) => ({
    minutes: it.minutes, fare: prices[i], source: 'Timetable', steps: [{
      from: 'Calais', to: 'Dover', operator: it.legs[0].operator, departs: it.legs[0].departure,
      arrives: '16:55', start: it.departs, line: '<img src=x onerror=alert(1)>'
    }]
  }));
  await $('#ferryForm [type="submit"]').click();
  await visible('.tk-crossing');
  assert.match(await $('.tk-crossing').first().innerText(), /£12.20/);
  assert.equal(await $('.tk-crossing img').count(), 0);
  await $('#ferryResults [name="operator"]').selectOption('A');
  assert.equal(await $('.tk-crossing').count(), 2);
  await $('#ferryResults [name="window"]').selectOption('2');
  assert.equal(await $('.tk-crossing').count(), 1);
  await $('#ferryResults [data-reset]').click();
  await $('#ferryResults [name="budget"]').fill('15');
  assert.equal(await $('.tk-crossing').count(), 1);
  await fits();
  failure = true;
  await $('[data-date="2030-01-11"]').click();
  await visible('.tk-times a');
  assert.equal(await $('#ferryOut').inputValue(), '2030-01-11');
  assert.ok(await $('.tk-times a[href$="calais_dover_ferry.htm"]').isVisible());
  await select('flights');
  await visible('#asFrom');
  assert.notEqual(await $('#asFrom').inputValue(), 'Calais');
  await select('trains');
  const from = $('#railTrainFrom'), to = $('#railTrainTo');
  const firstMatch = $('#railTrainSuggest [data-rail-pick]').first();
  const lookup = async (start, end) => {
    const req = page.waitForRequest('**/api/rail/search?*');
    await $('#railTrainGo').click();
    const params = new URL((await req).url()).searchParams;
    assert.equal(params.get('fromName'), start);
    assert.equal(params.get('toName'), end);
    await visible('#railTrainMsg.err');
  };
  await from.fill('Londres');
  await visible('#railTrainSuggest [data-rail-pick]');
  assert.match(await firstMatch.textContent(), /London.*Londres.*United Kingdom.*City/s);
  await from.press('ArrowDown');
  await $('#railTrainSuggest').getByText('London Charing Cross').waitFor();
  assert.equal(await firstMatch.getAttribute('aria-selected'), 'true');
  await from.press('Enter');
  assert.equal(await from.inputValue(), 'London');
  await to.fill('París, Francia');
  await visible('#railTrainSuggest [data-rail-pick]');
  assert.match(await firstMatch.textContent(), /Paris.*France.*City/s);
  assert.ok(await $('#railTrainSuggest').getByText('Paris Gare du Nord').isVisible());
  await fits();
  await firstMatch.click();
  await lookup('London St Pancras International', 'Paris Gare du Nord');
  assert.ok(await $('#railTrainSeller a[href$="london-to-paris"]').isVisible());
  await $('#railTrainForm [data-rail-swap]').click();
  await lookup('Paris Gare du Nord', 'London St Pancras International');
  await from.fill('لەندەن');
  await to.fill('باريس');
  await lookup('London St Pancras International', 'Paris Gare du Nord');
  await to.fill('Pairs');
  await visible('#railTrainSuggest [data-rail-pick]');
  assert.match(await firstMatch.textContent(), /Paris.*Did you mean/s);
  await to.press('Escape');
  assert.equal(await to.getAttribute('aria-expanded'), 'false');
  await to.fill('Parigi');
  await $('#railTrainSuggest').getByText('Paris Gare de Lyon').click();
  await lookup('London St Pancras International', 'Paris Gare de Lyon');
  await $('[data-rail-example="0"]').click();
  await visible('#railTrainMsg.err');
  assert.equal(await to.inputValue(), 'Paris');
  await to.fill('Roma Termini');
  await $('#railTrainSuggest').getByText('Roma Termini').waitFor();
  assert.ok(requests.some(u => u.searchParams.get('q') === 'Roma Termini'));
  await $('#railTrainFrom').fill('London');
  await $('#railTrainTo').fill('Gravesend');
  await $('#railTrainWhen').selectOption('arrive');
  await $('#railTrainGo').click();
  await visible('#railTrainMsg.err');
  assert.ok(await $('#railTrainSeller a[href$="london-to-gravesend"]').isVisible());
  failure = false;
  await $('#railTrainGo').click();
  await visible('[data-rail-trip="0"]');
  assert.ok(requests.some(u => u.searchParams.get('arriveBy') === '1'));
  await $('[data-rail-trip="0"]').click();
  await visible('#railTrainCheckout a[href$="london-to-gravesend"]');
  assert.equal(await $('#railTrainCheckout [data-rail-pay]').count(), 0);
  fares = prices;
  await $('#railTrainGo').click();
  await visible('#railTrainResults .rail-price');
  assert.equal(await $('[data-rail-trip]').first().getAttribute('data-rail-trip'), '1');
  await $('[data-rail-trip="1"]').click();
  await visible('#railTrainCheckout [data-rail-pay]');
  assert.match(await $('#railTrainCheckout .rail-total').innerText(), /12.20/);
  await $('#railTrainResults [name="refund"]').check();
  assert.equal(await $('[data-rail-trip]').count(), 1);
  fares = [prices[0], { ...prices[1], currency: 'EUR' }];
  await $('#railTrainGo').click();
  await visible('#railTrainResults [name="currency"]');
  assert.equal(await $('.rail-badge.cheap').count(), 0);
  assert.equal(await $('#railTrainResults [value="price"][disabled]').count(), 1);
  await fits();
  await select('trams');
  await $('#railTramFrom').fill('Manchester');
  await visible('#railTramSeller a[href^="https://tfgm.com/"]');
  await $('#railTramTo').fill('Salford');
  rail = [];
  await $('#railTramGo').click();
  await visible('#railTramResults .empty');
  await $('#railTramSeller select').selectOption('Edinburgh');
  await visible('#railTramSeller a[href^="https://tickets.edinburghtrams.com/"]');
  await fits();
  for (const preference of ['depart', 'arrive']) {
    await select('journeys');
    await $('#asPlanFrom').fill('London');
    await $('#asPlanTo').fill('Gravesend');
    await $('#asPlanDate').fill(preference === 'depart' ? '2030-01-10' : '2030-01-12');
    await $('#asPlanTime').fill('09:00');
    await $('#asPlanWhen').selectOption(preference);
    await $('#asPlanGo').click();
    await visible('[data-aiva-rail="train"]');
    await $('#asPlanOut [data-ticket-tab="ferries"]').click();
    await visible('#ferryOut');
    assert.equal(await $('#ferryOut').inputValue(), '2030-01-11');
    await select('journeys');
    await $('#asPlanWhen').selectOption(preference === 'arrive' ? 'depart' : 'arrive');
    const request = page.waitForRequest('**/api/rail/search?*');
    await $('[data-aiva-rail="train"]').click();
    assert.equal(new URL((await request).url()).searchParams.get('arriveBy'), preference === 'arrive' ? '1' : null);
    assert.equal(await $('#railTrainWhen').inputValue(), preference);
    await visible('#railTrainResults .empty');
  }
  for (const category of ['trains', 'trams']) {
    await page.goto(base + '/?tickets=' + category + '#travel');
    await visible('.asu-bar [data-asu="' + category + '"][aria-selected="true"]');
  }
  seller = { affiliate: 'https://www.directferries.co.uk/?affiliate=fixture', widget: 'https://www.directferries.co.uk/widget' };
  await page.setViewportSize({ width: 1280, height: 840 });
  await page.goto(base + '/?tickets=ferries#travel');
  await visible('#ferryShowWidget');
  assert.equal(await $('#ferryWidget iframe').count(), 0);
  await visible('#ferrySeller a[rel~="sponsored"]');
  await $('#ferryShowWidget').click();
  await visible('#ferryWidget iframe');
  await $('#ferryShowWidget').click();
  assert.equal(await $('#ferryWidget iframe').count(), 0);
  await fits();
  assert.deepEqual(errors, []);
  assert.ok(!requests.some(u => u.pathname.endsWith('/order')));
  console.log('Transport ticket tests passed on phone and desktop layouts');
} finally { await browser.close(); }
