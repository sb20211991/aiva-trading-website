import {
  cleanup, connection, createSession, createStore, digest, getSession,
  randomToken, readTokens, saveConnection, saveRefreshedTokens
} from '../_lib/aiva-account-store.js';
import {
  AccountError, executeGmailAction, GMAIL_ACTIONS, gmailOAuth, prepareGmailAction, validateGmailAction
} from '../_lib/aiva-gmail.js';
import { runSocialAction, socialOAuth } from '../_lib/aiva-social.js';

const APP = 'https://app.aivatrading.uk';
const ORIGINS = new Set([APP, 'https://aivatrading.uk', 'https://www.aivatrading.uk']);
const CALLBACK = APP + '/api/aiva-accounts';
const PROVIDERS = ['gmail', 'youtube', 'facebook'];
const SOCIAL_ACTIONS = new Map([
  ['youtube.search', 'youtube'], ['youtube.channels', 'youtube'],
  ['facebook.pages', 'facebook'], ['facebook.posts', 'facebook']
]);
const TEN_MINUTES = 10 * 60 * 1000;
const tokenPattern = /^[A-Za-z0-9_-]{43}$/;
const requestsByIp = new Map();

function headers(origin) {
  return {
    'Cache-Control': 'private, no-store', 'Referrer-Policy': 'no-referrer',
    'X-Content-Type-Options': 'nosniff', Vary: 'Origin',
    ...(ORIGINS.has(origin) ? {
      'Access-Control-Allow-Origin': origin, 'Access-Control-Allow-Credentials': 'true'
    } : {})
  };
}

function json(origin, data, status = 200, extra = {}) {
  return new Response(JSON.stringify(data), {
    status, headers: { ...headers(origin), 'Content-Type': 'application/json; charset=utf-8', ...extra }
  });
}

function providerFor(env, provider) {
  if (!PROVIDERS.includes(provider)) return null;
  return provider === 'gmail' ? gmailOAuth(env, CALLBACK) : socialOAuth(env, provider, CALLBACK);
}

function parseReturnTo(value, origin = APP) {
  try {
    const url = new URL(typeof value === 'string' && value.length <= 1500 ? value : '/', origin);
    if (ORIGINS.has(url.origin) && !url.username && !url.password && !url.pathname.startsWith('/api/')) {
      url.searchParams.delete('aiva_connection');
      url.searchParams.delete('aiva_provider');
      return url;
    }
  } catch {}
  return new URL('/', origin);
}

async function bodyOf(request) {
  const maxSize = 24 * 1024;
  if (Number(request.headers.get('Content-Length') || 0) > maxSize) {
    throw new AccountError(413, 'body_too_large', 'The request is too large.');
  }
  if (!/^application\/json(?:\s*;|$)/i.test(request.headers.get('Content-Type') || '') || !request.body) {
    throw new AccountError(415, 'invalid_body', 'Use a JSON request.');
  }
  const reader = request.body.getReader();
  const decoder = new TextDecoder();
  let size = 0;
  let text = '';
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > maxSize) {
      try { await reader.cancel(); } catch {}
      throw new AccountError(413, 'body_too_large', 'The request is too large.');
    }
    text += decoder.decode(value, { stream: true });
  }
  try {
    const data = JSON.parse(text + decoder.decode());
    if (data && typeof data === 'object' && !Array.isArray(data)) return data;
  } catch {}
  throw new AccountError(400, 'invalid_body', 'The request could not be read.');
}

async function status(env, store, session) {
  const pairs = await Promise.all(PROVIDERS.map(async (provider) => {
    const pair = { available: !!(store && providerFor(env, provider)), connected: false };
    if (provider === 'youtube') pair.publicSearch = !!env.AIVA_YOUTUBE_API_KEY;
    if (pair.available && session) {
      const row = await connection(store, session, provider);
      if (row) {
        try {
          const data = await readTokens(store, session, provider, row);
          pair.connected = !!data.accessToken && (!data.expiresAt || data.expiresAt > Date.now() || !!data.refreshToken);
          if (pair.connected && data.accountLabel) pair.accountLabel = data.accountLabel;
        } catch {}
      }
    }
    return [provider, pair];
  }));
  return { providers: Object.fromEntries(pairs) };
}

