# Aiva ads: activation runbook

Ads are **off** until the owner completes these steps. Code: `public/aiva-ads.js`, `functions/_lib/ads.js`,
`functions/api/ads-config.js`, tests in `test/ads-test.mjs`.

## Where ads can appear

Only at the bottom of Home, Trade, Calculator and Finance. Never on Languages (translation, voice, conversation),
Aiva Search bookings, payments, Emergency, Settings or the website page. No ad is requested while the microphone
records or a translation, voice, booking or payment request is running, and shown ads are hidden during those.

## Steps (owner)

1. Apply for AdSense as Aiva Trading Limited and add the site `aivatrading.uk` (covers `app.aivatrading.uk`).
2. In AdSense > Privacy & messaging, publish the **European regulations** message (Google's certified TCF CMP)
   for the UK, EEA and Switzerland. Keep **Auto ads off**: Aiva places its own units.
3. Create up to four display ad units (home, trade, calculator, finance) and note their slot IDs.
4. Publish `ads.txt` at the root domain: `https://aivatrading.uk/ads.txt` containing
   `google.com, pub-XXXXXXXXXXXXXXXX, DIRECT, f08c47fec0942fa0` (your publisher ID).
5. Set Pages variables on the `aiva-pocket-hub` project (production):
   - `AIVA_ADS_ENABLED = "true"`
   - `ADSENSE_CLIENT = "ca-pub-XXXXXXXXXXXXXXXX"`
   - `ADSENSE_SLOTS = "home=...,trade=...,calculator=...,finance=..."`
   - leave `AIVA_ADS_TEST` unset: ads run in test mode (`data-adtest="on"`, no earnings).
6. Check test ads on an Android phone (Aiva app and Chrome) and an iPhone (Safari, Add to Home Screen).
7. Only after AdSense approval and that check: set `AIVA_ADS_TEST = "false"`. Live ads are only ever served on
   `app.aivatrading.uk`; preview deployments always stay in test mode.

Optional limits: `AIVA_ADS_MAX_PER_SESSION` (default 3), `AIVA_ADS_MAX_PER_DAY` (12), `AIVA_ADS_MIN_GAP_SECONDS` (45).
To switch everything off at once, set `AIVA_ADS_ENABLED = "false"` and redeploy (Pages variables apply to the next
deployment). Open apps re-check `/api/ads-config` every 2 minutes and when they come back to the foreground; once it
says off, ads already on screen are removed. If the check cannot be reached for 5 minutes, no new ads are requested.

The "Review ad privacy choices" button in Settings loads Google's consent message on request, even before any ad has
been shown or after the daily limit; it never requests an ad slot or counts towards the limits. While Read aloud is
playing (also after leaving Languages), ads are hidden and none are requested.

Never click your own ads or ask anyone to. Revenue, RPM and invalid-traffic deductions are reported in AdSense.
