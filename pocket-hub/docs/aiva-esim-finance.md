# Aiva eSIM and Aiva Finance markets

## Aiva Finance: live markets (`public/aiva-markets.js`)

| Feature | Source | Refresh |
|---|---|---|
| 100 cryptocurrencies, rank, 1h/24h/7d change, high/low, volume | CoinGecko (`/api/finance/crypto`, 20 s edge cache) | every 30 s, 24/7 |
| ~160 world currencies | Coinbase live mid-market; ECB (Frankfurter) and ExchangeRate-API fill gaps | every 2 min |
| 24-hour currency change, gainers/losers | ECB reference rates, day on day (`/api/finance/fxchange`) | twice an hour |
| Gold, silver, platinum, palladium (per troy ounce) | Coinbase live feed (XAU, XAG, XPT, XPD where published) | every 2 min |
| Charts 1H, 1D, 1W, 1M, 1Y | Crypto: CoinGecko market_chart. Currencies: ECB daily (1W, 1M, 1Y only) | on open |

- **Live** means refreshed on schedule. **Delayed** means the last refresh failed or the provider's own timestamp is more than 10 minutes old. **Offline** means no connection; the last prices saved on the phone are shown and labelled.
- **Favourites and price alerts** are kept on the device. Alerts are checked while Aiva is open; they use phone notifications when allowed, otherwise an in-app banner. Background push would need a push service, which is not part of this change.
- **Not included:** oil, gas, wheat and other commodities, and metals history. There is no free feed licensed for that; it needs a paid market-data licence. Aiva does not buy, sell or hold anything, and no trading is switched on.
- **Optional:** `COINGECKO_API_KEY`, a free CoinGecko demo key, gives a higher rate limit.

## Aiva eSIM (`public/aiva-esim.js`, `functions/_lib/esim.js`)

- **Data:** packages, prices and availability come only from providers connected through their reseller API: **Airalo Partner API** and **eSIM Go API**. Without credentials, no package or price is shown. Every provider then opens its own site in the same tab, as an affiliate link once approved.
- **Prices:** provider cost × (1 + `ESIM_MARGIN_PERCENT`, default 15 %), never below the provider's recommended retail price, converted to GBP at the live rate. Checkout re-reads the price from the provider; the browser's price is never trusted.
- **Buying:** Stripe Checkout in the same tab and back to Aiva. The customer must confirm the phone supports eSIM: dial *#06# and look for an EID. Fulfilment is idempotent on return and by webhook. If the provider cannot issue the eSIM, the payment is **refunded automatically**.
- **After purchase:** QR code, SM-DP+ address and activation code, Apple direct install (Airalo), remaining data and expiry, top-ups, and My eSIMs (kept on the device; usage needs the purchase's own Stripe session).
- **Filters:** country, provider, cheapest, best price per GB, data (1 GB to 100 GB, unlimited), validity (1 to 365 days), 5G, calls, SMS, hotspot and top-ups. Each filter works only where the provider publishes that field.
- **Owner dashboard** (eSIM page → Owner dashboard): sales, revenue, provider costs, Stripe fees, refunds and margin, by provider and by destination. It is read from Stripe and needs `AIVA_ADMIN_TOKEN`.
- **Search engines:** `/esim`, `/esim/{country}` (249 destinations), `/currency`, `/currency/{code}` and `/sitemap.xml`. Pages are server-rendered with live data, canonical URLs and schema.org markup. Prices appear only when a provider is connected.
- **Flights and hotels:** after a search, Aiva Search shows "Mobile data in {country}", which opens eSIMs for the destination.

### Settings (repository secrets, applied to Cloudflare at deploy)

| Secret | Purpose |
|---|---|
| `AIRALO_CLIENT_ID`, `AIRALO_CLIENT_SECRET`, `AIRALO_ENV` | Airalo Partner API (`sandbox` by default; `production` when approved) |
| `ESIMGO_API_KEY`, `ESIMGO_CURRENCY` | eSIM Go API key (Account Settings → API Details) and organisation currency |
| `ESIM_MARGIN_PERCENT` | Aiva's margin over provider cost (default 15) |
| `ESIM_SALES_LIVE` | `true` to sell with a live Stripe key (also needs `AIVA_PAY_LIVE=true`) |
| `STRIPE_ESIM_WEBHOOK_SECRET` | Stripe webhook endpoint `https://app.aivatrading.uk/api/esim/webhook`, event `checkout.session.completed` |
| `AIVA_ADMIN_TOKEN` | Owner dashboard password (16+ characters) |
| `ESIM_AFFILIATE_{AIRALO,HOLAFLY,NOMAD,SAILY,UBIGI,YESIM,GIGSKY,ALOSIM,MAYA}` | Tracking link from each affiliate programme |

### Evidence

- `test/esim-test.mjs`: stubbed providers and Stripe; pricing, checkout, idempotent fulfilment, refund on failure, ownership checks, dashboard, webhook signature, finance history and SEO pages.
- `test/e2e/finance-esim-ui.mjs`: phone-sized Chrome; markets, flashes, gainers and losers, metals, favourites, charts, alerts, offline label, eSIM search, filters, same-tab checkout, QR and usage.
- Deploy check: the deployed API, pages and sitemap answer.
