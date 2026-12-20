# Aiva Pay — setup and operations

Universal checkout for Aiva Trading Limited. **Never put secret values in this file, in commits, or in chat.**

## Runtime (verified)

- Cloudflare **Pages** project `aiva-trading` (serves aivatrading.uk, www, app.aivatrading.uk), Pages Functions in `functions/`.
- Deploys: push to `main` → `.github/workflows/deploy-production.yml` (runs `npm test`, deploys, smoke-checks).
- Storage: D1 binding `ORDERS_DB` (`aiva_orders`). Aiva Pay adds tables with `CREATE TABLE IF NOT EXISTS`
  (additive, same self-migrating pattern as `commerce.js`): `pay_requests`, `pay_sessions`, `pay_config`.
  Every payment is a row in the existing `orders` table (`provider` column = square / stripe / paypal / bitpay).

## URLs

| Purpose | URL |
|---|---|
| Universal QR destination (public, unchanged original page) | `https://aivatrading.uk/pay` |
| Owner’s private page (two parts + bank transfer), only via the private QR | `https://aivatrading.uk/pay-private?k=…` (dashboard → **My private QR**) |
| Payment request (order/invoice, amount fixed on server) | `https://aivatrading.uk/pay?r=APXXXXXXXXXX` |
| Receipt / status | `https://aivatrading.uk/pay-receipt.html?id=…` (receipt only for confirmed payments) |
| Merchant dashboard | `https://aivatrading.uk/merchant-tools/payments.html` (merchant admin key) |

QR rules: public QR codes encode only `/pay` or an opaque request id (`?r=`). Amounts are never encoded in a QR code.
`?amount=` / `?ref=` links only pre-fill the form; the customer must tick a confirmation of the exact amount and payee,
and the server checks it (`confirmedAmountPence`) and records `customerConfirmedAt` and `amountSource`.

### Regenerating the permanent QR asset

```bash
node -e "const vm=require('vm'),fs=require('fs');const c={};vm.createContext(c);vm.runInContext(fs.readFileSync('assets/aiva-qr.js','utf8'),c);fs.writeFileSync('assets/aiva-pay-qr.svg',c.AivaQR.svg('https://aivatrading.uk/pay',{label:'Aiva Pay QR code — aivatrading.uk/pay'}))"
rsvg-convert -w 1200 -h 1200 assets/aiva-pay-qr.svg -o assets/aiva-pay-qr.png
```

Per-request QR codes (PNG/SVG) are generated in the merchant dashboard → QR payment requests.

## Providers and methods

A method is shown on /pay only when its provider is configured, its webhook is verified, and it is approved for live use.

| Provider | Methods | Eligibility source |
|---|---|---|
| Square (existing) | Visa, Mastercard, Amex, Apple Pay, Google Pay; Clearpay (owner toggle) | Square location `ACTIVE` + `CREDIT_CARD_PROCESSING` check |
| Stripe | Alipay, WeChat Pay, Klarna, Clearpay, Pay by Bank (+ cards if Square is off) | Stripe account capabilities that are `active` (checked on activation) |
| PayPal | PayPal wallet | Live REST app + webhook created on activation |
| BitPay | BTC, ETH, USDC (`BITPAY_CURRENCIES`), GBP settlement | POS token proven by a non-payable £1 test invoice |
| Bank transfer (no provider) | Any UK bank, no fees — **private page only** | Owner saves account name, sort code and account number in the dashboard (Payment providers → Bank transfer); shown only on /pay-private |

Currency: GBP only. No conversion or settlement claims beyond the provider’s own invoice.

### The owner’s private page (/pay-private) — two parts

The public `/pay`, its QR code, `pay-receipt.html`, `assets/aiva-pay.js` and `assets/aiva-pay.css` are the original files,
unchanged (owner’s instruction, 20 Dec 2026: “keep it as it is 100%”). The new page is separate and private:
`pay-private.html` + `assets/aiva-pay-private.js` + `assets/aiva-pay-private.css`, receipts on `pay-private-receipt.html`
(card payments return to the usual `pay-receipt.html`). It is `noindex` and not linked anywhere.

1. **Customer payment** — optional “What is this payment for?” (haircut, Aiva Super App, online job, physical job, order or invoice, other), agreed amount, order/invoice reference.
2. **Emergency payment** — anyone pays any amount, with an optional name or note.

Part and purpose are stored only for payments from the private page (`line_items_json`), shown in the dashboard history and on
the private receipt, and added to the provider’s checkout line (e.g. “Aiva Pay — Haircut — INV-7”). Card payments keep the
same £10,000 limit as `/pay`; bank transfer has no Aiva limit.

**Private access:** the page opens only with the owner’s key `/pay-private?k=…` (22 random characters, `AIVA_PRIVATE_PAY_KEY`).
Without it, or with an old key, it shows only “This payment page is private”. Dashboard → **My private QR** (merchant key):
**Create my private QR**, **Show to customer** (full screen, keeps the screen awake), **Download QR (PNG)**, **Copy private link**,
**Make a new private QR** (the old QR and link stop working at once). The page removes the key from the address bar after
loading (kept for that browser tab only). The server checks the key on `/api/pay-methods?k=` (returns `private: true|false`
only when `k` is sent) and on `/api/pay-checkout` (`privateKey`).

### Bank transfer (free, any UK bank) — private page only

