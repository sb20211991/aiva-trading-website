const encoder = new TextEncoder();
const decoder = new TextDecoder();
const cookieName = '__Host-aiva_assistant';
const sessionSeconds = 180 * 24 * 60 * 60;
const tokenPattern = /^[A-Za-z0-9_-]{43}$/;

export function base64(bytes) {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

export function base64url(bytes) {
  return base64(bytes).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function randomToken() {
  return base64url(crypto.getRandomValues(new Uint8Array(32)));
}

export async function digest(value) {
  return base64url(new Uint8Array(await crypto.subtle.digest('SHA-256', encoder.encode(value))));
}

function fromBase64(value) {
  return Uint8Array.from(atob(value.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
}

export async function createStore(env) {
  if (!env.AIVA_ASSISTANT_DB || typeof env.AIVA_ACCOUNT_ENCRYPTION_KEY !== 'string') return null;
  let bytes;
  try { bytes = fromBase64(env.AIVA_ACCOUNT_ENCRYPTION_KEY); } catch { return null; }
  if (bytes.length !== 32) return null;
  const key = await crypto.subtle.importKey('raw', bytes, 'AES-GCM', false, ['encrypt', 'decrypt']);
  const db = env.AIVA_ASSISTANT_DB;
  return {
    db,
    async seal(value, context) {
      const iv = crypto.getRandomValues(new Uint8Array(12));
      const encrypted = await crypto.subtle.encrypt({
        name: 'AES-GCM', iv, additionalData: encoder.encode(context)
      }, key, encoder.encode(JSON.stringify(value)));
      return base64url(iv) + '.' + base64url(new Uint8Array(encrypted));
    },
    async unseal(value, context) {
      const [iv, data] = value.split('.');
      const plain = await crypto.subtle.decrypt({
        name: 'AES-GCM', iv: fromBase64(iv), additionalData: encoder.encode(context)
      }, key, fromBase64(data));
      return JSON.parse(decoder.decode(plain));
    },
    sql(query, ...values) {
      return db.prepare(query).bind(...values);
    }
  };
}

export async function getSession(store, request) {
  if (!store) return null;
  const cookie = (request.headers.get('Cookie') || '').split(';').map((part) => part.trim())
    .find((part) => part.startsWith(cookieName + '='));
  const token = cookie?.slice(cookieName.length + 1) || '';
  if (!tokenPattern.test(token)) return null;
  const id = await digest(token);
  return store.sql('SELECT id FROM aiva_assistant_sessions WHERE id = ? AND expires_at > ?', id, Date.now()).first('id');
}

export async function createSession(store) {
  const token = randomToken();
  const id = await digest(token);
  await store.sql('INSERT INTO aiva_assistant_sessions (id, expires_at) VALUES (?, ?)', id,
    Date.now() + sessionSeconds * 1000).run();
  return { id, cookie: cookieName + '=' + token + '; Path=/; Max-Age=' + sessionSeconds + '; Secure; HttpOnly; SameSite=Lax' };
}

export async function cleanup(store) {
  const now = Date.now();
  await store.db.batch([
    store.sql('DELETE FROM aiva_assistant_oauth WHERE expires_at <= ?', now),
    store.sql('DELETE FROM aiva_assistant_confirmations WHERE expires_at <= ?', now),
    store.sql('DELETE FROM aiva_assistant_sessions WHERE expires_at <= ?', now)
  ]);
}

export function connection(store, session, provider) {
  return store.sql('SELECT connection_id, sealed_tokens FROM aiva_assistant_accounts WHERE session_id = ? AND provider = ?',
    session, provider).first();
}

function tokenContext(session, provider, connectionId) {
  return 'tokens:' + session + ':' + provider + ':' + connectionId;
}

export function readTokens(store, session, provider, row) {
  return store.unseal(row.sealed_tokens, tokenContext(session, provider, row.connection_id));
}

export async function saveConnection(store, session, provider, tokens, oauthId) {
  const id = randomToken();
  const sealed = await store.seal(tokens, tokenContext(session, provider, id));
  const [saved] = await store.db.batch([
    store.sql(`INSERT INTO aiva_assistant_accounts (session_id, provider, connection_id, sealed_tokens)
      SELECT ?, ?, ?, ? WHERE EXISTS (
        SELECT 1 FROM aiva_assistant_oauth WHERE id = ? AND session_id = ? AND provider = ? AND claimed = 1 AND expires_at > ?
      ) ON CONFLICT(session_id, provider) DO UPDATE SET connection_id = excluded.connection_id,
      sealed_tokens = excluded.sealed_tokens RETURNING connection_id`, session, provider, id, sealed,
    oauthId, session, provider, Date.now()),
    store.sql('DELETE FROM aiva_assistant_oauth WHERE id = ? AND session_id = ?', oauthId, session)
  ]);
  return saved.results?.length === 1;
}

export async function saveRefreshedTokens(store, session, provider, row, tokens) {
  const sealed = await store.seal(tokens, tokenContext(session, provider, row.connection_id));
  await store.sql(`UPDATE aiva_assistant_accounts SET sealed_tokens = ?
    WHERE session_id = ? AND provider = ? AND connection_id = ? AND sealed_tokens = ?`,
  sealed, session, provider, row.connection_id, row.sealed_tokens).run();
}
