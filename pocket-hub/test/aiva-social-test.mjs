import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { runSocialAction, socialOAuth } from '../functions/_lib/aiva-social.js';

const callback = 'https://app.aivatrading.uk/api/aiva-accounts';
const google = { GOOGLE_OAUTH_CLIENT_ID: 'google-client', GOOGLE_OAUTH_CLIENT_SECRET: 'google-secret', AIVA_YOUTUBE_API_KEY: 'api-key' };
const meta = { AIVA_META_APP_ID: 'meta-app', AIVA_META_APP_SECRET: 'meta-secret', AIVA_META_GRAPH_VERSION: 'v24.0' };
const youtubeScope = 'https://www.googleapis.com/auth/youtube.readonly';
const channelId = `UC${'a'.repeat(22)}`;
const originalFetch = globalThis.fetch;

function mock(...steps) {
  let index = 0;
  globalThis.fetch = async (url, options) => {
    assert.ok(index < steps.length, `Unexpected call ${url}`);
    assert.equal(options.redirect, 'manual');
    return steps[index++](new URL(url), options);
  };
  return () => assert.equal(index, steps.length, 'All expected provider requests ran');
}

const response = (body, status = 200) => Response.json(body, { status });
const verifyGraphToken = (url, options, token) => {
  assert.equal(url.origin, 'https://graph.facebook.com');
  assert.equal(options.headers.Authorization, `Bearer ${token}`);
  assert.equal(url.searchParams.get('appsecret_proof'), createHmac('sha256', meta.AIVA_META_APP_SECRET).update(token).digest('hex'));
};