async function authorizationCallback(request, env, url) {
  const store = await createStore(env);
  const session = await getSession(store, request);
  const state = url.searchParams.get('state') || '';
  const code = url.searchParams.get('code') || '';
  if (!session || !tokenPattern.test(state)) return json('', { error: 'Start the connection again from Aiva.' }, 400);
  const stateId = await digest(state);
  const saved = await store.sql(`UPDATE aiva_assistant_oauth SET claimed = 1
    WHERE id = ? AND session_id = ? AND claimed = 0 AND expires_at > ? RETURNING provider, return_to, verifier`,
  stateId, session, Date.now()).first();
  if (!saved) return json('', { error: 'This connection request has expired or was already used.' }, 400);
  const destination = parseReturnTo(saved.return_to);
  let result = 'failed', reason = url.searchParams.get('error') === 'access_denied' ? 'denied' : '';
  const config = providerFor(env, saved.provider);
  if (config && code && code.length <= 4096 && !url.searchParams.has('error')) {
    try {
      const verifier = await store.unseal(saved.verifier, 'verifier:' + session + ':' + saved.provider);
      const tokens = await config.exchange(code, verifier);
      if (tokens?.accessToken && await saveConnection(store, session, saved.provider, tokens, stateId)) {
        result = 'connected';
      }
    } catch (error) {
      // OAuth responses can contain private data. The browser and the log receive only a known reason.
      reason = ['setup', 'expired', 'permission', 'api'].includes(error?.reason) ? error.reason : 'other';
      console.log('aiva-accounts connect failed', saved.provider, reason, String(error?.code || error?.name || '').slice(0, 40));
    }
  }
  if (result !== 'connected') await store.sql('DELETE FROM aiva_assistant_oauth WHERE id = ? AND session_id = ?', stateId, session).run();
  destination.searchParams.set('aiva_connection', result);
  destination.searchParams.set('aiva_provider', saved.provider);
  if (reason && result !== 'connected') destination.searchParams.set('aiva_reason', reason);
  return new Response(null, { status: 303, headers: { ...headers(''), Location: destination.href } });
}

async function beginConnection(env, store, session, body, origin) {
  const provider = body.provider;
  const config = providerFor(env, provider);
  if (!store || !config) {
    throw new AccountError(503, 'provider_unavailable', 'Account connection is not configured for this service.', provider);
  }
  await cleanup(store);
  const issue = session ? { id: session } : await createSession(store);
  const state = randomToken();
  const verifier = config.pkce === false ? null : randomToken();
  const sealed = await store.seal(verifier, 'verifier:' + issue.id + ':' + provider);
  await store.sql(`INSERT INTO aiva_assistant_oauth (id, session_id, provider, return_to, verifier, expires_at)
    VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT(session_id, provider) DO UPDATE SET
      id = excluded.id, return_to = excluded.return_to, verifier = excluded.verifier, claimed = 0, expires_at = excluded.expires_at`,
  await digest(state), issue.id, provider, parseReturnTo(body.returnTo, origin).href, sealed, Date.now() + TEN_MINUTES).run();
  const authorization = new URL(config.authorizeUrl);
  authorization.search = new URLSearchParams({ ...config.params, state });
  if (verifier) {
    authorization.searchParams.set('code_challenge', await digest(verifier));
    authorization.searchParams.set('code_challenge_method', 'S256');
  }
  return json(origin, { authorizeUrl: authorization.href }, 200, issue.cookie ? { 'Set-Cookie': issue.cookie } : {});
}

