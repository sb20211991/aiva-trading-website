/* Aiva Weather: global live weather, forecasts, observations, alerts and map layers for app.aivatrading.uk
   (and, through its forwarding route, aivatrading.uk).

   Honesty rules, enforced here and tested in test/weather-test.mjs:
   - Every value comes from a provider reply, or from a stated calculation on provider values (feels-like from
     temperature, humidity and wind; sunrise and sunset from the solar position). Nothing is invented or "filled in".
   - Forecast-model "current" conditions are never called observations. Observed conditions come only from
     reporting stations (METAR airport reports via aviationweather.gov, or the US National Weather Service), with the
     station name, distance and report time.
   - Each reply says which provider answered, when it was fetched, and what was unavailable and why.
   - Alerts come only from authorities and official aggregators (US NWS, MeteoAlarm/EUMETNET, GDACS, NOAA NHC).
     "No warnings" is only said when the authority was reached; otherwise the reply says the check failed.

   Providers and licensing (see docs/aiva-weather.md):
   - Open-Meteo customer API (commercial licence, OPEN_METEO_API_KEY): primary when the key is set. 16-day forecast,
     feels-like, visibility, UV, air quality and gridded maps. The free Open-Meteo API is non-commercial only, so it
     is never called without a key.
   - WeatherAPI.com (WEATHERAPI_KEY): optional second provider.
   - MET Norway Locationforecast 2.0: free, including commercial use (CC BY 4.0), needs an identifying User-Agent.
     Always available as the keyless fallback (about 9 days, worldwide).
   API keys are only read from Pages secrets on the server and are never sent to the browser. */
import { json, fetchJSON, cached, distanceM, countryTz, validTz, NOMINATIM } from './emergency.js';

export const WEATHER_UA = 'AivaWeather/1.0 (+https://app.aivatrading.uk; aivatradingltd2026@gmail.com)';
export const OPEN_METEO = 'https://customer-api.open-meteo.com/v1/forecast';
export const OPEN_METEO_AQ = 'https://customer-air-quality-api.open-meteo.com/v1/air-quality';
export const OPEN_METEO_GEO = 'https://customer-geocoding-api.open-meteo.com/v1/search';
export const MET_NORWAY = 'https://api.met.no/weatherapi/locationforecast/2.0/complete';
export const WEATHERAPI = 'https://api.weatherapi.com/v1/forecast.json';
export const AWC_METAR = 'https://aviationweather.gov/api/data/metar';
export const NWS = 'https://api.weather.gov';
export const METEOALARM = 'https://feeds.meteoalarm.org/api/v1/warnings/feeds-';
/* GDACS documented search API (GDACS API quick start): current events of every hazard type from the last 14 days. */
export const GDACS = 'https://www.gdacs.org/gdacsapi/api/events/geteventlist/SEARCH';
export const gdacsUrl = (now = new Date()) => `${GDACS}?eventlist=EQ;TC;FL;VO;DR;WF&fromdate=${new Date(now.getTime() - 14 * 864e5).toISOString().slice(0, 10)}`
  + `&todate=${now.toISOString().slice(0, 10)}&alertlevel=green;orange;red`;
export const NHC = 'https://www.nhc.noaa.gov/CurrentStorms.json';

const H = { 'User-Agent': WEATHER_UA };
const get = (url, fetcher, timeout = 10000, headers = {}) => fetchJSON(url, { headers: { ...H, ...headers } }, fetcher, timeout);
const num = (v) => (v === null || v === undefined || v === '' || !Number.isFinite(Number(v)) ? null : Number(v));
const round = (v, d = 1) => (v === null ? null : Math.round(v * 10 ** d) / 10 ** d);
/* MET Norway asks for at most 4 decimals; 3 (about 100 m) also makes the edge cache effective. */
export const coord = (v) => Math.round(Number(v) * 1000) / 1000;
export const validLatLon = (lat, lon) => Number.isFinite(lat) && Number.isFinite(lon) && Math.abs(lat) <= 90 && Math.abs(lon) <= 180;

/* ---------- Conditions: one vocabulary for every provider ---------- */
export const CONDITIONS = ['clear', 'mostly-clear', 'partly-cloudy', 'cloudy', 'fog', 'drizzle', 'freezing-drizzle', 'rain-light', 'rain',
  'rain-heavy', 'showers', 'freezing-rain', 'sleet', 'snow-light', 'snow', 'snow-heavy', 'snow-showers', 'thunder', 'thunder-hail'];
/* Severity order, used to pick the day's representative condition. */
const SEV = Object.fromEntries(CONDITIONS.map((c, i) => [c, i]));
SEV['snow-light'] = 11.5; SEV.fog = 4.5;

export function fromWmo(code) {
  const c = Number(code);
  if (c === 0) return 'clear'; if (c === 1) return 'mostly-clear'; if (c === 2) return 'partly-cloudy'; if (c === 3) return 'cloudy';
  if (c === 45 || c === 48) return 'fog';
  if (c >= 51 && c <= 55) return 'drizzle'; if (c === 56 || c === 57) return 'freezing-drizzle';
  if (c === 61) return 'rain-light'; if (c === 63) return 'rain'; if (c === 65) return 'rain-heavy';
  if (c === 66 || c === 67) return 'freezing-rain';
  if (c === 71) return 'snow-light'; if (c === 73 || c === 77) return 'snow'; if (c === 75) return 'snow-heavy';
  if (c >= 80 && c <= 82) return c === 82 ? 'rain-heavy' : 'showers';
  if (c === 85 || c === 86) return 'snow-showers';
  if (c === 95) return 'thunder'; if (c === 96 || c === 99) return 'thunder-hail';
  return null;
}
export function fromMetSymbol(sym) {
  const s = String(sym || '').replace(/_(day|night|polartwilight)$/, '');
  if (!s) return null;
  if (/thunder/.test(s)) return 'thunder';
  if (/sleet/.test(s)) return 'sleet';
  if (/snowshowers/.test(s)) return 'snow-showers';
  if (/snow/.test(s)) return s.startsWith('light') ? 'snow-light' : s.startsWith('heavy') ? 'snow-heavy' : 'snow';
  if (/rainshowers/.test(s)) return s.startsWith('heavy') ? 'rain-heavy' : 'showers';
  if (/rain/.test(s)) return s.startsWith('light') ? 'rain-light' : s.startsWith('heavy') ? 'rain-heavy' : 'rain';
  return { clearsky: 'clear', fair: 'mostly-clear', partlycloudy: 'partly-cloudy', cloudy: 'cloudy', fog: 'fog' }[s] || null;
}
export function fromWeatherApi(code) {
  const c = Number(code);
  if (c === 1000) return 'clear'; if (c === 1003) return 'partly-cloudy'; if (c === 1006 || c === 1009) return 'cloudy';
  if ([1030, 1135, 1147].includes(c)) return 'fog';
  if ([1150, 1153].includes(c)) return 'drizzle'; if ([1072, 1168, 1171].includes(c)) return 'freezing-drizzle';
  if ([1063, 1180, 1183].includes(c)) return 'rain-light'; if ([1186, 1189].includes(c)) return 'rain'; if ([1192, 1195, 1246].includes(c)) return 'rain-heavy';
  if ([1240, 1243].includes(c)) return 'showers'; if ([1198, 1201].includes(c)) return 'freezing-rain';
  if ([1069, 1204, 1207, 1237, 1249, 1252, 1261, 1264].includes(c)) return 'sleet';
  if ([1066, 1210, 1213].includes(c)) return 'snow-light'; if ([1216, 1219, 1114].includes(c)) return 'snow';
  if ([1222, 1225, 1117].includes(c)) return 'snow-heavy'; if ([1255, 1258].includes(c)) return 'snow-showers';
  if ([1087, 1273, 1276].includes(c)) return 'thunder'; if ([1279, 1282].includes(c)) return 'thunder';
  return null;
}

/* ---------- Calculations on provider values (always labelled as calculated) ---------- */
/* Apparent temperature (Steadman / Australian Bureau of Meteorology), from air temperature (°C), relative humidity
   (%) and 10 m wind (m/s). Used only when the provider does not publish a feels-like value. */
