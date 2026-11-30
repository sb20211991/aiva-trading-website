#!/usr/bin/env node
/* Aiva Weather on aivatrading.uk: the page, links and permissions are in place, and the packaged Function runs the
   same library as the app. Run after build:pages. Offline: no provider is contacted (the layers request needs none). */
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = resolve(fileURLToPath(new URL('../', import.meta.url)));
const out = join(root, '.pages-output');
const read = (p) => readFileSync(join(root, p), 'utf8');

const page = read('weather.html');
assert.match(page, /<div id="weather" data-aiva-weather="page">/);
assert.match(page, /src="assets\/aiva-weather\.js/);
assert.match(page, /Aiva Trading Limited/); assert.match(page, /17485509/); assert.match(page, /language-switcher/);
assert.match(page, /<link rel="canonical" href="https:\/\/aivatrading\.uk\/weather\.html">/);
assert.match(read('index.html'), /href="weather\.html"/);
assert.match(read('sitemap.xml'), /weather\.html/);
assert.match(read('_headers'), /geolocation=\(self\)/, 'my-location needs geolocation on our own origin');
assert.match(read('_headers'), /camera=\(\)/, 'other permissions unchanged');

for (const f of ['weather.html', 'assets/aiva-weather.js', 'functions/api/weather/[[path]].js', 'functions/_lib/aiva-weather/weather.js', 'functions/_lib/aiva-weather/emergency.js'])
  assert.ok(existsSync(join(out, f)), 'missing from upload: ' + f);
assert.equal(readFileSync(join(out, 'assets/aiva-weather.js'), 'utf8'), read('pocket-hub/public/aiva-weather.js'), 'website and app must ship the same weather script');
assert.equal(readFileSync(join(out, 'functions/_lib/aiva-weather/weather.js'), 'utf8'), read('pocket-hub/functions/_lib/weather.js'));

const route = await import(pathToFileURL(join(out, 'functions/api/weather/[[path]].js')).href);
const r = await route.onRequestGet({ request: new Request('https://aivatrading.uk/api/weather/layers'), env: {} });
assert.equal(r.status, 200);
const d = await r.json();
assert.ok(d.layers.length >= 3 && d.base.url && d.attribution);
assert.equal(d.grid.available, false, 'forecast maps stay off until the licensed key is set');
assert.equal((await route.onRequestGet({ request: new Request('https://aivatrading.uk/api/weather/forecast'), env: {} })).status, 400);
assert.equal(route.onRequest().status, 405);
console.log('AIVA WEATHER WEBSITE CHECKS PASSED');
