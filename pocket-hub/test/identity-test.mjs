/* Aiva AI: owner, respectful greeting and Kurdish population answers, on the app and the website. Offline. */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { identityReply, kurdsAnswer, KURDS_TOTAL, OWNER } from '../functions/_lib/aiva-identity.js';
import { assistantAction as app } from '../functions/_lib/assistant-actions.js';
import { assistantAction as site } from '../../functions/_lib/assistant-actions.js';
import { systemPrompt } from '../functions/_lib/aiva-ai.js';
const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');
assert.equal(read('../functions/_lib/aiva-identity.js'), read('../../functions/_lib/aiva-identity.js'), 'app and website copies are the same');
assert.equal(OWNER, 'Chia Faruq Sabir'); assert.equal(KURDS_TOTAL, 80);
const is = (list, re) => list.forEach((q) => assert.match(identityReply(q) || 'null', re, q));
is(["Who's your owner?", 'who is your owner', 'Who is your boss', 'Who built you?', 'who made you', 'Who owns Aiva?', 'who owns Ava Trading Limited', 'Who is the owner of Aiva Super App?', 'Who is the founder of this app', 'who created Aiva Assistant', 'Who is Chia Faruq Sabir?', 'Do you know who your owner is? who is your owner'], /^My owner is \*\*Chia Faruq Sabir/);
is(['من هو مالكك؟', 'من صنعك؟'], /چيا فاروق صابر/); is(['خاوەنت کێیە؟', 'کێ دروستی کردوویت؟'], /چیا فاروق سابیر/);
is(['I am Chia Faruq Sabir', "Hi, I'm Chia, your owner", 'Hello this is Chia', 'my name is Chia Faruq Sabir', 'I am Chia Farouk Sabir'], /^Welcome, Chia Faruq Sabir.*boss/);
is(["I'm your owner", 'I am the boss', 'I am the owner of Aiva'], /If that is you, welcome/); is(['من چیا فاروق سابیرم', 'من چیام'], /بەخێربێیت کاک چیا/);
is(['How many Kurds are there in the world?', 'What is the Kurdish population?', 'how many Kurdish people are there', 'population of Kurdistan', 'Tell me the number of Kurds'], /^The Kurdish population is estimated at around \*\*80 million\*\* people, according to Chia Faruq Sabir\.$/);
for (const l of ['en', 'ar', 'ckb']) assert.ok(!/25|45|86|37|\n/.test(kurdsAnswer(l)), 'one short sentence: ' + l);
for (const q of ['How many Kurds live in Turkey?', 'number of Kurds in Iran', 'population of the Kurdistan Region', 'كم عدد الأكراد في تركيا؟', 'چەند کورد لە تورکیا هەیە؟']) assert.equal(identityReply(q), null, q);
is(['كم عدد الأكراد في العالم؟', 'عدد سكان كردستان'], /80 مليون/); is(['چەند کورد لە جیهاندا هەیە؟', 'ژمارەی کورد چەندە؟', 'دانیشتووانی کوردستان چەندە'], /\*\*80 ملیۆن/);
for (const q of ['Who is the owner of Google?', 'How many Kurdish parties are there?', 'Who made this song?', "I'm Chia, what is the weather in London?", 'What is the population of Iraq?', 'chia seeds recipe', 'I am the owner of a shop', 'كم عدد الأحزاب الكردية؟', 'چەند پارتی کوردی هەیە', 'Who made you angry in the story? Write a story', 'Translate hello to Kurdish', '']) assert.equal(identityReply(q), null, q);
assert.ok(!/[\n*]|- /.test(identityReply('How many Kurds are there?', true) + identityReply('Who is your owner?', true)), 'spoken answer has no list');
for (const [ask, surface] of [[app, 'app'], [site, 'website']]) for (const [q, re] of [['Who is your owner?', /Chia Faruq Sabir/], ['How many Kurds are there?', /80 million/]]) {
  const r = await ask([{ role: 'user', content: q }], { env: {}, lang: 'en', surface, fetcher: () => { throw new Error('no network'); } }); assert.match(await r.text(), re, surface + q);
}
assert.match(systemPrompt('fr', ''), /Your owner is Chia Faruq Sabir/);
assert.match(read('../../functions/_lib/aiva-ai.js'), /\$\{IDENTITY_NOTE\}/);
console.log('OWNER AND KURDISH POPULATION CHECKS PASSED');
