/* Official read-only YouTube and Facebook Page actions. Provider credentials stay on the server. */

const YOUTUBE_API = 'https://www.googleapis.com/youtube/v3/';
const YOUTUBE_SCOPE = 'https://www.googleapis.com/auth/youtube.readonly';
const META_PERMISSIONS = ['pages_show_list', 'pages_read_engagement'];
const META_VERSION = 'v24.0';
const MAX_ITEMS = 10;

class SocialError extends Error {
  constructor(code, message, status = 400) {
    super(message);
    this.code = code;
    this.status = status;
  }
}

function reconnect(provider) {
  return new SocialError('reconnect_required', `Reconnect ${provider} to continue.`, 401);
}

async function providerJson(url, options, provider) {
  let response;
  let data;
  try {
    response = await fetch(url, { ...options, redirect: 'manual', signal: AbortSignal.timeout(9000) });
    data = await response.json();
  } catch {
    throw new SocialError('provider_unavailable', `${provider} is temporarily unavailable.`, 502);
  }
  if (response.ok && data && !data.error) return data;
  const fail = (why, error) => Object.assign(error, { reason: why });
  if (data?.error === 'invalid_client' || data?.error === 'unauthorized_client') throw fail('setup', new SocialError('provider_unavailable', `${provider} did not accept Aiva’s app details.`, 502));
  if (data?.error === 'invalid_grant') throw fail('expired', reconnect(provider));
  if (/accessNotConfigured|SERVICE_DISABLED/.test(JSON.stringify(data?.error || ''))) throw fail('api', new SocialError('provider_unavailable', `The ${provider} API is switched off in Aiva’s developer project.`, 503));
  if (response.status === 401 || data?.error?.code === 190 || data?.error === 'invalid_grant') {
    throw reconnect(provider);
  }
  const reason = data?.error?.errors?.[0]?.reason;
  if (response.status === 429 || reason === 'quotaExceeded' || reason === 'dailyLimitExceeded') {
    throw new SocialError('provider_limit', `${provider} has reached its request limit. Try again later.`, 429);
  }
  if (reason === 'insufficientPermissions' || [10, 200].includes(data?.error?.code)) {
    throw new SocialError('provider_permissions', `${provider} declined a required permission. Check the account connection and try again.`, 403);
  }
  throw new SocialError('provider_unavailable', `${provider} could not complete the request.`, 502);
}

function text(value, max) {
  return typeof value === 'string' ? value.trim().slice(0, max) : '';
}

function list(data) {
  return Array.isArray(data) ? data : [];
}

