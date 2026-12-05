import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { provisionAssistant } from '../scripts/provision-assistant.mjs';

const projectPath = '/pages/projects/aiva-pocket-hub';
const databasePath = '/d1/database';
const encryptionName = 'AIVA_ACCOUNT_ENCRYPTION_KEY';
const id = '12345678-1234-5678-9012-1234567890ab';
const original = 'name = "aiva-pocket-hub"\n';
const accountId = 'a'.repeat(32);
const testToken = 'fixture-authorization';

function runFixture(t, options) {
  const dir = mkdtempSync(join(tmpdir(), 'aiva-assistant-provision-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const configPath = join(dir, 'wrangler.toml');
  writeFileSync(configPath, original);
  const calls = [];
  const logs = [];
  const env = {
    CLOUDFLARE_ACCOUNT_ID: accountId, CLOUDFLARE_API_TOKEN: testToken, ...options.env
  };

  const fetcher = async (url, init) => {
    assert.equal(new URL(url).origin, 'https://api.cloudflare.com');
    assert.equal(init.headers.Authorization, 'Bearer ' + testToken);
    const path = url.split('/accounts/' + accountId)[1];
    const body = init.body ? JSON.parse(init.body) : undefined;
    calls.push({ path, method: init.method, body });
    const result = options.cloud({ path, method: init.method, body });
    return result instanceof Response ? result : Response.json({ success: true, result });
  };
  const applyMigration = () => {
    assert.match(readFileSync(configPath, 'utf8'), /binding = "AIVA_ASSISTANT_DB"/);
    calls.push({ migration: true });
    return options.migrate !== false;
  };
  const run = () => provisionAssistant({ configPath, env, fetcher, applyMigration, log: (message) => logs.push(message) });
  return { run, calls, logs, config: () => readFileSync(configPath, 'utf8') };
}

const project = (production) => ({
  name: 'aiva-pocket-hub', production_branch: 'main',
  deployment_configs: { production: { wrangler_config_hash: 'fixture-hash', ...production } }
});

test('creates the dedicated database, migrates it and sets one encrypted Pages secret', async (t) => {
  const fixture = runFixture(t, { cloud({ path, method, body }) {
    if (path === projectPath && method === 'GET') return project();
    if (path.startsWith(databasePath + '?')) return [{ name: 'aiva_orders', uuid: id }];
    if (path === databasePath && method === 'POST') {
      assert.deepEqual(body, { name: 'aiva_assistant' });
      return { name: 'aiva_assistant', uuid: id };
    }
    if (path === projectPath && method === 'PATCH') {
      const config = body.deployment_configs.production;
      assert.equal(config.wrangler_config_hash, 'fixture-hash');
      assert.deepEqual(Object.keys(config.env_vars), [encryptionName]);
      assert.equal(config.env_vars[encryptionName].type, 'secret_text');
      assert.equal(Buffer.from(config.env_vars[encryptionName].value, 'base64').length, 32);
      return project();
    }
    assert.fail('Unexpected Cloudflare request ' + path);
  } });
  assert.equal(await fixture.run(), true);
  assert.match(fixture.config(), /database_id = "12345678-1234-5678-9012-1234567890ab"/);
  assert.equal(fixture.calls.at(-2).migration, true);
  const value = fixture.calls.at(-1).body.deployment_configs.production.env_vars[encryptionName].value;
  assert.ok(fixture.logs.every((line) => !line.includes(value) && !line.includes(testToken)));
});

test('reuses an already bound assistant database and never rotates its secret', async (t) => {
  const fixture = runFixture(t, { cloud({ path, method }) {
    assert.equal(method, 'GET');
    if (path === projectPath) return project({
      d1_databases: { AIVA_ASSISTANT_DB: { id } }, env_vars: { [encryptionName]: { type: 'secret_text' } }
    });
    if (path === databasePath + '/' + id) return { name: 'aiva_assistant', uuid: id };
    assert.fail('Unexpected Cloudflare request ' + path);
  } });
  assert.equal(await fixture.run(), true);
  assert.ok(fixture.calls.at(-1).migration);
});

test('leaves a new binding disabled when D1 access is denied', async (t) => {
  const fixture = runFixture(t, { cloud({ path, method }) {
    assert.equal(method, 'GET');
    if (path === projectPath) return project();
    return Response.json({ success: false }, { status: 403 });
  } });
  assert.equal(await fixture.run(), false);
  assert.equal(fixture.config(), original);
  assert.ok(fixture.logs.some((line) => line.includes('HTTP 403')));
});

test('rejects a payment database override without changing the active assistant binding', async (t) => {
  const invalidId = '12345678-1234-5678-9012-1234567890ac';
  const fixture = runFixture(t, { env: { DATABASE_ID: invalidId }, cloud({ path, method }) {
    assert.equal(method, 'GET');
    if (path === projectPath) return project({ d1_databases: { AIVA_ASSISTANT_DB: { id } } });
    if (path === databasePath + '/' + invalidId) return { name: 'aiva_orders', uuid: invalidId };
    assert.fail('Unexpected Cloudflare request ' + path);
  } });
  assert.equal(await fixture.run(), false);
  assert.match(fixture.config(), new RegExp(id));
  assert.ok(!fixture.config().includes(invalidId));
  assert.ok(!fixture.calls.some((call) => call.migration));
});
