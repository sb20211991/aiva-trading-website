# Aiva Holidays (package holidays worldwide)

Aiva Holidays is a category in Aiva Search (🏝️ Holidays) and a button on the dashboard ("Holiday packages"). A traveller describes the trip once (destination anywhere in the world, UK departure airport, date, nights, adults, children, board basis and budget) and Aiva lists trusted UK holiday sellers that fit the budget:

| Budget | Sellers, in order |
| --- | --- |
| Cheapest (deals, 2–3★) | Expedia, Jet2holidays, easyJet holidays, lastminute.com, Trip.com |
| Great value (3–4★) | Expedia, Trip.com, TUI, Jet2holidays, easyJet holidays |
| Premium (4–5★) | Expedia, TUI, British Airways Holidays, Trip.com |
| Luxury (5★, tailor-made) | Kuoni, British Airways Holidays, Expedia, Trip.com |

Each button opens the seller's own public holiday search in a new tab. Expedia opens with the trip already filled in through its public package search link (`/go/package/search/FlightHotel/<depart>/<return>/?FromAirport=…&Destination=…&NumAdult=…`) for adults-only trips of up to 4 adults within 330 days. Expedia rejects that link when children are added without ages, so trips with children open Expedia's holiday search instead. Every other seller opens its holiday search page (its all-inclusive page when "All inclusive" is chosen, where one exists), and "Copy trip" copies the trip details to paste there.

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

Run `node test/holiday-test.mjs` from `pocket-hub`.
