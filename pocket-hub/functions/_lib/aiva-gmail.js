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
const MAX_MESSAGES = 20; // shown in a preview
const MAX_CHANGE = 500; // changed after one confirmation
const INBOX_SCAN = 200, SCAN_BATCH = 50, TOP_SENDERS = 12;
const messageId = /^[a-zA-Z0-9_-]{1,128}$/;
const emailAddress = /^[A-Za-z0-9.!#$%&'*+/=?^_{|}~-]{1,64}@[A-Za-z0-9](?:[A-Za-z0-9.-]{0,250}[A-Za-z0-9])?\.[A-Za-z]{2,63}$/;
const encoder = new TextEncoder();
export const GMAIL_ACTIONS = new Set(['gmail.search', 'gmail.overview', 'gmail.archive', 'gmail.label', 'gmail.trash', 'gmail.send',
  'gmail.read', 'gmail.reply', 'gmail.draft', 'gmail.markread', 'gmail.markunread', 'gmail.star', 'gmail.unstar', 'gmail.restore', 'gmail.newlabel']);
// Actions that only change labels, applied together in one request.
const LABEL_CHANGES = {
  'gmail.archive': { ask: 'Archive', done: 'archived', change: { removeLabelIds: ['INBOX'] } },
  'gmail.markread': { ask: 'Mark as read:', done: 'marked as read', change: { removeLabelIds: ['UNREAD'] } },
  'gmail.markunread': { ask: 'Mark as unread:', done: 'marked as unread', change: { addLabelIds: ['UNREAD'] } },
  'gmail.star': { ask: 'Star', done: 'starred', change: { addLabelIds: ['STARRED'] } },
  'gmail.unstar': { ask: 'Remove the star from', done: 'removed the star from', change: { removeLabelIds: ['STARRED'] } }
};

function gmailError(status, code, message) {
  return new AccountError(status, code, message, 'gmail');
}

// Cloudflare refuses redirect: 'error'. With 'manual' a redirect is never followed and fails the res.ok checks.
async function googleToken(params, { refresh = false } = {}) {
  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST', body: new URLSearchParams(params), redirect: 'manual',
    signal: AbortSignal.timeout(8000)
  });
  const data = await res.json().catch(() => ({}));
  if (data.error === 'invalid_grant' && refresh) {
    throw gmailError(401, 'reconnect_required', 'Reconnect Gmail to continue.');
  }
  if (!res.ok || typeof data.access_token !== 'string' || !data.access_token
    || !Number.isFinite(Number(data.expires_in)) || Number(data.expires_in) <= 0) {
    const failure = gmailError(502, 'provider_error', 'Google could not authorize Gmail.');
    failure.reason = /^(?:invalid_client|unauthorized_client)$/.test(data.error) ? 'setup' : data.error === 'invalid_grant' ? 'expired' : '';
    throw failure;
  }
  if ((data.scope || !refresh) && !String(data.scope || '').split(/\s+/).includes(SCOPE)) {
    const failure = gmailError(401, 'reconnect_required', 'Allow Gmail access when connecting this account.');
    failure.reason = 'permission';
    throw failure;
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
      body: body == null ? undefined : JSON.stringify(body), redirect: 'manual',
      signal: AbortSignal.timeout(10000)
    });
  } catch {
    throw gmailError(502, body === undefined ? 'provider_error' : 'outcome_unknown',
      body === undefined ? 'Gmail did not respond.' : 'Gmail did not confirm the action. Check Gmail before trying it again.');
  }
  if (res.status === 403) {
    const detail = await res.text().catch(() => '');
    if (/SERVICE_DISABLED|accessNotConfigured/.test(detail)) {
      const failure = gmailError(503, 'provider_unavailable', 'The Gmail API is switched off in Aiva’s Google Cloud project.');
      failure.reason = 'api';
      throw failure;
    }
    if (/rateLimitExceeded|userRateLimitExceeded/i.test(detail)) throw gmailError(429, 'rate_limit', 'Gmail is limiting requests. Try again later.');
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
  if (action === 'gmail.overview') return {};
  if (action === 'gmail.newlabel') {
    const label = input(args.label, 100);
    if (!label || /[\u0000-\u001f\u007f]/.test(label)) throw gmailError(400, 'invalid_action', 'Give the new Gmail label a name.');
    return { label };
  }
  if (action === 'gmail.send' || action === 'gmail.draft') {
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
  if (action === 'gmail.reply') {
    const body = input(args.body, 4000);
    if (!body || /\u0000/.test(body)) throw gmailError(400, 'invalid_action', 'Tell me what the reply should say.');
    return { query, body };
  }
  if (action === 'gmail.label') {
    const label = input(args.label, 100);
    if (!label || /[\u0000-\u001f\u007f]/.test(label)) {
      throw gmailError(400, 'invalid_action', 'Specify an existing Gmail label.');
    }
    return { query, label };
  }
  if (args.limit !== undefined) {
    if (!Number.isInteger(args.limit) || args.limit < 1) throw gmailError(400, 'invalid_action', 'Say how many messages, from 1 to ' + MAX_CHANGE + '.');
    return { query, limit: Math.min(args.limit, MAX_CHANGE) };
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

async function searchMessages(token, query, writable, folder, limit) {
  const listing = await gmailFetch(token, '/messages', {
    q: folder ? '(' + query + ') in:' + folder : writable ? '(' + query + ') -in:trash -in:spam' : query,
    maxResults: String(writable ? limit || MAX_CHANGE : MAX_MESSAGES), fields: 'messages(id),nextPageToken',
    includeSpamTrash: String(!!folder || !writable && /\bin:(?:trash|spam|anywhere)\b/i.test(query))
  });
  const ids = [...new Set((listing.messages || []).map((item) => item?.id)
    .filter((id) => typeof id === 'string' && messageId.test(id)))];
  const found = await processBatches(ids.slice(0, MAX_MESSAGES), async (id) => {
    const item = await gmailFetch(token, '/messages/' + id, [
      ['format', 'metadata'], ['metadataHeaders', 'From'], ['metadataHeaders', 'Subject'],
      ['fields', 'labelIds,internalDate,payload(headers)']
    ]);
    if (writable && !folder && item.labelIds?.some((label) => label === 'TRASH' || label === 'SPAM')) return null;
    const read = (name) => String(item.payload?.headers?.find((header) => header.name?.toLowerCase() === name)?.value || '').slice(0, 400);
    const received = Number(item.internalDate);
    return { id, from: read('from'), subject: read('subject'),
      date: received > 0 && received <= 8640000000000000 ? new Date(received).toISOString() : '' };
  });
  const failed = found.find((result) => result.status === 'rejected' && result.reason.status !== 404);
  if (failed) throw failed.reason;
  const items = found.flatMap((result) => result.status === 'fulfilled' && result.value ? [result.value] : []);
  // Every listed message is changed; only the newest are shown. One that vanished or was already binned is left out.
  return { items, ids: [...items.map(({ id }) => id), ...ids.slice(MAX_MESSAGES)], more: !!listing.nextPageToken };
}

/** Gmail's batch endpoint: many metadata reads in one request (Cloudflare limits requests per visit). */
async function batchSenders(token, ids) {
  const boundary = 'aiva_batch';
  const fields = 'fields=id,payload(headers)&format=metadata&metadataHeaders=From';
  let res;
  try {
    res = await fetch('https://gmail.googleapis.com/batch/gmail/v1', {
      method: 'POST', redirect: 'manual', signal: AbortSignal.timeout(10000),
      headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'multipart/mixed; boundary=' + boundary },
      body: ids.map((id) => '--' + boundary + '\r\nContent-Type: application/http\r\n\r\nGET /gmail/v1/users/me/messages/' + id + '?' + fields + '\r\n\r\n').join('') + '--' + boundary + '--\r\n'
    });
  } catch { throw gmailError(502, 'provider_error', 'Gmail did not respond.'); }
  if (res.status === 401) throw gmailError(401, 'reconnect_required', 'Reconnect Gmail to continue.');
  if (res.status === 429) throw gmailError(429, 'rate_limit', 'Gmail is limiting requests. Try again later.');
  const mark = /boundary="?([^";]+)"?/i.exec(res.headers.get('Content-Type') || '')?.[1];
  if (!res.ok || !mark) throw gmailError(502, 'provider_error', 'Gmail could not complete the request.');
  return (await res.text()).split('--' + mark).flatMap((part) => {
    if (!/^HTTP\/[\d.]+ 200\b/m.test(part)) return [];
    try {
      const item = JSON.parse(part.slice(part.indexOf('{'), part.lastIndexOf('}') + 1));
      return [String(item.payload?.headers?.find((header) => header.name?.toLowerCase() === 'from')?.value || '')];
    } catch { return []; }
  });
}

