# Aiva Maps: whole-country offline maps

This document covers the offline-pack layer added on top of Aiva Maps (PR #70). It explains the design, how to switch it on, what has been verified, and what is still limited or depends on outside providers.

## What it adds

| Capability | How |
|---|---|
| Download whole cities, regions, countries, several at once | **Countries and regions** in Maps → ⬇️ Offline. Each pack is one PMTiles v3 file plus a search index. Several packs can be ticked and downloaded in one go. |
| Map with no internet, Wi-Fi or mobile data | Tiles are read from the device (IndexedDB) by `aiva-maps-packs.js` through the existing `aivaofl://` loader. Style, sprite and font files are saved when the manager opens online. |
| Offline address and place search | Each pack carries an index of named places, streets, POIs, airports, peaks, parks and water. The index is built at pack time from the street-level tiles. It matches regardless of accents and searches alternative names in many scripts (English, Arabic, Kurdish Sorani, Persian, Turkish, Chinese and others). |
| Offline driving, cycling and walking routes, with automatic rerouting | The existing on-device A* router (`aiva-maps-core.js`) reads the pack's road network. Rerouting during navigation uses the same path. |
| Offline nearby places (hospitals, pharmacies, fuel and so on) | The existing tile-based "nearby" feature reads the pack. |
| Resumable, verified downloads | 8 MB pieces with HTTP range requests. Every piece is checked against the SHA-256 in the catalogue before it is stored. Pause and resume work. A damaged piece is never kept. Updates replace a pack only once the new version is complete. |
| Storage honesty | Shows storage used and quota, asks the browser for persistent storage, and says whether it was granted. |

## Data and legal basis

- **Data:** OpenStreetMap, as Geofabrik's free daily extracts (ODbL). Attribution is shown in the app: "© OpenStreetMap contributors · © OpenMapTiles · Geofabrik".
- **Tiling:** Planetiler (Apache-2.0) in the **OpenMapTiles schema**. This is the same schema that the OpenFreeMap tiles Aiva Maps renders online use, so the existing style, 3D buildings, labels, router and "nearby" all work unchanged on pack tiles.
- **Storage and delivery:** Aiva's own Cloudflare R2 bucket, streamed by `/api/maps/packs` on app.aivatrading.uk. Both domains stay unchanged.
- **Never used for bulk downloads:** tile.openstreetmap.org, OpenFreeMap's public tile servers, or Google services. Google's terms do not allow offline caching. The existing visible-area download (from PR #70) still fetches tiles one by one from OpenFreeMap, which is fine for a city view but not for countries. Country downloads use packs only.

## Turning it on (one-time owner steps)

1. **Cloudflare R2:** in the Cloudflare dashboard, enable R2. Cloudflare asks for a payment method even on the free tier. Then create a bucket, e.g. `aiva-map-packs`.
   - **Free tier:** 10 GB storage, 1M writes and 10M reads a month, and no charge for downloads (egress).
   - **Beyond the free tier:** about US$0.015 per GB a month. As rough examples, Great Britain is about 1–1.5 GB, Iraq about 150–250 MB, and all of China a few GB. Sizes are printed by every build.
2. **R2 API token:** create one with *Object Read & Write* on that bucket. Add its keys as repository secrets `R2_ACCESS_KEY_ID` and `R2_SECRET_ACCESS_KEY`. `CLOUDFLARE_ACCOUNT_ID` already exists.
3. **Repository variable:** add `MAP_PACKS_BUCKET` = `aiva-map-packs`. The next Pocket Hub deploy binds the bucket as `MAP_PACKS`. Without the variable the app says country downloads are "being prepared".
4. **Build packs:** go to Actions → *Aiva Maps region packs* → Run workflow.
   - **Regions:** use Geofabrik ids, e.g. `great-britain,iraq,turkey,iran`.
   - **Very large countries** (USA, Russia, Germany, India, Brazil, Canada): build by state or region, e.g. `bayern`, `california`.
   - **Updates:** re-run to update. Devices see "Update" next to a downloaded pack. The previous file version is kept until the next run, so a device part-way through a download is never broken.

## Verified (evidence)

- `test/map-packs-test.mjs` (CI):
  - **Reader:** tile ids checked against the spec's zoom-1 order and the Hilbert property up to zoom 7. The PMTiles reader is tested on root and leaf directories, run lengths, gzip and metadata.
  - **Search:** accents, Chinese, Kurdish, Arabic, nearest-first ordering.
  - **Build tools:** pieces, hashes, index.
  - **Catalogue merge and clean-up.**
  - **Server:** ranges, suffix ranges, 416, HEAD, path traversal and odd names refused, damaged catalogue never offered.
- `test/e2e/map-packs-browser.mjs` (CI, real Chrome, phone viewport):
  - **Download:** catalogue → download in verified pieces → pause part-way → a corrupted piece is refused and not stored → resume fetches only the missing pieces → survives a page reload.
  - **The real app page:** with **Chrome offline and the server shut down**, tiles are read from the device. Empty sea inside a pack is blank, and places outside it are not covered.
  - **Offline search:** English, Chinese and Kurdish (Sorani) all find London.
  - **Offline route:** the app's own router drives a route in about 70 ms.
  - **Download manager and delete.**
  - Two real bugs were found and fixed by this test. Parallel pieces kept downloading after a failure. A damaged piece could be served again from the browser's HTTP cache, which also doubled storage use; pieces now bypass it.
- **Region-pack workflow on pull requests:** builds a real region (Monaco) with Planetiler from Geofabrik. It checks 60 sampled tiles byte-for-byte against Protomaps' official `pmtiles` CLI, and runs searches on the built index. It does not publish.

## Not verified yet / limitations (honest list)

- **Real phones and airplane mode:** not tested here. The automated tests use desktop Chrome in phone emulation, with network emulation switched off and the server stopped. To be confirmed on an iPhone (Safari and Home-Screen app) and an Android phone (Chrome and the Aiva TWA) once a pack is published. Suggested check: download a pack → airplane mode → force-close and reopen Aiva → map, search, route, voice.
- **iPhone (web app):**
  - **Storage:** downloads are only protected from Safari's automatic clean-up when Aiva is added to the Home Screen. The manager says so.
  - **Background:** GPS and downloads stop when the screen locks or Aiva is in the background. There is no background download on iOS for web apps. Downloads resume from the last piece.
  - **Voice:** uses the voices installed on the phone, which work offline.
- **Android:** Chrome and the TWA keep downloads and GPS while Aiva is open. Offline voice needs the device's text-to-speech voice data to be installed.
- **Offline routing range:**
  - **Distance:** the on-device router works on street-level tiles, up to about 900 tiles around the trip (roughly 30–40 km). Longer trips need a connection.
  - **Data gaps:** turn restrictions, live traffic, closures, speed limits and lane data are **not** used offline. The app says so on every offline route.
  - **Live routes:** speed and lane data come from FOSSGIS OSRM when online.
  - **Next step:** country-scale offline routing needs a precomputed routing graph per pack (for example a contraction-hierarchy graph from OSRM or GraphHopper, packed beside the tiles). That is the next piece of work.
- **Public transport offline:** not available. Timetables (GTFS) would have to be packaged per city. Online, Aiva's existing transit features still apply.
- **Live traffic:** not implemented. It needs a paid provider (for example TomTom or HERE traffic APIs). This would be a paid service, so it needs the owner's approval.
- **Offline voice in other languages:** prompts are translated once online and cached on the device. Speaking depends on the phone having a voice for that language. Kurdish Sorani voices are rare on phones.
- **China:**
  - **OSM coverage:** OSM data in China is thin outside big cities.
  - **Coordinates:** packs use WGS-84 like GPS, so the blue dot lines up with pack maps. GCJ-02 offsets only matter when mixing in Amap or Baidu data.
  - **Law:** Chinese law requires internet map services shown in China to be published by licensed Chinese providers, with a map review number (审图号). Foreign-invested companies cannot hold that licence. Packs are therefore suitable for visitors, not for an app distributed in Chinese app stores.
  - **Reachability:** Cloudflare's normal network is slow or patchy from mainland China. **Download before travelling.**
  - **Licensed option:** a licensed provider (Amap/Gaode or Baidu) needs a commercial agreement and their SDK. This is an owner decision.
- **Pack size limits:** the free build machine (4 CPU, 16 GB RAM, limited disk; each run prints the free space) handles extracts up to roughly 3–4 GB of .osm.pbf. Bigger countries must be split into regions.