export function apparentTemperature(t, rh, windMs) {
  if (t === null || rh === null || windMs === null) return null;
  const e = (rh / 100) * 6.105 * Math.exp((17.27 * t) / (237.7 + t));
  return round(t + 0.33 * e - 0.7 * windMs - 4.0, 1);
}

/* Sunrise and sunset (NOAA solar position algorithm, standard -0.833° altitude). Returns ISO UTC strings, or
   polar: 'day' | 'night' when the sun does not cross the horizon that date. */
export function sunTimes(dateIso, lat, lon) {
  const rad = Math.PI / 180, d = new Date(dateIso + 'T12:00:00Z');
  const n = Math.floor((d - Date.UTC(d.getUTCFullYear(), 0, 0)) / 864e5);
  const g = (2 * Math.PI / 365) * (n - 1);
  const eqt = 229.18 * (0.000075 + 0.001868 * Math.cos(g) - 0.032077 * Math.sin(g) - 0.014615 * Math.cos(2 * g) - 0.040849 * Math.sin(2 * g));
  const decl = 0.006918 - 0.399912 * Math.cos(g) + 0.070257 * Math.sin(g) - 0.006758 * Math.cos(2 * g) + 0.000907 * Math.sin(2 * g)
    - 0.002697 * Math.cos(3 * g) + 0.00148 * Math.sin(3 * g);
  const cosH = (Math.cos(90.833 * rad) / (Math.cos(lat * rad) * Math.cos(decl))) - Math.tan(lat * rad) * Math.tan(decl);
  if (cosH > 1) return { sunrise: null, sunset: null, polar: 'night' };
  if (cosH < -1) return { sunrise: null, sunset: null, polar: 'day' };
  const ha = Math.acos(cosH) / rad;
  const noon = 720 - 4 * lon - eqt;
  const at = (m) => new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()) + m * 60000).toISOString();
  return { sunrise: at(noon - 4 * ha), sunset: at(noon + 4 * ha), polar: null };
}

/* ---------- Time zones ---------- */
/* Countries spanning several time zones: the nearest representative city decides. */
const MULTI_TZ = {
  us: [[40.7, -74, 'America/New_York'], [41.9, -87.6, 'America/Chicago'], [29.8, -95.4, 'America/Chicago'], [39.7, -105, 'America/Denver'],
    [33.4, -112, 'America/Phoenix'], [34, -118.2, 'America/Los_Angeles'], [47.6, -122.3, 'America/Los_Angeles'], [61.2, -149.9, 'America/Anchorage'],
    [21.3, -157.9, 'Pacific/Honolulu'], [25.8, -80.2, 'America/New_York'], [33.7, -84.4, 'America/New_York']],
  ca: [[44.6, -63.6, 'America/Halifax'], [47.6, -52.7, 'America/St_Johns'], [43.7, -79.4, 'America/Toronto'], [45.5, -73.6, 'America/Toronto'],
    [49.9, -97.1, 'America/Winnipeg'], [50.4, -104.6, 'America/Regina'], [51, -114.1, 'America/Edmonton'], [49.3, -123.1, 'America/Vancouver']],
  ru: [[54.7, 20.5, 'Europe/Kaliningrad'], [55.8, 37.6, 'Europe/Moscow'], [53.2, 50.1, 'Europe/Samara'], [56.8, 60.6, 'Asia/Yekaterinburg'],
    [55, 73.4, 'Asia/Omsk'], [55, 82.9, 'Asia/Novosibirsk'], [56, 92.9, 'Asia/Krasnoyarsk'], [52.3, 104.3, 'Asia/Irkutsk'],
    [62, 129.7, 'Asia/Yakutsk'], [43.1, 131.9, 'Asia/Vladivostok'], [59.6, 150.8, 'Asia/Magadan'], [53, 158.6, 'Asia/Kamchatka']],
  au: [[-31.9, 115.9, 'Australia/Perth'], [-12.5, 130.8, 'Australia/Darwin'], [-34.9, 138.6, 'Australia/Adelaide'], [-27.5, 153, 'Australia/Brisbane'],
    [-33.9, 151.2, 'Australia/Sydney'], [-37.8, 145, 'Australia/Melbourne'], [-42.9, 147.3, 'Australia/Hobart']],
  br: [[-23.5, -46.6, 'America/Sao_Paulo'], [-3.1, -60, 'America/Manaus'], [-8, -34.9, 'America/Recife'], [-9, -67.8, 'America/Rio_Branco'], [-15.6, -56.1, 'America/Cuiaba']],
  mx: [[19.4, -99.1, 'America/Mexico_City'], [32.5, -117, 'America/Tijuana'], [29.1, -110.9, 'America/Hermosillo'], [21.2, -86.8, 'America/Cancun'], [23.2, -106.4, 'America/Mazatlan']],
  id: [[-6.2, 106.8, 'Asia/Jakarta'], [-8.7, 115.2, 'Asia/Makassar'], [-5.1, 119.4, 'Asia/Makassar'], [-2.5, 140.7, 'Asia/Jayapura']],
  kz: [[43.2, 76.9, 'Asia/Almaty'], [51.2, 51.4, 'Asia/Oral'], [47.1, 51.9, 'Asia/Atyrau']],
  cd: [[-4.3, 15.3, 'Africa/Kinshasa'], [-11.7, 27.5, 'Africa/Lubumbashi']],
  mn: [[47.9, 106.9, 'Asia/Ulaanbaatar'], [48, 91.6, 'Asia/Hovd']],
  cl: [[-33.4, -70.6, 'America/Santiago'], [-27.1, -109.4, 'Pacific/Easter']],
  ar: [[-34.6, -58.4, 'America/Argentina/Buenos_Aires']], es: [[40.4, -3.7, 'Europe/Madrid'], [28.1, -15.4, 'Atlantic/Canary']],
  pt: [[38.7, -9.1, 'Europe/Lisbon'], [37.7, -25.7, 'Atlantic/Azores'], [32.6, -16.9, 'Atlantic/Madeira']]
};
const EXTRA_TZ = { nz: 'Pacific/Auckland', cn: 'Asia/Shanghai', ie: 'Europe/Dublin', gb: 'Europe/London', fr: 'Europe/Paris', de: 'Europe/Berlin',
  it: 'Europe/Rome', nl: 'Europe/Amsterdam', af: 'Asia/Kabul', np: 'Asia/Kathmandu', lk: 'Asia/Colombo', mm: 'Asia/Yangon', kh: 'Asia/Phnom_Penh',
  la: 'Asia/Vientiane', uz: 'Asia/Tashkent', tm: 'Asia/Ashgabat', tj: 'Asia/Dushanbe', kg: 'Asia/Bishkek', ye: 'Asia/Aden', ly: 'Africa/Tripoli',
  tn: 'Africa/Tunis', dz: 'Africa/Algiers', sd: 'Africa/Khartoum', et: 'Africa/Addis_Ababa', gh: 'Africa/Accra', sn: 'Africa/Dakar',
  tz: 'Africa/Dar_es_Salaam', ug: 'Africa/Kampala', co: 'America/Bogota', pe: 'America/Lima', ve: 'America/Caracas', ec: 'America/Guayaquil',
  bo: 'America/La_Paz', py: 'America/Asuncion', uy: 'America/Montevideo', cu: 'America/Havana', jm: 'America/Jamaica', do: 'America/Santo_Domingo' };
export function timezoneFor(lat, lon, cc, hint) {
  if (hint && validTz(hint)) return { tz: hint, source: 'provided' };
  const c = String(cc || '').toLowerCase();
  if (MULTI_TZ[c]) {
    const best = MULTI_TZ[c].map(([a, b, tz]) => [distanceM({ lat, lon }, { lat: a, lon: b }), tz]).sort((x, y) => x[0] - y[0])[0][1];
    if (validTz(best)) return { tz: best, source: 'country-region' };
  }
  const known = countryTz(c) || EXTRA_TZ[c];
  if (known && validTz(known)) return { tz: known, source: 'country' };
  const h = Math.max(-12, Math.min(14, Math.round(lon / 15)));
  return { tz: h === 0 ? 'Etc/UTC' : `Etc/GMT${h > 0 ? '-' : '+'}${Math.abs(h)}`, source: 'longitude-estimate' };
}
export const localDate = (iso, tz) => new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(iso));
export const localHour = (iso, tz) => Number(new Intl.DateTimeFormat('en-GB', { timeZone: tz, hour: '2-digit', hourCycle: 'h23' }).format(new Date(iso)));