function youtubeText(value, max) {
  const entities = { amp: '&', quot: '"', apos: "'", lt: '<', gt: '>' };
  return text(value, max * 2).replace(/&(amp|quot|apos|lt|gt|#39);/g,
    (_match, entity) => entities[entity] || "'").slice(0, max);
}

function youtube(env, path, params, accessToken) {
  const url = new URL(path, YOUTUBE_API);
  url.search = new URLSearchParams(params);
  const headers = accessToken ? { Authorization: `Bearer ${accessToken}` } : { 'X-Goog-Api-Key': env.AIVA_YOUTUBE_API_KEY };
  return providerJson(url, { headers }, 'YouTube');
}

async function youtubeChannels(env, accessToken) {
  const data = await youtube(env, 'channels', {
    part: 'snippet', mine: 'true', maxResults: String(MAX_ITEMS), fields: 'items(id,snippet(title,description))'
  }, accessToken);
  return list(data.items).filter((item) => /^UC[A-Za-z0-9_-]{22}$/.test(item?.id || '')).map(({ id, snippet }) => ({
    id, label: youtubeText(snippet?.title, 150) || 'YouTube channel', detail: youtubeText(snippet?.description, 240),
    url: `https://www.youtube.com/channel/${id}`
  })).slice(0, MAX_ITEMS);
}

async function youtubeSearch(env, args, accessToken) {
  const query = text(args?.query, 180);
  if (!query) throw new SocialError('invalid_action', 'Enter what you want to search for on YouTube.');
  if (!env.AIVA_YOUTUBE_API_KEY && !accessToken) throw reconnect('YouTube');
  const data = await youtube(env, 'search', {
    part: 'snippet', type: 'video', q: query, maxResults: '6', fields: 'items(id(videoId),snippet(title,channelTitle))'
  }, accessToken);
  const items = list(data.items).filter((item) => /^[A-Za-z0-9_-]{11}$/.test(item?.id?.videoId || ''))
    .slice(0, 6).map(({ id: { videoId }, snippet }) => ({
      id: videoId, label: youtubeText(snippet?.title, 150) || 'YouTube video', detail: youtubeText(snippet?.channelTitle, 100),
      url: `https://www.youtube.com/watch?v=${videoId}`
    }));
  return { summary: items.length ? 'YouTube search results' : 'YouTube did not return videos for that search.', items };
}

function googleOAuth(env, callback) {
  const { GOOGLE_OAUTH_CLIENT_ID: clientId, GOOGLE_OAUTH_CLIENT_SECRET: clientSecret } = env;
  if (!clientId || !clientSecret) return null;
  const token = async (params) => {
    const result = await providerJson('https://oauth2.googleapis.com/token', {
      method: 'POST', body: new URLSearchParams({ client_id: clientId, client_secret: clientSecret, ...params })
    }, 'YouTube');
    if (!result.access_token) throw reconnect('YouTube');
    if (typeof result.scope === 'string' && !result.scope.split(/\s+/).includes(YOUTUBE_SCOPE)) {
      throw new SocialError('provider_permissions', 'Grant YouTube read access to complete the connection.', 403);
    }
    return {
      accessToken: result.access_token, refreshToken: result.refresh_token,
      expiresAt: Date.now() + (Number(result.expires_in) || 3600) * 1000
    };
  };
  return {
    authorizeUrl: 'https://accounts.google.com/o/oauth2/v2/auth',
    params: { client_id: clientId, redirect_uri: callback, response_type: 'code', scope: YOUTUBE_SCOPE,
      access_type: 'offline', prompt: 'consent select_account' },
    async exchange(code, verifier) {
      const tokens = await token({ code, code_verifier: verifier, grant_type: 'authorization_code', redirect_uri: callback });
      if (!tokens.refreshToken) throw reconnect('YouTube');
      const channels = await youtubeChannels(env, tokens.accessToken);
      return { ...tokens, accountLabel: channels[0]?.label || 'YouTube account' };
    },
    async refresh(tokens) {
      if (!tokens.refreshToken) throw reconnect('YouTube');
      const result = await token({ grant_type: 'refresh_token', refresh_token: tokens.refreshToken });
      return { ...tokens, ...result, refreshToken: result.refreshToken || tokens.refreshToken };
    }
  };
}

function graphVersion(env) {
  const version = env.AIVA_META_GRAPH_VERSION;
  return /^v[0-9]{1,2}\.0$/.test(version || '') ? version : META_VERSION;
}

function graphUrl(env, path, params = {}) {
  const url = new URL(`https://graph.facebook.com/${graphVersion(env)}/${path}`);
  url.search = new URLSearchParams(params);
  return url;
}

async function graph(env, path, params, accessToken, method = 'GET') {
  if (!env.AIVA_META_APP_SECRET) throw new SocialError('provider_unavailable', 'Facebook is not configured.', 503);
  if (!accessToken) throw reconnect('Facebook');
  const encoder = new TextEncoder();
  const secret = await crypto.subtle.importKey('raw', encoder.encode(env.AIVA_META_APP_SECRET),
    { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const proof = Array.from(new Uint8Array(await crypto.subtle.sign('HMAC', secret, encoder.encode(accessToken))),
    (byte) => byte.toString(16).padStart(2, '0')).join('');
  return providerJson(graphUrl(env, path, { ...params, appsecret_proof: proof }),
    { method, headers: { Authorization: `Bearer ${accessToken}` } }, 'Facebook');
}

function metaOAuth(env, callback) {
  const { AIVA_META_APP_ID: appId, AIVA_META_APP_SECRET: appSecret } = env;
  if (!appId || !appSecret) return null;
  const token = (params) => providerJson(graphUrl(env, 'oauth/access_token', {
    client_id: appId, client_secret: appSecret, ...params
  }), {}, 'Facebook');
  return {
    pkce: false,
    authorizeUrl: `https://www.facebook.com/${graphVersion(env)}/dialog/oauth`,
    params: { client_id: appId, redirect_uri: callback, response_type: 'code', scope: META_PERMISSIONS.join(','), auth_type: 'rerequest' },
    async exchange(code) {
      const initial = await token({ code, redirect_uri: callback });
      if (!initial.access_token) throw reconnect('Facebook');
      const extended = await token({ grant_type: 'fb_exchange_token', fb_exchange_token: initial.access_token });
      const accessToken = extended.access_token;
      if (!accessToken) throw reconnect('Facebook');
      const permissions = await graph(env, 'me/permissions', {}, accessToken);
      const granted = new Set(list(permissions.data).filter((item) => item?.status === 'granted').map((item) => item.permission));
      if (!META_PERMISSIONS.every((permission) => granted.has(permission))) {
        throw new SocialError('provider_permissions', 'Grant both requested Facebook Page permissions to complete the connection.', 403);
      }
      const account = await graph(env, 'me', { fields: 'name' }, accessToken);
      return {
        accessToken, accountLabel: text(account.name, 120) || 'Facebook account',
        expiresAt: Date.now() + (Number(extended.expires_in) || 60 * 24 * 3600) * 1000
      };
    },
    async refresh() { throw reconnect('Facebook'); },
    async revoke(tokens) { await graph(env, 'me/permissions', {}, tokens.accessToken, 'DELETE'); }
  };
}

export function socialOAuth(env, provider, callback) {
  if (provider === 'youtube') return googleOAuth(env, callback);
  if (provider === 'facebook') return metaOAuth(env, callback);
  return null;
}

const isPageId = (value) => typeof value === 'string' && /^[0-9]{1,30}$/.test(value);

async function facebookAccounts(env, accessToken, pageId, includePageToken) {
  const pages = new Map();
  let after = '';
  const limit = !includePageToken ? MAX_ITEMS : 50;
  for (let index = 0; index < 5; index++) {
    const result = await graph(env, 'me/accounts', {
      fields: includePageToken ? 'id,name,access_token' : 'id,name', limit: String(limit), ...(after ? { after } : {})
    }, accessToken);
    for (const page of list(result.data)) if (isPageId(page?.id)) pages.set(page.id, page);
    if (pageId && pages.has(pageId)) return [pages.get(pageId)];
    if (!includePageToken && pages.size >= MAX_ITEMS) break;
    if (!pageId && includePageToken && pages.size > 1) break;
    if (!result.paging?.next) break;
    const cursor = result.paging.cursors?.after;
    if (typeof cursor !== 'string' || !cursor || cursor.length > 1000 || cursor === after || index === 4) {
      throw new SocialError('provider_limit', 'Facebook returned more Pages than Aiva can verify in one request.', 409);
    }
    after = cursor;
  }
  return pageId ? [] : [...pages.values()];
}

const pageItem = (page) => ({ id: page.id, label: text(page.name, 150) || `Facebook Page ${page.id}`,
  url: `https://www.facebook.com/${page.id}` });

async function facebookPosts(env, args, accessToken) {
  const pageId = args?.pageId;
  if (pageId !== undefined && !isPageId(pageId)) throw new SocialError('invalid_action', 'Use a Page ID from your Facebook Page list.');
  const pages = await facebookAccounts(env, accessToken, pageId, true);
  if (!pages.length) throw new SocialError('page_unavailable', 'Facebook did not return a matching authorized Page.', 404);
  if (pages.length > 1) return {
    summary: 'Choose a Facebook Page and include its Page ID in your request for posts.',
    items: pages.slice(0, MAX_ITEMS).map((page) => ({ ...pageItem(page), detail: `Page ID ${page.id}` }))
  };
  const [page] = pages;
  if (typeof page.access_token !== 'string' || !page.access_token) {
    throw new SocialError('provider_permissions', 'The connected account could not read posts for that Facebook Page.', 403);
  }
  const data = await graph(env, `${page.id}/posts`, { fields: 'id,message,created_time', limit: '6' }, page.access_token);
  const items = list(data.data).slice(0, 6).flatMap((post) => {
    const [id, postId, rest] = typeof post?.id === 'string' ? post.id.split('_') : [];
    if (id !== page.id || !isPageId(postId) || rest !== undefined) return [];
    return [{ id: post.id, label: text(post.message, 300) || 'Facebook Page post', detail: text(post.created_time, 10),
      url: `https://www.facebook.com/${id}/posts/${postId}` }];
  });
  return { summary: items.length ? `Recent posts from ${pageItem(page).label}` : 'Facebook returned no posts for that Page.', items };
}

export async function runSocialAction(env, action, args, accessToken) {
  switch (action) {
    case 'youtube.search': return youtubeSearch(env, args, accessToken);
    case 'youtube.channels': {
      if (!accessToken) throw reconnect('YouTube');
      const items = await youtubeChannels(env, accessToken);
      return { summary: items.length ? 'Your connected YouTube channels' : 'YouTube returned no channel for the connected account.', items };
    }
    case 'facebook.pages': {
      const pages = await facebookAccounts(env, accessToken, undefined, false);
      const items = pages.slice(0, MAX_ITEMS).map((page) => ({ ...pageItem(page), detail: `Page ID ${page.id}` }));
      return { summary: items.length ? 'Your authorized Facebook Pages' : 'Facebook returned no authorized Pages.', items };
    }
    case 'facebook.posts': return facebookPosts(env, args, accessToken);
    default: throw new SocialError('invalid_action', 'That social account action is unavailable.');
  }
}
