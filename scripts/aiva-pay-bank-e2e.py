#!/usr/bin/env python3
"""Aiva Pay end-to-end check in a real browser against the real /api handlers (scripts/aiva-pay-local-server.mjs).
Public /pay stays the original page. The owner's private page (/pay-private, opened only from the private QR in the
merchant dashboard's "My private QR" tab) has two parts and free bank transfer: owner saves bank details -> customer pays
(part 2 emergency, part 1 customer) -> owner marks the transfer received -> the receipt shows Paid.
In-memory database, no payment provider, no real money.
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
            ctx.on('weberror', lambda e: errors.append(str(e.error)))

            # 1. The public /pay is the original page: no parts, no bank transfer.
            pub = await ctx.new_page()
            await pub.goto(base + '/pay', wait_until='networkidle')
            assert await pub.locator('.ap-parts').count() == 0 and await pub.locator('#ap-purpose').count() == 0, 'public /pay unchanged'
            assert 'One secure checkout for orders, invoices and agreed amounts' in await pub.text_content('.lead')

            # 2. The private page without the owner's QR shows only a notice.
            pg = await ctx.new_page()
            pg.on('dialog', lambda d: asyncio.ensure_future(d.accept()))
            await pg.goto(base + '/pay-private', wait_until='networkidle')
            assert await pg.locator('#ap-private-gate').is_visible() and await pg.locator('#ap-private-main').is_hidden()
            await pg.goto(base + '/pay-private?k=' + 'a' * 22, wait_until='networkidle')
            assert await pg.locator('#ap-private-gate').is_visible(), 'a wrong key shows only the notice'

            # 3. The owner opens the dashboard: tab "My private QR" creates the private QR; bank details go in Payment providers.
            dash = await ctx.new_page()
            dash.on('dialog', lambda d: asyncio.ensure_future(d.accept()))
            await dash.set_viewport_size({'width': 1280, 'height': 900})
            await dash.goto(base + '/merchant-tools/payments.html', wait_until='networkidle')
            await dash.fill('#merchant-key', ADMIN)
            await dash.click('#key-form button[type=submit]')
            await dash.wait_for_selector('#app:not([hidden])')
            await dash.click('.tabs button[data-tab=private]')
            await dash.locator('#private-box button', has_text='Create my private QR').click()
            await dash.wait_for_function("document.querySelector('#out').textContent.includes('Your private QR is ready')")
            await dash.locator('#private-box button', has_text='Copy private link').click()
            private = await dash.evaluate('navigator.clipboard.readText()')
            assert re.match(r'^' + re.escape(base) + r'/pay-private\?k=[a-z2-9]{22}$', private), private
            await dash.click('.tabs button[data-tab=providers]')
            form = dash.locator('#prov-cards form')
            await form.locator('[name=accountName]').fill('Aiva Trading Limited')
            await form.locator('[name=sortCode]').fill('12-34-56')
            await form.locator('[name=accountNumber]').fill('12345678')
            await form.locator('button[type=submit]').click()
            await dash.wait_for_function("document.querySelector('#out').textContent.includes('Bank details saved')")
            card = await dash.locator('#prov-cards .kpi').first.inner_text()
            assert 'account ending 5678' in card and '12345678' not in card, card
            await dash.click('.tabs button[data-tab=private]')
            await dash.wait_for_selector('#private-box .private-qr-code svg')
            assert 'ON on your private page' in await dash.locator('#private-box').inner_text()
            await dash.locator('#private-box button', has_text='Copy private link').click()
            assert await dash.evaluate('navigator.clipboard.readText()') == private, 'saving bank details keeps the same private QR'
            await shot(dash, 'dashboard-private-tab', '#tab-private')
            await dash.locator('#private-box button', has_text='Show to customer').click()
            await dash.wait_for_selector('.show-qr .sq-code svg')
            await shot(dash, 'dashboard-show-to-customer')
            await dash.locator('.show-qr button', has_text='Close').click()
            assert await dash.locator('.show-qr').count() == 0

            # 4. Public /pay still has no bank transfer and no account details.
            await pub.reload(wait_until='networkidle')
            assert await pub.locator('input[name=method][value=bank_transfer]').count() == 0
            assert '12345678' not in await pub.content()

            # 5. Part 2 via the owner's private QR: anyone pays any amount (far above the card limit) by bank transfer.
            await pg.goto(private + '&part=emergency', wait_until='networkidle')
            assert pg.url == base + '/pay-private?part=emergency', 'the private key is removed from the address bar: ' + pg.url
            assert await pg.locator('#ap-private-main').is_visible() and await pg.locator('#ap-private-gate').is_hidden()
            assert await pg.get_attribute('.ap-part[data-part=emergency]', 'aria-pressed') == 'true'
            assert await pg.locator('#ap-purpose-field').is_hidden()
            assert await pg.text_content('#ap-ref-label') == 'Your name or a short note'
            assert await pg.locator('input[name=method][value=bank_transfer]').is_checked()
            await pg.fill('#ap-amount', '25000')
            await pg.fill('#ap-ref', 'Sam')
            await pg.check('#ap-confirm')
            assert '£25,000.00' in await pg.text_content('#ap-confirm-text')
            await shot(pg, 'private-part2-emergency', 'section.ap-card')
            await pg.click('#ap-pay')
            await pg.wait_for_selector('#ap-bank:not([hidden]) .ap-bank-list')
            vals = await pg.locator('.ap-bank-list dd').all_inner_texts()
            assert vals[:3] == ['Aiva Trading Limited', '12-34-56', '12345678'] and vals[4] == '£25,000.00', vals
            ref = vals[3]
            assert re.match(r'^AIVA[A-HJ-NP-Z2-9]{6}$', ref), ref
            await pg.locator('.ap-bank-list .ap-copy').nth(1).click()
            assert await pg.evaluate('navigator.clipboard.readText()') == '123456', 'sort code copies as digits'
            overflow = await pg.evaluate('document.documentElement.scrollWidth - document.documentElement.clientWidth')
            assert overflow <= 1, f'horizontal overflow {overflow}px'
            await shot(pg, 'private-bank-details', '#ap-bank')

            # 6. Pressing pay again shows the same transfer and reference: one payment, never two.
            await pg.click('#ap-bank-back')
            await pg.check('#ap-confirm')
            await pg.click('#ap-pay')
            await pg.wait_for_selector('#ap-bank:not([hidden]) .ap-bank-list')
            assert await pg.locator('.ap-bank-list dd').nth(3).inner_text() == ref, 'same reference on retry'
            await pg.click('a.ap-sent')
            await pg.wait_for_selector('#ap-receipt .ap-status')
            assert '/pay-private-receipt.html?id=' in pg.url
            assert 'Waiting for your bank transfer' in await pg.text_content('#ap-receipt .ap-status')
            assert ref in await pg.text_content('#ap-receipt') and 'Emergency payment' in await pg.text_content('#ap-receipt')
            assert await pg.locator('#ap-print').is_hidden(), 'no receipt before the money arrives'
            receipt = pg.url

            # 7. The owner sees the transfer, checks the bank account and marks it received.
            await dash.click('.tabs button[data-tab=history]')
            await dash.click('#reload')
            row = dash.locator('#rows tr', has_text=ref)
            assert 'Emergency payment' in await row.inner_text()
            await row.locator('button', has_text='Mark received').click()
            await dash.wait_for_function(f"document.querySelector('#out').textContent.includes('{ref} marked received')")

            # 8. The customer's receipt now shows Paid, without the account details.
            await pg.goto(receipt, wait_until='networkidle')
            await pg.wait_for_selector('#ap-receipt .ap-status')
            assert await pg.text_content('#ap-title') == 'Payment receipt'
            assert 'Paid' in await pg.text_content('#ap-receipt .ap-status')
            assert await pg.locator('#ap-receipt .ap-bank').count() == 0
            await shot(pg, 'private-receipt-paid', 'section.ap-card')

            # 9. Part 1: a customer says what the payment is for (haircut). The same tab remembers the private QR.
            await pg.goto(base + '/pay-private', wait_until='networkidle')
            assert await pg.get_attribute('.ap-part[data-part=customer]', 'aria-pressed') == 'true'
            await pg.select_option('#ap-purpose', 'haircut')
            await pg.fill('#ap-amount', '15')
            await pg.fill('#ap-ref', 'INV-7')
            await shot(pg, 'private-part1-customer', 'section.ap-card')
            await pg.check('#ap-confirm')
            await pg.click('#ap-pay')
            await pg.wait_for_selector('#ap-bank:not([hidden]) .ap-bank-list')
            order = (await pg.get_attribute('a.ap-sent', 'href')).split('id=')[1]
            st = await pg.evaluate("id => fetch('/api/pay-status?id=' + id).then((r) => r.json())", order)
            assert (st['part'], st['purpose'], st['amountPence'], st['status']) == ('customer', 'haircut', 1500, 'pending'), st

            # 10. A new private QR stops the old one at once (new tabs, so nothing is remembered).
            await dash.click('.tabs button[data-tab=private]')
            await dash.locator('#private-box button', has_text='Make a new private QR').click()
            await dash.wait_for_function("document.querySelector('#out').textContent.includes('no longer works')")
            await dash.locator('#private-box button', has_text='Copy private link').click()
            fresh = await dash.evaluate('navigator.clipboard.readText()')
            assert fresh != private and '/pay-private?k=' in fresh
            old_tab = await ctx.new_page()
            await old_tab.goto(private, wait_until='networkidle')
            assert await old_tab.locator('#ap-private-gate').is_visible(), 'old private QR shows only the notice'
            new_tab = await ctx.new_page()
            await new_tab.goto(fresh, wait_until='networkidle')
            assert await new_tab.locator('input[name=method][value=bank_transfer]').count() == 1, 'new private QR works'

            assert not errors, errors
            await browser.close()
        print('AIVA PAY PRIVATE PAGE END-TO-END PASSED: public /pay unchanged, private page only via the owner QR (wrong/old key -> notice), '
              'dashboard tab, bank details, part 1 + part 2, copy buttons, one reference per transfer, owner confirmation, receipt, new private QR')
    finally:
        srv.terminate()

asyncio.run(main())
