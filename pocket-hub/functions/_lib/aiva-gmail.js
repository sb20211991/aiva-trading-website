import { base64, base64url } from './aiva-account-store.js';

export class AccountError extends Error {
  constructor(status, code, message, provider) {
    super(message);
    this.status = status;
    this.code = code;
    this.provider = provider;
  }
}

const SCOPE = 'https://www.googleapis.com/auth/gmail.modify';
const GMAIL_URL = 'https://gmail.googleapis.com/gmail/v1/users/me';
const MAX_MESSAGES = 20;
const messageId = /^[a-zA-Z0-9_-]{1,128}$/;
const emailAddress = /^[A-Za-z0-9.!#$%&'*+/=?^_{|}~-]{1,64}@[A-Za-z0-9](?:[A-Za-z0-9.-]{0,250}[A-Za-z0-9])?\.[A-Za-z]{2,63}$/;
const encoder = new TextEncoder();
export const GMAIL_ACTIONS = new Set(['gmail.search', 'gmail.archive', 'gmail.label', 'gmail.trash', 'gmail.send']);

function gmailError(status, code, message) {
  return new AccountError(status, code, message, 'gmail');
}

async function googleToken(params, { refresh = false } = {}) {
  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST', body: new URLSearchParams(params), redirect: 'error',
    signal: AbortSignal.timeout(8000)
  });
  const data = await res.json().catch(() => ({}));
  if (data.error === 'invalid_grant' && refresh) {
    throw gmailError(401, 'reconnect_required', 'Reconnect Gmail to continue.');
  }
  if (!res.ok || typeof data.access_token !== 'string' || !data.access_token
    || !Number.isFinite(Number(data.expires_in)) || Number(data.expires_in) <= 0) {
    throw gmailError(502, 'provider_error', 'Google could not authorize Gmail.');
  }
  if ((data.scope || !refresh) && !String(data.scope || '').split(/\s+/).includes(SCOPE)) {
    throw gmailError(401, 'reconnect_required', 'Allow Gmail access when connecting this account.');
  }
  return {
    accessToken: data.access_token,
    refreshToken: data.refresh_token || params.refresh_token,
    expiresAt: Date.now() + Number(data.expires_in) * 1000
  };
}

export function gmailOAuth(env, callback) {
  if (!env.GOOGLE_OAUTH_CLIENT_ID || !env.GOOGLE_OAUTH_CLIENT_SECRET) return null;
  const auth = {
    client_id: env.GOOGLE_OAUTH_CLIENT_ID,
    client_secret: env.GOOGLE_OAUTH_CLIENT_SECRET
  };
  return {
    authorizeUrl: 'https://accounts.google.com/o/oauth2/v2/auth',
    params: {
      client_id: auth.client_id, redirect_uri: callback, response_type: 'code',
      scope: SCOPE, access_type: 'offline', prompt: 'consent select_account'
    },
    async exchange(code, verifier) {
      const tokens = await googleToken({ ...auth, grant_type: 'authorization_code', code,
        redirect_uri: callback, code_verifier: verifier });
      if (!tokens.refreshToken) throw gmailError(401, 'reconnect_required', 'Gmail did not grant reusable access.');
      const profile = await gmailFetch(tokens.accessToken, '/profile', { fields: 'emailAddress' });
      if (!emailAddress.test(profile.emailAddress || '')) {
        throw gmailError(502, 'provider_error', 'Gmail did not return the connected address.');
      }
      return { ...tokens, accountLabel: profile.emailAddress };
    },
    async refresh(tokens) {
      const updated = await googleToken({ ...auth, grant_type: 'refresh_token',
        refresh_token: tokens.refreshToken }, { refresh: true });
      return { ...tokens, ...updated };
    }
  };
}

