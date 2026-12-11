# Aiva transport tickets

The website links to `/?tickets=ferries#travel`, `/?tickets=trains#travel` and `/?tickets=trams#travel` on the app host. These searches do not place orders. Public Direct Ferries route pages, Trainline, Rail Europe, National Rail and the tram networks handle their own sales. Public links have no Aiva commission tracking.

## Enabling the Direct Ferries affiliate tools

1. In the partner portal, register or select the Aiva app website and language. Under Links generate a tracked link to the Direct Ferries booking homepage. Under Tools generate a booking widget for that website.
2. Set `DIRECT_FERRIES_AFFILIATE_URL` to the generated public link and `DIRECT_FERRIES_WIDGET_URL` to just the public iframe `src`, with HTML entities decoded. Both are optional. Use the appropriate Cloudflare Pages environment, or the matching vars section in `wrangler.toml` for public URLs. Both values are returned by `/api/travel/ferry-options`. Never set a password, API key, portal login, password reset link or HTML snippet here.
3. On a preview, confirm the tracking destination, ad disclosure, opt-in iframe and mobile fallback. If the portal uses another domain, verify it with Direct Ferries before changing the allowlist. Confirm referrals in the portal before reporting any commissions. No test purchase is needed.
4. After verification, use the production site’s generated URLs for production. Remove the variables and redeploy to revert to public links.

The ferry-only schedule feed does not certify availability. It filters by the first departure’s local date, removes cancelled services, and excludes mixed journeys from price comparison. The only indicative prices shown are published transit fares. The distributor contract and checkout are separate. Aiva never issues a ferry ticket based on an affiliate click. Native rail checkout still requires a distributor session.

## Checks

Run `node test/ferry-test.mjs` and `node test/rail-test.mjs` from `pocket-hub`. Serve `public` locally, then run `node test/e2e/transport-tickets.mjs http://127.0.0.1:8766` with Playwright installed. The browser test uses fixtures and blocks external requests.
