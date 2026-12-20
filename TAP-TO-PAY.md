# Aiva Tap to Pay — contactless on the owner's phone

Owner's instruction (20 Dec 2026): take contactless payments on the phone, simply, without a QR code.

**Page:** `https://aivatrading.uk/merchant-tools/tap` (also `https://app.aivatrading.uk/tap`, and the **Tap to Pay** button in the
payments dashboard). Type the amount → **Tap to Pay** → Square Point of Sale opens with that amount → the customer taps their
card, phone or watch on the owner's phone → Square returns to the page, which shows **Paid** and confirms it with Square.

How it works: Square **Point of Sale API for mobile web** (iPhone `square-commerce-v1://payment/create?data=…`, version 1.3;
Android intent `com.squareup.pos.action.CHARGE`, API v2.0), card tender only, auto-return. Square's own app does the
contactless part (Tap to Pay on iPhone / Android), so no card data reaches Aiva. Money goes to the same Square account as
Aiva Pay. Fees are Square's in-person rate.

Code: `merchant-tools/tap.html`, `assets/aiva-tap.js`, `assets/aiva-tap.css`, `functions/_lib/tap-to-pay.js`,
`functions/api/tap-config.js` (application ID from `SQUARE_APPLICATION_ID`, else Square's token status for the production
token), `functions/api/tap-check.js` (POS transaction ID = Square order ID). Tests: `npm run test:tap`.

One-time set-up that only the owner can do (their phone and their Square account):
1. Install **Square Point of Sale**, sign in, turn on **Tap to Pay** (iPhone XS or later on the latest iOS, or Android 9+ with NFC).
2. Square Developer Console → the app whose ID the page shows → **Point of Sale API** → **Web callback URL**
   `https://aivatrading.uk/merchant-tools/tap` → **Save**. The callback must match exactly.

The Point of Sale API has no Sandbox: it only runs against the production Square account.
