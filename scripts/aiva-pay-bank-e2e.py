#!/usr/bin/env python3
"""Aiva Pay end-to-end check in a real browser against the real /api handlers (scripts/aiva-pay-local-server.mjs):
owner saves bank details in the merchant dashboard -> customer pays from /pay (part 2 emergency, part 1 customer)
-> owner marks the transfer received -> the receipt shows Paid. In-memory database, no payment provider, no real money.
Needs Python Playwright + Chromium (or Google Chrome):  python3 scripts/aiva-pay-bank-e2e.py [screenshot-dir]"""
import asyncio, os, re, socket, subprocess, sys, time, urllib.request
from playwright.async_api import async_playwright

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ADMIN = 'local-merchant-admin-key-000001'
SHOTS = sys.argv[1] if len(sys.argv) > 1 else None


def free_port():
    s = socket.socket(); s.bind(('127.0.0.1', 0)); port = s.getsockname()[1]; s.close(); return port


async def launch(p):
    try:
        return await p.chromium.launch()
    except Exception:
        return await p.chromium.launch(executable_path='/usr/bin/google-chrome')


async def shot(page, name, selector=None):
    if not SHOTS:
        return
    os.makedirs(SHOTS, exist_ok=True)
    target = page.locator(selector).first if selector else page
    await target.screenshot(path=os.path.join(SHOTS, name + '.png'))


