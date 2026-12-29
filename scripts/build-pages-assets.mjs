#!/usr/bin/env node
/* Pages deploy does not honor .assetsignore. Build an explicit upload directory.
   No deployment, credentials, or configuration changes are performed here. */
import { readdirSync, statSync, mkdirSync, copyFileSync, rmSync, existsSync, writeFileSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';

const root = resolve(fileURLToPath(new URL('../', import.meta.url)));
const output = join(root, '.pages-output');
if (existsSync(join(root, '_worker.js'))) throw Error('Refusing to package a root _worker.js.');
rmSync(output, { recursive: true, force: true });
mkdirSync(output, { recursive: true });
const copy = (relative) => {
  const source = join(root, relative);
  if (!statSync(source).isFile()) throw Error('Expected regular file: ' + relative);
  mkdirSync(resolve(output, relative, '..'), { recursive: true });
  copyFileSync(source, join(output, relative));
};
for (const entry of readdirSync(root, { withFileTypes: true })) {
  if (entry.isFile() && /^[a-z0-9-]+\.html$/.test(entry.name)) copy(entry.name);
}
for (const relative of ['robots.txt', 'sitemap.xml', '_headers', '_routes.json',
  'data/aiva-products.json']) copy(relative);
for (const entry of readdirSync(join(root, 'assets'), { withFileTypes: true })) {
  if (entry.isFile() && /^[a-zA-Z0-9_-]+\.(css|js|svg|webp|png|jpe?g|avif|gif|woff2?)$/.test(entry.name)) {
    copy('assets/' + entry.name);
  }
}
// Aiva Translate dictionaries: source.json plus one file per language offered by the selector.
for (const entry of readdirSync(join(root, 'i18n'), { withFileTypes: true })) {
  if (entry.isFile() && /^(source|[a-z]{2,3}(-[A-Z]{2})?)\.json$/.test(entry.name)) copy('i18n/' + entry.name);
}
for (const entry of readdirSync(join(root, 'merchant-tools'), { withFileTypes: true })) {
  if (entry.isFile() && /^[a-z0-9-]+\.html$/.test(entry.name)) copy('merchant-tools/' + entry.name);
}
// Wrangler recognizes this special source directory and bundles it as Functions;
// it does not upload it as ordinary static files.
for (const directory of ['functions/api', 'functions/_lib']) {
  for (const entry of readdirSync(join(root, directory), { withFileTypes: true })) {
    if (entry.isFile() && /^[a-z0-9-]+\.js$/.test(entry.name)) copy(directory + '/' + entry.name);
  }
}
// Aiva Weather: one implementation shared with the Aiva app (pocket-hub), so the website and app.aivatrading.uk
// always run the same code.
const copyFrom = (from, to) => {
  const source = join(root, from);
  if (!statSync(source).isFile()) throw Error('Expected regular file: ' + from);
  mkdirSync(resolve(output, to, '..'), { recursive: true });
  copyFileSync(source, join(output, to));
};
// The /api/weather Function is bundled by Wrangler from the repository's functions/ directory and imports the
// shared library from pocket-hub/ directly, so only the page script is copied here.
copyFrom('pocket-hub/public/aiva-weather.js', 'assets/aiva-weather.js');
for (const excluded of ['.github', '.git', 'deploy', '.dev.vars', '.env', '_archive', 'README.md',
  'wrangler.toml', 'scripts', 'package.json', 'ORDER-DATABASE-SETUP.sql']) {
  assert.equal(existsSync(join(output, excluded)), false, 'Private source copied: ' + excluded);
}
for (const required of ['index.html', 'shop.html', 'assets/aiva-commerce.js',
  'functions/api/shop-status.js', 'functions/_lib/commerce.js', 'i18n/source.json', 'functions/api/translate.js',
  'weather.html', 'assets/aiva-weather.js', 'assets/aiva-live.js', 'assets/aiva-see.js', 'functions/_lib/see.js', 'functions/_lib/fresh.js', 'functions/_lib/kurdish.js', 'functions/api/live-stt.js', 'functions/api/live-tts.js', 'functions/api/live-media.js', 'pay.html', 'pay-receipt.html', 'assets/aiva-pay.js', 'assets/aiva-qr.js',
  'assets/aiva-pay-qr.svg', 'assets/aiva-pay-qr.png', 'functions/_lib/aiva-pay.js', 'functions/api/pay-checkout.js', 'functions/api/admin-pay-setup.js', 'functions/api/pay-refund.js', 'merchant-tools/payments.html',
  'merchant-tools/tap.html', 'assets/aiva-tap.js', 'assets/aiva-tap.css', 'functions/_lib/tap-to-pay.js', 'functions/api/tap-config.js', 'functions/api/tap-check.js']) {
  assert.ok(existsSync(join(output, required)), 'Missing deployment file: ' + required);
}
console.log('Pages upload directory built and checked: .pages-output (no repository metadata, scripts, docs or archives).');
writeFileSync(join(output, 'deployment.json'), JSON.stringify({
  revision: /^[a-f0-9]{40}$/.test(process.env.GITHUB_SHA || '') ? process.env.GITHUB_SHA : 'unreleased'
}) + '\n');
