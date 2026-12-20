import assert from 'node:assert/strict';
import { session } from '../functions/_lib/tap-session.js';
import { onRequest as config } from '../functions/api/tap-config.js';
import { onRequest as check } from '../functions/api/tap-check.js';
const origin='https://aivatrading.uk', env={MERCHANT_ADMIN_KEY:crypto.randomUUID()};
const context=(method, headers={})=>({env,request:new Request(origin+'/api/tap-session',{method,headers:{origin,...headers}})});
const auth={Authorization:'Bearer '+env.MERCHANT_ADMIN_KEY};
assert.equal((await session(context('POST'))).status,401);
assert.equal((await session(context('POST',{...auth,origin:'https://example.org'}))).status,403);
const result=await session(context('POST',auth));
assert.equal(result.status,204);
const cookie=result.headers.get('set-cookie').split(';')[0];
for(const fn of [config,check]){
  assert.equal((await fn(context('GET'))).status,401);
  assert.equal((await fn(context('GET',{cookie:cookie+'x'}))).status,401);
}
const app='https://app.aivatrading.uk';
const reply=await session(context('GET',{cookie,origin:app}));
assert.equal(reply.status,204);
assert.equal(reply.headers.get('access-control-allow-origin'),app);
assert.equal((await session(context('GET',{cookie,origin:'https://example.org'}))).headers.has('access-control-allow-origin'),false);
assert.match((await session(context('DELETE',{cookie}))).headers.get('set-cookie'),/Max-Age=0/);
const now=Date.now;
Date.now=()=>now()+3601000;
assert.equal((await session(context('GET',{cookie}))).status,200);
Date.now=now;
console.log('Tap session checks passed');