async function gmailFetch(token, path, params = {}, body) {
  const url = new URL(GMAIL_URL + path);
  url.search = new URLSearchParams(params);
  const headers = { Authorization: 'Bearer ' + token };
  if (body != null) headers['Content-Type'] = 'application/json';
  let res;
  try {
    res = await fetch(url, {
      method: body === undefined ? 'GET' : 'POST', headers,
      body: body == null ? undefined : JSON.stringify(body), redirect: 'error',
      signal: AbortSignal.timeout(10000)
    });
  } catch {
    throw gmailError(502, body === undefined ? 'provider_error' : 'outcome_unknown',
      body === undefined ? 'Gmail did not respond.' : 'Gmail did not confirm the action. Check Gmail before trying it again.');
  }
  if (res.status === 401 || res.status === 403) throw gmailError(401, 'reconnect_required', 'Reconnect Gmail to continue.');
  if (res.status === 404) throw gmailError(404, 'not_found', 'Gmail no longer has that item.');
  if (res.status === 429) throw gmailError(429, 'rate_limit', 'Gmail is limiting requests. Try again later.');
  if (!res.ok) {
    const uncertain = body !== undefined && res.status >= 500;
    throw gmailError(502, uncertain ? 'outcome_unknown' : 'provider_error',
      uncertain ? 'Gmail did not confirm the action. Check Gmail before trying it again.' : 'Gmail could not complete the request.');
  }
  if (res.status === 204) return {};
  try { return await res.json(); } catch {
    throw gmailError(502, body === undefined ? 'provider_error' : 'outcome_unknown',
      body === undefined ? 'Gmail returned an unreadable response.' : 'Gmail did not confirm the action. Check Gmail before trying it again.');
  }
}

function input(value, max) {
  return typeof value === 'string' && value.trim().length > 0 && value.length <= max ? value.trim() : '';
}

export function validateGmailAction(action, args) {
  if (action === 'gmail.send') {
    const to = input(args.to, 254);
    const subject = input(args.subject, 200);
    const body = input(args.body, 4000);
    if (!emailAddress.test(to) || !subject || /[\u0000-\u001f\u007f]/.test(subject) || !body || /\u0000/.test(body)) {
      throw gmailError(400, 'invalid_action', 'Provide one email address, a subject and a message.');
    }
    return { to, subject, body };
  }
  const query = input(args.query, 300);
  if (!query || !/[\p{L}\p{N}]/u.test(query) || /[\u0000-\u001f\u007f]/.test(query)) {
    throw gmailError(400, 'invalid_action', 'Provide a Gmail search, such as from:sender@example.com.');
  }
  if (action === 'gmail.label') {
    const label = input(args.label, 100);
    if (!label || /[\u0000-\u001f\u007f]/.test(label)) {
      throw gmailError(400, 'invalid_action', 'Specify an existing Gmail label.');
    }
    return { query, label };
  }
  return { query };
}

async function processBatches(items, handle, size = 5) {
  const results = [];
  for (let offset = 0; offset < items.length; offset += size) {
    results.push(...await Promise.allSettled(items.slice(offset, offset + size).map(handle)));
  }
  return results;
}

async function searchMessages(token, query, writable) {
  const listing = await gmailFetch(token, '/messages', {
    q: writable ? '(' + query + ') -in:trash -in:spam' : query,
    maxResults: String(MAX_MESSAGES), fields: 'messages(id),nextPageToken',
    includeSpamTrash: String(!writable && /\bin:(?:trash|spam|anywhere)\b/i.test(query))
  });
  const ids = [...new Set((listing.messages || []).map((item) => item?.id)
    .filter((id) => typeof id === 'string' && messageId.test(id)))];
  const found = await processBatches(ids, async (id) => {
    const item = await gmailFetch(token, '/messages/' + id, [
      ['format', 'metadata'], ['metadataHeaders', 'From'], ['metadataHeaders', 'Subject'],
      ['fields', 'labelIds,internalDate,payload(headers)']
    ]);
    if (writable && item.labelIds?.some((label) => label === 'TRASH' || label === 'SPAM')) return null;
    const read = (name) => String(item.payload?.headers?.find((header) => header.name?.toLowerCase() === name)?.value || '').slice(0, 400);
    const received = Number(item.internalDate);
    return { id, from: read('from'), subject: read('subject'),
      date: received > 0 && received <= 8640000000000000 ? new Date(received).toISOString() : '' };
  });
  const failed = found.find((result) => result.status === 'rejected' && result.reason.status !== 404);
  if (failed) throw failed.reason;
  return { items: found.flatMap((result) => result.status === 'fulfilled' && result.value ? [result.value] : []),
    more: !!listing.nextPageToken };
}

