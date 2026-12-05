import assert from 'node:assert/strict';
import { assistantAction } from '../functions/_lib/assistant-actions.js';

const streamEvents = async (res) => (await res.text()).trim().split('\n\n').map((event) => JSON.parse(event.slice(6)));
function run(text, context = {}) {
  return assistantAction([{role: 'user', content: text}], { env: {}, surface: 'app', lang: 'en', ...context });
}

assert.deepEqual((await streamEvents(await run('Open Aiva Maps')))[0], { action: { type: 'navigate', target: 'maps' } });
assert.deepEqual((await streamEvents(await run('Open Aiva Maps', { surface: 'website' })))[0],
  { action: { type: 'navigate', target: 'https://app.aivatrading.uk/#maps' } });
assert.deepEqual((await streamEvents(await run('Ouvre la boutique', { surface: 'website', lang: 'fr' })))[0],
  { action: { type: 'navigate', target: '/shop.html' } });
assert.equal((await streamEvents(await run('افتح الخرائط', { lang: 'ar' })))[0].action.target, 'maps');
assert.deepEqual((await streamEvents(await run('Test my microphone')))[0], { action: { type: 'diagnose' } });
assert.equal(await run('Do not open Maps'), null);
assert.equal(await run('Move emails from newsletter@example.com to a label'), null);
const trash = (await streamEvents(await run('Move emails from newsletter@example.com to Trash')))[0].action;
assert.deepEqual(trash, { type: 'external', action: 'gmail.trash', args: { query: 'from:newsletter@example.com' } });
const send = (await streamEvents(await run('Send email to person@example.com subject: Meeting\nbody: Confirming 10 am.')))[0].action;
assert.deepEqual(send.args, { to: 'person@example.com', subject: 'Meeting', body: 'Confirming 10 am.' });
const dictated = (await streamEvents(await run('Send an email to person at example dot com subject Meeting body Confirming 10 am.')))[0].action;
assert.deepEqual(dictated.args, send.args);
assert.equal(await run('Abra Gmail', { lang: 'es', env: { AI: { run: async () => ({ response: { kind: 'external', action: 'gmail.trash', args: { query: 'all' } } }) } } }), null);
const localized = await run('Emmène-moi à la carte', { lang: 'fr', env: { AI: { run: async () => ({ response: '{"kind":"navigate","target":"maps"}' }) } } });
assert.equal((await streamEvents(localized))[0].action.target, 'maps');

const calls = [];
const fetcher = async (url, init) => {
  calls.push(url);
  if (url.pathname === '/api/hub-translate') {
    assert.equal(url.hostname, 'app.aivatrading.uk');
    assert.deepEqual(JSON.parse(init.body), { text: 'Good morning', target: 'fr', source: 'auto' });
    return Response.json({ translation: 'Bonjour' });
  }
  if (url.pathname === '/api/travel/place') {
    assert.equal(url.hostname, 'app.aivatrading.uk');
    return Response.json({ code: url.searchParams.get('q'), lat: 51.5, lon: -0.1, label: 'London' });
  }
  if (url.pathname === '/api/travel/flights') {
    assert.equal(url.searchParams.get('from'), 'LHR');
    assert.equal(url.searchParams.get('to'), 'JFK');
    assert.equal(url.searchParams.get('depart'), '2027-03-15');
    return Response.json({ offers: [{ airline: 'Test airline', price: 200, currency: 'GBP' }] });
  }
  if (url.pathname === '/api/travel/hotels') {
    assert.equal(url.searchParams.get('lat'), '51.5');
    assert.equal(url.searchParams.get('checkin'), '2027-03-15');
    return Response.json({ priced: true, hotels: [{ name: 'Hotel', price: { total: 150, currency: 'GBP' } }] });
  }
  if (url.pathname === '/data/aiva-products.json') {
    assert.equal(url.hostname, 'aivatrading.uk');
    return Response.json({ currency: 'GBP', products: [{ name: 'Portable charger', pricePence: 1999 }, { name: 'Hidden charger', hidden: true }] });
  }
  throw Error('Unexpected request');
};
assert.equal((await streamEvents(await run('Translate "Good morning" into French', { fetcher })))[0].delta, 'Bonjour');
assert.equal((await streamEvents(await run('Find flights from LHR to JFK on 2027-03-15', { fetcher })))[1].result.items[0].detail, '£200.00');
assert.equal((await streamEvents(await run('Find hotels in London from 2027-03-15 to 2027-03-17', { fetcher })))[1].result.items[0].detail, '£150.00');
assert.equal((await streamEvents(await run('Search the Aiva catalogue for charger', { fetcher })))[1].result.items.length, 1);
assert.match((await streamEvents(await run('Find flights from LHR to JFK on 2027-02-31', { fetcher })))[0].delta, /departure date/);
assert.equal(calls.length, 7);
console.log('Shared assistant action tests passed');