/* ---------- Geocoding ---------- */
const placeShape = (p) => p && validLatLon(p.lat, p.lon) ? p : null;
export async function geocode(q, { env = {}, fetcher = fetch, lang = 'en', limit = 8 } = {}) {
  const query = String(q || '').trim().slice(0, 120);
  if (!query) return [];
  if (env.OPEN_METEO_API_KEY) {
    try {
      const d = await get(`${OPEN_METEO_GEO}?name=${encodeURIComponent(query)}&count=${limit}&language=${encodeURIComponent(lang)}&format=json&apikey=${encodeURIComponent(env.OPEN_METEO_API_KEY)}`, fetcher, 8000);
      const list = (d?.results || []).map((r) => placeShape({ name: r.name, admin: [r.admin1, r.admin2].filter(Boolean).join(', '), country: r.country || '',
        cc: String(r.country_code || '').toLowerCase(), lat: num(r.latitude), lon: num(r.longitude), tz: r.timezone || null, population: num(r.population),
        source: 'Open-Meteo geocoding' })).filter(Boolean);
      if (list.length) return list;
    } catch {}
  }
  const list = await get(`${NOMINATIM}/search?format=jsonv2&addressdetails=1&limit=${limit}&accept-language=${encodeURIComponent(lang)}&q=${encodeURIComponent(query)}`, fetcher, 10000);
  const seen = new Set();
  return (Array.isArray(list) ? list : []).map((r) => {
    const a = r.address || {};
    const name = a.city || a.town || a.village || a.hamlet || a.municipality || a.county || a.state || r.name || String(r.display_name || '').split(',')[0];
    return placeShape({ name, admin: [a.state, a.county].filter((x) => x && x !== name).join(', '), country: a.country || '',
      cc: String(a.country_code || '').toLowerCase(), lat: num(r.lat), lon: num(r.lon), tz: null, type: r.addresstype || r.type || '', source: 'OpenStreetMap Nominatim' });
  }).filter((p) => p && !seen.has(`${p.name}|${p.admin}|${p.cc}`) && seen.add(`${p.name}|${p.admin}|${p.cc}`));
}
export async function reverse(lat, lon, { fetcher = fetch, lang = 'en' } = {}) {
  const r = await get(`${NOMINATIM}/reverse?format=jsonv2&addressdetails=1&zoom=10&accept-language=${encodeURIComponent(lang)}&lat=${lat}&lon=${lon}`, fetcher, 8000);
  const a = r?.address || {};
  return { name: a.city || a.town || a.village || a.municipality || a.county || a.state || `${lat.toFixed(2)}, ${lon.toFixed(2)}`,
    admin: [a.state, a.county].filter(Boolean).join(', '), regions: [a.state, a.county, a.state_district, a.region, a.city, a.town].filter(Boolean),
    country: a.country || '', cc: String(a.country_code || '').toLowerCase(), lat, lon, source: 'OpenStreetMap Nominatim' };
}

/* ---------- Forecast providers (each returns the same normalised shape) ---------- */
const OM_CURRENT = 'temperature_2m,relative_humidity_2m,apparent_temperature,is_day,precipitation,weather_code,cloud_cover,pressure_msl,wind_speed_10m,wind_direction_10m,wind_gusts_10m';
const OM_HOURLY = 'temperature_2m,apparent_temperature,relative_humidity_2m,precipitation_probability,precipitation,snowfall,weather_code,cloud_cover,visibility,wind_speed_10m,wind_direction_10m,wind_gusts_10m,uv_index,is_day';
const OM_DAILY = 'weather_code,temperature_2m_max,temperature_2m_min,apparent_temperature_max,apparent_temperature_min,sunrise,sunset,uv_index_max,precipitation_sum,snowfall_sum,precipitation_probability_max,wind_speed_10m_max,wind_gusts_10m_max,wind_direction_10m_dominant';

/* Open-Meteo returns local times without an offset; convert them to real instants using its utc_offset_seconds. */
const omInstant = (local, offset) => new Date(Date.parse(local + (local.length === 16 ? ':00' : '') + 'Z') - offset * 1000).toISOString();

export async function openMeteo(lat, lon, { env, fetcher }) {
  const key = env.OPEN_METEO_API_KEY;
  if (!key) throw Object.assign(new Error('No Open-Meteo commercial API key'), { skip: true });
  const d = await get(`${OPEN_METEO}?latitude=${lat}&longitude=${lon}&current=${OM_CURRENT}&hourly=${OM_HOURLY}&daily=${OM_DAILY}`
    + `&timezone=auto&forecast_days=16&wind_speed_unit=kmh&apikey=${encodeURIComponent(key)}`, fetcher, 10000);
  if (!d?.current || !d?.hourly?.time) throw new Error('Open-Meteo reply incomplete');
  const off = Number(d.utc_offset_seconds) || 0, h = d.hourly, dl = d.daily || {}, c = d.current;
  const hourly = h.time.map((t, i) => ({ time: omInstant(t, off), temp: num(h.temperature_2m?.[i]), feels: num(h.apparent_temperature?.[i]),
    humidity: num(h.relative_humidity_2m?.[i]), pop: num(h.precipitation_probability?.[i]), precip: num(h.precipitation?.[i]),
    snow: num(h.snowfall?.[i]), cloud: num(h.cloud_cover?.[i]), visibility: num(h.visibility?.[i]) === null ? null : round(num(h.visibility[i]) / 1000, 1),
    wind: num(h.wind_speed_10m?.[i]), gust: num(h.wind_gusts_10m?.[i]), dir: num(h.wind_direction_10m?.[i]), uv: num(h.uv_index?.[i]),
    isDay: h.is_day ? h.is_day[i] === 1 : null, condition: fromWmo(h.weather_code?.[i]) }));
  const nowIso = omInstant(c.time, off), hourNow = hourly.find((x) => x.time >= nowIso.slice(0, 13)) || hourly[0];
  const daily = (dl.time || []).map((t, i) => ({ date: t, max: num(dl.temperature_2m_max?.[i]), min: num(dl.temperature_2m_min?.[i]),
    feelsMax: num(dl.apparent_temperature_max?.[i]), feelsMin: num(dl.apparent_temperature_min?.[i]), pop: num(dl.precipitation_probability_max?.[i]),
    precip: num(dl.precipitation_sum?.[i]), snow: num(dl.snowfall_sum?.[i]), windMax: num(dl.wind_speed_10m_max?.[i]), gustMax: num(dl.wind_gusts_10m_max?.[i]),
    dir: num(dl.wind_direction_10m_dominant?.[i]), uvMax: num(dl.uv_index_max?.[i]), condition: fromWmo(dl.weather_code?.[i]),
    sunrise: dl.sunrise?.[i] ? omInstant(dl.sunrise[i], off) : null, sunset: dl.sunset?.[i] ? omInstant(dl.sunset[i], off) : null, sunSource: 'provider' }));
  return {
    provider: { id: 'open-meteo', name: 'Open-Meteo', url: 'https://open-meteo.com/', licence: 'CC BY 4.0, commercial API subscription' },
    timezone: d.timezone || null, timezoneSource: 'provider', modelUpdated: null,
    current: { time: nowIso, temp: num(c.temperature_2m), feels: num(c.apparent_temperature), feelsSource: 'provider', humidity: num(c.relative_humidity_2m),
      pressure: num(c.pressure_msl), wind: num(c.wind_speed_10m), gust: num(c.wind_gusts_10m), dir: num(c.wind_direction_10m), cloud: num(c.cloud_cover),
      precip: num(c.precipitation), visibility: hourNow?.visibility ?? null, uv: hourNow?.uv ?? null, uvKind: 'forecast', isDay: c.is_day === 1,
      condition: fromWmo(c.weather_code), kind: 'model' },
    hourly, daily
  };
}