export async function prepareGmailAction(tokens, action, args) {
  const email = tokens.accountLabel;
  if (action === 'gmail.send') {
    return {
      summary: 'Send from ' + email + ' to ' + args.to + '\nSubject: ' + args.subject + '\n\n' + args.body,
      plan: { action, ...args }
    };
  }
  const { items, more } = await searchMessages(tokens.accessToken, args.query, action !== 'gmail.search');
  if (!items.length) return { summary: 'Gmail found no matching messages.', items };
  if (action === 'gmail.search') return { summary: 'Gmail found ' + (more ? 'at least ' : '') + items.length + ' matching messages.', items };

  const name = items.length === 1 ? ' message' : ' messages';
  const targets = items.length + (more ? ' listed' : ' matching') + name + ' in ' + email;
  const plan = { action, ids: items.map(({ id }) => id) };
  const descriptions = {
    'gmail.archive': 'Archive ' + targets + '?',
    'gmail.trash': 'Move ' + targets + ' to Trash?'
  };
  if (action === 'gmail.label') {
    const { labels = [] } = await gmailFetch(tokens.accessToken, '/labels', { fields: 'labels(id,name,type)' });
    const label = labels.find((candidate) => candidate.type === 'user' && candidate.name === args.label)
      || labels.find((candidate) => candidate.type === 'user' && candidate.name?.toLowerCase() === args.label.toLowerCase());
    if (!label?.id) throw gmailError(404, 'label_not_found', 'Gmail could not find that label.');
    return { summary: 'Apply the Gmail label “' + label.name + '” to ' + targets + '?', plan: { ...plan, labelId: label.id }, items };
  }
  return { summary: descriptions[action], plan, items };
}

function rawMail(plan) {
  const encodedSubject = [];
  let part = '';
  for (const letter of plan.subject) {
    if (encoder.encode(part + letter).length > 45) {
      encodedSubject.push('=?UTF-8?B?' + base64(encoder.encode(part)) + '?=');
      part = '';
    }
    part += letter;
  }
  if (part) encodedSubject.push('=?UTF-8?B?' + base64(encoder.encode(part)) + '?=');
  const body = base64(encoder.encode(plan.body.replace(/\r\n|\r|\n/g, '\r\n'))).match(/.{1,76}/g).join('\r\n');
  const message = [
    'To: ' + plan.to, 'Subject: ' + encodedSubject.join('\r\n '), 'MIME-Version: 1.0',
    'Content-Type: text/plain; charset=utf-8', 'Content-Transfer-Encoding: base64', '', body
  ].join('\r\n');
  return base64url(encoder.encode(message));
}

export async function executeGmailAction(token, plan) {
  if (plan.action === 'gmail.send') {
    const result = await gmailFetch(token, '/messages/send', { fields: 'id' }, { raw: rawMail(plan) });
    if (!result.id) throw gmailError(502, 'outcome_unknown', 'Gmail did not confirm the send. Check Sent before trying again.');
    return { summary: 'Gmail sent the message to ' + plan.to + '.' };
  }
  if (plan.action === 'gmail.trash') {
    const results = await processBatches(plan.ids, async (id) => {
      const result = await gmailFetch(token, '/messages/' + id + '/trash', { fields: 'id,labelIds' }, null);
      if (result.id !== id || !result.labelIds?.includes('TRASH')) {
        throw gmailError(502, 'outcome_unknown', 'Gmail did not confirm Trash.');
      }
    });
    const completed = results.filter((item) => item.status === 'fulfilled').length;
    if (!completed && results.every((item) => item.reason?.code === 'reconnect_required')) throw results[0].reason;
    return {
      summary: completed === results.length
        ? 'Gmail moved ' + completed + (completed === 1 ? ' message' : ' messages') + ' to Trash.'
        : 'Gmail confirmed ' + completed + ' of ' + results.length + ' messages moved to Trash. Check Gmail for the rest before retrying.',
      completed, requested: results.length
    };
  }
  const pick = plan.action === 'gmail.archive' ? { removeLabelIds: ['INBOX'] } : { addLabelIds: [plan.labelId] };
  await gmailFetch(token, '/messages/batchModify', {}, { ids: plan.ids, ...pick });
  return { summary: plan.action === 'gmail.archive'
    ? 'Gmail archived ' + plan.ids.length + (plan.ids.length === 1 ? ' message.' : ' messages.')
    : 'Gmail applied the label to ' + plan.ids.length + (plan.ids.length === 1 ? ' message.' : ' messages.') };
}
