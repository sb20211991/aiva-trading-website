# Aiva Maps: real-phone airplane-mode test (about 20 minutes)

This uses the **Essex test package**: its map, road data for the whole county and bus timetables.

- **Test address:** https://pr-71.aiva-pocket-hub.pages.dev (the PR preview; the live app is unchanged until the PRs are merged).
- **Before you start:** charge the phone and connect to Wi-Fi.

## Android (native test app: background navigation)

1. **Install:** on GitHub, open PR #71 → **Checks** → *Aiva native test builds* → **Summary** → download **aiva-maps-native-test-apk**. Unzip it, open `app-debug.apk` on the phone and allow "install unknown apps". It installs as **Aiva Maps (test)** beside the normal Aiva app.
2. **First start (online):** open it, allow location ("While using the app"), and allow notifications.
3. **Download the pack:** 🗺️ Aiva Maps → ⬇️ → **Countries and regions** → tick **Essex (test package)** → *Download selected*. Wait for ✅ (about 65 MB).
4. **Airplane mode on.** Swipe the app away, then open it again.
5. **Check, and note what you see:**
   - **Map:** it shows, and the badge says *Offline map*.
   - **Search:** type *Chelmsford* and pick the town.
   - **Routes:** 🧭 Directions → 🚗. The route appears, with the source "Offline route calculated on this device…". Also try 🚶 and 🚲.
   - **Buses:** tap 🚌 Public transport for bus journeys and the next departures.
6. **Navigate:** tap ▶ Start and drive or walk a few hundred metres.
7. **Screen off:** lock the screen for a minute, or open another app. A notification "Navigating…" should stay. Unlock: the arrow should have moved with you, and voice directions continue.
8. **Rerouting:** leave the route on purpose. It should say "Recalculating" and give a new route, still in airplane mode.

## iPhone (web app until the Apple Developer account exists)

1. **Open in Safari:** go to the test address above, tap Share → **Add to Home Screen**, then open Aiva from the Home Screen. Downloads are only kept permanently in the Home Screen app.
2. **Repeat steps 3–6 above.**
3. **Expected iPhone limit:** with the **screen locked**, GPS stops in the web app; directions continue when you unlock. Background navigation on iPhone needs the native app (Apple Developer account, US$99/year).

## Send back

- **Screenshots:** offline map, route, navigation screen, bus journeys.
- **Phone details:** the phone model and the Android/iOS version.
- **Anything wrong:** what you did and what you saw.
