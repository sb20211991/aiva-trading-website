# Aiva Weather

Live weather, forecasts, official warnings and a world weather map, inside the Aiva app (`app.aivatrading.uk/#weather`)
and on the website (`aivatrading.uk/weather.html`). One implementation serves both:

| Part | File |
|---|---|
| Server library (providers, fallback, caching, alerts, maps) | `pocket-hub/functions/_lib/weather.js` |
| App API route | `pocket-hub/functions/api/weather/[[path]].js` |
| Website API route (library copied in at build) | `functions/api/weather/[[path]].js`, `scripts/build-pages-assets.mjs` |
| Interface (section, dashboard card, Aiva Search card, map) | `pocket-hub/public/aiva-weather.js` (copied to the website as `assets/aiva-weather.js`) |
| Tests | `pocket-hub/test/weather-test.mjs`, `scripts/weather-website-test.mjs` |

## Where it appears

- **Aiva Weather section**: search any place worldwide, "My location" (asks for permission), current conditions,
  nearest station observation, 48-hour chart, daily forecast (9–10 days without a paid key, 14 with it), warnings,
  air quality, saved places with side-by-side comparison, world map. °C/°F, km/h/mph/m/s/knots, light/dark/auto theme,
  8 interface languages (English, Arabic, Kurdish Sorani, Turkish, Chinese, Spanish, French, German; Arabic and Kurdish
  right-to-left). On the website the existing page translator handles other languages.
- **Home dashboard**: a local weather card (only after the user taps "Show local weather", or once they have used My location).
- **Aiva Search**: after a search, a "Weather at your destination" card with the forecast from the travel date.

## API (`GET /api/weather/...`)

`forecast`, `observations`, `alerts`, `air`, `search`, `place`, `layers`, `storms`, `stations`, `grid`.
All take `lat`/`lon` (or `q`, `bbox`) and `lang`. Replies are edge-cached: forecast 10 min, observations 10 min,
alerts 5 min, storms 15 min, search 24 h. The browser refreshes every 10 minutes while the section is open and
again when the tab returns to the foreground.

## Providers and licensing

Aiva is a commercial service, so only sources that allow commercial use are called.

| Data | Source | Licence / cost | Key |
|---|---|---|---|
| Forecast (primary when licensed): 16 days, feels-like, visibility, UV | Open-Meteo customer API | Commercial subscription, from about €29/month (Standard, 1M calls/month) | `OPEN_METEO_API_KEY` |
| Air quality (European/US AQI, PM2.5, PM10, NO₂, O₃, SO₂) | Open-Meteo Air Quality (CAMS) | Same subscription | same |
| Forecast maps (temperature, rain, snow, cloud, wind) | Open-Meteo multi-point forecast | Same subscription | same |
| Forecast (optional second provider) | WeatherAPI.com | From about $7/month (Starter) | `WEATHERAPI_KEY` |
| Forecast (always-on fallback, ~9 days worldwide) | MET Norway Locationforecast 2.0 | Free incl. commercial, CC BY 4.0, identifying User-Agent | none |
| Observed conditions (nearest reporting station) | NOAA aviationweather.gov METAR | US Government, free | none |
| Warnings, USA | US National Weather Service | Public domain | none |
| Warnings, 38 European countries incl. UK | MeteoAlarm (EUMETNET) | Free with attribution | none |
| Global hazards (earthquakes, cyclones, floods, volcanoes, wildfires) | GDACS (UN / European Commission) | Free with attribution | none |
| Hurricane tracking (Atlantic, East Pacific) | NOAA National Hurricane Center | Public domain | none |
| Satellite imagery, satellite rainfall estimate | NASA GIBS (GOES, Himawari, NOAA-20, IMERG) | Free, attribution requested | none |
| Radar (USA) | Iowa Environmental Mesonet NEXRAD composite | Free | none |
| Base map | OpenStreetMap tiles | Free with attribution; heavy commercial use should move to a paid tile host (`WEATHER_BASEMAP_URL`) | none |
| Place search | OpenStreetMap Nominatim (Open-Meteo geocoding when licensed) | Free, fair-use (cached 24 h) | none |

Not used, on purpose: the free Open-Meteo API (non-commercial only) and the free RainViewer radar API (personal and
educational use only).

Provider order is `open-meteo, weatherapi, met-norway` (override with `WEATHER_PROVIDER_ORDER`). Providers without a key
are skipped; a failing provider falls through to the next, and the reply's `attempts` list shows what happened.

## Honesty rules (tested)

- No value is invented. Feels-like (when the provider gives none) and sunrise/sunset (MET Norway) are calculated from
  provider data with standard formulas and labelled "calculated".
- Model values for "now" are labelled as forecast-model values, not observations. Observations show the station,
  distance and report time.
- "No active warnings" is only shown when the national authority was actually reached. Where no national feed is
  connected, the app says so and points to the local meteorological service.
- API keys stay in Pages secrets on the server; nothing in browser code or replies contains them.

## Turning on the paid features

1. Subscribe to Open-Meteo (Standard) and/or WeatherAPI.com.
2. Add the key as a GitHub repository secret `OPEN_METEO_API_KEY` / `WEATHERAPI_KEY`. The app's deploy workflow copies
   it to the `aiva-pocket-hub` Pages project. For the website, add the same secret to the `aiva-trading` Pages project
   (Cloudflare dashboard → Pages → aiva-trading → Settings → Variables and secrets).
3. Redeploy. Forecast maps, air quality and 14-day forecasts switch on automatically.

## Known limits

- National warnings are connected for the USA and 38 European countries (including the UK). Elsewhere (for example
  Iraq, Türkiye, China, the Gulf) only global hazards from GDACS are checked; national feeds can be added per country.
- Live radar covers the USA only. Global precipitation is the NASA IMERG satellite estimate (about 4–6 hours behind).
  Worldwide live radar needs a licensed provider (for example Rainbow Weather or Xweather).
- Live infrared satellite covers the Americas and Asia–Pacific; Europe, Africa and the Indian Ocean use the daily
  true-colour layer (NASA GIBS has no Meteosat layer).
- Without the Open-Meteo key: about 9 days of forecast, no air quality, no gridded forecast maps (station maps still work).
- Interface languages beyond the eight listed fall back to English inside the app.