export async function weatherApi(lat, lon, { env, fetcher }) {
  const key = env.WEATHERAPI_KEY;
  if (!key) throw Object.assign(new Error('No WeatherAPI key'), { skip: true });
  const d = await get(`${WEATHERAPI}?key=${encodeURIComponent(key)}&q=${lat},${lon}&days=14&aqi=no&alerts=no`, fetcher, 10000);
  if (!d?.current || !d?.forecast?.forecastday) throw new Error('WeatherAPI reply incomplete');
  const tz = d.location?.tz_id || null, c = d.current;
  /* "06:45 AM" on a local date -> instant, using the zone's offset at that moment. */
  const astro = (date, hm) => {
    const m = /^(\d{1,2}):(\d{2})\s*(AM|PM)$/i.exec(String(hm || '').trim());
    if (!m || !tz) return null;
    let hr = Number(m[1]) % 12; if (/pm/i.test(m[3])) hr += 12;
    const guess = Date.parse(`${date}T${String(hr).padStart(2, '0')}:${m[2]}:00Z`);
    const shown = new Date(guess).toLocaleString('en-US', { timeZone: tz, hourCycle: 'h23' });
    const delta = Date.parse(new Date(shown + ' UTC').toISOString()) - guess;
    return new Date(guess - delta).toISOString();
  };
  const hourly = [], daily = [];
  for (const day of d.forecast.forecastday) {
    const dy = day.day || {};
    daily.push({ date: day.date, max: num(dy.maxtemp_c), min: num(dy.mintemp_c), feelsMax: null, feelsMin: null,
      pop: Math.max(num(dy.daily_chance_of_rain) ?? 0, num(dy.daily_chance_of_snow) ?? 0), precip: num(dy.totalprecip_mm), snow: num(dy.totalsnow_cm),
      windMax: num(dy.maxwind_kph), gustMax: null, dir: null, uvMax: num(dy.uv), condition: fromWeatherApi(dy.condition?.code),
      sunrise: astro(day.date, day.astro?.sunrise), sunset: astro(day.date, day.astro?.sunset), sunSource: 'provider' });
    for (const x of day.hour || []) hourly.push({ time: new Date(x.time_epoch * 1000).toISOString(), temp: num(x.temp_c), feels: num(x.feelslike_c),
      humidity: num(x.humidity), pop: Math.max(num(x.chance_of_rain) ?? 0, num(x.chance_of_snow) ?? 0), precip: num(x.precip_mm), snow: num(x.snow_cm),
      cloud: num(x.cloud), visibility: num(x.vis_km), wind: num(x.wind_kph), gust: num(x.gust_kph), dir: num(x.wind_degree), uv: num(x.uv),
      isDay: x.is_day === 1, condition: fromWeatherApi(x.condition?.code) });
  }
  return {
    provider: { id: 'weatherapi', name: 'WeatherAPI.com', url: 'https://www.weatherapi.com/', licence: 'WeatherAPI.com subscription' },
    timezone: tz, timezoneSource: tz ? 'provider' : null, modelUpdated: c.last_updated_epoch ? new Date(c.last_updated_epoch * 1000).toISOString() : null,
    current: { time: c.last_updated_epoch ? new Date(c.last_updated_epoch * 1000).toISOString() : new Date().toISOString(), temp: num(c.temp_c),
      feels: num(c.feelslike_c), feelsSource: 'provider', humidity: num(c.humidity), pressure: num(c.pressure_mb), wind: num(c.wind_kph), gust: num(c.gust_kph),
      dir: num(c.wind_degree), cloud: num(c.cloud), precip: num(c.precip_mm), visibility: num(c.vis_km), uv: num(c.uv), uvKind: 'provider',
      isDay: c.is_day === 1, condition: fromWeatherApi(c.condition?.code), kind: 'provider-current' },
    hourly, daily
  };
}

export async function metNorway(lat, lon, { fetcher, tz }) {
  const d = await get(`${MET_NORWAY}?lat=${coord(lat).toFixed(3)}&lon=${coord(lon).toFixed(3)}`, fetcher, 10000);
  const ts = d?.properties?.timeseries;
  if (!Array.isArray(ts) || !ts.length) throw new Error('MET Norway reply incomplete');
  const ms2kmh = (v) => (v === null ? null : round(v * 3.6, 1));
  const hourly = [];
  for (const t of ts) {
    const i = t.data?.instant?.details || {}, n1 = t.data?.next_1_hours, n6 = t.data?.next_6_hours;
    const temp = num(i.air_temperature), rh = num(i.relative_humidity), wms = num(i.wind_speed);
    hourly.push({ time: new Date(t.time).toISOString(), temp, feels: apparentTemperature(temp, rh, wms), humidity: rh,
      pop: num(n1?.details?.probability_of_precipitation ?? n6?.details?.probability_of_precipitation),
      precip: num(n1?.details?.precipitation_amount), precip6: num(n6?.details?.precipitation_amount), snow: null, cloud: num(i.cloud_area_fraction),
      visibility: null, wind: ms2kmh(wms), gust: ms2kmh(num(i.wind_speed_of_gust)), dir: num(i.wind_from_direction), uv: num(i.ultraviolet_index_clear_sky),
      pressure: num(i.air_pressure_at_sea_level), isDay: /_day$/.test(n1?.summary?.symbol_code || n6?.summary?.symbol_code || '') ? true
        : /_(night|polartwilight)$/.test(n1?.summary?.symbol_code || n6?.summary?.symbol_code || '') ? false : null,
      condition: fromMetSymbol(n1?.summary?.symbol_code || n6?.summary?.symbol_code), hourly: !!n1,
      max6: num(n6?.details?.air_temperature_max), min6: num(n6?.details?.air_temperature_min) });
  }
  /* Daily summaries in the place's local time. Precipitation: hourly sums while hourly data lasts, then the 6-hour
     blocks. Days that are only partly covered at the end of the range are dropped rather than shown incomplete. */
  const byDay = new Map();
  for (const x of hourly) { const k = localDate(x.time, tz); if (!byDay.has(k)) byDay.set(k, []); byDay.get(k).push(x); }
  const daily = [];
  for (const [date, xs] of byDay) {
    const temps = xs.flatMap((x) => [x.temp, x.max6, x.min6]).filter((v) => v !== null);
    /* Hours of the day covered: 1 per hourly step, 6 per 6-hour step (both kinds can share a day). */
    const covered = xs.reduce((h, x) => h + (x.hourly ? 1 : 6), 0) >= 18;
    if (!temps.length || (!covered && daily.length)) continue;
    let precip = 0, any = false;
    for (const x of xs) { if (x.hourly && x.precip !== null) { precip += x.precip; any = true; } else if (!x.hourly && x.precip6 !== null) { precip += x.precip6; any = true; } }
    const conds = xs.map((x) => x.condition).filter(Boolean);
    const midday = xs.find((x) => localHour(x.time, tz) >= 11 && localHour(x.time, tz) <= 13)?.condition;
    const worst = conds.sort((a, b) => SEV[b] - SEV[a])[0];
    const pops = xs.map((x) => x.pop).filter((v) => v !== null), winds = xs.map((x) => x.wind).filter((v) => v !== null), gusts = xs.map((x) => x.gust).filter((v) => v !== null);
    const uvs = xs.map((x) => x.uv).filter((v) => v !== null);
    const s = sunTimes(date, lat, lon);
    daily.push({ date, max: round(Math.max(...temps)), min: round(Math.min(...temps)), feelsMax: null, feelsMin: null,
      pop: pops.length ? Math.max(...pops) : null, precip: any ? round(precip, 1) : null, snow: null,
      windMax: winds.length ? Math.max(...winds) : null, gustMax: gusts.length ? Math.max(...gusts) : null, dir: null,
      uvMax: uvs.length ? Math.max(...uvs) : null, condition: (worst && SEV[worst] >= SEV.showers ? worst : midday || worst) || null,
      sunrise: s.sunrise, sunset: s.sunset, polar: s.polar, sunSource: 'calculated', partial: !covered });
  }
  const first = hourly[0];
  const cur = { time: first.time, temp: first.temp, feels: first.feels, feelsSource: first.feels === null ? null : 'calculated', humidity: first.humidity,
    pressure: first.pressure, wind: first.wind, gust: first.gust, dir: first.dir, cloud: first.cloud, precip: first.precip, visibility: null,
    uv: first.uv, uvKind: 'clear-sky', isDay: first.isDay, condition: first.condition, kind: 'model' };
  return {
    provider: { id: 'met-norway', name: 'MET Norway', url: 'https://api.met.no/', licence: 'CC BY 4.0 (Norwegian Meteorological Institute)' },
    timezone: tz, timezoneSource: null, modelUpdated: d.properties?.meta?.updated_at || null,
    current: cur, hourly: hourly.filter((x) => x.hourly).map(({ hourly: _h, precip6: _p, max6: _a, min6: _b, ...x }) => x), daily
  };
}

