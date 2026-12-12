/* CoinGecko access for Aiva Finance, server side only (Cloudflare Pages Functions).
   The API key lives in the Pages secret COINGECKO_API_KEY (pushed from the GitHub repository secret by the deploy
   workflow). It is sent only as a request header from the edge to CoinGecko: never in a URL, a reply, a log or the
   browser. Nothing here ever returns the key or any part of it.

   Plans: a Demo key uses api.coingecko.com with x-cg-demo-api-key; a paid key uses pro-api.coingecko.com with
   x-cg-pro-api-key. COINGECKO_API_PLAN ('demo' or 'pro') can pin it; otherwise the plan is detected from CoinGecko's
   own error codes 10010 (a Pro key on the Demo root) and 10011 (a Demo key on the Pro root) and remembered.

   Rate limits: the Demo plan allows about 100 calls a minute and 10,000 a month, shared by every Aiva user, so
   replies are cached at the edge, identical requests in flight are joined, and a 429 starts a cool-down (Retry-After,
   at least a minute; an hour when the monthly allowance is used up). During a cool-down CoinGecko is not called at
   all; the last good reply is served marked `stale`, or the caller falls back to another provider. */
import { UA, json } from './emergency.js';

export const CG_DEMO = 'https://api.coingecko.com/api/v3';
export const CG_PRO = 'https://pro-api.coingecko.com/api/v3';

/* Shared state for one Worker isolate. Tests and uncached calls pass their own fresh state instead. */
export const newCgState = () => ({ plan: null, cooldownUntil: 0, cooldownReason: '', calls: 0, limited: 0, lastOk: null, lastError: null, inflight: new Map(), mem: new Map() });
export const CG_STATE = newCgState();

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const cgError = (message, status, extra = {}) => Object.assign(new Error(message), { status, provider: 'CoinGecko', ...extra });

function keyOf(env) {
  const key = String(env?.COINGECKO_API_KEY || '').trim();
  const pinned = String(env?.COINGECKO_API_PLAN || '').trim().toLowerCase();
  return { key, pinned: pinned === 'pro' || pinned === 'demo' ? pinned : '' };
}
export const cgPlan = (env, st = CG_STATE) => { const { key, pinned } = keyOf(env); return key ? pinned || st.plan || 'demo' : 'keyless'; };

async function once(path, plan, key, fetcher, timeout) {
  const root = plan === 'pro' ? CG_PRO : CG_DEMO;
  const headers = { 'User-Agent': UA, Accept: 'application/json' };
  if (key && plan === 'pro') headers['x-cg-pro-api-key'] = key;
  else if (key && plan === 'demo') headers['x-cg-demo-api-key'] = key;
  const res = await fetcher(root + path, { headers, signal: AbortSignal.timeout(timeout) });
  let body = null;
  try { body = await res.json(); } catch {}
  return { res, body };
}
const errorCode = (body) => Number(body?.status?.error_code ?? body?.error_code ?? body?.error?.status?.error_code) || 0;
const errorText = (body) => String(body?.status?.error_message || body?.error || body?.message || '').slice(0, 200);

