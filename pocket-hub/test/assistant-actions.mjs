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
const noModel = { AI: { run: async () => { assert.fail('Gmail requests must use the account flow'); } } };
const emailHelp = (await streamEvents(await run('Can you access my Gmail and delete the emails I don’t want?', { env: noModel })))[0].action;
assert.deepEqual(emailHelp, { type: 'external', action: 'gmail.overview', args: {} });
const details = (await streamEvents(await run('Could you delete all the emails from promotions@example.com in Gmail?', { env: noModel })))[0].action;
assert.deepEqual(details, { type: 'external', action: 'gmail.trash', args: { query: 'from:promotions@example.com' } });
const subject = (await streamEvents(await run('I want you to delete emails with the subject “Daily update” from Gmail.', { env: noModel })))[0].action;
assert.equal(subject.args.query, 'subject:"Daily update"');
const web = (await import('../../functions/_lib/assistant-actions.js')).assistantAction;
const plan = async (text) => {
  const both = await Promise.all([assistantAction, web].map(async (f) => { const r = await f([{ role: 'user', content: text }], { env: noModel, lang: 'en', surface: 'app' }); return r && (await streamEvents(r))[0].action; }));
  assert.deepEqual(both[0], both[1], text);
  return both[0]?.type === 'external' ? [both[0].action, both[0].args] : both[0]?.type;
};
for (const [text, action, args] of [
  ['Read my latest email', 'gmail.read', { query: 'in:inbox' }],
  ['Can you read me the last email from Amazon?', 'gmail.read', { query: 'from:"Amazon"' }],
  ['Show me my unread emails', 'gmail.search', { query: 'is:unread' }],
  ['Delete all emails from Amazon', 'gmail.trash', { query: 'from:"Amazon"' }],
  ['Delete all my promotional emails', 'gmail.trash', { query: 'category:promotions' }],
  ['Move emails from Amazon to the bin', 'gmail.trash', { query: 'from:"Amazon"' }],
  ['Restore emails from Amazon from trash', 'gmail.restore', { query: 'from:"Amazon"' }],
  ['Mark all my unread emails as read', 'gmail.markread', { query: 'is:unread' }],
  ['Star the emails about invoice 42', 'gmail.star', { query: '"invoice 42"' }],
  ['Create a label called Suppliers', 'gmail.newlabel', { label: 'Suppliers' }],
  ['Send an email to person@example.com saying I will be late today', 'gmail.send', { to: 'person@example.com', subject: 'I will be late today', body: 'I will be late today' }],
  ['Draft an email to person at example dot com saying Thank you', 'gmail.draft', { to: 'person@example.com', subject: 'Thank you', body: 'Thank you' }],
  ['Reply to the latest email from Amazon saying Thank you, received.', 'gmail.reply', { query: 'from:"Amazon"', body: 'Thank you, received.' }]
]) assert.deepEqual(await plan(text), [action, args], text);
// App only: clean-up in everyday or dictated words. The website keeps its own, simpler rules.
const appPlan = async (text, before = []) => {
  const r = await assistantAction([...before.map((content) => ({ role: 'user', content })), { role: 'user', content: text }], { env: noModel, lang: 'en', surface: 'app' });
  const a = r && (await streamEvents(r))[0].action;
  return a?.type === 'external' ? [a.action, a.args] : a?.type ?? null;
};
const spare = '{from:"spare room" from:spareroom}', trashAsked = ['Gmail criteria for trash'], look = ['gmail.overview', {}];
for (const [text, want, before] of [
  ['Can you delete 100 emails from my final like spare room gmail', ['gmail.trash', { query: spare, limit: 100 }]],
  ['Delete 100 emails from spare room', ['gmail.trash', { query: spare, limit: 100 }]],
  ['Please delete all the SpareRoom emails', ['gmail.trash', { query: 'from:"SpareRoom"' }]],
  ['Get rid of emails from Amazon older than 2 years', ['gmail.trash', { query: 'from:"Amazon" older_than:2y' }]],
  ['Delete emails older than 6 months', ['gmail.trash', { query: 'in:inbox older_than:6m' }]],
  ['Delete my last 10 emails', ['gmail.trash', { query: 'in:inbox', limit: 10 }]],
  ['Delete my last email', ['gmail.trash', { query: 'in:inbox', limit: 1 }]],
  ['Delete 9000 promotional emails', ['gmail.trash', { query: 'category:promotions', limit: 5000 }]],
  ['Archive 50 emails from Amazon', ['gmail.archive', { query: 'from:"Amazon"', limit: 50 }]],
  ['Move 30 emails from Amazon to the bin', ['gmail.trash', { query: 'from:"Amazon"', limit: 30 }]],
  ['Delete all emails from no-reply+x@mail.example.co.uk', ['gmail.trash', { query: 'from:no-reply+x@mail.example.co.uk' }]],
  ['You check the Gmail your self you have acces on my Gmail', look, trashAsked],
  ['spare room', ['gmail.trash', { query: spare }], trashAsked],
  ['100 from Amazon', ['gmail.trash', { query: 'from:"Amazon"', limit: 100 }], trashAsked],
  ['Now delete the Facebook ones', ['gmail.trash', { query: 'from:"Facebook"' }], ['Gmail connection']],
  ['no thanks', null, trashAsked], ['Bonjour?', null, trashAsked],
  ['Don’t delete my emails', null], ['How do I delete my Gmail account?', null],
  ['Can you clean and remove some Indeed Gmail', ['gmail.trash', { query: 'from:"Indeed"' }]],
  ['Delete all my Indeed gmails', ['gmail.trash', { query: 'from:"Indeed"' }]],
  ['Delete all emails from indeed.com', ['gmail.trash', { query: 'from:"indeed.com"' }]],
  ['Delete all social emails', ['gmail.trash', { query: 'category:social' }]],
  ['Delete all the advertising emails', ['gmail.trash', { query: 'category:promotions' }]],
  ['How many emails do I have?', look], ['How many Gmail do I have', look], ['How many adverts are in my Gmail?', look],
  ['How many Gmail and how many advertised Gmail are on my Gmail', look],
  ['How many Indeed emails do I have?', ['gmail.count', { query: 'from:"Indeed"' }]],
  ['How many unread emails do I have?', ['gmail.count', { query: 'is:unread' }]],
  ['How many emails from Amazon', ['gmail.count', { query: 'from:"Amazon"' }]],
  ['How many people live in London?', null],
  ['Archive my emails', 'connect']
]) assert.deepEqual(await appPlan(text, before), want, text);
// Anything vague lists the inbox by sender and never selects mail by guesswork.
for (const text of ['Delete all my emails', 'Delete 100 emails', 'Delete old emails', 'Clean up my Gmail', 'Delete junk emails', 'Delete emails from last week', 'Delete emails from everyone I don’t like']) assert.deepEqual(await appPlan(text), look, text);

const linked = await assistantAction([
  { role: 'user', content: 'Can you delete emails from Gmail for me?' },
  { role: 'assistant', content: 'Open Connected accounts to set up Gmail.' },
  { role: 'user', content: 'Okay ask me I will give you as long as you do it as I will get you access you' }
], { env: noModel, lang: 'en', surface: 'app' });
assert.deepEqual((await streamEvents(linked))[0].action, { type: 'connect', provider: 'gmail' });
const followup = await assistantAction([
  { role: 'user', content: 'Gmail criteria for trash' },
  { role: 'user', content: 'from promotions@example.com' }
], { env: noModel, lang: 'en', surface: 'app' });
assert.deepEqual((await streamEvents(followup))[0].action,
  { type: 'external', action: 'gmail.trash', args: { query: 'from:promotions@example.com' } });
assert.equal((await streamEvents(await run('Can you search Gmail for?', { env: noModel })))[0].action.intent, 'search');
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