export const PROVIDERS = { 'open-meteo': openMeteo, weatherapi: weatherApi, 'met-norway': metNorway };
export const providerOrder = (env = {}) => String(env.WEATHER_PROVIDER_ORDER || 'open-meteo,weatherapi,met-norway')
  .split(',').map((s) => s.trim()).filter((s) => PROVIDERS[s]);

/* First provider that answers wins. Every attempt is reported, so a fallback is never silent. */
export async function forecast(lat, lon, { env = {}, fetcher = fetch, cc = '', tzHint = null } = {}) {
  const tzInfo = timezoneFor(lat, lon, cc, tzHint);
  const attempts = [];
  for (const id of providerOrder(env)) {
    try {
      const out = await PROVIDERS[id](lat, lon, { env, fetcher, tz: tzInfo.tz });
      if (!out.timezone) { out.timezone = tzInfo.tz; out.timezoneSource = tzInfo.source; }
      if (!out.timezoneSource) out.timezoneSource = tzInfo.source;
      attempts.push({ provider: id, ok: true });
      return { ...out, attempts, fetched: new Date().toISOString() };
    } catch (e) {
      attempts.push({ provider: id, ok: false, reason: e.skip ? 'not configured' : String(e.message || e).slice(0, 120) });
    }
  }
  throw Object.assign(new Error('No weather provider is answering right now'), { status: 502, attempts });
}

/* ---------- Observations (real station reports only) ---------- */
const MPH_KMH = 1.609344, KT_KMH = 1.852;
export function parseMetar(m) {
  const t = num(m.temp), dp = num(m.dewp);
  const rh = t !== null && dp !== null ? round(100 * Math.exp((17.625 * dp) / (243.04 + dp)) / Math.exp((17.625 * t) / (243.04 + t)), 0) : null;
  const vis = typeof m.visib === 'string' && /\+$/.test(m.visib) ? { km: round(Number(m.visib.replace('+', '')) * MPH_KMH, 0), more: true } : num(m.visib) === null ? null : { km: round(num(m.visib) * MPH_KMH, 1), more: false };
  const obs = m.obsTime ? new Date(m.obsTime * 1000).toISOString() : m.reportTime ? new Date(m.reportTime).toISOString() : null;
  return { station: m.icaoId || '', name: String(m.name || m.icaoId || '').trim(), lat: num(m.lat), lon: num(m.lon), time: obs, temp: t, dewPoint: dp,
    humidity: rh, wind: num(m.wspd) === null ? null : round(num(m.wspd) * KT_KMH, 0), gust: num(m.wgst) === null ? null : round(num(m.wgst) * KT_KMH, 0),
    dir: m.wdir === 'VRB' ? 'variable' : num(m.wdir), visibility: vis, pressure: num(m.altim), weather: m.wxString || '', raw: m.rawOb || '' };
}
export async function observationsNear(lat, lon, { fetcher = fetch, radiusKm = 60, maxAgeH = 3 } = {}) {
  const dLat = radiusKm / 111, dLon = radiusKm / (111 * Math.max(0.2, Math.cos((lat * Math.PI) / 180)));
  const box = [lat - dLat, lon - dLon, lat + dLat, lon + dLon].map((v) => v.toFixed(2)).join(',');
  const list = await get(`${AWC_METAR}?bbox=${box}&format=json&hours=${maxAgeH}`, fetcher, 10000);
  const now = Date.now();
  const best = new Map();
  for (const m of Array.isArray(list) ? list : []) {
    const o = parseMetar(m);
    if (o.lat === null || o.temp === null || !o.time || now - Date.parse(o.time) > maxAgeH * 3600e3) continue;
    o.distanceKm = round(distanceM({ lat, lon }, { lat: o.lat, lon: o.lon }) / 1000, 1);
    if (o.distanceKm > radiusKm) continue;
    const prev = best.get(o.station);
    if (!prev || prev.time < o.time) best.set(o.station, o);
  }
  return [...best.values()].sort((a, b) => a.distanceKm - b.distanceKm);
}
/* Station observations for a map view: every reporting airport in the box (thinned to `limit`). */
export async function observationsInBox(box, { fetcher = fetch, limit = 250 } = {}) {
  const list = await get(`${AWC_METAR}?bbox=${box.map((v) => v.toFixed(2)).join(',')}&format=json&hours=2`, fetcher, 12000);
  const latest = new Map();
  for (const m of Array.isArray(list) ? list : []) {
    const o = parseMetar(m);
    if (o.lat === null || o.temp === null || !o.time) continue;
    const prev = latest.get(o.station);
    if (!prev || prev.time < o.time) latest.set(o.station, o);
  }
  const all = [...latest.values()];
  if (all.length <= limit) return all;
  /* Thin evenly over the box so one dense region does not hide the rest. */
  const cells = new Map(), n = Math.ceil(Math.sqrt(limit));
  for (const o of all) {
    const k = `${Math.floor(((o.lat - box[0]) / (box[2] - box[0] || 1)) * n)}:${Math.floor(((o.lon - box[1]) / (box[3] - box[1] || 1)) * n)}`;
    if (!cells.has(k)) cells.set(k, o);
  }
  return [...cells.values()].slice(0, limit);
}

/* ---------- Air quality (needs the Open-Meteo commercial key; nothing is estimated without it) ---------- */
export async function airQuality(lat, lon, { env = {}, fetcher = fetch } = {}) {
  if (!env.OPEN_METEO_API_KEY) return { available: false, reason: 'not-configured' };
  const d = await get(`${OPEN_METEO_AQ}?latitude=${lat}&longitude=${lon}&current=european_aqi,us_aqi,pm10,pm2_5,nitrogen_dioxide,ozone,sulphur_dioxide,carbon_monoxide&timezone=auto&apikey=${encodeURIComponent(env.OPEN_METEO_API_KEY)}`, fetcher, 10000);
  const c = d?.current;
  if (!c) return { available: false, reason: 'provider-error' };
  const off = Number(d.utc_offset_seconds) || 0;
  return { available: true, time: c.time ? omInstant(c.time, off) : null, europeanAqi: num(c.european_aqi), usAqi: num(c.us_aqi), pm10: num(c.pm10), pm25: num(c.pm2_5),
    no2: num(c.nitrogen_dioxide), o3: num(c.ozone), so2: num(c.sulphur_dioxide), co: num(c.carbon_monoxide), kind: 'model',
    source: { name: 'Open-Meteo Air Quality (CAMS)', url: 'https://open-meteo.com/en/docs/air-quality-api' } };
}

/* ---------- Alerts from authorities ---------- */
export const METEOALARM_COUNTRIES = { at: 'austria', be: 'belgium', ba: 'bosnia-herzegovina', bg: 'bulgaria', hr: 'croatia', cy: 'cyprus',
  cz: 'czechia', dk: 'denmark', ee: 'estonia', fi: 'finland', fr: 'france', de: 'germany', gr: 'greece', hu: 'hungary', is: 'iceland',
  ie: 'ireland', il: 'israel', it: 'italy', lv: 'latvia', lt: 'lithuania', lu: 'luxembourg', mt: 'malta', md: 'moldova', me: 'montenegro',
  nl: 'netherlands', mk: 'republic-of-north-macedonia', no: 'norway', pl: 'poland', pt: 'portugal', ro: 'romania', rs: 'serbia', sk: 'slovakia',
  si: 'slovenia', es: 'spain', se: 'sweden', ch: 'switzerland', gb: 'united-kingdom', ua: 'ukraine' };
