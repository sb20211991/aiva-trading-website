# Aiva transport tickets

The website links to `/?tickets=ferries#travel`, `/?tickets=trains#travel` and `/?tickets=trams#travel` on the app host. These searches do not place orders. Public Direct Ferries route pages, Trainline, Rail Europe, National Rail and the tram networks handle their own sales. Public links have no Aiva commission tracking.

## Enabling the Direct Ferries affiliate tools

1. In the partner portal, register or select the Aiva app website and language. Under Links generate a tracked link to the Direct Ferries booking homepage. Under Tools generate a booking widget for that website.
2. Set `DIRECT_FERRIES_AFFILIATE_URL` to the generated public link and `DIRECT_FERRIES_WIDGET_URL` to just the public iframe `src`, with HTML entities decoded. Both are optional. Use the appropriate Cloudflare Pages environment, or the matching vars section in `wrangler.toml` for public URLs. Both values are returned by `/api/travel/ferry-options`. Never set a password, API key, portal login, password reset link or HTML snippet here.
3. On a preview, confirm the tracking destination, ad disclosure, opt-in iframe and mobile fallback. If the portal uses another domain, verify it with Direct Ferries before changing the allowlist. Confirm referrals in the portal before reporting any commissions. No test purchase is needed.
4. After verification, use the production site’s generated URLs for production. Remove the variables and redeploy to revert to public links.

The ferry-only schedule feed does not certify availability. It filters by the first departure’s local date, removes cancelled services, and excludes mixed journeys from price comparison. The only indicative prices shown are published transit fares. The distributor contract and checkout are separate. Aiva never issues a ferry ticket based on an affiliate click. Native rail checkout still requires a distributor session.

## Cancellations and refunds

Ferries, Trains and Trams each show a **Cancel or refund** card. Aiva only refunds what it sold: the business that took the payment is the only one that can return it.

- **Ferries.** Customers book and pay on Direct Ferries, so the card gives Direct Ferries' own steps (booking reference starting DFP, then Manage booking, then Cancel booking, where Direct Ferries shows the exact refund before confirming) and opens `https://www.directferries.co.uk/myaccount.htm`. Fees depend on the ticket and the ferry company. Aiva cannot cancel a Direct Ferries booking, and Direct Ferries does not cancel bookings by email.
- **Trains and trams bought from a seller.** The card explains Trainline's refund steps and that only the original retailer can refund a ticket, with the National Rail refund rules.
- **Train and tram tickets bought in Aiva** (only possible once a rail distributor is connected). Each ticket under My tickets has **Request refund**. Aiva first shows the distributor's quote (amount back, fee, conditions, expiry), and cancels only when the traveller confirms. `/api/rail/order` takes `refundQuote` and `refund` actions and calls `POST /orders/{orderId}/refund-quote` and `POST /orders/{orderId}/refunds` on the gateway (contract in `functions/_lib/ticket-refunds.js`). A refund needs the email on the ticket and the refund token from the order reply, which stays on the buying device. Someone who has lost that device contacts Aiva. A cancelled ticket loses its barcode in the app.

In-app ferry refunds need in-app ferry sales first: a signed ferry distributor API (see `functions/_lib/ferry-sales.js`).

## Checks

Run `node test/ferry-test.mjs` and `node test/rail-test.mjs` from `pocket-hub`. Serve `public` locally, then run `node test/e2e/transport-tickets.mjs http://127.0.0.1:8766` and `node test/e2e/ticket-refunds.mjs http://127.0.0.1:8766` with Playwright installed. The browser tests use fixtures and block external requests.