/* One CoinGecko GET (path starts with '/'). Returns parsed JSON or throws an Error with .status. */
export async function cg(path, env = {}, fetcher = fetch, { timeout = 10000, state = CG_STATE } = {}) {
  const st = state;
  if (Date.now() < st.cooldownUntil) throw cgError(`CoinGecko rate limit: paused until ${new Date(st.cooldownUntil).toISOString()}`, 429, { cooldown: true });
  const { key, pinned } = keyOf(env);
  const join = st.inflight.get(path);
  if (join) return join;
  const run = (async () => {
    let plan = key ? pinned || st.plan || 'demo' : 'keyless';
    const tried = new Set();
    for (let attempt = 0; attempt < 4; attempt++) {
      tried.add(plan);
      st.calls++;
      let r;
      try { r = await once(path, plan, key, fetcher, timeout); }
      catch (err) { st.lastError = { at: new Date().toISOString(), status: 0, message: 'CoinGecko did not answer in time' }; throw cgError('CoinGecko did not answer in time', 504); }
      const { res, body } = r;
      if (res.ok) { if (key && plan !== 'keyless') st.plan = plan; st.lastOk = new Date().toISOString(); return body; }
      const code = errorCode(body), text = errorText(body);
      st.lastError = { at: new Date().toISOString(), status: res.status, code: code || undefined, message: text || `HTTP ${res.status}` };
      if (res.status === 429) {
        st.limited++;
        const ra = Number(res.headers.get('retry-after'));
        const monthly = /month/i.test(text);
        /* A short Retry-After on the first try is waited out once; anything else starts a cool-down. */
        if (attempt === 0 && !monthly && Number.isFinite(ra) && ra > 0 && ra <= 2) { await sleep(ra * 1000); continue; }
        const secs = monthly ? 3600 : Math.max(60, Number.isFinite(ra) && ra > 0 ? ra : 60);
        st.cooldownUntil = Date.now() + secs * 1000;
        st.cooldownReason = monthly ? 'monthly allowance used up' : 'too many requests';
        throw cgError(monthly ? 'CoinGecko monthly allowance used up' : 'CoinGecko rate limit reached', 429, { retryAfter: secs });
      }
      /* Wrong root for the key type: switch plans (unless pinned) and try again. */
      if (key && !pinned && (code === 10010 || /pro-api\.coingecko\.com/i.test(text)) && !tried.has('pro')) { plan = 'pro'; continue; }
      if (key && !pinned && (code === 10011 || /change your root URL from `?pro-api/i.test(text)) && !tried.has('demo')) { plan = 'demo'; continue; }
      /* A key CoinGecko rejects outright: one keyless try so prices still load, and the status endpoint reports it. */
      if (key && (res.status === 401 || res.status === 403 || code === 10002) && !tried.has('keyless')) { st.keyRejected = true; plan = 'keyless'; continue; }
      throw cgError(text || `CoinGecko HTTP ${res.status}`, res.status === 404 ? 404 : res.status >= 500 ? 502 : res.status, { code });
    }
    throw cgError('CoinGecko could not be reached with this key', 502);
  })();
  st.inflight.set(path, run);
  try { return await run; } finally { st.inflight.delete(path); }
}

/* Fresh for `ttl` seconds; on a failed refresh the last good value is served for up to `maxStale` seconds, marked
   { stale: true, staleSince }. Kept in this isolate's memory and in the Cloudflare edge cache. */
export async function cachedStale(key, ttl, maxStale, produce, { state = CG_STATE, useCache = true } = {}) {
  if (!useCache) return produce();
  const now = Date.now();
  let hit = state.mem.get(key) || null;
  const cache = globalThis.caches?.default, req = new Request('https://aiva-coingecko-cache.internal/' + encodeURIComponent(key));
  if (!hit && cache) { try { const r = await cache.match(req); if (r) hit = await r.json(); } catch {} }
  if (hit && now - hit.at < ttl * 1000) { state.mem.set(key, hit); return hit.data; }
  try {
    const data = await produce();
    const entry = { at: now, data };
    state.mem.set(key, entry);
    if (state.mem.size > 300) state.mem.delete(state.mem.keys().next().value);
    if (cache) { try { await cache.put(req, json(entry, 200, maxStale)); } catch {} }
    return data;
  } catch (err) {
    if (hit && now - hit.at < maxStale * 1000 && hit.data && typeof hit.data === 'object') {
      return { ...hit.data, stale: true, staleSince: new Date(hit.at).toISOString(), staleReason: err.status === 429 ? 'rate limited' : 'provider unavailable' };
    }
    throw err;
  }
}

/* Fiat currencies CoinGecko prices natively (it publishes this list; used when the live list cannot be fetched). */
export const CG_FIAT_FALLBACK = ['usd', 'aed', 'ars', 'aud', 'bdt', 'bhd', 'bmd', 'brl', 'cad', 'chf', 'clp', 'cny', 'czk', 'dkk', 'eur', 'gbp', 'gel', 'hkd', 'huf', 'idr', 'ils', 'inr', 'jpy', 'krw', 'kwd', 'lkr', 'mmk', 'mxn', 'myr', 'ngn', 'nok', 'nzd', 'php', 'pkr', 'pln', 'rub', 'sar', 'sek', 'sgd', 'thb', 'try', 'twd', 'uah', 'vef', 'vnd', 'zar'];