/** Who fills the inbox: the newest inbox messages grouped by sender. Reads senders only and changes nothing. */
async function inboxOverview(token, email) {
  const listing = await gmailFetch(token, '/messages', { q: 'in:inbox', maxResults: String(INBOX_SCAN), fields: 'messages(id)' });
  const ids = (listing.messages || []).map((item) => item?.id).filter((id) => typeof id === 'string' && messageId.test(id));
  if (!ids.length) return { summary: 'The inbox of ' + email + ' is empty.', items: [] };
  const senders = [];
  for (let at = 0; at < ids.length; at += SCAN_BATCH) senders.push(...await batchSenders(token, ids.slice(at, at + SCAN_BATCH)));
  if (!senders.length) throw gmailError(429, 'rate_limit', 'Gmail is limiting requests. Try again in a minute.');
  const groups = new Map();
  for (const from of senders) {
    const address = (/<([^<>]+)>\s*$/.exec(from)?.[1] || from).trim().toLowerCase();
    if (!emailAddress.test(address)) continue;
    const group = groups.get(address) || { name: from.replace(/<[^<>]*>\s*$/, '').replace(/["\u0000-\u001f\u007f]/g, '').trim().slice(0, 80) || address, count: 0 };
    group.count++;
    groups.set(address, group);
  }
  const items = [...groups].sort((a, b) => b[1].count - a[1].count).slice(0, TOP_SENDERS).map(([address, { name, count }]) => ({
    title: name, detail: count + (count === 1 ? ' email' : ' emails') + ' · ' + address, sender: address
  }));
  return { summary: 'I checked the newest ' + senders.length + ' emails in the inbox of ' + email + '. These senders have the most. '
    + 'Choose one to clear, or tell me a name. Nothing moves to Trash until you confirm.', items };
}

function messageText(payload) {
  const found = { 'text/plain': '', 'text/html': '' };
  (function walk(part, depth) {
    if (!part || depth > 8) return;
    if (Object.hasOwn(found, part.mimeType) && !found[part.mimeType] && !part.filename && part.body?.data) {
      try {
        found[part.mimeType] = new TextDecoder().decode(Uint8Array.from(atob(part.body.data.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0)));
      } catch {}
    }
    for (const child of part.parts || []) walk(child, depth + 1);
  })(payload, 0);
  const text = found['text/plain'] || found['text/html'].replace(/<(style|script|head)\b[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<(?:br|\/p|\/div|\/tr|\/h[1-6]|\/li)\b[^>]*>/gi, '\n').replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&');
  return text.replace(/\r/g, '').replace(/[ \t\u200b\u200c\u034f]+/g, ' ').replace(/ ?\n ?/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
}

/** The newest matching message in full, for reading or replying. */
async function newest(token, query, allowSpecial = false) {
  const has = (folder) => allowSpecial && new RegExp(`(?:^|[\\s(])in:(?:${folder}|anywhere)\\b`, 'i').test(query);
  const exclude = ['trash', 'spam', 'drafts'].filter((f) => !has(f)).map((f) => '-in:' + f).join(' ');
  const listing = await gmailFetch(token, '/messages', {
    q: exclude ? '(' + query + ') ' + exclude : query,
    maxResults: '1', fields: 'messages(id)',
    ...(has('trash') || has('spam') ? { includeSpamTrash: 'true' } : {})
  });
  const id = listing.messages?.[0]?.id;
  if (typeof id !== 'string' || !messageId.test(id)) return null;
  const item = await gmailFetch(token, '/messages/' + id, { format: 'full', fields: 'threadId,internalDate,payload' });
  const read = (name) => String(item.payload?.headers?.find((h) => h.name?.toLowerCase() === name)?.value || '').replace(/[\u0000-\u001f\u007f]+/g, ' ').trim();
  return { id, threadId: item.threadId, read, date: Number(item.internalDate), text: messageText(item.payload) };
}

export async function prepareGmailAction(tokens, action, args) {
  const email = tokens.accountLabel;
  if (action === 'gmail.overview') return inboxOverview(tokens.accessToken, email);
  if (action === 'gmail.newlabel') return { summary: 'Create the Gmail label “' + args.label + '” in ' + email + '?', plan: { action, ...args } };
  if (action === 'gmail.draft') {
    return { summary: 'Save this draft in ' + email + '? It will not be sent.\nTo: ' + args.to + '\nSubject: ' + args.subject + '\n\n' + args.body, plan: { action, ...args } };
  }
  if (action === 'gmail.read' || action === 'gmail.reply') {
    const mail = await newest(tokens.accessToken, args.query, action === 'gmail.read');
    if (!mail) return { summary: 'Gmail found no matching messages.', items: [] };
    const subject = mail.read('subject').slice(0, 200) || '(No subject)';
    if (action === 'gmail.read') {
      const when = mail.date > 0 ? '\nDate: ' + new Date(mail.date).toUTCString().slice(0, 22) : '';
      const text = mail.text || 'This message has no readable text. Open it in Gmail.';
      return { summary: 'From: ' + mail.read('from').slice(0, 300) + when + '\nSubject: ' + subject + '\n\n'
        + (text.length > 6000 ? text.slice(0, 6000) + '…\n\nOpen Gmail for the rest.' : text) };
    }
    const sender = mail.read('reply-to') || mail.read('from');
    const to = (/<([^<>]+)>\s*$/.exec(sender)?.[1] || sender).trim();
    if (!emailAddress.test(to)) throw gmailError(400, 'invalid_action', 'That message has no single address to reply to.');
    const reference = /^<[^<>\s]{1,300}>$/.test(mail.read('message-id')) ? mail.read('message-id') : '';
    const title = (/^re:/i.test(subject) ? subject : 'Re: ' + subject).slice(0, 200);
    return { summary: 'Reply from ' + email + ' to ' + to + '\nSubject: ' + title + '\n\n' + args.body,
      plan: { action, to, subject: title, body: args.body, threadId: mail.threadId, reference } };
  }
  if (action === 'gmail.send') {
    return {
      summary: 'Send from ' + email + ' to ' + args.to + '\nSubject: ' + args.subject + '\n\n' + args.body,
      plan: { action, ...args }
    };
  }
  const { items, ids, more } = await searchMessages(tokens.accessToken, args.query, action !== 'gmail.search', action === 'gmail.restore' ? 'trash' : '', args.limit);
  if (!ids.length) return { summary: 'Gmail found no matching messages in ' + email + '. If they are in another Gmail account, connect that one under Connected accounts.', items };
  if (action === 'gmail.search') return { summary: 'Gmail found ' + (more ? 'at least ' : '') + items.length + ' matching messages.', items };

  const targets = (more ? 'the newest ' : '') + ids.length + ' matching' + (ids.length === 1 ? ' message' : ' messages') + ' in ' + email;
  const plan = { action, ids };
  const note = (ids.length > items.length ? '\nThe newest ' + items.length + ' are listed here.' : '')
    + (more && !args.limit ? '\nThere are more than ' + ids.length + '. Ask again afterwards for the rest.' : '');
  const descriptions = {
    'gmail.restore': 'Restore ' + targets + ' from Trash?',
    'gmail.trash': 'Move ' + targets + ' to Trash? Gmail deletes them for good after 30 days.'
  };
  if (action === 'gmail.label') {
    const { labels = [] } = await gmailFetch(tokens.accessToken, '/labels', { fields: 'labels(id,name,type)' });
    const label = labels.find((candidate) => candidate.type === 'user' && candidate.name === args.label)
      || labels.find((candidate) => candidate.type === 'user' && candidate.name?.toLowerCase() === args.label.toLowerCase());
    if (!label?.id) throw gmailError(404, 'label_not_found', 'Gmail could not find that label.');
    return { summary: 'Apply the Gmail label “' + label.name + '” to ' + targets + '?' + note, plan: { ...plan, labelId: label.id }, items };
  }
  return { summary: (descriptions[action] || LABEL_CHANGES[action].ask + ' ' + targets + '?') + note, plan, items };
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
    ...(plan.reference ? ['In-Reply-To: ' + plan.reference, 'References: ' + plan.reference] : []),
    'Content-Type: text/plain; charset=utf-8', 'Content-Transfer-Encoding: base64', '', body
  ].join('\r\n');
  return base64url(encoder.encode(message));
}

export async function executeGmailAction(token, plan) {
  if (plan.action === 'gmail.newlabel') {
    const result = await gmailFetch(token, '/labels', { fields: 'id' }, { name: plan.label, labelListVisibility: 'labelShow', messageListVisibility: 'show' });
    if (!result.id) throw gmailError(502, 'outcome_unknown', 'Gmail did not confirm the new label.');
    return { summary: 'Gmail created the label “' + plan.label + '”.' };
  }
  if (plan.action === 'gmail.draft') {
    const result = await gmailFetch(token, '/drafts', { fields: 'id' }, { message: { raw: rawMail(plan) } });
    if (!result.id) throw gmailError(502, 'outcome_unknown', 'Gmail did not confirm the draft. Check Drafts before trying again.');
    return { summary: 'The draft to ' + plan.to + ' is saved in Gmail. Nothing was sent.' };
  }
  if (plan.action === 'gmail.send' || plan.action === 'gmail.reply') {
    const result = await gmailFetch(token, '/messages/send', { fields: 'id' }, { raw: rawMail(plan), ...(plan.threadId ? { threadId: plan.threadId } : {}) });
    if (!result.id) throw gmailError(502, 'outcome_unknown', 'Gmail did not confirm the send. Check Sent before trying again.');
    return { summary: 'Gmail sent the message to ' + plan.to + '.' };
  }
  if (plan.action === 'gmail.trash' || plan.action === 'gmail.restore') {
    const trash = plan.action === 'gmail.trash', where = trash ? 'moved to Trash' : 'restored';
    if (plan.ids.length > MAX_MESSAGES) {
      await gmailFetch(token, '/messages/batchModify', {}, { ids: plan.ids, [trash ? 'addLabelIds' : 'removeLabelIds']: ['TRASH'] });
      return { summary: 'Gmail ' + where.split(' ')[0] + ' ' + plan.ids.length + ' messages' + (trash ? ' to Trash.' : '.'), completed: plan.ids.length, requested: plan.ids.length };
    }
    const results = await processBatches(plan.ids, async (id) => {
      const result = await gmailFetch(token, '/messages/' + id + (trash ? '/trash' : '/untrash'), { fields: 'id,labelIds' }, null);
      if (result.id !== id || !!result.labelIds?.includes('TRASH') !== trash) {
        throw gmailError(502, 'outcome_unknown', 'Gmail did not confirm the change.');
      }
    });
    const completed = results.filter((item) => item.status === 'fulfilled').length;
    if (!completed && results.every((item) => item.reason?.code === 'reconnect_required')) throw results[0].reason;
    return {
      summary: completed === results.length
        ? trash ? 'Gmail moved ' + completed + (completed === 1 ? ' message' : ' messages') + ' to Trash.'
          : 'Gmail restored ' + completed + (completed === 1 ? ' message.' : ' messages.')
        : 'Gmail confirmed ' + completed + ' of ' + results.length + ' messages ' + where + '. Check Gmail for the rest before retrying.',
      completed, requested: results.length
    };
  }
  const known = LABEL_CHANGES[plan.action];
  await gmailFetch(token, '/messages/batchModify', {}, { ids: plan.ids, ...(known ? known.change : { addLabelIds: [plan.labelId] }) });
  return { summary: 'Gmail ' + (known ? known.done : 'applied the label to') + ' ' + plan.ids.length + (plan.ids.length === 1 ? ' message.' : ' messages.') };
}
