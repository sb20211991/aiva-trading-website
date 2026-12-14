# Aiva Holidays (package holidays worldwide)

Aiva Holidays is a category in Aiva Search (🏝️ Holidays) and a button on the dashboard ("Holiday packages"). A traveller describes the trip once (destination anywhere in the world, UK departure airport, date, nights, adults, children, board basis and budget) and Aiva lists trusted UK holiday sellers that fit the budget:

| Budget | Sellers, in order |
| --- | --- |
| Cheapest (deals, 2–3★) | Expedia, Jet2holidays, easyJet holidays, lastminute.com, Trip.com |
| Great value (3–4★) | Expedia, Trip.com, TUI, Jet2holidays, easyJet holidays |
| Premium (4–5★) | Expedia, TUI, British Airways Holidays, Trip.com |
| Luxury (5★, tailor-made) | Kuoni, British Airways Holidays, Expedia, Trip.com |

Each button opens the seller's own public holiday search in a new tab. Expedia opens with the trip already filled in through its public package search link (`/go/package/search/FlightHotel/<depart>/<return>/?FromAirport=…&Destination=…&NumAdult=…`) for adults-only trips of up to 4 adults within 330 days. Expedia rejects that link when children are added without ages, so trips with children open Expedia's holiday search instead. Every other seller opens its holiday search page (its all-inclusive page when "All inclusive" is chosen, where one exists), and "Copy trip" copies the trip details to paste there.

## Where to? (any place in the world)

"Where to?" suggests destinations from the first letter typed, as a list under the box (flag, name, region and country, and a tag such as Country, Island, Coast or Resort). Tapping one fills the box with a name the sellers understand ("Rio de Janeiro, Brazil", "Tenerife, Spain", "Orlando, Florida, United States"). Any other text can still be searched exactly as typed.

- **What it knows**: every country (by its English name and in about 20 other languages and scripts), about 260 holiday islands, coasts, regions and resorts that are not towns (Tenerife, Algarve, Costa del Sol, Majorca, Zante, Sidari, Hersonissos, Bali, Zanzibar…), and every city and town of about 1,000 people or more (about 139,000 places, GeoNames). Accents, capitals, hyphens and apostrophes do not matter ("sao paulo" finds São Paulo), and places also answer to other names: Lisboa, Londres, Wien, Hawler, هەولێر, سلێمانی, москва, 伦敦, NYC.
- **Order**: whole-name matches first, then names that start with what was typed, then later words ("janeiro" finds Rio de Janeiro). Among equals, the best known come first: popular holiday places, capitals, then larger places.
- **Files** (`public/destinations/`, built by `scripts/build-destinations.mjs`, credited in the list as "Places: GeoNames · OpenStreetMap contributors"):
  - `world.txt` (about 180 KB gzipped): countries, holiday areas, cities of 100,000+ people, capitals and resorts, with other names. Fetched the first time someone types in the box, then kept by the browser and the app's offline cache.
  - `towns-0.txt` … `towns-34.txt` (about 40 KB gzipped each): every other town, in alphabetical slices. `world.txt` lists where each slice starts; from the second letter typed, only the slice holding that name is fetched.
- **Villages and small resorts** that are in neither (under about 1,000 people) are looked up online with `GET /api/travel/destinations?q=…`:
  - While typing, it asks Photon (komoot, OpenStreetMap data), a geocoder built for search-as-you-type, only when the app's own list has fewer than five matches for three or more letters, after a short pause.
  - If Photon finds nothing or is down (its public server is a free demo with no uptime promise), the list ends with **Search all places for "…"**. Tapping it sends `&search=1`: Photon again, then Nominatim (OpenStreetMap Foundation). Nominatim's usage policy allows searches a user asks for but not search-as-you-type, so it is only used for that tap.
  - Places only (no addresses, shops or hotels); each answer is cached at the edge for a week; each visitor has 60 lookups per 10 minutes. If both services are unavailable, the box still works with the app's own list, and any text can be searched as typed.
- **Updating the list**: unpack the npm packages `i18n-cities@1.3.0`, `cities-with-1000@1.0.4` and `i18n-iso-countries@7.14.0` (`npm pack`, then untar, in an empty folder) and run, from `pocket-hub`:
  `node scripts/build-destinations.mjs --cities <i18n-cities>/dist/data/cities-1000.js --locales <i18n-cities>/dist/data/locales --geonames <cities-with-1000>/cities1000.txt --countries <i18n-iso-countries>/langs`.
  Holiday areas, the resorts that come first, and short names (NYC, Slemani, Floripa…) are lists at the top of that script. The script reads the packages' data as text and never runs their code. Raise `DATA_VERSION` in `public/aiva-destinations.js` when the files change, so browsers fetch the new ones.

## The seller

The seller is the seller: it builds the package, shows the live price and availability, takes the booking and payment, and handles changes, cancellations, customer service and package protection under its own terms. Aiva does not build, price or sell packages. If Aiva Trading Limited sold flight-inclusive packages itself, it would be the package organiser under the Package Travel and Linked Travel Arrangements Regulations 2018 and would come under the CAA's ATOL rules.

## Earning commission (tracked links)

Without tracked links, every button is an ordinary link with no "Ad" label, and Aiva earns nothing. When a seller approves Aiva in its affiliate programme, set that seller's variable in the Cloudflare Pages project (preview first, then production):

| Seller | Variable |
| --- | --- |
| Trip.com | `TRIPCOM_PACKAGES_AFFILIATE_URL` |
| Expedia | `EXPEDIA_HOLIDAYS_AFFILIATE_URL` |
| Jet2holidays | `JET2HOLIDAYS_AFFILIATE_URL` |
| easyJet holidays | `EASYJET_HOLIDAYS_AFFILIATE_URL` |
| lastminute.com | `LASTMINUTE_HOLIDAYS_AFFILIATE_URL` |
| TUI | `TUI_HOLIDAYS_AFFILIATE_URL` |
| British Airways Holidays | `BA_HOLIDAYS_AFFILIATE_URL` |
| Kuoni | `KUONI_HOLIDAYS_AFFILIATE_URL` |

`/api/travel/holiday-options` serves a link only if it is https and either on that seller's own site or an Awin tracking link (`https://www.awin1.com/cread.php` with numeric `awinmid` and `awinaffid`, and, if present, a `ued` destination on the seller's site). An Awin link without `ued` is sent to the seller page that fits the trip. Never put a password, API key, portal login, session link or HTML snippet in these variables.

A tracked seller moves to the top of its budget lists, its link is marked `sponsored`, and the line "Ad · Aiva may earn a commission on your booking." appears under it. On the preview, check the "Ad" line, the new tab, and that the click shows in the affiliate portal. No test purchase is needed. To stop tracking, remove the variable and redeploy.

## Rules for this card

- Do not show package prices or "from" prices in Aiva. ATOL advertising rules in force from 1 April 2026 require ATOL information next to flight-inclusive package prices, including when affiliates promote them.
- Keep the "Ad" line and the sponsored link on every tracked link, and never label untracked links as ads.
- Use only public seller pages. Report commission only after it appears in the seller's affiliate portal.

## Checks

Run `node test/holiday-test.mjs` from `pocket-hub` (sellers, tracked links, the destination list and its search, and the online lookup with a stand-in for Photon). The "Where to?" box in a phone-sized browser: `node test/e2e/holiday-destinations-ui.mjs <url serving pocket-hub/public>` with `PW_DIR` set to a folder holding Playwright. Both run in the deploy workflow.
