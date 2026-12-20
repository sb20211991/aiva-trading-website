import { merchantAuthorised, timingSafeEqual } from './commerce.js';

const name = '__Host-aivaTap';
const lifetime = 3600;
const site = 'https://aivatrading.uk';
const app = 'https://app.aivatrading.uk';
const bytes = new TextEncoder();

async function sign(env, expires) {
  const key = await crypto.subtle.importKey('raw', bytes.encode(env.MERCHANT_ADMIN_KEY || env.MERCHANT_REFUND_SECRET),
    { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return btoa(String.fromCharCode(...new Uint8Array(await crypto.subtle.sign('HMAC', key, bytes.encode('tap:v1:' + expires)))));
}

export async function unlocked(request, env) {
  if (String(env.MERCHANT_ADMIN_KEY || env.MERCHANT_REFUND_SECRET || '').trim().length < 24) return false;
  const token = (request.headers.get('Cookie') || '').split(/;\s*/).find(v => v.startsWith(name + '='));
  if (!token) return false;
  const [expires, signature] = token.slice(name.length + 1).split('.');
  return /^\d{13}$/.test(expires) && Number(expires) > Date.now() && timingSafeEqual(signature, await sign(env, expires));
}

export async function session({request, env}) {
  const origin = request.headers.get('Origin');
  const headers = new Headers({'Cache-Control':'private, no-store', 'Vary':'Origin, Cookie'});
  const reply = status => new Response(null, {status, headers});
  if (request.method === 'GET') {
    if (origin === app || origin === 'https://www.aivatrading.uk') {
      headers.set('Access-Control-Allow-Origin', origin);
      headers.set('Access-Control-Allow-Credentials', 'true');
    }
    return reply(await unlocked(request, env) ? 204 : 200);
  }
  if (origin !== site || new URL(request.url).origin !== site) return reply(403);
  const cookie = (value, age) => headers.set('Set-Cookie', name + '=' + value + '; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=' + age);
  if (request.method === 'DELETE') cookie('', 0);
  else if (request.method === 'POST') {
    if (!merchantAuthorised(request, env)) return reply(401);
    const expires = Date.now() + lifetime * 1000;
    cookie(expires + '.' + await sign(env, expires), lifetime);
  } else return reply(405);
  return reply(204);
}