const SEVERITY_RANK = { Extreme: 4, Severe: 3, Moderate: 2, Minor: 1, Unknown: 0 };
const pickInfo = (infos, lang) => infos.find((i) => String(i.language || '').toLowerCase().startsWith(lang)) || infos.find((i) => /^en/i.test(i.language || '')) || infos[0];
const norm = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();

export async function nwsAlerts(lat, lon, fetcher) {
  const d = await get(`${NWS}/alerts/active?point=${lat.toFixed(4)},${lon.toFixed(4)}`, fetcher, 10000, { Accept: 'application/geo+json' });
  return (d?.features || []).map((f) => f.properties || {}).filter((p) => p.status !== 'Test').map((p) => ({
    id: p.id, source: 'US National Weather Service', sourceUrl: 'https://www.weather.gov/', event: p.event, headline: p.headline || p.event,
    description: p.description || '', instruction: p.instruction || '', severity: p.severity || 'Unknown', urgency: p.urgency, certainty: p.certainty,
    onset: p.onset || p.effective || null, expires: p.ends || p.expires || null, area: p.areaDesc || '', sender: p.senderName || 'NWS', matched: true,
    link: p['@id'] || null }));
}
/* CAP geometry: polygon "lat,lon lat,lon ..." (one string or a list) and circle "lat,lon radiusKm". */
const capList = (v) => (Array.isArray(v) ? v : v ? [v] : []).map(String);
export function capContains(area, lat, lon) {
  const polys = capList(area.polygon).map((s) => s.trim().split(/\s+/).map((pt) => pt.split(',').map(Number)).filter((p) => p.length === 2 && p.every(Number.isFinite)))
    .filter((p) => p.length >= 3);
  const circles = capList(area.circle).map((s) => { const [c, r] = s.trim().split(/\s+/); const [a, b] = String(c).split(',').map(Number); return [a, b, Number(r)]; })
    .filter((c) => c.every(Number.isFinite));
  if (!polys.length && !circles.length) return null;
  const inPoly = (poly) => {
    let inside = false;
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const [yi, xi] = poly[i], [yj, xj] = poly[j];
      if ((yi > lat) !== (yj > lat) && lon < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) inside = !inside;
    }
    return inside;
  };
  return polys.some(inPoly) || circles.some(([a, b, r]) => distanceM({ lat, lon }, { lat: a, lon: b }) <= r * 1000);
}
/* Names that cover a whole country or nation never prove a warning is local ("England" is in "North East England"). */
const NATION_NAMES = { gb: ['united kingdom', 'great britain', 'england', 'scotland', 'wales', 'northern ireland', 'uk'] };

export async function meteoAlarm(cc, regions, lang, fetcher, lat = null, lon = null) {
  const slug = METEOALARM_COUNTRIES[cc];
  const d = await get(`${METEOALARM}${slug}`, fetcher, 12000);
  const nations = new Set([norm(slug), ...(NATION_NAMES[cc] || [])]);
  const now = Date.now(), wanted = regions.map(norm).filter((r) => r.length > 2 && !nations.has(r));
  const hasPoint = Number.isFinite(lat) && Number.isFinite(lon);
  const out = [];
  for (const w of d?.warnings || []) {
    const infos = w.alert?.info || [];
    if (!infos.length) continue;
    const i = pickInfo(infos, lang);
    if (i.expires && Date.parse(i.expires) < now) continue;
    const params = Object.fromEntries((i.parameter || []).map((p) => [p.valueName, p.value]));
    const level = String(params.awareness_level || '').split(';').map((s) => s.trim());
    const areaList = i.area || [];
    const areas = areaList.map((a) => a.areaDesc).filter(Boolean);
    /* The authority's own boundary decides when it is published; names are only used without geometry.
       matched: true = covers this place, false = published boundary excludes it, null = could not be confirmed. */
    const geo = hasPoint ? areaList.map((a) => capContains(a, lat, lon)).filter((v) => v !== null) : [];
    const byName = wanted.length && areas.some((a) => { const n = norm(a); return wanted.some((r) => n.includes(r) || (n.length > 2 && r.includes(n) && !nations.has(n))); });
    const matched = geo.length ? geo.some(Boolean) : byName ? true : null;
    out.push({ id: w.uuid || w.alert?.identifier, source: 'MeteoAlarm (EUMETNET)', sourceUrl: 'https://meteoalarm.org/', event: i.event || String(params.awareness_type || '').split(';')[1]?.trim() || 'Weather warning',
      headline: i.headline || i.event || 'Weather warning', description: i.description || '', instruction: i.instruction || '',
      severity: i.severity || level[2] || 'Unknown', colour: level[1] || null, urgency: i.urgency, certainty: i.certainty, onset: i.onset || i.effective || null,
      expires: i.expires || null, area: areas.join(', '), sender: i.senderName || '', matched, link: i.web || null });
  }
  return out;
}
const GDACS_RADIUS = { TC: 1200, EQ: 400, FL: 300, VO: 250, WF: 150, DR: 500, TS: 800 };
const GDACS_NAMES = { TC: 'Tropical cyclone', EQ: 'Earthquake', FL: 'Flood', VO: 'Volcanic activity', WF: 'Wildfire', DR: 'Drought', TS: 'Tsunami' };
export async function gdacsEvents(fetcher) {
  const d = await get(gdacsUrl(), fetcher, 15000);
  return (d?.features || []).map((f) => {
    const p = f.properties || {}, g = f.geometry || {};
    const [lon, lat] = g.type === 'Point' && Array.isArray(g.coordinates) ? g.coordinates : [num(p.longitude), num(p.latitude)];
    return { id: `${p.eventtype}-${p.eventid}-${p.episodeid || ''}`, type: p.eventtype, kind: GDACS_NAMES[p.eventtype] || p.eventtype, name: p.name || p.eventname || '',
      alertLevel: p.alertlevel || '', severityText: p.severitydata?.severitytext || '', from: p.fromdate || null, to: p.todate || null,
      country: p.country || '', current: String(p.iscurrent ?? 'true') !== 'false', lat: num(lat), lon: num(lon),
      link: p.url?.report || p.url?.details || 'https://www.gdacs.org/' };
  }).filter((e) => e.lat !== null && e.lon !== null && e.current);
}
export async function alertsFor(lat, lon, { fetcher = fetch, cc = '', regions = [], lang = 'en' } = {}) {
  const checks = [], alerts = [];
  const run = async (name, fn) => { try { const list = await fn(); checks.push({ source: name, ok: true, count: list.length }); alerts.push(...list); } catch (e) { checks.push({ source: name, ok: false, reason: String(e.message || e).slice(0, 80) }); } };
  const tasks = [];
  if (cc === 'us' || cc === 'pr' || cc === 'gu') tasks.push(run('US National Weather Service', () => nwsAlerts(lat, lon, fetcher)));
  if (METEOALARM_COUNTRIES[cc]) tasks.push(run('MeteoAlarm (EUMETNET)', () => meteoAlarm(cc, regions, lang, fetcher, lat, lon)));
  tasks.push(run('GDACS (UN / European Commission)', async () => (await gdacsEvents(fetcher))
    .map((e) => ({ ...e, distanceKm: round(distanceM({ lat, lon }, { lat: e.lat, lon: e.lon }) / 1000, 0) }))
    .filter((e) => e.distanceKm <= (GDACS_RADIUS[e.type] || 300) && e.alertLevel !== '')
    .map((e) => ({ id: e.id, source: 'GDACS (UN / European Commission)', sourceUrl: 'https://www.gdacs.org/', event: e.kind, headline: `${e.kind}${e.name ? ': ' + e.name : ''} (${e.alertLevel} alert)`,
      description: e.severityText, instruction: '', severity: e.alertLevel === 'Red' ? 'Severe' : e.alertLevel === 'Orange' ? 'Moderate' : 'Minor', colour: String(e.alertLevel).toLowerCase(),
      onset: e.from, expires: e.to, area: e.country, distanceKm: e.distanceKm, sender: 'GDACS', matched: true, link: e.link }))));
  await Promise.all(tasks);
  alerts.sort((a, b) => (b.matched === true) - (a.matched === true) || (SEVERITY_RANK[b.severity] || 0) - (SEVERITY_RANK[a.severity] || 0));
  const covered = checks.filter((c) => c.ok).map((c) => c.source);
  const authority = cc === 'us' ? 'US National Weather Service' : METEOALARM_COUNTRIES[cc] ? 'MeteoAlarm (EUMETNET)' : null;
  return { alerts, checks, coverage: authority ? (covered.includes(authority) ? 'national' : 'failed') : 'global-hazards-only', authority };
}

