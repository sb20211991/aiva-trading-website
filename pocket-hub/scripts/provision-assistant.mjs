// Production Pages-only provisioning. Keep the assistant database separate from payment data.
import { randomBytes } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const projectName = 'aiva-pocket-hub';
const databaseName = 'aiva_assistant';
const bindingName = 'AIVA_ASSISTANT_DB';
const secretName = 'AIVA_ACCOUNT_ENCRYPTION_KEY';
const isUuid = (value) => typeof value === 'string' && /^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i.test(value);

function makeCloudflareClient({ accountId, token, fetcher }) {
  return async (path, method = 'GET', payload) => {
    const response = await fetcher('https://api.cloudflare.com/client/v4/accounts/' + accountId + path, {
      method,
      headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
      body: payload === undefined ? undefined : JSON.stringify(payload),
      redirect: 'error',
      signal: AbortSignal.timeout(15000)
    });
    const envelope = await response.json().catch(() => null);
    if (!response.ok || !envelope?.success) {
      throw Object.assign(new Error(`Cloudflare returned HTTP ${response.status}.`), { status: response.status });
    }
    return envelope.result;
  };
}

async function namedDatabase(request, explicitId) {
  if (explicitId) {
    if (!isUuid(explicitId)) throw new Error('AIVA_ASSISTANT_DB_ID must be a UUID.');
    const database = await request('/d1/database/' + explicitId);
    if (database?.name !== databaseName || database.uuid !== explicitId) {
      throw new Error('The configured UUID does not identify the dedicated assistant database.');
    }
    return explicitId;
  }
  const lookup = async () => {
    const list = await request('/d1/database?name=aiva_assistant&per_page=100');
    if (!Array.isArray(list)) throw new Error('Cloudflare did not return a database list.');
    return list.find((database) => database?.name === databaseName && isUuid(database.uuid))?.uuid;
  };
  const current = await lookup();
  if (current) return current;
  try {
    const database = await request('/d1/database', 'POST', { name: databaseName });
    if (database?.name !== databaseName || !isUuid(database.uuid)) {
      throw new Error('Cloudflare did not confirm the dedicated assistant database.');
    }
    return database.uuid;
  } catch (error) {
    // Another setup run can win the create race. Reuse its database.
    if (error.status === 409) {
      const created = await lookup();
      if (created) return created;
    }
    throw error;
  }
}

function configuration(id) {
  return '\n[[env.production.d1_databases]]\n'
    + `binding = "${bindingName}"\ndatabase_name = "${databaseName}"\ndatabase_id = "${id}"\nmigrations_dir = "migrations"\n`;
}

function migrate() {
  return spawnSync('npx', ['--yes', 'wrangler@4', 'd1', 'migrations', 'apply', bindingName, '--env', 'production', '--remote'],
    { stdio: 'inherit' }).status === 0;
}

export async function provisionAssistant({
  env = process.env, fetcher = fetch, configPath = 'wrangler.toml',
  applyMigration = migrate, log = console.log
} = {}) {
  const accountId = env.CLOUDFLARE_ACCOUNT_ID?.trim();
  const token = env.CLOUDFLARE_API_TOKEN?.trim();
  if (!/^[a-f\d]{32}$/i.test(accountId || '') || !token) {
    log('::warning::Cloudflare deployment credentials are unavailable for assistant storage.');
    return false;
  }
  const request = makeCloudflareClient({ accountId, token, fetcher });
  const pagesPath = '/pages/projects/' + projectName;
  let production;
  try {
    const project = await request(pagesPath);
    production = project?.deployment_configs?.production;
    if (project?.name !== projectName || project.production_branch !== 'main' || !production) {
      throw new Error('Unexpected Cloudflare Pages project or production branch.');
    }
  } catch (error) {
    log(`::warning::Could not verify the Pocket Hub Pages project. ${error.message}`);
    return false;
  }

  const existingBinding = production.d1_databases?.[bindingName]?.id;
  const existingId = isUuid(existingBinding) ? existingBinding : '';
  const original = readFileSync(configPath, 'utf8');
  const bind = (id) => writeFileSync(configPath, original + (id ? configuration(id) : ''));
  try {
    const databaseId = await namedDatabase(request, env.DATABASE_ID?.trim() || existingId);
    bind(databaseId);
    if (!applyMigration()) throw new Error('The D1 migration failed. Check that the deployment token has D1 Edit access.');
  } catch (error) {
    // Deploy the core app even when D1 permissions are missing. Preserve any active connection database.
    bind(existingId);
    log(`::warning::Could not prepare assistant storage. ${error.message}`);
    return false;
  }
  log('Dedicated assistant database bound and migrated.');

  const deployedKey = production.env_vars?.[secretName];
  if (deployedKey?.type === 'secret_text') {
    log('Existing assistant encryption secret preserved.');
    return true;
  }
  if (deployedKey) {
    log('::warning::The assistant encryption key must be stored as a Pages secret.');
    return false;
  }
  const key = env.AIVA_ACCOUNT_ENCRYPTION_KEY?.trim() || randomBytes(32).toString('base64');
  if (!/^[A-Za-z0-9+/]{43}=$/.test(key) || Buffer.from(key, 'base64').length !== 32) {
    log('::warning::AIVA_ACCOUNT_ENCRYPTION_KEY must be a base64-encoded 32-byte secret.');
    return false;
  }
  try {
    // The Pages API supports updating one encrypted variable without reading or replacing others.
    await request(pagesPath, 'PATCH', { deployment_configs: { production: {
      env_vars: { [secretName]: { value: key, type: 'secret_text' } },
      wrangler_config_hash: production.wrangler_config_hash
    } } });
    log('Assistant encryption key installed as a Pages secret.');
    return true;
  } catch (error) {
    log(`::warning::Could not install the assistant encryption secret. ${error.message}`);
    return false;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await provisionAssistant().catch(() => console.log('::warning::Assistant storage setup failed unexpectedly.'));
}
