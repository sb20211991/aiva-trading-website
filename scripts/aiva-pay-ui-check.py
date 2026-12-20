#!/usr/bin/env python3
"""Aiva Pay browser checks (mobile 390px + desktop 1360px) with mocked /api responses.
Needs Python Playwright + Chromium:  python3 scripts/aiva-pay-ui-check.py
No network calls to payment providers and no real money."""
import asyncio, http.server, json, os, threading
from functools import partial
from playwright.async_api import async_playwright

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
METHODS = {"ready": True, "currency": "GBP", "minPence": 100, "maxPence": 1000000,
           "methods": [{"id": "card", "test": False}, {"id": "paypal", "test": False}],
           "wallets": ["apple_pay", "google_pay"], "cryptoCurrencies": []}


def serve():
    class Quiet(http.server.SimpleHTTPRequestHandler):
        def log_message(self, *a):
            pass
    h = partial(Quiet, directory=ROOT)
    s = http.server.ThreadingHTTPServer(("127.0.0.1", 0), h)
    threading.Thread(target=s.serve_forever, daemon=True).start()
    return s


async def main():
    srv = serve()
    base = f"http://127.0.0.1:{srv.server_address[1]}"
    async with async_playwright() as p:
        try:
            b = await p.chromium.launch()
        except Exception:  # no bundled Chromium: use the system Google Chrome
            b = await p.chromium.launch(executable_path="/usr/bin/google-chrome")
        for width, height in ((390, 844), (1360, 900)):
            pg = await b.new_page(viewport={"width": width, "height": height})
            errors, posts = [], []
            pg.on("pageerror", lambda e: errors.append(str(e)))
            status = {"value": "pending"}

            async def route(r):
                u = r.request.url
                if "/api/pay-methods" in u:
                    await r.fulfill(json=METHODS)
                elif "/api/pay-checkout" in u:
                    posts.append(json.loads(r.request.post_data))
                    await r.fulfill(status=502, json={"error": "mock: provider not called"})
                elif "/api/pay-status" in u:
                    await r.fulfill(json={"id": "ap_1234567890", "status": status["value"], "provider": "square", "method": "card",
                                          "reference": "INV-1", "amountPence": 2500, "currency": "GBP", "refundedPence": 0,
                                          "test": False, "createdAt": 1764800000, "paidAt": 1764800100})
                elif "/api/" in u:
                    await r.fulfill(status=404, json={})
                else:
                    await r.continue_()
            await pg.route("**/*", route)

            await pg.goto(base + "/pay.html?amount=25.00&ref=INV-1", wait_until="networkidle")
            assert await pg.locator("input[name=method]").count() == 2, "only server-reported methods shown"
            assert await pg.input_value("#ap-amount") == "25.00" and not await pg.locator("#ap-amount").get_attribute("readonly"), "URL amount is an editable pre-fill"
            assert "amount=" not in (await pg.text_content("#ap-qr-url")), "QR never encodes an amount"
            overflow = await pg.evaluate("document.documentElement.scrollWidth - document.documentElement.clientWidth")
            assert overflow <= 1, f"horizontal overflow {overflow}px at {width}px"
            await pg.click("#ap-pay")
            assert not posts, "no checkout without explicit confirmation"
            assert "confirm" in (await pg.text_content("#ap-msg")).lower()
            assert "£25.00" in await pg.text_content("#ap-confirm-text")
            await pg.check("#ap-confirm")
            await pg.click("#ap-pay")
            await pg.wait_for_timeout(300)
            assert posts and posts[-1]["confirmed"] is True and posts[-1]["confirmedAmountPence"] == 2500, posts

            await pg.goto(base + "/pay-receipt.html?id=ap_1234567890", wait_until="networkidle")
            assert await pg.text_content("#ap-title") == "Payment status" and await pg.locator("#ap-print").is_hidden(), "no receipt before confirmation"
            status["value"] = "paid"
            await pg.goto(base + "/pay-receipt.html?id=ap_1234567890", wait_until="networkidle")
            assert await pg.text_content("#ap-title") == "Payment receipt" and await pg.locator("#ap-print").is_visible()
            assert not errors, errors
            print(f"ok {width}px: methods, editable pre-fill, no amount in QR, confirmation required, receipt only when paid")
        await b.close()
    srv.shutdown()
    print("AIVA PAY UI CHECKS PASSED")

asyncio.run(main())