- Shown only on the owner’s private page; the public `/pay` never shows bank transfer or the account details.
- The customer confirms the amount, then sees Aiva’s account name, sort code, account number, the amount and a unique reference
  `AIVAXXXXXX` with copy buttons, and pays in their own banking app (their bank runs Confirmation of Payee on the name).
- Pressing pay again in the same browser session shows the same transfer and reference, so one payment never gets two references.
- The owner checks the bank account and presses **Mark received** (or **Not received**) in Payment history; only then does
  the receipt show Paid. A transfer marked not received can still be marked received if it arrives late.
- Refunds are sent from the banking app, then recorded with **Record refund**.
- No Aiva maximum: the payer’s bank applies its own limits (input is bounded at £9,999,999.99).
- Details are typed by the owner into the merchant dashboard (stored in D1 `pay_config`; only the last 4 digits are shown back).
  Cloudflare variables `AIVA_BANK_ACCOUNT_NAME`, `AIVA_BANK_SORT_CODE`, `AIVA_BANK_ACCOUNT_NUMBER` (plus `AIVA_BANK_TRANSFER_ENABLED=true`),
  if set, take precedence as one complete set and lock the dashboard form.

Local end-to-end check (real handlers, in-memory database, real browser): `python3 scripts/aiva-pay-bank-e2e.py [screenshot-dir]`.

## Environment variable NAMES (Cloudflare → Workers & Pages → aiva-trading → Settings → Variables and Secrets)

Secrets (type **Secret**, Production only — never in `wrangler.toml`, frontend code or GitHub variables):

- Square (already set): `SQUARE_PRODUCTION_ACCESS_TOKEN`, `SQUARE_PRODUCTION_LOCATION_ID`, `SQUARE_PRODUCTION_WEBHOOK_SIGNATURE_KEY`
- Stripe: `STRIPE_LIVE_SECRET_KEY` (sk_live_… or restricted rk_live_…)
- PayPal: `PAYPAL_CLIENT_ID`, `PAYPAL_CLIENT_SECRET`
- BitPay: `BITPAY_API_TOKEN`
- Merchant dashboard (already set): `MERCHANT_ADMIN_KEY`

Created automatically by **Connect & go live** in the dashboard (stored server-side in D1 `pay_config`; a Cloudflare
variable of the same name, if set, overrides it): `STRIPE_LIVE_WEBHOOK_SECRET`, `STRIPE_PAY_METHODS`, `PAYPAL_WEBHOOK_ID`,
`STRIPE_LIVE_PAYMENTS_APPROVED`, `PAYPAL_LIVE_PAYMENTS_APPROVED`, `BITPAY_LIVE_PAYMENTS_APPROVED`, `SQUARE_CLEARPAY_ENABLED`.

Optional plain variables: `AIVA_PAY_MAX_PENCE` (default 1000000 = £10,000), `BITPAY_CURRENCIES` (default `BTC,ETH,USDC`),
`PAYPAL_ENVIRONMENT` (default `live`), `BITPAY_ENVIRONMENT` (default `prod`).

Sandbox/test (preview only, never production): `AIVA_PAY_TEST_MODE=true`, `STRIPE_SECRET_KEY` (sk_test_…), `STRIPE_WEBHOOK_SECRET`,
`PAYPAL_ENVIRONMENT=sandbox`, `BITPAY_ENVIRONMENT=test`. Test methods are labelled TEST and live events are ignored in test mode.

Pages variables take effect on the next deployment.

## Webhooks (verified server-side; payment status never comes from a browser redirect)

| Provider | URL | Verification |
|---|---|---|
| Square | `https://app.aivatrading.uk/api/square-webhook` (existing) | HMAC-SHA256 signature |
| Stripe | `https://aivatrading.uk/api/stripe-pay-webhook` | `Stripe-Signature` (5-minute tolerance) |
| PayPal | `https://aivatrading.uk/api/paypal-webhook` | PayPal verify-webhook-signature API |
| BitPay | `https://aivatrading.uk/api/bitpay-ipn` | Unsigned by design → invoice re-fetched from BitPay |

All events are de-duplicated (`payment_events`), amount and currency must equal the server-issued amount, and
mismatches are held for review (`review_reason`). PayPal's return URL captures server-side and checks the order token.

## Refunds

Dashboard → Payment history → Refund (Square, Stripe, PayPal; full or partial; merchant key required).
Crypto refunds: BitPay dashboard (needs the customer's wallet address). Refunds made in any provider dashboard are
recorded automatically by the verified webhooks.

## Tests

- `npm test` (CI) — includes `scripts/aiva-pay-test.mjs`: mocked Square sandbox / Stripe test / PayPal sandbox / BitPay test APIs,
  signature forgery, duplicate events, tampered amounts, single-use requests, expiry, refunds, activation.
- `python3 scripts/aiva-pay-ui-check.py` (needs Python Playwright) — mobile 390px + desktop checks of /pay and the receipt.

## Provider setup links

- Stripe: https://dashboard.stripe.com/register · methods https://dashboard.stripe.com/settings/payment_methods · keys https://dashboard.stripe.com/apikeys
- PayPal: https://www.paypal.com/uk/business · live app https://developer.paypal.com/dashboard/applications/live
- BitPay: https://bitpay.com/business (Payment Tools → API Tokens → Point-of-Sale)
- Square: https://app.squareup.com/dashboard
