# Aiva Maps: offline maps, navigation and public transport

This document covers the offline layer added on top of Aiva Maps (PR #70, continued in PR #71): what it does, how it's built, the evidence for it, and what still needs the owner or is limited.

## What a downloaded pack gives you

A **pack** is one download per city, region or country. It holds four parts:

| Part | Built from | Used for |
|---|---|---|
| Map tiles (`.pmtiles`) | OpenStreetMap via Geofabrik → Planetiler (OpenMapTiles schema) | Map display, 3D buildings, labels in many scripts, nearby places |
| Road graph (`.route.bin`) | OpenStreetMap roads via osmium → `map-route-graph.mjs` | Whole-pack driving, cycling and walking routes (any distance), as detailed below |
| Search index (`.tsv.gz`) | Built from the street-level tiles | Offline search of names, alternative names in many scripts, and place types; towns and cities first |
| Timetable (`.transit.bin`, optional) | Open GTFS feeds via `map-transit-pack.mjs` | Offline public-transport journeys (up to 2 changes, walks between stops) and departure boards |

The road graph covers:

- **Directions:** one-way streets and **turn restrictions**.
- **Speed limits:** posted limits from `maxspeed`, shown as a road sign during navigation.
- **Lane arrows:** from `turn:lanes`.
- **Junctions:** roundabout exit numbers, slip roads with destination signs, merges and forks.

**Downloads:**

- **How:** in 8 MB pieces, each SHA-256 checked before it's stored. Downloads pause and resume, and several packs can download at once.
- **Updates:** keep the old version until the new one is complete.
- **Storage:** IndexedDB. In the native app that's app storage, which the system does not clear.

**Navigation:**

- **Route source:** offline routes come from the pack's road graph whenever no live router is reachable. After any failed request, the app treats itself as offline for 30 seconds, because some WebViews still report "online" in airplane mode.
- **Rerouting:** works offline too.
- **Voice:** spoken by the phone's own voices in the chosen language. Simplified Chinese prompts are bundled. Other non-English prompts can be translated and cached while online.
- **Background GPS:** the native app keeps GPS running in the background (Android foreground service, iOS background location).

## Data sources and licences

- **Map and roads:** OpenStreetMap contributors (ODbL), as Geofabrik daily extracts. Attribution is shown in the app.
- **Map schema:** OpenMapTiles (CC-BY). The tiler is Planetiler (Apache-2.0); the map engine is MapLibre GL JS (BSD).
- **Timetables:** open GTFS only, with each source and licence stored in the pack. The Essex test package uses England's **Bus Open Data Service** (Department for Transport, Open Government Licence v3).
- **Native shell:** Capacitor (MIT), with `@capacitor-community/background-geolocation` (MIT).
- **Not used:** public OpenStreetMap or OpenFreeMap tile servers for downloads, and Google services.

## Evidence (automated, in CI on every change)

- **Unit tests:**
  - `map-router-test.mjs` (one-way, turn restriction, lane arrows, speed limits, roundabout exits, a 124 km motorway trip with slip roads, pruned search equal to the full search);
  - `map-transit-test.mjs` (bus → walk → train with a change, missed connection, Christmas Day exceptions, departure boards);
  - `map-packs-test.mjs` (pack format, downloads, server, test package in parts).
- **Real Chrome** (`map-packs-browser.mjs`), with the network off and the server stopped:
  - map tiles, search in English, Chinese and Kurdish;
  - the 124 km offline route in about 30 ms;
  - lane guidance and speed limits;
  - a bus-and-train journey with a departure board;
  - pause/resume and a refused corrupted piece.
- **Real Essex pack** (built at every deploy from real OpenStreetMap data, shipped on the preview):
  - 32.6 MB map plus 29.7 MB road graph;
  - 264,226 junctions and 682 turn restrictions;
  - 52,235 searchable places;
  - 60 of 60 tiles byte-identical to Protomaps' official `pmtiles` CLI;
  - pieces downloaded from the live preview match their SHA-256.
- **Android emulator** (native test app `uk.aivatrading.nav`, API 34, run in CI):
  - downloads the Essex package on the device (63 MB in 15 s);
  - **airplane mode on, app force-stopped and restarted**;
  - the app starts and the map renders from the pack;
  - offline search works;
  - offline route Grays → Chelmsford: 43.9 km in 0.5 s, with roundabout exits and 12 speed-limit sections;
  - navigation starts with **native background GPS**, then the **Home button** puts the app in the background;
  - 36 of 40 emulator GPS fixes reached navigation while backgrounded, with the "navigating" notification showing;
  - screenshots are kept as CI artifacts.
- **Great Britain benchmark** (`gb-route-benchmark` job): long trips across the whole country, calculated offline and compared with the live FOSSGIS OSRM router (distance, time, compute time, junctions searched).

## Needs the owner

| Item | Why | Cost | Link |
|---|---|---|---|
| Cloudflare R2 bucket + API token | Publish country packs (the Essex test package works without it) | Free up to 10 GB; then about US$0.015/GB-month; no download fees | https://dash.cloudflare.com/?to=/:account/r2/overview |
| Apple Developer Program | Install the native app on real iPhones (TestFlight) and publish it; needed for background navigation on iPhone | US$99/year | https://developer.apple.com/programs/enroll/ |
| Google Play Console (optional) | Publish the native Android app (sideloading the test APK needs nothing) | US$25 once | https://play.google.com/console/signup |
| Mainland China map provider | Approved data and distribution rights | Obtain a quote covering offline use | https://lbs.amap.com / https://lbsyun.baidu.com |
| Live traffic (optional) | Traffic and incidents online | Paid providers (e.g. TomTom, HERE); free tiers exist but are limited | approval needed |

### Cloudflare R2 publishing

The Pages app uses the `MAP_PACKS` bucket binding. The S3 credentials belong only in the GitHub Actions publisher. In the repository's **Settings → Secrets and variables → Actions**, set `MAP_PACKS_BUCKET` under **Variables** (the workflows also accept `MAP_PACK_BUCKET` as a fallback when `MAP_PACKS_BUCKET` is not set), and enter the replacement Access Key ID and Secret Access Key under **Secrets** as `R2_ACCESS_KEY_ID` and `R2_SECRET_ACCESS_KEY`. The workflow also uses the existing `CLOUDFLARE_ACCOUNT_ID` secret. Use a Cloudflare R2 token scoped to Object Read & Write on the maps bucket. Production DNS does not need to be changed. Preview deployments ship the Essex test pack independently of the production bucket.

Once the workflow is on the default branch, start with a small supported region and check its entry and a byte-range download against the catalogue's SHA-256. Retire the previous token after a successful verification and after checking for other consumers. The publisher retains old, versioned components for downloads that started using an older catalogue.

### Mainland China

The pack builder excludes mainland China from the public pipeline. Confirm an approved data source and written rights for offline downloads, search, routing and redistribution before enabling mainland coverage. The [State Council's map-management regulation](https://xzfg.moj.gov.cn/front/law/detail?LawID=421) covers map review and internet map services. Confirm applicable licensing and hosting requirements with the provider and local counsel.

The app includes Simplified Chinese guidance prompts. A compatible installed device voice is needed for audio in airplane mode. Test mainland coverage and voice on physical phones when a compliant package is available.

## Map views and the main screen (light by default)

- **Light by default:** Maps opens on the light map whatever the phone's dark-mode setting. Earlier versions switched to the dark map after sunset ("Automatic"); everyone is moved to Light once. Dark and Automatic remain in the style selector and settings.
- **From and To on the main screen:** From (blank = My location, 📍 resets it), To, swap (⇅), voice search, Walk / Drive / Cycle / Transit and **Find route**. Suggestions appear as you type and come from downloaded areas when offline. Enter in To still runs the assistant ("nearest pharmacy", "take me to … on foot").
- **Filters:** hotels, restaurants, cafés, supermarkets, shopping centres, hospitals, pharmacies, fuel, EV charging, parking, airports, rail, metro, tram, bus, attractions and toilets (plus police, ATMs, ferries). They read the map tiles, so they work offline in downloaded areas.
- **Driving side:** roundabout symbols and directions follow each country's side of the road (OpenStreetMap's `driving_side` on live routes; known left-hand-traffic regions on offline routes).

| View (🗺️ button, 13 in all) | What it draws | Offline | Needs |
|---|---|---|---|
| Standard (light) | OpenFreeMap / OpenMapTiles | Yes, in downloaded areas | Nothing |
| Photorealistic 3D navigation | 3D buildings with OpenStreetMap heights and colours, 3D terrain, sky, 62–65° driver camera; licensed imagery underneath when configured | Buildings yes; terrain and imagery online only | Nothing (imagery optional) |
| Satellite / Hybrid | Licensed aerial imagery (Hybrid adds roads and names) | No — falls back to Standard | `MAPS_IMAGERY_PROVIDER` + `MAPS_IMAGERY_KEY` |
| 3D city | 3D buildings, tilted camera | Yes | Nothing |
| Street level | Tap a spot: opens Mapillary or Google Street View in a new tab; green Mapillary coverage on the map with a token | No | Optional `MAPILLARY_TOKEN` (free) |
| Terrain | Hillshade and 3D terrain (AWS Terrain Tiles) | No | Nothing |
| Earth from space | NASA Blue Marble satellite colours (free, city-level detail), streets fade in as you zoom | No | Nothing |
| 3D globe | Round, spinnable Earth (MapLibre globe) with NASA imagery | Map yes; imagery online | Nothing |
| Earth at night | NASA Black Marble city lights on the dark map | No | Nothing |
| Bright / Minimal | OpenFreeMap Bright and Positron designs on the same tiles | Yes, once viewed online | Nothing |
| Dark | OpenFreeMap dark | Yes | Nothing |

Provider keys are repository secrets, applied to the Pages project at deploy. Nothing paid is switched on by the code.

- **Satellite imagery (choose one):** Esri World Imagery through ArcGIS Location Platform (`MAPS_IMAGERY_PROVIDER=esri`; 2 million basemap tiles a month free, then pay-as-you-go), or MapTiler Satellite (`maptiler`; check that your plan allows commercial use). Restrict the key to `app.aivatrading.uk`, because the browser needs it.
- **Street level:** Mapillary client token from the Mapillary developer dashboard (free, imagery CC BY-SA, attribution shown).
- **True photographic 3D city models** (Google Photorealistic 3D Tiles) are **not** included: they are an Enterprise-priced Google Map Tiles API product (1,000 free root requests a month, then billed), need a Google billing account, must be drawn by a separate 3D Tiles renderer (CesiumJS or deck.gl) and cannot be stored for offline use. The Photorealistic 3D view uses OpenStreetMap buildings and terrain instead and says so.
- **Evidence:** `test/e2e/maps-views-ui.mjs` (phone-sized Chrome, phone in dark mode, CI on every change) checks the light default and the migration, the eight views, the satellite fallback without a key and offline, imagery with a key, the 3D camera in navigation, From/To suggestions, swap and Find route, and the filters.

## Limitations (honest list)

- **Real phones:** not yet tested on a real iPhone or Android. The emulator and desktop Chrome tests above are the closest available here. A step-by-step real-phone test is in the pull request.
- **iPhone:** the native shell is ready and compiles for the iOS Simulator in CI. Installing on an iPhone needs the Apple Developer account.
  - The **web app** on iPhone pauses GPS with the screen locked, and Safari may clear downloads unless Aiva is on the Home Screen.
- **Offline routing:** there's no live traffic or road closures offline.
  - **Road-data detail:** lanes and speed limits appear only where OpenStreetMap maps them.
  - **Across packs:** routing between two separately downloaded packs (e.g. England → Scotland as two packs) is not joined. Download one pack covering both, e.g. Great Britain.
  - **Memory:** a whole-country graph (Great Britain) needs a few hundred MB of phone memory while routing. Regional packs are much smaller.
- **Public transport offline:** planned timetables only, with no live delays.
  - **Window:** timetables cover 35 days from the build, so packs should be rebuilt weekly.
  - **UK rail:** has no open GTFS feed. Rail timetables need a separate licence (e.g. Rail Delivery Group data), so the Essex test package has buses only.
  - **Overnight trips:** services from the previous day that run past midnight aren't offered.
- **Very large countries:** USA, Russia, India, Brazil and Canada must be built as states or regions on the free build machines.