async function disconnect(store, session, provider, env) {
  if (!PROVIDERS.includes(provider)) throw new AccountError(400, 'invalid_provider', 'Choose a supported account.');
  if (!store || !session) return { disconnected: true };
  const removed = await store.db.batch([
    store.sql('DELETE FROM aiva_assistant_oauth WHERE session_id = ? AND provider = ?', session, provider),
    store.sql('DELETE FROM aiva_assistant_confirmations WHERE session_id = ? AND provider = ?', session, provider),
    store.sql('DELETE FROM aiva_assistant_accounts WHERE session_id = ? AND provider = ? RETURNING connection_id, sealed_tokens', session, provider)
  ]);
  const config = providerFor(env, provider);
  const row = removed[2].results?.[0];
  if (row && config?.revoke) {
    try { await config.revoke(await readTokens(store, session, provider, row)); } catch {
      return { disconnected: true, summary: 'Aiva disconnected this account. The provider did not confirm permission revocation.' };
    }
  }
  if (row && (provider === 'gmail' || provider === 'youtube')) {
    return { disconnected: true, summary: 'Aiva removed this connection. You can revoke Aiva’s access from your Google Account settings.' };
  }
  return { disconnected: true };
}

async function activeConnection(env, store, session, provider, expected) {
  const config = providerFor(env, provider);
  if (!store || !config) throw new AccountError(503, 'provider_unavailable', 'This service connection is not configured.', provider);
  const row = session && await connection(store, session, provider);
  if (!row || (expected && row.connection_id !== expected)) {
    throw new AccountError(401, 'connection_required', 'Connect your account to continue.', provider);
  }
  let tokens;
  try { tokens = await readTokens(store, session, provider, row); } catch {
    throw new AccountError(401, 'reconnect_required', 'Reconnect this account to continue.', provider);
  }
  if (tokens.expiresAt && tokens.expiresAt <= Date.now() + 60000) {
    if (!tokens.refreshToken || !config.refresh) {
      throw new AccountError(401, 'reconnect_required', 'Reconnect this account to continue.', provider);
    }
    tokens = await config.refresh(tokens);
    await saveRefreshedTokens(store, session, provider, row, tokens);
  }
  return { row, tokens };
}

function checkRate(request, operation, maximum, message, provider) {
  const now = Date.now();
  const key = operation + ':' + (request.headers.get('CF-Connecting-IP') || 'default');
  const limit = new AccountError(429, 'rate_limit', message, provider);
  let record = requestsByIp.get(key);
  if (!record || record.ends < now) {
    if (requestsByIp.size >= 9000) {
      for (const [bucket, entry] of requestsByIp) if (entry.ends < now) requestsByIp.delete(bucket);
      if (requestsByIp.size >= 9000) throw limit;
    }
    record = { ends: now + 60000, hits: 0 };
    requestsByIp.set(key, record);
  }
  if (record.hits >= maximum) throw limit;
  record.hits++;
}

async function requestedAction(request, env, store, session, body) {
  const { action } = body;
  const rawArgs = body.args ?? {};
  if (typeof rawArgs !== 'object' || Array.isArray(rawArgs)) throw new AccountError(400, 'invalid_action', 'The action is invalid.');
  if (SOCIAL_ACTIONS.has(action)) {
    if (action === 'youtube.search' && env.AIVA_YOUTUBE_API_KEY) {
      checkRate(request, 'youtube-search', 6, 'Please wait before searching YouTube again.', 'youtube');
      return runSocialAction(env, action, rawArgs);
    }
    const provider = SOCIAL_ACTIONS.get(action);
    const { tokens } = await activeConnection(env, store, session, provider);
    return runSocialAction(env, action, rawArgs, tokens.accessToken);
  }
  if (!GMAIL_ACTIONS.has(action)) throw new AccountError(400, 'invalid_action', 'Choose a supported action.');
  const args = validateGmailAction(action, rawArgs);
  const { row, tokens } = await activeConnection(env, store, session, 'gmail');
  const { plan, summary, items } = await prepareGmailAction(tokens, action, args);
  if (!plan) return { summary, items };
  const id = randomToken();
  const hash = await digest(id);
  const sealed = await store.seal(plan, 'confirmation:' + session + ':' + hash);
  const now = Date.now();
  await store.sql('DELETE FROM aiva_assistant_confirmations WHERE session_id = ? AND expires_at <= ?', session, now).run();
  const inserted = await store.sql(`INSERT INTO aiva_assistant_confirmations
    (id, session_id, provider, connection_id, sealed_action, expires_at)
    SELECT ?, ?, 'gmail', ?, ?, ?
    WHERE (SELECT count(*) FROM aiva_assistant_confirmations WHERE session_id = ? AND expires_at > ?) < 10
    RETURNING id`, hash, session, row.connection_id, sealed, now + TEN_MINUTES, session, now).first();
  if (!inserted) throw new AccountError(429, 'rate_limit', 'Finish or wait for earlier Gmail requests to expire.', 'gmail');
  return { confirmation: { id, summary }, items };
}

