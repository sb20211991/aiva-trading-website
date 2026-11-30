/* Aiva Weather: providers, fallback, honesty labels, alerts and map layers. Offline: every provider reply is a stub
   shaped like the real service's published format. */
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import {
  weatherHandler, forecast, metNorway, openMeteo, weatherApi, fromWmo, fromMetSymbol, fromWeatherApi, apparentTemperature, sunTimes,
  timezoneFor, gdacsUrl, parseMetar, observationsNear, alertsFor, storms, mapLayers, grid, geocode, CONDITIONS, METEOALARM_COUNTRIES, providerOrder,
  capContains, snapBox, gridAllowed
} from '../functions/_lib/weather.js';

const reply = (body, status = 200) => new Response(typeof body === 'string' ? body : JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const stub = (routes, seen = []) => async (url, init) => {
  seen.push({ url: String(url), headers: init?.headers || {} });
  for (const [k, v] of routes) if (String(url).includes(k)) return typeof v === 'function' ? v(String(url)) : v.clone();
  return reply({}, 404);
};
const req = (q) => new Request('https://app.aivatrading.uk' + q);
const H = 3600e3, now = Date.now(), hour0 = Math.floor(now / H) * H;
const isoH = (i) => new Date(hour0 + i * H).toISOString().replace('.000', '');

/* MET Norway Locationforecast 2.0 "complete": 1-hour steps for ~60 h, then 6-hour steps. */
const metReply = () => {
  const ts = [];
  for (let i = 0; i < 60; i++) ts.push({ time: isoH(i), data: { instant: { details: { air_temperature: 10 + (i % 24) / 4, relative_humidity: 70, wind_speed: 5,
    wind_speed_of_gust: 9, wind_from_direction: 220, cloud_area_fraction: 80, air_pressure_at_sea_level: 1012.3, ultraviolet_index_clear_sky: 1.2 } },
    next_1_hours: { summary: { symbol_code: i === 5 ? 'heavyrainandthunder' : 'partlycloudy_day' }, details: { precipitation_amount: i === 5 ? 4 : 0.1, probability_of_precipitation: i === 5 ? 90 : 20 } },
    next_6_hours: { summary: { symbol_code: 'rain' }, details: { precipitation_amount: 1, air_temperature_max: 14, air_temperature_min: 8, probability_of_precipitation: 40 } } } });
  for (let i = 60; i < 220; i += 6) ts.push({ time: isoH(i), data: { instant: { details: { air_temperature: 6, relative_humidity: 80, wind_speed: 3, wind_from_direction: 90 } },
    next_6_hours: { summary: { symbol_code: 'lightsnow' }, details: { precipitation_amount: 2, air_temperature_max: 7, air_temperature_min: 1, probability_of_precipitation: 60 } } } });
  return reply({ type: 'Feature', properties: { meta: { updated_at: '2026-11-30T06:31:12Z' }, timeseries: ts } });
};
const omReply = () => {
  const t = [], dT = [];
  for (let i = 0; i < 48; i++) t.push(new Date(hour0 + i * H).toISOString().slice(0, 16));
  for (let i = 0; i < 16; i++) dT.push(new Date(now + i * 864e5).toISOString().slice(0, 10));
  const arr = (v) => t.map(() => v), darr = (v) => dT.map(() => v);
  return reply({ utc_offset_seconds: 0, timezone: 'Europe/London', current: { time: t[0], temperature_2m: 9.4, relative_humidity_2m: 81, apparent_temperature: 6.9, is_day: 1,
    precipitation: 0, weather_code: 3, cloud_cover: 100, pressure_msl: 1008.2, wind_speed_10m: 18, wind_direction_10m: 240, wind_gusts_10m: 35 },
    hourly: { time: t, temperature_2m: arr(9), apparent_temperature: arr(7), relative_humidity_2m: arr(80), precipitation_probability: arr(30), precipitation: arr(0.2),
      snowfall: arr(0), weather_code: arr(61), cloud_cover: arr(90), visibility: arr(24000), wind_speed_10m: arr(18), wind_direction_10m: arr(240), wind_gusts_10m: arr(30), uv_index: arr(1.5), is_day: arr(1) },
    daily: { time: dT, weather_code: darr(63), temperature_2m_max: darr(11), temperature_2m_min: darr(4), apparent_temperature_max: darr(9), apparent_temperature_min: darr(1),
      sunrise: dT.map((d) => d + 'T07:45'), sunset: dT.map((d) => d + 'T15:55'), uv_index_max: darr(1), precipitation_sum: darr(3.2), snowfall_sum: darr(0),
      precipitation_probability_max: darr(70), wind_speed_10m_max: darr(30), wind_gusts_10m_max: darr(55), wind_direction_10m_dominant: darr(230) } });
};

// Condition vocabularies map into one set; unknown codes stay unknown (null), never guessed.
{
  assert.equal(fromWmo(0), 'clear'); assert.equal(fromWmo(95), 'thunder'); assert.equal(fromWmo(75), 'snow-heavy'); assert.equal(fromWmo(1234), null);
  assert.equal(fromMetSymbol('heavyrainandthunder'), 'thunder'); assert.equal(fromMetSymbol('lightsnowshowers_night'), 'snow-showers');
  assert.equal(fromMetSymbol('clearsky_day'), 'clear'); assert.equal(fromMetSymbol('fair_polartwilight'), 'mostly-clear'); assert.equal(fromMetSymbol('heavysleet'), 'sleet');
  assert.equal(fromWeatherApi(1000), 'clear'); assert.equal(fromWeatherApi(1276), 'thunder'); assert.equal(fromWeatherApi(1225), 'snow-heavy');
  for (const c of [0, 1, 2, 3, 45, 51, 56, 61, 63, 65, 66, 71, 73, 75, 80, 82, 85, 95, 96]) assert.ok(CONDITIONS.includes(fromWmo(c)), 'wmo ' + c);
}
// Calculations: apparent temperature and sun times are deterministic and plausible.
{
  assert.equal(apparentTemperature(null, 50, 2), null);
  const at = apparentTemperature(10, 70, 5); assert.ok(at > 3 && at < 9, 'feels-like ' + at);
  const s = sunTimes('2026-06-21', 51.5, -0.13); // London midsummer: sunrise about 03:43 UTC, sunset about 20:21 UTC
  assert.ok(Math.abs(Date.parse(s.sunrise) - Date.parse('2026-06-21T03:43:00Z')) < 6 * 60e3, s.sunrise);
  assert.ok(Math.abs(Date.parse(s.sunset) - Date.parse('2026-06-21T20:21:00Z')) < 6 * 60e3, s.sunset);
  assert.equal(sunTimes('2026-12-21', 78.2, 15.6).polar, 'night'); assert.equal(sunTimes('2026-06-21', 78.2, 15.6).polar, 'day');
}
// Time zones: provided wins; multi-zone countries pick the nearest region; unknown falls back to a labelled estimate.
{
  assert.equal(timezoneFor(36.19, 44.01, 'iq').tz, 'Asia/Baghdad');
  assert.equal(timezoneFor(34.05, -118.24, 'us').tz, 'America/Los_Angeles');
  assert.equal(timezoneFor(-31.95, 115.86, 'au').tz, 'Australia/Perth');
  assert.equal(timezoneFor(1, 1, 'us', 'Asia/Tokyo').tz, 'Asia/Tokyo');
  const est = timezoneFor(-10, 45, 'zz'); assert.equal(est.source, 'longitude-estimate'); assert.equal(est.tz, 'Etc/GMT-3');
}
// Without commercial keys the free Open-Meteo API is never called; MET Norway answers, identified by User-Agent.
{
  const seen = [];
  const f = await forecast(51.507, -0.128, { env: {}, fetcher: stub([['api.met.no', metReply()]], seen), cc: 'gb' });
  assert.equal(f.provider.id, 'met-norway');
  assert.ok(seen.every((s) => !/open-meteo/.test(s.url)), 'free Open-Meteo must not be used commercially');
  assert.match(seen[0].headers['User-Agent'], /AivaWeather\/.+@/);
  assert.match(seen[0].url, /lat=51\.507&lon=-0\.128/);
  assert.deepEqual(f.attempts.map((a) => [a.provider, a.ok, a.reason || '']), [['open-meteo', false, 'not configured'], ['weatherapi', false, 'not configured'], ['met-norway', true, '']]);
  assert.equal(f.current.kind, 'model'); assert.equal(f.current.feelsSource, 'calculated'); assert.equal(f.current.uvKind, 'clear-sky');
  assert.equal(f.current.visibility, null, 'MET does not publish visibility; it must stay empty, not invented');
  assert.equal(f.current.wind, 18); assert.equal(f.current.gust, 32.4);
  assert.equal(f.timezone, 'Europe/London');
  assert.ok(f.daily.length >= 8, 'about 9 days: ' + f.daily.length);
  assert.equal(f.daily[0].sunSource, 'calculated');
  assert.ok(f.daily.some((d) => d.condition === 'thunder'), 'a thunder hour makes that day thundery');
  assert.ok(f.daily.at(-1).condition === 'snow-light');
  assert.ok(f.hourly.length === 60 && f.hourly.every((h) => h.time && h.temp !== null));
  assert.equal(f.modelUpdated, '2026-11-30T06:31:12Z');
}
// Regression: west of UTC the day where MET switches from hourly to 6-hourly steps must not be dropped.
{
  for (const [lat, lon, cc] of [[40.713, -74.006, 'us'], [34.05, -118.24, 'us'], [35.68, 139.69, 'jp'], [51.507, -0.128, 'gb']]) {
    const f = await forecast(lat, lon, { env: {}, fetcher: stub([['api.met.no', metReply()]]), cc });
    const ds = f.daily.map((d) => Date.parse(d.date + 'T00:00:00Z'));
    for (let i = 1; i < ds.length; i++) assert.equal(ds[i] - ds[i - 1], 864e5, `${cc} ${f.timezone}: gap before ${f.daily[i].date}`);
    assert.ok(f.daily.length >= 8, cc + ' days ' + f.daily.length);
  }
}
// With the commercial key Open-Meteo is primary (16 days, provider feels-like, visibility), key never leaked to the reply.
{
  const seen = [];
  const r = await weatherHandler(req('/api/weather/forecast?lat=51.5072&lon=-0.1276'), { OPEN_METEO_API_KEY: 'om-secret' }, stub([['customer-api.open-meteo.com', omReply()]], seen), false);
  const d = await r.json();
  assert.equal(r.status, 200); assert.equal(d.provider.id, 'open-meteo');
  assert.equal(d.daily.length, 16); assert.equal(d.current.feels, 6.9); assert.equal(d.current.feelsSource, 'provider'); assert.equal(d.current.visibility, 24);
  assert.equal(d.daily[0].sunrise.slice(11, 16), '07:45');
  assert.match(seen[0].url, /apikey=om-secret/); assert.match(seen[0].url, /^https:\/\/customer-api\.open-meteo\.com\//);
  assert.ok(!JSON.stringify(d).includes('om-secret'), 'API key must never reach the browser');
  assert.match(d.note, /not a station observation/);
}
// Fallback: Open-Meteo failing drops to MET Norway, and the attempts say so.
{
  const f = await forecast(10, 10, { env: { OPEN_METEO_API_KEY: 'k' }, fetcher: stub([['open-meteo', reply({ error: true }, 500)], ['api.met.no', metReply()]]) });
  assert.equal(f.provider.id, 'met-norway'); assert.equal(f.attempts[0].ok, false); assert.match(f.attempts[0].reason, /HTTP 500/);
  // All down: honest 502, no numbers.
  const r = await weatherHandler(req('/api/weather/forecast?lat=10&lon=10'), {}, stub([]), false);
  assert.equal(r.status, 502); const d = await r.json(); assert.ok(d.error && !('current' in d)); assert.ok(Array.isArray(d.attempts));
  assert.equal((await weatherHandler(req('/api/weather/forecast?lat=100&lon=10'), {}, stub([]), false)).status, 400);
  assert.equal((await weatherHandler(req('/api/weather/forecast'), {}, stub([]), false)).status, 400);
  assert.deepEqual(providerOrder({ WEATHER_PROVIDER_ORDER: 'met-norway, bogus' }), ['met-norway']);
}
// WeatherAPI.com shape, including local sunrise times converted to instants.
{
  const day = new Date(now).toISOString().slice(0, 10);
  const f = await weatherApi(25.2, 55.27, { env: { WEATHERAPI_KEY: 'w' }, fetcher: stub([['weatherapi.com', reply({ location: { tz_id: 'Asia/Dubai' },
    current: { last_updated_epoch: Math.floor(now / 1000), temp_c: 27, feelslike_c: 29, humidity: 50, pressure_mb: 1014, wind_kph: 12, wind_degree: 300, gust_kph: 20, vis_km: 10, uv: 6, cloud: 0, precip_mm: 0, is_day: 1, condition: { code: 1000 } },
    forecast: { forecastday: [{ date: day, day: { maxtemp_c: 30, mintemp_c: 22, totalprecip_mm: 0, daily_chance_of_rain: 0, daily_chance_of_snow: 0, maxwind_kph: 20, uv: 8, condition: { code: 1000 } },
      astro: { sunrise: '06:45 AM', sunset: '05:30 PM' }, hour: [{ time_epoch: Math.floor(hour0 / 1000), temp_c: 26, feelslike_c: 27, condition: { code: 1003 } }] }] } })]]) });
  assert.equal(f.provider.id, 'weatherapi'); assert.equal(f.current.condition, 'clear'); assert.equal(f.current.visibility, 10);
  assert.equal(f.daily[0].sunrise, `${day}T02:45:00.000Z`); assert.equal(f.daily[0].sunset, `${day}T13:30:00.000Z`);
}
// Observations: only real station reports, nearest first, with distance and time; stale or far reports dropped.
{
  const o = parseMetar({ icaoId: 'EGLL', name: 'London/Heathrow', lat: 51.48, lon: -0.45, obsTime: Math.floor(now / 1000) - 600, temp: 8, dewp: 5, wdir: 240, wspd: 10, wgst: 22, visib: '6+', altim: 1009 });
  assert.equal(o.wind, 19); assert.equal(o.gust, 41); assert.equal(o.visibility.more, true); assert.ok(o.humidity > 75 && o.humidity < 85);
  const list = await observationsNear(51.507, -0.128, { fetcher: stub([['aviationweather.gov', reply([
    { icaoId: 'EGLL', name: 'Heathrow', lat: 51.48, lon: -0.45, obsTime: Math.floor(now / 1000) - 600, temp: 8, dewp: 5, wdir: 'VRB', wspd: 3, visib: 6, altim: 1009 },
    { icaoId: 'EGLC', name: 'London City', lat: 51.505, lon: 0.05, obsTime: Math.floor(now / 1000) - 900, temp: 9, dewp: 5, wdir: 250, wspd: 8, visib: '6+', altim: 1009 },
    { icaoId: 'OLD1', name: 'Stale', lat: 51.5, lon: -0.1, obsTime: Math.floor(now / 1000) - 5 * 3600, temp: 3, dewp: 1 },
    { icaoId: 'FAR1', name: 'Far', lat: 53.5, lon: -2.2, obsTime: Math.floor(now / 1000), temp: 3, dewp: 1 }])]]) });
  assert.deepEqual(list.map((s) => s.station), ['EGLC', 'EGLL']); assert.equal(list[1].dir, 'variable'); assert.ok(list[0].distanceKm < 15);
}
// Alerts: NWS for the US; "no warnings" only when the authority answered; failures are reported as failures.
{
  const nws = stub([['api.weather.gov/alerts', reply({ features: [{ properties: { id: 'a1', event: 'Winter Storm Warning', headline: 'Winter Storm Warning until Tuesday', severity: 'Severe', status: 'Actual', areaDesc: 'Kings', expires: '2026-12-01T00:00:00Z', senderName: 'NWS New York NY' } },
    { properties: { id: 't', event: 'Test', status: 'Test' } }] })], ['gdacs', reply({ features: [] })]]);
  const a = await alertsFor(40.7, -74, { fetcher: nws, cc: 'us' });
  assert.equal(a.coverage, 'national'); assert.equal(a.alerts.length, 1); assert.equal(a.alerts[0].severity, 'Severe'); assert.equal(a.alerts[0].source, 'US National Weather Service');
  const down = await alertsFor(40.7, -74, { fetcher: stub([['gdacs', reply({ features: [] })]]), cc: 'us' });
  assert.equal(down.coverage, 'failed'); assert.equal(down.checks.find((c) => c.source.startsWith('US')).ok, false);
  const elsewhere = await alertsFor(36.19, 44.01, { fetcher: stub([['gdacs', reply({ features: [] })]]), cc: 'iq' });
  assert.equal(elsewhere.coverage, 'global-hazards-only'); assert.equal(elsewhere.authority, null);
}
// MeteoAlarm: CAP warnings parsed, expired dropped, regional match flagged, preferred language chosen.
{
  const future = new Date(now + 864e5).toISOString(), past = new Date(now - 864e5).toISOString();
  const feed = { warnings: [
    { uuid: 'u1', alert: { identifier: 'x1', info: [
      { language: 'en-GB', event: 'Yellow wind warning', headline: 'Strong winds', severity: 'Moderate', expires: future, senderName: 'Met Office',
        parameter: [{ valueName: 'awareness_level', value: '2; yellow; Moderate' }, { valueName: 'awareness_type', value: '1; Wind' }], area: [{ areaDesc: 'London & South East England' }] },
      { language: 'cy', event: 'Rhybudd melyn', headline: 'Gwyntoedd cryfion', severity: 'Moderate', expires: future, area: [{ areaDesc: 'London & South East England' }] }] } },
    { uuid: 'u2', alert: { info: [{ language: 'en-GB', event: 'Old', headline: 'Expired', severity: 'Minor', expires: past, area: [{ areaDesc: 'Scotland' }] }] } },
    { uuid: 'u3', alert: { info: [{ language: 'en-GB', event: 'Rain', headline: 'Heavy rain', severity: 'Moderate', expires: future, area: [{ areaDesc: 'Highlands & Eilean Siar' }] }] } }] };
  const a = await alertsFor(51.5, -0.12, { fetcher: stub([['meteoalarm', reply(feed)], ['gdacs', reply({ features: [] })]]), cc: 'gb', regions: ['England', 'London'] });
  assert.equal(a.coverage, 'national');
  /* u3 publishes no boundary and its name does not match: unconfirmed (null), never claimed to be outside. */
  assert.deepEqual(a.alerts.map((x) => [x.id, x.matched]), [['u1', true], ['u3', null]]);
  assert.equal(a.alerts[0].colour, 'yellow'); assert.equal(a.alerts[0].headline, 'Strong winds');
  assert.equal(METEOALARM_COUNTRIES.gb, 'united-kingdom');
}
// MeteoAlarm areas: the published boundary decides; country/nation names never make a warning local.
{
  const future = new Date(now + 864e5).toISOString();
  const w = (id, areaDesc, extra = {}) => ({ uuid: id, alert: { info: [{ language: 'en-GB', event: 'Flood', headline: id, severity: 'Moderate', expires: future, area: [{ areaDesc, ...extra }] }] } });
  /* Strathclyde polygon (lat,lon pairs) containing Glasgow (55.861, -4.251); a Highlands polygon that does not. */
  const strathclyde = '55.0,-5.5 56.3,-5.5 56.3,-3.6 55.0,-3.6 55.0,-5.5';
  const highlands = '57.0,-6.0 58.6,-6.0 58.6,-3.0 57.0,-3.0 57.0,-6.0';
  const feed = { warnings: [w('glasgow-flood', 'Strathclyde', { polygon: [strathclyde] }), w('highland-rain', 'Highlands & Eilean Siar', { polygon: highlands }),
    w('circle', 'Central', { circle: '55.86,-4.25 20' }), w('ne-england', 'North East England'), w('london-se', 'London & South East England')] };
  const fetcher = stub([['meteoalarm', reply(feed)], ['gdacs', reply({ features: [] })]]);
  const g = await alertsFor(55.861, -4.251, { fetcher, cc: 'gb', regions: ['Scotland, Glasgow City', 'Glasgow'] });
  const m = Object.fromEntries(g.alerts.map((x) => [x.id, x.matched]));
  assert.equal(m['glasgow-flood'], true, 'polygon containing the city is local even when the names differ');
  assert.equal(m['highland-rain'], false, 'a published boundary that excludes the place is not local');
  assert.equal(m.circle, true, 'CAP circles are honoured');
  assert.equal(m['ne-england'], null); assert.equal(m['london-se'], null);
  /* London default: "England" alone must not pull in North East England; "London" still matches London & South East. */
  for (const regions of [['London'], ['England', 'London'], ['England']]) {
    const l = Object.fromEntries((await alertsFor(51.507, -0.128, { fetcher, cc: 'gb', regions })).alerts.map((x) => [x.id, x.matched]));
    assert.notEqual(l['ne-england'], true, `North East England is not local to London (regions ${regions})`);
    if (regions.includes('London')) assert.equal(l['london-se'], true);
  }
  assert.equal(capContains({ areaDesc: 'x' }, 1, 1), null);
}
// Alerts cache: two points in the same 0.01° cell on opposite sides of a warning boundary each get their own answer.
{
  const store = new Map();
  globalThis.caches = { default: { match: async (r) => (store.has(r.url) ? new Response(store.get(r.url)) : undefined), put: async (r, res) => { store.set(r.url, await res.text()); } } };
  const future = new Date(now + 864e5).toISOString();
  /* Boundary at longitude -3.8875: 51.918,-3.886 is inside, 51.919,-3.889 is outside. */
  const feed = { warnings: [{ uuid: 'wales-rain', alert: { info: [{ language: 'en-GB', event: 'Rain', headline: 'Amber rain', severity: 'Severe', expires: future,
    area: [{ areaDesc: 'Wales', polygon: '51.5,-3.8875 52.5,-3.8875 52.5,-3.0 51.5,-3.0 51.5,-3.8875' }] }] } }] };
  const f = stub([['meteoalarm', reply(feed)], ['gdacs', reply({ features: [] })]]);
  const q = (lat, lon) => weatherHandler(req(`/api/weather/alerts?lat=${lat}&lon=${lon}&cc=gb&regions=Powys`), {}, f, true).then((r) => r.json());
  const outside = await q(51.919, -3.889), inside = await q(51.918, -3.886);
  assert.equal(outside.alerts[0].matched, false); assert.equal(inside.alerts[0].matched, true, 'a cached neighbour never decides another point');
  delete globalThis.caches;
}
// GDACS hazards near the place only; storms merge NHC and GDACS without duplicates.
{
  const g = reply({ features: [
    { geometry: { type: 'Point', coordinates: [44.5, 36.5] }, properties: { eventtype: 'EQ', eventid: 1, alertlevel: 'Orange', name: 'Earthquake in Iraq', iscurrent: 'true', severitydata: { severitytext: 'Magnitude 6.1M' }, url: { report: 'https://www.gdacs.org/report.aspx?eventid=1' } } },
    { geometry: { type: 'Point', coordinates: [140, 35] }, properties: { eventtype: 'EQ', eventid: 2, alertlevel: 'Green', iscurrent: 'true' } },
    { geometry: { type: 'Point', coordinates: [-60, 20] }, properties: { eventtype: 'TC', eventid: 3, alertlevel: 'Red', name: 'MELISSA', iscurrent: 'true' } },
    { geometry: { type: 'Point', coordinates: [130, 15] }, properties: { eventtype: 'TC', eventid: 4, alertlevel: 'Green', name: 'FUNG-WONG', iscurrent: 'true' } }] });
  const a = await alertsFor(36.19, 44.01, { fetcher: stub([['gdacs', g]]), cc: 'iq' });
  assert.equal(a.alerts.length, 1); assert.match(a.alerts[0].headline, /Earthquake.*Orange/); assert.ok(a.alerts[0].distanceKm < 100);
  assert.match(gdacsUrl(new Date('2026-11-30T08:00:00Z')), /geteventlist\/SEARCH\?eventlist=EQ;TC;FL;VO;DR;WF&fromdate=2026-11-16&todate=2026-11-30&alertlevel=green;orange;red$/);
  const s = await storms(stub([['nhc.noaa.gov', reply({ activeStorms: [{ id: 'al132026', name: 'Melissa', classification: 'HU', intensity: '120', pressure: '950', latitudeNumeric: 20.2, longitudeNumeric: -60.3, movementDir: 290, movementSpeed: 12, publicAdvisory: { url: 'https://www.nhc.noaa.gov/text/MIATCPAT3.shtml' } }] })], ['gdacs', g]]));
  assert.deepEqual(s.storms.map((x) => x.name), ['Melissa', 'FUNG-WONG']); assert.equal(s.storms[0].windKt, 120);
}
// Map layers: commercial-safe sources only (no RainViewer, no free Open-Meteo), GIBS times in the past and well-formed.
{
  const m = mapLayers(new Date('2026-11-30T07:43:00Z'));
  const urls = JSON.stringify(m);
  assert.ok(!/rainviewer|api\.open-meteo/.test(urls));
  const sat = m.layers.find((l) => l.id === 'satellite');
  assert.equal(sat.time, '2026-11-30T06:50:00Z');
  /* GIBS serves the 2 km geostationary infrared layers only as GoogleMapsCompatible_Level6 (Level7 is HTTP 400). */
  for (const part of sat.parts) assert.match(part.url, /GoogleMapsCompatible_Level6\/\{z\}\/\{y\}\/\{x\}\.png$/);
  assert.equal(sat.maxNative, 6);
  /* 15:34 UTC -> 14:40 slot: GOES keeps it, Himawari (no 14:40 scan) uses 14:30. */
  const hk = mapLayers(new Date('2026-11-30T15:34:00Z')).layers.find((l) => l.id === 'satellite').parts;
  assert.match(hk[0].url, /2026-11-30T14:40:00Z/); assert.match(hk[2].url, /Himawari.*2026-11-30T14:30:00Z/);
  assert.match(m.layers.find((l) => l.id === 'precip-sat').parts[0].url, /\/IMERG_Precipitation_Rate_30min\/default\//);
  assert.equal(m.layers.find((l) => l.id === 'truecolor').time, '2026-11-29');
  assert.equal(m.grid.available, false); assert.equal(mapLayers(new Date(), { OPEN_METEO_API_KEY: 'k' }).grid.available, true);
  const g0 = await grid([40, -10, 60, 10], 'temperature', { env: {} }); assert.equal(g0.available, false);
  const gr = await weatherHandler(req('/api/weather/grid?bbox=40,-10,60,10&kind=temperature'), {}, stub([]), false); assert.equal(gr.status, 503);
  /* Paid-quota protection: views snap to a coarse grid (shared cache keys) and each visitor has a budget of uncached requests. */
  assert.deepEqual(snapBox([51.23, -0.71, 51.81, 0.33]), [51, -1, 52, 0.5]);
  assert.deepEqual(snapBox([51.21, -0.71, 51.79, 0.29]), snapBox([51.24, -0.66, 51.82, 0.34]));
  assert.deepEqual(snapBox([10.3, -40.2, 70.4, 39.9]), [0, -60, 80, 40]);
  const t0 = 1e12; let ok = 0; for (let i = 0; i < 30; i++) if (gridAllowed('203.0.113.7', t0)) ok++;
  assert.equal(ok, 20); assert.equal(gridAllowed('203.0.113.7', t0 + 11 * 60000), true);
  const calls = [], keyEnv = { OPEN_METEO_API_KEY: 'k' };
  const gridStub = stub([['customer-api', reply(Array.from({ length: 81 }, () => ({ hourly: { time: ['2026-11-30T07:00'], temperature_2m: [5] } })))]], calls);
  const visitor = (q) => new Request('https://app.aivatrading.uk/api/weather/grid?' + q, { headers: { 'CF-Connecting-IP': '198.51.100.9' } });
  let last; for (let i = 0; i < 21; i++) last = await weatherHandler(visitor(`bbox=40,${-10 + i * 0.01},60,10&kind=temperature`), keyEnv, gridStub, false);
  assert.equal(last.status, 429); assert.equal(calls.length, 20);
  assert.equal((await weatherHandler(visitor('bbox=40,-10,60,10&kind=bogus'), keyEnv, gridStub, false)).status, 400);
  /* The reply names the bounds that were actually sampled, so the map draws each sample where it belongs. */
  const aligned = await weatherHandler(new Request('https://app.aivatrading.uk/api/weather/grid?bbox=51.23,-0.71,51.81,0.33&kind=temperature', { headers: { 'CF-Connecting-IP': '192.0.2.44' } }), keyEnv, gridStub, false);
  const ad = await aligned.json(); assert.deepEqual(ad.box, [51, -1, 52, 0.5]); assert.equal(ad.points.length, 81);
  assert.ok(ad.points.every((pt) => pt.lat > 51 && pt.lat < 52 && pt.lon > -1 && pt.lon < 0.5));
  const seen = [];
  const g1 = await grid([40, -10, 60, 10], 'wind', { env: { OPEN_METEO_API_KEY: 'k' }, n: 2, fetcher: stub([['customer-api', reply([1, 2, 3, 4].map((v) => ({ hourly: { time: ['2026-11-30T07:00'], wind_speed_10m: [v * 10], wind_direction_10m: [90] } })))]], seen) });
  assert.equal(g1.points.length, 4); assert.equal(g1.points[3].value, 40); assert.equal(g1.model, true); assert.match(seen[0].url, /latitude=45,45,55,55/);
}
// Search: Nominatim without a key; unusable queries refused.
{
  const list = await geocode('Erbil', { fetcher: stub([['nominatim', reply([{ lat: '36.19', lon: '44.01', addresstype: 'city', address: { city: 'Erbil', state: 'Erbil Governorate', country: 'Iraq', country_code: 'iq' } }])]]) });
  assert.deepEqual(list.map((p) => [p.name, p.cc, p.lat]), [['Erbil', 'iq', 36.19]]);
  assert.equal((await weatherHandler(req('/api/weather/search?q=a'), {}, stub([]), false)).status, 400);
  const st = await weatherHandler(req('/api/weather/stations?bbox=-80,-170,80,170'), {}, stub([]), false); assert.equal(st.status, 422);
}
// Front end wiring: module present, cached offline, section and navigation registered, nothing fabricated client-side.
{
  const pub = (f) => new URL('../public/' + f, import.meta.url);
  assert.ok(existsSync(pub('aiva-weather.js')));
  const js = readFileSync(pub('aiva-weather.js'), 'utf8'), html = readFileSync(pub('index.html'), 'utf8'), app = readFileSync(pub('app.js'), 'utf8'), sw = readFileSync(pub('service-worker.js'), 'utf8');
  assert.match(sw, /'\.\/aiva-weather\.js'/); assert.match(html, /<section id="weather" class="panel"/); assert.match(html, /src="aiva-weather\.js"/);
  assert.match(app, /\['weather','🌦️','Aiva Weather'/);
  assert.ok(!/Math\.random/.test(js), 'the weather UI must not generate values');
  assert.match(js, /\/api\/weather/); assert.match(js, /not a station observation|forecast model/i);
  assert.ok(!/apikey|OPEN_METEO_API_KEY|WEATHERAPI_KEY/.test(js), 'no provider keys in browser code');
  assert.match(readFileSync(pub('_headers'), 'utf8'), /geolocation=\(self\)/);
  /* Destination weather uses Aiva Search's own resolver (LON = London), never a second geocode of the text. */
  assert.match(js, /\/api\/travel\/place\?q=/); assert.ok(!/api\('search', \{ q \}, 3600e3\), p = s\.results/.test(js));
  /* UK default matches London warnings only; the Home card keeps "Show local weather" until a home location is set. */
  assert.match(js, /regions: \['London'\], isDefault: true/); assert.match(js, /data-aw-dash-geo/);
  assert.match(js, /x\.matched === true/);
}
console.log('weather tests passed');
