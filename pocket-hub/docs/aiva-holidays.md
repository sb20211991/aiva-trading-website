# Aiva Holidays (flight + hotel packages)

Aiva Holidays sends travellers to Trip.com's flight + hotel packages through a tracked affiliate link. Trip.com is the seller: it builds the package, takes the payment, and handles changes, cancellations, customer service and any package protection under its own terms. Aiva does not build, price or sell packages. If Aiva Trading Limited sold flight-inclusive packages itself, it would be the package organiser under the Package Travel and Linked Travel Arrangements Regulations 2018 and would come under the CAA's ATOL rules.

Until `TRIPCOM_PACKAGES_AFFILIATE_URL` is set, `/api/travel/holiday-options` returns no link and the Aiva Holidays card stays hidden. Travellers see nothing.

## Switching it on

1. Join the Trip.com Affiliate Programme as Aiva Trading Limited and wait for approval.
2. In the Trip.com affiliate portal, generate a tracked link to the Flight + Hotel (packages) page of the UK site.
3. Set `TRIPCOM_PACKAGES_AFFILIATE_URL` to that public link, first in the Cloudflare Pages preview environment. Only https links on trip.com or its subdomains are accepted. Never put a password, API key, portal login, session link or HTML snippet here.
4. On the preview, check that the card appears under Aiva Search, the "Ad" line is visible, the button opens Trip.com in a new tab, and the click shows in the Trip.com portal. No test purchase is needed.
5. Set the same variable for production. To hide the card again, remove the variable and redeploy.

If the programme is joined through Awin instead, its links use an Awin domain. Confirm the link with Trip.com first, then extend the allowlist in `functions/api/travel/holiday-options.js` and its test.

## Rules for this card

- Do not show package prices or "from" prices in Aiva. ATOL advertising rules in force from 1 April 2026 require ATOL information next to flight-inclusive package prices, including when affiliates promote them.
- Keep the "Ad · Aiva may earn a commission on your booking." line and the sponsored link.
- Report commission only after it appears in the Trip.com portal.

## Checks

Run `node test/holiday-test.mjs` from `pocket-hub`.