async function confirmAction(env, store, session, id) {
  const expired = new AccountError(409, 'confirmation_expired', 'This confirmation expired or was already used. Ask Aiva again if needed.');
  if (!store || !session || typeof id !== 'string' || !tokenPattern.test(id)) throw expired;
  const hash = await digest(id);
  const saved = await store.sql(`DELETE FROM aiva_assistant_confirmations WHERE id = ? AND session_id = ?
    AND expires_at > ? AND EXISTS (
      SELECT 1 FROM aiva_assistant_accounts AS account
      WHERE account.session_id = aiva_assistant_confirmations.session_id
      AND account.provider = aiva_assistant_confirmations.provider
      AND account.connection_id = aiva_assistant_confirmations.connection_id
    ) RETURNING connection_id, sealed_action`, hash, session, Date.now()).first();
  if (!saved) throw expired;
  const { tokens } = await activeConnection(env, store, session, 'gmail', saved.connection_id);
  const plan = await store.unseal(saved.sealed_action, 'confirmation:' + session + ':' + hash);
  return executeGmailAction(tokens.accessToken, plan);
}

export async function onRequest({ request, env }) {
  const url = new URL(request.url);
  const origin = request.headers.get('Origin') || '';
  try {
    // OAuth and credentials are accepted only at the canonical app host.
    if (url.origin !== APP) return json(origin, { error: 'Use the Aiva app domain.', code: 'origin_not_allowed' }, 403);
    if (request.method === 'GET' && (url.searchParams.has('code') || url.searchParams.has('state') || url.searchParams.has('error'))) {
      return await authorizationCallback(request, env, url);
    }
    if (origin ? !ORIGINS.has(origin) : request.method !== 'GET') {
      return json('', { error: 'Origin not allowed.', code: 'origin_not_allowed' }, 403);
    }
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: {
      ...headers(origin), 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS', 'Access-Control-Allow-Headers': 'Content-Type'
    } });
    if (request.method !== 'GET' && request.method !== 'POST') {
      return json(origin, { error: 'Method not allowed.' }, 405, { Allow: 'GET, POST, OPTIONS' });
    }
    let body;
    if (request.method === 'POST') {
      checkRate(request, 'account-requests', 40, 'Please wait before requesting another account action.');
      body = await bodyOf(request);
      if (body.operation === 'connect') {
        checkRate(request, 'account-connect', 5, 'Please wait before starting another account connection.');
      }
    }
    const store = await createStore(env);
    const session = await getSession(store, request);
    if (request.method === 'GET') return json(origin, await status(env, store, session));
    switch (body.operation) {
      case 'connect': return await beginConnection(env, store, session, body, origin);
      case 'disconnect': return json(origin, await disconnect(store, session, body.provider, env));
      case 'action': return json(origin, await requestedAction(request, env, store, session, body));
      case 'confirm': return json(origin, await confirmAction(env, store, session, body.confirmationId));
      default: return json(origin, { error: 'Choose an account operation.', code: 'invalid_operation' }, 400);
    }
  } catch (error) {
    if (Number.isInteger(error?.status) && error?.code) {
      return json(origin, { error: error.message, code: error.code, provider: error.provider }, error.status,
        error.status === 429 ? { 'Retry-After': '60' } : {});
    }
    return json(origin, { error: 'Aiva could not complete the account request.', code: 'account_error' }, 503);
  }
}