/* ---------- Storms (tropical cyclones) for the map ---------- */
export async function storms(fetcher = fetch) {
  const out = [], checks = [];
  try {
    const d = await get(NHC, fetcher, 10000);
    for (const s of d?.activeStorms || []) {
      const lat = num(s.latitudeNumeric), lon = num(s.longitudeNumeric);
      if (lat === null || lon === null) continue;
      out.push({ id: `nhc-${s.id}`, name: s.name, classification: s.classification, windKt: num(s.intensity), pressure: num(s.pressure), lat, lon,
        movement: [s.movementDir, s.movementSpeed].every((v) => v !== undefined && v !== null) ? { dir: num(s.movementDir), speedMph: num(s.movementSpeed) } : null,
        updated: s.lastUpdate || null, source: 'NOAA National Hurricane Center', link: s.publicAdvisory?.url || 'https://www.nhc.noaa.gov/' });
    }
    checks.push({ source: 'NOAA National Hurricane Center', ok: true });
  } catch (e) { checks.push({ source: 'NOAA National Hurricane Center', ok: false }); }
  try {
    for (const e of (await gdacsEvents(fetcher)).filter((x) => x.type === 'TC')) {
      if (out.some((s) => distanceM(s, e) < 150000)) continue;
      out.push({ id: `gdacs-${e.id}`, name: e.name, classification: 'Tropical cyclone', alertLevel: e.alertLevel, details: e.severityText, lat: e.lat, lon: e.lon,
        updated: e.to || e.from, source: 'GDACS', link: e.link });
    }
    checks.push({ source: 'GDACS', ok: true });
  } catch { checks.push({ source: 'GDACS', ok: false }); }
  return { storms: out, checks };
}

/* ---------- Map layers ---------- */
/* Tile overlays the browser loads directly. All are free for commercial use with attribution:
   NASA GIBS (US Government imagery), Iowa Environmental Mesonet NEXRAD composite (US radar, public NWS data).
   Times for GIBS geostationary imagery are rounded back to the last complete 10-minute scan with a safety lag. */
export function mapLayers(now = new Date(), env = {}) {
  const iso = (ms) => new Date(ms).toISOString().replace(/\.\d{3}Z$/, 'Z');
  const geoTime = iso(Math.floor((now.getTime() - 50 * 60000) / 600000) * 600000);
  /* Himawari skips its full-disk scan at 02:40 and 14:40 UTC every day (housekeeping), so those slots have no image. */
  const himTime = /T(02|14):40:00Z$/.test(geoTime) ? iso(Date.parse(geoTime) - 600000) : geoTime;
  const imergTime = iso(Math.floor((now.getTime() - 6 * 3600e3) / 1800000) * 1800000);
  const yesterday = new Date(now.getTime() - 864e5).toISOString().slice(0, 10);
  const gibs = (layer, time, level, ext = 'png') => `https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/${layer}/default/${time}/GoogleMapsCompatible_Level${level}/{z}/{y}/{x}.${ext}`;
  const layers = [
    { id: 'satellite', group: 'satellite', label: 'Satellite (infrared, live)', kind: 'observed', time: geoTime, opacity: 0.75, maxNative: 6,
      /* GIBS publishes these 2 km geostationary layers only in the GoogleMapsCompatible_Level6 matrix set (Level7 answers HTTP 400). */
      parts: [
        { url: gibs('GOES-East_ABI_Band13_Clean_Infrared', geoTime, 6), boxes: [[-75, -106, 75, -15]] },
        { url: gibs('GOES-West_ABI_Band13_Clean_Infrared', geoTime, 6), boxes: [[-75, -180, 75, -106], [-75, 165, 75, 180]] },
        { url: gibs('Himawari_AHI_Band13_Clean_Infrared', himTime, 6), boxes: [[-75, 75, 75, 165]] }],
      note: 'Geostationary satellites GOES-East, GOES-West and Himawari. Europe, Africa and the Indian Ocean are covered by the daily true-colour layer.',
      attribution: 'NASA GIBS / NOAA / JMA' },
    { id: 'truecolor', group: 'satellite', label: 'Satellite (true colour, daily)', kind: 'observed', time: yesterday, opacity: 1, maxNative: 9,
      parts: [{ url: gibs('VIIRS_NOAA20_CorrectedReflectance_TrueColor', yesterday, 9, 'jpg') }], attribution: 'NASA GIBS / NOAA-20 VIIRS' },
    { id: 'precip-sat', group: 'precip', label: 'Rainfall rate (satellite estimate)', kind: 'observed-estimate', time: imergTime, opacity: 0.8, maxNative: 6,
      parts: [{ url: gibs('IMERG_Precipitation_Rate_30min', imergTime, 6) }], note: 'NASA IMERG half-hourly estimate, about 4–6 hours behind real time.',
      attribution: 'NASA GIBS / GPM IMERG' },
    { id: 'radar-us', group: 'precip', label: 'Weather radar (USA)', kind: 'observed', time: iso(Math.floor(now.getTime() / 300000) * 300000), opacity: 0.7, maxNative: 12,
      parts: [{ url: 'https://mesonet.agron.iastate.edu/cache/tile.py/1.0.0/nexrad-n0q-900913/{z}/{x}/{y}.png', boxes: [[20, -130, 55, -60]] }],
      note: 'NEXRAD composite, updated every 5 minutes. Radar for other countries needs a licensed radar provider.', attribution: 'Iowa Environmental Mesonet / NOAA NWS' }
  ];
  return {
    base: { url: env.WEATHER_BASEMAP_URL || 'https://tile.openstreetmap.org/{z}/{x}/{y}.png', maxZoom: 18,
      attribution: env.WEATHER_BASEMAP_ATTRIBUTION || '© OpenStreetMap contributors' },
    layers,
    stations: { available: true, kinds: ['temperature', 'wind'], source: 'aviationweather.gov METAR reports' },
    grid: { available: !!env.OPEN_METEO_API_KEY, kinds: ['temperature', 'precipitation', 'snowfall', 'cloud', 'wind'], source: 'Open-Meteo forecast models' }
  };
}

/* Gridded model values for a map view (temperature, rain, snow, cloud, wind). Needs the Open-Meteo key: one request
   with many coordinates. Values are the forecast for the hour requested, labelled as model data. */
export const GRID_VARS = { temperature: 'temperature_2m', precipitation: 'precipitation', snowfall: 'snowfall', cloud: 'cloud_cover', wind: 'wind_speed_10m' };
export async function grid(box, kind, { env = {}, fetcher = fetch, n = 9, hourOffset = 0 } = {}) {
  if (!env.OPEN_METEO_API_KEY) return { available: false, reason: 'not-configured' };
  const v = GRID_VARS[kind];
  if (!v) throw Object.assign(new Error('Unknown map layer'), { status: 400 });
  const [s, w, nn, e] = box, lats = [], lons = [];
  for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) { lats.push(round(s + ((nn - s) * (i + 0.5)) / n, 3)); lons.push(round(w + ((e - w) * (j + 0.5)) / n, 3)); }
  const extra = kind === 'wind' ? ',wind_direction_10m' : '';
  const d = await get(`${OPEN_METEO}?latitude=${lats.join(',')}&longitude=${lons.join(',')}&hourly=${v}${extra}&forecast_hours=${Math.max(1, hourOffset + 1)}&timezone=GMT&wind_speed_unit=kmh&apikey=${encodeURIComponent(env.OPEN_METEO_API_KEY)}`, fetcher, 15000);
  const list = Array.isArray(d) ? d : [d];
  const points = list.map((p, i) => ({ lat: lats[i], lon: lons[i], value: num(p?.hourly?.[v]?.[hourOffset]), dir: kind === 'wind' ? num(p?.hourly?.wind_direction_10m?.[hourOffset]) : undefined }))
    .filter((p) => p.value !== null);
  return { available: true, kind, n, box: [s, w, nn, e], points, time: list[0]?.hourly?.time?.[hourOffset] ? list[0].hourly.time[hourOffset] + 'Z' : null, source: 'Open-Meteo', model: true };
}