async def main():
    port = free_port()
    base = f'http://127.0.0.1:{port}'
    srv = subprocess.Popen(['node', os.path.join(ROOT, 'scripts/aiva-pay-local-server.mjs'), str(port)], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    for _ in range(100):
        try:
            urllib.request.urlopen(base + '/api/pay-methods', timeout=1); break
        except Exception:
            time.sleep(0.1)
    try:
        async with async_playwright() as p:
            browser = await launch(p)
            ctx = await browser.new_context(viewport={'width': 390, 'height': 844}, device_scale_factor=2, permissions=['clipboard-read', 'clipboard-write'])
            errors = []
            pg = await ctx.new_page()
            pg.on('pageerror', lambda e: errors.append(str(e)))
            pg.on('dialog', lambda d: asyncio.ensure_future(d.accept()))

            # 1. No method is shown until the owner switches one on (no decorative buttons).
            await pg.goto(base + '/pay', wait_until='networkidle')
            assert await pg.locator('#ap-unavailable').is_visible(), 'nothing offered before setup'
            assert await pg.locator('input[name=method]').count() == 0

            # 2. The owner types the bank details into the merchant dashboard (never into chat or code).
            dash = await ctx.new_page()
            dash.on('pageerror', lambda e: errors.append('dashboard: ' + str(e)))
            dash.on('dialog', lambda d: asyncio.ensure_future(d.accept()))
            await dash.set_viewport_size({'width': 1280, 'height': 900})
            await dash.goto(base + '/merchant-tools/payments.html', wait_until='networkidle')
            await dash.fill('#merchant-key', ADMIN)
            await dash.click('#key-form button[type=submit]')
            await dash.wait_for_selector('#app:not([hidden])')
            await dash.click('.tabs button[data-tab=providers]')
            form = dash.locator('#prov-cards form')
            await form.locator('[name=accountName]').fill('Aiva Trading Limited')
            await form.locator('[name=sortCode]').fill('12-34-56')
            await form.locator('[name=accountNumber]').fill('12345678')
            await form.locator('button[type=submit]').click()
            await dash.wait_for_function("document.querySelector('#out').textContent.includes('Bank details saved')")
            card = await dash.locator('#prov-cards .kpi').first.inner_text()
            assert 'account ending 5678' in card and '12345678' not in card, card
            assert await dash.locator('#prov-cards .private-qr-code svg').count() == 1, 'private QR shown to the owner'
            await dash.locator('#prov-cards button', has_text='Copy private link').click()
            await dash.wait_for_function("document.querySelector('#out').textContent.includes('Private link copied')")
            private = await dash.evaluate('navigator.clipboard.readText()')
            assert re.match(r'^' + re.escape(base) + r'/pay\?k=[a-z2-9]{22}$', private), private
            await dash.locator('#prov-cards button', has_text='Show to customer').click()
            await dash.wait_for_selector('.show-qr .sq-code svg')
            await shot(dash, 'dashboard-show-to-customer')
            await dash.locator('.show-qr button', has_text='Close').click()
            assert await dash.locator('.show-qr').count() == 0
            await shot(dash, 'dashboard-bank-setup', '#prov-cards .kpi')

            # 3. Private: the public /pay still shows no bank transfer and no account details.
            public = await ctx.new_page()
            await public.goto(base + '/pay?part=emergency', wait_until='networkidle')
            assert await public.locator('#ap-unavailable').is_visible() and await public.locator('input[name=method]').count() == 0
            assert '12345678' not in await public.content()
            await public.close()

            # 4. Part 2 on a phone via the owner's private QR: anyone pays any amount (far above the card limit) by bank transfer.
            await pg.goto(private + '&part=emergency', wait_until='networkidle')
            assert pg.url == base + '/pay?part=emergency', 'the private key is removed from the address bar: ' + pg.url
            assert await pg.get_attribute('.ap-part[data-part=emergency]', 'aria-pressed') == 'true'
            assert await pg.locator('#ap-purpose-field').is_hidden()
            assert await pg.text_content('#ap-ref-label') == 'Your name or a short note'
            assert await pg.locator('input[name=method][value=bank_transfer]').is_checked()
            await pg.fill('#ap-amount', '25000')
            await pg.fill('#ap-ref', 'Sam')
            await pg.check('#ap-confirm')
            assert '£25,000.00' in await pg.text_content('#ap-confirm-text')
            await shot(pg, 'pay-part2-emergency', 'section.ap-card')
            await pg.click('#ap-pay')
            await pg.wait_for_selector('#ap-bank:not([hidden]) .ap-bank-list')
            vals = await pg.locator('.ap-bank-list dd').all_inner_texts()
            assert vals[:3] == ['Aiva Trading Limited', '12-34-56', '12345678'] and vals[4] == '£25,000.00', vals
            ref = vals[3]
            assert re.match(r'^AIVA[A-HJ-NP-Z2-9]{6}$', ref), ref
            await pg.locator('.ap-bank-list .ap-copy').nth(1).click()
            assert await pg.evaluate('navigator.clipboard.readText()') == '123456', 'sort code copies as digits'
            await pg.locator('.ap-bank-list .ap-copy').nth(3).click()
            assert await pg.evaluate('navigator.clipboard.readText()') == ref
            overflow = await pg.evaluate('document.documentElement.scrollWidth - document.documentElement.clientWidth')
            assert overflow <= 1, f'horizontal overflow {overflow}px'
            await shot(pg, 'pay-bank-details', '#ap-bank')

            # 4. Pressing pay again shows the same transfer and reference: one payment, never two.
            await pg.click('#ap-bank-back')
            await pg.check('#ap-confirm')
            await pg.click('#ap-pay')
            await pg.wait_for_selector('#ap-bank:not([hidden]) .ap-bank-list')
            assert await pg.locator('.ap-bank-list dd').nth(3).inner_text() == ref, 'same reference on retry'
            await pg.click('a.ap-sent')
            await pg.wait_for_selector('#ap-receipt .ap-status')
            assert 'Waiting for your bank transfer' in await pg.text_content('#ap-receipt .ap-status')
            assert ref in await pg.text_content('#ap-receipt') and 'Emergency payment' in await pg.text_content('#ap-receipt')
            assert await pg.locator('#ap-print').is_hidden(), 'no receipt before the money arrives'
            receipt = pg.url

            # 5. The owner sees the transfer, checks the bank account and marks it received.
            await dash.click('.tabs button[data-tab=history]')
            await dash.click('#reload')
            row = dash.locator('#rows tr', has_text=ref)
            assert 'Emergency payment' in await row.inner_text()
            await row.locator('button', has_text='Mark received').click()
            await dash.wait_for_function(f"document.querySelector('#out').textContent.includes('{ref} marked received')")

            # 6. The customer's receipt now shows Paid, and the account details are no longer shown.
            await pg.goto(receipt, wait_until='networkidle')
            await pg.wait_for_selector('#ap-receipt .ap-status')
            assert await pg.text_content('#ap-title') == 'Payment receipt'
            assert 'Paid' in await pg.text_content('#ap-receipt .ap-status')
            assert await pg.locator('#ap-receipt .ap-bank').count() == 0
            await shot(pg, 'receipt-paid', 'section.ap-card')

            # 7. Part 1: a customer says what the payment is for (haircut) and pays an agreed amount.
            await pg.goto(base + '/pay', wait_until='networkidle')
            assert await pg.get_attribute('.ap-part[data-part=customer]', 'aria-pressed') == 'true'
            assert await pg.locator('#ap-purpose-field').is_visible()
            await pg.select_option('#ap-purpose', 'haircut')
            await pg.fill('#ap-amount', '15')
            await pg.fill('#ap-ref', 'INV-7')
            await shot(pg, 'pay-part1-customer', 'section.ap-card')
            await pg.check('#ap-confirm')
            await pg.click('#ap-pay')
            await pg.wait_for_selector('#ap-bank:not([hidden]) .ap-bank-list')
            order = (await pg.get_attribute('a.ap-sent', 'href')).split('id=')[1]
            st = await pg.evaluate("id => fetch('/api/pay-status?id=' + id).then((r) => r.json())", order)
            assert (st['part'], st['purpose'], st['amountPence'], st['status']) == ('customer', 'haircut', 1500, 'pending'), st

            # 8. Switching parts on the page updates the form and the address (#emergency) without reloading.
            await pg.goto(base + '/pay', wait_until='networkidle')
            await pg.click('.ap-part[data-part=emergency]')
            assert pg.url.endswith('/pay#emergency') and await pg.locator('#ap-purpose-field').is_hidden()
            await pg.click('.ap-part[data-part=customer]')
            assert pg.url.endswith('/pay') and await pg.text_content('#ap-ref-label') == 'Order or invoice reference'

            await dash.click('#reload')
            await shot(dash, 'dashboard-history', '#tab-history')

            # 9. A new private QR stops the old one at once (new tabs, so nothing is remembered).
            await dash.click('.tabs button[data-tab=providers]')
            await dash.locator('#prov-cards button', has_text='Make a new private QR').click()
            await dash.wait_for_function("document.querySelector('#out').textContent.includes('New private QR made')")
            await dash.locator('#prov-cards button', has_text='Copy private link').click()
            fresh = await dash.evaluate('navigator.clipboard.readText()')
            assert fresh != private and '/pay?k=' in fresh
            old_tab = await ctx.new_page()
            await old_tab.goto(private, wait_until='networkidle')
            assert await old_tab.locator('input[name=method]').count() == 0, 'old private QR shows no bank transfer'
            new_tab = await ctx.new_page()
            await new_tab.goto(fresh, wait_until='networkidle')
            assert await new_tab.locator('input[name=method][value=bank_transfer]').count() == 1, 'new private QR works'
            assert not errors, errors
            await browser.close()
        print('AIVA PAY BANK TRANSFER END-TO-END PASSED: private QR only (public /pay hides it), dashboard setup, part 1 + part 2, copy buttons, '
              'one reference per transfer, owner confirmation, receipt, new private QR')
    finally:
        srv.terminate()

asyncio.run(main())