try {
  assert.equal(socialOAuth({}, 'youtube', callback), null);
  assert.equal(socialOAuth({}, 'facebook', callback), null);
  assert.equal(socialOAuth(google, 'other', callback), null);
  await assert.rejects(runSocialAction({}, 'youtube.search', { query: 'music' }), { status: 401, code: 'reconnect_required' });
  await assert.rejects(runSocialAction(google, 'youtube.search', { query: ' ' }), { status: 400, code: 'invalid_action' });
  await assert.rejects(runSocialAction(meta, 'facebook.posts', { pageId: '123?fields=access_token' }, 'user-token'), { status: 400 });
  await assert.rejects(runSocialAction(meta, 'facebook.publish', {}, 'user-token'), { status: 400 });

  let check = mock((url, options) => {
    assert.equal(url.href, 'https://www.googleapis.com/youtube/v3/search?part=snippet&type=video&q=piano+%26+jazz&maxResults=6&fields=items%28id%28videoId%29%2Csnippet%28title%2CchannelTitle%29%29');
    assert.deepEqual(options.headers, { 'X-Goog-Api-Key': 'api-key' });
    return response({ items: [{ id: { videoId: '12345678901' }, snippet: { title: 'Piano &amp; Jazz', channelTitle: 'Music' } },
      { id: { videoId: 'javascript:' }, snippet: { title: 'Invalid ID' } }] });
  });
  assert.deepEqual(await runSocialAction(google, 'youtube.search', { query: ' piano & jazz ' }), {
    summary: 'YouTube search results',
    items: [{ id: '12345678901', label: 'Piano & Jazz', detail: 'Music', url: 'https://www.youtube.com/watch?v=12345678901' }]
  });
  check();

  const youtube = socialOAuth(google, 'youtube', callback);
  assert.equal(youtube.params.scope, youtubeScope);
  assert.equal(youtube.params.redirect_uri, callback);
  assert.equal(youtube.params.access_type, 'offline');
  check = mock((url, options) => {
    assert.equal(url.href, 'https://oauth2.googleapis.com/token');
    assert.equal(options.method, 'POST');
    assert.equal(options.body.get('code_verifier'), 'pkce-verifier');
    assert.equal(options.body.get('grant_type'), 'authorization_code');
    assert.equal(options.body.get('redirect_uri'), callback);
    return response({ scope: youtubeScope, access_token: 'video-token', refresh_token: 'refresh', expires_in: 3600 });
  }, (url, options) => {
    assert.equal(url.pathname, '/youtube/v3/channels');
    assert.equal(url.searchParams.get('mine'), 'true');
    assert.deepEqual(options.headers, { Authorization: 'Bearer video-token' });
    return response({ items: [{ id: channelId, snippet: { title: 'My Channel' } }] });
  });
  const connected = await youtube.exchange('code', 'pkce-verifier');
  assert.equal(connected.accountLabel, 'My Channel');
  assert.equal(connected.refreshToken, 'refresh');
  check();

  check = mock((url, options) => {
    assert.equal(options.body.get('grant_type'), 'refresh_token');
    assert.equal(options.body.get('refresh_token'), 'refresh');
    return response({ access_token: 'video-token-new', expires_in: 3600 });
  });
  const refreshed = await youtube.refresh(connected);
  assert.equal(refreshed.accessToken, 'video-token-new');
  assert.equal(refreshed.refreshToken, 'refresh');
  assert.equal(refreshed.accountLabel, 'My Channel');
  check();

  check = mock(() => response({ scope: 'unrelated-scope', access_token: 'video-token', refresh_token: 'refresh' }));
  await assert.rejects(youtube.exchange('code', 'pkce-verifier'), { code: 'provider_permissions' });
  check();

  check = mock(() => response({ error: { errors: [{ reason: 'quotaExceeded' }] } }, 403));
  await assert.rejects(runSocialAction(google, 'youtube.search', { query: 'piano' }), { status: 429, code: 'provider_limit' });
  check();

  const facebook = socialOAuth(meta, 'facebook', callback);
  assert.equal(facebook.pkce, false);
  assert.equal(facebook.params.scope, 'pages_show_list,pages_read_engagement');
  check = mock((url) => {
    assert.equal(url.pathname, '/v24.0/oauth/access_token');
    assert.equal(url.searchParams.get('code'), 'code');
    assert.equal(url.searchParams.get('redirect_uri'), callback);
    return response({ access_token: 'short-token' });
  }, (url) => {
    assert.equal(url.searchParams.get('grant_type'), 'fb_exchange_token');
    assert.equal(url.searchParams.get('fb_exchange_token'), 'short-token');
    return response({ access_token: 'user-token', expires_in: 5184000 });
  }, (url, options) => {
    verifyGraphToken(url, options, 'user-token');
    assert.equal(url.pathname, '/v24.0/me/permissions');
    return response({ data: [{ permission: 'pages_show_list', status: 'granted' }, { permission: 'pages_read_engagement', status: 'granted' }] });
  }, (url, options) => {
    verifyGraphToken(url, options, 'user-token');
    assert.equal(url.pathname, '/v24.0/me');
    return response({ name: 'Page administrator' });
  });
  assert.equal((await facebook.exchange('code')).accountLabel, 'Page administrator');
  check();

  check = mock((url, options) => {
    verifyGraphToken(url, options, 'user-token');
    assert.equal(url.searchParams.get('fields'), 'id,name');
    return response({ data: [{ id: '123', name: 'Shop Page', access_token: 'unexpected-token' }] });
  });
  const pages = await runSocialAction(meta, 'facebook.pages', {}, 'user-token');
  assert.equal(pages.items[0].url, 'https://www.facebook.com/123');
  assert.doesNotMatch(JSON.stringify(pages), /unexpected-token|user-token/);
  check();

  check = mock((url) => {
    assert.equal(url.pathname, '/v24.0/me/accounts');
    return response({ data: [{ id: '12', name: 'First Page' }, { id: '13', name: 'Second Page' }] });
  });
  const choose = await runSocialAction(meta, 'facebook.posts', {}, 'user-token');
  assert.match(choose.summary, /Choose a Facebook Page/);
  assert.equal(choose.items.length, 2);
  check();

  check = mock((url) => {
    assert.equal(url.searchParams.get('fields'), 'id,name,access_token');
    return response({ data: [{ id: '12', name: 'First Page' }], paging: { next: 'https://example.test/read-token', cursors: { after: 'next-page' } } });
  }, (url) => {
    assert.equal(url.origin + url.pathname, 'https://graph.facebook.com/v24.0/me/accounts');
    assert.equal(url.searchParams.get('after'), 'next-page');
    return response({ data: [{ id: '13', name: 'Second Page', access_token: 'page-token' }] });
  }, (url, options) => {
    verifyGraphToken(url, options, 'page-token');
    assert.equal(url.pathname, '/v24.0/13/posts');
    return response({ data: [{ id: '13_45', message: 'Official news', created_time: '2026-12-04T00:00:00+0000' },
      { id: '12_45', message: 'Other Page' }] });
  });
  const posts = await runSocialAction(meta, 'facebook.posts', { pageId: '13' }, 'user-token');
  assert.deepEqual(posts, { summary: 'Recent posts from Second Page', items: [
    { id: '13_45', label: 'Official news', detail: '2026-12-04', url: 'https://www.facebook.com/13/posts/45' }
  ] });
  check();

  check = mock(() => response({ data: [{ id: '12', access_token: 'page-token' }] }));
  await assert.rejects(runSocialAction(meta, 'facebook.posts', { pageId: '13' }, 'user-token'), { status: 404 });
  check();

  check = mock((url, options) => {
    verifyGraphToken(url, options, 'user-token');
    assert.equal(url.pathname, '/v24.0/me/permissions');
    assert.equal(options.method, 'DELETE');
    return response({ success: true });
  });
  await facebook.revoke({ accessToken: 'user-token' });
  check();
} finally {
  globalThis.fetch = originalFetch;
}

console.log('aiva social provider tests passed');