/* ---------- HTTP handlers ---------- */
const parseBox = (s) => {
  const b = String(s || '').split(',').map(Number);
  if (b.length !== 4 || b.some((v) => !Number.isFinite(v)) || b[0] >= b[2] || b[1] >= b[3] || Math.abs(b[0]) > 90 || Math.abs(b[2]) > 90) return null;
  return [Math.max(-85, b[0]), Math.max(-180, b[1]), Math.min(85, b[2]), Math.min(180, b[3])];
};
/* Expand a view outward to a coarse grid: larger views snap to larger steps, so the number of distinct (cacheable)
   requests stays small whatever boxes callers send. */
export function snapBox([s, w, n, e]) {
  const span = Math.max(n - s, e - w);
  const step = span >= 60 ? 20 : span >= 20 ? 10 : span >= 6 ? 5 : span >= 2 ? 1 : 0.5;
  const dn = (v) => Math.floor(v / step) * step, up = (v) => Math.ceil(v / step) * step;
  return [Math.max(-85, dn(s)), Math.max(-180, dn(w)), Math.min(85, up(n)), Math.min(180, up(e))];
}
/* Per-visitor budget of uncached grid requests (per edge isolate; best effort on top of the shared cache). */
const GRID_BUDGET = { max: 20, windowMs: 10 * 60000 }, gridUse = new Map();
export function gridAllowed(ip, now = Date.now()) {
  const u = gridUse.get(ip);
  if (!u || now > u.reset) { if (gridUse.size > 5000) gridUse.clear(); gridUse.set(ip, { n: 1, reset: now + GRID_BUDGET.windowMs }); return true; }
  if (u.n >= GRID_BUDGET.max) return false;
  u.n++; return true;
}
const langOf = (url) => (String(url.searchParams.get('lang') || 'en').toLowerCase().match(/^[a-z]{2,3}/) || ['en'])[0];
const latLonOf = (url) => {
  const lat = Number(url.searchParams.get('lat')), lon = Number(url.searchParams.get('lon'));
  return validLatLon(lat, lon) && url.searchParams.get('lat') !== null && url.searchParams.get('lon') !== null ? { lat: coord(lat), lon: coord(lon) } : null;
};
const ATTRIB = 'Weather data: Open-Meteo (when licensed), WeatherAPI.com (when configured), MET Norway (CC BY 4.0). Observations: aviationweather.gov (NOAA). Alerts: US NWS, MeteoAlarm (EUMETNET), GDACS, NOAA NHC. Maps: NASA GIBS, Iowa Environmental Mesonet, © OpenStreetMap contributors.';

export async function weatherHandler(request, env = {}, fetcher = fetch, useCache = true) {
  const url = new URL(request.url);
  const action = url.pathname.replace(/^\/api\/weather\/?/, '').replace(/\/$/, '') || 'forecast';
  const memo = (key, ttl, fn) => (useCache ? cached(`aiva-wx-v1-${key}`, ttl, fn) : fn());
  const lang = langOf(url);
  try {
    if (action === 'search') {
      const q = (url.searchParams.get('q') || '').trim();
      if (q.length < 2) return json({ error: 'Type at least two letters of a city, town or place' }, 400);
      const results = await memo(`geo-${lang}-${encodeURIComponent(q.toLowerCase()).slice(0, 200)}`, 86400, () => geocode(q, { env, fetcher, lang }));
      return json({ query: q, results, source: results[0]?.source || null }, 200, 3600);
    }
    if (action === 'layers') return json({ ...mapLayers(new Date(), env), attribution: ATTRIB }, 200, 300);
    if (action === 'storms') return json({ ...(await memo('storms', 900, () => storms(fetcher))), fetched: new Date().toISOString() }, 200, 600);
    if (action === 'stations') {
      const box = parseBox(url.searchParams.get('bbox'));
      if (!box) return json({ error: 'bbox must be south,west,north,east' }, 400);
      if ((box[2] - box[0]) * (box[3] - box[1]) > 3600) return json({ error: 'Zoom in to see station reports', zoomIn: true }, 422);
      const key = box.map((v) => Math.round(v * 2) / 2).join('_');
      const stations = await memo(`st-${key}`, 600, () => observationsInBox(box, { fetcher }));
      return json({ stations, kind: 'observed', source: 'aviationweather.gov (NOAA) METAR', fetched: new Date().toISOString() }, 200, 300);
    }
    if (action === 'grid') {
      const raw = parseBox(url.searchParams.get('bbox')), kind = url.searchParams.get('kind') || 'temperature';
      if (!raw) return json({ error: 'bbox must be south,west,north,east' }, 400);
      if (!GRID_VARS[kind]) return json({ error: 'Unknown map layer' }, 400);
      if (!env.OPEN_METEO_API_KEY) return json({ available: false, reason: 'not-configured' }, 503);
      const hours = Math.max(0, Math.min(48, Math.round(Number(url.searchParams.get('hour')) || 0)));
      /* The paid key is shared by everyone: views are snapped to a coarse grid so nearby views share one cached
         request, and each visitor gets a limited number of uncached requests. */
      const box = snapBox(raw), key = box.join('_');
      const ip = request.headers.get('CF-Connecting-IP') || request.headers.get('X-Forwarded-For') || 'anon';
      /* A refusal is thrown, so it is never stored in the shared cache; only real provider grids are. */
      const g = await memo(`grid-${kind}-${hours}-${key}`, 1800, () => {
        if (!gridAllowed(ip)) throw Object.assign(new Error('Too many map requests. Please wait a few minutes.'), { status: 429 });
        return grid(box, kind, { env, fetcher, hourOffset: hours });
      });
      return json(g, g.available ? 200 : 503, g.available ? 900 : 0);
    }
    const pos = latLonOf(url);
    if (!pos) return json({ error: 'Choose a place or share your location' }, 400);
    const { lat, lon } = pos;
    const cc = (url.searchParams.get('cc') || '').toLowerCase().slice(0, 2);
    const tz = url.searchParams.get('tz');
    if (action === 'place') return json(await memo(`rev-${lang}-${lat}-${lon}`, 86400, () => reverse(lat, lon, { fetcher, lang })), 200, 3600);
    if (action === 'observations') {
      const list = await memo(`obs-${lat.toFixed(2)}-${lon.toFixed(2)}`, 600, () => observationsNear(lat, lon, { fetcher }));
      return json({ stations: list.slice(0, 5), kind: 'observed', source: 'aviationweather.gov (NOAA) METAR', fetched: new Date().toISOString() }, 200, 300);
    }
    if (action === 'air') return json(await memo(`aq-${lat}-${lon}`, 1800, () => airQuality(lat, lon, { env, fetcher })), 200, 900);
    if (action === 'alerts') {
      const regions = (url.searchParams.get('regions') || '').split('|').map((s) => s.trim()).filter(Boolean).slice(0, 6);
      /* Keyed on the exact (3-decimal) point that is classified against warning boundaries, never a coarser cell. */
      const out = await memo(`al2-${cc}-${lang}-${lat}-${lon}-${encodeURIComponent(regions.join('|')).slice(0, 120)}`, 300, () => alertsFor(lat, lon, { fetcher, cc, regions, lang }));
      return json({ ...out, fetched: new Date().toISOString() }, 200, 120);
    }
    if (action === 'forecast') {
      const f = await memo(`fc-${lat}-${lon}-${cc}-${tz || ''}`, 600, () => forecast(lat, lon, { env, fetcher, cc, tzHint: tz }));
      return json({ lat, lon, ...f, attribution: ATTRIB, note: 'Current conditions here are forecast-model values for this hour, not a station observation.' }, 200, 300);
    }
    return json({ error: 'Unknown weather request' }, 404);
  } catch (e) {
    return json({ error: e.status === 400 || e.status === 429 ? e.message :'Weather data is not available right now. Please try again shortly.', attempts: e.attempts || undefined }, e.status && e.status < 500 ? e.status : 502);
  }
}
