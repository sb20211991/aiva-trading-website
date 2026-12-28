/* Aiva AI "Stop ads": what counts as the request, the action sent to the app, and the built-in answers. Offline. */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { adsCommand, assistantAction } from '../functions/_lib/assistant-actions.js';
import { fallbackReply } from '../functions/_lib/aiva-ai-fallback.js';
import { systemPrompt } from '../functions/_lib/aiva-ai.js';

const yes = { en: ['Stop ads on my phone', 'remove the ad and advertise from my phone', 'Can you please remove all the adds from my device?', 'How do I block pop-ups?', 'get rid of advertisements', 'too many ads on my iPhone', 'Ads keep popping up on my screen', 'turn off advertising on this phone', 'stop YouTube ads'],
  ar: ['أوقف الإعلانات على هاتفي', 'كيف يمكنني إزالة الاعلانات من الجوال؟', 'احذف الاعلانات'], ckb: ['ڕیکلامەکان لابە لە مۆبایلەکەم', 'ریکلامەکانی مۆبایلەکەم بوەستێنە', 'چۆن ڕیکلام ڕابگرم'] };
for (const [lang, list] of Object.entries(yes)) for (const text of list) assert.deepEqual(adsCommand(text), { kind: 'ads', lang }, text);
for (const text of ['Stop my Google Ads campaign', 'How do I create an advert for my shop?', 'Delete all emails about ads', 'Remove the ads div in this code', 'turn off my ad blocker', 'Write an advert', "don't block ads", 'Stop the address lookup', 'remove my address', 'What is advertising?', 'أنشئ حملة إعلانات', 'Add a stop on my route', 'Stop adding bananas', '']) assert.equal(adsCommand(text), null, text);

const ask = async (content, surface = 'app') => assistantAction([{ role: 'user', content }], { env: {}, lang: 'en', surface });
assert.match(await (await ask('Stop ads on my phone')).text(), /"action":\{"type":"ads","lang":"en"\}/);
assert.match(await (await ask('أوقف الإعلانات على هاتفي')).text(), /"type":"ads","lang":"ar"/);
assert.match(fallbackReply([{ role: 'user', content: 'ads everywhere' }]), /\[Stop ads\]\(#stopads\)/);
assert.match(systemPrompt('fr', ''), /\[Stop ads\]\(#stopads\)/);
const ui = readFileSync(new URL('../public/aiva-ads.js', import.meta.url), 'utf8'), sw = readFileSync(new URL('../public/service-worker.js', import.meta.url), 'utf8');
assert.ok(sw.includes("'./aiva-ads.js?v=1'") && ui.includes("'dns.adguard-dns.com'"));
console.log('STOP ADS CHECKS PASSED');
